/**
 * Models the AI Hub may use. A model that is not listed, or is past its last day, is never called.
 * Prices are US$ per million tokens, checked on the providers' own pages on 28 December 2026.
 */
export interface AiModel {
  key: string;
  provider: 'google' | 'anthropic' | 'groq' | 'local';
  modelId: string;
  inUsd: number;
  outUsd: number;
  /** Last day the provider serves it (YYYY-MM-DD), when known. */
  retiresOn: string | null;
}

const MODELS: AiModel[] = [
  {
    key: 'gemini-3.5-flash-lite',
    provider: 'google',
    modelId: 'gemini-3.5-flash-lite',
    inUsd: 0.3,
    outUsd: 2.5,
    retiresOn: null,
  },
  {
    // The price for prompts up to 100,000 tokens; the hub's own limit is far below that.
    key: 'claude-haiku-5-5',
    provider: 'anthropic',
    modelId: 'claude-haiku-5-5',
    inUsd: 0.1,
    outUsd: 0.5,
    retiresOn: null,
  },
  {
    key: 'groq-gpt-oss-20b',
    provider: 'groq',
    modelId: 'openai/gpt-oss-20b',
    inUsd: 0.17,
    outUsd: 0.36,
    retiresOn: null,
  },
  {
    // Our own computer: AI_HUB_LOCAL_BASE_URL on the hub says where. No charge per token.
    key: 'local',
    provider: 'local',
    modelId: 'local',
    inUsd: 0,
    outUsd: 0,
    retiresOn: null,
  },
];

const day = (d: Date) => d.toISOString().slice(0, 10);

export const isRetired = (m: Pick<AiModel, 'retiresOn'>, now = new Date()) =>
  !!m.retiresOn && m.retiresOn < day(now);

/** True from 60 days before the last day, so there is time to test another model. */
export const retiresSoon = (m: Pick<AiModel, 'retiresOn'>, now = new Date()) =>
  !!m.retiresOn &&
  m.retiresOn <= day(new Date(now.getTime() + 60 * 86_400_000));

export const aiModels = (): readonly AiModel[] => MODELS;

export function usableModel(
  key: string | null | undefined,
  now = new Date(),
): AiModel | null {
  const m = MODELS.find((x) => x.key === key);
  return m && !isRetired(m, now) ? m : null;
}

/** US$ per million tokens is the same number as millionths of a US$ per token. */
export const costMicroUsd = (m: AiModel, input: number, output: number) =>
  Math.ceil(input * m.inUsd + output * m.outUsd);
