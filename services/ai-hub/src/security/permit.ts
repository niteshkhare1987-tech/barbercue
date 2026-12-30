import { createPublicKey } from 'node:crypto';
import { verify } from 'hono/jwt';

export interface Permit {
  runId: string;
  agentId: string;
  tools: string[];
  /** Milliseconds since 1970. */
  expiresAt: number;
  token: string;
}

/** The hub holds the public key only: it can check a permit but never write one. */
export async function readPermit(header: string | undefined, publicKeyPem: string): Promise<Permit | null> {
  const token = /^Bearer (\S+)$/.exec(header ?? '')?.[1];
  if (!token) return null;
  try {
    const c = await verify(token, publicKeyPem, {
      alg: 'ES256',
      iss: 'fastque-backend',
      aud: 'fastque-ai-hub',
    });
    if (typeof c.jti !== 'string' || typeof c.agentId !== 'string' || typeof c.exp !== 'number') return null;
    if (!Array.isArray(c.tools) || !c.tools.every((t) => typeof t === 'string')) return null;
    return { runId: c.jti, agentId: c.agentId, tools: c.tools as string[], expiresAt: c.exp * 1000, token };
  } catch {
    return null;
  }
}

export function publicKeyFrom(raw: string | undefined): string {
  const pem = raw?.trim().replace(/\\n/g, '\n');
  if (!pem) throw new Error('AI_PERMIT_PUBLIC_KEY is required');
  if (pem.includes('PRIVATE')) throw new Error('Give the hub the PUBLIC key only');
  const key = createPublicKey(pem);
  if (key.asymmetricKeyDetails?.namedCurve !== 'prime256v1') throw new Error('AI_PERMIT_PUBLIC_KEY must be a P-256 key');
  return key.export({ type: 'spki', format: 'pem' }).toString();
}
