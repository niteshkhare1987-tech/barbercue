import { HttpStatus, Injectable } from '@nestjs/common';
import { AiCreditTransactionType, CustomerSubscriptionStatus, Prisma } from '@prisma/client';
import { PayErrorCode, decimalStringToPaise, type AuthenticatedUser } from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { SalonAccessService } from '../../common/salon-access/salon-access.service';
import { payError, payNotFound } from '../pay-config';
import { nothingDue } from './salon.payables';
import type { FulfilResult, PayableIntent, PayableQuote, PayableResolver, Tx } from './payable';

const toPaise = (d: Prisma.Decimal) => decimalStringToPaise(d.toString());
const DAY_MS = 86_400_000;
const PLAN_PERIOD_DAYS = 30;
const MEMBERSHIP_DAYS = 365;

const planRequired = () => payError(PayErrorCode.INVALID, 'Choose a plan.', HttpStatus.BAD_REQUEST);

/** A salon's FastQue plan for 30 days, paid by the owner. Reference = salon id. */
@Injectable()
export class SalonSubscriptionPayable implements PayableResolver {
  readonly purpose = 'SALON_SUBSCRIPTION' as const;
  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
  ) {}

  async quote(input: { referenceId: string; planId?: string }, actor: AuthenticatedUser): Promise<PayableQuote> {
    if (!input.planId) throw planRequired();
    await this.salonAccess.assertOwnerAccess(actor.id, input.referenceId);
    const [salon, plan] = await Promise.all([
      this.prisma.salon.findUnique({ where: { id: input.referenceId }, select: { id: true, name: true } }),
      this.prisma.plan.findUnique({ where: { id: input.planId } }),
    ]);
    if (!salon) throw payNotFound('Salon');
    if (!plan || !plan.isActive) throw payNotFound('Plan');
    const gross = toPaise(plan.priceMonthly);
    if (gross <= 0) throw nothingDue('This plan is free.');
    return {
      grossPaise: gross,
      description: `FastQue ${plan.name} plan for ${salon.name} (${PLAN_PERIOD_DAYS} days)`.slice(0, 200),
      payeeType: 'PLATFORM',
      payeeId: null,
      salonId: salon.id,
      customerUserId: actor.id,
    };
  }

  async fulfil(tx: Tx, intent: PayableIntent): Promise<FulfilResult> {
    if (!intent.planId) return { ok: false, reason: 'No plan on the payment.' };
    const plan = await tx.plan.findUnique({ where: { id: intent.planId } });
    if (!plan) return { ok: false, reason: 'The plan no longer exists.' };
    const last = await tx.paySalonPlanPeriod.findFirst({
      where: { salonId: intent.referenceId },
      orderBy: { periodEnd: 'desc' },
    });
    const now = new Date();
    const start = last && last.periodEnd > now ? last.periodEnd : now;
    await tx.paySalonPlanPeriod.create({
      data: {
        salonId: intent.referenceId,
        planId: plan.id,
        intentId: intent.id,
        periodStart: start,
        periodEnd: new Date(start.getTime() + PLAN_PERIOD_DAYS * DAY_MS),
      },
    });
    await tx.salon.update({ where: { id: intent.referenceId }, data: { planId: plan.id } });
    return { ok: true };
  }
}

/** A customer's FastQue Premium membership for a year. Reference = the customer's own user id. */
@Injectable()
export class CustomerMembershipPayable implements PayableResolver {
  readonly purpose = 'CUSTOMER_MEMBERSHIP' as const;
  constructor(private readonly prisma: PrismaService) {}

  async quote(input: { referenceId: string; planId?: string }, actor: AuthenticatedUser): Promise<PayableQuote> {
    if (input.referenceId !== actor.id) throw payNotFound('Membership');
    if (!input.planId) throw planRequired();
    const plan = await this.prisma.customerPremiumPlan.findUnique({ where: { id: input.planId } });
    if (!plan || !plan.isActive) throw payNotFound('Plan');
    const active = await this.prisma.customerSubscription.findFirst({
      where: { userId: actor.id, status: CustomerSubscriptionStatus.ACTIVE, periodEnd: { gt: new Date() } },
    });
    if (active) throw nothingDue('You already have an active membership.');
    const gross = toPaise(plan.priceInr);
    if (gross <= 0) throw nothingDue('This plan is free.');
    return {
      grossPaise: gross,
      description: `FastQue Premium ${plan.name} (1 year)`.slice(0, 200),
      payeeType: 'PLATFORM',
      payeeId: null,
      salonId: null,
      customerUserId: actor.id,
    };
  }

  async fulfil(tx: Tx, intent: PayableIntent): Promise<FulfilResult> {
    if (!intent.planId) return { ok: false, reason: 'No plan on the payment.' };
    const plan = await tx.customerPremiumPlan.findUnique({ where: { id: intent.planId } });
    if (!plan) return { ok: false, reason: 'The plan no longer exists.' };
    const active = await tx.customerSubscription.findFirst({
      where: { userId: intent.referenceId, status: CustomerSubscriptionStatus.ACTIVE, periodEnd: { gt: new Date() } },
    });
    if (active) return { ok: false, reason: 'A membership was already active.' };
    const periodStart = new Date();
    const sub = await tx.customerSubscription.create({
      data: {
        userId: intent.referenceId,
        planId: plan.id,
        status: CustomerSubscriptionStatus.ACTIVE,
        periodStart,
        periodEnd: new Date(periodStart.getTime() + MEMBERSHIP_DAYS * DAY_MS),
        aiCreditsAllocated: plan.aiCreditsPerYear,
      },
    });
    await tx.aiCreditTransaction.create({
      data: {
        subscriptionId: sub.id,
        type: AiCreditTransactionType.ALLOCATION,
        amount: plan.aiCreditsPerYear,
        note: `FastQue Pay ${intent.id}`.slice(0, 200),
      },
    });
    return { ok: true };
  }

  async onRefunded(tx: Tx, intent: PayableIntent, _r: unknown, totalRefundedPaise: number): Promise<void> {
    if (totalRefundedPaise < intent.amountPaise) return;
    // A fully refunded membership ends now.
    await tx.customerSubscription.updateMany({
      where: { userId: intent.referenceId, status: CustomerSubscriptionStatus.ACTIVE },
      data: { status: CustomerSubscriptionStatus.CANCELLED },
    });
  }
}
