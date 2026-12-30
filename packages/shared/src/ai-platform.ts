import { z } from 'zod';

/** FastQue AI platform (docs/ai-platform/README.md): switches, limits and the cost ledger. */
export const AI_PLATFORM_PATHS = {
  admin: 'admin/ai-platform',
  internal: 'internal/ai',
} as const;

/** OFF: nothing runs. SHADOW: runs beside today's version and is only recorded. LIVE: may answer. */
export const AI_AGENT_MODES = ['OFF', 'SHADOW', 'LIVE'] as const;
export type AiAgentMode = (typeof AI_AGENT_MODES)[number];

/** The settings row that holds the limits of all agents together. */
export const AI_ALL_AGENTS = '*';

const usd = z.number().min(0).max(1000);
export const aiAgentSettingsPatchSchema = z
  .object({
    mode: z.enum(AI_AGENT_MODES),
    model: z.string().max(80).nullable(),
    dailyUsd: usd,
    monthlyUsd: usd,
  })
  .partial()
  .strict()
  .refine((v) => Object.keys(v).length > 0, { message: 'Nothing to change' });
export type AiAgentSettingsPatch = z.infer<typeof aiAgentSettingsPatchSchema>;

export interface AiAgentStatus {
  id: string;
  name: string;
  objective: string;
  agentVersion: string;
  promptVersion: string;
  mode: AiAgentMode;
  model: string | null;
  /** Why it cannot run now; null when it can. */
  blocked: string | null;
  dailyUsd: number;
  monthlyUsd: number;
  spentTodayUsd: number;
  spentMonthUsd: number;
}
export interface AiRunRow {
  id: string;
  agentId: string;
  mode: string;
  status: string;
  outcome: string | null;
  errorCode: string | null;
  toolCalls: number;
  durationMs: number | null;
  model: string | null;
  inputTokens: number;
  outputTokens: number;
  costUsd: number;
  /** false: the provider did not report usage, so the highest possible cost is counted. */
  measured: boolean;
  startedAt: string;
}
export interface AiPlatformStatus {
  enabled: boolean;
  hubEnabled: boolean;
  all: { stopped: boolean; dailyUsd: number; monthlyUsd: number; spentTodayUsd: number; spentMonthUsd: number };
  agents: AiAgentStatus[];
  models: { key: string; provider: string; inUsd: number; outUsd: number; retiresOn: string | null; retiresSoon: boolean }[];
  runs: AiRunRow[];
}
