import { useCallback, useEffect, useRef, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  DISCOVERY_PATHS, FAVORITES_PATHS, QUEUE_ENTRIES_PATH, Role, formatMoney, haversineDistanceKm, withViewerDistance,
  type PaginatedResult, type QueueEntryDetailDto, type SalonListItemDto, type SalonTypeFilter,
} from '@barbercue/shared';
import { ApiError, apiFetch } from '../lib/api';
import { useAuth } from '../lib/auth-context';
import { DEFAULT_DISCOVERY_FILTERS, buildDiscoveryQuery } from '../lib/discovery-search';
import { resolveHomeLocation } from '../lib/home-location';
import { cityQueryParams, locationChoiceLabel, useLocationChoice, type LocationChoice } from '../lib/location-choice';
import { appendCityMatchesToNearby, buildCityFallbackQuery, findCityForDeviceLocation, getViewerCoordinatesIfAllowed } from '../lib/nearby-city-fallback';
import { getItem, setItem } from '../lib/secure-storage';
import { ACTIVE_QUEUE_STATUSES } from '../lib/use-queue-ticket';
import { soonestFirst } from './moment';

export type Coords = { lat: number; lng: number };
export type Load<T> = { state: 'loading' } | { state: 'error'; message: string | null } | { state: 'ready'; data: T };
const said = (e: unknown): string | null => (e instanceof ApiError ? e.message : null);

// ---------- where ----------
/** The place that was chosen, or the phone's own when it may already be read. Nobody is asked here. */
export function usePlace(): { place: LocationChoice | null; label: string | null; known: boolean } {
  const chosen = useLocationChoice();
  const [own, setOwn] = useState<LocationChoice | null>(null);
  const [known, setKnown] = useState(false);
  useEffect(() => {
    let gone = false;
    resolveHomeLocation(false)
      .then((r) => { if (!gone && r) setOwn({ kind: 'gps', label: r.label, coords: r.coords }); })
      .catch(() => undefined)
      .finally(() => { if (!gone) setKnown(true); });
    return () => { gone = true; };
  }, []);
  const place = chosen ?? own;
  return { place, label: locationChoiceLabel(place), known: known || Boolean(chosen) };
}

// ---------- salons, soonest chair first ----------
export interface Wish {
  /** One of the ten popular services, or any words the customer typed. */
  popular?: string | null;
  text?: string | null;
  shopName?: string | null;
  salonType?: SalonTypeFilter | null;
  priceMax?: number | null;
  minRating?: number | null;
  offersOnly?: boolean;
}
const LIMIT = 50;

export async function findSalons(wish: Wish, place: LocationChoice | null): Promise<SalonListItemDto[]> {
  const coords = place?.kind === 'gps' ? place.coords : null;
  const viewer = coords ? null : await getViewerCoordinatesIfAllowed();
  const built = buildDiscoveryQuery({
    text: wish.text ?? '', coords, viewer, favoriteIds: null, city: cityQueryParams(place),
    filters: { ...DEFAULT_DISCOVERY_FILTERS, shopName: wish.shopName ?? null, popularService: wish.popular ?? null, salonType: wish.salonType ?? null, priceMax: wish.priceMax ?? null, minRating: wish.minRating ?? null },
  });
  if (built.kind !== 'search') return [];
  const query = `${built.query}&sort=wait&limit=${LIMIT}${wish.offersOnly ? '&offersOnly=true' : ''}`;
  const search = async (q: string) => (await apiFetch<PaginatedResult<SalonListItemDto>>(`${DISCOVERY_PATHS.salons}?${q}`)).items;
  let found = withViewerDistance(await search(query), viewer);
  if (coords) {
    // Salons without a point on the map have no distance: those of the same city are added.
    const city = await findCityForDeviceLocation(coords).catch(() => null);
    if (city) found = appendCityMatchesToNearby(found, await search(buildCityFallbackQuery(query, city)).catch(() => []), coords);
  }
  return soonestFirst(found);
}

/** Asks again whenever the wish, the place or the screen's focus changes; an older answer never wins. */
export function useSalons(wish: Wish, place: LocationChoice | null, ready: boolean) {
  const [list, setList] = useState<Load<SalonListItemDto[]>>({ state: 'loading' });
  const [refreshing, setRefreshing] = useState(false);
  const turn = useRef(0);
  const shown = useRef('');
  const key = JSON.stringify([wish, place]);
  const load = useCallback(async () => {
    const mine = ++turn.current;
    const [w, p] = JSON.parse(key) as [Wish, LocationChoice | null];
    if (shown.current !== key) setList({ state: 'loading' });
    try {
      const data = await findSalons(w, p);
      if (mine === turn.current) { shown.current = key; setList({ state: 'ready', data }); }
    } catch (e) {
      // A list that is already on the screen stays when only the refresh failed.
      if (mine === turn.current && shown.current !== key) setList({ state: 'error', message: said(e) });
    }
  }, [key]);
  useFocusEffect(useCallback(() => {
    if (!ready) return undefined;
    void load();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, 60_000);
    return () => { clearInterval(timer); turn.current++; };
  }, [load, ready]));
  const refresh = useCallback(() => { setRefreshing(true); void load().finally(() => setRefreshing(false)); }, [load]);
  return { list, refresh, refreshing };
}

export const salonHref = (s: Pick<SalonListItemDto, 'countryCode' | 'citySlug' | 'slug'>): string => `/${s.countryCode.toLowerCase()}/${s.citySlug}/${encodeURIComponent(s.slug)}`;
export const flowHref = (flow: 'book' | 'queue', s: Pick<SalonListItemDto, 'countryCode' | 'citySlug' | 'slug'>, more: Record<string, string | null | undefined> = {}): string => {
  const rest = Object.entries(more).flatMap(([k, v]) => (v ? [`&${k}=${encodeURIComponent(v)}`] : [])).join('');
  return `/${flow}/${encodeURIComponent(s.slug)}?city=${encodeURIComponent(s.citySlug)}&country=${encodeURIComponent(s.countryCode)}${rest}`;
};
/** "₹120", and "₹99.50" rather than "₹99.5". */
export const money = (amount: number, s: { currency: string | null; countryCode?: string | null }): string => formatMoney(amount, s.currency, s.countryCode).replace(/[.]\d(?!\d)/, (part) => `${part}0`);
/** The price for what was asked for, with the shop's offer taken off; else the salon's lowest price. */
export function priceOf(s: SalonListItemDto): { amount: number; exact: boolean } | null {
  if (s.selectedService) {
    const offer = s.serviceOffers?.find((o) => o.serviceId === s.selectedService!.id);
    return { amount: offer?.offerPrice ?? s.selectedService.price, exact: true };
  }
  return s.priceMin === null ? null : { amount: s.priceMin, exact: false };
}

// ---------- the ticket in a live line ----------
const LAST = 'fastque_guest_queue_last';
export const guestTicketKey = (salonId: string): string => `fastque_guest_queue_${salonId}`;
export interface Ticket { entry: QueueEntryDetailDto; token: string | null }

/** Kept on this phone only: the token is what lets a guest see and leave their own place. */
export async function keepGuestTicket(salonId: string, id: string, token: string): Promise<void> {
  await setItem(guestTicketKey(salonId), JSON.stringify({ id, token }));
  await setItem(LAST, salonId);
}
export async function guestTicket(salonId?: string | null): Promise<Ticket | null> {
  const at = salonId ?? (await getItem(LAST));
  const saved = at ? await getItem(guestTicketKey(at)) : null;
  if (!saved) return null;
  const { id, token } = JSON.parse(saved) as { id?: string; token?: string };
  if (!id || !token) return null;
  const entry = await apiFetch<QueueEntryDetailDto>(`${QUEUE_ENTRIES_PATH}/${id}/guest-status`, { headers: { 'X-Queue-Guest-Token': token } });
  return entry.salonId === at ? { entry, token } : null;
}
const myTicket = async (): Promise<Ticket | null> => { const entry = await apiFetch<QueueEntryDetailDto | null>(`${QUEUE_ENTRIES_PATH}/mine/active`); return entry ? { entry, token: null } : null; };

/** The customer's own ticket, read again whenever the screen comes back and every 30 seconds while it is open. */
export function useTicket(salonId?: string | null) {
  const { status } = useAuth();
  const signedIn = status === 'authenticated';
  const [ticket, setTicket] = useState<Ticket | null>(null);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const token = ticket?.token ?? null;
  const load = useCallback(async () => {
    try {
      const next = signedIn ? (await myTicket()) : await guestTicket(salonId);
      setTicket((now) => next ?? (now && !ACTIVE_QUEUE_STATUSES.has(now.entry.status) ? now : null));
      setFailed(false);
    } catch (e) {
      // An expired guest ticket is simply gone; no connection is something else.
      if (e instanceof ApiError && e.status >= 400 && e.status < 500) setTicket(null); else setFailed(true);
    } finally { setLoaded(true); }
  }, [signedIn, salonId]);
  useFocusEffect(useCallback(() => {
    void load();
    const timer = setInterval(() => { if (AppState.currentState === 'active') void load(); }, 30_000);
    return () => clearInterval(timer);
  }, [load]));
  const change = useCallback((entry: QueueEntryDetailDto | null) => setTicket(entry ? { entry, token } : null), [token]);
  return { ticket, loaded, failed, change, reload: load };
}
export const inLine = (t: Ticket | null): t is Ticket => Boolean(t && ACTIVE_QUEUE_STATUSES.has(t.entry.status));

/** Name, address and place on the map of one salon: a ticket itself only carries its id. */
const seen = new Map<string, SalonListItemDto>();
export function useSalonById(id: string | null | undefined): SalonListItemDto | null {
  const [salon, setSalon] = useState<SalonListItemDto | null>(id ? seen.get(id) ?? null : null);
  useEffect(() => {
    if (!id) { setSalon(null); return undefined; }
    const known = seen.get(id);
    if (known) { setSalon(known); return undefined; }
    let gone = false;
    setSalon(null);
    apiFetch<PaginatedResult<SalonListItemDto>>(`${DISCOVERY_PATHS.salons}?ids=${id}`)
      .then((r) => { const one = r.items.find((s) => s.id === id); if (one) seen.set(id, one); if (!gone) setSalon(one ?? null); })
      .catch(() => undefined);
    return () => { gone = true; };
  }, [id]);
  return salon;
}

/** Kilometres from here to the salon, only when the phone may be read already and the salon is on the map. */
export function useKmTo(salon: { lat: number | null; lng: number | null } | null): number | null {
  const [km, setKm] = useState<number | null>(null);
  const lat = salon?.lat ?? null;
  const lng = salon?.lng ?? null;
  useFocusEffect(useCallback(() => {
    if (lat === null || lng === null) { setKm(null); return undefined; }
    let gone = false;
    const look = () => { void getViewerCoordinatesIfAllowed().then((me) => { if (!gone) setKm(me ? haversineDistanceKm(me.lat, me.lng, lat, lng) : null); }); };
    look();
    const timer = setInterval(() => { if (AppState.currentState === 'active') look(); }, 60_000);
    return () => { gone = true; clearInterval(timer); };
  }, [lat, lng]));
  return km;
}

// ---------- saved salons ----------
export function useSaved(salonId: string | undefined) {
  const { status, user } = useAuth();
  const allowed = status === 'authenticated' && Boolean(user?.roles?.includes(Role.CUSTOMER));
  const [saved, setSaved] = useState(false);
  useEffect(() => {
    if (!allowed || !salonId) { setSaved(false); return undefined; }
    let gone = false;
    apiFetch<{ salonIds: string[] }>(`${FAVORITES_PATHS.favorites}/${FAVORITES_PATHS.ids}`)
      .then((r) => { if (!gone) setSaved(r.salonIds.includes(salonId)); })
      .catch(() => undefined);
    return () => { gone = true; };
  }, [allowed, salonId]);
  const toggle = useCallback(async () => {
    if (!allowed || !salonId) return false;
    const next = !saved;
    setSaved(next);
    try { await apiFetch(`${FAVORITES_PATHS.favorites}/${salonId}`, { method: next ? 'POST' : 'DELETE' }); return true; } catch { setSaved(!next); return false; }
  }, [allowed, salonId, saved]);
  return { saved, allowed, toggle };
}
