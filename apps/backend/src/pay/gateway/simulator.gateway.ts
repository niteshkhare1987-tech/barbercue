import { randomBytes } from 'crypto';
import { HttpStatus } from '@nestjs/common';
import { PayErrorCode } from '@barbercue/shared';
import { isProduction, payError } from '../pay-config';
import {
  RAZORPAY_EVENT_ID_HEADER,
  RAZORPAY_SIGNATURE_HEADER,
  hexEquals,
  hmacHex,
  mapRazorpayPayment,
  mapRazorpayRefund,
  razorpayCheckoutSignature,
  verifyRazorpayStyleWebhook,
} from './razorpay.gateway';
import type {
  GatewayOrder,
  GatewayPayment,
  GatewayRefund,
  GatewaySettlementLine,
  GatewayTransfer,
  GatewayWebhookEvent,
  PayGateway,
} from './pay-gateway';

const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789';
const rid = (prefix: string) =>
  `${prefix}SIM${Array.from(randomBytes(14), (b) => ALPHABET[b % ALPHABET.length]).join('')}`;

interface SimOrder {
  id: string;
  amount: number;
  currency: string;
  receipt: string;
  status: 'created' | 'attempted' | 'paid';
  paymentIds: string[];
}

type Entity = Record<string, unknown>;

export interface SimulatedWebhook {
  rawBody: Buffer;
  headers: Record<string, string>;
}

/**
 * LOCAL SIMULATOR — moves no money and talks to no one. Refused in production. It exists so the
 * whole flow (order → checkout → signature → server verification → webhook → refund → transfer →
 * reconciliation) can be exercised end to end without Razorpay keys. It deliberately uses
 * Razorpay's own signature formulas and payload shapes, so the same verification and parsing code
 * runs as with Razorpay. State lives in this process only.
 */
export class SimulatorPayGateway implements PayGateway {
  readonly name = 'simulator';
  readonly testMode = true;
  readonly simulator = true;
  readonly publicKeyId = 'rzp_test_simulator';

  private readonly orders = new Map<string, SimOrder>();
  private readonly payments = new Map<string, Entity>();
  private readonly refunds = new Map<string, Entity>();
  private readonly refundKeys = new Map<string, string>();
  /** Test hook: make the next provider call fail like a network outage. */
  failNextCalls = 0;

  constructor(
    private readonly checkoutSecret: string,
    private readonly webhookSecret: string,
    private readonly manualCapture = false,
  ) {
    if (isProduction()) throw new Error('The payment simulator is never available in production.');
    if (!checkoutSecret || checkoutSecret.length < 16 || !webhookSecret || webhookSecret.length < 16)
      throw new Error('PAY_SIMULATOR_SECRET and PAY_SIMULATOR_WEBHOOK_SECRET must be at least 16 characters.');
  }

  private outage(): void {
    if (this.failNextCalls > 0) {
      this.failNextCalls--;
      throw payError(PayErrorCode.PROVIDER_ERROR, 'The payment provider did not respond. Please try again.', HttpStatus.SERVICE_UNAVAILABLE);
    }
  }

  createOrder(input: { amountPaise: number; currency: 'INR'; receipt: string }): Promise<GatewayOrder> {
    this.outage();
    const order: SimOrder = {
      id: rid('order_'),
      amount: input.amountPaise,
      currency: input.currency,
      receipt: input.receipt,
      status: 'created',
      paymentIds: [],
    };
    this.orders.set(order.id, order);
    return Promise.resolve({ id: order.id, amountPaise: order.amount, currency: order.currency, receipt: order.receipt, status: 'created' });
  }

  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
    return hexEquals(razorpayCheckoutSignature(this.checkoutSecret, orderId, paymentId), signature);
  }

  verifyAndParseWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): GatewayWebhookEvent {
    return verifyRazorpayStyleWebhook(this.webhookSecret, rawBody, headers);
  }

  // ---------------------------------------------------------------- simulated customer + provider

  /**
   * What happens when a customer completes (or fails) checkout: the payment entity, the handler
   * response Checkout would give the browser, and the signed webhooks Razorpay would send.
   */
  simulateCheckout(
    orderId: string,
    outcome: 'SUCCESS' | 'FAILURE',
    method: string,
    opts: { amountOverridePaise?: number } = {},
  ): { handler: { razorpay_payment_id: string; razorpay_order_id: string; razorpay_signature: string } | null; webhooks: SimulatedWebhook[]; paymentId: string } {
    const order = this.orders.get(orderId);
    if (!order) throw payError(PayErrorCode.NOT_FOUND, 'Unknown simulator order.', HttpStatus.NOT_FOUND);
    const paymentId = rid('pay_');
    const success = outcome === 'SUCCESS';
    const captured = success && !this.manualCapture;
    const payment: Entity = {
      id: paymentId,
      entity: 'payment',
      amount: opts.amountOverridePaise ?? order.amount,
      currency: order.currency,
      status: success ? (captured ? 'captured' : 'authorized') : 'failed',
      order_id: order.id,
      method,
      captured,
      amount_refunded: 0,
      refund_status: null,
      fee: success ? Math.round(order.amount * 0.02) : null,
      tax: success ? Math.round(order.amount * 0.02 * 0.18) : null,
      error_code: success ? null : 'BAD_REQUEST_ERROR',
      error_reason: success ? null : 'payment_failed',
      error_description: success ? null : 'Payment failed (simulated).',
      created_at: Math.floor(Date.now() / 1000),
    };
    this.payments.set(paymentId, payment);
    order.paymentIds.push(paymentId);
    order.status = captured ? 'paid' : 'attempted';
    const webhooks: SimulatedWebhook[] = [];
    if (success) {
      webhooks.push(this.webhook('payment.authorized', { payment: { ...payment, status: 'authorized', captured: false } }));
      if (captured) {
        webhooks.push(this.webhook('payment.captured', { payment }));
        webhooks.push(this.webhook('order.paid', { payment, order: { entity: { id: order.id, entity: 'order', amount: order.amount, amount_paid: order.amount, status: 'paid' } } }));
      }
    } else {
      webhooks.push(this.webhook('payment.failed', { payment }));
    }
    return {
      paymentId,
      webhooks,
      handler: success
        ? {
            razorpay_payment_id: paymentId,
            razorpay_order_id: order.id,
            razorpay_signature: razorpayCheckoutSignature(this.checkoutSecret, order.id, paymentId),
          }
        : null,
    };
  }

  /** A signed webhook exactly as Razorpay frames it (entity/event/contains/payload/created_at). */
  webhook(type: string, entities: Record<string, Entity>, eventId = rid('evt_')): SimulatedWebhook {
    const payload: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(entities)) payload[k] = 'entity' in v && typeof v.entity === 'object' ? v : { entity: v };
    const body = {
      entity: 'event',
      account_id: 'acc_SIMULATOR0000',
      event: type,
      contains: Object.keys(entities),
      payload,
      created_at: Math.floor(Date.now() / 1000),
    };
    const rawBody = Buffer.from(JSON.stringify(body));
    return {
      rawBody,
      headers: {
        [RAZORPAY_SIGNATURE_HEADER]: hmacHex(this.webhookSecret, rawBody),
        [RAZORPAY_EVENT_ID_HEADER]: eventId,
      },
    };
  }

  /** Marks a pending refund processed (or failed) and returns the webhook Razorpay would send. */
  settleRefund(refundId: string, outcome: 'processed' | 'failed' = 'processed'): SimulatedWebhook {
    const refund = this.refunds.get(refundId);
    if (!refund) throw payError(PayErrorCode.NOT_FOUND, 'Unknown simulator refund.', HttpStatus.NOT_FOUND);
    refund.status = outcome;
    const payment = this.payments.get(String(refund.payment_id)) ?? {};
    return this.webhook(`refund.${outcome}`, { refund, payment });
  }

  // ---------------------------------------------------------------- provider API

  fetchPayment(paymentId: string): Promise<GatewayPayment> {
    this.outage();
    const p = this.payments.get(paymentId);
    if (!p) return Promise.reject(payError(PayErrorCode.NOT_FOUND, 'Payment not found at provider.', HttpStatus.BAD_GATEWAY));
    return Promise.resolve(mapRazorpayPayment(p));
  }

  fetchOrderPayments(orderId: string): Promise<GatewayPayment[]> {
    this.outage();
    const o = this.orders.get(orderId);
    return Promise.resolve((o?.paymentIds ?? []).map((id) => mapRazorpayPayment(this.payments.get(id)!)));
  }

  capturePayment(paymentId: string, amountPaise: number): Promise<GatewayPayment> {
    this.outage();
    const p = this.payments.get(paymentId);
    if (!p || p.status !== 'authorized' || p.amount !== amountPaise)
      return Promise.reject(payError(PayErrorCode.PROVIDER_ERROR, 'Capture refused by provider.', HttpStatus.BAD_GATEWAY));
    p.status = 'captured';
    p.captured = true;
    const o = this.orders.get(String(p.order_id));
    if (o) o.status = 'paid';
    return Promise.resolve(mapRazorpayPayment(p));
  }

  createRefund(input: { paymentId: string; amountPaise: number; idempotencyKey: string; receipt: string }): Promise<GatewayRefund> {
    this.outage();
    const existing = this.refundKeys.get(input.idempotencyKey);
    if (existing) return Promise.resolve(mapRazorpayRefund(this.refunds.get(existing)!));
    const p = this.payments.get(input.paymentId);
    const refunded = Number(p?.amount_refunded ?? 0);
    if (!p || p.status !== 'captured' || refunded + input.amountPaise > Number(p.amount))
      return Promise.reject(payError(PayErrorCode.PROVIDER_ERROR, 'Refund refused by provider.', HttpStatus.BAD_GATEWAY));
    const refund: Entity = {
      id: rid('rfnd_'),
      entity: 'refund',
      amount: input.amountPaise,
      currency: 'INR',
      payment_id: input.paymentId,
      receipt: input.receipt,
      status: 'pending',
      speed_requested: 'normal',
      created_at: Math.floor(Date.now() / 1000),
    };
    p.amount_refunded = refunded + input.amountPaise;
    this.refunds.set(String(refund.id), refund);
    this.refundKeys.set(input.idempotencyKey, String(refund.id));
    return Promise.resolve(mapRazorpayRefund(refund));
  }

  fetchRefund(_paymentId: string, refundId: string): Promise<GatewayRefund> {
    this.outage();
    const r = this.refunds.get(refundId);
    if (!r) return Promise.reject(payError(PayErrorCode.NOT_FOUND, 'Refund not found at provider.', HttpStatus.BAD_GATEWAY));
    // Normal refunds settle over days at Razorpay; the simulator settles them on first lookup.
    if (r.status === 'pending') r.status = 'processed';
    return Promise.resolve(mapRazorpayRefund(r));
  }

  createTransfer(input: { paymentId: string; account: string; amountPaise: number }): Promise<GatewayTransfer> {
    this.outage();
    const p = this.payments.get(input.paymentId);
    if (!p || p.status !== 'captured' || input.amountPaise > Number(p.amount))
      return Promise.reject(payError(PayErrorCode.PROVIDER_ERROR, 'Transfer refused by provider.', HttpStatus.BAD_GATEWAY));
    return Promise.resolve({ id: rid('trf_'), recipient: input.account, amountPaise: input.amountPaise, status: 'processed' });
  }

  reverseTransfer(_transferId: string, amountPaise: number): Promise<{ id: string; amountPaise: number }> {
    this.outage();
    return Promise.resolve({ id: rid('rvrsl_'), amountPaise });
  }

  fetchSettlementRecon(): Promise<GatewaySettlementLine[]> {
    this.outage();
    const lines: GatewaySettlementLine[] = [];
    for (const p of this.payments.values()) {
      if (p.status !== 'captured') continue;
      lines.push({
        entityId: String(p.id),
        type: 'payment',
        amountPaise: Number(p.amount),
        feePaise: Number(p.fee ?? 0),
        taxPaise: Number(p.tax ?? 0),
        settled: false,
        settlementId: null,
        orderId: String(p.order_id),
        paymentId: null,
      });
    }
    return Promise.resolve(lines);
  }
}
