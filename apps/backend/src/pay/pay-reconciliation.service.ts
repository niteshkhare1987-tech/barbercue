import { Inject, Injectable, Logger, OnModuleDestroy, OnModuleInit } from '@nestjs/common';
import { PayFulfilment, PayIntentStatus, PayRefundStatus, PayTransferStatus, Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_GATEWAY, type PayGateway } from './gateway/pay-gateway';
import { PayAuditService } from './pay-audit.service';
import { configuredPayProvider, payAutoRefundOnFulfilmentFailure, payEnabled } from './pay-config';
import { PayIntentsService } from './pay-intents.service';
import { payReconcileGate } from './pay-reconcile-gate';
import { PayRefundsService } from './pay-refunds.service';
import { PayRouteService } from './pay-route.service';
import { PAYABLE_RESOLVERS, type PayableResolver } from './payables/payable';

type Item = { intentId: string | null; kind: string; detail: string };

/**
 * Automated reconciliation and failed-payment recovery. Each run:
 *  1. Unpaid intents older than 2 minutes: asks the provider for the order's payments. A captured
 *     payment we never heard about (lost webhook, closed tab) is settled; an authorized one is
 *     captured; an intent past its expiry with nothing paid is expired and its coupon released.
 *  2. Refunds approved but not yet sent (provider outage) are sent with the same idempotency key;
 *     refunds stuck in PROCESSING are looked up.
 *  3. Paid-but-unfulfilled intents without a refund get one (when auto-refund is on).
 *  4. Missing or failed Route transfers are (re)sent.
 *  5. Today's provider settlement lines are compared with our captured payments.
 * Runs every PAY_RECONCILE_INTERVAL_SECONDS (default 300; 0 disables) while something is waiting
 * (see payReconcileGate), as a safety check every 6 hours, and on demand by an admin.
 */
@Injectable()
export class PayReconciliationService implements OnModuleInit, OnModuleDestroy {
  private readonly logger = new Logger(PayReconciliationService.name);
  private timer: NodeJS.Timeout | null = null;
  private running = false;
  /** A refund could not be created in the last run and must be tried again. */
  private refundMissing = false;

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PayAuditService,
    private readonly intents: PayIntentsService,
    private readonly refunds: PayRefundsService,
    private readonly route: PayRouteService,
    @Inject(PAY_GATEWAY) private readonly gateway: PayGateway,
    @Inject(PAYABLE_RESOLVERS) resolverList: PayableResolver[],
  ) {
    this.resolvers = new Map(resolverList.map((x) => [x.purpose, x]));
  }

  private readonly resolvers: Map<string, PayableResolver>;

  onModuleInit(): void {
    const seconds = Number(process.env.PAY_RECONCILE_INTERVAL_SECONDS ?? 300);
    if (!payEnabled() || configuredPayProvider() === 'none' || !Number.isFinite(seconds) || seconds <= 0) return;
    this.timer = setInterval(() => void this.tick().catch((e) => this.logger.error(`Reconciliation failed: ${(e as Error).message}`)), Math.max(60, seconds) * 1000);
    this.timer.unref();
  }

  onModuleDestroy(): void {
    if (this.timer) clearInterval(this.timer);
  }

  private async tick(): Promise<void> {
    await payReconcileGate.run(async () => {
      await this.run(null);
      const [intent, refund, transfer] = await Promise.all([
        this.prisma.payIntent.findFirst({ where: { status: { in: [PayIntentStatus.CREATED, PayIntentStatus.ATTEMPTED] } }, select: { id: true } }),
        this.prisma.payRefund.findFirst({ where: { status: { in: [PayRefundStatus.APPROVED, PayRefundStatus.PROCESSING] } }, select: { id: true } }),
        this.prisma.payTransfer.findFirst({ where: { status: PayTransferStatus.PENDING }, select: { id: true } }),
      ]);
      return intent || refund || transfer || this.refundMissing ? new Date() : null;
    });
  }

  async run(triggeredById: string | null) {
    if (this.running) return null;
    this.running = true;
    this.refundMissing = false;
    const run = await this.prisma.payReconciliationRun.create({ data: { triggeredById } });
    const items: Item[] = [];
    let checked = 0;
    let recovered = 0;
    let expired = 0;
    try {
      // 1. Unpaid intents.
      const stale = await this.prisma.payIntent.findMany({
        where: { status: { in: [PayIntentStatus.CREATED, PayIntentStatus.ATTEMPTED] }, createdAt: { lt: new Date(Date.now() - 2 * 60_000) } },
        take: 200,
        orderBy: { createdAt: 'asc' },
      });
      for (const intent of stale) {
        checked++;
        try {
          const payments = await this.gateway.fetchOrderPayments(intent.providerOrderId);
          const best = payments.find((p) => p.status === 'captured') ?? payments.find((p) => p.status === 'authorized');
          if (best) {
            const outcome = await this.intents.settle(intent.id, best, 'reconciliation');
            if (outcome === 'paid' || outcome === 'duplicate_refunded') {
              recovered++;
              items.push({ intentId: intent.id, kind: 'RECOVERED_PAYMENT', detail: `Settled ${best.id} that had not been confirmed (${outcome}).` });
            }
            continue;
          }
          for (const f of payments.filter((p) => p.status === 'failed')) await this.intents.settle(intent.id, f, 'reconciliation');
          if (intent.expiresAt < new Date()) {
            if (await this.intents.expireIntent(intent.id, payments.length ? 'Payment attempts failed and the order expired.' : 'Not paid in time.')) expired++;
          }
        } catch (e) {
          items.push({ intentId: intent.id, kind: 'PROVIDER_LOOKUP_FAILED', detail: (e as Error).message.slice(0, 300) });
        }
      }

      // 2. Refunds.
      const unsent = await this.prisma.payRefund.findMany({ where: { status: PayRefundStatus.APPROVED }, take: 100 });
      for (const r of unsent) {
        checked++;
        await this.refunds.execute(r.id);
        const after = await this.prisma.payRefund.findUnique({ where: { id: r.id } });
        if (after?.status === PayRefundStatus.APPROVED) items.push({ intentId: r.intentId, kind: 'REFUND_NOT_SENT', detail: `Refund ${r.id} still waiting for the provider.` });
      }
      const processing = await this.prisma.payRefund.findMany({
        where: { status: PayRefundStatus.PROCESSING, updatedAt: { lt: new Date(Date.now() - 60_000) } },
        include: { payment: true },
        take: 100,
      });
      for (const r of processing) {
        checked++;
        if (!r.providerRefundId) continue;
        try {
          await this.refunds.applyProviderRefund(await this.gateway.fetchRefund(r.payment.providerPaymentId, r.providerRefundId));
        } catch (e) {
          items.push({ intentId: r.intentId, kind: 'REFUND_LOOKUP_FAILED', detail: (e as Error).message.slice(0, 300) });
        }
      }

      // 3. Paid but not fulfilled, with no refund yet.
      const orphans = await this.prisma.payIntent.findMany({
        where: { status: PayIntentStatus.PAID, fulfilment: PayFulfilment.FAILED, refunds: { none: { status: { notIn: [PayRefundStatus.REJECTED, PayRefundStatus.FAILED] } } } },
        take: 100,
      });
      for (const o of orphans) {
        items.push({ intentId: o.id, kind: 'PAID_NOT_FULFILLED', detail: o.failureReason ?? 'Paid but not fulfilled.' });
        if (payAutoRefundOnFulfilmentFailure()) {
          const r = await this.refunds
            .createRefund(o.id, { reason: 'FULFILMENT_FAILED', note: o.failureReason, requestedById: null, autoApprove: true })
            .catch(() => null);
          if (r) await this.refunds.execute(r.id);
          else this.refundMissing = true;
        }
      }

      // 3b. Paid and delivered, then cancelled on the business side (or by the customer): refund.
      const fulfilled = await this.prisma.payIntent.findMany({
        where: {
          status: PayIntentStatus.PAID,
          fulfilment: PayFulfilment.FULFILLED,
          purpose: { in: ['SHOP_ORDER', 'COMMERCE_ORDER', 'HOME_BOOKING'] },
          paidAt: { gt: new Date(Date.now() - 180 * 86_400_000) },
          refunds: { none: { status: { notIn: [PayRefundStatus.REJECTED, PayRefundStatus.FAILED] } } },
        },
        take: 200,
      });
      for (const i of fulfilled) {
        const v = await this.resolvers.get(i.purpose)?.voided?.(i);
        if (!v) continue;
        checked++;
        const r = await this.refunds
          .createRefund(i.id, { reason: 'CANCELLED_BY_BUSINESS', note: v.reason, requestedById: null, autoApprove: v.auto })
          .catch(() => null);
        if (!r) this.refundMissing = true;
        else if (v.auto) await this.refunds.execute(r.id);
        items.push({ intentId: i.id, kind: v.auto ? 'CANCELLED_AFTER_PAYMENT_REFUNDED' : 'CANCELLED_AFTER_PAYMENT_REVIEW', detail: v.reason });
      }

      // 4. Route transfers.
      const needTransfer = await this.prisma.payIntent.findMany({
        where: { status: PayIntentStatus.PAID, fulfilment: PayFulfilment.FULFILLED, payeeType: { not: 'PLATFORM' }, transfers: { none: {} } },
        select: { id: true },
        take: 100,
      });
      for (const i of needTransfer) await this.route.transferForIntent(i.id);
      const pending = await this.prisma.payTransfer.findMany({ where: { status: PayTransferStatus.PENDING }, take: 100 });
      for (const t of pending) if ((await this.route.sendTransfer(t.id)) === 'failed') items.push({ intentId: t.intentId, kind: 'TRANSFER_NOT_SENT', detail: `Transfer ${t.id} not accepted yet.` });
      const failedTransfers = await this.prisma.payTransfer.findMany({ where: { status: PayTransferStatus.FAILED }, take: 50 });
      for (const t of failedTransfers) items.push({ intentId: t.intentId, kind: 'TRANSFER_FAILED', detail: t.failureReason ?? `Transfer ${t.id} failed at the provider.` });

      // 5. Settlement lines vs our records (today, India time).
      try {
        const ist = new Date(Date.now() + 5.5 * 3600_000);
        const lines = await this.gateway.fetchSettlementRecon({ year: ist.getUTCFullYear(), month: ist.getUTCMonth() + 1, day: ist.getUTCDate() });
        const paymentIds = lines.filter((l) => l.type === 'payment').map((l) => l.entityId);
        if (paymentIds.length) {
          const known = new Set(
            (await this.prisma.payPayment.findMany({ where: { providerPaymentId: { in: paymentIds } }, select: { providerPaymentId: true } })).map((p) => p.providerPaymentId),
          );
          for (const l of lines.filter((x) => x.type === 'payment' && !known.has(x.entityId))) {
            const ours = l.orderId ? await this.prisma.payIntent.findUnique({ where: { providerOrderId: l.orderId }, select: { id: true } }) : null;
            if (ours) items.push({ intentId: ours.id, kind: 'SETTLEMENT_UNRECORDED_PAYMENT', detail: `Provider settled ${l.entityId} that FastQue has not recorded.` });
          }
        }
      } catch (e) {
        items.push({ intentId: null, kind: 'SETTLEMENT_LOOKUP_FAILED', detail: (e as Error).message.slice(0, 300) });
      }
    } finally {
      const mismatches = items.filter((i) => i.kind !== 'RECOVERED_PAYMENT').length;
      await this.prisma.payReconciliationRun.update({
        where: { id: run.id },
        data: {
          finishedAt: new Date(),
          checked,
          recovered,
          expired,
          mismatches,
          summary: { kinds: items.reduce<Record<string, number>>((m, i) => ((m[i.kind] = (m[i.kind] ?? 0) + 1), m), {}) } as Prisma.InputJsonValue,
          items: { create: items.map((i) => ({ intentId: i.intentId, kind: i.kind, detail: i.detail.slice(0, 300) })) },
        },
      });
      await this.audit.log(null, { actorUserId: triggeredById, action: 'RECONCILIATION_RUN', entityType: 'PayReconciliationRun', entityId: run.id, metadata: { checked, recovered, expired, mismatches } });
      this.running = false;
    }
    return this.prisma.payReconciliationRun.findUnique({ where: { id: run.id }, include: { items: true } });
  }
}
