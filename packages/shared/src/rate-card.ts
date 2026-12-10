import { z } from "zod";

// Automatic salon rate-card extraction.
//
// When an employee submits an onboarding application, every photo uploaded in the MENU slot (the
// application's brochure / rate-card location) is read in the background by Gemini on the server.
// Salon and spa services become DRAFT services an admin reviews (edit, accept, reject) and then
// publishes to the application's salon. Nothing is published automatically.
//
// Admin routes (base admin/onboarding-applications):
//   GET   :id/rate-cards                           imports + draft services (all onboarding readers)
//   POST  :id/rate-cards/:importId/retry           re-run a FAILED / UNAVAILABLE / REJECTED import
//   PATCH :id/rate-cards/items/:itemId             edit / accept / reject one draft service
//   POST  :id/rate-cards/publish                   publish ACCEPTED drafts to the salon
// Writes: PLATFORM_ADMIN and CO_FOUNDER, never on an application they submitted themselves.

export const RATE_CARD_PATHS = {
  rateCards: "rate-cards",
  retry: "retry",
  items: "items",
  publish: "publish",
} as const;

export const RateCardImportStatus = {
  QUEUED: "QUEUED",
  RUNNING: "RUNNING",
  SUCCEEDED: "SUCCEEDED",
  REJECTED: "REJECTED",
  FAILED: "FAILED",
  UNAVAILABLE: "UNAVAILABLE",
} as const;
export type RateCardImportStatus = (typeof RateCardImportStatus)[keyof typeof RateCardImportStatus];

export const RATE_CARD_IMPORT_STATUS_LABEL: Record<RateCardImportStatus, string> = {
  QUEUED: "Waiting to be read",
  RUNNING: "Reading the rate card…",
  SUCCEEDED: "Read",
  REJECTED: "Not a salon or spa rate card",
  FAILED: "Could not be read",
  UNAVAILABLE: "Automatic reading is not set up",
};

/** Imports an admin may re-run. SUCCEEDED is never re-run, so drafts are never duplicated. */
export const RATE_CARD_RETRYABLE: readonly RateCardImportStatus[] = ["FAILED", "UNAVAILABLE", "REJECTED"];

export const RateCardPriceKind = {
  FIXED: "FIXED",
  RANGE: "RANGE",
  STARTING_AT: "STARTING_AT",
  UNCLEAR: "UNCLEAR",
} as const;
export type RateCardPriceKind = (typeof RateCardPriceKind)[keyof typeof RateCardPriceKind];

export const RATE_CARD_PRICE_KIND_LABEL: Record<RateCardPriceKind, string> = {
  FIXED: "Fixed",
  RANGE: "Range",
  STARTING_AT: "Starting at",
  UNCLEAR: "Unclear — needs review",
};

export const RateCardDurationSource = { LISTED: "LISTED", ESTIMATED: "ESTIMATED", REVIEWER: "REVIEWER", MISSING: "MISSING" } as const;
export type RateCardDurationSource = (typeof RateCardDurationSource)[keyof typeof RateCardDurationSource];

export const RATE_CARD_DURATION_SOURCE_LABEL: Record<RateCardDurationSource, string> = {
  LISTED: "Listed",
  ESTIMATED: "Estimated",
  REVIEWER: "Set by reviewer",
  MISSING: "Missing",
};

export const RateCardItemStatus = {
  PENDING: "PENDING",
  ACCEPTED: "ACCEPTED",
  REJECTED: "REJECTED",
  PUBLISHED: "PUBLISHED",
} as const;
export type RateCardItemStatus = (typeof RateCardItemStatus)[keyof typeof RateCardItemStatus];

export const RateCardErrorCode = {
  NOT_FOUND: "RATE_CARD_NOT_FOUND",
  NOT_RETRYABLE: "RATE_CARD_NOT_RETRYABLE",
  ALREADY_PUBLISHED: "RATE_CARD_ALREADY_PUBLISHED",
  NOT_PUBLISHABLE: "RATE_CARD_NOT_PUBLISHABLE",
  NO_SALON: "RATE_CARD_NO_SALON",
  FORBIDDEN: "RATE_CARD_FORBIDDEN",
} as const;

export interface RateCardDraftServiceDto {
  id: string;
  serviceName: string;
  variant: string | null;
  category: string | null;
  gender: "MEN" | "WOMEN" | "UNISEX" | null;
  priceKind: RateCardPriceKind;
  /** Decimal strings ("450.00"), null when not known. */
  priceMin: string | null;
  priceMax: string | null;
  /** The price exactly as printed. */
  priceText: string | null;
  durationMinutes: number | null;
  durationSource: RateCardDurationSource;
  durationText: string | null;
  durationBasis: string | null;
  needsReview: boolean;
  reviewReasons: string[];
  status: RateCardItemStatus;
  /** True when the item has everything needed to be published (price and duration). */
  publishable: boolean;
  publishedServiceId: string | null;
  publishedAt: string | null;
}

export interface RateCardImportDto {
  id: string;
  mediaId: string | null;
  mediaFilename: string | null;
  status: RateCardImportStatus;
  statusMessage: string | null;
  attempts: number;
  model: string | null;
  modelVersion: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
  /** Null unless the per-token prices are configured on the server. */
  estimatedCostUsd: string | null;
  skippedCount: number;
  skippedNames: string[];
  queuedAt: string;
  finishedAt: string | null;
  retryable: boolean;
  items: RateCardDraftServiceDto[];
}

export interface RateCardOverviewDto {
  /** Whether automatic reading is switched on (flag + key). Never says anything about the key. */
  enabled: boolean;
  canEdit: boolean;
  /** The salon drafts publish to: set once the application is approved. */
  salonId: string | null;
  imports: RateCardImportDto[];
}

export interface RateCardPublishResultDto {
  published: number;
  /** Accepted names already on the salon's menu (not duplicated). */
  skippedExisting: string[];
  overview: RateCardOverviewDto;
}

const money = z.number().finite().positive().max(1_000_000);

/** A reviewer's edit of one draft. Price fields must match the price kind; no field is guessed. */
export const rateCardDraftUpdateSchema = z
  .object({
    serviceName: z.string().trim().min(1).max(120).optional(),
    variant: z.string().trim().max(80).nullable().optional(),
    category: z.string().trim().max(80).nullable().optional(),
    gender: z.enum(["MEN", "WOMEN", "UNISEX"]).nullable().optional(),
    priceKind: z.enum(["FIXED", "RANGE", "STARTING_AT", "UNCLEAR"]).optional(),
    priceMin: money.nullable().optional(),
    priceMax: money.nullable().optional(),
    durationMinutes: z.number().int().min(5).max(600).nullable().optional(),
    status: z.enum(["PENDING", "ACCEPTED", "REJECTED"]).optional(),
  })
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: "Nothing to change" });
export type RateCardDraftUpdateInput = z.infer<typeof rateCardDraftUpdateSchema>;

export const rateCardPublishSchema = z
  .object({ itemIds: z.array(z.string().uuid()).min(1).max(500).optional() })
  .strict();
export type RateCardPublishInput = z.infer<typeof rateCardPublishSchema>;

/** Checks that a price set is consistent with its kind. Returns a reason, or null when valid. */
export function rateCardPriceProblem(kind: RateCardPriceKind, min: number | null, max: number | null): string | null {
  switch (kind) {
    case "FIXED":
      if (min === null) return "Enter the price.";
      if (max !== null && max !== min) return "A fixed price has one amount.";
      return null;
    case "RANGE":
      if (min === null || max === null) return "Enter both the lowest and highest price.";
      if (min >= max) return "The highest price must be more than the lowest.";
      return null;
    case "STARTING_AT":
      if (min === null) return "Enter the starting price.";
      if (max !== null) return "A starting-at price has no upper amount.";
      return null;
    case "UNCLEAR":
      return "The price is unclear. Enter the price before accepting.";
  }
}

/** Display text for a draft's price, e.g. "₹450", "₹500 – ₹800", "From ₹1,200". */
export function rateCardPriceText(kind: RateCardPriceKind, min: string | number | null, max: string | number | null): string {
  const inr = (v: string | number) => `₹${Number(v).toLocaleString("en-IN", { maximumFractionDigits: 2 })}`;
  if (kind === "UNCLEAR" || min === null) return "Needs review";
  if (kind === "RANGE" && max !== null) return `${inr(min)} – ${inr(max)}`;
  if (kind === "STARTING_AT") return `From ${inr(min)}`;
  return inr(min);
}
