import { generateKeyPairSync } from 'node:crypto';
import { readFileSync } from 'node:fs';
import http from 'node:http';
import type { AddressInfo } from 'node:net';
import { sign } from 'hono/jwt';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { PROMPT, PROMPT_VERSION } from '../src/agents/vi-ask/prompt.js';
import { reportInput } from '../src/agents/vi-ask/schema.js';
import { buildApp } from '../src/app.js';
import { isPrivateUrl, readConfig, type HubConfig } from '../src/config.js';

const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
const priv = keys.privateKey.export({ type: 'pkcs8', format: 'pem' }).toString();
const pub = keys.publicKey.export({ type: 'spki', format: 'pem' }).toString();
const permit = (over: Record<string, unknown> = {}, key = priv) =>
  sign({ jti: 'run-1', agentId: 'vi-ask', tools: ['analytics.report'], iss: 'fastque-backend', aud: 'fastque-ai-hub', iat: Math.floor(Date.now() / 1000), exp: Math.floor(Date.now() / 1000) + 20, ...over }, key, 'ES256');

type Turn = { tool?: unknown; toolName?: string; text?: string; noUsage?: boolean; status?: number; wait?: number };
let turns: Turn[] = [];
let modelCalls: any[] = [];
let toolCalls: { path: string; auth?: string; body: any }[] = [];
let toolReply: unknown = {};
const listen = (h: http.RequestListener) =>
  new Promise<http.Server>((r) => {
    const s = http.createServer(h).listen(0, '127.0.0.1', () => r(s));
  });
const body = async (q: http.IncomingMessage) => {
  let b = '';
  for await (const d of q) b += d;
  return JSON.parse(b);
};
let model: http.Server, backend: http.Server, config: HubConfig, app: ReturnType<typeof buildApp>;
const port = (s: http.Server) => (s.address() as AddressInfo).port;

beforeAll(async () => {
  vi.spyOn(console, 'log').mockImplementation(() => undefined);
  // A stand-in for an OpenAI-compatible model: nothing leaves this computer.
  model = await listen(async (q, r) => {
    modelCalls.push(await body(q));
    const t = turns.shift() ?? { text: 'done' };
    if (t.wait) await new Promise((x) => setTimeout(x, t.wait));
    r.statusCode = t.status ?? 200;
    r.setHeader('content-type', 'application/json');
    const call = t.tool !== undefined;
    r.end(JSON.stringify({
      id: 'x', object: 'chat.completion', created: 1, model: 'm',
      choices: [{ index: 0, finish_reason: call ? 'tool_calls' : 'stop', message: call
        ? { role: 'assistant', content: null, tool_calls: [{ id: `c${modelCalls.length}`, type: 'function', function: { name: t.toolName ?? 'analytics_report', arguments: JSON.stringify(t.tool) } }] }
        : { role: 'assistant', content: t.text } }],
      ...(t.noUsage ? {} : { usage: { prompt_tokens: 100, completion_tokens: 10, total_tokens: 110 } }),
    }));
  });
  backend = await listen(async (q, r) => {
    toolCalls.push({ path: q.url!, auth: q.headers.authorization, body: await body(q) });
    r.setHeader('content-type', 'application/json');
    r.end(JSON.stringify(toolReply));
  });
  config = { port: 0, publicKey: pub, backendUrl: `http://127.0.0.1:${port(backend)}/api/v1`, localModelUrl: `http://127.0.0.1:${port(model)}/v1` };
  app = buildApp(config);
});
afterAll(() => {
  model.close();
  backend.close();
});
beforeEach(() => {
  turns = [];
  modelCalls = [];
  toolCalls = [];
  toolReply = { ok: true, data: { answer: '12 unique visitors', metrics: [] } };
});

const request = (over: Record<string, unknown> = {}) => ({
  agentId: 'vi-ask', promptVersion: PROMPT_VERSION, input: { question: 'kitne log aaye?' },
  model: { provider: 'local', modelId: 'local' },
  limits: { maxSteps: 3, maxInputTokens: 6000, maxOutputTokens: 400, timeoutMs: 20000 }, ...over,
});
const run = async (over: Record<string, unknown> = {}, token?: string) => {
  const res = await app.request('/runs', { method: 'POST', headers: { authorization: `Bearer ${token ?? (await permit())}`, 'content-type': 'application/json' }, body: JSON.stringify(request(over)) });
  return { code: res.status, ...((await res.json()) as any) };
};

describe('a normal run', () => {
  it('asks the backend with the permit, answers and adds up the tokens', async () => {
    turns = [{ tool: { tool: 'visitors', period: '7d' } }, { text: '12 log aaye.' }];
    const token = await permit();
    expect(await run({}, token)).toMatchObject({ code: 200, status: 'ok', text: '12 log aaye.', usage: { inputTokens: 200, outputTokens: 20 } });
    expect(toolCalls).toEqual([{ path: '/api/v1/internal/ai/tools/analytics.report', auth: `Bearer ${token}`, body: { tool: 'visitors', period: '7d' } }]);
    expect(modelCalls[0]).toMatchObject({ max_tokens: 400, temperature: 0 });
  });
  it('tells the model nothing about the permit or the backend address', async () => {
    turns = [{ tool: { tool: 'visitors' } }, { text: 'ok' }];
    const token = await permit();
    await run({}, token);
    const sent = JSON.stringify(modelCalls);
    expect(sent).not.toContain(token);
    expect(sent).not.toContain('run-1');
    expect(sent).not.toContain(config.backendUrl);
  });
  it.each(['OUTSIDE', 'outside.', 'UNAVAILABLE'])('does not pass on "%s" as an answer', async (text) => {
    turns = [{ text }];
    expect(await run()).toMatchObject({ status: 'error', error: 'NO_ANSWER' });
  });
});

describe('permits', () => {
  it.each([
    ['none', async () => ''],
    ['expired', () => permit({ exp: Math.floor(Date.now() / 1000) - 5 })],
    ['for somebody else', () => permit({ aud: 'other' })],
    ['from somebody else', () => permit({ iss: 'other' })],
    ['signed with another key', () => permit({}, generateKeyPairSync('ec', { namedCurve: 'prime256v1' }).privateKey.export({ type: 'pkcs8', format: 'pem' }).toString())],
    ['signed with the public key as a secret', () => sign({ jti: 'run-1', agentId: 'vi-ask', tools: [], iss: 'fastque-backend', aud: 'fastque-ai-hub', exp: 9999999999 }, pub, 'HS256')],
  ])('refuses: %s', async (_n, make) => {
    expect((await run({}, await make())).code).toBe(401);
    expect(modelCalls).toHaveLength(0);
  });
  it('refuses another agent and a tool the permit does not name', async () => {
    expect(await run({}, await permit({ agentId: 'other' }))).toMatchObject({ error: 'NOT_ALLOWED' });
    turns = [{ tool: { tool: 'visitors' } }, { text: 'UNAVAILABLE' }];
    await run({}, await permit({ tools: [] }));
    expect(toolCalls).toHaveLength(0);
  });
});

describe('limits', () => {
  it('stops an endless tool loop at the step limit', async () => {
    turns = Array.from({ length: 20 }, () => ({ tool: { tool: 'visitors' } }));
    const r = await run();
    expect(r.status).toBe('error');
    expect(modelCalls).toHaveLength(3);
    expect(r.usage).toEqual({ inputTokens: 300, outputTokens: 30 });
  });
  it('never sends more than the input limit', async () => {
    expect(await run({ limits: { maxSteps: 3, maxInputTokens: 100, maxOutputTokens: 400, timeoutMs: 20000 } })).toMatchObject({ status: 'error', usage: { inputTokens: 0, outputTokens: 0 } });
    expect(modelCalls).toHaveLength(0);
  });
  it('stops in time and says the use is not known', async () => {
    turns = [{ wait: 3000, text: 'late' }];
    const t = Date.now();
    expect(await run({ limits: { maxSteps: 3, maxInputTokens: 6000, maxOutputTokens: 400, timeoutMs: 1000 } })).toMatchObject({ status: 'error', usage: null });
    expect(Date.now() - t).toBeLessThan(2500);
  });
  it('does not try a failing model again, and does not call missing usage zero', async () => {
    turns = [{ status: 500, text: '' }];
    expect(await run()).toMatchObject({ status: 'error', usage: null });
    expect(modelCalls).toHaveLength(1);
    turns = [{ text: 'hello', noUsage: true }];
    expect((await run()).usage).toBeNull();
  });
});

describe('bad input', () => {
  it('drops fields the model adds, such as another salon or SQL', async () => {
    turns = [{ tool: { tool: 'visitors', salonId: 'other', sql: 'select 1' } }, { text: 'UNAVAILABLE' }];
    await run();
    expect(toolCalls).toHaveLength(0);
  });
  it('refuses tools that do not exist', async () => {
    turns = [{ toolName: 'cancel_booking', tool: { id: 1 } }, { text: 'UNAVAILABLE' }];
    await run();
    expect(toolCalls).toHaveLength(0);
  });
  it('refuses another prompt version, unknown fields and a missing key', async () => {
    expect(await run({ promptVersion: '999' })).toMatchObject({ error: 'PROMPT_VERSION' });
    expect(await run({ extra: 1 })).toMatchObject({ error: 'BAD_REQUEST' });
    vi.stubEnv('ANTHROPIC_API_KEY', '');
    expect(await run({ model: { provider: 'anthropic', modelId: 'claude-haiku-5-5' } })).toMatchObject({ error: 'MODEL_NOT_SET', usage: { inputTokens: 0, outputTokens: 0 } });
    vi.unstubAllEnvs();
  });
  it('has no other routes', async () => {
    for (const p of ['/', '/api/agents', '/api/mcp', '/studio', '/swagger-ui']) expect((await app.request(p)).status).toBe(404);
    expect((await app.request('/health')).status).toBe(200);
  });
});

describe('configuration', () => {
  const good = { AI_PERMIT_PUBLIC_KEY: pub.replace(/\n/g, '\\n'), FASTQUE_BACKEND_URL: 'http://backend.railway.internal:3000/api/v1/' };
  it('starts only with a private backend, the public key and no database', () => {
    expect(readConfig(good).backendUrl).toBe('http://backend.railway.internal:3000/api/v1');
    expect(() => readConfig({ ...good, DATABASE_URL: 'postgres://x' })).toThrow();
    expect(() => readConfig({ ...good, FASTQUE_BACKEND_URL: 'https://api.fastque.com' })).toThrow();
    expect(() => readConfig({ ...good, AI_PERMIT_PUBLIC_KEY: priv })).toThrow();
    expect(() => readConfig({ ...good, AI_PERMIT_PUBLIC_KEY: undefined })).toThrow();
  });
  it.each(['http://10.evil.com', 'http://127.0.0.1.evil.com', 'http://a:b@localhost', 'http://railway.internal.evil.com'])('is not private: %s', (u) => expect(isPrivateUrl(u)).toBe(false));
});

describe('contract with the backend', () => {
  const c = JSON.parse(readFileSync(new URL('../contracts/vi-ask.json', import.meta.url), 'utf8'));
  it('accepts and refuses the same inputs', () => {
    for (const x of c.accepted) expect(reportInput.safeParse(x).success, JSON.stringify(x)).toBe(true);
    for (const x of c.refused) expect(reportInput.safeParse(x).success, JSON.stringify(x)).toBe(false);
    expect(PROMPT_VERSION).toBe(c.promptVersion);
    for (const x of c.accepted) expect(PROMPT).toContain(`- ${x.tool}:`);
  });
});
