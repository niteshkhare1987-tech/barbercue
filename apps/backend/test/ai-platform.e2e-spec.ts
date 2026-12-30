import { spawn, type ChildProcess } from 'child_process';
import { generateKeyPairSync, randomUUID } from 'crypto';
import { existsSync } from 'fs';
import http from 'http';
import type { AddressInfo } from 'net';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { execFileSync } from 'child_process';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Role, SessionAudience, UserStatus } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AiLedgerService } from '../src/ai-platform/ai-ledger.service';
import { AiPermitService } from '../src/ai-platform/ai-permit.service';
import { AiRunsService } from '../src/ai-platform/ai-runs.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';
import { TokenService } from '../src/auth/services/token.service';
import { ViMaintenanceService } from '../src/visitor-intel/vi-maintenance.service';

/**
 * The real application, the real AI Hub (services/ai-hub, built) and a stand-in model on this computer.
 * Nothing is sent to an AI provider and nothing is paid. Only runs on the disposable database ai_hub_ci.
 */
process.env.JWT_ACCESS_SECRET ??= 'ai-hub-e2e-only-jwt-secret';
process.env.TOTP_ENCRYPTION_KEY ??= 'ai-hub-e2e-only-encryption-secret';
process.env.VI_DEMO_DATA_ENABLED = 'true';
delete process.env.GEMINI_API_KEY;

let disposable = false;
try {
  const u = new URL(process.env.DATABASE_URL ?? '');
  disposable =
    ['127.0.0.1', 'localhost'].includes(u.hostname) &&
    u.pathname === '/ai_hub_ci';
} catch {
  disposable = false;
}
const hubDir = join(__dirname, '../../../services/ai-hub');
const maybe = disposable ? describe : describe.skip;

interface Turn {
  tool?: Record<string, unknown>;
  text?: string;
  before?: () => Promise<unknown>;
}

maybe('AI platform and AI Hub', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let hub: ChildProcess;
  let model: http.Server;
  let hubLog = '';
  let turns: Turn[] = [];
  let modelSaw: string[] = [];
  const tok: Record<string, string> = {};
  const ids: Record<string, string> = {};
  /** Not understood by the fixed rules, so today's answer is the help text. */
  const HARD = 'kal kitne log aaye the';
  const http_ = () => request(app.getHttpServer());
  const ask = (who: string, question = HARD, period?: string) =>
    http_()
      .post('/api/v1/visitor-intel/ask')
      .set('Authorization', `Bearer ${tok[who]}`)
      .send({ question, period });
  const patch = (body: object, id = 'vi-ask', who = 'admin') =>
    http_()
      .patch(`/api/v1/admin/ai-platform/agents/${encodeURIComponent(id)}`)
      .set('Authorization', `Bearer ${tok[who]}`)
      .send(body);
  /** The screen's own limit on questions a minute is not what is tested here. */
  const forgetAsks = () =>
    (
      app.get(ThrottlerStorage) as unknown as { storage: Map<string, unknown> }
    ).storage.clear();
  const last = () =>
    prisma.aiRun.findFirst({
      orderBy: { startedAt: 'desc' },
      include: { usage: true, tools: { orderBy: { seq: 'asc' } } },
    });
  const until = async (f: () => Promise<boolean>) => {
    for (let i = 0; i < 80; i++) {
      if (await f()) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new Error('waited too long');
  };

  beforeAll(async () => {
    if (!existsSync(join(hubDir, 'dist/server.js')))
      throw new Error('Build services/ai-hub first: npm ci && npm run build');
    const keys = generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
    process.env.AI_PERMIT_PRIVATE_KEY = keys.privateKey
      .export({ type: 'pkcs8', format: 'pem' })
      .toString();
    process.env.AI_PLATFORM_ENABLED = 'true';
    process.env.AI_HUB_ENABLED = 'true';

    model = http.createServer((q, r) => {
      let b = '';
      q.on('data', (d) => (b += d));
      q.on('end', () => {
        modelSaw.push(b);
        const t = turns.shift() ?? { text: 'UNAVAILABLE' };
        void Promise.resolve(t.before?.()).then(() => {
          r.setHeader('content-type', 'application/json');
          r.end(
            JSON.stringify({
              id: 'x',
              object: 'chat.completion',
              created: 1,
              model: 'm',
              choices: [
                {
                  index: 0,
                  finish_reason: t.tool ? 'tool_calls' : 'stop',
                  message: t.tool
                    ? {
                        role: 'assistant',
                        content: null,
                        tool_calls: [
                          {
                            id: randomUUID(),
                            type: 'function',
                            function: {
                              name: 'analytics_report',
                              arguments: JSON.stringify(t.tool),
                            },
                          },
                        ],
                      }
                    : { role: 'assistant', content: t.text },
                },
              ],
              usage: {
                prompt_tokens: 1000,
                completion_tokens: 50,
                total_tokens: 1050,
              },
            }),
          );
        });
      });
    });
    await new Promise<void>((r) => model.listen(0, '127.0.0.1', r));

    const ref = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = ref.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.listen(0, '127.0.0.1');
    prisma = app.get(PrismaService);
    const port = (
      (app.getHttpServer() as unknown as http.Server).address() as AddressInfo
    ).port;

    const hubPort = 20_000 + Math.floor(Math.random() * 20_000);
    process.env.AI_HUB_URL = `http://127.0.0.1:${hubPort}`;
    hub = spawn(process.execPath, ['dist/server.js'], {
      cwd: hubDir,
      env: {
        PATH: process.env.PATH,
        SYSTEMROOT: process.env.SYSTEMROOT,
        PORT: String(hubPort),
        FASTQUE_BACKEND_URL: `http://127.0.0.1:${port}/api/v1`,
        AI_PERMIT_PUBLIC_KEY: keys.publicKey
          .export({ type: 'spki', format: 'pem' })
          .toString(),
        AI_HUB_LOCAL_BASE_URL: `http://127.0.0.1:${(model.address() as AddressInfo).port}/v1`,
      },
    });
    hub.stdout!.on('data', (d) => (hubLog += d));
    hub.stderr!.on('data', (d) => (hubLog += d));
    await until(async () => hubLog.includes('ready'));

    const tokens = app.get(TokenService);
    const user = async (
      label: string,
      roles: Role[],
      audience: SessionAudience,
    ) => {
      const u = await prisma.user.create({
        data: {
          email: `ai-${randomUUID()}@example.test`,
          status: UserStatus.ACTIVE,
          roles: { create: roles.map((role) => ({ role })) },
        },
      });
      ids[label] = u.id;
      tok[label] = tokens.signAccessToken(u.id, roles, audience);
    };
    await user('admin', [Role.PLATFORM_ADMIN], SessionAudience.ADMIN);
    await user('founder', [Role.CO_FOUNDER], SessionAudience.ADMIN);
    await user('owner', [Role.SALON_OWNER], SessionAudience.STAFF);
    await user('customer', [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await app.get(ViMaintenanceService).seedDemo(30);
  }, 120_000);

  beforeEach(async () => {
    turns = [];
    modelSaw = [];
    process.env.AI_HUB_ENABLED = 'true';
    forgetAsks();
    (
      app.get(AiRunsService) as unknown as { breaker: Map<string, unknown> }
    ).breaker.clear();
    await prisma.aiRun.deleteMany();
    await prisma.aiUsage.deleteMany();
    await prisma.aiAgentSetting.deleteMany();
  });

  afterAll(async () => {
    hub?.kill();
    model?.close();
    if (prisma) await app.get(ViMaintenanceService).clearDemo();
    await app?.close();
  }, 60_000);

  const live = (over = {}) =>
    patch({ mode: 'LIVE', model: 'local', ...over }).expect(200);

  describe('switched off', () => {
    it('is off by default and the screen answers as before', async () => {
      const easy = await ask('admin', 'How many visitors today?').expect(201);
      expect(easy.body).toMatchObject({
        tool: 'visitors',
        routedBy: 'rules',
        period: 'today',
      });
      const hard = await ask('admin').expect(201);
      expect(hard.body).toMatchObject({ tool: null, routedBy: null });
      expect(modelSaw).toHaveLength(0);
      expect(await prisma.aiRun.count()).toBe(0);
    });
    it('the server switch hides every route', async () => {
      process.env.AI_PLATFORM_ENABLED = 'false';
      await http_()
        .get('/api/v1/admin/ai-platform')
        .set('Authorization', `Bearer ${tok.admin}`)
        .expect(404);
      await patch({ mode: 'LIVE', model: 'local' }).expect(404);
      await http_()
        .post('/api/v1/internal/ai/tools/analytics.report')
        .send({})
        .expect(404);
      process.env.AI_PLATFORM_ENABLED = 'true';
    });
  });

  describe('settings', () => {
    it('only a platform admin changes them; owners and customers see nothing', async () => {
      for (const who of ['owner', 'customer']) {
        await http_()
          .get('/api/v1/admin/ai-platform')
          .set('Authorization', `Bearer ${tok[who]}`)
          .expect(403);
        await patch({ mode: 'LIVE' }, 'vi-ask', who).expect(403);
      }
      await http_().get('/api/v1/admin/ai-platform').expect(401);
      await http_()
        .get('/api/v1/admin/ai-platform')
        .set('Authorization', `Bearer ${tok.founder}`)
        .expect(200);
      await patch({ mode: 'LIVE' }, 'vi-ask', 'founder').expect(403);
    });
    it('needs an approved model, and records who changed what', async () => {
      await patch({ mode: 'LIVE' }).expect(400);
      await patch({ mode: 'LIVE', model: 'gpt-imaginary' }).expect(400);
      await patch({ mode: 'LIVE', model: 'local' }, 'nobody').expect(404);
      await patch({ hack: 1 }).expect(400);
      const r = await live({ dailyUsd: 0.25 });
      expect(r.body.agents[0]).toMatchObject({
        mode: 'LIVE',
        dailyUsd: 0.25,
        blocked: null,
      });
      const log = await prisma.auditLog.findFirst({
        where: { action: 'AI_AGENT_SETTINGS', actorUserId: ids.admin },
        orderBy: { createdAt: 'desc' },
      });
      expect(log?.metadata).toMatchObject({
        before: { mode: 'OFF' },
        after: { mode: 'LIVE' },
      });
    });
  });

  describe('a live run', () => {
    it('answers a question the rules do not understand, with the report made by the backend', async () => {
      await live();
      turns = [
        { tool: { tool: 'visitors', period: 'yesterday' } },
        { text: 'Kal ka data neeche hai.' },
      ];
      const r = await ask('admin').expect(201);
      expect(r.body).toMatchObject({
        tool: 'visitors',
        period: 'yesterday',
        routedBy: 'ai',
        answer: 'Kal ka data neeche hai.',
      });
      expect(r.body.metrics[0].label).toBe('Unique visitors');
      const run = await last();
      expect(run).toMatchObject({
        status: 'OK',
        outcome: 'answered',
        actorUserId: ids.admin,
      });
      expect(run!.tools.map((t) => t.result)).toEqual(['OK']);
      expect(run!.usage[0]).toMatchObject({
        state: 'SETTLED',
        measured: true,
        inputTokens: 2000,
        outputTokens: 100,
      });
    });
    it('does not use AI when the rules understand', async () => {
      await live();
      await ask('admin', 'How many visitors today?').expect(201);
      expect(modelSaw).toHaveLength(0);
    });
    it('keeps the period chosen on the screen, whatever the model says', async () => {
      await live();
      turns = [
        { tool: { tool: 'visitors', period: 'year' } },
        { text: 'Data neeche hai.' },
      ];
      expect((await ask('admin', HARD, '30d')).body.period).toBe('30d');
    });
    it('replaces a summary with an invented number by the fixed text', async () => {
      await live();
      turns = [{ tool: { tool: 'visitors' } }, { text: '987654 log aaye.' }];
      const r = await ask('admin').expect(201);
      expect(r.body.answer).toMatch(/unique visitors/);
      expect((await last())!.outcome).toBe('text_refused_number');
    });
    it("gives today's help text when the agent has no answer", async () => {
      await live();
      turns = [{ text: 'OUTSIDE' }];
      expect((await ask('admin')).body).toMatchObject({
        tool: null,
        routedBy: null,
      });
      turns = [{ text: 'We had many visitors.' }];
      expect((await ask('admin')).body).toMatchObject({ tool: null });
      expect((await last())!.outcome).toBe('no_report');
    });
    it('sends the model no name, id, email or permit, and logs no question', async () => {
      await live();
      turns = [{ tool: { tool: 'visitors' } }, { text: 'ok' }];
      await ask('admin').expect(201);
      const sent = modelSaw.join();
      for (const s of [ids.admin, 'example.test', 'Bearer', (await last())!.id])
        expect(sent).not.toContain(s);
      expect(hubLog).not.toContain(HARD);
      expect(hubLog).not.toContain('Bearer');
    });
  });

  describe('rights', () => {
    it("reads the person's rights again for each tool call", async () => {
      await live();
      const role = await prisma.userRole.findFirstOrThrow({
        where: { userId: ids.founder },
      });
      turns = [
        // The role is taken away between the question and the tool call.
        {
          tool: { tool: 'revenue' },
          before: () => prisma.userRole.delete({ where: { id: role.id } }),
        },
        { text: 'UNAVAILABLE' },
      ];
      expect((await ask('founder')).body).toMatchObject({ tool: null });
      expect((await last())!.tools.map((t) => t.result)).toEqual([
        'NOT_ALLOWED',
      ]);
      await prisma.userRole.create({
        data: { userId: ids.founder, role: Role.CO_FOUNDER },
      });
    });
    it('customers and owners without the right cannot start a run', async () => {
      await live();
      await ask('customer').expect(403);
      expect(await prisma.aiRun.count()).toBe(0);
    });
    it('refuses the tool door without a permit, with a user login, for a finished run or another tool', async () => {
      await live();
      const door = (auth?: string, name = 'analytics.report') => {
        const r = http_()
          .post(`/api/v1/internal/ai/tools/${name}`)
          .send({ tool: 'visitors' });
        return auth ? r.set('Authorization', auth) : r;
      };
      await door().expect(401);
      await door(`Bearer ${tok.admin}`).expect(401);
      await door(
        `Bearer ${app.get(AiPermitService).issue({ runId: randomUUID(), agentId: 'vi-ask', tools: ['analytics.report'] }, 20_000)}`,
      ).expect(401);
      let during: request.Response | null = null;
      let permit = '';
      turns = [
        {
          tool: { tool: 'visitors' },
          before: async () => {
            const run = await prisma.aiRun.findFirstOrThrow({
              where: { status: 'RUNNING' },
            });
            permit = `Bearer ${app.get(AiPermitService).issue({ runId: run.id, agentId: 'vi-ask', tools: ['analytics.report', 'bookings.cancel'] }, 20_000)}`;
            during = await door(permit, 'bookings.cancel');
          },
        },
        { text: 'ok' },
      ];
      await ask('admin').expect(201);
      expect(during!.body).toEqual({ ok: false, code: 'NOT_ALLOWED' });
      await door(permit).expect(401);
    });
    it('allows two tool calls and refuses the third', async () => {
      await live();
      turns = [
        { tool: { tool: 'visitors' } },
        { tool: { tool: 'channels' } },
        { tool: { tool: 'revenue' } },
      ];
      await ask('admin').expect(201);
      expect((await last())!.tools.map((t) => t.result)).toEqual([
        'OK',
        'OK',
        'TOO_MANY',
      ]);
    });
  });

  describe('switching off and failing', () => {
    it('stops in the middle of a run', async () => {
      await live();
      turns = [
        {
          tool: { tool: 'visitors' },
          before: () => patch({ mode: 'OFF' }, '*'),
        },
        { text: 'ok' },
      ];
      expect((await ask('admin')).body).toMatchObject({ tool: null });
      const run = await last();
      expect(run).toMatchObject({
        status: 'FAILED',
        errorCode: 'SWITCHED_OFF',
      });
      expect(run!.tools.map((t) => t.result)).toEqual(['SWITCHED_OFF']);
    });
    it('answers as before when the hub is down, costs nothing, and stops trying after three times', async () => {
      await live();
      const url = process.env.AI_HUB_URL;
      process.env.AI_HUB_URL = 'http://127.0.0.1:9';
      for (let i = 0; i < 5; i++)
        expect((await ask('admin').expect(201)).body.tool).toBeNull();
      process.env.AI_HUB_URL = url;
      expect(await prisma.aiRun.count()).toBe(3);
      expect(
        Number(
          (await prisma.aiUsage.aggregate({ _sum: { countedMicroUsd: true } }))
            ._sum.countedMicroUsd,
        ),
      ).toBe(0);
    });
    it('never calls a public address', async () => {
      await live();
      const url = process.env.AI_HUB_URL;
      process.env.AI_HUB_URL = 'https://example.com';
      expect((await ask('admin').expect(201)).body.tool).toBeNull();
      process.env.AI_HUB_URL = url;
      expect(await prisma.aiRun.count()).toBe(0);
    });
  });

  describe('shadow', () => {
    it('changes nothing on the screen and records whether both chose the same report', async () => {
      await patch({ mode: 'SHADOW', model: 'local' }).expect(200);
      const outcome = async (question: string, tool: string) => {
        turns = [{ tool: { tool } }, { text: 'Data neeche hai.' }];
        await prisma.aiRun.deleteMany();
        const r = await ask('admin', question).expect(201);
        await until(async () =>
          /same|other|only/.test((await last())?.outcome ?? ''),
        );
        return [r.body.routedBy, (await last())!.outcome];
      };
      expect(await outcome('How many visitors today?', 'visitors')).toEqual([
        'rules',
        'same_report',
      ]);
      expect(await outcome('How many visitors today?', 'channels')).toEqual([
        'rules',
        'other_report',
      ]);
      expect(await outcome(HARD, 'visitors')).toEqual([null, 'only_agent']);
    });
  });

  describe('speed', () => {
    it('adds less than 300 ms to a typical question, apart from the model', async () => {
      await live();
      const ms: number[] = [];
      for (let i = 0; i < 60; i++) {
        forgetAsks();
        turns = [{ tool: { tool: 'visitors' } }, { text: 'ok' }];
        const t = performance.now();
        expect((await ask('admin').expect(201)).body.routedBy).toBe('ai');
        ms.push(performance.now() - t);
      }
      ms.sort((a, b) => a - b);
      const memory =
        process.platform === 'win32'
          ? execFileSync('tasklist', [
              '/fi',
              `PID eq ${hub.pid}`,
              '/fo',
              'csv',
              '/nh',
            ])
              .toString()
              .trim()
          : execFileSync('ps', ['-o', 'rss=', '-p', String(hub.pid)])
              .toString()
              .trim();
      process.stderr.write(
        `SPEED typical ${ms[30].toFixed(0)} ms, slowest 5% ${ms[57].toFixed(0)} ms; hub memory ${memory}\n`,
      );
      expect(ms[30]).toBeLessThan(300);
    });
  });

  describe('money', () => {
    const wish = (over = {}) => ({
      runId: '',
      agentId: 'vi-ask',
      provider: 'x',
      model: 'y',
      worstMicroUsd: 1000,
      agent: { dailyMicroUsd: 10_000, monthlyMicroUsd: 1e9 },
      all: { dailyMicroUsd: 1e9, monthlyMicroUsd: 1e9 },
      ...over,
    });
    const newRun = async () =>
      (
        await prisma.aiRun.create({
          data: {
            agentId: 'vi-ask',
            agentVersion: '1',
            promptVersion: '1',
            mode: 'LIVE',
          },
        })
      ).id;
    it('50 requests at once never pass the limit', async () => {
      const ledger = app.get(AiLedgerService);
      const runId = await newRun();
      let ok = 0;
      for (let batch = 0; batch < 5; batch++) {
        const r = await Promise.allSettled(
          Array.from({ length: 10 }, () => ledger.reserve(wish({ runId }))),
        );
        ok += r.filter((x) => x.status === 'fulfilled').length;
      }
      expect(ok).toBe(10);
      expect((await ledger.spent('vi-ask')).today).toBe(10_000);
    });
    it('settles once, and keeps the highest cost when the real one is unknown', async () => {
      const ledger = app.get(AiLedgerService);
      const runId = await newRun();
      const a = await ledger.reserve(wish({ runId }));
      await ledger.settle(a, {
        inputTokens: 1,
        outputTokens: 1,
        costMicroUsd: 200,
      });
      await ledger.settle(a, {
        inputTokens: 1,
        outputTokens: 1,
        costMicroUsd: 0,
      });
      await ledger.settle(await ledger.reserve(wish({ runId })), null);
      await ledger.reserve(wish({ runId }));
      expect((await ledger.spent()).today).toBe(2200);
    });
    it('the limit of all agents together also stops an agent', async () => {
      const runId = await newRun();
      await expect(
        app
          .get(AiLedgerService)
          .reserve(
            wish({ runId, all: { dailyMicroUsd: 999, monthlyMicroUsd: 1e9 } }),
          ),
      ).rejects.toThrow('ALL_DAILY_LIMIT');
    });
    it('a run over the limit is refused before the hub is called, and the screen still answers', async () => {
      await live({ model: 'claude-haiku-5-5', dailyUsd: 0 });
      expect((await ask('admin').expect(201)).body.tool).toBeNull();
      expect(await last()).toMatchObject({
        status: 'REFUSED',
        errorCode: 'AGENT_DAILY_LIMIT',
      });
      expect(modelSaw).toHaveLength(0);
    });
  });
});
