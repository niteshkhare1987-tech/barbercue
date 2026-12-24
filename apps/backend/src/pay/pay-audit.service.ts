import { Injectable } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { payReconcileGate } from './pay-reconcile-gate';
import type { Tx } from './payables/payable';

/** Append-only payment audit trail (a DB trigger refuses UPDATE/DELETE on pay_audit_logs). */
@Injectable()
export class PayAuditService {
  constructor(private readonly prisma: PrismaService) {}

  async log(
    db: Tx | PrismaService | null,
    entry: {
      actorUserId: string | null;
      action: string;
      entityType: 'PayIntent' | 'PayRefund' | 'PayTransfer' | 'PayWebhookEvent' | 'PayCommissionRule' | 'PayLinkedAccount' | 'PayCoupon' | 'PayReconciliationRun' | 'Salon';
      entityId: string;
      metadata?: Record<string, unknown>;
    },
  ): Promise<void> {
    await (db ?? this.prisma).payAuditLog.create({
      data: {
        actorUserId: entry.actorUserId,
        action: entry.action.slice(0, 60),
        entityType: entry.entityType,
        entityId: entry.entityId.slice(0, 80),
        metadata: (entry.metadata ?? undefined) as Prisma.InputJsonValue | undefined,
      },
    });
    // Every payment change is logged here, so this is where the reconciliation is woken.
    if (entry.entityType !== 'PayReconciliationRun') payReconcileGate.arm();
  }
}
