import { Inject, Injectable } from '@nestjs/common';
import {
  PayFulfilment,
  PayIntentStatus,
  PayLinkedAccountStatus,
  PayPaymentStatus,
  PayRefundStatus,
  PayTransferStatus,
  Prisma,
} from '@prisma/client';
import {
  hasPayPermission,
  type AuthenticatedUser,
  type PayCommissionRuleInput,
  type PayCouponInput,
  type PayLinkedAccountInput,
  type PayListQuery,
  type PayOverviewDto,
  type PayPublicConfigDto,
  type PaySalonSettingsInput,
  type PaySalonSummaryDto,
  type PayTransferDto,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { PAY_GATEWAY, type PayGateway } from './gateway/pay-gateway';
import { PayAuditService } from './pay-audit.service';
import { enabledPayPurposes, payEnabled, payForbidden, payInvalidState, payNotFound } from './pay-config';
import { PayIntentsService } from './pay-intents.service';

const SETTLED: PayIntentStatus[] = [PayIntentStatus.PAID, PayIntentStatus.PARTIALLY_REFUNDED, PayIntentStatus.REFUNDED];

function range(q: { from?: string; to?: string }) {
  const to = q.to ? new Date(`${q.to}T23:59:59.999+05:30`) : new Date();
  const from = q.from ? new Date(`${q.from}T00:00:00.000+05:30`) : new Date(to.getTime() - 30 * 86_400_000);
  return { from, to };
}

@Injectable()
export class PayAdminService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PayAuditService,
    private readonly intents: PayIntentsService,
    private readonly salonAccess: SalonAccessService,
    @Inject(PAY_GATEWAY) private readonly gateway: PayGateway,
  ) {}

  publicConfig(): PayPublicConfigDto {
    return {
      enabled: payEnabled() && this.gateway.name !== 'none',
      provider: this.gateway.name,
      testMode: this.gateway.testMode,
      simulator: this.gateway.simulator,
      purposes: payEnabled() ? enabledPayPurposes() : [],
    };
  }

  private assert(actor: AuthenticatedUser, p: 'viewPlatform' | 'configure') {
    if (!hasPayPermission(actor.roles, p)) throw payForbidden();
  }

  // ---------------------------------------------------------------- analytics

  async overview(actor: AuthenticatedUser, q: { from?: string; to?: string }): Promise<PayOverviewDto> {
    this.assert(actor, 'viewPlatform');
    const { from, to } = range(q);
    const paidWhere: Prisma.PayIntentWhereInput = { status: { in: SETTLED }, paidAt: { gte: from, lte: to } };
    const [paid, byPurpose, failedCount, pendingCount, failures, awaiting, transfers, failedTransfers, unfulfilled, lastRun, refunded] = await Promise.all([
      this.prisma.payIntent.aggregate({ where: paidWhere, _sum: { amountPaise: true, commissionPaise: true, discountPaise: true }, _count: true }),
      this.prisma.payIntent.groupBy({ by: ['purpose'], where: paidWhere, _sum: { amountPaise: true, amountRefundedPaise: true, commissionPaise: true }, _count: true }),
      this.prisma.payIntent.count({ where: { status: { in: [PayIntentStatus.EXPIRED, PayIntentStatus.FAILED] }, attemptCount: { gt: 0 }, createdAt: { gte: from, lte: to } } }),
      this.prisma.payIntent.count({ where: { status: { in: [PayIntentStatus.CREATED, PayIntentStatus.ATTEMPTED] } } }),
      this.prisma.payPayment.groupBy({
        by: ['errorReason'],
        where: { status: PayPaymentStatus.FAILED, createdAt: { gte: from, lte: to } },
        _count: true,
        orderBy: { _count: { errorReason: 'desc' } },
        take: 5,
      }),
      this.prisma.payRefund.count({ where: { status: PayRefundStatus.REQUESTED } }),
      this.prisma.payTransfer.groupBy({ by: ['status'], _sum: { amountPaise: true } }),
      this.prisma.payTransfer.count({ where: { status: PayTransferStatus.FAILED } }),
      this.prisma.payIntent.count({ where: { status: PayIntentStatus.PAID, fulfilment: PayFulfilment.FAILED } }),
      this.prisma.payReconciliationRun.findFirst({ where: { finishedAt: { not: null } }, orderBy: { startedAt: 'desc' } }),
      this.prisma.payRefund.aggregate({ where: { status: PayRefundStatus.PROCESSED, processedAt: { gte: from, lte: to } }, _sum: { amountPaise: true } }),
    ]);
    const captured = paid._sum.amountPaise ?? 0;
    const refundedPaise = refunded._sum.amountPaise ?? 0;
    const sumStatus = (s: PayTransferStatus[]) => transfers.filter((t) => s.includes(t.status)).reduce((x, t) => x + (t._sum.amountPaise ?? 0), 0);
    const attempts = paid._count + failedCount;
    return {
      from: from.toISOString(),
      to: to.toISOString(),
      testMode: this.gateway.testMode,
      provider: this.gateway.name,
      capturedPaise: captured,
      capturedCount: paid._count,
      refundedPaise,
      netPaise: captured - refundedPaise,
      commissionPaise: paid._sum.commissionPaise ?? 0,
      discountPaise: paid._sum.discountPaise ?? 0,
      failedCount,
      pendingCount,
      successRate: attempts > 0 ? Math.round((paid._count / attempts) * 1000) / 10 : null,
      byPurpose: byPurpose.map((b) => ({
        purpose: b.purpose,
        capturedPaise: b._sum.amountPaise ?? 0,
        count: b._count,
        refundedPaise: b._sum.amountRefundedPaise ?? 0,
        commissionPaise: b._sum.commissionPaise ?? 0,
      })),
      topFailureReasons: failures.map((f) => ({ reason: f.errorReason ?? 'Unknown', count: f._count })),
      refundsAwaitingApproval: awaiting,
      transfers: {
        pendingPaise: sumStatus([PayTransferStatus.PENDING, PayTransferStatus.CREATED]),
        processedPaise: sumStatus([PayTransferStatus.PROCESSED]),
        failedCount: failedTransfers,
      },
      unfulfilledPaid: unfulfilled,
      lastReconciliation: lastRun ? { at: (lastRun.finishedAt ?? lastRun.startedAt).toISOString(), mismatches: lastRun.mismatches } : null,
    };
  }

  async listIntents(actor: AuthenticatedUser, q: PayListQuery, salonId?: string) {
    if (!salonId) this.assert(actor, 'viewPlatform');
    const { from, to } = range(q);
    const rows = await this.prisma.payIntent.findMany({
      where: {
        ...(salonId ? { salonId, payeeType: 'SALON' } : {}),
        ...(q.status ? { status: q.status } : { status: { not: PayIntentStatus.CANCELLED } }),
        ...(q.purpose ? { purpose: q.purpose } : {}),
        createdAt: { gte: from, lte: to },
      },
      include: { payments: true, refunds: true },
      orderBy: { createdAt: 'desc' },
      take: q.take,
    });
    return rows.map((r) => this.intents.toDto(r));
  }

  async intentDetail(actor: AuthenticatedUser, id: string) {
    this.assert(actor, 'viewPlatform');
    const intent = await this.prisma.payIntent.findUnique({ where: { id }, include: { payments: true, refunds: true, transfers: true } });
    if (!intent) throw payNotFound();
    const audit = await this.prisma.payAuditLog.findMany({
      where: { OR: [{ entityId: id }, { entityId: { in: intent.refunds.map((r) => r.id) } }, { entityId: { in: intent.transfers.map((t) => t.id) } }] },
      orderBy: { createdAt: 'asc' },
      take: 200,
    });
    return {
      intent: this.intents.toDto(intent),
      payments: intent.payments.map((p) => ({
        id: p.id,
        providerPaymentId: p.providerPaymentId,
        status: p.status,
        method: p.method,
        amountPaise: p.amountPaise,
        feePaise: p.feePaise,
        taxPaise: p.taxPaise,
        errorReason: p.errorReason,
        capturedAt: p.capturedAt?.toISOString() ?? null,
        createdAt: p.createdAt.toISOString(),
      })),
      transfers: intent.transfers.map((t) => this.transferDto(t)),
      audit: audit.map((a) => ({ id: a.id, action: a.action, actorUserId: a.actorUserId, entityType: a.entityType, metadata: a.metadata, createdAt: a.createdAt.toISOString() })),
    };
  }

  transferDto(t: Prisma.PayTransferGetPayload<object>): PayTransferDto {
    return {
      id: t.id,
      intentId: t.intentId,
      amountPaise: t.amountPaise,
      commissionPaise: t.commissionPaise,
      reversedPaise: t.reversedPaise,
      status: t.status,
      providerTransferId: t.providerTransferId,
      failureReason: t.failureReason,
      createdAt: t.createdAt.toISOString(),
    };
  }

  async webhooks(actor: AuthenticatedUser) {
    this.assert(actor, 'viewPlatform');
    const rows = await this.prisma.payWebhookEvent.findMany({ orderBy: { receivedAt: 'desc' }, take: 100 });
    return rows.map((w) => ({ id: w.id, eventType: w.eventType, providerEventId: w.providerEventId, processedAt: w.processedAt?.toISOString() ?? null, error: w.error, receivedAt: w.receivedAt.toISOString() }));
  }

  async reconciliationRuns(actor: AuthenticatedUser) {
    this.assert(actor, 'viewPlatform');
    const rows = await this.prisma.payReconciliationRun.findMany({ orderBy: { startedAt: 'desc' }, take: 20, include: { items: { take: 50 } } });
    return rows.map((r) => ({
      id: r.id,
      startedAt: r.startedAt.toISOString(),
      finishedAt: r.finishedAt?.toISOString() ?? null,
      checked: r.checked,
      recovered: r.recovered,
      expired: r.expired,
      mismatches: r.mismatches,
      items: r.items.map((i) => ({ kind: i.kind, intentId: i.intentId, detail: i.detail })),
    }));
  }

  // ---------------------------------------------------------------- configuration

  async commissionRules(actor: AuthenticatedUser) {
    this.assert(actor, 'viewPlatform');
    return this.prisma.payCommissionRule.findMany({ orderBy: [{ isActive: 'desc' }, { createdAt: 'desc' }], take: 200 });
  }

  /** A new rule replaces the active one for the same scope (history is kept, inactive). */
  async setCommissionRule(actor: AuthenticatedUser, input: PayCommissionRuleInput) {
    this.assert(actor, 'configure');
    return this.prisma.$transaction(async (tx) => {
      await tx.payCommissionRule.updateMany({
        where: { purpose: input.purpose, payeeType: input.payeeType ?? null, payeeId: input.payeeId ?? null, isActive: true },
        data: { isActive: false },
      });
      const rule = await tx.payCommissionRule.create({
        data: { purpose: input.purpose, payeeType: input.payeeType ?? null, payeeId: input.payeeId ?? null, bps: input.bps, flatPaise: input.flatPaise, isActive: input.isActive, createdById: actor.id },
      });
      await this.audit.log(tx, { actorUserId: actor.id, action: 'COMMISSION_RULE_SET', entityType: 'PayCommissionRule', entityId: rule.id, metadata: { ...input } });
      return rule;
    });
  }

  async linkedAccounts(actor: AuthenticatedUser) {
    this.assert(actor, 'viewPlatform');
    return this.prisma.payLinkedAccount.findMany({ orderBy: { createdAt: 'desc' }, take: 500 });
  }

  async upsertLinkedAccount(actor: AuthenticatedUser, input: PayLinkedAccountInput) {
    this.assert(actor, 'configure');
    if (input.payeeType === 'SALON' && !(await this.prisma.salon.findUnique({ where: { id: input.payeeId }, select: { id: true } }))) throw payNotFound('Salon');
    return this.prisma.$transaction(async (tx) => {
      const row = await tx.payLinkedAccount.upsert({
        where: { payeeType_payeeId_provider: { payeeType: input.payeeType, payeeId: input.payeeId, provider: this.gateway.name } },
        update: { providerAccountId: input.providerAccountId, status: input.status },
        create: { payeeType: input.payeeType, payeeId: input.payeeId, provider: this.gateway.name, providerAccountId: input.providerAccountId, status: input.status, createdById: actor.id },
      });
      await this.audit.log(tx, { actorUserId: actor.id, action: 'LINKED_ACCOUNT_SET', entityType: 'PayLinkedAccount', entityId: row.id, metadata: { ...input } });
      return row;
    });
  }

  async coupons(actor: AuthenticatedUser) {
    this.assert(actor, 'viewPlatform');
    const rows = await this.prisma.payCoupon.findMany({ orderBy: { createdAt: 'desc' }, take: 200, include: { _count: { select: { redemptions: { where: { released: false } } } } } });
    return rows.map(({ _count, ...c }) => ({ ...c, used: _count.redemptions }));
  }

  async createCoupon(actor: AuthenticatedUser, input: PayCouponInput) {
    this.assert(actor, 'configure');
    if (await this.prisma.payCoupon.findUnique({ where: { code: input.code } })) throw payInvalidState('A coupon with this code already exists.');
    return this.prisma.$transaction(async (tx) => {
      const c = await tx.payCoupon.create({
        data: {
          code: input.code,
          description: input.description ?? null,
          kind: input.kind,
          value: input.value,
          maxDiscountPaise: input.maxDiscountPaise,
          minAmountPaise: input.minAmountPaise,
          purposes: input.purposes,
          usageLimit: input.usageLimit,
          perCustomer: input.perCustomer,
          startsAt: input.startsAt ? new Date(input.startsAt) : null,
          endsAt: input.endsAt ? new Date(input.endsAt) : null,
          isActive: input.isActive,
          createdById: actor.id,
        },
      });
      await this.audit.log(tx, { actorUserId: actor.id, action: 'COUPON_CREATED', entityType: 'PayCoupon', entityId: c.id, metadata: { code: c.code } });
      return c;
    });
  }

  async setCouponActive(actor: AuthenticatedUser, id: string, isActive: boolean) {
    this.assert(actor, 'configure');
    const c = await this.prisma.payCoupon.update({ where: { id }, data: { isActive } }).catch(() => null);
    if (!c) throw payNotFound('Coupon');
    await this.audit.log(null, { actorUserId: actor.id, action: isActive ? 'COUPON_ACTIVATED' : 'COUPON_DEACTIVATED', entityType: 'PayCoupon', entityId: id });
    return c;
  }

  // ---------------------------------------------------------------- salon owner

  async salonSummary(actor: AuthenticatedUser, salonId: string): Promise<PaySalonSummaryDto> {
    await this.salonAccess.assertOwnerOrAdminAccess(actor.id, salonId);
    const where: Prisma.PayIntentWhereInput = { salonId, payeeType: 'SALON', status: { in: SETTLED } };
    const [agg, policy, account, transfers] = await Promise.all([
      this.prisma.payIntent.aggregate({ where, _sum: { amountPaise: true, amountRefundedPaise: true, commissionPaise: true }, _count: true }),
      this.prisma.salonPaymentPolicy.findUnique({ where: { salonId }, select: { gatewayEnabled: true } }),
      this.prisma.payLinkedAccount.findFirst({ where: { payeeType: 'SALON', payeeId: salonId } }),
      this.prisma.payTransfer.findMany({ where: { intent: { salonId, payeeType: 'SALON' } }, select: { amountPaise: true, reversedPaise: true, status: true } }),
    ]);
    const captured = agg._sum.amountPaise ?? 0;
    const refunded = agg._sum.amountRefundedPaise ?? 0;
    const commission = agg._sum.commissionPaise ?? 0;
    return {
      salonId,
      gatewayEnabled: policy?.gatewayEnabled ?? false,
      payEnabled: this.publicConfig().enabled && enabledPayPurposes().some((p) => p === 'SALON_BOOKING' || p === 'SALON_INVOICE' || p === 'SHOP_ORDER'),
      linkedAccount: account ? { providerAccountId: account.providerAccountId, status: account.status } : null,
      capturedPaise: captured,
      refundedPaise: refunded,
      commissionPaise: commission,
      netToSalonPaise: Math.max(0, captured - refunded - commission),
      transferredPaise: transfers.filter((t) => t.status === PayTransferStatus.PROCESSED || t.status === PayTransferStatus.PARTIALLY_REVERSED || t.status === PayTransferStatus.REVERSED).reduce((s, t) => s + t.amountPaise - t.reversedPaise, 0),
      pendingTransferPaise: transfers.filter((t) => t.status === PayTransferStatus.PENDING || t.status === PayTransferStatus.CREATED).reduce((s, t) => s + t.amountPaise, 0),
      count: agg._count,
    };
  }

  async salonTransfers(actor: AuthenticatedUser, salonId: string): Promise<PayTransferDto[]> {
    await this.salonAccess.assertOwnerOrAdminAccess(actor.id, salonId);
    const rows = await this.prisma.payTransfer.findMany({ where: { intent: { salonId, payeeType: 'SALON' } }, orderBy: { createdAt: 'desc' }, take: 200 });
    return rows.map((t) => this.transferDto(t));
  }

  async salonTransactions(actor: AuthenticatedUser, salonId: string, q: PayListQuery) {
    await this.salonAccess.assertOwnerOrAdminAccess(actor.id, salonId);
    return this.listIntents(actor, q, salonId);
  }

  async setSalonSettings(actor: AuthenticatedUser, salonId: string, input: PaySalonSettingsInput) {
    await this.salonAccess.assertOwnerOrAdminAccess(actor.id, salonId);
    const policy = await this.prisma.salonPaymentPolicy.upsert({
      where: { salonId },
      update: { gatewayEnabled: input.gatewayEnabled },
      create: { salonId, gatewayEnabled: input.gatewayEnabled },
    });
    await this.audit.log(null, { actorUserId: actor.id, action: input.gatewayEnabled ? 'SALON_GATEWAY_ENABLED' : 'SALON_GATEWAY_DISABLED', entityType: 'Salon', entityId: salonId });
    return { salonId, gatewayEnabled: policy.gatewayEnabled };
  }

  hasActiveLinkedAccount(status: PayLinkedAccountStatus) {
    return status === PayLinkedAccountStatus.ACTIVE;
  }
}
