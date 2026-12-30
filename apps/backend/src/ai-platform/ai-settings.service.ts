import { HttpStatus, Injectable } from '@nestjs/common';
import {
  AI_ALL_AGENTS,
  type AiAgentMode,
  type AiAgentSettingsPatch,
  type AiPlatformStatus,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { AiLedgerService, type AiLimits } from './ai-ledger.service';
import { aiModels, retiresSoon, usableModel } from './ai-models';
import {
  ALL_AGENTS_DAILY_USD,
  ALL_AGENTS_MONTHLY_USD,
  aiAgent,
  aiAgents,
} from './ai-registry';
import { aiFail, aiFlag } from './ai-support';

export interface AiAgentState extends AiLimits {
  mode: AiAgentMode;
  model: string | null;
}
const micro = (usd: number) => Math.round(usd * 1e6);
const usd = (m: number | bigint) => Number(m) / 1e6;

/** Switches and limits. Never cached: switching an agent off must work at once, also in the middle of a run. */
@Injectable()
export class AiSettingsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly ledger: AiLedgerService,
  ) {}

  private defaults(id: string): AiAgentState {
    if (id === AI_ALL_AGENTS)
      return {
        mode: 'LIVE',
        model: null,
        dailyMicroUsd: micro(ALL_AGENTS_DAILY_USD),
        monthlyMicroUsd: micro(ALL_AGENTS_MONTHLY_USD),
      };
    const a = aiAgent(id);
    return {
      mode: 'OFF',
      model: null,
      dailyMicroUsd: micro(a?.defaultDailyUsd ?? 0),
      monthlyMicroUsd: micro(a?.defaultMonthlyUsd ?? 0),
    };
  }

  async state(id: string): Promise<AiAgentState> {
    const row = await this.prisma.aiAgentSetting.findUnique({
      where: { agentId: id },
    });
    if (!row) return this.defaults(id);
    return {
      mode: row.mode as AiAgentMode,
      model: row.model,
      dailyMicroUsd: Number(row.dailyMicroUsd),
      monthlyMicroUsd: Number(row.monthlyMicroUsd),
    };
  }

  /** OFF whenever any switch above it is off. Reads the database only when the server switches are on. */
  async mode(id: string): Promise<AiAgentMode> {
    if (!aiFlag('AI_HUB_ENABLED') || !aiAgent(id)) return 'OFF';
    const [all, one] = await Promise.all([
      this.state(AI_ALL_AGENTS),
      this.state(id),
    ]);
    return all.mode === 'OFF' ? 'OFF' : one.mode;
  }

  async patch(id: string, p: AiAgentSettingsPatch, actorUserId: string) {
    if (id !== AI_ALL_AGENTS && !aiAgent(id))
      throw aiFail('AI_AGENT_UNKNOWN', 'No such agent.', HttpStatus.NOT_FOUND);
    const old = await this.state(id);
    const next: AiAgentState = {
      mode: p.mode ?? old.mode,
      model: p.model === undefined ? old.model : p.model,
      dailyMicroUsd:
        p.dailyUsd === undefined ? old.dailyMicroUsd : micro(p.dailyUsd),
      monthlyMicroUsd:
        p.monthlyUsd === undefined ? old.monthlyMicroUsd : micro(p.monthlyUsd),
    };
    if (next.model && !usableModel(next.model))
      throw aiFail(
        'AI_MODEL_UNKNOWN',
        'This model is not on the approved list.',
      );
    if (id !== AI_ALL_AGENTS && next.mode !== 'OFF' && !next.model)
      throw aiFail('AI_MODEL_NEEDED', 'Choose a model before switching it on.');
    const data = { ...next, updatedByUserId: actorUserId };
    await this.prisma.$transaction([
      this.prisma.aiAgentSetting.upsert({
        where: { agentId: id },
        create: { agentId: id, ...data },
        update: data,
      }),
      this.prisma.auditLog.create({
        data: {
          actorUserId,
          action: 'AI_AGENT_SETTINGS',
          entityType: 'AI_AGENT',
          entityId: id,
          metadata: { before: { ...old }, after: { ...next } },
        },
      }),
    ]);
  }

  async status(): Promise<AiPlatformStatus> {
    const all = await this.state(AI_ALL_AGENTS);
    const total = await this.ledger.spent();
    const hub = aiFlag('AI_HUB_ENABLED');
    const agents = await Promise.all(
      aiAgents().map(async (a) => {
        const s = await this.state(a.id);
        const spent = await this.ledger.spent(a.id);
        const blocked = !hub
          ? 'Switched off on the server'
          : all.mode === 'OFF'
            ? 'All agents are stopped'
            : s.mode === 'OFF'
              ? 'Switched off'
              : !usableModel(s.model)
                ? 'The model is no longer available'
                : null;
        return {
          id: a.id,
          name: a.name,
          objective: a.objective,
          agentVersion: a.agentVersion,
          promptVersion: a.promptVersion,
          mode: s.mode,
          model: s.model,
          blocked,
          dailyUsd: usd(s.dailyMicroUsd),
          monthlyUsd: usd(s.monthlyMicroUsd),
          spentTodayUsd: usd(spent.today),
          spentMonthUsd: usd(spent.month),
        };
      }),
    );
    const runs = await this.prisma.aiRun.findMany({
      orderBy: { startedAt: 'desc' },
      take: 50,
      include: { usage: true, _count: { select: { tools: true } } },
    });
    return {
      enabled: aiFlag('AI_PLATFORM_ENABLED'),
      hubEnabled: hub,
      all: {
        stopped: all.mode === 'OFF',
        dailyUsd: usd(all.dailyMicroUsd),
        monthlyUsd: usd(all.monthlyMicroUsd),
        spentTodayUsd: usd(total.today),
        spentMonthUsd: usd(total.month),
      },
      agents,
      models: aiModels().map((m) => ({
        key: m.key,
        provider: m.provider,
        inUsd: m.inUsd,
        outUsd: m.outUsd,
        retiresOn: m.retiresOn,
        retiresSoon: retiresSoon(m),
      })),
      runs: runs.map((r) => ({
        id: r.id,
        agentId: r.agentId,
        mode: r.mode,
        status: r.status,
        outcome: r.outcome,
        errorCode: r.errorCode,
        toolCalls: r._count.tools,
        durationMs: r.durationMs,
        model: r.usage[0]?.model ?? null,
        inputTokens: r.usage.reduce((n, u) => n + u.inputTokens, 0),
        outputTokens: r.usage.reduce((n, u) => n + u.outputTokens, 0),
        costUsd: usd(
          r.usage.reduce((n, u) => n + Number(u.countedMicroUsd), 0),
        ),
        measured: r.usage.every((u) => u.measured),
        startedAt: r.startedAt.toISOString(),
      })),
    };
  }
}
