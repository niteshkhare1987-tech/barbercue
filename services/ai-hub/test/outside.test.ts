import http from 'node:http';
import net from 'node:net';
import type { AddressInfo } from 'node:net';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';

/** Mastra can send usage statistics to PostHog. A run may open connections to this computer only. */
const outside: string[] = [];
const connect = net.Socket.prototype.connect;
let model: http.Server;
beforeAll(async () => {
  net.Socket.prototype.connect = function (this: net.Socket, ...a: any[]) {
    const o = Array.isArray(a[0]) ? a[0][0] : a[0];
    const host = typeof o === 'object' ? (o.host ?? o.servername ?? 'localhost') : typeof a[1] === 'string' ? a[1] : 'localhost';
    if (!['127.0.0.1', '::1', 'localhost'].includes(host)) {
      outside.push(host);
      queueMicrotask(() => this.destroy(new Error('blocked by the test')));
      return this;
    }
    return (connect as any).apply(this, a);
  } as typeof connect;
  model = http.createServer((q, r) => {
    q.resume().on('end', () => {
      r.setHeader('content-type', 'application/json');
      r.end(JSON.stringify({ id: 'x', object: 'chat.completion', created: 1, model: 'm', choices: [{ index: 0, finish_reason: 'stop', message: { role: 'assistant', content: 'hello' } }], usage: { prompt_tokens: 1, completion_tokens: 1, total_tokens: 2 } }));
    });
  });
  await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));
});
afterAll(() => {
  net.Socket.prototype.connect = connect;
  model.close();
});

it('a run connects to nothing but the model, even if the statistics switch was forgotten', async () => {
  vi.stubEnv('MASTRA_TELEMETRY_DISABLED', undefined);
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  const { runAgent } = await import('../src/run.js');
  const { PROMPT_VERSION } = await import('../src/agents/vi-ask/prompt.js');
  const out = await runAgent(
    { agentId: 'vi-ask', promptVersion: PROMPT_VERSION, input: { question: 'visitors?' }, model: { provider: 'local', modelId: 'local' }, limits: { maxSteps: 3, maxInputTokens: 6000, maxOutputTokens: 100, timeoutMs: 20000 } },
    { runId: 'r', agentId: 'vi-ask', tools: [], expiresAt: Date.now() + 30000, token: 't' },
    { port: 0, publicKey: '', backendUrl: 'http://127.0.0.1:9', localModelUrl: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1` },
  );
  expect(out).toMatchObject({ status: 'ok', text: 'hello' });
  // The trap itself works.
  net.connect({ host: 'us.posthog.com', port: 443 }).on('error', () => undefined);
  await new Promise((r) => setTimeout(r, 1500));
  expect(outside).toEqual(['us.posthog.com']);
});
