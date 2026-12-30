import { afterEach, expect, it, vi } from 'vitest';
import { PROMPT_VERSION } from '../src/agents/vi-ask/prompt.js';
import { runAgent } from '../src/run.js';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

it('asks Claude without thinking and without temperature, and reads its answer and use', async () => {
  vi.stubEnv('ANTHROPIC_API_KEY', 'not-a-real-key');
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const sent: any[] = [];
  vi.stubGlobal('fetch', async (_url: string, init: RequestInit) => {
    sent.push(JSON.parse(init.body as string));
    const content = sent.length === 1 ? [{ type: 'tool_use', id: 't1', name: 'analytics_report', input: { tool: 'visitors', period: 'today' } }] : [{ type: 'text', text: 'Data neeche hai.' }];
    return Response.json({ id: 'm', type: 'message', role: 'assistant', model: 'claude-haiku-5-5', content, stop_reason: sent.length === 1 ? 'tool_use' : 'end_turn', stop_sequence: null, usage: { input_tokens: 900, output_tokens: 40 } });
  });
  const out = await runAgent(
    { agentId: 'vi-ask', promptVersion: PROMPT_VERSION, input: { question: 'aaj kitne log aaye?' }, model: { provider: 'anthropic', modelId: 'claude-haiku-5-5' }, limits: { maxSteps: 3, maxInputTokens: 6000, maxOutputTokens: 400, timeoutMs: 20000 } },
    { runId: 'r', agentId: 'vi-ask', tools: [], expiresAt: Date.now() + 30000, token: 't' },
    { port: 0, publicKey: '', backendUrl: 'http://127.0.0.1:9', localModelUrl: null },
  );
  expect(out).toMatchObject({ status: 'ok', text: 'Data neeche hai.', usage: { inputTokens: 1800, outputTokens: 80 } });
  expect(sent).toHaveLength(2);
  for (const s of sent) {
    expect(s).toMatchObject({ model: 'claude-haiku-5-5', max_tokens: 400, thinking: { type: 'disabled' } });
    expect(s).not.toHaveProperty('temperature');
  }
});
