import { RequestContext } from '@mastra/core/request-context';
import { z } from 'zod';
import { agents } from './agents/index.js';
import { BACKEND, PERMIT } from './backend-tool.js';
import type { HubConfig } from './config.js';
import { ModelMissing, buildModel } from './models.js';
import type { Permit } from './security/permit.js';

export const runRequest = z
  .object({
    agentId: z.string().max(60),
    promptVersion: z.string().max(20),
    input: z.unknown(),
    model: z.object({ provider: z.enum(['google', 'anthropic', 'groq', 'local']), modelId: z.string().regex(/^[\w.\-:@/]{2,80}$/) }).strict(),
    limits: z
      .object({
        maxSteps: z.number().int().min(1).max(8),
        maxInputTokens: z.number().int().min(100).max(50_000),
        maxOutputTokens: z.number().int().min(16).max(4_000),
        timeoutMs: z.number().int().min(1_000).max(60_000),
      })
      .strict(),
  })
  .strict();

export interface RunReply {
  status: 'ok' | 'error';
  text?: string;
  error?: string;
  promptVersion?: string;
  /** null: a model was called and its use is not fully known. */
  usage: { inputTokens: number; outputTokens: number } | null;
}
const NOTHING = { inputTokens: 0, outputTokens: 0 };
const no = (error: string, usage: RunReply['usage'] = NOTHING): RunReply => ({ status: 'error', error, usage });

/**
 * Three bytes count as one token. English, Hindi and JSON all need fewer tokens than that, so the real
 * number stays under the limit the backend set money aside for.
 */
const estimateTokens = (value: unknown) => Math.ceil(Buffer.byteLength(JSON.stringify(value)) / 3);

class TooLarge extends Error {}

export async function runAgent(body: unknown, permit: Permit, config: HubConfig): Promise<RunReply> {
  const req = runRequest.safeParse(body);
  if (!req.success) return no('BAD_REQUEST');
  const { agentId, promptVersion, model, limits } = req.data;
  const def = agents[agentId];
  if (!def || permit.agentId !== agentId) return no('NOT_ALLOWED');
  if (def.promptVersion !== promptVersion) return no('PROMPT_VERSION');
  const input = def.input.safeParse(req.data.input);
  if (!input.success) return no('BAD_INPUT');

  let languageModel;
  try {
    languageModel = buildModel(model, config);
  } catch (e) {
    return no(e instanceof ModelMissing ? 'MODEL_NOT_SET' : 'MODEL_FAILED');
  }

  // Counted here, step by step, because a run that breaks halfway returns no total of its own.
  let calls = 0;
  let reported = 0;
  const used = { ...NOTHING };
  const doGenerate = languageModel.doGenerate.bind(languageModel);
  languageModel.doGenerate = async (options) => {
    if (calls >= limits.maxSteps || estimateTokens([options.prompt, options.tools]) > limits.maxInputTokens) throw new TooLarge();
    calls += 1;
    const out = await doGenerate(options);
    const i = out.usage.inputTokens.total;
    const o = out.usage.outputTokens.total;
    if (i !== undefined && o !== undefined) {
      reported += 1;
      used.inputTokens += i;
      used.outputTokens += o;
    }
    return out;
  };
  const usage = () => (calls === reported ? used : null);

  const context = new RequestContext();
  context.set(PERMIT, permit);
  context.set(BACKEND, config.backendUrl);
  const left = Math.min(limits.timeoutMs, permit.expiresAt - Date.now());
  try {
    const out = await def.build(languageModel).generate(def.message(input.data), {
      requestContext: context,
      maxSteps: limits.maxSteps,
      abortSignal: AbortSignal.timeout(Math.max(1, left)),
      // Mastra sends a failed call again up to three times by default, whatever maxRetries says.
      errorProcessors: [],
      maxProcessorRetries: 0,
      // Claude Haiku 5.5 takes no temperature, and thinks unless told not to: that would use up the short
      // output limit before there is an answer.
      modelSettings: { maxOutputTokens: limits.maxOutputTokens, maxRetries: 0, ...(model.provider !== 'anthropic' && { temperature: 0 }) },
      ...(model.provider === 'google' && { providerOptions: { google: { thinkingConfig: { thinkingLevel: 'minimal' } } } }),
      ...(model.provider === 'anthropic' && { providerOptions: { anthropic: { thinking: { type: 'disabled' } } } }),
    });
    if (out.error) return no('MODEL_FAILED', usage());
    const text = out.text.trim();
    if (!text) return no('EMPTY', usage());
    if (def.noAnswer.some((w) => text.toUpperCase().startsWith(w))) return no('NO_ANSWER', usage());
    return { status: 'ok', text: text.slice(0, 4000), promptVersion, usage: usage() };
  } catch (e) {
    const name = e instanceof Error ? e.name : '';
    return no(/abort|timeout/i.test(name) ? 'TIMEOUT' : 'MODEL_FAILED', usage());
  }
}
