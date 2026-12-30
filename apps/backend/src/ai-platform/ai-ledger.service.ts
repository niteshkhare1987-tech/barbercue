import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { indiaDay, indiaDayStart } from '../growth/growth-support';
import { PrismaService } from '../prisma/prisma.service';
import { AiBudgetError } from './ai-support';

export interface AiLimits {
  dailyMicroUsd: number;
  monthlyMicroUsd: number;
}
export interface AiReservation {
  runId: string;
  agentId: string;
  salonId?: string | null;
  provider: string;
  model: string;
  worstMicroUsd: number;
  agent: AiLimits;
  all: AiLimits;
}

/**
 * One record of AI money. The highest possible cost is set aside before a call and replaced by the real
 * cost afterwards. A reservation that nobody settles stays counted: a crash can never make spending free.
 */
@Injectable()
export class AiLedgerService {
  constructor(private readonly prisma: PrismaService) {}

  /** Today and this month in India, for one agent or for all together. */
  async spent(
    agentId?: string,
    now = new Date(),
    tx: Prisma.TransactionClient = this.prisma,
  ): Promise<{ today: number; month: number }> {
    const day = indiaDay(now);
    const sum = async (from: Date) =>
      Number(
        (
          await tx.aiUsage.aggregate({
            _sum: { countedMicroUsd: true },
            where: { createdAt: { gte: from }, ...(agentId && { agentId }) },
          })
        )._sum.countedMicroUsd ?? 0,
      );
    return {
      today: await sum(indiaDayStart(day)),
      month: await sum(indiaDayStart(`${day.slice(0, 7)}-01`)),
    };
  }

  /** Throws AiBudgetError when any limit would be passed. One at a time, so two cannot share the last dollar. */
  async reserve(w: AiReservation): Promise<string> {
    if (!Number.isFinite(w.worstMicroUsd) || w.worstMicroUsd < 0)
      throw new Error('A reservation needs a cost');
    return this.prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('ai_usage_reserve'))`;
      const check = async (limits: AiLimits, who: string, agentId?: string) => {
        const s = await this.spent(agentId, new Date(), tx);
        if (s.today + w.worstMicroUsd > limits.dailyMicroUsd)
          throw new AiBudgetError(`${who}_DAILY_LIMIT`);
        if (s.month + w.worstMicroUsd > limits.monthlyMicroUsd)
          throw new AiBudgetError(`${who}_MONTHLY_LIMIT`);
      };
      await check(w.all, 'ALL');
      await check(w.agent, 'AGENT', w.agentId);
      const row = await tx.aiUsage.create({
        data: {
          runId: w.runId,
          agentId: w.agentId,
          salonId: w.salonId ?? null,
          provider: w.provider,
          model: w.model,
          reservedMicroUsd: w.worstMicroUsd,
          countedMicroUsd: w.worstMicroUsd,
        },
        select: { id: true },
      });
      return row.id;
    });
  }

  /** Works once. Without a known cost the reserved amount stays counted. */
  async settle(
    id: string,
    used: {
      inputTokens: number;
      outputTokens: number;
      costMicroUsd: number;
    } | null,
  ): Promise<void> {
    await this.prisma.aiUsage.updateMany({
      where: { id, state: 'RESERVED' },
      data: {
        state: 'SETTLED',
        settledAt: new Date(),
        ...(used && {
          measured: true,
          countedMicroUsd: used.costMicroUsd,
          inputTokens: used.inputTokens,
          outputTokens: used.outputTokens,
        }),
      },
    });
  }
}
