"use client";

import { useCallback, useEffect, useState } from "react";
import {
  VIDEO_STUDIO_ASPECT_RATIOS,
  VIDEO_STUDIO_MAX_SECONDS,
  VIDEO_STUDIO_MIN_SECONDS,
  VIDEO_STUDIO_PATHS as P,
  VIDEO_STUDIO_PROMPT_MAX,
  VIDEO_STUDIO_RESOLUTIONS,
  VIDEO_STUDIO_SITUATIONS,
  VIDEO_STUDIO_SITUATION_LABEL,
  estimateVideoStudioCostUsd,
  type VideoStudioAspectRatio,
  type VideoStudioConfigDto,
  type VideoStudioJobDto,
  type VideoStudioResolution,
  type VideoStudioSituation,
} from "@barbercue/shared";
import { ApiError, apiFetch, apiFetchBlob } from "../../../lib/api";
import s from "./video-studio.module.css";

const POLL_MS = 5000;
const usd = (n: number) => `US$${n.toFixed(2)}`;

function errorText(e: unknown): string {
  if (e instanceof ApiError) return e.message;
  return "Something went wrong. Please try again.";
}

const STATUS_LABEL: Record<VideoStudioJobDto["status"], string> = {
  QUEUED: "Waiting to start",
  RUNNING: "Generating… (about 1 minute)",
  SUCCEEDED: "Ready",
  FAILED: "Failed",
};

/** Loads a private video with the signed-in session, only when the admin asks to preview it. */
function JobVideo({ job }: { job: VideoStudioJobDto }) {
  const [url, setUrl] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  useEffect(() => () => void (url && URL.revokeObjectURL(url)), [url]);

  if (url) {
    return (
      <video
        className={job.aspectRatio === "9:16" ? `${s.video} ${s.videoTall}` : s.video}
        src={url}
        controls
        muted
        loop
        playsInline
        autoPlay
        aria-label={`Generated video: ${job.prompt}`}
      />
    );
  }
  return (
    <div className={s.row}>
      <button
        type="button"
        className={s.btnGhost}
        disabled={loading}
        onClick={async () => {
          setLoading(true);
          setError(null);
          try {
            const { blob } = await apiFetchBlob(`${P.root}/${P.jobs}/${job.id}/${P.video}`);
            setUrl(URL.createObjectURL(blob));
          } catch (e) {
            setError(errorText(e));
          } finally {
            setLoading(false);
          }
        }}
      >
        {loading ? "Loading video…" : "Preview video"}
      </button>
      {error && <p className={s.error}>{error}</p>}
    </div>
  );
}

function JobCard({ job, onChange }: { job: VideoStudioJobDto; onChange: (j: VideoStudioJobDto) => void }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  return (
    <li className={s.card}>
      <div className={s.jobHead}>
        <span className={`${s.pill} ${s[`pill${job.status}`]}`}>{STATUS_LABEL[job.status]}</span>
        <span className={s.muted}>
          {VIDEO_STUDIO_SITUATION_LABEL[job.situation]} · {job.durationSeconds}s · {job.resolution} · {job.aspectRatio}
        </span>
        <span className={s.muted}>
          {job.actualCostUsd !== null ? `Cost ${usd(job.actualCostUsd)}` : `Estimate ${usd(job.estimatedCostUsd)}`}
        </span>
      </div>
      <p className={s.prompt}>{job.prompt}</p>
      <p className={s.muted}>
        {job.createdByName ?? "Admin"} · {new Date(job.createdAt).toLocaleString("en-IN")}
      </p>
      {job.status === "FAILED" && job.errorMessage && <p className={s.error}>{job.errorMessage}</p>}
      {job.hasVideo && <JobVideo job={job} />}
      {job.hasVideo && (
        <div className={s.row}>
          {job.publicUrl ? (
            <>
              <span className={s.ok}>Published</span>
              <button
                type="button"
                className={s.btnGhost}
                onClick={async () => {
                  await navigator.clipboard?.writeText(job.publicUrl ?? "");
                  setCopied(true);
                }}
              >
                {copied ? "Link copied" : "Copy public link"}
              </button>
            </>
          ) : (
            <button
              type="button"
              className={s.btn}
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setError(null);
                try {
                  onChange(await apiFetch<VideoStudioJobDto>(`${P.root}/${P.jobs}/${job.id}/${P.publish}`, { method: "POST" }));
                } catch (e) {
                  setError(errorText(e));
                } finally {
                  setBusy(false);
                }
              }}
            >
              {busy ? "Publishing…" : "Publish (public link)"}
            </button>
          )}
          {error && <p className={s.error}>{error}</p>}
        </div>
      )}
    </li>
  );
}

export function AdminVideoStudio() {
  const [config, setConfig] = useState<VideoStudioConfigDto | null>(null);
  const [jobs, setJobs] = useState<VideoStudioJobDto[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [situation, setSituation] = useState<VideoStudioSituation>("HAIRCUT");
  const [prompt, setPrompt] = useState("");
  const [aspectRatio, setAspectRatio] = useState<VideoStudioAspectRatio>("16:9");
  const [durationSeconds, setDuration] = useState(6);
  const [resolution, setResolution] = useState<VideoStudioResolution>("1080p");
  // The estimate the admin ticked "I agree" for. A changed estimate needs a fresh confirmation.
  const [confirmedFor, setConfirmedFor] = useState<number | null>(null);
  const [submitting, setSubmitting] = useState(false);
  const [submitError, setSubmitError] = useState<string | null>(null);

  const estimate = estimateVideoStudioCostUsd(resolution, durationSeconds);
  const confirmed = confirmedFor === estimate;

  const load = useCallback(async () => {
    try {
      const [c, j] = await Promise.all([
        apiFetch<VideoStudioConfigDto>(`${P.root}/${P.config}`),
        apiFetch<VideoStudioJobDto[]>(`${P.root}/${P.jobs}`),
      ]);
      setConfig(c);
      setJobs(j);
      setLoadError(null);
    } catch (e) {
      setLoadError(errorText(e));
    }
  }, []);

  useEffect(() => {
    const t = setTimeout(() => void load(), 0);
    return () => clearTimeout(t);
  }, [load]);

  // Poll while a video is being made.
  const pending = jobs.some((j) => j.status === "QUEUED" || j.status === "RUNNING");
  useEffect(() => {
    if (!pending) return;
    const t = setInterval(() => void load(), POLL_MS);
    return () => clearInterval(t);
  }, [pending, load]);

  const overDaily = config ? config.spentTodayByMeUsd + estimate > config.dailyCapUsd : false;
  const overMonthly = config ? config.spentThisMonthUsd + estimate > config.monthlyCapUsd : false;
  const promptOk = prompt.trim().length >= 10;
  const canSubmit = !!config?.enabled && promptOk && confirmed && !submitting && !overDaily && !overMonthly;

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!canSubmit) return;
    setSubmitting(true);
    setSubmitError(null);
    try {
      const job = await apiFetch<VideoStudioJobDto>(`${P.root}/${P.jobs}`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ prompt, situation, aspectRatio, durationSeconds, resolution, confirmedEstimateUsd: estimate }),
      });
      setJobs((prev) => [job, ...prev]);
      setPrompt("");
      setConfirmedFor(null);
      void load();
    } catch (err) {
      setSubmitError(errorText(err));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <main className={s.page}>
      <header>
        <h1 className={s.title}>AI Video Studio</h1>
        <p className={s.lead}>
          Make short FastQue brand videos with Google Gemini Omni. FastQue&rsquo;s colours, fictional adults only, and
          no on-screen text are added to every prompt automatically.
        </p>
      </header>

      {loadError && <p className={s.error}>{loadError}</p>}

      {config && !config.enabled && (
        <section className={s.notice} role="status">
          <strong>The studio is switched off.</strong> To turn it on, set <code>VIDEO_STUDIO_ENABLED=&quot;true&quot;</code> and{" "}
          <code>GEMINI_API_KEY</code> on the backend. The key&rsquo;s Google project needs billing on.
        </section>
      )}

      {config && (
        <section className={s.budget} aria-label="Spend">
          <div>
            <span className={s.muted}>Your spend today</span>
            <strong>
              {usd(config.spentTodayByMeUsd)} <span className={s.muted}>of {usd(config.dailyCapUsd)}</span>
            </strong>
          </div>
          <div>
            <span className={s.muted}>FastQue this month</span>
            <strong>
              {usd(config.spentThisMonthUsd)} <span className={s.muted}>of {usd(config.monthlyCapUsd)}</span>
            </strong>
          </div>
          <div>
            <span className={s.muted}>Model</span>
            <strong>{config.model}</strong>
          </div>
        </section>
      )}

      <form className={s.card} onSubmit={submit}>
        <fieldset className={s.fieldset}>
          <legend className={s.label}>Situation</legend>
          <div className={s.chips}>
            {VIDEO_STUDIO_SITUATIONS.map((id) => (
              <label key={id} className={situation === id ? `${s.chip} ${s.chipOn}` : s.chip}>
                <input type="radio" name="situation" value={id} checked={situation === id} onChange={() => setSituation(id)} />
                {VIDEO_STUDIO_SITUATION_LABEL[id]}
              </label>
            ))}
          </div>
        </fieldset>

        <label className={s.label} htmlFor="vs-prompt">
          What should happen in the shot?
        </label>
        <textarea
          id="vs-prompt"
          className={s.input}
          rows={4}
          maxLength={VIDEO_STUDIO_PROMPT_MAX}
          value={prompt}
          onChange={(e) => setPrompt(e.target.value)}
          placeholder="A barber finishes a sharp skin fade; the client smiles at the mirror. Slow push-in."
        />
        <p className={s.muted}>
          {prompt.length}/{VIDEO_STUDIO_PROMPT_MAX}. Don&rsquo;t name real or famous people, children, or other brands.
        </p>

        <div className={s.grid}>
          <label className={s.field}>
            <span className={s.label}>Shape</span>
            <select className={s.input} value={aspectRatio} onChange={(e) => setAspectRatio(e.target.value as VideoStudioAspectRatio)}>
              {VIDEO_STUDIO_ASPECT_RATIOS.map((a) => (
                <option key={a} value={a}>
                  {a === "16:9" ? "16:9 wide (desktop)" : "9:16 tall (phone)"}
                </option>
              ))}
            </select>
          </label>
          <label className={s.field}>
            <span className={s.label}>Length: {durationSeconds}s</span>
            <input
              type="range"
              min={VIDEO_STUDIO_MIN_SECONDS}
              max={VIDEO_STUDIO_MAX_SECONDS}
              value={durationSeconds}
              onChange={(e) => setDuration(Number(e.target.value))}
            />
          </label>
          <label className={s.field}>
            <span className={s.label}>Quality</span>
            <select className={s.input} value={resolution} onChange={(e) => setResolution(e.target.value as VideoStudioResolution)}>
              {VIDEO_STUDIO_RESOLUTIONS.map((r) => (
                <option key={r} value={r}>
                  {r === "1080p" ? "1080p (upscaled)" : "720p"}
                </option>
              ))}
            </select>
          </label>
        </div>

        <div className={s.estimate}>
          <span>Estimated cost</span>
          <strong>{usd(estimate)}</strong>
        </div>
        {overDaily && config && <p className={s.error}>This would go over your daily cap of {usd(config.dailyCapUsd)}.</p>}
        {overMonthly && config && <p className={s.error}>This would go over FastQue&rsquo;s monthly cap of {usd(config.monthlyCapUsd)}.</p>}

        <label className={s.confirm}>
          <input type="checkbox" checked={confirmed} onChange={(e) => setConfirmedFor(e.target.checked ? estimate : null)} />I agree to spend about {usd(estimate)} on
          this video.
        </label>

        <button type="submit" className={s.btn} disabled={!canSubmit}>
          {submitting ? "Starting…" : "Generate video"}
        </button>
        {submitError && <p className={s.error}>{submitError}</p>}
      </form>

      <section aria-label="Videos" className={s.section}>
        <h2 className={s.subtitle}>Videos</h2>
        {jobs.length === 0 && !loadError && <p className={s.muted}>No videos yet.</p>}
        <ul className={s.list}>
          {jobs.map((job) => (
            <JobCard key={job.id} job={job} onChange={(j) => setJobs((prev) => prev.map((x) => (x.id === j.id ? j : x)))} />
          ))}
        </ul>
      </section>
    </main>
  );
}
