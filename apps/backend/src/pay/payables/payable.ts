import type { Prisma } from '@prisma/client';
import type { AuthenticatedUser, PayIntentKind, PayPayeeType, PayPurpose } from '@barbercue/shared';

export type Tx = Prisma.TransactionClient;

/** What a resolver says is payable right now, computed only from server-side records. */
export interface PayableQuote {
  grossPaise: number;
  description: string;
  payeeType: PayPayeeType;
  payeeId: string | null;
  salonId: string | null;
  /** The paying customer (null for B2B purposes paid by an owner on behalf of the salon). */
  customerUserId: string | null;
}

export interface PayableIntent {
  id: string;
  purpose: PayPurpose;
  referenceId: string;
  kind: PayIntentKind;
  planId: string | null;
  amountPaise: number;
  customerUserId: string | null;
}

export type FulfilResult = { ok: true } | { ok: false; reason: string };

/**
 * One per money flow. A resolver never trusts the client: it loads the record, checks the actor may
 * pay for it, and computes the amount. `fulfil` runs inside the same transaction that marks the
 * intent PAID; returning { ok: false } (booking expired, order cancelled, invoice already settled)
 * leads to an audited refund instead of a silent inconsistency.
 */
export interface PayableResolver {
  readonly purpose: PayPurpose;
  quote(
    input: { referenceId: string; kind: PayIntentKind; planId?: string },
    actor: AuthenticatedUser,
    /** Sum of this reference's intents already paid (net of refunds), for BALANCE quotes. */
    alreadyPaidPaise: number,
  ): Promise<PayableQuote>;
  fulfil(tx: Tx, intent: PayableIntent, payment: { providerPaymentId: string; method: string | null }): Promise<FulfilResult>;
  /**
   * For reconciliation: was the paid, fulfilled item later cancelled? `auto` = refund without
   * review (cancelled by the business/platform or expired); otherwise a refund request for review.
   */
  voided?(intent: PayableIntent): Promise<null | { auto: boolean; reason: string }>;
  /** After a refund is processed. `totalRefundedPaise` includes this refund. */
  onRefunded?(tx: Tx, intent: PayableIntent, refund: { id: string; amountPaise: number }, totalRefundedPaise: number): Promise<void>;
}

export const PAYABLE_RESOLVERS = Symbol('PAYABLE_RESOLVERS');
