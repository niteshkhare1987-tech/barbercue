"use client";

import type {
  PayCheckoutDto,
  PayCreateIntentInput,
  PayIntentDto,
  PayPublicConfigDto,
  PayReceiptDto,
  PayRefundDto,
  PayRefundRequestInput,
  PayVerifyCheckoutInput,
} from "@barbercue/shared";
import { apiFetch } from "./api";

export { payLinksEnabled } from "./dashboard-flags";

/** Razorpay Standard Checkout script (razorpay.com/docs/payments/payment-gateway/web-integration/standard/). */
export const RAZORPAY_CHECKOUT_SRC = "https://checkout.razorpay.com/v1/checkout.js";

export function newIdempotencyKey(): string {
  return typeof crypto !== "undefined" && "randomUUID" in crypto
    ? crypto.randomUUID()
    : `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

export const payApi = {
  config: () => apiFetch<PayPublicConfigDto>("pay/config"),
  createIntent: (input: PayCreateIntentInput, idempotencyKey: string) =>
    apiFetch<PayCheckoutDto>("pay/intents", { method: "POST", body: JSON.stringify(input), headers: { "Idempotency-Key": idempotencyKey } }),
  verify: (intentId: string, body: PayVerifyCheckoutInput) =>
    apiFetch<PayIntentDto>(`pay/intents/${intentId}/verify`, { method: "POST", body: JSON.stringify(body) }),
  clientFailure: (intentId: string, body: { code?: string; reason?: string }) =>
    apiFetch<void>(`pay/intents/${intentId}/client-failure`, { method: "POST", body: JSON.stringify(body) }),
  intent: (intentId: string) => apiFetch<PayIntentDto>(`pay/intents/${intentId}`),
  receipt: (intentId: string) => apiFetch<PayReceiptDto>(`pay/intents/${intentId}/receipt`),
  mine: () => apiFetch<PayIntentDto[]>("pay/me/transactions"),
  requestRefund: (intentId: string, body: PayRefundRequestInput) =>
    apiFetch<PayRefundDto>(`pay/intents/${intentId}/refunds`, { method: "POST", body: JSON.stringify(body) }),
  simulate: (intentId: string, outcome: "SUCCESS" | "FAILURE") =>
    apiFetch<{ handler: PayVerifyCheckoutInput | null; paymentId: string }>(`pay/simulator/intents/${intentId}/checkout`, {
      method: "POST",
      body: JSON.stringify({ outcome, method: "upi" }),
    }),
};

interface RazorpayFailure {
  error?: { code?: string; description?: string; reason?: string };
}
interface RazorpayInstance {
  open(): void;
  on(event: "payment.failed", handler: (r: RazorpayFailure) => void): void;
}
type RazorpayCtor = new (options: Record<string, unknown>) => RazorpayInstance;

let scriptPromise: Promise<RazorpayCtor> | null = null;

/** Loads checkout.js once, only when a customer actually starts a Razorpay payment. */
export function loadRazorpay(): Promise<RazorpayCtor> {
  const w = window as unknown as { Razorpay?: RazorpayCtor };
  if (w.Razorpay) return Promise.resolve(w.Razorpay);
  scriptPromise ??= new Promise<RazorpayCtor>((resolve, reject) => {
    const s = document.createElement("script");
    s.src = RAZORPAY_CHECKOUT_SRC;
    s.async = true;
    s.onload = () => (w.Razorpay ? resolve(w.Razorpay) : reject(new Error("Checkout did not load.")));
    s.onerror = () => {
      scriptPromise = null;
      reject(new Error("Could not load the payment window. Check your connection and try again."));
    };
    document.body.appendChild(s);
  });
  return scriptPromise;
}

/** Opens Razorpay Checkout for an order. Resolves with the handler fields, or null if dismissed. */
export async function openRazorpayCheckout(
  checkout: PayCheckoutDto,
  onFailure: (f: { code?: string; reason?: string }) => void,
): Promise<PayVerifyCheckoutInput | null> {
  const Razorpay = await loadRazorpay();
  return new Promise((resolve) => {
    const rzp = new Razorpay({
      key: checkout.keyId,
      amount: checkout.amountPaise,
      currency: checkout.currency,
      name: checkout.name,
      description: checkout.description,
      order_id: checkout.orderId,
      theme: { color: "#F2295C" },
      handler: (r: PayVerifyCheckoutInput) => resolve(r),
      modal: { ondismiss: () => resolve(null) },
    });
    rzp.on("payment.failed", (r) => onFailure({ code: r.error?.code, reason: r.error?.reason ?? r.error?.description }));
    rzp.open();
  });
}

export const PAY_PURPOSE_LABEL: Record<string, string> = {
  SALON_BOOKING: "Salon booking",
  SALON_INVOICE: "Salon bill",
  HOME_BOOKING: "Home service",
  SHOP_ORDER: "Marketplace order",
  COMMERCE_ORDER: "FastQue order",
  SALON_SUBSCRIPTION: "Salon plan",
  CUSTOMER_MEMBERSHIP: "Membership",
};

export const PAY_STATUS_LABEL: Record<string, string> = {
  CREATED: "Awaiting payment",
  ATTEMPTED: "Awaiting payment",
  PAID: "Paid",
  FAILED: "Failed",
  EXPIRED: "Expired",
  CANCELLED: "Cancelled",
  PARTIALLY_REFUNDED: "Partly refunded",
  REFUNDED: "Refunded",
};

export const REFUND_STATUS_LABEL: Record<string, string> = {
  REQUESTED: "Waiting for approval",
  APPROVED: "Approved",
  REJECTED: "Rejected",
  PROCESSING: "Refund in progress",
  PROCESSED: "Refunded",
  FAILED: "Refund failed",
};

export function inr(paise: number): string {
  return `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
}
