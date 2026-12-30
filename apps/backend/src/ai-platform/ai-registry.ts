/** What every hub agent must declare. The model, limits and switch can be changed by an admin; this cannot. */
export interface AiAgentDefinition {
  id: string;
  name: string;
  objective: string;
  agentVersion: string;
  /** Must match the hub's own prompt version, or the run is refused. */
  promptVersion: string;
  /** Exact tool names. The permit carries these and nothing else. */
  tools: string[];
  maxSteps: number;
  maxToolCalls: number;
  /** Per step. The hub refuses to send more, so the reserved cost is a true upper limit. */
  maxInputTokens: number;
  maxOutputTokens: number;
  timeoutMs: number;
  defaultDailyUsd: number;
  defaultMonthlyUsd: number;
  /** What people get when it is off or fails. */
  fallback: string;
}

export const VI_ASK_AGENT = 'vi-ask';

const AGENTS: AiAgentDefinition[] = [
  {
    id: VI_ASK_AGENT,
    name: 'Ask FastQue',
    objective:
      'Pick the right visitor report for a question the fixed rules do not understand, and sum it up.',
    agentVersion: '1',
    promptVersion: '1',
    tools: ['analytics.report'],
    maxSteps: 3,
    maxToolCalls: 2,
    maxInputTokens: 6000,
    maxOutputTokens: 400,
    timeoutMs: 20_000,
    defaultDailyUsd: 0.5,
    defaultMonthlyUsd: 5,
    fallback: "Today's fixed rules and report text",
  },
];

/** Limits of all agents together until an admin changes them. */
export const ALL_AGENTS_DAILY_USD = 1;
export const ALL_AGENTS_MONTHLY_USD = 5;

export const aiAgents = (): readonly AiAgentDefinition[] => AGENTS;
export const aiAgent = (id: string) => AGENTS.find((a) => a.id === id) ?? null;
