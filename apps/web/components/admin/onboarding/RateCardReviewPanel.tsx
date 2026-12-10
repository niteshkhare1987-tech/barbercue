"use client";

import { useCallback, useEffect, useState } from "react";
import {
  RATE_CARD_DURATION_SOURCE_LABEL,
  RATE_CARD_IMPORT_STATUS_LABEL,
  RATE_CARD_PATHS,
  RATE_CARD_PRICE_KIND_LABEL,
  rateCardPriceProblem,
  rateCardPriceText,
  type RateCardDraftServiceDto,
  type RateCardDraftUpdateInput,
  type RateCardImportDto,
  type RateCardOverviewDto,
  type RateCardPriceKind,
  type RateCardPublishResultDto,
} from "@barbercue/shared";
import { ApiError, apiFetch } from "../../../lib/api";
import { Button } from "../../ui/Button";
import css from "./RateCardReviewPanel.module.css";

/** Polls while a rate card is still being read in the background. */
export const RATE_CARD_POLL_MS = 5000;

interface Props {
  /** API base for the application, e.g. admin/onboarding-applications/<id>. */
  base: string;
}

const STATUS_CLASS: Record<string, string> = {
  QUEUED: css.pending,
  RUNNING: css.pending,
  SUCCEEDED: css.ok,
  REJECTED: css.warn,
  FAILED: css.bad,
  UNAVAILABLE: css.warn,
};

const ITEM_STATUS_LABEL: Record<RateCardDraftServiceDto["status"], string> = {
  PENDING: "To review",
  ACCEPTED: "Accepted",
  REJECTED: "Rejected",
  PUBLISHED: "Published",
};

function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : "Something went wrong. Try again.";
}

function busyOf(imports: RateCardImportDto[]): boolean {
  return imports.some((i) => i.status === "QUEUED" || i.status === "RUNNING");
}

interface EditState {
  serviceName: string;
  variant: string;
  priceKind: RateCardPriceKind;
  priceMin: string;
  priceMax: string;
  durationMinutes: string;
}

function editStateOf(item: RateCardDraftServiceDto): EditState {
  return {
    serviceName: item.serviceName,
    variant: item.variant ?? "",
    priceKind: item.priceKind,
    priceMin: item.priceMin === null ? "" : String(Number(item.priceMin)),
    priceMax: item.priceMax === null ? "" : String(Number(item.priceMax)),
    durationMinutes: item.durationMinutes === null ? "" : String(item.durationMinutes),
  };
}

const toNum = (v: string): number | null => (v.trim() === "" ? null : Number(v));

/** Builds the PATCH body from the editor; null when the values are not valid yet. */
export function editPayload(edit: EditState): { body: RateCardDraftUpdateInput | null; problem: string | null } {
  const min = edit.priceKind === "UNCLEAR" ? null : toNum(edit.priceMin);
  const max = edit.priceKind === "RANGE" ? toNum(edit.priceMax) : null;
  const duration = toNum(edit.durationMinutes);
  if (!edit.serviceName.trim()) return { body: null, problem: "Enter the service name." };
  if ((min !== null && !(min > 0)) || (max !== null && !(max > 0))) return { body: null, problem: "Prices must be more than 0." };
  if (duration !== null && !(Number.isInteger(duration) && duration >= 5 && duration <= 600))
    return { body: null, problem: "Duration must be 5–600 whole minutes." };
  const problem = edit.priceKind === "UNCLEAR" ? null : rateCardPriceProblem(edit.priceKind, min, max);
  if (problem) return { body: null, problem };
  return {
    body: {
      serviceName: edit.serviceName.trim(),
      variant: edit.variant.trim() || null,
      priceKind: edit.priceKind,
      priceMin: min,
      priceMax: max,
      durationMinutes: duration,
    },
    problem: null,
  };
}

export function RateCardReviewPanel({ base }: Props) {
  const [data, setData] = useState<RateCardOverviewDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [editing, setEditing] = useState<string | null>(null);
  const [edit, setEdit] = useState<EditState | null>(null);
  const url = `${base}/${RATE_CARD_PATHS.rateCards}`;

  const load = useCallback(async () => {
    try {
      setData(await apiFetch<RateCardOverviewDto>(url));
    } catch (err) {
      setError(errorText(err));
    }
  }, [url]);

  useEffect(() => {
    // Deferred one tick (same pattern as the review page) so state updates never run in the effect body.
    const timer = setTimeout(() => void load(), 0);
    return () => clearTimeout(timer);
  }, [load]);

  const reading = !!data && busyOf(data.imports);
  useEffect(() => {
    if (!reading) return;
    const t = setInterval(() => void load(), RATE_CARD_POLL_MS);
    return () => clearInterval(t);
  }, [reading, load]);

  const replaceItem = (item: RateCardDraftServiceDto) =>
    setData((d) =>
      d && {
        ...d,
        imports: d.imports.map((imp) => ({ ...imp, items: imp.items.map((i) => (i.id === item.id ? item : i)) })),
      },
    );

  const patch = async (item: RateCardDraftServiceDto, body: RateCardDraftUpdateInput, key: string) => {
    setBusy(key);
    setError(null);
    try {
      const updated = await apiFetch<RateCardDraftServiceDto>(`${url}/${RATE_CARD_PATHS.items}/${item.id}`, {
        method: "PATCH",
        body: JSON.stringify(body),
      });
      replaceItem(updated);
      if (editing === item.id) {
        setEditing(null);
        setEdit(null);
      }
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const retry = async (imp: RateCardImportDto) => {
    setBusy(`retry-${imp.id}`);
    setError(null);
    try {
      setData(await apiFetch<RateCardOverviewDto>(`${url}/${imp.id}/${RATE_CARD_PATHS.retry}`, { method: "POST", body: "{}" }));
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  const publish = async () => {
    setBusy("publish");
    setError(null);
    setNotice(null);
    try {
      const result = await apiFetch<RateCardPublishResultDto>(`${url}/${RATE_CARD_PATHS.publish}`, { method: "POST", body: "{}" });
      setData(result.overview);
      setNotice(
        `Published ${result.published} service${result.published === 1 ? "" : "s"} to the salon.` +
          (result.skippedExisting.length ? ` Already on the menu, not added again: ${result.skippedExisting.join(", ")}.` : ""),
      );
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(null);
    }
  };

  if (!data) {
    return (
      <section className={css.panel} aria-label="Rate card drafts">
        <h2>Rate card drafts</h2>
        {error ? <p role="alert" className={css.bad}>{error}</p> : <p className={css.muted}>Loading…</p>}
      </section>
    );
  }

  const items = data.imports.flatMap((i) => i.items);
  const accepted = items.filter((i) => i.status === "ACCEPTED");
  const toReview = items.filter((i) => i.status === "PENDING");

  return (
    <section className={css.panel} aria-label="Rate card drafts">
      <h2>Rate card drafts ({items.length})</h2>
      <p className={css.muted}>
        Read automatically from the menu / rate-card photos when the application was submitted. These are drafts: nothing is
        shown to customers until you publish it.
      </p>
      {!data.enabled && (
        <p className={css.warn} data-testid="rate-card-disabled">
          Automatic rate-card reading is switched off on the server. Photos are kept; re-run them after it is switched on.
        </p>
      )}
      {error && <p role="alert" className={css.bad}>{error}</p>}
      {notice && <p role="status" className={css.ok}>{notice}</p>}

      {data.imports.length === 0 && (
        <p className={css.muted} data-testid="rate-card-empty">No rate card has been read for this application yet.</p>
      )}

      {data.imports.map((imp) => (
        <div key={imp.id} className={css.importBlock} data-testid={`rate-card-import-${imp.id}`}>
          <div className={css.importHead}>
            <strong>{imp.mediaFilename ?? "Removed photo"}</strong>
            <span className={STATUS_CLASS[imp.status]} data-testid="rate-card-status">
              {RATE_CARD_IMPORT_STATUS_LABEL[imp.status]}
            </span>
            {data.canEdit && imp.retryable && (
              <Button variant="outline" disabled={busy !== null} onClick={() => void retry(imp)}>
                {busy === `retry-${imp.id}` ? "Queuing…" : "Read again"}
              </Button>
            )}
          </div>
          {imp.statusMessage && <p className={imp.status === "FAILED" ? css.bad : css.warn}>{imp.statusMessage}</p>}
          {imp.skippedCount > 0 && (
            <p className={css.muted}>
              Skipped {imp.skippedCount} non-salon item{imp.skippedCount === 1 ? "" : "s"}: {imp.skippedNames.join(", ")}
            </p>
          )}
          {imp.model && (
            <p className={css.meta}>
              {imp.modelVersion ?? imp.model}
              {imp.inputTokens !== null && ` · ${imp.inputTokens.toLocaleString("en-IN")} in / ${(imp.outputTokens ?? 0).toLocaleString("en-IN")} out tokens`}
              {imp.estimatedCostUsd !== null && ` · about US$${Number(imp.estimatedCostUsd).toFixed(4)}`}
            </p>
          )}

          {imp.items.length > 0 && (
            <table className={css.table}>
              <thead>
                <tr>
                  <th>Service</th>
                  <th>Price</th>
                  <th>Duration</th>
                  <th>Status</th>
                  {data.canEdit && <th aria-label="Actions" />}
                </tr>
              </thead>
              <tbody>
                {imp.items.map((item) =>
                  editing === item.id && edit ? (
                    <tr key={item.id}>
                      <td colSpan={data.canEdit ? 5 : 4}>
                        <EditRow
                          item={item}
                          edit={edit}
                          setEdit={setEdit}
                          busy={busy === `edit-${item.id}`}
                          onCancel={() => {
                            setEditing(null);
                            setEdit(null);
                          }}
                          onSave={(body) => void patch(item, body, `edit-${item.id}`)}
                        />
                      </td>
                    </tr>
                  ) : (
                    <tr key={item.id} className={item.status === "REJECTED" ? css.rejected : undefined} data-testid={`rate-card-item-${item.id}`}>
                      <td>
                        {item.serviceName}
                        {item.variant && <span className={css.variant}> · {item.variant}</span>}
                        <small className={css.sub}>{[item.category, item.gender].filter(Boolean).join(" · ")}</small>
                        {item.needsReview && (
                          <small className={css.warn} data-testid="needs-review">
                            Needs review{item.reviewReasons.length ? `: ${item.reviewReasons.join(" ")}` : ""}
                          </small>
                        )}
                      </td>
                      <td>
                        <span data-testid="price">{rateCardPriceText(item.priceKind, item.priceMin, item.priceMax)}</span>
                        <small className={css.sub}>
                          {RATE_CARD_PRICE_KIND_LABEL[item.priceKind]}
                          {item.priceText && ` · printed “${item.priceText}”`}
                        </small>
                      </td>
                      <td>
                        <span data-testid="duration">{item.durationMinutes === null ? "—" : `${item.durationMinutes} min`}</span>
                        <small
                          className={item.durationSource === "ESTIMATED" ? css.estimated : css.sub}
                          title={item.durationBasis ?? undefined}
                          data-testid="duration-source"
                        >
                          {RATE_CARD_DURATION_SOURCE_LABEL[item.durationSource]}
                          {item.durationSource === "ESTIMATED" && item.durationBasis ? ` (${item.durationBasis})` : ""}
                        </small>
                      </td>
                      <td>{ITEM_STATUS_LABEL[item.status]}</td>
                      {data.canEdit && (
                        <td className={css.actions}>
                          {item.status !== "PUBLISHED" && (
                            <>
                              <button
                                type="button"
                                disabled={busy !== null}
                                onClick={() => {
                                  setEditing(item.id);
                                  setEdit(editStateOf(item));
                                }}
                              >
                                Edit
                              </button>
                              {item.status !== "ACCEPTED" && (
                                <button
                                  type="button"
                                  disabled={busy !== null || !item.publishable}
                                  title={item.publishable ? undefined : "Enter the price and duration first"}
                                  onClick={() => void patch(item, { status: "ACCEPTED" }, `accept-${item.id}`)}
                                >
                                  Accept
                                </button>
                              )}
                              {item.status !== "REJECTED" && (
                                <button
                                  type="button"
                                  disabled={busy !== null}
                                  onClick={() => void patch(item, { status: "REJECTED" }, `reject-${item.id}`)}
                                >
                                  Reject
                                </button>
                              )}
                            </>
                          )}
                        </td>
                      )}
                    </tr>
                  ),
                )}
              </tbody>
            </table>
          )}
        </div>
      ))}

      {items.length > 0 && (
        <div className={css.footer}>
          <span className={css.muted}>
            {toReview.length} to review · {accepted.length} accepted · {items.filter((i) => i.status === "PUBLISHED").length} published
          </span>
          {data.canEdit && (
            <Button disabled={busy !== null || !accepted.length || !data.salonId} onClick={() => void publish()}>
              {busy === "publish" ? "Publishing…" : `Publish ${accepted.length} accepted`}
            </Button>
          )}
        </div>
      )}
      {data.canEdit && items.length > 0 && !data.salonId && (
        <p className={css.muted} data-testid="publish-needs-salon">
          Publishing opens after the application is approved, when the salon is created.
        </p>
      )}
    </section>
  );
}

function EditRow({
  item,
  edit,
  setEdit,
  busy,
  onSave,
  onCancel,
}: {
  item: RateCardDraftServiceDto;
  edit: EditState;
  setEdit: (e: EditState) => void;
  busy: boolean;
  onSave: (body: RateCardDraftUpdateInput) => void;
  onCancel: () => void;
}) {
  const { body, problem } = editPayload(edit);
  const set = (patch: Partial<EditState>) => setEdit({ ...edit, ...patch });
  const id = (k: string) => `rc-${item.id}-${k}`;
  return (
    <form
      className={css.editor}
      aria-label={`Edit ${item.serviceName}`}
      onSubmit={(e) => {
        e.preventDefault();
        if (body) onSave(body);
      }}
    >
      <label htmlFor={id("name")}>Service</label>
      <input id={id("name")} value={edit.serviceName} maxLength={120} onChange={(e) => set({ serviceName: e.target.value })} />
      <label htmlFor={id("variant")}>Variant</label>
      <input id={id("variant")} value={edit.variant} maxLength={80} onChange={(e) => set({ variant: e.target.value })} />
      <label htmlFor={id("kind")}>Price type</label>
      <select id={id("kind")} value={edit.priceKind} onChange={(e) => set({ priceKind: e.target.value as RateCardPriceKind })}>
        {(Object.keys(RATE_CARD_PRICE_KIND_LABEL) as RateCardPriceKind[]).map((k) => (
          <option key={k} value={k}>
            {RATE_CARD_PRICE_KIND_LABEL[k]}
          </option>
        ))}
      </select>
      {edit.priceKind !== "UNCLEAR" && (
        <>
          <label htmlFor={id("min")}>{edit.priceKind === "RANGE" ? "Lowest price (₹)" : "Price (₹)"}</label>
          <input id={id("min")} type="number" min={1} step="0.01" value={edit.priceMin} onChange={(e) => set({ priceMin: e.target.value })} />
        </>
      )}
      {edit.priceKind === "RANGE" && (
        <>
          <label htmlFor={id("max")}>Highest price (₹)</label>
          <input id={id("max")} type="number" min={1} step="0.01" value={edit.priceMax} onChange={(e) => set({ priceMax: e.target.value })} />
        </>
      )}
      <label htmlFor={id("duration")}>Duration (min)</label>
      <input
        id={id("duration")}
        type="number"
        min={5}
        max={600}
        value={edit.durationMinutes}
        onChange={(e) => set({ durationMinutes: e.target.value })}
      />
      {item.priceText && <p className={css.muted}>Printed price: “{item.priceText}”</p>}
      {problem && <p className={css.warn} role="alert">{problem}</p>}
      <div className={css.editorButtons}>
        <Button type="submit" disabled={busy || !body}>
          {busy ? "Saving…" : "Save"}
        </Button>
        <Button type="button" variant="outline" onClick={onCancel}>
          Cancel
        </Button>
      </div>
    </form>
  );
}
