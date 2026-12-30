import { createHash } from 'crypto';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { AI_ALL_AGENTS } from '@barbercue/shared';
import { z } from 'zod';
import { isPrivateModelUrl } from '../assistant/assistant-interpreter';
import { PrismaService } from '../prisma/prisma.service';
import { AiLedgerService } from './ai-ledger.service';
import { costMicroUsd, usableModel } from './ai-models';
import { AiPermitService } from './ai-permit.service';
import { aiAgent, type AiAgentDefinition } from './ai-registry';
import { AiSettingsService } from './ai-settings.service';
import { AiBudgetError, aiFail, aiFlag } from './ai-support';

/** Who the run is for. Decided by the server from the signed-in session, never by the hub or a model. */
export interface AiRunActor {
  userId: string;
  roles: string[];
  salonId?: string | null;
}
export interface AiToolContext {
  runId: string;
  actor: AiRunActor;
  /** Facts the caller fixed for this run, e.g. the period chosen on the screen. */
  fixed: Record<string, unknown>;
}
export interface AiTool {
  name: string;
  input: z.ZodTypeAny;
  /** `full` stays in the backend; `forModel` is what the hub gets. Throw AiToolRefusal to say no. */
  run: (
    input: any,
    ctx: AiToolContext,
  ) => Promise<{ full: unknown; forModel: unknown }>;
}
export class AiToolRefusal extends Error {
  constructor(readonly code: 'NOT_ALLOWED' | 'NOT_FOUND' | 'TRY_LATER') {
    super(code);
  }
}
export interface AiRunResult {
  runId: string;
  text: string;
  /** Results of the allowed tool calls, in order, as the backend itself produced them. */
  results: unknown[];
}

interface LiveRun {
  agent: AiAgentDefinition;
  actor: AiRunActor;
  fixed: Record<string, unknown>;
  calls: number;
  results: unknown[];
  until: number;
}

const tokens = z.number().int().min(0).max(10_000_000);
const hubReply = z.object({
  status: z.enum(['ok', 'error']),
  text: z.string().max(4000).optional(),
  error: z.string().max(60).optional(),
  promptVersion: z.string().max(20).optional(),
  /** null: a model was called but its usage is not known. */
  usage: z.object({ inputTokens: tokens, outputTokens: tokens }).nullable(),
});

const TOOL_TIMEOUT_MS = 10_000;
const MAX_TOOL_BYTES = 12_000;
const BREAKER_FAILS = 3;
const BREAKER_MS = 5 * 60_000;

/**
 * Runs an agent in the AI Hub (services/ai-hub) and answers the hub's tool calls. Every way this can fail
 * ends in null: the caller then does what it does today without AI.
 *
 * Live runs are kept in this process. With more than one backend the hub's tool calls must reach the
 * server that started the run; one that lands elsewhere is refused and the caller falls back.
 */
@Injectable()
export class AiRunsService {
  private readonly logger = new Logger(AiRunsService.name);
  private readonly tools = new Map<string, AiTool>();
  private readonly live = new Map<string, LiveRun>();
  private readonly breaker = new Map<
    string,
    { fails: number; until: number }
  >();

  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: AiSettingsService,
    private readonly ledger: AiLedgerService,
    private readonly permits: AiPermitService,
  ) {}

  /** Feature modules offer their own tools, so this module knows none of them. */
  register(tool: AiTool): void {
    if (this.tools.has(tool.name)) throw new Error(`Tool ${tool.name} twice`);
    this.tools.set(tool.name, tool);
  }

  mode(agentId: string) {
    return this.settings.mode(agentId);
  }

  private hubUrl(): string | null {
    const url = process.env.AI_HUB_URL?.trim().replace(/\/+$/, '');
    return url && isPrivateModelUrl(url) ? url : null;
  }

  async run(
    agentId: string,
    input: Record<string, unknown>,
    actor: AiRunActor,
    fixed: Record<string, unknown> = {},
  ): Promise<AiRunResult | null> {
    const agent = aiAgent(agentId);
    const url = this.hubUrl();
    if (!agent || !url || !this.permits.configured()) return null;
    const mode = await this.settings.mode(agentId);
    if (mode === 'OFF') return null;
    const [all, own] = await Promise.all([
      this.settings.state(AI_ALL_AGENTS),
      this.settings.state(agentId),
    ]);
    const model = usableModel(own.model);
    const breakerKey = `${agentId}:${own.model}`;
    if (!model || (this.breaker.get(breakerKey)?.until ?? 0) > Date.now())
      return null;

    const run = await this.prisma.aiRun.create({
      data: {
        agentId,
        agentVersion: agent.agentVersion,
        promptVersion: agent.promptVersion,
        mode,
        salonId: actor.salonId ?? null,
        actorUserId: actor.userId,
      },
      select: { id: true },
    });
    const started = Date.now();
    const finish = async (status: string, errorCode: string | null) => {
      this.live.delete(run.id);
      await this.prisma.aiRun.update({
        where: { id: run.id },
        data: {
          status,
          errorCode: errorCode?.slice(0, 60) ?? null,
          finishedAt: new Date(),
          durationMs: Date.now() - started,
        },
      });
    };

    let usageId: string;
    try {
      usageId = await this.ledger.reserve({
        runId: run.id,
        agentId,
        salonId: actor.salonId,
        provider: model.provider,
        model: model.modelId,
        worstMicroUsd:
          agent.maxSteps *
          costMicroUsd(model, agent.maxInputTokens, agent.maxOutputTokens),
        agent: own,
        all,
      });
    } catch (e) {
      await finish(
        'REFUSED',
        e instanceof AiBudgetError ? e.message : 'LEDGER_FAILED',
      );
      if (e instanceof AiBudgetError) return null;
      throw e;
    }

    const live: LiveRun = {
      agent,
      actor,
      fixed,
      calls: 0,
      results: [],
      until: started + agent.timeoutMs,
    };
    this.live.set(run.id, live);
    let sent = false;
    try {
      const permit = this.permits.issue(
        { runId: run.id, agentId, tools: agent.tools },
        agent.timeoutMs,
      );
      const res = await fetch(`${url}/runs`, {
        method: 'POST',
        redirect: 'error',
        signal: AbortSignal.timeout(agent.timeoutMs + 2_000),
        headers: {
          'content-type': 'application/json',
          authorization: `Bearer ${permit}`,
        },
        body: JSON.stringify({
          agentId,
          promptVersion: agent.promptVersion,
          input,
          model: { provider: model.provider, modelId: model.modelId },
          limits: {
            maxSteps: agent.maxSteps,
            maxInputTokens: agent.maxInputTokens,
            maxOutputTokens: agent.maxOutputTokens,
            timeoutMs: agent.timeoutMs,
          },
        }),
      });
      sent = true;
      const reply = hubReply.parse(await res.json());
      await this.ledger.settle(
        usageId,
        reply.usage && {
          ...reply.usage,
          costMicroUsd: costMicroUsd(
            model,
            reply.usage.inputTokens,
            reply.usage.outputTokens,
          ),
        },
      );
      // Switched off while it ran: the answer is not used.
      const off = (await this.settings.mode(agentId)) === 'OFF';
      if (reply.status !== 'ok' || !reply.text || off) {
        await finish('FAILED', off ? 'SWITCHED_OFF' : (reply.error ?? 'EMPTY'));
        if (!off) this.failed(breakerKey);
        return null;
      }
      await finish('OK', null);
      this.breaker.delete(breakerKey);
      return { runId: run.id, text: reply.text, results: live.results };
    } catch (e) {
      // Nobody answered the phone: no model can have been called, so nothing was spent.
      const refused =
        !sent &&
        ['ECONNREFUSED', 'ENOTFOUND'].includes(
          (e as { cause?: { code?: string } }).cause?.code ?? '',
        );
      await this.ledger.settle(
        usageId,
        refused ? { inputTokens: 0, outputTokens: 0, costMicroUsd: 0 } : null,
      );
      await finish('FAILED', refused ? 'HUB_UNREACHABLE' : 'HUB_FAILED');
      this.failed(breakerKey);
      this.logger.warn(
        `AI run ${run.id} failed: ${e instanceof Error ? e.name : 'error'}`,
      );
      return null;
    }
  }

  private failed(key: string) {
    const b = this.breaker.get(key) ?? { fails: 0, until: 0 };
    b.fails += 1;
    if (b.fails >= BREAKER_FAILS) {
      b.until = Date.now() + BREAKER_MS;
      b.fails = 0;
    }
    this.breaker.set(key, b);
  }

  async outcome(runId: string, outcome: string): Promise<void> {
    await this.prisma.aiRun
      .update({
        where: { id: runId },
        data: { outcome: outcome.slice(0, 40) },
      })
      .catch(() => undefined);
  }

  /** One tool call from the hub. The permit says which run; everything else comes from the backend's memory. */
  async tool(
    authorization: string | undefined,
    name: string,
    body: unknown,
  ): Promise<{ ok: true; data: unknown } | { ok: false; code: string }> {
    const permit = this.permits.read(authorization);
    if (!permit || !aiFlag('AI_HUB_ENABLED'))
      throw aiFail('NOT_ALLOWED', 'Not allowed.', HttpStatus.UNAUTHORIZED);
    const run = this.live.get(permit.runId);
    if (!run || run.agent.id !== permit.agentId || Date.now() > run.until)
      throw aiFail('NOT_ALLOWED', 'Not allowed.', HttpStatus.UNAUTHORIZED);

    const seq = ++run.calls;
    if (seq > run.agent.maxToolCalls + 5)
      throw aiFail('TOO_MANY', 'Too many calls.', HttpStatus.TOO_MANY_REQUESTS);
    const started = Date.now();
    const done = async (result: string) => {
      await this.prisma.aiToolCall.create({
        data: {
          runId: permit.runId,
          seq,
          tool: name.slice(0, 60),
          result,
          inputHash: createHash('sha256')
            .update(JSON.stringify(body ?? null))
            .digest('hex'),
          durationMs: Date.now() - started,
        },
      });
    };
    const refuse = async (code: string) => {
      await done(code);
      return { ok: false as const, code };
    };

    const tool = this.tools.get(name);
    if (
      !tool ||
      !run.agent.tools.includes(name) ||
      !permit.tools.includes(name)
    )
      return refuse('NOT_ALLOWED');
    if (seq > run.agent.maxToolCalls) return refuse('TOO_MANY');
    if ((await this.settings.mode(run.agent.id)) === 'OFF')
      return refuse('SWITCHED_OFF');
    const input = tool.input.safeParse(body);
    if (!input.success) return refuse('BAD_INPUT');
    let timer: NodeJS.Timeout | undefined;
    try {
      const out = await Promise.race([
        tool.run(input.data, {
          runId: permit.runId,
          actor: run.actor,
          fixed: run.fixed,
        }),
        new Promise<never>((_, reject) => {
          timer = setTimeout(
            () => reject(new AiToolRefusal('TRY_LATER')),
            TOOL_TIMEOUT_MS,
          );
        }),
      ]);
      if (Buffer.byteLength(JSON.stringify(out.forModel)) > MAX_TOOL_BYTES)
        return await refuse('TOO_LARGE');
      run.results.push(out.full);
      await done('OK');
      return { ok: true, data: out.forModel };
    } catch (e) {
      if (!(e instanceof AiToolRefusal))
        this.logger.error(
          `Tool ${name} failed`,
          e instanceof Error ? e.stack : undefined,
        );
      return refuse(e instanceof AiToolRefusal ? e.code : 'TRY_LATER');
    } finally {
      clearTimeout(timer);
    }
  }
}
