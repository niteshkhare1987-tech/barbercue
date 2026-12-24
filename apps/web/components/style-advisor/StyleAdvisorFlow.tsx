"use client";

import { useEffect, useState } from "react";
import Image from "next/image";
import type { HairstylePreviewDto, StyleAdvisorAllowanceDto } from "@barbercue/shared";
import { getAllowance, keepLookForSalon, lookError, makeLooks } from "../../lib/style-advisor-api";
import { Button, LinkButton } from "../ui/Button";
import { SalonImage } from "../ui/SalonImage";
import { VoicePrompt } from "./VoicePrompt";
import { PhotoPicker } from "./PhotoPicker";
import { QueuedLook } from "./QueuedLook";
import styles from "./style-advisor.module.css";

const suggestions = [
  { name: "Textured pompadour", image: "pompadour", group: "Men", prompt: "A textured pompadour with volume at the front and tapered sides" },
  { name: "Textured crop", image: "crop", group: "Men", prompt: "A short textured crop with a soft fringe and clean tapered sides" },
  { name: "Salon blowout", image: "blowout-after", group: "Women", prompt: "A smooth, bouncy blowout with volume and soft curled ends" },
  { name: "Warm balayage", image: "balayage-after", group: "Women", prompt: "Warm caramel balayage with face-framing highlights and loose waves" },
  { name: "Layered haircut", image: "layered-cut-after", group: "Women", prompt: "Shoulder-length layers with a soft face-framing shape and rounded ends" },
] as const;

export function StyleAdvisorFlow() {
  const [allowance, setAllowance] = useState<StyleAdvisorAllowanceDto | null>(null);
  const [prompt, setPrompt] = useState("");
  const [filter, setFilter] = useState<"All" | "Women" | "Men">("All");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [results, setResults] = useState<HairstylePreviewDto[]>([]);
  const [kept, setKept] = useState<string | null>(null);
  const [jobId, setJobId] = useState<string | null>(null);
  const [keeping, setKeeping] = useState<string | null>(null);

  useEffect(() => {
    getAllowance().then(setAllowance).catch(() => setAllowance({ available: false, freePerDay: 0, freeLeftToday: 0, advisorRunImages: 3 }));
  }, []);

  async function make() {
    if (!file || busy) return;
    setBusy(true);
    setError(null);
    setKept(null);
    try {
      const out = await makeLooks(file, undefined, prompt.trim() || undefined);
      setJobId(out.jobId ?? null);
      setResults(out.results);
      if (allowance && typeof out.freeLeftToday === "number") setAllowance({ ...allowance, freeLeftToday: out.freeLeftToday });
    } catch (err) {
      setError(lookError(err));
    } finally {
      setBusy(false);
    }
  }

  async function keep(r: HairstylePreviewDto) {
    setKeeping(r.styleId);
    setError(null);
    try {
      await keepLookForSalon(r.previewUrl, r.styleName);
      setKept(r.styleId);
    } catch (err) {
      setError(lookError(err));
    } finally {
      setKeeping(null);
    }
  }

  const required = prompt.trim() ? 1 : (allowance?.advisorRunImages ?? 3);
  const enough = !!allowance?.available && allowance.freeLeftToday >= required;

  if (jobId) {
    return (
      <div>
        <QueuedLook jobId={jobId} />
        <div className={styles.startOverWrap}>
          <Button type="button" variant="outline" onClick={() => setJobId(null)}>Back</Button>
        </div>
      </div>
    );
  }

  if (results.length > 0) {
    return (
      <div>
        <p className={styles.resultsIntro}>Your new looks, made by AI on your own photo. The real cut depends on your hair and your barber.</p>
        <div className={styles.resultsGrid}>
          {results.map((r) => (
            <div key={r.styleId} className={styles.resultCard}>
              <SalonImage url={r.previewUrl} alt={`You with a ${r.styleName}`} aspectRatio="1 / 1" rounded={0} />
              <div className={styles.resultBody}>
                <p className={styles.resultName}>{r.styleName}</p>
                {kept === r.styleId ? (
                  <p className={styles.keptNote} role="status">✓ Your salon will see this at your next visit</p>
                ) : (
                  <Button type="button" variant="secondary" disabled={keeping !== null} onClick={() => void keep(r)}>
                    {keeping === r.styleId ? "Saving…" : "Show to my salon"}
                  </Button>
                )}
                <LinkButton href={r.styleId === "custom" ? "/search" : `/search?style=${encodeURIComponent(r.styleName)}`} variant="outline">Book this look</LinkButton>
              </div>
            </div>
          ))}
        </div>
        {error && <p className={styles.errorBanner}>{error}</p>}
        <div className={styles.startOverWrap}>
          <Button type="button" variant="outline" onClick={() => { setResults([]); setKept(null); }}>Make more looks</Button>
          <LinkButton href="/account/style-gallery" variant="outline">My Looks</LinkButton>
        </div>
      </div>
    );
  }

  return (
    <div className={styles.studioGrid}>
      <section className={styles.studioCard} aria-labelledby="look-ideas">
        <div className={styles.studioTop}>
          <h2 id="look-ideas">Find your inspiration</h2>
          <div className={styles.filters} aria-label="Filter suggested looks">
            {(["All", "Women", "Men"] as const).map((group) => (
              <button key={group} type="button" aria-pressed={filter === group} onClick={() => setFilter(group)}>{group}</button>
            ))}
          </div>
        </div>
        <div className={styles.suggestionGrid}>
          {suggestions.filter((look) => filter === "All" || look.group === filter).map((look) => (
            <button key={look.name} type="button" className={styles.suggestion} disabled={busy}
              aria-pressed={prompt === look.prompt} onClick={() => setPrompt(prompt === look.prompt ? "" : look.prompt)}>
              <Image src={`/landing/${look.image}.webp`} alt="" width={640} height={640} sizes="(max-width: 680px) 42vw, 220px" />
              <span>{look.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className={styles.studioCard} aria-labelledby="create-look">
        <h2 id="create-look">Create your look</h2>
        <div className={styles.photoWell}>
          <PhotoPicker id="style-advisor-file" file={file} onFile={setFile} onError={setError} disabled={busy} />
        </div>
        <div className={styles.promptHeading}>
          <label htmlFor="look-description">Describe your hairstyle</label>
          <VoicePrompt disabled={busy} onText={(text) => setPrompt(text.slice(0, 400))} />
        </div>
        <textarea id="look-description" className={styles.prompt} rows={3} maxLength={400} value={prompt}
          placeholder="Try: shoulder-length layers with soft waves…" disabled={busy} onChange={(event) => setPrompt(event.target.value)} />
        <p className={styles.hint}>Your browser may use its speech service to transcribe your voice. Review the text before generating.</p>
        {error && <p className={styles.errorBanner} role="alert">{error}</p>}
        <p className={styles.creditsNote} role="status">
          {!allowance ? "Checking your allowance…" : !allowance.available ? allowance.queued ? "Style previews are currently unavailable." : "Gemini previews are currently unavailable."
            : `${allowance.freeLeftToday} of ${allowance.freePerDay} free images left today.`}
        </p>
        <Button type="button" className={styles.generateButton} onClick={() => void make()} disabled={!enough || !file || busy}>
          {busy ? (allowance?.queued ? "Sending your photo…" : "Generating with Gemini…") : prompt.trim() ? "Generate my look" : `Surprise me with ${required} looks`}
        </Button>
        {allowance?.available && !enough && (
          <p className={styles.hint}>{allowance.freeLeftToday ? "Choose or describe a hairstyle to make one image." : "Your free looks reset tomorrow."}</p>
        )}
        {allowance && <p className={styles.privacyNote}>{allowance.queued ? "Your photo is sent to FastQue's own computer only to make this look, and is not kept. The finished picture is saved in My Looks."
          : "Gemini uses your photo and hairstyle description to make your preview. FastQue stores a result only when you save it."}</p>}
      </section>
    </div>
  );
}
