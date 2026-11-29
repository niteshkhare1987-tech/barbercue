"use client";

import { useCallback, useEffect, useState } from "react";
import type { PayIntentDto, PaySalonSummaryDto, PayTransferDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { PAY_PURPOSE_LABEL, PAY_STATUS_LABEL, REFUND_STATUS_LABEL, inr, payApi, payLinksEnabled } from "../../lib/pay";
import { Badge, Banner, Btn, Card, Kpi, Skeleton } from "../owner/parts";
import ui from "../owner/owner.module.css";
import styles from "./pay.module.css";

const when = (iso: string) => new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" });

/**
 * Owner → Payments → Online payments (FastQue Pay). Shows what customers paid online, FastQue's
 * commission, refunds and Route settlements to the salon. Hidden unless NEXT_PUBLIC_PAY_ENABLED.
 */
export function OwnerPayPanel({ salonId }: { salonId: string }) {
  const [summary, setSummary] = useState<PaySalonSummaryDto | null>(null);
  const [txns, setTxns] = useState<PayIntentDto[] | null>(null);
  const [transfers, setTransfers] = useState<PayTransferDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const base = `owner/pay/salons/${salonId}`;

  const [version, setVersion] = useState(0);
  const load = useCallback(async () => setVersion((v) => v + 1), []);

  useEffect(() => {
    if (!payLinksEnabled()) return;
    let alive = true;
    Promise.all([
      apiFetch<PaySalonSummaryDto>(`${base}/summary`),
      apiFetch<PayIntentDto[]>(`${base}/transactions?take=50`),
      apiFetch<PayTransferDto[]>(`${base}/transfers`),
    ])
      .then(([s, t, tr]) => {
        if (!alive) return;
        setSummary(s);
        setTxns(t);
        setTransfers(tr);
      })
      .catch((e) => alive && setError(e instanceof ApiError ? e.message : "Could not load online payments."));
    return () => {
      alive = false;
    };
  }, [base, version]);

  if (!payLinksEnabled()) return null;

  const toggle = async () => {
    if (!summary) return;
    setBusy("toggle");
    try {
      await apiFetch(`${base}/settings`, { method: "PUT", body: JSON.stringify({ gatewayEnabled: !summary.gatewayEnabled }) });
      await load();
    } catch (e) {
      setError(e instanceof ApiError ? e.message : "Could not update the setting.");
    } finally {
      setBusy(null);
    }
  };

  const refund = async (i: PayIntentDto) => {
    setBusy(i.id);
    setNotice(null);
    try {
      await payApi.requestRefund(i.id, { reason: "CANCELLED_BY_BUSINESS" });
      setNotice("Refund requested. FastQue finance approves refunds before they are sent.");
      await load();
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : "Could not request a refund.");
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className={ui.grid} aria-label="Online payments">
      <Card
        title="Online payments (FastQue Pay)"
        sub="Advance and full payments customers made online for this salon. Every figure comes from verified payments."
        action={
          summary && (
            <Btn variant={summary.gatewayEnabled ? "secondary" : "primary"} small disabled={busy === "toggle" || !summary.payEnabled} onClick={() => void toggle()}>
              {summary.gatewayEnabled ? "Stop accepting online payments" : "Accept online payments"}
            </Btn>
          )
        }
      >
        {error && <Banner tone="error">{error}</Banner>}
        {notice && <Banner tone="info">{notice}</Banner>}
        {!summary ? (
          <Skeleton height={120} />
        ) : (
          <>
            {!summary.payEnabled && <Banner tone="info">Online payments are not switched on for salons yet.</Banner>}
            {summary.payEnabled && !summary.linkedAccount && (
              <Banner tone="warn">No settlement account is linked yet. Online payments are held by FastQue and settled to you once your Razorpay linked account is verified.</Banner>
            )}
            <div className={ui.kpiGrid}>
              <Kpi label="Collected online" icon="rupee" value={inr(summary.capturedPaise)} foot={`${summary.count} payment${summary.count === 1 ? "" : "s"}`} />
              <Kpi label="Refunded" icon="refresh" value={inr(summary.refundedPaise)} />
              <Kpi label="FastQue commission" icon="receipt" value={inr(summary.commissionPaise)} />
              <Kpi label="Net to salon" icon="card" tone="ok" value={inr(summary.netToSalonPaise)} foot={`Settled ${inr(summary.transferredPaise)} · pending ${inr(summary.pendingTransferPaise)}`} />
            </div>
          </>
        )}
      </Card>

      <Card title="Online transactions">
        {!txns ? (
          <Skeleton height={120} />
        ) : txns.length === 0 ? (
          <p className={styles.simNote}>No online payments yet.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>For</th>
                  <th>Amount</th>
                  <th>Commission</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {txns.map((i) => {
                  const open = i.refunds.find((r) => ["REQUESTED", "APPROVED", "PROCESSING"].includes(r.status));
                  return (
                    <tr key={i.id}>
                      <td>{when(i.paidAt ?? i.createdAt)}</td>
                      <td>
                        {i.description}
                        <div><small>{PAY_PURPOSE_LABEL[i.purpose] ?? i.purpose} · {i.receipt}</small></div>
                      </td>
                      <td>{inr(i.amountPaise)}</td>
                      <td>{inr(i.commissionPaise)}</td>
                      <td>
                        <Badge tone={i.status === "PAID" ? "ok" : "neutral"}>{PAY_STATUS_LABEL[i.status] ?? i.status}</Badge>
                        {open && <div><small>{REFUND_STATUS_LABEL[open.status]}</small></div>}
                      </td>
                      <td>
                        {i.status === "PAID" && !open && (
                          <Btn variant="quiet" small disabled={busy === i.id} onClick={() => void refund(i)}>
                            Request refund
                          </Btn>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Settlements to your account" sub="Razorpay Route transfers of your share after FastQue's commission.">
        {!transfers ? (
          <Skeleton height={80} />
        ) : transfers.length === 0 ? (
          <p className={styles.simNote}>No settlements yet.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>Amount</th>
                  <th>Reversed</th>
                  <th>Status</th>
                  <th>Reference</th>
                </tr>
              </thead>
              <tbody>
                {transfers.map((t) => (
                  <tr key={t.id}>
                    <td>{when(t.createdAt)}</td>
                    <td>{inr(t.amountPaise)}</td>
                    <td>{t.reversedPaise ? inr(t.reversedPaise) : "—"}</td>
                    <td><Badge tone={t.status === "PROCESSED" ? "ok" : t.status === "FAILED" ? "bad" : "neutral"}>{t.status.toLowerCase().replace(/_/g, " ")}</Badge></td>
                    <td><small>{t.providerTransferId ?? "—"}</small></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </section>
  );
}
