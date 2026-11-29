import { randomUUID } from 'crypto';
import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import {
  PayFulfilment,
  PayIntentStatus,
  PayPaymentStatus,
  PayRefundStatus,
  Prisma,
  type PayCoupon,
  type PayIntent,
} from '@prisma/client';
import {
  FASTQUE_BRAND_NAME,
  PAY_INTENT_TTL_MINUTES,
  PAY_MIN_AMOUNT_PAISE,
  PayErrorCode,
  computeCommissionPaise,
  computeCouponDiscountPaise,
  payReceipt,
  type AuthenticatedUser,
  type PayCheckoutDto,
  type PayClientFailureInput,
  type PayCreateIntentInput,
  type PayIntentDto,
  type PayReceiptDto,
  type PayVerifyCheckoutInput,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_GATEWAY, signatureInvalid, type GatewayPayment, type PayGateway } from './gateway/pay-gateway';
import { PayAuditService } from './pay-audit.service';
import {
  payAutoRefundOnFulfilmentFailure,
  payError,
  payInvalidState,
  payNotFound,
  payPurposeEnabled,
} from './pay-config';
import { PayRefundsService, toRefundDto } from './pay-refunds.service';
import { PayRouteService } from './pay-route.service';
import { PAYABLE_RESOLVERS, type PayableResolver, type Tx } from './payables/payable';

const LIVE: PayIntentStatus[] = [PayIntentStatus.CREATED, PayIntentStatus.ATTEMPTED];
const SETTLED: PayIntentStatus[] = [PayIntentStatus.PAID, PayIntentStatus.PARTIALLY_REFUNDED, PayIntentStatus.REFUNDED];

type IntentWithRelations = Prisma.PayIntentGetPayload<{ include: { payments: true; refunds: true } }>;

export type SettleOutcome = 'paid' | 'already_paid' | 'duplicate_refunded' | 'failed_attempt' | 'pending' | 'ignored';

/**
 * Creates payable intents and settles them. The only ways an intent becomes PAID:
 *  1. verifyCheckout: the checkout signature matches OUR stored order id, and a fresh provider
 *     lookup shows the payment captured for exactly this order, amount and currency; or
 *  2. a signature-verified webhook carrying a captured payment for this order and amount.
 * Both paths end in settleCaptured(), which runs under the intent's row lock and records the
 * provider payment id (unique), so double delivery or a race between the two is harmless.
 */
@Injectable()
export class PayIntentsService {
  private readonly logger = new Logger(PayIntentsService.name);
  private readonly resolvers: Map<string, PayableResolver>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PayAuditService,
    private readonly refunds: PayRefundsService,
    private readonly route: PayRouteService,
    @Inject(PAY_GATEWAY) readonly gateway: PayGateway,
    @Inject(PAYABLE_RESOLVERS) resolvers: PayableResolver[],
  ) {
    this.resolvers = new Map(resolvers.map((r) => [r.purpose, r]));
  }

  // ---------------------------------------------------------------- create

  async createIntent(actor: AuthenticatedUser, input: PayCreateIntentInput, idempotencyKey: string | undefined): Promise<PayCheckoutDto> {
    if (!idempotencyKey || !/^[A-Za-z0-9_-]{8,100}$/.test(idempotencyKey))
      throw payError(PayErrorCode.IDEMPOTENCY_KEY_REQUIRED, 'An Idempotency-Key header (8-100 letters, digits, - or _) is required.');
    if (!payPurposeEnabled(input.purpose))
      throw payError(PayErrorCode.PURPOSE_DISABLED, 'Online payment is not available for this yet.', HttpStatus.NOT_FOUND);
    const key = `${actor.id}:${idempotencyKey}`;
    const replay = await this.prisma.payIntent.findUnique({ where: { idempotencyKey: key } });
    if (replay) {
      if (replay.purpose !== input.purpose || replay.referenceId !== input.referenceId)
        throw payInvalidState('This Idempotency-Key was already used for a different payment.');
      return this.toCheckout(replay);
    }
    const resolver = this.resolvers.get(input.purpose);
    if (!resolver) throw payError(PayErrorCode.PURPOSE_DISABLED, 'Online payment is not available for this yet.', HttpStatus.NOT_FOUND);

    // Resume a live intent for the same thing (second tab, page reload) instead of a new order.
    const live = await this.prisma.payIntent.findFirst({
      where: { purpose: input.purpose, referenceId: input.referenceId, kind: input.kind, status: { in: [...LIVE, ...SETTLED] } },
    });
    if (live && SETTLED.includes(live.status) && input.kind !== 'BALANCE')
      throw payError(PayErrorCode.NOTHING_DUE, 'This is already paid.', HttpStatus.CONFLICT);

    const alreadyPaid = await this.netPaidForReference(input.purpose, input.referenceId);
    const quote = await resolver.quote({ referenceId: input.referenceId, kind: input.kind, planId: input.planId }, actor, alreadyPaid);
    if (quote.grossPaise < PAY_MIN_AMOUNT_PAISE)
      throw payError(PayErrorCode.NOTHING_DUE, 'The amount is below the online payment minimum of ₹1. Please pay at the venue.', HttpStatus.CONFLICT);

    if (live && LIVE.includes(live.status)) {
      const fresh = live.expiresAt > new Date() && live.customerUserId === actor.id && live.grossPaise === quote.grossPaise && !input.couponCode === !live.couponId;
      if (fresh) return this.toCheckout(live);
      await this.expireIntent(live.id, 'Replaced by a newer payment attempt.');
    }

    const coupon = input.couponCode ? await this.validateCoupon(input.couponCode, input.purpose, actor.id, quote.grossPaise) : null;
    const discount = coupon ? computeCouponDiscountPaise(quote.grossPaise, coupon) : 0;
    const amount = quote.grossPaise - discount;
    const rule = await this.route.commissionRuleFor(input.purpose, quote.payeeType, quote.payeeId);
    const commission = quote.payeeType === 'PLATFORM' ? 0 : computeCommissionPaise(amount, rule);

    const intentId = randomUUID();
    const receipt = payReceipt(input.purpose, intentId);
    // Provider call outside any transaction: network latency never holds row locks.
    const order = await this.gateway.createOrder({
      amountPaise: amount,
      currency: 'INR',
      receipt,
      notes: { fastque_intent: intentId, purpose: input.purpose, reference: input.referenceId },
    });
    try {
      const intent = await this.prisma.$transaction(async (tx) => {
        if (coupon) await this.reserveCoupon(tx, coupon, actor.id, intentId);
        const created = await tx.payIntent.create({
          data: {
            id: intentId,
            purpose: input.purpose,
            referenceId: input.referenceId,
            kind: input.kind,
            planId: input.planId ?? null,
            customerUserId: quote.customerUserId,
            payeeType: quote.payeeType,
            payeeId: quote.payeeId,
            salonId: quote.salonId,
            grossPaise: quote.grossPaise,
            discountPaise: discount,
            amountPaise: amount,
            couponId: coupon?.id ?? null,
            commissionBps: rule?.bps ?? 0,
            commissionFlatPaise: rule?.flatPaise ?? 0,
            commissionPaise: commission,
            provider: this.gateway.name,
            providerOrderId: order.id,
            receipt,
            idempotencyKey: key,
            description: quote.description,
            expiresAt: new Date(Date.now() + PAY_INTENT_TTL_MINUTES * 60_000),
          },
        });
        if (coupon)
          await tx.payCouponRedemption.create({ data: { couponId: coupon.id, intentId, customerUserId: actor.id } });
        await this.audit.log(tx, {
          actorUserId: actor.id,
          action: 'INTENT_CREATED',
          entityType: 'PayIntent',
          entityId: intentId,
          metadata: { purpose: input.purpose, amountPaise: amount, discountPaise: discount, commissionPaise: commission, providerOrderId: order.id },
        });
        return created;
      });
      return this.toCheckout(intent);
    } catch (e) {
      // Lost a race with a concurrent request for the same thing: return the winner.
      if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') {
        const winner =
          (await this.prisma.payIntent.findUnique({ where: { idempotencyKey: key } })) ??
          (await this.prisma.payIntent.findFirst({
            where: { purpose: input.purpose, referenceId: input.referenceId, kind: input.kind, status: { in: LIVE } },
          }));
        if (winner && winner.customerUserId === actor.id) return this.toCheckout(winner);
        throw payInvalidState('A payment for this is already in progress.');
      }
      throw e;
    }
  }

  private async netPaidForReference(purpose: PayIntent['purpose'], referenceId: string): Promise<number> {
    const rows = await this.prisma.payIntent.findMany({
      where: { purpose, referenceId, status: { in: SETTLED } },
      select: { grossPaise: true, amountPaise: true, amountRefundedPaise: true },
    });
    // Count what the customer owed as settled (gross), minus what was given back.
    return rows.reduce((s, r) => s + r.grossPaise - Math.round((r.amountRefundedPaise * r.grossPaise) / r.amountPaise), 0);
  }

  private async validateCoupon(code: string, purpose: PayIntent['purpose'], userId: string, grossPaise: number): Promise<PayCoupon> {
    const invalid = (msg: string) => payError(PayErrorCode.COUPON_INVALID, msg, HttpStatus.BAD_REQUEST);
    const c = await this.prisma.payCoupon.findUnique({ where: { code } });
    const now = new Date();
    if (!c || !c.isActive || (c.startsAt && c.startsAt > now) || (c.endsAt && c.endsAt < now)) throw invalid('This coupon is not valid.');
    if (!c.purposes.includes(purpose)) throw invalid('This coupon does not apply here.');
    if (grossPaise < c.minAmountPaise) throw invalid('The amount is below this coupon’s minimum.');
    if (computeCouponDiscountPaise(grossPaise, c) <= 0) throw invalid('This coupon gives no discount on this amount.');
    await this.assertCouponCapacity(this.prisma, c, userId);
    return c;
  }

  private async assertCouponCapacity(db: Tx | PrismaService, c: PayCoupon, userId: string) {
    const invalid = (msg: string) => payError(PayErrorCode.COUPON_INVALID, msg, HttpStatus.BAD_REQUEST);
    const [total, mine] = await Promise.all([
      db.payCouponRedemption.count({ where: { couponId: c.id, released: false } }),
      db.payCouponRedemption.count({ where: { couponId: c.id, released: false, customerUserId: userId } }),
    ]);
    if (c.usageLimit !== null && total >= c.usageLimit) throw invalid('This coupon has been fully used.');
    if (mine >= c.perCustomer) throw invalid('You have already used this coupon.');
  }

  private async reserveCoupon(tx: Tx, c: PayCoupon, userId: string, _intentId: string) {
    await tx.$queryRaw`SELECT id FROM pay_coupons WHERE id = ${c.id} FOR UPDATE`;
    await this.assertCouponCapacity(tx, c, userId);
  }

  // ---------------------------------------------------------------- verify / settle

  async verifyCheckout(actor: AuthenticatedUser, intentId: string, input: PayVerifyCheckoutInput): Promise<PayIntentDto> {
    const intent = await this.prisma.payIntent.findUnique({ where: { id: intentId } });
    if (!intent || intent.customerUserId !== actor.id) throw payNotFound();
    // Use OUR stored order id, never the one the browser sent back (Razorpay docs).
    if (input.razorpay_order_id !== intent.providerOrderId || !this.gateway.verifyCheckoutSignature(intent.providerOrderId, input.razorpay_payment_id, input.razorpay_signature)) {
      await this.audit.log(null, { actorUserId: actor.id, action: 'CHECKOUT_SIGNATURE_REJECTED', entityType: 'PayIntent', entityId: intent.id });
      throw signatureInvalid();
    }
    // Signature only proves the browser saw a payment; confirm state with the provider itself.
    const gp = await this.gateway.fetchPayment(input.razorpay_payment_id);
    await this.settle(intent.id, gp, 'checkout');
    return this.getIntent(actor, intent.id);
  }

  /** Informational: the browser reported a checkout failure. Never changes money state. */
  async recordClientFailure(actor: AuthenticatedUser, intentId: string, input: PayClientFailureInput): Promise<void> {
    const intent = await this.prisma.payIntent.findUnique({ where: { id: intentId } });
    if (!intent || intent.customerUserId !== actor.id) throw payNotFound();
    await this.audit.log(null, {
      actorUserId: actor.id,
      action: 'CHECKOUT_FAILED_CLIENT',
      entityType: 'PayIntent',
      entityId: intent.id,
      metadata: { code: input.code ?? null, reason: input.reason ?? null },
    });
  }

  /**
   * Applies a provider payment to its intent. Checks order id, amount and currency first; captures
   * an authorized payment; records failures without ever downgrading a captured payment.
   */
  async settle(intentId: string, gpIn: GatewayPayment, source: 'checkout' | 'webhook' | 'reconciliation'): Promise<SettleOutcome> {
    let gp = gpIn;
    const intent = await this.prisma.payIntent.findUnique({ where: { id: intentId } });
    if (!intent) return 'ignored';
    if (gp.orderId !== intent.providerOrderId || gp.currency !== intent.currency || gp.amountPaise !== intent.amountPaise) {
      await this.audit.log(null, {
        actorUserId: null,
        action: 'PAYMENT_MISMATCH',
        entityType: 'PayIntent',
        entityId: intent.id,
        metadata: { source, providerPaymentId: gp.id, orderMatches: gp.orderId === intent.providerOrderId, amountPaise: gp.amountPaise, currency: gp.currency },
      });
      throw payError(PayErrorCode.AMOUNT_MISMATCH, 'The payment does not match this order.', HttpStatus.CONFLICT);
    }
    if (gp.status === 'authorized') {
      try {
        gp = await this.gateway.capturePayment(gp.id, intent.amountPaise, 'INR');
      } catch (e) {
        // Re-read: it may have been auto-captured meanwhile.
        gp = await this.gateway.fetchPayment(gp.id).catch(() => gp);
        if (gp.status !== 'captured') {
          await this.recordAttempt(intent.id, gp, PayPaymentStatus.AUTHORIZED, source);
          this.logger.warn(`Capture pending for ${gp.id}: ${(e as Error).message}`);
          return 'pending';
        }
      }
    }
    if (gp.status === 'captured' || (gp.status === 'refunded' && gp.captured)) return this.settleCaptured(intent.id, gp, source);
    if (gp.status === 'failed') {
      await this.recordAttempt(intent.id, gp, PayPaymentStatus.FAILED, source);
      return 'failed_attempt';
    }
    await this.recordAttempt(intent.id, gp, PayPaymentStatus.CREATED, source);
    return 'pending';
  }

  private async recordAttempt(intentId: string, gp: GatewayPayment, status: PayPaymentStatus, source: string) {
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw`SELECT id FROM pay_intents WHERE id = ${intentId} FOR UPDATE`;
      const existing = await tx.payPayment.findUnique({ where: { providerPaymentId: gp.id } });
      if (existing?.status === PayPaymentStatus.CAPTURED) return; // never downgrade
      await tx.payPayment.upsert({
        where: { providerPaymentId: gp.id },
        update: { status, errorCode: gp.errorCode, errorReason: gp.errorReason, method: gp.method },
        create: {
          intentId,
          provider: this.gateway.name,
          providerPaymentId: gp.id,
          status,
          method: gp.method,
          amountPaise: gp.amountPaise,
          currency: gp.currency,
          errorCode: gp.errorCode,
          errorReason: gp.errorReason,
          signatureVerifiedAt: source === 'checkout' ? new Date() : null,
        },
      });
      if (!existing)
        await tx.payIntent.updateMany({
          where: { id: intentId, status: { in: LIVE } },
          data: {
            status: PayIntentStatus.ATTEMPTED,
            attemptCount: { increment: 1 },
            ...(status === PayPaymentStatus.FAILED ? { failureCode: gp.errorCode, failureReason: gp.errorReason ?? 'Payment failed.' } : {}),
          },
        });
      if (status === PayPaymentStatus.FAILED)
        await this.audit.log(tx, {
          actorUserId: null,
          action: 'PAYMENT_FAILED',
          entityType: 'PayIntent',
          entityId: intentId,
          metadata: { source, providerPaymentId: gp.id, errorCode: gp.errorCode, errorReason: gp.errorReason },
        });
    });
  }

  private async settleCaptured(intentId: string, gp: GatewayPayment, source: string): Promise<SettleOutcome> {
    const followUps: { refundIds: string[]; transfer: boolean } = { refundIds: [], transfer: false };
    const outcome = await this.prisma.$transaction(
      async (tx): Promise<SettleOutcome> => {
        await tx.$queryRaw`SELECT id FROM pay_intents WHERE id = ${intentId} FOR UPDATE`;
        const intent = await tx.payIntent.findUniqueOrThrow({ where: { id: intentId } });
        const prior = await tx.payPayment.findFirst({ where: { intentId, status: PayPaymentStatus.CAPTURED } });
        const payment = await tx.payPayment.upsert({
          where: { providerPaymentId: gp.id },
          update: {
            status: PayPaymentStatus.CAPTURED,
            capturedAt: new Date(),
            method: gp.method,
            feePaise: gp.feePaise,
            taxPaise: gp.taxPaise,
            errorCode: null,
            errorReason: null,
            ...(source === 'checkout' ? { signatureVerifiedAt: new Date() } : {}),
          },
          create: {
            intentId,
            provider: this.gateway.name,
            providerPaymentId: gp.id,
            status: PayPaymentStatus.CAPTURED,
            method: gp.method,
            amountPaise: gp.amountPaise,
            currency: gp.currency,
            feePaise: gp.feePaise,
            taxPaise: gp.taxPaise,
            capturedAt: new Date(),
            signatureVerifiedAt: source === 'checkout' ? new Date() : null,
          },
        });
        if (prior && prior.id === payment.id) return 'already_paid';
        if (prior || SETTLED.includes(intent.status)) {
          // A second captured payment on one order (or after settlement): give it back in full.
          const r = await this.refunds.createRefund(
            intentId,
            { reason: 'DUPLICATE', note: `Duplicate capture ${gp.id}`, requestedById: null, autoApprove: true, paymentId: payment.id },
            tx,
          ).catch(() => null);
          if (r) followUps.refundIds.push(r.id);
          return 'duplicate_refunded';
        }
        // If a newer live intent exists for the same thing, the customer paid this one: cancel it.
        await tx.payIntent.updateMany({
          where: { id: { not: intentId }, purpose: intent.purpose, referenceId: intent.referenceId, kind: intent.kind, status: { in: LIVE } },
          data: { status: PayIntentStatus.CANCELLED, failureReason: 'Superseded by a completed payment.' },
        });
        const otherPaid = await tx.payIntent.findFirst({
          where: { id: { not: intentId }, purpose: intent.purpose, referenceId: intent.referenceId, kind: intent.kind, status: { in: SETTLED } },
        });
        if (otherPaid) {
          // Paid twice through two different orders (an expired one completing late).
          await tx.payIntent.update({ where: { id: intentId }, data: { paidAt: new Date(), fulfilment: PayFulfilment.FAILED, failureReason: 'Already paid through another order.' } });
          const r = await this.refunds.createRefund(intentId, { reason: 'DUPLICATE', note: 'Paid twice', requestedById: null, autoApprove: true }, tx);
          followUps.refundIds.push(r.id);
          await this.audit.log(tx, { actorUserId: null, action: 'DUPLICATE_PAYMENT_REFUNDED', entityType: 'PayIntent', entityId: intentId, metadata: { providerPaymentId: gp.id } });
          return 'duplicate_refunded';
        }
        await tx.payIntent.update({
          where: { id: intentId },
          data: { status: PayIntentStatus.PAID, paidAt: new Date(), failureCode: null, failureReason: null },
        });
        const resolver = this.resolvers.get(intent.purpose);
        const result = resolver
          ? await resolver.fulfil(tx, intent, { providerPaymentId: gp.id, method: gp.method })
          : { ok: false as const, reason: 'No handler for this payment purpose.' };
        if (result.ok) {
          await tx.payIntent.update({ where: { id: intentId }, data: { fulfilment: PayFulfilment.FULFILLED, fulfilledAt: new Date() } });
          followUps.transfer = true;
        } else {
          await tx.payIntent.update({ where: { id: intentId }, data: { fulfilment: PayFulfilment.FAILED, failureReason: result.reason.slice(0, 200) } });
          if (payAutoRefundOnFulfilmentFailure()) {
            const r = await this.refunds.createRefund(
              intentId,
              { reason: 'FULFILMENT_FAILED', note: result.reason, requestedById: null, autoApprove: true },
              tx,
            );
            followUps.refundIds.push(r.id);
          }
        }
        await this.audit.log(tx, {
          actorUserId: null,
          action: result.ok ? 'PAYMENT_CAPTURED' : 'PAYMENT_CAPTURED_FULFILMENT_FAILED',
          entityType: 'PayIntent',
          entityId: intentId,
          metadata: { source, providerPaymentId: gp.id, amountPaise: gp.amountPaise, method: gp.method, ...(result.ok ? {} : { reason: result.reason }) },
        });
        return 'paid';
      },
      { timeout: 15_000 },
    );
    // Provider side effects after commit; reconciliation retries anything that fails here.
    for (const id of followUps.refundIds) await this.refunds.execute(id).catch((e) => this.logger.warn(`Refund ${id}: ${(e as Error).message}`));
    if (followUps.transfer) await this.route.transferForIntent(intentId).catch((e) => this.logger.warn(`Transfer ${intentId}: ${(e as Error).message}`));
    return outcome;
  }

  async expireIntent(intentId: string, reason: string): Promise<boolean> {
    return this.prisma.$transaction(async (tx) => {
      const claimed = await tx.payIntent.updateMany({
        where: { id: intentId, status: { in: LIVE } },
        data: { status: PayIntentStatus.EXPIRED, failureReason: reason.slice(0, 200) },
      });
      if (claimed.count === 0) return false;
      await tx.payCouponRedemption.updateMany({ where: { intentId }, data: { released: true } });
      await this.audit.log(tx, { actorUserId: null, action: 'INTENT_EXPIRED', entityType: 'PayIntent', entityId: intentId, metadata: { reason } });
      return true;
    });
  }

  // ---------------------------------------------------------------- webhooks

  async handleWebhook(rawBody: Buffer | undefined, headers: Record<string, string | undefined>): Promise<{ ok: true; duplicate?: boolean }> {
    if (!rawBody) throw signatureInvalid();
    let event;
    try {
      event = this.gateway.verifyAndParseWebhook(rawBody, headers);
    } catch (e) {
      await this.audit.log(null, { actorUserId: null, action: 'WEBHOOK_REJECTED', entityType: 'PayWebhookEvent', entityId: 'unverified' });
      throw e;
    }
    let row = await this.prisma.payWebhookEvent
      .create({
        data: {
          provider: this.gateway.name,
          providerEventId: event.eventId,
          eventType: event.type.slice(0, 60),
          // Only ids and statuses are kept (no customer contact, card or VPA details).
          payload: this.redactedEvent(event) as Prisma.InputJsonValue,
        },
      })
      .catch(async (e) => {
        if (e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002') return null;
        throw e;
      });
    if (!row) {
      row = await this.prisma.payWebhookEvent.findUniqueOrThrow({
        where: { provider_providerEventId: { provider: this.gateway.name, providerEventId: event.eventId } },
      });
      if (row.processedAt) return { ok: true, duplicate: true };
    }
    try {
      await this.processEvent(event);
      await this.prisma.payWebhookEvent.update({ where: { id: row.id }, data: { processedAt: new Date(), error: null } });
    } catch (e) {
      const code = (e as { code?: string }).code;
      const permanent = code === PayErrorCode.AMOUNT_MISMATCH;
      await this.prisma.payWebhookEvent.update({
        where: { id: row.id },
        data: { error: ((e as Error).message ?? 'error').slice(0, 300), processedAt: permanent ? new Date() : null },
      });
      // Permanent problems are acknowledged (and audited); transient ones get a 5xx so the provider retries.
      if (!permanent) throw payError(PayErrorCode.PROVIDER_ERROR, 'Webhook processing failed; please retry.', HttpStatus.SERVICE_UNAVAILABLE);
    }
    return { ok: true };
  }

  private redactedEvent(event: ReturnType<PayGateway['verifyAndParseWebhook']>) {
    return {
      type: event.type,
      createdAt: event.createdAt,
      orderId: event.orderId ?? null,
      payment: event.payment
        ? { id: event.payment.id, status: event.payment.status, amountPaise: event.payment.amountPaise, currency: event.payment.currency, method: event.payment.method }
        : null,
      refund: event.refund ?? null,
      transfer: event.transfer ? { id: event.transfer.id, status: event.transfer.status, amountPaise: event.transfer.amountPaise } : null,
    };
  }

  private async processEvent(event: ReturnType<PayGateway['verifyAndParseWebhook']>): Promise<void> {
    if (event.type.startsWith('payment.') || event.type === 'order.paid') {
      if (!event.payment?.orderId) return;
      const intent = await this.prisma.payIntent.findUnique({ where: { providerOrderId: event.payment.orderId } });
      if (!intent) return; // not a FastQue Pay order (e.g. another integration on the account)
      await this.settle(intent.id, event.payment, 'webhook');
      return;
    }
    if (event.type.startsWith('refund.') && event.refund) {
      await this.refunds.applyProviderRefund(event.refund);
      return;
    }
    if (event.type.startsWith('transfer.') && event.transfer) {
      await this.prisma.$transaction((tx) => this.route.applyProviderTransfer(tx, event.transfer!));
    }
  }

  // ---------------------------------------------------------------- reads

  async getIntent(actor: AuthenticatedUser, intentId: string): Promise<PayIntentDto> {
    const intent = await this.prisma.payIntent.findUnique({ where: { id: intentId }, include: { payments: true, refunds: true } });
    if (!intent || intent.customerUserId !== actor.id) throw payNotFound();
    return this.toDto(intent);
  }

  async listMine(actor: AuthenticatedUser): Promise<PayIntentDto[]> {
    const rows = await this.prisma.payIntent.findMany({
      where: { customerUserId: actor.id, status: { not: PayIntentStatus.CANCELLED } },
      include: { payments: true, refunds: true },
      orderBy: { createdAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => this.toDto(r));
  }

  async receipt(actor: AuthenticatedUser, intentId: string): Promise<PayReceiptDto> {
    const intent = await this.prisma.payIntent.findUnique({ where: { id: intentId }, include: { payments: true, refunds: true } });
    if (!intent || intent.customerUserId !== actor.id) throw payNotFound();
    if (!SETTLED.includes(intent.status)) throw payInvalidState('A receipt is available once the payment is complete.');
    const captured = intent.payments.find((p) => p.status === PayPaymentStatus.CAPTURED) ?? null;
    return {
      receiptNumber: intent.receipt,
      issuedBy: FASTQUE_BRAND_NAME,
      description: intent.description,
      purpose: intent.purpose,
      amountPaise: intent.amountPaise,
      discountPaise: intent.discountPaise,
      grossPaise: intent.grossPaise,
      amountRefundedPaise: intent.amountRefundedPaise,
      currency: intent.currency,
      method: captured?.method ?? null,
      providerPaymentId: captured?.providerPaymentId ?? null,
      paidAt: intent.paidAt?.toISOString() ?? null,
      status: intent.status,
      refunds: intent.refunds
        .filter((r) => r.status !== PayRefundStatus.REJECTED)
        .map((r) => ({ amountPaise: r.amountPaise, status: r.status, processedAt: r.processedAt?.toISOString() ?? null })),
      testMode: this.gateway.testMode,
    };
  }

  toCheckout(i: PayIntent): PayCheckoutDto {
    return {
      intentId: i.id,
      status: i.status,
      provider: i.provider,
      simulator: this.gateway.simulator,
      keyId: this.gateway.publicKeyId,
      orderId: i.providerOrderId,
      amountPaise: i.amountPaise,
      currency: i.currency,
      discountPaise: i.discountPaise,
      name: FASTQUE_BRAND_NAME,
      description: i.description,
      expiresAt: i.expiresAt.toISOString(),
    };
  }

  toDto(i: IntentWithRelations): PayIntentDto {
    const captured = i.payments.find((p) => p.status === PayPaymentStatus.CAPTURED) ?? null;
    return {
      id: i.id,
      purpose: i.purpose,
      referenceId: i.referenceId,
      kind: i.kind,
      status: i.status,
      fulfilment: i.fulfilment,
      amountPaise: i.amountPaise,
      grossPaise: i.grossPaise,
      discountPaise: i.discountPaise,
      commissionPaise: i.commissionPaise,
      amountRefundedPaise: i.amountRefundedPaise,
      currency: i.currency,
      provider: i.provider,
      providerOrderId: i.providerOrderId,
      receipt: i.receipt,
      description: i.description,
      payeeType: i.payeeType,
      payeeId: i.payeeId,
      salonId: i.salonId,
      customerUserId: i.customerUserId,
      failureReason: i.failureReason,
      method: captured?.method ?? null,
      providerPaymentId: captured?.providerPaymentId ?? null,
      paidAt: i.paidAt?.toISOString() ?? null,
      createdAt: i.createdAt.toISOString(),
      refunds: i.refunds.map(toRefundDto),
    };
  }
}
