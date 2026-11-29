import { createHmac, timingSafeEqual } from 'crypto';
import { HttpStatus, Logger } from '@nestjs/common';
import { PayErrorCode } from '@barbercue/shared';
import { payError } from '../pay-config';
import {
  signatureInvalid,
  type GatewayOrder,
  type GatewayPayment,
  type GatewayRefund,
  type GatewaySettlementLine,
  type GatewayTransfer,
  type GatewayWebhookEvent,
  type PayGateway,
} from './pay-gateway';

// Everything here follows razorpay.com/docs (verified 29 Nov 2026; see docs/pay/RAZORPAY_NOTES.md):
//  - Orders: POST /v1/orders, Basic auth key_id:key_secret, amount in paise, receipt ≤ 40 chars.
//  - Checkout signature: HMAC-SHA256(key_secret, `${our order id}|${razorpay_payment_id}`), hex.
//  - Webhook: X-Razorpay-Signature = HMAC-SHA256(webhook secret, RAW body), hex; event id header
//    x-razorpay-event-id; at-least-once and unordered delivery; 2xx within 5 s.
//  - Refunds: POST /v1/payments/:id/refund, X-Refund-Idempotency header; statuses pending|processed|failed.
//  - Route: POST /v1/payments/:id/transfers, POST /v1/transfers/:id/reversals.
//  - Settlement recon: GET /v1/settlements/recon/combined?year&month[&day].

export const RAZORPAY_API_BASE = 'https://api.razorpay.com';
export const RAZORPAY_SIGNATURE_HEADER = 'x-razorpay-signature';
export const RAZORPAY_EVENT_ID_HEADER = 'x-razorpay-event-id';

export function hmacHex(secret: string, message: string | Buffer): string {
  return createHmac('sha256', secret).update(message).digest('hex');
}

/** Constant-time comparison of two hex strings. */
export function hexEquals(expectedHex: string, givenHex: string): boolean {
  if (!/^[0-9a-f]+$/i.test(givenHex) || givenHex.length !== expectedHex.length) return false;
  return timingSafeEqual(Buffer.from(expectedHex, 'hex'), Buffer.from(givenHex.toLowerCase(), 'hex'));
}

export function razorpayCheckoutSignature(keySecret: string, orderId: string, paymentId: string): string {
  return hmacHex(keySecret, `${orderId}|${paymentId}`);
}

// ---------------------------------------------------------------- entity mapping

type RzpRecord = Record<string, unknown>;
const str = (v: unknown): string | null => (typeof v === 'string' && v.length > 0 ? v : null);
const int = (v: unknown): number | null => (typeof v === 'number' && Number.isInteger(v) ? v : null);

export function mapRazorpayPayment(e: RzpRecord): GatewayPayment {
  const id = str(e.id);
  const amount = int(e.amount);
  const status = str(e.status);
  if (!id || amount === null || !status) throw new Error('Malformed Razorpay payment entity');
  const known = ['created', 'authorized', 'captured', 'refunded', 'failed'] as const;
  return {
    id,
    orderId: str(e.order_id),
    amountPaise: amount,
    currency: str(e.currency) ?? '',
    status: (known as readonly string[]).includes(status) ? (status as GatewayPayment['status']) : 'failed',
    captured: e.captured === true,
    method: str(e.method)?.slice(0, 30) ?? null,
    amountRefundedPaise: int(e.amount_refunded) ?? 0,
    feePaise: int(e.fee),
    taxPaise: int(e.tax),
    errorCode: str(e.error_code)?.slice(0, 60) ?? null,
    errorReason: (str(e.error_reason) ?? str(e.error_description))?.slice(0, 200) ?? null,
  };
}

export function mapRazorpayRefund(e: RzpRecord): GatewayRefund {
  const id = str(e.id);
  const paymentId = str(e.payment_id);
  const amount = int(e.amount);
  const status = str(e.status);
  if (!id || !paymentId || amount === null) throw new Error('Malformed Razorpay refund entity');
  return {
    id,
    paymentId,
    amountPaise: amount,
    status: status === 'processed' ? 'processed' : status === 'failed' ? 'failed' : 'pending',
  };
}

export function mapRazorpayTransfer(e: RzpRecord): GatewayTransfer & { errorReason: string | null } {
  const id = str(e.id);
  const amount = int(e.amount);
  if (!id || amount === null) throw new Error('Malformed Razorpay transfer entity');
  // Docs list the field as transfer_status in the reference and status in samples.
  const status = str(e.status) ?? str(e.transfer_status) ?? 'pending';
  const known = ['created', 'pending', 'processed', 'failed', 'reversed', 'partially_reversed'];
  const error = (e.error ?? {}) as RzpRecord;
  return {
    id,
    recipient: str(e.recipient) ?? '',
    amountPaise: amount,
    status: (known.includes(status) ? status : 'pending') as GatewayTransfer['status'],
    errorReason: (str(error.reason) ?? str(error.description))?.slice(0, 200) ?? null,
  };
}

/** Parses an already signature-verified Razorpay webhook envelope. */
export function parseRazorpayWebhook(body: RzpRecord, eventId: string): GatewayWebhookEvent {
  const type = str(body.event);
  if (!type || body.entity !== 'event') throw signatureInvalid();
  const payload = (body.payload ?? {}) as Record<string, { entity?: RzpRecord }>;
  const event: GatewayWebhookEvent = {
    eventId,
    type,
    createdAt: int(body.created_at) ?? Math.floor(Date.now() / 1000),
  };
  if (payload.payment?.entity) event.payment = mapRazorpayPayment(payload.payment.entity);
  if (payload.refund?.entity) event.refund = mapRazorpayRefund(payload.refund.entity);
  if (payload.transfer?.entity) event.transfer = mapRazorpayTransfer(payload.transfer.entity);
  const orderEntity = payload.order?.entity;
  event.orderId = str(orderEntity?.id) ?? event.payment?.orderId ?? undefined;
  return event;
}

/** Shared webhook verification (Razorpay scheme), also used by the simulator. */
export function verifyRazorpayStyleWebhook(
  secret: string,
  rawBody: Buffer,
  headers: Record<string, string | undefined>,
): GatewayWebhookEvent {
  const signature = headers[RAZORPAY_SIGNATURE_HEADER];
  const eventId = headers[RAZORPAY_EVENT_ID_HEADER];
  if (!signature || !eventId || !/^[A-Za-z0-9_-]{6,120}$/.test(eventId) || !rawBody?.length)
    throw signatureInvalid();
  if (!hexEquals(hmacHex(secret, rawBody), signature)) throw signatureInvalid();
  let body: RzpRecord;
  try {
    body = JSON.parse(rawBody.toString('utf8')) as RzpRecord;
  } catch {
    throw signatureInvalid();
  }
  try {
    return parseRazorpayWebhook(body, eventId);
  } catch {
    throw signatureInvalid();
  }
}

// ---------------------------------------------------------------- HTTP adapter

export type FetchLike = (url: string, init: RequestInit) => Promise<{
  ok: boolean;
  status: number;
  json(): Promise<unknown>;
}>;

export interface RazorpayCredentials {
  keyId: string;
  keySecret: string;
  webhookSecret: string;
  mode: string;
}

/** Refuses anything but test mode. Live mode needs a separate, reviewed change. */
export function assertRazorpayTestMode(c: RazorpayCredentials): void {
  if (c.mode !== 'test')
    throw new Error('RAZORPAY_MODE must be "test". Live mode is not enabled in this build.');
  if (!c.keyId || !c.keySecret || !c.webhookSecret)
    throw new Error('RAZORPAY_KEY_ID, RAZORPAY_KEY_SECRET and RAZORPAY_WEBHOOK_SECRET are required.');
  // Extra guard (prefix convention seen in Razorpay dashboards; not the only safeguard).
  if (/^rzp_live_/i.test(c.keyId)) throw new Error('A live Razorpay key was supplied. Refusing to start.');
}

export class RazorpayGateway implements PayGateway {
  readonly name = 'razorpay';
  readonly testMode = true;
  readonly simulator = false;
  private readonly logger = new Logger('RazorpayGateway');

  constructor(
    private readonly creds: RazorpayCredentials,
    private readonly fetchImpl: FetchLike = fetch as unknown as FetchLike,
    private readonly baseUrl = RAZORPAY_API_BASE,
    private readonly timeoutMs = 10_000,
  ) {
    assertRazorpayTestMode(creds);
  }

  get publicKeyId(): string {
    return this.creds.keyId;
  }

  private async call<T>(
    method: 'GET' | 'POST',
    path: string,
    body?: unknown,
    extraHeaders: Record<string, string> = {},
  ): Promise<T> {
    const auth = Buffer.from(`${this.creds.keyId}:${this.creds.keySecret}`).toString('base64');
    // Only GETs are retried automatically; a POST is retried by the caller with the same
    // idempotency key (refunds) or after re-reading provider state (orders, transfers).
    const attempts = method === 'GET' ? 3 : 1;
    let lastError: unknown;
    for (let attempt = 1; attempt <= attempts; attempt++) {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), this.timeoutMs);
      try {
        const res = await this.fetchImpl(`${this.baseUrl}${path}`, {
          method,
          headers: {
            Authorization: `Basic ${auth}`,
            'Content-Type': 'application/json',
            ...extraHeaders,
          },
          body: body === undefined ? undefined : JSON.stringify(body),
          signal: controller.signal,
        });
        const json = (await res.json().catch(() => ({}))) as Record<string, unknown>;
        if (res.ok) return json as T;
        const err = (json.error ?? {}) as Record<string, unknown>;
        const retryable = res.status === 429 || res.status >= 500;
        lastError = payError(
          PayErrorCode.PROVIDER_ERROR,
          'The payment provider could not complete the request. Please try again.',
          retryable ? HttpStatus.SERVICE_UNAVAILABLE : HttpStatus.BAD_GATEWAY,
          { providerCode: str(err.code), providerReason: str(err.reason), status: res.status },
        );
        if (!retryable) break;
      } catch (e) {
        lastError =
          e instanceof Error && e.name !== 'AbortError' && 'getStatus' in e
            ? e
            : payError(
                PayErrorCode.PROVIDER_ERROR,
                'The payment provider did not respond. Please try again.',
                HttpStatus.SERVICE_UNAVAILABLE,
              );
      } finally {
        clearTimeout(timer);
      }
      if (attempt < attempts) await new Promise((r) => setTimeout(r, 200 * 2 ** attempt + Math.random() * 100));
    }
    this.logger.warn(`Razorpay ${method} ${path.replace(/\/[a-z]+_[A-Za-z0-9]+/g, '/:id')} failed`);
    throw lastError;
  }

  async createOrder(input: {
    amountPaise: number;
    currency: 'INR';
    receipt: string;
    notes: Record<string, string>;
  }): Promise<GatewayOrder> {
    const o = await this.call<RzpRecord>('POST', '/v1/orders', {
      amount: input.amountPaise,
      currency: input.currency,
      receipt: input.receipt,
      notes: input.notes,
    });
    const id = str(o.id);
    if (!id || int(o.amount) !== input.amountPaise || o.currency !== input.currency)
      throw payError(PayErrorCode.PROVIDER_ERROR, 'The payment provider returned an unexpected order.', HttpStatus.BAD_GATEWAY);
    return {
      id,
      amountPaise: input.amountPaise,
      currency: input.currency,
      receipt: str(o.receipt),
      status: (str(o.status) as GatewayOrder['status']) ?? 'created',
    };
  }

  verifyCheckoutSignature(orderId: string, paymentId: string, signature: string): boolean {
    return hexEquals(razorpayCheckoutSignature(this.creds.keySecret, orderId, paymentId), signature);
  }

  verifyAndParseWebhook(rawBody: Buffer, headers: Record<string, string | undefined>): GatewayWebhookEvent {
    return verifyRazorpayStyleWebhook(this.creds.webhookSecret, rawBody, headers);
  }

  async fetchPayment(paymentId: string): Promise<GatewayPayment> {
    return mapRazorpayPayment(await this.call<RzpRecord>('GET', `/v1/payments/${encodeURIComponent(paymentId)}`));
  }

  async fetchOrderPayments(orderId: string): Promise<GatewayPayment[]> {
    const r = await this.call<{ items?: RzpRecord[] }>('GET', `/v1/orders/${encodeURIComponent(orderId)}/payments`);
    return (r.items ?? []).map(mapRazorpayPayment);
  }

  async capturePayment(paymentId: string, amountPaise: number, currency: 'INR'): Promise<GatewayPayment> {
    return mapRazorpayPayment(
      await this.call<RzpRecord>('POST', `/v1/payments/${encodeURIComponent(paymentId)}/capture`, {
        amount: amountPaise,
        currency,
      }),
    );
  }

  async createRefund(input: {
    paymentId: string;
    amountPaise: number;
    idempotencyKey: string;
    receipt: string;
    notes: Record<string, string>;
  }): Promise<GatewayRefund> {
    return mapRazorpayRefund(
      await this.call<RzpRecord>(
        'POST',
        `/v1/payments/${encodeURIComponent(input.paymentId)}/refund`,
        { amount: input.amountPaise, speed: 'normal', receipt: input.receipt, notes: input.notes },
        { 'X-Refund-Idempotency': input.idempotencyKey },
      ),
    );
  }

  async fetchRefund(paymentId: string, refundId: string): Promise<GatewayRefund> {
    return mapRazorpayRefund(
      await this.call<RzpRecord>(
        'GET',
        `/v1/payments/${encodeURIComponent(paymentId)}/refunds/${encodeURIComponent(refundId)}`,
      ),
    );
  }

  async createTransfer(input: {
    paymentId: string;
    account: string;
    amountPaise: number;
    notes: Record<string, string>;
  }): Promise<GatewayTransfer> {
    const r = await this.call<{ items?: RzpRecord[] }>(
      'POST',
      `/v1/payments/${encodeURIComponent(input.paymentId)}/transfers`,
      { transfers: [{ account: input.account, amount: input.amountPaise, currency: 'INR', notes: input.notes }] },
    );
    const first = r.items?.[0];
    if (!first) throw payError(PayErrorCode.PROVIDER_ERROR, 'No transfer was created.', HttpStatus.BAD_GATEWAY);
    return mapRazorpayTransfer(first);
  }

  async reverseTransfer(transferId: string, amountPaise: number): Promise<{ id: string; amountPaise: number }> {
    const r = await this.call<RzpRecord>('POST', `/v1/transfers/${encodeURIComponent(transferId)}/reversals`, {
      amount: amountPaise,
    });
    return { id: str(r.id) ?? '', amountPaise: int(r.amount) ?? amountPaise };
  }

  async fetchSettlementRecon(input: { year: number; month: number; day?: number }): Promise<GatewaySettlementLine[]> {
    const q = new URLSearchParams({ year: String(input.year), month: String(input.month), count: '1000' });
    if (input.day) q.set('day', String(input.day));
    const r = await this.call<{ items?: RzpRecord[] }>('GET', `/v1/settlements/recon/combined?${q.toString()}`);
    return (r.items ?? []).map((i) => ({
      entityId: str(i.entity_id) ?? '',
      type: str(i.type) ?? 'unknown',
      amountPaise: int(i.amount) ?? 0,
      feePaise: int(i.fee) ?? 0,
      taxPaise: int(i.tax) ?? 0,
      settled: i.settled === true,
      settlementId: str(i.settlement_id),
      orderId: str(i.order_id),
      paymentId: str(i.payment_id),
    }));
  }
}
