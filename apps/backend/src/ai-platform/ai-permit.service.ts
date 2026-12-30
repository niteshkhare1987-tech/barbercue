import { createPrivateKey, createPublicKey, type KeyObject } from 'crypto';
import { Injectable } from '@nestjs/common';
import { JwtService } from '@nestjs/jwt';

export const AI_PERMIT_ISSUER = 'fastque-backend';
export const AI_PERMIT_AUDIENCE = 'fastque-ai-hub';

/** What the hub is told about a run. No name, phone or role: the backend keeps those. */
export interface AiPermit {
  runId: string;
  agentId: string;
  tools: string[];
}

/**
 * Signs run permits with a private key only the backend has. The hub holds the public key, so it can
 * check a permit but never write one, even if somebody takes the hub over.
 *   AI_PERMIT_PRIVATE_KEY   EC P-256 key as PEM; "\n" may be written for line breaks
 */
@Injectable()
export class AiPermitService {
  private readonly jwt = new JwtService({});

  private key(): KeyObject | null {
    const raw = process.env.AI_PERMIT_PRIVATE_KEY?.trim();
    if (!raw) return null;
    try {
      const k = createPrivateKey(raw.replace(/\\n/g, '\n'));
      return k.asymmetricKeyDetails?.namedCurve === 'prime256v1' ? k : null;
    } catch {
      return null;
    }
  }

  configured(): boolean {
    return this.key() !== null;
  }

  issue(p: AiPermit, ttlMs: number): string {
    const key = this.key();
    if (!key) throw new Error('AI_PERMIT_PRIVATE_KEY is missing or not P-256');
    return this.jwt.sign(
      { agentId: p.agentId, tools: p.tools },
      {
        privateKey: key.export({ type: 'pkcs8', format: 'pem' }),
        algorithm: 'ES256',
        issuer: AI_PERMIT_ISSUER,
        audience: AI_PERMIT_AUDIENCE,
        jwtid: p.runId,
        expiresIn: Math.ceil(ttlMs / 1000),
      },
    );
  }

  read(header: string | undefined): AiPermit | null {
    const key = this.key();
    const token = /^Bearer (\S+)$/.exec(header ?? '')?.[1];
    if (!key || !token) return null;
    try {
      const c = this.jwt.verify<{
        jti?: string;
        agentId?: unknown;
        tools?: unknown;
      }>(token, {
        publicKey: createPublicKey(key).export({ type: 'spki', format: 'pem' }),
        algorithms: ['ES256'],
        issuer: AI_PERMIT_ISSUER,
        audience: AI_PERMIT_AUDIENCE,
      });
      if (!c.jti || !Array.isArray(c.tools)) return null;
      return {
        runId: c.jti,
        agentId: String(c.agentId),
        tools: (c.tools as unknown[]).map(String),
      };
    } catch {
      return null;
    }
  }
}
