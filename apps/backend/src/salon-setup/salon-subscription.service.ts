import { Injectable } from '@nestjs/common';
import { Cron, CronExpression } from '@nestjs/schedule';
import { SalonStatus } from '@prisma/client';
import {
  SUBSCRIPTION_TRIAL_DAYS,
  decimalStringToPaise,
  type SalonSubscriptionDto,
  type SubscriptionState,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { IdleGate } from '../common/idle-gate/idle-gate';
import { SalonAccessService } from '../common/salon-access/salon-access.service';
import { isSubscriptionLocked } from '../common/salon-access/subscription-lock';
import { payPurposeEnabled } from '../pay/pay-config';

const DAY_MS = 86_400_000;
const PACK_DAYS = 30;
const MONTHLY_PLAN = { name: 'FastQue Monthly', priceMonthly: 499 };

/**
 * Armed when a shop goes live. A live shop that gets its first service later starts its trial at
 * the next safety check, or as soon as its owner opens the subscription page.
 */
export const trialGate = new IdleGate();

@Injectable()
export class SalonSubscriptionService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly salonAccess: SalonAccessService,
  ) {}

  /**
   * Starts the trial of every shop that is live and has a service, once. The "trialStartedAt is
   * null" condition is part of the write, so repeats and races can never restart a trial.
   */
  async startDueTrials(salonId?: string): Promise<void> {
    const now = new Date();
    await this.prisma.salon.updateMany({
      where: {
        ...(salonId ? { id: salonId } : {}),
        trialStartedAt: null,
        status: SalonStatus.ACTIVE,
        services: { some: {} },
      },
      data: { trialStartedAt: now, trialEndsAt: new Date(now.getTime() + SUBSCRIPTION_TRIAL_DAYS * DAY_MS) },
    });
  }

  @Cron(CronExpression.EVERY_HOUR)
  async sweepTrials(): Promise<void> {
    await trialGate.run(async () => {
      await this.startDueTrials();
      return null;
    });
  }

  async get(userId: string, salonId: string): Promise<SalonSubscriptionDto> {
    await this.salonAccess.assertBillingAccess(userId, salonId);
    await this.startDueTrials(salonId);
    // The monthly pack. "update: {}" keeps a price the platform owner has changed since.
    await this.prisma.plan.upsert({
      where: { name: MONTHLY_PLAN.name },
      create: MONTHLY_PLAN,
      update: {},
    });
    const [salon, periods, plans] = await Promise.all([
      this.prisma.salon.findUniqueOrThrow({
        where: { id: salonId },
        select: { trialStartedAt: true, trialEndsAt: true },
      }),
      this.prisma.paySalonPlanPeriod.findMany({ where: { salonId }, orderBy: { periodStart: 'desc' } }),
      this.prisma.plan.findMany({ where: { isActive: true, priceMonthly: { gt: 0 } }, orderBy: { priceMonthly: 'asc' } }),
    ]);
    const intents = await this.prisma.payIntent.findMany({
      where: { id: { in: periods.map((p) => p.intentId) } },
      select: { id: true, amountPaise: true },
    });
    const planNames = new Map(
      (await this.prisma.plan.findMany({ where: { id: { in: periods.map((p) => p.planId) } } })).map((p) => [p.id, p.name]),
    );
    const paid = new Map(intents.map((i) => [i.id, i.amountPaise]));

    const now = Date.now();
    const inTrial = !!salon.trialEndsAt && salon.trialEndsAt.getTime() > now;
    const current = periods.find((p) => p.periodStart.getTime() <= now && p.periodEnd.getTime() > now);
    const state: SubscriptionState = current ? 'ACTIVE' : inTrial ? 'TRIAL' : salon.trialEndsAt ? 'EXPIRED' : 'NOT_STARTED';
    const lastEnd = Math.max(salon.trialEndsAt?.getTime() ?? 0, ...periods.map((p) => p.periodEnd.getTime()));
    const validUntil = lastEnd > now ? new Date(lastEnd) : null;

    return {
      state,
      trialStartedAt: salon.trialStartedAt?.toISOString() ?? null,
      trialEndsAt: salon.trialEndsAt?.toISOString() ?? null,
      validUntil: validUntil?.toISOString() ?? null,
      daysLeft: validUntil ? Math.ceil((validUntil.getTime() - now) / DAY_MS) : 0,
      locked: await isSubscriptionLocked(this.prisma, salonId),
      paymentsEnabled: payPurposeEnabled('SALON_SUBSCRIPTION'),
      periods: periods.map((p) => ({
        id: p.id,
        planName: planNames.get(p.planId) ?? 'FastQue plan',
        start: p.periodStart.toISOString(),
        end: p.periodEnd.toISOString(),
        state: p.periodStart.getTime() > now ? 'UPCOMING' : p.periodEnd.getTime() > now ? 'ACTIVE' : 'ENDED',
        amountPaise: paid.get(p.intentId) ?? 0,
        paidAt: p.createdAt.toISOString(),
      })),
      plans: plans.map((p) => ({ id: p.id, name: p.name, pricePaise: decimalStringToPaise(p.priceMonthly.toString()), days: PACK_DAYS })),
    };
  }
}
