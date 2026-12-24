import { nativeScreenFor, type NativeScreen } from './site-routes';

/**
 * The app's own guest and customer screens ("time first"), by the website address they stand for. Every
 * other address stays the website's page (site/SitePage.tsx). Adding `view=site` to an address asks for
 * the website's page on purpose: search with every filter, the map and the comparison, or a salon's videos.
 */
export type SalonAddress = { countryCode: string; citySlug: string; salonSlug: string };
export type TimeParams = {
  TimeHome: undefined;
  TimeExplore: { service?: string; popularService?: string; shopName?: string; city?: string; countryCode?: string; style?: string; when?: 'now' | 'later' } | undefined;
  TimeSalon: SalonAddress & { offer?: string; style?: string };
  TimeJoin: SalonAddress & { serviceIds?: string[] };
  TimeBook: SalonAddress & { serviceIds?: string[]; staffId?: string; offer?: string; style?: string; date?: string; slot?: string };
  TimeTurn: { salonId?: string; entryId?: string } | undefined;
  TimeMenu: undefined;
  TimeNews: undefined;
  TimeVisits: undefined;
  TimeVisit: { id: string };
  TimeStyles: undefined;
  /** One look of the gallery on the customer's photo; without it, the looks that suit their face. */
  TimeTry: { look?: string } | undefined;
  TimeLooks: undefined;
};
export type TimeScreen = keyof TimeParams;
export type AppScreen = { [K in TimeScreen]: { name: K; params: TimeParams[K] } }[TimeScreen] | { name: NativeScreen; params: undefined };

const part = (v: string): string => { try { return decodeURIComponent(v); } catch { return v; } };
const list = (v: string | undefined): string[] | undefined => { const ids = v?.split(',').map((id) => id.trim()).filter(Boolean); return ids?.length ? ids : undefined; };
const SEARCH = new Set(['service', 'popularService', 'shopName', 'city', 'countryCode', 'style', 'when']);

function read(href: string): { path: string; q: Record<string, string> } {
  const [path, query = ''] = href.split('#')[0].split('?');
  const q: Record<string, string> = {};
  for (const pair of query.split('&').filter(Boolean)) { const at = pair.indexOf('='); if (at > 0) q[part(pair.slice(0, at))] = part(pair.slice(at + 1).replace(/\+/g, ' ')); }
  return { path: path.length > 1 ? path.replace(/\/+$/, '') : path, q };
}

export function appScreenFor(href: string, signedIn: boolean): AppScreen | null {
  const { path, q } = read(href);
  if (q.view === 'site') return null;
  const own = nativeScreenFor(path, signedIn);
  if (own) return { name: own, params: undefined };
  if (path === '/') return href.includes('#') ? null : { name: 'TimeHome', params: undefined };
  // Right after signing in these are asked for a moment before the app knows about it: each screen looks itself.
  if (path === '/account') return { name: 'TimeHome', params: undefined };
  if (path === '/account/live-queue') return { name: 'TimeTurn', params: q.salon ? { salonId: q.salon } : undefined };
  // Two addresses the website does not have.
  if (path === '/account/menu') return { name: 'TimeMenu', params: undefined };
  if (path === '/account/notifications') return { name: 'TimeNews', params: undefined };
  if (path === '/account/bookings') {
    // A message names its booking after a '#', as on the website.
    const id = q.visit || /#booking-([\w-]+)$/.exec(href)?.[1];
    return id ? { name: 'TimeVisit', params: { id } } : { name: 'TimeVisits', params: undefined };
  }
  if (path === '/style-gallery') return q.look ? { name: 'TimeTry', params: { look: q.look } } : { name: 'TimeStyles', params: undefined };
  if (path === '/style-advisor') return { name: 'TimeTry', params: undefined };
  if (path === '/account/style-gallery') return { name: 'TimeLooks', params: undefined };
  if (path === '/search' || path === '/account/discover') {
    return Object.keys(q).every((k) => SEARCH.has(k)) ? { name: 'TimeExplore', params: { ...q, when: q.when === 'later' ? 'later' : 'now' } } : null;
  }
  const [, first, second, third, more] = path.split('/');
  if ((first === 'queue' || first === 'book') && second && !third && q.city && q.country) {
    const salon = { countryCode: q.country, citySlug: q.city, salonSlug: part(second) };
    return first === 'queue'
      ? { name: 'TimeJoin', params: { ...salon, serviceIds: list(q.serviceId) } }
      : { name: 'TimeBook', params: { ...salon, serviceIds: list(q.serviceId), staffId: q.staffId, offer: q.offer, style: q.style, date: q.date, slot: q.slot } };
  }
  if (/^[a-z]{2}$/i.test(first ?? '') && second && third && !more && third !== 'areas' && third !== 'services') {
    return { name: 'TimeSalon', params: { countryCode: first, citySlug: part(second), salonSlug: part(third), offer: q.offer, style: q.style } };
  }
  return null;
}

// ---------- the bar at the bottom ----------
export type Tab = 'home' | 'explore' | 'visits' | 'styles' | 'you';
export const tabHref = (tab: Tab, signedIn: boolean): string => {
  switch (tab) {
    case 'explore': return signedIn ? '/account/discover' : '/search';
    case 'visits': return '/account/bookings';
    case 'styles': return '/style-gallery';
    case 'you': return signedIn ? '/account/menu' : '/login';
    default: return signedIn ? '/account' : '/';
  }
};
/** Which tab a website page belongs to; null: the page has no bar (a sign-in form, a shop's own pages, …). */
export function tabFor(href: string, signedIn: boolean): Tab | null {
  const { path } = read(href);
  if (/^\/(style-gallery|style-advisor)(\/|$)/.test(path)) return 'styles';
  if (!signedIn) return path === '/login' ? 'you' : path === '/offers' || path === '/search' ? 'explore' : null;
  if (path === '/account/bookings') return 'visits';
  if (path === '/account/style-gallery') return 'styles';
  if (path === '/account/discover' || path === '/account/services' || path === '/account/favorites' || path === '/offers' || path === '/search') return 'explore';
  return path.startsWith('/account/') ? 'you' : null;
}
