import { createTool } from '@mastra/core/tools';
import type { z } from 'zod';
import type { Permit } from './security/permit.js';

export const PERMIT = 'permit';
export const BACKEND = 'backendUrl';
const TIMEOUT_MS = 12_000;

/**
 * The only way an agent reaches FastQue. It carries the run's permit; the backend decides who the person
 * is, checks their rights again and runs its own code. Nothing about the person passes through here.
 */
export function backendTool<S extends z.ZodTypeAny>(o: {
  /** Name the model sees (letters, digits, _). */
  id: string;
  /** Name in the backend's tool list and in the permit. */
  name: string;
  description: string;
  inputSchema: S;
}) {
  return createTool({
    id: o.id,
    description: o.description,
    inputSchema: o.inputSchema,
    execute: async (input, ctx) => {
      const permit = ctx.requestContext?.get(PERMIT) as Permit | undefined;
      const url = ctx.requestContext?.get(BACKEND) as string | undefined;
      if (!permit || !url || !permit.tools.includes(o.name)) return { ok: false, code: 'NOT_ALLOWED' };
      const signals = [AbortSignal.timeout(TIMEOUT_MS), ...(ctx.abortSignal ? [ctx.abortSignal] : [])];
      try {
        const res = await fetch(`${url}/internal/ai/tools/${o.name}`, {
          method: 'POST',
          redirect: 'error',
          signal: AbortSignal.any(signals),
          headers: { 'content-type': 'application/json', authorization: `Bearer ${permit.token}` },
          body: JSON.stringify(input),
        });
        if (!res.ok) return { ok: false, code: 'NOT_ALLOWED' };
        return (await res.json()) as unknown;
      } catch {
        return { ok: false, code: 'TRY_LATER' };
      }
    },
  });
}
