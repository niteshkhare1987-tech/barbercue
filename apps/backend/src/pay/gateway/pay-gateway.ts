import { HttpStatus } from '@nestjs/common';
import { PayErrorCode } from '@barbercue/shared';
import { payError } from '../pay-config';

export const PAY_GATEWAY = Symbol('PAY_GATEWAY');

/** Provider-neutral payment status, mapped from the provider's own vocabulary. */
export type GatewayPaymentStatus = 'created' | 'authorized' | 'captured' | 'refunded' | 'failed';

export interface GatewayOrder {
  id: string;
  amountPaise: number;
  currency: string;
  receipt: string | null;
  status: 'created' | 'attempted' | 'paid';
}

export interface GatewayPayment {
  id: string;
  orderId: string | null;
  amountPaise: number;
  currency: string;
  status: GatewayPaymentStatus;
  captured: boolean;
  method: string | null;
  amountRefundedPaise: number;
  feePaise: number | null;
  taxPaise: number | null;
  errorCode: string | null;
  errorReason: string | null;
}

export interface GatewayRefund {
  id: string;
  paymentId: string;
  amountPaise: number;
  status: 'pending' | 'processed' | 'failed';
}

export interface GatewayTransfer {
  id: string;
  recipient: string;
  amountPaise: number;
  status: 'created' | 'pending' | 'processed' | 'failed' | 'reversed' | 'partially_reversed';
}

/** A verified, parsed webhook. `entity` carries only what FastQue acts on. */
export interface GatewayWebhookEvent {
  eventId: string;
  type: string;
  createdAt: number;
  payment?: GatewayPayment;
  refund?: GatewayRefund;
  transfer?: GatewayTransfer & { errorReason: string | null };
  orderId?: string;
}

export interface GatewaySettlementLine {
  entityId: string;
  type: 'payment' | 'refund' | 'transfer' | 'adjustment' | string;
  amountPaise: number;
  feePaise: number;
  taxPaise: number;
  settled: boolean;
  settlementId: string | null;
  orderId: string | null;
  paymentId: string | null;
}

/**
 * The only boundary between FastQue money flows and a payment provider. Business code calls these
 * methods; it never decides on its own that money moved. Adding Cashfree, PhonePe or another
 * provider means writing one more class that implements this interface.
 */
export interface PayGateway {
  readonly name: string;
  /** True when no real money can move (Razorpay test mode or the local simulator). */
  readonly testMode: boolean;
  readonly simulator: boolean;
  /** Public key id handed to the browser checkout (never the secret). */
  readonly publicKeyId: string | null;

  createOrder(input: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
    notes: Record<string, string>;
  }): Promise<GatewayOrder>;
  /** Checkout handler signature over (our stored order id, payment id). */
  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean;
  /** Verifies the webhook signature over the RAW body, then parses. Throws on anything invalid. */
  verifyAndParseWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): GatewayWebhookEvent;
  fetchPayment(paymentId: string): Promise<GatewayPayment>;
  fetchOrderPayments(orderId: string): Promise<GatewayPayment[]>;
  capturePayment(paymentId: string, amountPaise: number, currency: 'INR'): Promise<GatewayPayment>;
  createRefund(input: {
    paymentId: string;
    amountPaise: number;
    idempotencyKey: string;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<GatewayRefund>;
  fetchRefund(paymentId: string, refundId: string): Promise<GatewayRefund>;
  createTransfer(input: {
    paymentId: string;
    account: string;
    amountPaise: number;
    notes: Record<string, string>;
  }): Promise<GatewayTransfer>;
  reverseTransfer(transferId: string, amountPaise: number): Promise<{ id: string; amountPaise: number }>;
  fetchSettlementRecon(input: { year: number; month: number; day?: number }): Promise<GatewaySettlementLine[]>;
}

export const notConfigured = () =>
  payError(
    PayErrorCode.NOT_CONFIGURED,
    'Online payments are not set up yet. Please pay at the venue.',
    HttpStatus.SERVICE_UNAVAILABLE,
  );

export const signatureInvalid = () =>
  payError(PayErrorCode.SIGNATURE_INVALID, 'The payment could not be verified.', HttpStatus.UNAUTHORIZED);

/** Default: no provider. Every call fails closed; nothing is ever reported as paid. */
export class UnconfiguredPayGateway implements PayGateway {
  readonly name = 'none';
  readonly testMode = false;
  readonly simulator = false;
  readonly publicKeyId = null;
  createOrder(): Promise<GatewayOrder> {
    return Promise.reject(notConfigured());
  }
  verifyCheckoutSignature(): boolean {
    return false;
  }
  verifyAndParseWebhook(): GatewayWebhookEvent {
    throw signatureInvalid();
  }
  fetchPayment(): Promise<GatewayPayment> {
    return Promise.reject(notConfigured());
  }
  fetchOrderPayments(): Promise<GatewayPayment[]> {
    return Promise.reject(notConfigured());
  }
  capturePayment(): Promise<GatewayPayment> {
    return Promise.reject(notConfigured());
  }
  createRefund(): Promise<GatewayRefund> {
    return Promise.reject(notConfigured());
  }
  fetchRefund(): Promise<GatewayRefund> {
    return Promise.reject(notConfigured());
  }
  createTransfer(): Promise<GatewayTransfer> {
    return Promise.reject(notConfigured());
  }
  reverseTransfer(): Promise<{ id: string; amountPaise: number }> {
    return Promise.reject(notConfigured());
  }
  fetchSettlementRecon(): Promise<GatewaySettlementLine[]> {
    return Promise.reject(notConfigured());
  }
}
