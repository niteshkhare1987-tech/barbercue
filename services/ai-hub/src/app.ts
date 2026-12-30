import { Hono } from 'hono';
import { bodyLimit } from 'hono/body-limit';
import type { HubConfig } from './config.js';
import { runAgent } from './run.js';
import { readPermit } from './security/permit.js';

/**
 * Two routes and nothing else. Mastra's own server and Studio are not mounted: they offer full access to
 * every agent, and FastQue needs only this.
 */
export function buildApp(config: HubConfig) {
  const app = new Hono();
  app.get('/health', (c) => c.json({ ok: true }));
  app.post('/runs', bodyLimit({ maxSize: 32_000 }), async (c) => {
    const permit = await readPermit(c.req.header('authorization'), config.publicKey);
    if (!permit) return c.json({ status: 'error', error: 'NOT_ALLOWED', usage: null }, 401);
    const started = Date.now();
    const body: unknown = await c.req.json().catch(() => null);
    const reply = await runAgent(body, permit, config);
    // Never the question, the answer or the permit.
    console.log(JSON.stringify({ at: new Date().toISOString(), run: permit.runId, agent: permit.agentId, status: reply.status, error: reply.error, ms: Date.now() - started, usage: reply.usage }));
    return c.json(reply);
  });
  app.notFound((c) => c.json({ error: 'NOT_FOUND' }, 404));
  app.onError((_e, c) => c.json({ status: 'error', error: 'HUB_FAILED', usage: null }, 500));
  return app;
}
