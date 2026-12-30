import { publicKeyFrom } from './security/permit.js';

export interface HubConfig {
  port: number;
  publicKey: string;
  /** The backend's address including /api/v1. The only place tools can call. */
  backendUrl: string;
  localModelUrl: string | null;
}

/** Loopback, private ranges and Railway's private network only. */
export function isPrivateUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (!['http:', 'https:'].includes(u.protocol) || u.username || u.password) return false;
  const h = u.hostname.replace(/^\[|\]$/g, '').toLowerCase();
  return (
    ['localhost', '::1'].includes(h) ||
    /^(127|10)\.\d+\.\d+\.\d+$/.test(h) ||
    /^192\.168\.\d+\.\d+$/.test(h) ||
    /^172\.(1[6-9]|2\d|3[01])\.\d+\.\d+$/.test(h) ||
    h.endsWith('.railway.internal')
  );
}

export function readConfig(env: NodeJS.ProcessEnv = process.env): HubConfig {
  // The hub must never be able to reach business data by itself.
  if (env.DATABASE_URL) throw new Error('The AI Hub must not have DATABASE_URL');
  const backendUrl = env.FASTQUE_BACKEND_URL?.trim().replace(/\/+$/, '') ?? '';
  if (!isPrivateUrl(backendUrl)) throw new Error('FASTQUE_BACKEND_URL must be a private address');
  const local = env.AI_HUB_LOCAL_BASE_URL?.trim() || null;
  if (local && !isPrivateUrl(local)) throw new Error('AI_HUB_LOCAL_BASE_URL must be a private address');
  return {
    port: Number(env.PORT ?? 4111),
    publicKey: publicKeyFrom(env.AI_PERMIT_PUBLIC_KEY),
    backendUrl,
    localModelUrl: local,
  };
}
