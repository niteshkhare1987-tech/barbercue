"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import type { PayIntentDto, PayReceiptDto } from "@barbercue/shared";
import { ApiError } from "../../lib/api";
import { PAY_PURPOSE_LABEL, PAY_STATUS_LABEL, REFUND_STATUS_LABEL, inr, payApi, payLinksEnabled } from "../../lib/pay";
import { Badge, Banner, Btn, Card, EmptyState, PageHead, Skeleton, type BadgeTone } from "../owner/parts";
import ui from "../owner/owner.module.css";
import styles from "./pay.module.css";

const tone = (s: string): BadgeTone =>
  s === "PAID" ? "ok" : s === "REFUNDED" || s === "PARTIALLY_REFUNDED" ? "info" : s === "FAILED" || s === "EXPIRED" ? "bad" : "neutral";

const when = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "—";

/** Account → Payments: every FastQue Pay transaction of the signed-in customer. */
export function CustomerPayments() {
  const [items, setItems] = useState<PayIntentDto[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [refunding, setRefunding] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const enabled = payLinksEnabled();

  useEffect(() => {
    if (!enabled) return;
    let alive = true;
    payApi
      .mine()
      .then((r) => alive && setItems(r))
      .catch((e) => alive && setError(e instanceof ApiError ? e.message : "Could not load payments."));
    return () => {
      alive = false;
    };
  }, [enabled]);

  const requestRefund = async (i: PayIntentDto) => {
    setRefunding(i.id);
    setNotice(null);
    try {
      await payApi.requestRefund(i.id, { reason: "CUSTOMER_REQUEST" });
      setNotice("Refund requested. FastQue will review it and you will see the status here.");
      setItems(await payApi.mine());
    } catch (e) {
      setNotice(e instanceof ApiError ? e.message : "Could not request a refund.");
    } finally {
      setRefunding(null);
    }
  };

  if (!enabled) return <EmptyState title="Online payments are not available yet">Pay at the salon as usual.</EmptyState>;

  return (
    <main className={ui.grid} aria-labelledby="pay-title">
      <PageHead eyebrow="Payments" title="Payments & receipts" sub="Online payments you made with FastQue, their receipts and any refunds." />
      {error && <Banner tone="error">{error}</Banner>}
      {notice && <Banner tone="info">{notice}</Banner>}
      {!items ? (
        <Skeleton height={200} />
      ) : items.length === 0 ? (
        <EmptyState title="No online payments yet">Payments you make online will appear here.</EmptyState>
      ) : (
        <Card title="Transactions">
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead>
                <tr>
                  <th>Date</th>
                  <th>For</th>
                  <th>Amount</th>
                  <th>Status</th>
                  <th />
                </tr>
              </thead>
              <tbody>
                {items.map((i) => {
                  const openRefund = i.refunds.find((r) => ["REQUESTED", "APPROVED", "PROCESSING"].includes(r.status));
                  return (
                    <tr key={i.id}>
                      <td>{when(i.paidAt ?? i.createdAt)}</td>
                      <td>
                        <div>{i.description}</div>
                        <small>{PAY_PURPOSE_LABEL[i.purpose] ?? i.purpose}</small>
                      </td>
                      <td>{inr(i.amountPaise)}{i.amountRefundedPaise > 0 && <div><small>Refunded {inr(i.amountRefundedPaise)}</small></div>}</td>
                      <td>
                        <Badge tone={tone(i.status)}>{PAY_STATUS_LABEL[i.status] ?? i.status}</Badge>
                        {openRefund && <div><small>{REFUND_STATUS_LABEL[openRefund.status]}</small></div>}
                      </td>
                      <td>
                        {["PAID", "PARTIALLY_REFUNDED", "REFUNDED"].includes(i.status) && <Link href={`/account/payments/${i.id}`}>Receipt</Link>}
                        {i.status === "PAID" && !openRefund && (
                          <div>
                            <Btn variant="quiet" small disabled={refunding === i.id} onClick={() => void requestRefund(i)}>
                              {refunding === i.id ? "Requesting…" : "Request refund"}
                            </Btn>
                          </div>
                        )}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </Card>
      )}
    </main>
  );
}

/** A printable payment receipt. Shows only what the server returns for the payer. */
export function PaymentReceipt({ intentId }: { intentId: string }) {
  const [r, setR] = useState<PayReceiptDto | null>(null);
  const [error, setError] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    payApi
      .receipt(intentId)
      .then((x) => alive && setR(x))
      .catch((e) => alive && setError(e instanceof ApiError ? e.message : "Could not load the receipt."));
    return () => {
      alive = false;
    };
  }, [intentId]);

  if (error) return <Banner tone="error">{error}</Banner>;
  if (!r) return <Skeleton height={240} />;
  return (
    <main className={styles.receipt} aria-labelledby="receipt-title">
      <Card title="Payment receipt" sub={r.testMode ? <span className={styles.testBadge}>TEST MODE — no real money moved</span> : undefined}>
        <dl className={styles.receiptRows}>
          <dt>Receipt no.</dt>
          <dd>{r.receiptNumber}</dd>
          <dt>Issued by</dt>
          <dd>{r.issuedBy}</dd>
          <dt>For</dt>
          <dd>{r.description}</dd>
          <dt>Paid on</dt>
          <dd>{when(r.paidAt)}</dd>
          {r.discountPaise > 0 && (
            <>
              <dt>Price</dt>
              <dd>{inr(r.grossPaise)}</dd>
              <dt>Discount</dt>
              <dd>−{inr(r.discountPaise)}</dd>
            </>
          )}
          <dt>Amount paid</dt>
          <dd><strong>{inr(r.amountPaise)}</strong></dd>
          <dt>Method</dt>
          <dd>{r.method ? r.method.toUpperCase() : "—"}</dd>
          <dt>Payment ref.</dt>
          <dd>{r.providerPaymentId ?? "—"}</dd>
          <dt>Status</dt>
          <dd>{PAY_STATUS_LABEL[r.status] ?? r.status}</dd>
          {r.refunds.map((x, n) => (
            <div key={n} style={{ display: "contents" }}>
              <dt>Refund {n + 1}</dt>
              <dd>{inr(x.amountPaise)} · {REFUND_STATUS_LABEL[x.status] ?? x.status}{x.processedAt ? ` · ${when(x.processedAt)}` : ""}</dd>
            </div>
          ))}
        </dl>
        <p className={styles.simNote}>This is a payment receipt, not a GST tax invoice.</p>
        <div className={`${styles.row} ${styles.noPrint}`}>
          <Btn variant="secondary" small onClick={() => window.print()}>Print</Btn>
          <Link href="/account/payments">All payments</Link>
        </div>
      </Card>
    </main>
  );
}
