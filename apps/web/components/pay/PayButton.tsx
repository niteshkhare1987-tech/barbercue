"use client";

import { useEffect, useRef, useState } from "react";
import type { PayCheckoutDto, PayCreateIntentInput, PayIntentDto } from "@barbercue/shared";
import { ApiError } from "../../lib/api";
import { inr, newIdempotencyKey, openRazorpayCheckout, payApi } from "../../lib/pay";
import { Banner, Btn } from "../owner/parts";
import styles from "./pay.module.css";

type Phase =
  | { k: "idle" }
  | { k: "starting" }
  | { k: "simulator"; checkout: PayCheckoutDto }
  | { k: "verifying"; checkout: PayCheckoutDto }
  | { k: "checking"; intentId: string }
  | { k: "done"; intent: PayIntentDto }
  | { k: "failed"; message: string; intentId?: string };

const POLL_MS = 3000;
const POLL_TRIES = 20;

/**
 * Starts a FastQue Pay payment for something the server knows the price of. The amount shown is
 * always the server's; the browser never sends one. Success is only shown after the server has
 * verified the payment with the provider. If the connection drops mid-way, the button keeps
 * checking the server (a captured payment is also picked up by webhooks and reconciliation).
 */
export function PayButton({
  input,
  label = "Pay online",
  onPaid,
}: {
  input: PayCreateIntentInput;
  label?: string;
  onPaid?: (intent: PayIntentDto) => void;
}) {
  const [phase, setPhase] = useState<Phase>({ k: "idle" });
  // One idempotency key per "attempt to pay this thing": a double click or retry reuses it.
  const keyRef = useRef<string>(newIdempotencyKey());
  const pollRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  useEffect(() => () => {
    if (pollRef.current) clearTimeout(pollRef.current);
  }, []);

  const finish = (intent: PayIntentDto) => {
    setPhase({ k: "done", intent });
    if (intent.status === "PAID" && intent.fulfilment === "FULFILLED") onPaid?.(intent);
  };

  const poll = (intentId: string, tries = 0) => {
    setPhase({ k: "checking", intentId });
    pollRef.current = setTimeout(async () => {
      try {
        const intent = await payApi.intent(intentId);
        if (intent.status !== "CREATED" && intent.status !== "ATTEMPTED") return finish(intent);
      } catch {
        /* keep trying */
      }
      if (tries + 1 < POLL_TRIES) poll(intentId, tries + 1);
      else setPhase({ k: "failed", intentId, message: "We could not confirm the payment yet. If money left your account it will be confirmed or refunded automatically." });
    }, POLL_MS);
  };

  const verify = async (checkout: PayCheckoutDto, handler: Parameters<typeof payApi.verify>[1]) => {
    setPhase({ k: "verifying", checkout });
    try {
      finish(await payApi.verify(checkout.intentId, handler));
    } catch (e) {
      if (e instanceof ApiError && e.status === 401) setPhase({ k: "failed", intentId: checkout.intentId, message: "The payment could not be verified. You have not been charged by FastQue for this attempt." });
      else poll(checkout.intentId);
    }
  };

  const start = async () => {
    setPhase({ k: "starting" });
    let checkout: PayCheckoutDto;
    try {
      checkout = await payApi.createIntent(input, keyRef.current);
    } catch (e) {
      keyRef.current = newIdempotencyKey();
      setPhase({ k: "failed", message: e instanceof ApiError ? e.message : "Could not start the payment. Please try again." });
      return;
    }
    if (checkout.simulator) {
      setPhase({ k: "simulator", checkout });
      return;
    }
    try {
      const handler = await openRazorpayCheckout(checkout, (f) => void payApi.clientFailure(checkout.intentId, f).catch(() => undefined));
      if (!handler) {
        // Dismissed. The same order stays payable until it expires; a payment may still be in flight.
        poll(checkout.intentId, POLL_TRIES - 3);
        return;
      }
      await verify(checkout, handler);
    } catch (e) {
      setPhase({ k: "failed", intentId: checkout.intentId, message: (e as Error).message });
    }
  };

  const simulate = async (checkout: PayCheckoutDto, outcome: "SUCCESS" | "FAILURE") => {
    setPhase({ k: "verifying", checkout });
    try {
      const r = await payApi.simulate(checkout.intentId, outcome);
      if (!r.handler) {
        setPhase({ k: "failed", intentId: checkout.intentId, message: "The test payment failed. No money moved. You can try again." });
        return;
      }
      await verify(checkout, r.handler);
    } catch (e) {
      setPhase({ k: "failed", intentId: checkout.intentId, message: e instanceof ApiError ? e.message : "The test payment could not be completed." });
    }
  };

  if (phase.k === "done") {
    const i = phase.intent;
    if (i.status === "PAID" && i.fulfilment === "FULFILLED")
      return (
        <Banner tone="ok">
          Paid {inr(i.amountPaise)}. <a href={`/account/payments/${i.id}`}>View receipt</a>
        </Banner>
      );
    if (i.fulfilment === "FAILED")
      return <Banner tone="warn">We received {inr(i.amountPaise)}, but this could not be completed ({i.failureReason ?? "unavailable"}). A full refund has been started automatically.</Banner>;
    return <Banner tone="info">Payment status: {i.status.toLowerCase().replace(/_/g, " ")}.</Banner>;
  }

  return (
    <div className={styles.payBox}>
      {phase.k === "simulator" ? (
        <div className={styles.simulator} role="group" aria-label="Test payment simulator">
          <p className={styles.simTitle}>Test payment simulator</p>
          <p className={styles.simNote}>Local testing only. No money moves and no payment provider is contacted.</p>
          <p className={styles.amount}>{inr(phase.checkout.amountPaise)}{phase.checkout.discountPaise > 0 && <span className={styles.discount}> (saved {inr(phase.checkout.discountPaise)})</span>}</p>
          <div className={styles.row}>
            <Btn variant="primary" small onClick={() => void simulate(phase.checkout, "SUCCESS")}>Pay successfully</Btn>
            <Btn variant="secondary" small onClick={() => void simulate(phase.checkout, "FAILURE")}>Simulate failure</Btn>
            <Btn variant="quiet" small onClick={() => setPhase({ k: "idle" })}>Cancel</Btn>
          </div>
        </div>
      ) : (
        <Btn variant="primary" small icon="card" disabled={phase.k !== "idle" && phase.k !== "failed"} onClick={() => void start()}>
          {phase.k === "starting" ? "Starting…" : phase.k === "verifying" ? "Confirming payment…" : phase.k === "checking" ? "Checking payment…" : phase.k === "failed" ? "Try again" : label}
        </Btn>
      )}
      {phase.k === "failed" && <Banner tone="error">{phase.message}</Banner>}
      {phase.k === "checking" && <p className={styles.simNote}>Waiting for confirmation from the payment provider…</p>}
    </div>
  );
}
