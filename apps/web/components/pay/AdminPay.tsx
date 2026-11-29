"use client";

import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { PAY_PURPOSES, type PayIntentDto, type PayOverviewDto, type PayRefundDto } from "@barbercue/shared";
import { apiFetch, ApiError } from "../../lib/api";
import { PAY_PURPOSE_LABEL, PAY_STATUS_LABEL, REFUND_STATUS_LABEL, inr } from "../../lib/pay";
import { Badge, Banner, Btn, Card, EmptyState, Field, Kpi, PageHead, Skeleton, Tabs } from "../owner/parts";
import ui from "../owner/owner.module.css";
import styles from "./pay.module.css";

type TabId = "overview" | "transactions" | "refunds" | "reconciliation" | "settings" | "webhooks";
const TABS: ReadonlyArray<{ id: TabId; label: string }> = [
  { id: "overview", label: "Overview" },
  { id: "transactions", label: "Transactions" },
  { id: "refunds", label: "Refund approvals" },
  { id: "reconciliation", label: "Reconciliation" },
  { id: "settings", label: "Commission & settlement" },
  { id: "webhooks", label: "Webhooks" },
];
const when = (iso: string | null) => (iso ? new Date(iso).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short", timeZone: "Asia/Kolkata" }) : "—");
const errMsg = (e: unknown, fallback: string) => (e instanceof ApiError ? e.message : fallback);

function useLoad<T>(path: string | null) {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!path) return;
    let alive = true;
    apiFetch<T>(path)
      .then((d) => {
        if (!alive) return;
        setData(d);
        setError(null);
      })
      .catch((e) => alive && setError(errMsg(e, "Could not load.")));
    return () => {
      alive = false;
    };
  }, [path, version]);
  const reload = useCallback(async () => setVersion((v) => v + 1), []);
  return { data, error, reload };
}

/** Admin → FastQue Pay. The server enforces every permission; this page only hides what it can't do. */
export function AdminPay() {
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname();
  const requested = (params.get("tab") ?? "overview") as TabId;
  const tab: TabId = TABS.some((t) => t.id === requested) ? requested : "overview";
  const go = (t: TabId) => router.replace(`${pathname}${t === "overview" ? "" : `?tab=${t}`}`);
  return (
    <main className={ui.grid} aria-labelledby="pay-admin-title">
      <PageHead eyebrow="Finance" title="FastQue Pay" sub="Online payments, refunds, settlements and reconciliation across FastQue. Figures come only from verified provider payments." />
      <Tabs label="FastQue Pay sections" tabs={TABS} value={tab} onChange={go} />
      {tab === "overview" && <Overview />}
      {tab === "transactions" && <Transactions />}
      {tab === "refunds" && <Refunds />}
      {tab === "reconciliation" && <Reconciliation />}
      {tab === "settings" && <Settings />}
      {tab === "webhooks" && <Webhooks />}
    </main>
  );
}

function Overview() {
  const { data, error } = useLoad<PayOverviewDto>("admin/pay/overview");
  if (error) return <Banner tone="error">{error}</Banner>;
  if (!data) return <Skeleton height={240} />;
  return (
    <>
      {data.testMode && <Banner tone="warn">Test mode ({data.provider}). No real money moves.</Banner>}
      <div className={ui.kpiGrid}>
        <Kpi label="Collected (30 days)" icon="rupee" value={inr(data.capturedPaise)} foot={`${data.capturedCount} payments`} />
        <Kpi label="Refunded" icon="refresh" value={inr(data.refundedPaise)} />
        <Kpi label="Net" icon="card" tone="ok" value={inr(data.netPaise)} />
        <Kpi label="FastQue commission" icon="receipt" tone="brand" value={inr(data.commissionPaise)} foot={`Coupons given ${inr(data.discountPaise)}`} />
        <Kpi label="Success rate" icon="trend" value={data.successRate === null ? "—" : `${data.successRate}%`} foot={`${data.failedCount} failed · ${data.pendingCount} pending`} />
        <Kpi label="Refunds to approve" icon="alert" tone={data.refundsAwaitingApproval ? "warn" : undefined} value={data.refundsAwaitingApproval} />
        <Kpi label="Route settlements" icon="store" value={inr(data.transfers.processedPaise)} foot={`Pending ${inr(data.transfers.pendingPaise)} · failed ${data.transfers.failedCount}`} />
        <Kpi label="Paid, not fulfilled" icon="info" tone={data.unfulfilledPaid ? "warn" : undefined} value={data.unfulfilledPaid} foot={data.lastReconciliation ? `Last reconciliation ${when(data.lastReconciliation.at)} · ${data.lastReconciliation.mismatches} to check` : "No reconciliation run yet"} />
      </div>
      <Card title="By purpose">
        {data.byPurpose.length === 0 ? (
          <p className={styles.simNote}>No payments in this period.</p>
        ) : (
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead><tr><th>Purpose</th><th>Payments</th><th>Collected</th><th>Refunded</th><th>Commission</th></tr></thead>
              <tbody>
                {data.byPurpose.map((p) => (
                  <tr key={p.purpose}><td>{PAY_PURPOSE_LABEL[p.purpose] ?? p.purpose}</td><td>{p.count}</td><td>{inr(p.capturedPaise)}</td><td>{inr(p.refundedPaise)}</td><td>{inr(p.commissionPaise)}</td></tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
      {data.topFailureReasons.length > 0 && (
        <Card title="Top failure reasons">
          <ul>{data.topFailureReasons.map((f) => <li key={f.reason}>{f.reason}: {f.count}</li>)}</ul>
        </Card>
      )}
    </>
  );
}

function Transactions() {
  const [purpose, setPurpose] = useState("");
  const [status, setStatus] = useState("");
  const q = new URLSearchParams({ take: "100", ...(purpose ? { purpose } : {}), ...(status ? { status } : {}) });
  const { data, error } = useLoad<PayIntentDto[]>(`admin/pay/intents?${q.toString()}`);
  const [open, setOpen] = useState<string | null>(null);
  return (
    <Card title="Transactions" sub="Last 30 days">
      <div className={styles.row}>
        <Field label="Purpose" htmlFor="pay-f-purpose">
          <select id="pay-f-purpose" className={ui.select} value={purpose} onChange={(e) => setPurpose(e.target.value)}>
            <option value="">All</option>
            {PAY_PURPOSES.map((p) => <option key={p} value={p}>{PAY_PURPOSE_LABEL[p]}</option>)}
          </select>
        </Field>
        <Field label="Status" htmlFor="pay-f-status">
          <select id="pay-f-status" className={ui.select} value={status} onChange={(e) => setStatus(e.target.value)}>
            <option value="">All</option>
            {Object.keys(PAY_STATUS_LABEL).map((s) => <option key={s} value={s}>{s.toLowerCase().replace(/_/g, " ")}</option>)}
          </select>
        </Field>
      </div>
      {error && <Banner tone="error">{error}</Banner>}
      {!data ? <Skeleton height={160} /> : data.length === 0 ? <EmptyState title="No transactions" /> : (
        <div className={styles.tableWrap}>
          <table className={ui.table}>
            <thead><tr><th>Created</th><th>For</th><th>Amount</th><th>Commission</th><th>Status</th><th>Order</th></tr></thead>
            <tbody>
              {data.map((i) => (
                <tr key={i.id}>
                  <td>{when(i.createdAt)}</td>
                  <td>
                    <button type="button" style={{ background: "none", border: 0, padding: 0, textAlign: "left", cursor: "pointer", color: "inherit", textDecoration: "underline" }} onClick={() => setOpen(open === i.id ? null : i.id)}>{i.description}</button>
                    <div><small>{PAY_PURPOSE_LABEL[i.purpose]} · {i.kind.toLowerCase()}</small></div>
                    {open === i.id && <IntentDetail id={i.id} />}
                  </td>
                  <td>{inr(i.amountPaise)}{i.discountPaise > 0 && <div><small>−{inr(i.discountPaise)} coupon</small></div>}</td>
                  <td>{inr(i.commissionPaise)}</td>
                  <td><Badge tone={i.status === "PAID" ? "ok" : i.status === "EXPIRED" || i.status === "FAILED" ? "bad" : "neutral"}>{PAY_STATUS_LABEL[i.status]}</Badge>{i.fulfilment === "FAILED" && <div><small>Not fulfilled</small></div>}</td>
                  <td><small>{i.providerOrderId}</small></td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

function IntentDetail({ id }: { id: string }) {
  const { data, error } = useLoad<{ audit: Array<{ id: string; action: string; createdAt: string }>; payments: Array<{ id: string; providerPaymentId: string; status: string; method: string | null; errorReason: string | null }> }>(`admin/pay/intents/${id}`);
  if (error) return <Banner tone="error">{error}</Banner>;
  if (!data) return <Skeleton height={60} />;
  return (
    <div style={{ marginTop: 8 }}>
      <small>Payments: {data.payments.map((p) => `${p.providerPaymentId} ${p.status.toLowerCase()}${p.method ? ` (${p.method})` : ""}${p.errorReason ? ` — ${p.errorReason}` : ""}`).join("; ") || "none"}</small>
      <ol style={{ margin: "6px 0 0", paddingLeft: 18 }}>
        {data.audit.map((a) => <li key={a.id}><small>{when(a.createdAt)} · {a.action.toLowerCase().replace(/_/g, " ")}</small></li>)}
      </ol>
    </div>
  );
}

function Refunds() {
  const [filter, setFilter] = useState("REQUESTED");
  const { data, error, reload } = useLoad<Array<PayRefundDto & { description: string; purpose: string }>>(`admin/pay/refunds${filter ? `?status=${filter}` : ""}`);
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const decide = async (id: string, action: "APPROVE" | "REJECT") => {
    try {
      await apiFetch(`admin/pay/refunds/${id}/decision`, { method: "POST", body: JSON.stringify({ action }) });
      setMsg({ tone: "ok", text: action === "APPROVE" ? "Approved and sent to the payment provider." : "Rejected." });
      await reload();
    } catch (e) {
      setMsg({ tone: "error", text: errMsg(e, "Could not record the decision.") });
    }
  };
  return (
    <Card title="Refunds" sub="Refunds need a second person to approve. Nobody can approve a refund they requested.">
      <div className={styles.row}>
        {["REQUESTED", "PROCESSING", "PROCESSED", "REJECTED", "FAILED", ""].map((s) => (
          <Btn key={s || "all"} small variant={filter === s ? "primary" : "secondary"} onClick={() => setFilter(s)}>{s ? REFUND_STATUS_LABEL[s] : "All"}</Btn>
        ))}
      </div>
      {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
      {error && <Banner tone="error">{error}</Banner>}
      {!data ? <Skeleton height={120} /> : data.length === 0 ? <EmptyState title="Nothing here" /> : (
        <div className={styles.tableWrap}>
          <table className={ui.table}>
            <thead><tr><th>Requested</th><th>For</th><th>Amount</th><th>Reason</th><th>Status</th><th /></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.createdAt)}<div><small>{r.requestedById ? "By a person" : "Automatic"}</small></div></td>
                  <td>{r.description}<div><small>{PAY_PURPOSE_LABEL[r.purpose] ?? r.purpose}</small></div></td>
                  <td>{inr(r.amountPaise)}</td>
                  <td>{r.reason.toLowerCase().replace(/_/g, " ")}{r.note && <div><small>{r.note}</small></div>}</td>
                  <td><Badge tone={r.status === "PROCESSED" ? "ok" : r.status === "FAILED" || r.status === "REJECTED" ? "bad" : "warn"}>{REFUND_STATUS_LABEL[r.status]}</Badge></td>
                  <td>
                    {r.status === "REQUESTED" && (
                      <div className={styles.row}>
                        <Btn small variant="primary" onClick={() => void decide(r.id, "APPROVE")}>Approve</Btn>
                        <Btn small variant="secondary" onClick={() => void decide(r.id, "REJECT")}>Reject</Btn>
                      </div>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

type Run = { id: string; startedAt: string; finishedAt: string | null; checked: number; recovered: number; expired: number; mismatches: number; items: Array<{ kind: string; intentId: string | null; detail: string }> };
function Reconciliation() {
  const { data, error, reload } = useLoad<Run[]>("admin/pay/reconciliation");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const runNow = async () => {
    setBusy(true);
    try {
      await apiFetch("admin/pay/reconciliation/run", { method: "POST", body: "{}" });
      setMsg("Reconciliation finished.");
      await reload();
    } catch (e) {
      setMsg(errMsg(e, "Could not run reconciliation."));
    } finally {
      setBusy(false);
    }
  };
  return (
    <Card title="Reconciliation" sub="Recovers payments whose confirmation was lost, expires unpaid orders, retries refunds and settlements, and compares provider settlements with FastQue records." action={<Btn small variant="primary" disabled={busy} onClick={() => void runNow()}>{busy ? "Running…" : "Run now"}</Btn>}>
      {msg && <Banner tone="info">{msg}</Banner>}
      {error && <Banner tone="error">{error}</Banner>}
      {!data ? <Skeleton height={120} /> : data.length === 0 ? <EmptyState title="No runs yet" /> : (
        <div className={styles.tableWrap}>
          <table className={ui.table}>
            <thead><tr><th>Started</th><th>Checked</th><th>Recovered</th><th>Expired</th><th>To check</th><th>Details</th></tr></thead>
            <tbody>
              {data.map((r) => (
                <tr key={r.id}>
                  <td>{when(r.startedAt)}</td><td>{r.checked}</td><td>{r.recovered}</td><td>{r.expired}</td><td>{r.mismatches}</td>
                  <td>{r.items.length === 0 ? "—" : <ul style={{ margin: 0, paddingLeft: 18 }}>{r.items.slice(0, 8).map((i, n) => <li key={n}><small>{i.kind.toLowerCase().replace(/_/g, " ")}: {i.detail}</small></li>)}</ul>}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </Card>
  );
}

type Rule = { id: string; purpose: string; payeeType: string | null; payeeId: string | null; bps: number; flatPaise: number; isActive: boolean; createdAt: string };
type Linked = { id: string; payeeType: string; payeeId: string; providerAccountId: string; status: string };
type Coupon = { id: string; code: string; kind: string; value: number; maxDiscountPaise: number | null; purposes: string[]; used: number; usageLimit: number | null; isActive: boolean };

function Settings() {
  const rules = useLoad<Rule[]>("admin/pay/commission-rules");
  const linked = useLoad<Linked[]>("admin/pay/linked-accounts");
  const coupons = useLoad<Coupon[]>("admin/pay/coupons");
  const [msg, setMsg] = useState<{ tone: "ok" | "error"; text: string } | null>(null);
  const submit = (fn: (f: FormData) => Promise<unknown>, done: () => Promise<void>, ok: string) => async (e: FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const form = e.currentTarget;
    try {
      await fn(new FormData(form));
      setMsg({ tone: "ok", text: ok });
      form.reset();
      await done();
    } catch (err) {
      setMsg({ tone: "error", text: errMsg(err, "Could not save.") });
    }
  };
  return (
    <>
      {msg && <Banner tone={msg.tone}>{msg.text}</Banner>}
      <Card title="Commission rules" sub="The most specific active rule applies: a payee, then a payee type, then the purpose. The rate is fixed on each payment when it is created.">
        <form className={styles.row} onSubmit={submit((f) => apiFetch("admin/pay/commission-rules", { method: "POST", body: JSON.stringify({ purpose: f.get("purpose"), ...(f.get("payeeType") ? { payeeType: f.get("payeeType") } : {}), ...(f.get("payeeId") ? { payeeId: String(f.get("payeeId")).trim() } : {}), bps: Math.round(Number(f.get("percent")) * 100), flatPaise: Math.round(Number(f.get("flat") || 0) * 100) }) }), rules.reload, "Commission rule saved.")}>
          <Field label="Purpose" htmlFor="cr-purpose"><select id="cr-purpose" name="purpose" className={ui.select} required>{PAY_PURPOSES.map((p) => <option key={p} value={p}>{PAY_PURPOSE_LABEL[p]}</option>)}</select></Field>
          <Field label="Payee type (optional)" htmlFor="cr-pt"><select id="cr-pt" name="payeeType" className={ui.select}><option value="">Any</option><option>SALON</option><option>HOME_PROVIDER</option><option>COMMERCE_SELLER</option></select></Field>
          <Field label="Payee id (optional)" htmlFor="cr-pid"><input id="cr-pid" name="payeeId" className={ui.input} /></Field>
          <Field label="Commission %" htmlFor="cr-pct"><input id="cr-pct" name="percent" type="number" min="0" max="50" step="0.01" required className={ui.input} /></Field>
          <Field label="Flat fee ₹" htmlFor="cr-flat"><input id="cr-flat" name="flat" type="number" min="0" step="0.01" className={ui.input} /></Field>
          <Btn type="submit" variant="primary" small>Save rule</Btn>
        </form>
        {rules.error && <Banner tone="error">{rules.error}</Banner>}
        {rules.data && rules.data.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead><tr><th>Purpose</th><th>Scope</th><th>Rate</th><th>Status</th></tr></thead>
              <tbody>{rules.data.map((r) => <tr key={r.id}><td>{PAY_PURPOSE_LABEL[r.purpose]}</td><td>{r.payeeId ? `${r.payeeType} ${r.payeeId}` : r.payeeType ?? "All payees"}</td><td>{(r.bps / 100).toFixed(2)}%{r.flatPaise ? ` + ${inr(r.flatPaise)}` : ""}</td><td>{r.isActive ? <Badge tone="ok">Active</Badge> : <Badge>Replaced</Badge>}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Settlement accounts (Razorpay Route)" sub="Create and complete KYC for the linked account in the Razorpay Dashboard first, then record its account id here.">
        <form className={styles.row} onSubmit={submit((f) => apiFetch("admin/pay/linked-accounts", { method: "PUT", body: JSON.stringify({ payeeType: f.get("payeeType"), payeeId: String(f.get("payeeId")).trim(), providerAccountId: String(f.get("acc")).trim(), status: f.get("status") }) }), linked.reload, "Settlement account saved.")}>
          <Field label="Payee type" htmlFor="la-pt"><select id="la-pt" name="payeeType" className={ui.select}><option>SALON</option><option>HOME_PROVIDER</option><option>COMMERCE_SELLER</option></select></Field>
          <Field label="Payee id" htmlFor="la-pid"><input id="la-pid" name="payeeId" required className={ui.input} /></Field>
          <Field label="Linked account id" htmlFor="la-acc"><input id="la-acc" name="acc" required pattern="acc_[A-Za-z0-9]{6,40}" placeholder="acc_…" className={ui.input} /></Field>
          <Field label="Status" htmlFor="la-st"><select id="la-st" name="status" className={ui.select}><option>ACTIVE</option><option>PENDING</option><option>SUSPENDED</option></select></Field>
          <Btn type="submit" variant="primary" small>Save account</Btn>
        </form>
        {linked.data && linked.data.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead><tr><th>Payee</th><th>Account</th><th>Status</th></tr></thead>
              <tbody>{linked.data.map((l) => <tr key={l.id}><td>{l.payeeType} <small>{l.payeeId}</small></td><td>{l.providerAccountId}</td><td>{l.status}</td></tr>)}</tbody>
            </table>
          </div>
        )}
      </Card>

      <Card title="Platform coupons" sub="FastQue-funded discounts on online payments.">
        <form className={styles.row} onSubmit={submit((f) => apiFetch("admin/pay/coupons", { method: "POST", body: JSON.stringify({ code: String(f.get("code")).trim(), kind: f.get("kind"), value: f.get("kind") === "PERCENT" ? Number(f.get("value")) : Math.round(Number(f.get("value")) * 100), maxDiscountPaise: f.get("max") ? Math.round(Number(f.get("max")) * 100) : null, purposes: f.getAll("purposes"), usageLimit: f.get("limit") ? Number(f.get("limit")) : null, perCustomer: 1 }) }), coupons.reload, "Coupon created.")}>
          <Field label="Code" htmlFor="cp-code"><input id="cp-code" name="code" required pattern="[A-Za-z0-9_-]{3,30}" className={ui.input} /></Field>
          <Field label="Type" htmlFor="cp-kind"><select id="cp-kind" name="kind" className={ui.select}><option value="PERCENT">Percent</option><option value="FIXED">Fixed ₹</option></select></Field>
          <Field label="Value" htmlFor="cp-val"><input id="cp-val" name="value" type="number" min="1" required className={ui.input} /></Field>
          <Field label="Max discount ₹" htmlFor="cp-max"><input id="cp-max" name="max" type="number" min="1" className={ui.input} /></Field>
          <Field label="Total uses" htmlFor="cp-lim"><input id="cp-lim" name="limit" type="number" min="1" className={ui.input} /></Field>
          <Field label="Applies to" htmlFor="cp-pur"><select id="cp-pur" name="purposes" multiple required className={ui.select} size={3}>{PAY_PURPOSES.map((p) => <option key={p} value={p}>{PAY_PURPOSE_LABEL[p]}</option>)}</select></Field>
          <Btn type="submit" variant="primary" small>Create coupon</Btn>
        </form>
        {coupons.data && coupons.data.length > 0 && (
          <div className={styles.tableWrap}>
            <table className={ui.table}>
              <thead><tr><th>Code</th><th>Discount</th><th>Applies to</th><th>Used</th><th /></tr></thead>
              <tbody>
                {coupons.data.map((c) => (
                  <tr key={c.id}>
                    <td>{c.code}</td>
                    <td>{c.kind === "PERCENT" ? `${c.value}%` : inr(c.value)}{c.maxDiscountPaise ? ` (max ${inr(c.maxDiscountPaise)})` : ""}</td>
                    <td><small>{c.purposes.map((p) => PAY_PURPOSE_LABEL[p]).join(", ")}</small></td>
                    <td>{c.used}{c.usageLimit ? ` / ${c.usageLimit}` : ""}</td>
                    <td><Btn small variant="quiet" onClick={() => void apiFetch(`admin/pay/coupons/${c.id}/active`, { method: "POST", body: JSON.stringify({ isActive: !c.isActive }) }).then(coupons.reload).catch((e) => setMsg({ tone: "error", text: errMsg(e, "Could not update.") }))}>{c.isActive ? "Deactivate" : "Activate"}</Btn></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </Card>
    </>
  );
}

function Webhooks() {
  const { data, error } = useLoad<Array<{ id: string; eventType: string; providerEventId: string; processedAt: string | null; error: string | null; receivedAt: string }>>("admin/pay/webhooks");
  if (error) return <Banner tone="error">{error}</Banner>;
  if (!data) return <Skeleton height={120} />;
  return (
    <Card title="Webhook deliveries" sub="Each provider event is stored once by its event id; redeliveries are acknowledged and ignored.">
      {data.length === 0 ? <EmptyState title="No webhooks received yet" /> : (
        <div className={styles.tableWrap}>
          <table className={ui.table}>
            <thead><tr><th>Received</th><th>Event</th><th>Event id</th><th>Result</th></tr></thead>
            <tbody>{data.map((w) => <tr key={w.id}><td>{when(w.receivedAt)}</td><td>{w.eventType}</td><td><small>{w.providerEventId}</small></td><td>{w.error ? <Badge tone="bad">{w.error}</Badge> : w.processedAt ? <Badge tone="ok">Processed</Badge> : <Badge tone="warn">Pending</Badge>}</td></tr>)}</tbody>
          </table>
        </div>
      )}
    </Card>
  );
}
