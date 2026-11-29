import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { randomUUID } from 'crypto';
import { PayIntentStatus, PayPaymentStatus, PayRefundStatus, type PayRefund } from '@prisma/client';
import {
  PayErrorCode,
  hasPayPermission,
  intentStatusAfterRefunds,
  refundablePaise,
  type AuthenticatedUser,
  type PayRefundDecisionInput,
  type PayRefundDto,
  type PayRefundReason,
  type PayRefundRequestInput,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { PAY_GATEWAY, type GatewayRefund, type PayGateway } from './gateway/pay-gateway';
import { PayAuditService } from './pay-audit.service';
import { payError, payForbidden, payInvalidState, payNotFound } from './pay-config';
import { PayRouteService } from './pay-route.service';
import { PAYABLE_RESOLVERS, type PayableResolver, type Tx } from './payables/payable';

export const toRefundDto = (r: PayRefund): PayRefundDto => ({
  id: r.id,
  intentId: r.intentId,
  amountPaise: r.amountPaise,
  reason: r.reason,
  note: r.note,
  status: r.status,
  requestedById: r.requestedById,
  decidedById: r.decidedById,
  decisionNote: r.decisionNote,
  providerRefundId: r.providerRefundId,
  failureReason: r.failureReason,
  createdAt: r.createdAt.toISOString(),
  processedAt: r.processedAt?.toISOString() ?? null,
});

const REFUNDABLE_INTENT: PayIntentStatus[] = [PayIntentStatus.PAID, PayIntentStatus.PARTIALLY_REFUNDED];

/**
 * Refund workflow: REQUESTED → APPROVED | REJECTED → PROCESSING → PROCESSED | FAILED.
 *  - Customers request refunds on their own payments; salon owners on their salon's payments;
 *    finance roles on any payment. Only PLATFORM_ADMIN / CO_FOUNDER approve, never their own request.
 *  - The refundable balance is checked under the intent's row lock, so concurrent requests can
 *    never commit more than was paid.
 *  - "Processed" comes only from the provider (webhook or reconciliation lookup).
 *  - System refunds (paid but booking/order could not be completed) are auto-approved by policy.
 */
@Injectable()
export class PayRefundsService {
  private readonly logger = new Logger(PayRefundsService.name);
  private readonly resolvers: Map<string, PayableResolver>;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PayAuditService,
    private readonly route: PayRouteService,
    private readonly salonAccess: SalonAccessService,
    @Inject(PAY_GATEWAY) private readonly gateway: PayGateway,
    @Inject(PAYABLE_RESOLVERS) resolvers: PayableResolver[],
  ) {
    this.resolvers = new Map(resolvers.map((r) => [r.purpose, r]));
  }

  private async assertCanRequest(actor: AuthenticatedUser, intent: { customerUserId: string | null; salonId: string | null; payeeType: string }) {
    if (hasPayPermission(actor.roles, 'requestRefunds')) return;
    if (intent.customerUserId === actor.id) return;
    if (intent.salonId && intent.payeeType === 'SALON') {
      await this.salonAccess.assertOwnerAccess(actor.id, intent.salonId).catch(() => {
        throw payNotFound();
      });
      return;
    }
    throw payNotFound();
  }

  async request(actor: AuthenticatedUser, intentId: string, input: PayRefundRequestInput): Promise<PayRefundDto> {
    const intent = await this.prisma.payIntent.findUnique({ where: { id: intentId } });
    if (!intent) throw payNotFound();
    await this.assertCanRequest(actor, intent);
    const refund = await this.createRefund(intentId, {
      amountPaise: input.amountPaise,
      reason: input.reason,
      note: input.note ?? null,
      requestedById: actor.id,
      autoApprove: false,
    });
    return toRefundDto(refund);
  }

  /** Creates a refund under the intent lock. System refunds pass requestedById null + autoApprove. */
  async createRefund(
    intentId: string,
    input: {
      amountPaise?: number;
      reason: PayRefundReason;
      note: string | null;
      requestedById: string | null;
      autoApprove: boolean;
      /** Defaults to the intent's first captured payment; set for a duplicate capture. */
      paymentId?: string;
    },
    db?: Tx,
  ): Promise<PayRefund> {
    const run = async (tx: Tx) => {
      await tx.$queryRaw`SELECT id FROM pay_intents WHERE id = ${intentId} FOR UPDATE`;
      const intent = await tx.payIntent.findUnique({
        where: { id: intentId },
        include: { refunds: true, payments: { where: { status: PayPaymentStatus.CAPTURED }, orderBy: { capturedAt: 'asc' } } },
      });
      if (!intent) throw payNotFound();
      const payment = input.paymentId ? intent.payments.find((p) => p.id === input.paymentId) : intent.payments[0];
      if (!payment) throw payInvalidState('This payment has not been captured, so there is nothing to refund.');
      if (!REFUNDABLE_INTENT.includes(intent.status) && !input.autoApprove)
        throw payInvalidState('This payment cannot be refunded in its current state.');
      // Refunds are against the captured payment's amount (a duplicate capture is refunded on its own row).
      const paid = payment.amountPaise;
      const balance = refundablePaise(paid, intent.refunds.filter((r) => r.paymentId === payment.id));
      const amount = input.amountPaise ?? balance;
      if (amount <= 0 || amount > balance)
        throw payError(PayErrorCode.REFUND_EXCEEDS_PAID, 'The refund is more than the refundable balance.', HttpStatus.CONFLICT, { refundablePaise: balance });
      const id = randomUUID();
      const refund = await tx.payRefund.create({
        data: {
          id,
          intentId,
          paymentId: payment.id,
          amountPaise: amount,
          reason: input.reason,
          note: input.note?.slice(0, 500) ?? null,
          status: input.autoApprove ? PayRefundStatus.APPROVED : PayRefundStatus.REQUESTED,
          requestedById: input.requestedById,
          decidedAt: input.autoApprove ? new Date() : null,
          decisionNote: input.autoApprove ? 'Approved automatically by FastQue Pay policy.' : null,
          // ≥ 10 chars of [A-Za-z0-9_-] as Razorpay requires for X-Refund-Idempotency.
          idempotencyKey: `fqrf_${id.replace(/-/g, '')}`,
        },
      });
      await this.audit.log(tx, {
        actorUserId: input.requestedById,
        action: input.autoApprove ? 'REFUND_AUTO_APPROVED' : 'REFUND_REQUESTED',
        entityType: 'PayRefund',
        entityId: refund.id,
        metadata: { intentId, amountPaise: amount, reason: input.reason },
      });
      return refund;
    };
    return db ? run(db) : this.prisma.$transaction(run);
  }

  async decide(actor: AuthenticatedUser, refundId: string, input: PayRefundDecisionInput): Promise<PayRefundDto> {
    if (!hasPayPermission(actor.roles, 'approveRefunds')) throw payForbidden('Only finance approvers can decide refunds.');
    const refund = await this.prisma.$transaction(async (tx) => {
      const r = await tx.payRefund.findUnique({ where: { id: refundId } });
      if (!r) throw payNotFound('Refund');
      if (r.status !== PayRefundStatus.REQUESTED) throw payInvalidState('This refund has already been decided.');
      if (r.requestedById === actor.id)
        throw payError(PayErrorCode.SELF_APPROVAL, 'Someone else must approve a refund you requested.', HttpStatus.FORBIDDEN);
      const claimed = await tx.payRefund.updateMany({
        where: { id: r.id, status: PayRefundStatus.REQUESTED },
        data: {
          status: input.action === 'APPROVE' ? PayRefundStatus.APPROVED : PayRefundStatus.REJECTED,
          decidedById: actor.id,
          decidedAt: new Date(),
          decisionNote: input.note?.slice(0, 500) ?? null,
        },
      });
      if (claimed.count !== 1) throw payInvalidState('This refund has already been decided.');
      await this.audit.log(tx, {
        actorUserId: actor.id,
        action: input.action === 'APPROVE' ? 'REFUND_APPROVED' : 'REFUND_REJECTED',
        entityType: 'PayRefund',
        entityId: r.id,
        metadata: { amountPaise: r.amountPaise, note: input.note ?? null },
      });
      return tx.payRefund.findUniqueOrThrow({ where: { id: r.id } });
    });
    if (refund.status === PayRefundStatus.APPROVED) await this.execute(refund.id);
    return toRefundDto(await this.prisma.payRefund.findUniqueOrThrow({ where: { id: refund.id } }));
  }

  /**
   * Sends an APPROVED refund to the provider. The provider call carries the refund's idempotency
   * key, so a retry after a timeout returns the same provider refund instead of a second one.
   */
  async execute(refundId: string): Promise<void> {
    const r = await this.prisma.payRefund.findUnique({ where: { id: refundId }, include: { payment: true, intent: true } });
    if (!r || r.status !== PayRefundStatus.APPROVED) return;
    let gr: GatewayRefund;
    try {
      gr = await this.gateway.createRefund({
        paymentId: r.payment.providerPaymentId,
        amountPaise: r.amountPaise,
        idempotencyKey: r.idempotencyKey,
        receipt: `FQR-${r.id.replace(/-/g, '')}`.slice(0, 40),
        notes: { fastque_refund: r.id, fastque_intent: r.intentId },
      });
    } catch (e) {
      // Stays APPROVED; reconciliation retries with the same idempotency key.
      await this.prisma.payRefund.update({ where: { id: r.id }, data: { failureReason: 'Provider unavailable; will retry automatically.' } });
      this.logger.warn(`Refund ${r.id} not sent yet: ${(e as Error).message}`);
      return;
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.payRefund.updateMany({
        where: { id: r.id, status: PayRefundStatus.APPROVED },
        data: { status: PayRefundStatus.PROCESSING, providerRefundId: gr.id, failureReason: null },
      });
      await this.audit.log(tx, {
        actorUserId: null,
        action: 'REFUND_SENT',
        entityType: 'PayRefund',
        entityId: r.id,
        metadata: { providerRefundId: gr.id, amountPaise: r.amountPaise },
      });
    });
    if (gr.status !== 'pending') await this.applyProviderRefund(gr);
  }

  /** Provider says a refund is processed/failed (webhook or reconciliation lookup). Idempotent. */
  async applyProviderRefund(gr: GatewayRefund, db?: Tx): Promise<void> {
    if (gr.status === 'pending') return;
    let processed: { intentId: string; amountPaise: number; paidPaise: number } | null = null;
    const run = async (tx: Tx) => {
      const r = await tx.payRefund.findUnique({ where: { providerRefundId: gr.id } });
      if (!r) return;
      await tx.$queryRaw`SELECT id FROM pay_intents WHERE id = ${r.intentId} FOR UPDATE`;
      const fresh = await tx.payRefund.findUniqueOrThrow({ where: { id: r.id } });
      if (fresh.status === PayRefundStatus.PROCESSED || fresh.status === PayRefundStatus.FAILED) return;
      if (gr.amountPaise !== fresh.amountPaise) this.logger.warn(`Refund ${fresh.id}: provider amount differs`);
      if (gr.status === 'failed') {
        await tx.payRefund.update({ where: { id: fresh.id }, data: { status: PayRefundStatus.FAILED, failureReason: 'The provider could not process this refund.' } });
        await this.audit.log(tx, { actorUserId: null, action: 'REFUND_FAILED', entityType: 'PayRefund', entityId: fresh.id });
        return;
      }
      await tx.payRefund.update({ where: { id: fresh.id }, data: { status: PayRefundStatus.PROCESSED, processedAt: new Date() } });
      const intent = await tx.payIntent.findUniqueOrThrow({
        where: { id: fresh.intentId },
        include: {
          refunds: { where: { status: PayRefundStatus.PROCESSED } },
          payments: { where: { status: PayPaymentStatus.CAPTURED }, orderBy: { capturedAt: 'asc' }, take: 1 },
        },
      });
      const primaryId = intent.payments[0]?.id;
      await this.audit.log(tx, {
        actorUserId: null,
        action: 'REFUND_PROCESSED',
        entityType: 'PayRefund',
        entityId: fresh.id,
        metadata: { amountPaise: fresh.amountPaise, providerRefundId: gr.id },
      });
      // A refund of a duplicate capture does not change what was paid for the item itself.
      if (fresh.paymentId !== primaryId) return;
      const total = intent.refunds.filter((x) => x.paymentId === primaryId).reduce((s, x) => s + x.amountPaise, 0);
      const refundedOnIntent = Math.min(total, intent.amountPaise);
      const liveStatuses: PayIntentStatus[] = [PayIntentStatus.PAID, PayIntentStatus.PARTIALLY_REFUNDED];
      await tx.payIntent.update({
        where: { id: intent.id },
        data: {
          amountRefundedPaise: refundedOnIntent,
          // A refund of a duplicate capture on an expired/cancelled intent leaves its status alone.
          ...(liveStatuses.includes(intent.status) ? { status: intentStatusAfterRefunds(intent.amountPaise, refundedOnIntent) } : {}),
        },
      });
      // Domain effects only for items that were actually delivered (not paid-but-unfulfilled).
      if (intent.fulfilment === 'FULFILLED')
        await this.resolvers.get(intent.purpose)?.onRefunded?.(tx, intent, { id: fresh.id, amountPaise: fresh.amountPaise }, refundedOnIntent);
      processed = { intentId: intent.id, amountPaise: fresh.amountPaise, paidPaise: intent.amountPaise };
    };
    if (db) await run(db);
    else await this.prisma.$transaction(run);
    const p = processed as { intentId: string; amountPaise: number; paidPaise: number } | null;
    if (p) await this.route.reverseForRefund(p.intentId, p.amountPaise, p.paidPaise);
  }

  async listForIntent(intentId: string): Promise<PayRefundDto[]> {
    return (await this.prisma.payRefund.findMany({ where: { intentId }, orderBy: { createdAt: 'asc' } })).map(toRefundDto);
  }

  async listQueue(status?: PayRefundStatus): Promise<Array<PayRefundDto & { description: string; purpose: string }>> {
    const rows = await this.prisma.payRefund.findMany({
      where: status ? { status } : {},
      include: { intent: { select: { description: true, purpose: true } } },
      orderBy: { createdAt: 'desc' },
      take: 200,
    });
    return rows.map((r) => ({ ...toRefundDto(r), description: r.intent.description, purpose: r.intent.purpose }));
  }
}

