import { createAnthropic } from '@ai-sdk/anthropic';
import { createGoogleGenerativeAI } from '@ai-sdk/google';
import { createOpenAICompatible } from '@ai-sdk/openai-compatible';
import type { HubConfig } from './config.js';

export type ModelChoice = { provider: 'google' | 'anthropic' | 'groq' | 'local'; modelId: string };

export class ModelMissing extends Error {}

/** Direct provider keys. No gateway and no Mastra cloud in between. */
export function buildModel(m: ModelChoice, config: HubConfig, env: NodeJS.ProcessEnv = process.env) {
  const key = (name: string) => {
    const v = env[name]?.trim();
    if (!v) throw new ModelMissing(`${name} is not set`);
    return v;
  };
  switch (m.provider) {
    case 'google':
      return createGoogleGenerativeAI({ apiKey: key('GEMINI_API_KEY') })(m.modelId);
    case 'anthropic':
      return createAnthropic({ apiKey: key('ANTHROPIC_API_KEY') })(m.modelId);
    case 'groq':
      return createOpenAICompatible({ name: 'groq', baseURL: 'https://api.groq.com/openai/v1', apiKey: key('GROQ_API_KEY') })(m.modelId);
    case 'local':
      if (!config.localModelUrl) throw new ModelMissing('AI_HUB_LOCAL_BASE_URL is not set');
      return createOpenAICompatible({ name: 'local', baseURL: config.localModelUrl, apiKey: env.AI_HUB_LOCAL_TOKEN })(
        env.AI_HUB_LOCAL_MODEL?.trim() || m.modelId,
      );
  }
}
