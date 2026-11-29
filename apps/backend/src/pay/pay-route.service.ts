import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  PayFulfilment,
  PayIntentStatus,
  PayLinkedAccountStatus,
  PayPaymentStatus,
  PayTransferStatus,
  type PayPayeeType,
  type PayPurpose,
} from '@prisma/client';
import { computePayeeSharePaise, computeReversalPaise } from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_GATEWAY, type GatewayTransfer, type PayGateway } from './gateway/pay-gateway';
import { PayAuditService } from './pay-audit.service';
import { payRouteEnabled } from './pay-config';
import type { Tx } from './payables/payable';

/**
 * FastQue commission and Razorpay Route settlement. The commission is snapshotted on the intent
 * when it is created, so a later rule change never alters a past payment. After capture (and a
 * successful fulfilment) the payee's share is transferred to their linked account; a refund
 * reverses the same proportion of that transfer.
 */
@Injectable()
export class PayRouteService {
  private readonly logger = new Logger(PayRouteService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly audit: PayAuditService,
    @Inject(PAY_GATEWAY) private readonly gateway: PayGateway,
  ) {}

  /** Most specific active rule: payee id > payee type > purpose-wide. */
  async commissionRuleFor(purpose: PayPurpose, payeeType: PayPayeeType, payeeId: string | null) {
    const rules = await this.prisma.payCommissionRule.findMany({ where: { purpose, isActive: true } });
    const score = (r: (typeof rules)[number]) =>
      r.payeeId && payeeId && r.payeeId === payeeId && r.payeeType === payeeType
        ? 3
        : !r.payeeId && r.payeeType === payeeType
          ? 2
          : !r.payeeId && !r.payeeType
            ? 1
            : 0;
    return rules.filter((r) => score(r) > 0).sort((a, b) => score(b) - score(a))[0] ?? null;
  }

  /** Creates the Route transfer for a paid, fulfilled intent. Safe to call repeatedly. */
  async transferForIntent(intentId: string): Promise<'created' | 'skipped' | 'failed'> {
    if (!payRouteEnabled()) return 'skipped';
    const intent = await this.prisma.payIntent.findUnique({
      where: { id: intentId },
      include: { payments: { where: { status: PayPaymentStatus.CAPTURED }, orderBy: { capturedAt: 'asc' }, take: 1 }, transfers: true },
    });
    if (
      !intent ||
      intent.status !== PayIntentStatus.PAID ||
      intent.fulfilment !== PayFulfilment.FULFILLED ||
      intent.payeeType === 'PLATFORM' ||
      !intent.payeeId ||
      intent.transfers.length > 0
    )
      return 'skipped';
    const payment = intent.payments[0];
    if (!payment) return 'skipped';
    const account = await this.prisma.payLinkedAccount.findUnique({
      where: { payeeType_payeeId_provider: { payeeType: intent.payeeType, payeeId: intent.payeeId, provider: this.gateway.name } },
    });
    if (!account || account.status !== PayLinkedAccountStatus.ACTIVE) return 'skipped';
    const amount = computePayeeSharePaise(intent.amountPaise, intent.commissionPaise);
    if (amount < 100) return 'skipped';
    // Claim first (unique paymentId + idempotency key), call the provider second.
    let transfer;
    try {
      transfer = await this.prisma.payTransfer.create({
        data: {
          intentId: intent.id,
          paymentId: payment.id,
          linkedAccountId: account.id,
          amountPaise: amount,
          commissionPaise: intent.commissionPaise,
          idempotencyKey: `trf:${payment.id}`,
        },
      });
    } catch {
      return 'skipped'; // another worker claimed it
    }
    return this.sendTransfer(transfer.id);
  }

  /** Sends (or re-sends) a PENDING transfer to the provider. */
  async sendTransfer(transferId: string): Promise<'created' | 'skipped' | 'failed'> {
    const t = await this.prisma.payTransfer.findUnique({
      where: { id: transferId },
      include: { payment: true, linkedAccount: true },
    });
    if (!t || t.status !== PayTransferStatus.PENDING) return 'skipped';
    let result: GatewayTransfer;
    try {
      result = await this.gateway.createTransfer({
        paymentId: t.payment.providerPaymentId,
        account: t.linkedAccount.providerAccountId,
        amountPaise: t.amountPaise,
        notes: { fastque_transfer: t.id, fastque_intent: t.intentId },
      });
    } catch (e) {
      await this.prisma.payTransfer.update({
        where: { id: t.id },
        data: { failureReason: 'Provider did not accept the transfer; will retry.' },
      });
      this.logger.warn(`Transfer ${t.id} not sent: ${(e as Error).message}`);
      return 'failed';
    }
    await this.prisma.$transaction(async (tx) => {
      await tx.payTransfer.update({
        where: { id: t.id },
        data: {
          providerTransferId: result.id,
          status: this.mapStatus(result.status),
          processedAt: result.status === 'processed' ? new Date() : null,
          failureReason: null,
        },
      });
      await this.audit.log(tx, {
        actorUserId: null,
        action: 'TRANSFER_CREATED',
        entityType: 'PayTransfer',
        entityId: t.id,
        metadata: { amountPaise: t.amountPaise, commissionPaise: t.commissionPaise, providerTransferId: result.id },
      });
    });
    return 'created';
  }

  /** Webhook: transfer.processed / transfer.failed. */
  async applyProviderTransfer(tx: Tx, gt: GatewayTransfer & { errorReason: string | null }): Promise<void> {
    const t = await tx.payTransfer.findUnique({ where: { providerTransferId: gt.id } });
    if (!t) return;
    const status = this.mapStatus(gt.status);
    if (t.status === status) return;
    await tx.payTransfer.update({
      where: { id: t.id },
      data: {
        status,
        processedAt: status === PayTransferStatus.PROCESSED ? new Date() : t.processedAt,
        failureReason: gt.errorReason,
      },
    });
    await this.audit.log(tx, { actorUserId: null, action: `TRANSFER_${status}`, entityType: 'PayTransfer', entityId: t.id });
  }

  /** Reverses the refunded share of the payee's transfer (best effort; failures are recorded). */
  async reverseForRefund(intentId: string, refundPaise: number, paidPaise: number): Promise<void> {
    const t = await this.prisma.payTransfer.findFirst({
      where: { intentId, status: { in: [PayTransferStatus.CREATED, PayTransferStatus.PROCESSED, PayTransferStatus.PARTIALLY_REVERSED] } },
    });
    if (!t || !t.providerTransferId) return;
    const amount = Math.min(computeReversalPaise(t.amountPaise, paidPaise, refundPaise), t.amountPaise - t.reversedPaise);
    if (amount <= 0) return;
    try {
      const r = await this.gateway.reverseTransfer(t.providerTransferId, amount);
      const reversed = t.reversedPaise + r.amountPaise;
      await this.prisma.payTransfer.update({
        where: { id: t.id },
        data: {
          reversedPaise: reversed,
          status: reversed >= t.amountPaise ? PayTransferStatus.REVERSED : PayTransferStatus.PARTIALLY_REVERSED,
        },
      });
      await this.audit.log(null, {
        actorUserId: null,
        action: 'TRANSFER_REVERSED',
        entityType: 'PayTransfer',
        entityId: t.id,
        metadata: { amountPaise: r.amountPaise, providerReversalId: r.id },
      });
    } catch (e) {
      await this.audit.log(null, {
        actorUserId: null,
        action: 'TRANSFER_REVERSAL_FAILED',
        entityType: 'PayTransfer',
        entityId: t.id,
        metadata: { amountPaise: amount, error: (e as Error).message.slice(0, 200) },
      });
    }
  }

  private mapStatus(s: GatewayTransfer['status']): PayTransferStatus {
    switch (s) {
      case 'processed':
        return PayTransferStatus.PROCESSED;
      case 'failed':
        return PayTransferStatus.FAILED;
      case 'reversed':
        return PayTransferStatus.REVERSED;
      case 'partially_reversed':
        return PayTransferStatus.PARTIALLY_REVERSED;
      default:
        return PayTransferStatus.CREATED;
    }
  }
}
