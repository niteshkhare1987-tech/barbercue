import { siteEnv } from './env';

/** The website's address list (generated/routes.js) and what belongs to it. */
type Load = () => { default: unknown };
export interface Route { path: string; page: Load; layouts: Load[]; loading: Load | null }
interface Table { root: Load; notFound: Load; error: Load; pages: Route[] }
// eslint-disable-next-line @typescript-eslint/no-require-imports
export const table = require('./generated/routes') as Table;

const patterns = table.pages.map((route) => {
  const names: string[] = [];
  const text = route.path.replace(/\[([^\]]+)\]/g, (_, name: string) => { names.push(name); return '([^/]+)'; });
  return { route, names, test: new RegExp(`^${text}/?$`) };
});

export interface Match { route: Route; params: Record<string, string> }
export function findRoute(pathname: string): Match | null {
  for (const { route, names, test } of patterns) {
    const m = test.exec(pathname);
    if (m) return { route, params: Object.fromEntries(names.map((name, i) => [name, decodeURIComponent(m[i + 1])])) };
  }
  return null;
}

/** "/search?x=1" for an address on the website, null for any other (tel:, WhatsApp, Google Maps, …). */
export function inside(href: string): string | null {
  if (href.startsWith('/') && !href.startsWith('//')) return href;
  const m = /^https?:\/\/([^/?#]+)([^]*)$/i.exec(href);
  if (!m || !(m[1] === new URL(siteEnv.SITE_URL).host || m[1] === `www.${new URL(siteEnv.SITE_URL).host}`)) return null;
  return m[2].startsWith('/') ? m[2] : `/${m[2]}`;
}
