import { addZonedCalendarDays, formatZonedDateTime, zonedDateKey, zonedDateToDayOfWeek, type SalonListItemDto, type SalonProfileDto } from '@barbercue/shared';
import type { Say } from './say';

/** What a salon offers right now, worked out from what the server says. Nothing is guessed. */
export type Moment =
  | { kind: 'now'; minutes: number; ahead: number }
  /** Open, but without a live line: only a time can be booked. */
  | { kind: 'book' }
  | { kind: 'later'; time: string; inDays: number; dayOfWeek: number }
  | { kind: 'closed' }
  | { kind: 'unknown' };

type Known = Pick<SalonListItemDto, 'isClosedForToday' | 'isOpenNow' | 'queuePaused' | 'queueWait' | 'opensNext'>;

export function momentOf(salon: Known): Moment {
  if (salon.isClosedForToday || salon.isOpenNow === false) return salon.opensNext ? { kind: 'later', ...salon.opensNext } : { kind: 'closed' };
  if (salon.isOpenNow !== true) return { kind: 'unknown' };
  if (salon.queuePaused || !salon.queueWait) return { kind: 'book' };
  return { kind: 'now', minutes: salon.queueWait.estimatedWaitMinutes, ahead: salon.queueWait.waitingCount };
}

/** Soonest chair first: the shortest wait, then open by appointment, then whoever opens next. */
export function rank(m: Moment): number {
  switch (m.kind) {
    case 'now': return m.minutes;
    case 'book': return 10_000;
    case 'later': return 20_000 + m.inDays * 1440 + minutesOf(m.time);
    case 'unknown': return 90_000;
    default: return 95_000;
  }
}
export const soonestFirst = <T extends Known & { distanceKm?: number | null }>(list: readonly T[]): T[] =>
  list.map((salon, at) => ({ salon, at, r: rank(momentOf(salon)) })).sort((a, b) => a.r - b.r || (a.salon.distanceKm ?? 1e6) - (b.salon.distanceKm ?? 1e6) || a.at - b.at).map((x) => x.salon);

export const minutesOf = (time: string): number => { const [h, m] = time.split(':').map(Number); return (h || 0) * 60 + (m || 0); };
/** 0 (a chair is free) … 4 (a long wait): picks the colour. */
export const waitStep = (minutes: number): 0 | 1 | 2 | 3 | 4 => (minutes <= 0 ? 0 : minutes <= 10 ? 1 : minutes <= 20 ? 2 : minutes <= 35 ? 3 : 4);

/** "21:00" -> "9 PM", "09:30" -> "9:30 AM"; `full` keeps ":00", for times below each other. */
export function clock(time: string, full = false): string {
  const all = minutesOf(time);
  const h = Math.floor(all / 60) % 24;
  const m = all % 60;
  return `${((h + 11) % 12) + 1}${m || full ? `:${String(m).padStart(2, '0')}` : ''} ${h < 12 ? 'AM' : 'PM'}`;
}

/** "HH:mm" of a moment on the salon's own clock. */
export const timeAt = (iso: string, zone: string | null | undefined): string => formatZonedDateTime(iso, zone, 'en-GB', { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
export const clockAt = (iso: string, zone: string | null | undefined, full = false): string => clock(timeAt(iso, zone), full);

/** The next opening, from the salon's week: its own page does not carry one, the lists do. */
export function opensNextOf(salon: Pick<SalonProfileDto, 'operatingHours' | 'salonTimezone' | 'isClosedForToday'>, now = new Date()): { inDays: number; dayOfWeek: number; time: string } | null {
  const today = zonedDateKey(now.toISOString(), salon.salonTimezone);
  const minute = minutesOf(timeAt(now.toISOString(), salon.salonTimezone));
  for (let inDays = 0; inDays < 8; inDays++) {
    const dayOfWeek = zonedDateToDayOfWeek(addZonedCalendarDays(today, inDays));
    const hours = salon.operatingHours.find((h) => h.dayOfWeek === dayOfWeek);
    if (!hours || hours.isClosed || (inDays === 0 && (salon.isClosedForToday || minutesOf(hours.openTime) <= minute))) continue;
    return { inDays, dayOfWeek, time: hours.openTime };
  }
  return null;
}

const DAYS: ReadonlyArray<readonly [string, string]> = [['Sunday', 'रविवार'], ['Monday', 'सोमवार'], ['Tuesday', 'मंगलवार'], ['Wednesday', 'बुधवार'], ['Thursday', 'गुरुवार'], ['Friday', 'शुक्रवार'], ['Saturday', 'शनिवार']];
export const dayName = (dayOfWeek: number, say: Say): string => { const [en, hi] = DAYS[((dayOfWeek % 7) + 7) % 7]; return say(en, hi); };
export const whenOpens = (m: Extract<Moment, { kind: 'later' }>, say: Say): string => (m.inDays === 0 ? say('today', 'आज') : m.inDays === 1 ? say('tomorrow', 'कल') : dayName(m.dayOfWeek, say));

export const peopleAhead = (n: number, say: Say): string => (n <= 0 ? say('No one ahead', 'आगे कोई नहीं') : n === 1 ? say('1 person ahead', '1 व्यक्ति आगे') : say(`${n} people ahead`, `${n} लोग आगे`));

// ---------- the way to the salon ----------
/** Minutes by road, from the straight line on the map: streets are about a third longer, city traffic about 20 km/h. An estimate, and always shown as one. */
export const travelMinutes = (km: number): number => Math.max(2, Math.round((km * 1.35 * 60) / 20));
/** Farther than this it is not a walk or a short ride: no advice on when to leave. */
export const ADVICE_WITHIN_KM = 25;
/** Minutes until it is time to go, 0 when it is time now. */
export const leaveIn = (waitMinutes: number, km: number): number => Math.max(0, Math.round(waitMinutes - travelMinutes(km)));
