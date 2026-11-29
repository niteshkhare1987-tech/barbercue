import { z } from "zod";
import { Role } from "./enums";

// FastQue Pay — the one payment layer every FastQue money flow goes through (salon bookings, live
// queue / counter invoices, home services, the product marketplace, FastQue direct sales, salon
// plans and customer memberships). Provider-agnostic: Razorpay first, others by adding an adapter.
//
// Rules kept everywhere:
// - Amounts are integer paise. The server computes every payable amount; a client never sends one.
// - Nothing is "paid" until the server has verified the provider's signature AND checked amount,
//   currency, order and capture status with the provider (or a signature-verified webhook).
// - Every external effect is idempotent: provider event ids and payment ids are unique keys.
// - Card numbers, UPI PINs and OTPs never reach FastQue; only the provider's ids and method name.
// - Off by default (PAY_ENABLED, per-purpose PAY_PURPOSES, PAY_ROUTE_ENABLED).

const values = <T extends Record<string, string>>(o: T) => Object.values(o) as [T[keyof T], ...T[keyof T][]];

export const PAY_PATHS = {
  root: "pay",
  intents: "intents",
  verify: "verify",
  webhook: "webhooks",
  me: "me",
  admin: "admin/pay",
  owner: "owner/pay",
  simulator: "simulator",
} as const;

// ---------------------------------------------------------------- enums

export const PayPurpose = {
  /** Appointment advance or full prepayment at a salon. */
  SALON_BOOKING: "SALON_BOOKING",
  /** A salon invoice balance: live-queue visit, counter payment, balance after an advance. */
  SALON_INVOICE: "SALON_INVOICE",
  HOME_BOOKING: "HOME_BOOKING",
  /** Salon product marketplace order (pickup at a salon). */
  SHOP_ORDER: "SHOP_ORDER",
  /** FastQue direct product sales. */
  COMMERCE_ORDER: "COMMERCE_ORDER",
  /** A salon's FastQue plan (B2B). */
  SALON_SUBSCRIPTION: "SALON_SUBSCRIPTION",
  /** A customer's FastQue Premium membership (B2C). */
  CUSTOMER_MEMBERSHIP: "CUSTOMER_MEMBERSHIP",
} as const;
export type PayPurpose = (typeof PayPurpose)[keyof typeof PayPurpose];
export const PAY_PURPOSES = values(PayPurpose);

export const PayIntentKind = { FULL: "FULL", ADVANCE: "ADVANCE", BALANCE: "BALANCE" } as const;
export type PayIntentKind = (typeof PayIntentKind)[keyof typeof PayIntentKind];

export const PayIntentStatus = {
  CREATED: "CREATED",
  ATTEMPTED: "ATTEMPTED",
  PAID: "PAID",
  FAILED: "FAILED",
  EXPIRED: "EXPIRED",
  CANCELLED: "CANCELLED",
  PARTIALLY_REFUNDED: "PARTIALLY_REFUNDED",
  REFUNDED: "REFUNDED",
} as const;
export type PayIntentStatus = (typeof PayIntentStatus)[keyof typeof PayIntentStatus];

export const PayFulfilment = { PENDING: "PENDING", FULFILLED: "FULFILLED", FAILED: "FAILED" } as const;
export type PayFulfilment = (typeof PayFulfilment)[keyof typeof PayFulfilment];

export const PayPaymentStatus = {
  CREATED: "CREATED",
  AUTHORIZED: "AUTHORIZED",
  CAPTURED: "CAPTURED",
  FAILED: "FAILED",
} as const;
export type PayPaymentStatus = (typeof PayPaymentStatus)[keyof typeof PayPaymentStatus];

export const PayRefundStatus = {
  REQUESTED: "REQUESTED",
  APPROVED: "APPROVED",
  REJECTED: "REJECTED",
  PROCESSING: "PROCESSING",
  PROCESSED: "PROCESSED",
  FAILED: "FAILED",
} as const;
export type PayRefundStatus = (typeof PayRefundStatus)[keyof typeof PayRefundStatus];

export const PayRefundReason = {
  CUSTOMER_REQUEST: "CUSTOMER_REQUEST",
  CANCELLED_BY_BUSINESS: "CANCELLED_BY_BUSINESS",
  SERVICE_ISSUE: "SERVICE_ISSUE",
  DUPLICATE: "DUPLICATE",
  /** Paid, but the booking/order could not be completed (expired, cancelled, out of stock). */
  FULFILMENT_FAILED: "FULFILMENT_FAILED",
  OTHER: "OTHER",
} as const;
export type PayRefundReason = (typeof PayRefundReason)[keyof typeof PayRefundReason];

export const PayTransferStatus = {
  PENDING: "PENDING",
  CREATED: "CREATED",
  PROCESSED: "PROCESSED",
  FAILED: "FAILED",
  REVERSED: "REVERSED",
  PARTIALLY_REVERSED: "PARTIALLY_REVERSED",
} as const;
export type PayTransferStatus = (typeof PayTransferStatus)[keyof typeof PayTransferStatus];

export const PayPayeeType = {
  PLATFORM: "PLATFORM",
  SALON: "SALON",
  HOME_PROVIDER: "HOME_PROVIDER",
  COMMERCE_SELLER: "COMMERCE_SELLER",
} as const;
export type PayPayeeType = (typeof PayPayeeType)[keyof typeof PayPayeeType];

export const PayLinkedAccountStatus = { PENDING: "PENDING", ACTIVE: "ACTIVE", SUSPENDED: "SUSPENDED" } as const;
export type PayLinkedAccountStatus = (typeof PayLinkedAccountStatus)[keyof typeof PayLinkedAccountStatus];

export const PayCouponKind = { PERCENT: "PERCENT", FIXED: "FIXED" } as const;
export type PayCouponKind = (typeof PayCouponKind)[keyof typeof PayCouponKind];

export const PayErrorCode = {
  DISABLED: "PAY_DISABLED",
  NOT_CONFIGURED: "PAY_NOT_CONFIGURED",
  PURPOSE_DISABLED: "PAY_PURPOSE_DISABLED",
  NOT_FOUND: "PAY_NOT_FOUND",
  FORBIDDEN: "PAY_FORBIDDEN",
  INVALID: "PAY_INVALID",
  INVALID_STATE: "PAY_INVALID_STATE",
  NOTHING_DUE: "PAY_NOTHING_DUE",
  SIGNATURE_INVALID: "PAY_SIGNATURE_INVALID",
  AMOUNT_MISMATCH: "PAY_AMOUNT_MISMATCH",
  PROVIDER_ERROR: "PAY_PROVIDER_ERROR",
  COUPON_INVALID: "PAY_COUPON_INVALID",
  REFUND_EXCEEDS_PAID: "PAY_REFUND_EXCEEDS_PAID",
  SELF_APPROVAL: "PAY_SELF_APPROVAL",
  IDEMPOTENCY_KEY_REQUIRED: "PAY_IDEMPOTENCY_KEY_REQUIRED",
} as const;

// ---------------------------------------------------------------- permissions

export const PAY_PERMISSION_ROLES = {
  /** Platform payment analytics, transactions, webhooks, reconciliation results. */
  viewPlatform: [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER],
  /** Approve or reject refunds (never one they requested themselves). */
  approveRefunds: [Role.PLATFORM_ADMIN, Role.CO_FOUNDER],
  /** Request a refund on any payment. */
  requestRefunds: [Role.PLATFORM_ADMIN, Role.CO_FOUNDER],
  /** Commission rules, linked accounts, coupons, reconciliation runs. */
  configure: [Role.PLATFORM_ADMIN],
} as const;
export type PayPermission = keyof typeof PAY_PERMISSION_ROLES;
export function hasPayPermission(roles: readonly Role[], permission: PayPermission): boolean {
  const allowed: readonly Role[] = PAY_PERMISSION_ROLES[permission];
  return roles.some((r) => allowed.includes(r));
}

// ---------------------------------------------------------------- money rules (pure)

/** Razorpay's minimum order amount for INR is ₹1; FastQue never creates an order below it. */
export const PAY_MIN_AMOUNT_PAISE = 100;
/** How long an unpaid intent stays payable before it is expired by reconciliation. */
export const PAY_INTENT_TTL_MINUTES = 30;

export interface PayCommissionRuleLike {
  bps: number;
  flatPaise: number;
}

/** Commission in paise: round-half-up of bps share plus flat part, never above the amount. */
export function computeCommissionPaise(amountPaise: number, rule: PayCommissionRuleLike | null): number {
  if (!rule || amountPaise <= 0) return 0;
  const share = Math.floor((amountPaise * rule.bps + 5000) / 10000);
  return Math.min(amountPaise, Math.max(0, share + rule.flatPaise));
}

/** Advance = ceil(total × pct / 100) in paise, clamped to [min amount, total]. */
export function computeAdvancePaise(totalPaise: number, percentage: number): number {
  const pct = Math.min(100, Math.max(1, Math.round(percentage)));
  const raw = Math.ceil((totalPaise * pct) / 100);
  return Math.min(totalPaise, Math.max(raw, Math.min(totalPaise, PAY_MIN_AMOUNT_PAISE)));
}

export interface PayCouponLike {
  kind: PayCouponKind;
  /** Percent (0-100) for PERCENT, paise for FIXED. */
  value: number;
  maxDiscountPaise: number | null;
  minAmountPaise: number;
}

/**
 * Discount in paise. The payable amount after discount never drops below the provider minimum, so
 * a coupon can't turn a payment into an invalid ₹0 order.
 */
export function computeCouponDiscountPaise(amountPaise: number, coupon: PayCouponLike): number {
  if (amountPaise < coupon.minAmountPaise) return 0;
  let d = coupon.kind === "PERCENT" ? Math.floor((amountPaise * Math.min(100, coupon.value)) / 100) : coupon.value;
  if (coupon.maxDiscountPaise !== null) d = Math.min(d, coupon.maxDiscountPaise);
  return Math.max(0, Math.min(d, amountPaise - PAY_MIN_AMOUNT_PAISE));
}

/** Route transfer to a payee: amount minus FastQue commission, proportionally reduced by refunds. */
export function computePayeeSharePaise(amountPaise: number, commissionPaise: number): number {
  return Math.max(0, amountPaise - commissionPaise);
}

/** Share of a transfer to reverse when `refundPaise` of `paidPaise` is refunded. */
export function computeReversalPaise(transferPaise: number, paidPaise: number, refundPaise: number): number {
  if (paidPaise <= 0) return 0;
  return Math.min(transferPaise, Math.floor((transferPaise * refundPaise) / paidPaise));
}

/** Refundable balance: paid minus every refund that is not rejected or failed. */
export function refundablePaise(
  paidPaise: number,
  refunds: ReadonlyArray<{ amountPaise: number; status: PayRefundStatus }>,
): number {
  const committed = refunds
    .filter((r) => r.status !== "REJECTED" && r.status !== "FAILED")
    .reduce((s, r) => s + r.amountPaise, 0);
  return Math.max(0, paidPaise - committed);
}

/** Intent status after refunds have been processed. */
export function intentStatusAfterRefunds(paidPaise: number, processedRefundPaise: number): PayIntentStatus {
  if (processedRefundPaise <= 0) return "PAID";
  return processedRefundPaise >= paidPaise ? "REFUNDED" : "PARTIALLY_REFUNDED";
}

/** Provider receipt (Razorpay: ≤ 40 chars, unique): "FQ" + purpose initials + compact id. */
export function payReceipt(purpose: PayPurpose, intentId: string): string {
  const tag = purpose
    .split("_")
    .map((p) => p[0])
    .join("");
  return `FQ${tag}-${intentId.replace(/-/g, "")}`.slice(0, 40);
}

export const formatPayPaise = (paise: number): string =>
  `₹${(paise / 100).toLocaleString("en-IN", { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;

// ---------------------------------------------------------------- schemas

const uuid = z.string().uuid();

export const payCreateIntentSchema = z.object({
  purpose: z.enum(values(PayPurpose)),
  referenceId: uuid,
  kind: z.enum(values(PayIntentKind)).default("FULL"),
  /** Membership / salon plan id when the reference is the salon or the customer. */
  planId: z.string().min(1).max(60).optional(),
  couponCode: z
    .string()
    .trim()
    .toUpperCase()
    .regex(/^[A-Z0-9_-]{3,30}$/)
    .optional(),
});
export type PayCreateIntentInput = z.infer<typeof payCreateIntentSchema>;

const providerId = (prefix: string) => z.string().regex(new RegExp(`^${prefix}[A-Za-z0-9_]{6,60}$`));

/** What Razorpay Checkout's success handler returns (field names as documented). */
export const payVerifyCheckoutSchema = z.object({
  razorpay_payment_id: providerId("pay_"),
  razorpay_order_id: providerId("order_"),
  razorpay_signature: z.string().regex(/^[0-9a-f]{64}$/),
});
export type PayVerifyCheckoutInput = z.infer<typeof payVerifyCheckoutSchema>;

/** Checkout failure reported by the client: informational only, never changes money state. */
export const payClientFailureSchema = z.object({
  code: z.string().max(60).optional(),
  reason: z.string().max(120).optional(),
});
export type PayClientFailureInput = z.infer<typeof payClientFailureSchema>;

export const payRefundRequestSchema = z.object({
  /** Omit for the full refundable balance. */
  amountPaise: z.number().int().min(100).optional(),
  reason: z.enum(values(PayRefundReason)),
  note: z.string().trim().max(500).optional(),
});
export type PayRefundRequestInput = z.infer<typeof payRefundRequestSchema>;

export const payRefundDecisionSchema = z.object({
  action: z.enum(["APPROVE", "REJECT"]),
  note: z.string().trim().max(500).optional(),
});
export type PayRefundDecisionInput = z.infer<typeof payRefundDecisionSchema>;

export const payCommissionRuleSchema = z.object({
  purpose: z.enum(values(PayPurpose)),
  payeeType: z.enum(values(PayPayeeType)).optional(),
  payeeId: z.string().min(1).max(60).optional(),
  bps: z.number().int().min(0).max(5000),
  flatPaise: z.number().int().min(0).max(100_000).default(0),
  isActive: z.boolean().default(true),
});
export type PayCommissionRuleInput = z.infer<typeof payCommissionRuleSchema>;

export const payLinkedAccountSchema = z.object({
  payeeType: z.enum(["SALON", "HOME_PROVIDER", "COMMERCE_SELLER"]),
  payeeId: z.string().min(1).max(60),
  /** Razorpay Route linked account id, created and KYC-verified in the Razorpay Dashboard. */
  providerAccountId: z.string().regex(/^acc_[A-Za-z0-9]{6,40}$/),
  status: z.enum(values(PayLinkedAccountStatus)).default("ACTIVE"),
});
export type PayLinkedAccountInput = z.infer<typeof payLinkedAccountSchema>;

export const payCouponSchema = z
  .object({
    code: z
      .string()
      .trim()
      .toUpperCase()
      .regex(/^[A-Z0-9_-]{3,30}$/),
    description: z.string().trim().max(200).optional(),
    kind: z.enum(values(PayCouponKind)),
    value: z.number().int().min(1),
    maxDiscountPaise: z.number().int().min(1).nullable().default(null),
    minAmountPaise: z.number().int().min(0).default(0),
    purposes: z.array(z.enum(values(PayPurpose))).min(1),
    usageLimit: z.number().int().min(1).nullable().default(null),
    perCustomer: z.number().int().min(1).max(100).default(1),
    startsAt: z.string().datetime().nullable().default(null),
    endsAt: z.string().datetime().nullable().default(null),
    isActive: z.boolean().default(true),
  })
  .refine((c) => c.kind !== "PERCENT" || c.value <= 100, { message: "Percent coupons are 1-100.", path: ["value"] });
export type PayCouponInput = z.infer<typeof payCouponSchema>;

export const payListQuerySchema = z.object({
  status: z.enum(values(PayIntentStatus)).optional(),
  purpose: z.enum(values(PayPurpose)).optional(),
  from: z.string().date().optional(),
  to: z.string().date().optional(),
  take: z.coerce.number().int().min(1).max(200).default(50),
});
export type PayListQuery = z.infer<typeof payListQuerySchema>;

export const paySalonSettingsSchema = z.object({ gatewayEnabled: z.boolean() });
export type PaySalonSettingsInput = z.infer<typeof paySalonSettingsSchema>;

export const paySimulatorCompleteSchema = z.object({
  outcome: z.enum(["SUCCESS", "FAILURE"]),
  method: z.enum(["upi", "card", "netbanking"]).default("upi"),
});
export type PaySimulatorCompleteInput = z.infer<typeof paySimulatorCompleteSchema>;

// ---------------------------------------------------------------- DTOs

export interface PayCheckoutDto {
  intentId: string;
  status: PayIntentStatus;
  provider: string;
  /** True for the local simulator (no Razorpay involved). */
  simulator: boolean;
  /** Razorpay key id for Checkout (public by design). */
  keyId: string | null;
  orderId: string;
  amountPaise: number;
  currency: string;
  discountPaise: number;
  name: string;
  description: string;
  expiresAt: string;
}

export interface PayRefundDto {
  id: string;
  intentId: string;
  amountPaise: number;
  reason: PayRefundReason;
  note: string | null;
  status: PayRefundStatus;
  requestedById: string | null;
  decidedById: string | null;
  decisionNote: string | null;
  providerRefundId: string | null;
  failureReason: string | null;
  createdAt: string;
  processedAt: string | null;
}

export interface PayIntentDto {
  id: string;
  purpose: PayPurpose;
  referenceId: string;
  kind: PayIntentKind;
  status: PayIntentStatus;
  fulfilment: PayFulfilment;
  amountPaise: number;
  grossPaise: number;
  discountPaise: number;
  commissionPaise: number;
  amountRefundedPaise: number;
  currency: string;
  provider: string;
  providerOrderId: string;
  receipt: string;
  description: string;
  payeeType: PayPayeeType;
  payeeId: string | null;
  salonId: string | null;
  customerUserId: string | null;
  failureReason: string | null;
  method: string | null;
  providerPaymentId: string | null;
  paidAt: string | null;
  createdAt: string;
  refunds: PayRefundDto[];
}

export interface PayReceiptDto {
  receiptNumber: string;
  issuedBy: string;
  description: string;
  purpose: PayPurpose;
  amountPaise: number;
  discountPaise: number;
  grossPaise: number;
  amountRefundedPaise: number;
  currency: string;
  method: string | null;
  providerPaymentId: string | null;
  paidAt: string | null;
  status: PayIntentStatus;
  refunds: Array<{ amountPaise: number; status: PayRefundStatus; processedAt: string | null }>;
  testMode: boolean;
}

export interface PayOverviewDto {
  from: string;
  to: string;
  testMode: boolean;
  provider: string;
  capturedPaise: number;
  capturedCount: number;
  refundedPaise: number;
  netPaise: number;
  commissionPaise: number;
  discountPaise: number;
  failedCount: number;
  pendingCount: number;
  successRate: number | null;
  byPurpose: Array<{ purpose: PayPurpose; capturedPaise: number; count: number; refundedPaise: number; commissionPaise: number }>;
  topFailureReasons: Array<{ reason: string; count: number }>;
  refundsAwaitingApproval: number;
  transfers: { pendingPaise: number; processedPaise: number; failedCount: number };
  unfulfilledPaid: number;
  lastReconciliation: { at: string; mismatches: number } | null;
}

export interface PaySalonSummaryDto {
  salonId: string;
  gatewayEnabled: boolean;
  payEnabled: boolean;
  linkedAccount: { providerAccountId: string; status: PayLinkedAccountStatus } | null;
  capturedPaise: number;
  refundedPaise: number;
  commissionPaise: number;
  netToSalonPaise: number;
  transferredPaise: number;
  pendingTransferPaise: number;
  count: number;
}

export interface PayTransferDto {
  id: string;
  intentId: string;
  amountPaise: number;
  commissionPaise: number;
  reversedPaise: number;
  status: PayTransferStatus;
  providerTransferId: string | null;
  failureReason: string | null;
  createdAt: string;
}

export interface PayPublicConfigDto {
  enabled: boolean;
  provider: string;
  testMode: boolean;
  simulator: boolean;
  purposes: PayPurpose[];
}
