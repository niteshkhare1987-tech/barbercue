import { useCallback, useEffect, useMemo, useState } from 'react';
import { AppState } from 'react-native';
import { useFocusEffect } from '@react-navigation/native';
import {
  DISCOVERY_PATHS, SALON_BOOKING_INFO_PATHS, SALON_QUEUE_PATHS, addZonedCalendarDays, bestVisitOffer, visitOffersAt, zonedDateKey, zonedDateToDayOfWeek,
  type AvailabilitySlotDto, type QueueStatusDto, type SalonProfileDto, type ServiceDto, type StaffOptionDto,
} from '@barbercue/shared';
import { ApiError, apiFetch } from '../lib/api';
import type { SalonAddress } from '../lib/time-routes';
import type { Load } from './data';
import type { Moment } from './moment';
import { minutesOf, momentOf, opensNextOf, timeAt } from './moment';

/** The salon seen last is shown at once while it is read again, so moving from the salon to the line or the booking never waits. */
const kept = new Map<string, SalonProfileDto>();
export function useSalon({ countryCode, citySlug, salonSlug }: SalonAddress) {
  const path = `${DISCOVERY_PATHS.salons}/${countryCode}/${citySlug}/${encodeURIComponent(salonSlug)}`;
  const [salon, setSalon] = useState<Load<SalonProfileDto>>(() => { const s = kept.get(path); return s ? { state: 'ready', data: s } : { state: 'loading' }; });
  const load = useCallback(() => apiFetch<SalonProfileDto>(path)
    .then((data) => { kept.set(path, data); setSalon({ state: 'ready', data }); })
    .catch((e: unknown) => setSalon((now) => (now.state === 'ready' ? now : { state: 'error', message: e instanceof ApiError ? e.message : null }))), [path]);
  useFocusEffect(useCallback(() => { void load(); }, [load]));
  return { salon, load };
}

/** The live line of one salon, every 30 seconds while its screen is open. Undefined until the first answer, null when there was none. */
export function useLine(salonId: string | undefined): QueueStatusDto | null | undefined {
  const [line, setLine] = useState<QueueStatusDto | null | undefined>(undefined);
  useFocusEffect(useCallback(() => {
    if (!salonId) return undefined;
    let gone = false;
    const look = () => { apiFetch<QueueStatusDto>(`${DISCOVERY_PATHS.salons}/${salonId}/queue/${SALON_QUEUE_PATHS.status}`).then((r) => { if (!gone) setLine(r); }).catch(() => { if (!gone) setLine((now) => now ?? null); }); };
    look();
    const timer = setInterval(() => { if (AppState.currentState === 'active') look(); }, 30_000);
    return () => { gone = true; clearInterval(timer); };
  }, [salonId]));
  return line;
}
/** The salon's moment with the numbers of its line. "unknown": open, the wait itself is not known (yet). */
export function liveMoment(salon: SalonProfileDto, line: QueueStatusDto | null | undefined): Moment {
  const m = momentOf({ ...salon, opensNext: salon.opensNext ?? opensNextOf(salon) });
  if (m.kind !== 'book' || salon.queuePaused) return m;
  if (!line) return { kind: 'unknown' };
  return line.estimatedWaitMinutes === null ? m : { kind: 'now', minutes: line.estimatedWaitMinutes, ahead: line.waitingCount };
}
export const todayOf = (salon: Pick<SalonProfileDto, 'operatingHours' | 'salonTimezone'>) => salon.operatingHours.find((h) => h.dayOfWeek === zonedDateToDayOfWeek(zonedDateKey(new Date().toISOString(), salon.salonTimezone))) ?? null;

export const chosenOf = (salon: SalonProfileDto, ids: readonly string[]): ServiceDto[] => ids.flatMap((id) => { const s = salon.services.find((x) => x.id === id); return s ? [s] : []; });
export interface Bill { minutes: number; full: number; total: number; offer: { id: string; title: string; limit: number } | null }
/** What the chosen services take and cost at `when`, with the one shop offer that saves most. The server decides the final price. */
export function billOf(salon: SalonProfileDto, services: readonly ServiceDto[], when: Date | string): Bill {
  const full = services.reduce((n, s) => n + s.price, 0);
  const best = services.length ? bestVisitOffer(visitOffersAt(salon.visitOffers, when, salon.salonTimezone), services) : null;
  return { minutes: services.reduce((n, s) => n + s.durationMinutes, 0), full, total: full - (best?.saving ?? 0), offer: best ? { id: best.offer.id, title: best.offer.title, limit: best.offer.perCustomerLimit } : null };
}

/** Barbers who can do every chosen service. A failure only hides the choice. */
export function useStaff(path: string | null): StaffOptionDto[] {
  const [staff, setStaff] = useState<StaffOptionDto[]>([]);
  useEffect(() => {
    if (!path) { setStaff([]); return undefined; }
    let gone = false;
    apiFetch<StaffOptionDto[]>(path).then((r) => { if (!gone) setStaff(Array.isArray(r) ? r : []); }).catch(() => { if (!gone) setStaff([]); });
    return () => { gone = true; };
  }, [path]);
  return staff;
}

// ---------- days and times ----------
export interface Day { date: string; closed: boolean }
/** Today counts as closed once its hours are over (hours past midnight have a closing time before the opening one). */
export function daysOf(salon: Pick<SalonProfileDto, 'operatingHours' | 'salonTimezone' | 'isClosedForToday'>, count = 30, now = new Date()): Day[] {
  const today = zonedDateKey(now.toISOString(), salon.salonTimezone);
  const minute = minutesOf(timeAt(now.toISOString(), salon.salonTimezone));
  const over = (h: { openTime: string; closeTime: string }): boolean => minutesOf(h.closeTime) > minutesOf(h.openTime) && minute >= minutesOf(h.closeTime);
  return Array.from({ length: count }, (_, i) => {
    const date = addZonedCalendarDays(today, i);
    const hours = salon.operatingHours.find((h) => h.dayOfWeek === zonedDateToDayOfWeek(date));
    return { date, closed: !hours || hours.isClosed || (i === 0 && (salon.isClosedForToday || over(hours))) };
  });
}
export const isFree = (s: AvailabilitySlotDto): boolean => s.available && s.state !== 'OCCUPIED';
export const slotsOn = (salonId: string, serviceIds: readonly string[], date: string, staffId?: string | null): Promise<AvailabilitySlotDto[]> =>
  apiFetch<AvailabilitySlotDto[]>(`${DISCOVERY_PATHS.salons}/${salonId}/booking/${SALON_BOOKING_INFO_PATHS.availability}?serviceIds=${serviceIds.join(',')}&date=${date}${staffId ? `&staffId=${staffId}` : ''}`);

/** The next free time for these services (or the salon's first one) in the next open days. */
export function useNextFree(salon: SalonProfileDto | null, serviceIds: readonly string[]): AvailabilitySlotDto | null | undefined {
  const [free, setFree] = useState<AvailabilitySlotDto | null | undefined>(undefined);
  const ids = (serviceIds.length ? serviceIds : salon?.services.slice(0, 1).map((s) => s.id) ?? []).join(',');
  const id = salon?.id;
  const days = useMemo(() => (salon ? daysOf(salon, 8).filter((d) => !d.closed).slice(0, 4).map((d) => d.date) : []).join(','), [salon]);
  const off = !id || !ids || Boolean(salon?.bookingsPaused);
  useEffect(() => {
    if (off) { setFree(null); return undefined; }
    let gone = false;
    void (async () => {
      for (const date of days.split(',').filter(Boolean)) {
        const slot = (await slotsOn(id!, ids.split(','), date).catch(() => [])).find(isFree);
        if (gone) return;
        if (slot) { setFree(slot); return; }
      }
      if (!gone) setFree(null);
    })();
    return () => { gone = true; };
  }, [off, id, ids, days]);
  return free;
}
