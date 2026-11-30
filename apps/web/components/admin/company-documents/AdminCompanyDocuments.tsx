"use client";

import { useCallback, useEffect, useRef, useState, type DragEvent } from "react";
import {
  COMPANY_DOCUMENT_ACCEPT,
  COMPANY_DOCUMENT_MAX_BYTES,
  COMPANY_DOCUMENT_PATHS as P,
  COMPANY_DOCUMENT_PREVIEWABLE,
  formatFileSize,
  type CompanyDocumentArchivedDto,
  type CompanyDocumentDto,
  type CompanyDocumentSlotDto,
  type CompanyDocumentVersionDto,
  type CompanyDocumentsOverviewDto,
} from "@barbercue/shared";
import { apiFetch, apiFetchBlob, ApiError } from "../../../lib/api";
import { Badge, Banner, Btn, Card, Dialog, Field, PageHead, Skeleton } from "../../owner/parts";
import ui from "../../owner/owner.module.css";
import css from "./company-documents.module.css";

const ROOT = P.root;
const fileUrl = (versionId: string, download: boolean) => `${ROOT}/${P.versions}/${versionId}/${P.file}${download ? "?download=1" : ""}`;
const errorText = (err: unknown, fallback = "That did not go through. Please try again.") =>
  err instanceof ApiError ? err.message || fallback : fallback;
const when = (iso: string) =>
  new Intl.DateTimeFormat("en-IN", { timeZone: "Asia/Kolkata", day: "numeric", month: "short", year: "numeric", hour: "numeric", minute: "2-digit" }).format(
    new Date(iso),
  );

/** Client-side size check only to save a wasted upload; the server checks the bytes and the size again. */
function tooBig(file: File): string | null {
  return file.size > COMPANY_DOCUMENT_MAX_BYTES ? `“${file.name}” is ${formatFileSize(file.size)}. Files can be up to 10 MB.` : null;
}

async function openPreview(versionId: string) {
  // Open the tab synchronously (popup blockers), then point it at the fetched file.
  const tab = window.open("", "_blank");
  try {
    const { blob } = await apiFetchBlob(fileUrl(versionId, false));
    const url = URL.createObjectURL(blob);
    if (tab) {
      tab.opener = null;
      tab.location.href = url;
    } else window.open(url, "_blank", "noopener");
    setTimeout(() => URL.revokeObjectURL(url), 60_000);
  } catch (err) {
    tab?.close();
    throw err;
  }
}

async function saveFile(path: string, fallbackName: string) {
  const { blob, filename } = await apiFetchBlob(path);
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = filename ?? fallbackName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

type Run = (work: () => Promise<unknown>, done?: string) => Promise<boolean>;

function VersionLine({ v, run }: { v: CompanyDocumentVersionDto; run: Run }) {
  return (
    <li className={css.historyItem}>
      <span className={css.historyText}>
        v{v.version} · {v.fileName} · {formatFileSize(v.sizeBytes)} · {v.uploadedBy?.name ?? "FastQue admin"}, {when(v.uploadedAt)}
      </span>
      <span className={css.actions}>
        {COMPANY_DOCUMENT_PREVIEWABLE.includes(v.mimeType) && (
          <Btn small variant="quiet" icon="eye" onClick={() => void run(() => openPreview(v.id))} aria-label={`View version ${v.version} of ${v.fileName}`}>
            View
          </Btn>
        )}
        <Btn small variant="quiet" icon="download" onClick={() => void run(() => saveFile(fileUrl(v.id, true), v.fileName))} aria-label={`Download version ${v.version} of ${v.fileName}`}>
          Download
        </Btn>
      </span>
    </li>
  );
}

function History({ previous, archived, run }: { previous: CompanyDocumentVersionDto[]; archived: CompanyDocumentArchivedDto[]; run: Run }) {
  if (!previous.length && !archived.length) return <p className={css.boxHint}>No earlier versions.</p>;
  return (
    <ul className={css.history}>
      {previous.length > 0 && <li className={css.historyLabel}>Earlier versions</li>}
      {previous.map((v) => (
        <VersionLine key={v.id} v={v} run={run} />
      ))}
      {archived.map((a) => (
        <li key={a.id}>
          <p className={css.historyLabel}>
            Removed {when(a.removedAt)}
            {a.removedBy ? ` by ${a.removedBy.name}` : ""}
            {a.title ? ` · ${a.title}` : ""}
          </p>
          <ul className={css.history} style={{ borderTop: 0, paddingTop: 4 }}>
            {a.versions.map((v) => (
              <VersionLine key={v.id} v={v} run={run} />
            ))}
          </ul>
        </li>
      ))}
    </ul>
  );
}

/** One box: shows the current file, and takes a new file by button or drag and drop. */
function DocumentBox({
  title,
  hint,
  doc,
  archived,
  uploadPath,
  storageReady,
  run,
  onRemove,
}: {
  title: string;
  hint?: string;
  doc: CompanyDocumentDto | null;
  archived: CompanyDocumentArchivedDto[];
  uploadPath: string;
  storageReady: boolean;
  run: Run;
  onRemove: (doc: CompanyDocumentDto, title: string) => void;
}) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const [drag, setDrag] = useState(false);
  const [showHistory, setShowHistory] = useState(false);
  const historyCount = (doc?.previous.length ?? 0) + archived.reduce((n, a) => n + a.versions.length, 0);

  async function send(file: File) {
    const problem = tooBig(file);
    if (problem) return void run(() => Promise.reject(new Error(problem)));
    const body = new FormData();
    body.append("file", file);
    setBusy(true);
    await run(() => apiFetch(uploadPath, { method: "POST", body }), doc ? `${title}: new version uploaded. The earlier file is kept in history.` : `${title} uploaded.`);
    setBusy(false);
  }

  const onDrop = (e: DragEvent) => {
    e.preventDefault();
    setDrag(false);
    const file = e.dataTransfer.files?.[0];
    if (file && storageReady && !busy) void send(file);
  };

  const v = doc?.current;
  return (
    <article
      className={`${css.box} ${doc ? "" : css.boxEmpty} ${drag ? css.boxDrag : ""}`}
      aria-label={title}
      onDragOver={(e) => {
        if (!storageReady) return;
        e.preventDefault();
        setDrag(true);
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={onDrop}
    >
      <div className={css.boxHead}>
        <div>
          <h3 className={css.boxTitle}>{title}</h3>
          {hint && <p className={css.boxHint}>{hint}</p>}
        </div>
        {doc ? <Badge tone="ok">v{v!.version}</Badge> : <Badge tone="neutral">Missing</Badge>}
      </div>

      {v ? (
        <div className={css.file}>
          <span className={css.fileName}>{v.fileName}</span>
          <span className={css.fileMeta}>
            {formatFileSize(v.sizeBytes)} · uploaded by {v.uploadedBy?.name ?? "FastQue admin"}
          </span>
          <span className={css.fileMeta}>{when(v.uploadedAt)}</span>
        </div>
      ) : (
        <p className={css.boxHint}>Nothing uploaded yet. Choose a file or drop it here (PDF, image, Word or Excel, up to 10 MB).</p>
      )}

      <input
        ref={input}
        type="file"
        accept={COMPANY_DOCUMENT_ACCEPT}
        className={css.hiddenInput}
        tabIndex={-1}
        aria-hidden="true"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void send(file);
        }}
      />

      <div className={css.actions}>
        {v && COMPANY_DOCUMENT_PREVIEWABLE.includes(v.mimeType) && (
          <Btn small icon="eye" onClick={() => void run(() => openPreview(v.id))} aria-label={`View ${title}`}>
            View
          </Btn>
        )}
        {v && (
          <Btn small icon="download" onClick={() => void run(() => saveFile(fileUrl(v.id, true), v.fileName))} aria-label={`Download ${title}`}>
            Download
          </Btn>
        )}
        <Btn
          small
          variant={doc ? "secondary" : "primary"}
          icon={doc ? "refresh" : "plus"}
          disabled={busy || !storageReady}
          onClick={() => input.current?.click()}
          aria-label={`${doc ? "Replace" : "Upload"} ${title}`}
        >
          {busy ? "Uploading…" : doc ? "Replace" : "Upload"}
        </Btn>
        {doc && (
          <Btn small variant="quiet" onClick={() => onRemove(doc, title)} aria-label={`Remove ${title}`}>
            Remove
          </Btn>
        )}
        {historyCount > 0 && (
          <Btn small variant="quiet" icon="clock" aria-expanded={showHistory} onClick={() => setShowHistory((s) => !s)}>
            History ({historyCount})
          </Btn>
        )}
      </div>
      {showHistory && <History previous={doc?.previous ?? []} archived={archived} run={run} />}
    </article>
  );
}

function MiscAdd({ storageReady, run }: { storageReady: boolean; run: Run }) {
  const [title, setTitle] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  async function add() {
    if (!file || !title.trim()) return;
    const problem = tooBig(file);
    if (problem) return void run(() => Promise.reject(new Error(problem)));
    const body = new FormData();
    body.append("title", title.trim());
    body.append("file", file);
    setBusy(true);
    const ok = await run(() => apiFetch(`${ROOT}/${P.misc}`, { method: "POST", body }), `“${title.trim()}” added to Miscellaneous.`);
    setBusy(false);
    if (ok) {
      setTitle("");
      setFile(null);
      if (input.current) input.current.value = "";
    }
  }

  return (
    <form
      className={css.miscForm}
      onSubmit={(e) => {
        e.preventDefault();
        void add();
      }}
    >
      <Field label="Document title" htmlFor="misc-title">
        <input id="misc-title" className={ui.input} value={title} maxLength={120} placeholder="e.g. Office rent agreement" onChange={(e) => setTitle(e.target.value)} />
      </Field>
      <Field label="File" htmlFor="misc-file">
        <input id="misc-file" ref={input} className={ui.input} type="file" accept={COMPANY_DOCUMENT_ACCEPT} onChange={(e) => setFile(e.target.files?.[0] ?? null)} />
      </Field>
      <div>
        <Btn type="submit" variant="primary" icon="plus" disabled={busy || !storageReady || !file || !title.trim()}>
          {busy ? "Uploading…" : "Add document"}
        </Btn>
      </div>
    </form>
  );
}

/**
 * Admin → Company Documents: one box per statutory/banking document plus Miscellaneous. Files are private:
 * every view and download goes through the authenticated admin API, which also audits it.
 */
export function AdminCompanyDocuments() {
  const [data, setData] = useState<CompanyDocumentsOverviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [zipping, setZipping] = useState(false);
  const [removing, setRemoving] = useState<{ doc: CompanyDocumentDto; title: string } | null>(null);

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<CompanyDocumentsOverviewDto>(ROOT));
    } catch (err) {
      setError(errorText(err, "Could not load company documents."));
    }
  }, []);
  useEffect(() => {
    let alive = true;
    apiFetch<CompanyDocumentsOverviewDto>(ROOT)
      .then((d) => alive && setData(d))
      .catch((err) => alive && setError(errorText(err, "Could not load company documents.")));
    return () => {
      alive = false;
    };
  }, []);

  const run: Run = useCallback(
    async (work, done) => {
      setError(null);
      setNotice(null);
      try {
        await work();
        if (done) {
          setNotice(done);
          await load();
        }
        return true;
      } catch (err) {
        setError(err instanceof ApiError ? errorText(err) : err instanceof Error && err.message ? err.message : errorText(err));
        return false;
      }
    },
    [load],
  );

  const slots: CompanyDocumentSlotDto[] = data?.slots ?? [];
  const uploaded = slots.filter((s) => s.document).length;
  const total = uploaded + (data?.miscellaneous.length ?? 0);

  async function downloadAll() {
    setZipping(true);
    await run(() => saveFile(`${ROOT}/${P.downloadAll}`, "fastque-company-documents.zip"));
    setZipping(false);
  }

  return (
    <main className={ui.grid} aria-labelledby="company-docs-title">
      <PageHead
        eyebrow="Settings"
        title="Company documents"
        sub="AOA, MOA, PAN, TAN, GST, bank details and the company's other papers, in one private place. Replacing a file keeps the old one in history."
        actions={
          <Btn variant="primary" icon="download" disabled={!total || zipping} onClick={() => void downloadAll()}>
            {zipping ? "Preparing ZIP…" : `Download all${total ? ` (${total})` : ""}`}
          </Btn>
        }
      />
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="ok">{notice}</Banner>}
      {data && !data.storageConfigured && (
        <Banner tone="warn">Uploads are switched off because private file storage is not configured on the server. Existing files cannot be opened either.</Banner>
      )}

      {!data ? (
        !error && <Skeleton height={320} />
      ) : (
        <>
          <Card title="Statutory & banking documents" sub={`${uploaded} of ${slots.length} boxes filled`}>
            <div className={css.boxes}>
              {slots.map((s) => (
                <DocumentBox
                  key={s.type}
                  title={s.label}
                  hint={s.hint}
                  doc={s.document}
                  archived={s.archived}
                  uploadPath={`${ROOT}/${P.slots}/${s.type}`}
                  storageReady={data.storageConfigured}
                  run={run}
                  onRemove={(doc, title) => setRemoving({ doc, title })}
                />
              ))}
            </div>
          </Card>

          <Card title="Miscellaneous" sub="Everything else: agreements, licences, letters. Give each file a title.">
            <MiscAdd storageReady={data.storageConfigured} run={run} />
            {data.miscellaneous.length > 0 || data.archivedMiscellaneous.length > 0 ? (
              <div className={css.miscList}>
                {data.miscellaneous.map((d) => (
                  <DocumentBox
                    key={d.id}
                    title={d.title ?? "Untitled document"}
                    doc={d}
                    archived={[]}
                    uploadPath={`${ROOT}/${P.misc}/${d.id}`}
                    storageReady={data.storageConfigured}
                    run={run}
                    onRemove={(doc, title) => setRemoving({ doc, title })}
                  />
                ))}
              </div>
            ) : (
              <p className={ui.hint} style={{ marginTop: 12 }}>
                No miscellaneous documents yet.
              </p>
            )}
            {data.archivedMiscellaneous.length > 0 && (
              <details style={{ marginTop: 14 }}>
                <summary className={ui.hint} style={{ cursor: "pointer" }}>
                  Removed miscellaneous documents ({data.archivedMiscellaneous.length})
                </summary>
                <History previous={[]} archived={data.archivedMiscellaneous} run={run} />
              </details>
            )}
          </Card>
        </>
      )}

      {removing && (
        <Dialog title={`Remove ${removing.title}?`} onClose={() => setRemoving(null)}>
          <p className={ui.hint}>
            The box will be empty again. The file and all its versions are kept in history and can still be downloaded. This is recorded in the audit log.
          </p>
          <div className={css.actions} style={{ marginTop: 14 }}>
            <Btn
              variant="danger"
              onClick={() => {
                const { doc, title } = removing;
                setRemoving(null);
                void run(() => apiFetch(`${ROOT}/${P.documents}/${doc.id}`, { method: "DELETE" }), `${title} removed. Its files are kept in history.`);
              }}
            >
              Remove
            </Btn>
            <Btn variant="quiet" onClick={() => setRemoving(null)}>
              Cancel
            </Btn>
          </div>
        </Dialog>
      )}
    </main>
  );
}
