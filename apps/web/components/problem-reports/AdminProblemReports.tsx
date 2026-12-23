"use client";

import { useCallback, useEffect, useState } from "react";
import {
  PROBLEM_REPORT_PATHS as P,
  PROBLEM_REPORT_STATUSES,
  PROBLEM_REPORT_STATUS_LABEL,
  type ProblemReportAdminDto,
  type ProblemReportListDto,
  type ProblemReportPriority,
  type ProblemReportStatus,
} from "@barbercue/shared";
import { apiFetch } from "../../lib/api";
import { errorText, ReportImage, StatusPill } from "./ReportProblem";
import s from "./problem-reports.module.css";

const TABS: { id: ProblemReportPriority; label: string }[] = [
  { id: "CO_FOUNDER", label: "Co-founder issues" },
  { id: "GENERAL", label: "General issues" },
];

function Detail({ report, onChange }: { report: ProblemReportAdminDto; onChange: (r: ProblemReportAdminDto) => void }) {
  const [reply, setReply] = useState("");
  const [note, setNote] = useState(report.internalNote ?? "");
  const [category, setCategory] = useState(report.category ?? "");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function run(fn: () => Promise<ProblemReportAdminDto>) {
    setBusy(true);
    setError(null);
    try {
      onChange(await fn());
    } catch (e) {
      setError(errorText(e));
    } finally {
      setBusy(false);
    }
  }
  const json = { "Content-Type": "application/json" };
  const patch = (body: Record<string, unknown>) =>
    run(() => apiFetch(`${P.adminRoot}/${report.id}`, { method: "PATCH", headers: json, body: JSON.stringify(body) }));

  return (
    <div className={s.thread}>
      <div className={s.meta}>
        <span>By {report.reporter.label}</span>
        <span>{report.reporter.roles.join(", ") || "no role"}</span>
        {report.pageUrl && <span>Page {report.pageUrl}</span>}
        {report.platform && <span>{report.platform}{report.appVersion ? ` ${report.appVersion}` : ""}</span>}
        <span>{new Date(report.createdAt).toLocaleString("en-IN")}</span>
      </div>
      {report.images.length > 0 && (
        <div className={s.thumbs}>
          {report.images.map((img, i) => (
            <ReportImage key={img.id} path={`${P.adminRoot}/${P.images}/${img.id}`} alt={`Screenshot ${i + 1} of report ${report.number}`} />
          ))}
        </div>
      )}
      {report.messages.map((m) => (
        <div key={m.id} className={`${s.msg} ${m.from === "FASTQUE" ? s.msgMe : s.msgTeam}`}>
          <span className={s.msgWho}>{m.from === "FASTQUE" ? "FastQue team" : "Reporter"}</span>
          <p>{m.body}</p>
          <time className={s.muted}>{new Date(m.createdAt).toLocaleString("en-IN")}</time>
        </div>
      ))}
      <div className={s.replyRow}>
        <textarea className={s.input} rows={2} maxLength={2000} value={reply} onChange={(e) => setReply(e.target.value)} placeholder="Reply to the reporter (they see this)…" aria-label="Reply to reporter" />
        <button
          type="button"
          className={s.btn}
          disabled={busy || !reply.trim()}
          onClick={() =>
            void run(async () => {
              const r = await apiFetch<ProblemReportAdminDto>(`${P.adminRoot}/${report.id}/${P.messages}`, { method: "POST", headers: json, body: JSON.stringify({ body: reply.trim() }) });
              setReply("");
              return r;
            })
          }
        >
          Send reply
        </button>
      </div>
      <div className={s.grid2}>
        <label className={s.thread}>
          <span className={s.label}>Status</span>
          <select className={s.select} value={report.status} disabled={busy} onChange={(e) => void patch({ status: e.target.value as ProblemReportStatus })}>
            {PROBLEM_REPORT_STATUSES.map((st) => (
              <option key={st} value={st}>{PROBLEM_REPORT_STATUS_LABEL[st]}</option>
            ))}
          </select>
        </label>
        <label className={s.thread}>
          <span className={s.label}>Category</span>
          <input className={s.input} maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} onBlur={() => category !== (report.category ?? "") && void patch({ category: category.trim() || null })} placeholder="e.g. Booking, Login, Payments" />
        </label>
      </div>
      <label className={s.thread}>
        <span className={s.label}>Team note (private, the reporter never sees it)</span>
        <textarea className={s.input} rows={3} maxLength={4000} value={note} onChange={(e) => setNote(e.target.value)} onBlur={() => note !== (report.internalNote ?? "") && void patch({ internalNote: note.trim() || null })} />
      </label>
      {report.fixReference && <p className={s.muted}>Fix: {report.fixReference}</p>}
      {error && <p role="alert" className={s.error}>{error}</p>}
    </div>
  );
}

export function AdminProblemReports() {
  const [tab, setTab] = useState<ProblemReportPriority>("CO_FOUNDER");
  const [status, setStatus] = useState<ProblemReportStatus | "">("");
  const [items, setItems] = useState<ProblemReportAdminDto[] | null>(null);
  const [cursor, setCursor] = useState<string | null>(null);
  const [open, setOpen] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(
    async (after?: string) => {
      setError(null);
      const q = new URLSearchParams({ priority: tab });
      if (status) q.set("status", status);
      if (after) q.set("cursor", after);
      try {
        const page = await apiFetch<ProblemReportListDto<ProblemReportAdminDto>>(`${P.adminRoot}?${q}`);
        setItems((cur) => (after ? [...(cur ?? []), ...page.items] : page.items));
        setCursor(page.nextCursor);
      } catch (e) {
        setError(errorText(e));
        setItems([]);
      }
    },
    [tab, status],
  );

  useEffect(() => {
    setItems(null);
    void load();
  }, [load]);

  return (
    <main className={s.page} style={{ maxWidth: "var(--fq-page-max-width, 1000px)" }}>
      <h1 className={s.title}>FastQue Issue DropBox</h1>
      <p className={s.lead}>Issues dropped from inside FastQue, with screenshots. Co-founder issues are handled first.</p>
      <a className={s.btn} href="/issue-dropbox" target="_blank" rel="noopener noreferrer">
        + Drop an issue
      </a>
      <div className={s.tabs} role="tablist">
        {TABS.map((t) => (
          <button key={t.id} type="button" role="tab" aria-selected={tab === t.id} className={`${s.tab} ${tab === t.id ? s.tabOn : ""}`} onClick={() => setTab(t.id)}>
            {t.label}
          </button>
        ))}
        <select className={s.select} value={status} onChange={(e) => setStatus(e.target.value as ProblemReportStatus | "")} aria-label="Filter by status">
          <option value="">All statuses</option>
          {PROBLEM_REPORT_STATUSES.map((st) => (
            <option key={st} value={st}>{PROBLEM_REPORT_STATUS_LABEL[st]}</option>
          ))}
        </select>
      </div>
      {error && <p role="alert" className={s.error}>{error}</p>}
      {items === null && <p className={s.muted}>Loading…</p>}
      {items?.length === 0 && <p className={s.muted}>No reports here.</p>}
      <ul className={s.list}>
        {items?.map((r) => (
          <li key={r.id} className={s.card}>
            <button type="button" className={s.itemHead} onClick={() => setOpen(open === r.id ? null : r.id)} aria-expanded={open === r.id}>
              <strong>#{r.number}</strong>
              {r.priority === "CO_FOUNDER" && <span className={s.priority}>Co-founder</span>}
              {r.category && <span className={s.muted}>{r.category}</span>}
              <span className={open === r.id ? s.itemTextOpen : s.itemText}>{r.description}</span>
              <StatusPill status={r.status} />
            </button>
            {open === r.id && <Detail report={r} onChange={(u) => setItems((cur) => cur?.map((x) => (x.id === u.id ? u : x)) ?? null)} />}
          </li>
        ))}
      </ul>
      {cursor && <button type="button" className={s.btnGhost} onClick={() => void load(cursor)}>Load more</button>}
    </main>
  );
}
