import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

const root = new URL('..', import.meta.url).pathname.replace(/^\/([A-Z]:)/, '$1');
const lock = JSON.parse(readFileSync(join(root, 'package-lock.json'), 'utf8')) as { packages: Record<string, { version?: string; license?: string; dev?: boolean }> };
const source = (dir: string): string => readdirSync(dir, { withFileTypes: true }).map((d) => (d.isDirectory() ? source(join(dir, d.name)) : readFileSync(join(dir, d.name), 'utf8'))).join('\n');

describe('licences', () => {
  it('every package that ships has a permissive licence', () => {
    const ok = /^\(?(MIT|ISC|Apache-2\.0|BSD-[23]-Clause|0BSD|BlueOak-1\.0\.0|CC0-1\.0|Unlicense|AFL-2\.1 OR BSD-3-Clause)\)?$/;
    const bad = Object.entries(lock.packages).filter(([p, v]) => p && !v.dev && !ok.test(v.license ?? '')).map(([p, v]) => `${p} ${v.license}`);
    expect(bad).toEqual([]);
  });
  it('uses no paid Mastra feature, no Mastra server, cloud or gateway', () => {
    const src = source(join(root, 'src'));
    expect(src).not.toMatch(/\/ee\b|rbac|\bfga\b|MASTRA_LICENSE|agent-builder|@mastra\/(server|deployer|cloud|editor|auth)|gateway-api|mastra\.cloud/i);
  });
  it('pins exact versions', () => {
    const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
    for (const v of Object.values({ ...pkg.dependencies, ...pkg.devDependencies })) expect(v).toMatch(/^\d+\.\d+\.\d+$/);
  });
});
