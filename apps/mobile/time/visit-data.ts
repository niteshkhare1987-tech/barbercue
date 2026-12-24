import {
  BOOKING_PATHS, formatZonedCalendarDate, formatZonedDateTime, isBookingSlotInFuture, isCustomerBookingActionable, isCustomerBookingPastUnfinished, isCustomerBookingUpcoming, presetRange, zonedDateKey, addZonedCalendarDays,
  type BookingDetailDto, type CustomerQueueHistoryItemDto, type DateRangePreset, type PaginatedResult,
} from '@barbercue/shared';
import { apiFetch } from '../lib/api';
import type { Say } from './say';

export type Show = 'all' | 'done' | 'cancelled';
export type Order = 'newest' | 'oldest' | 'dear' | 'cheap';
export interface Narrow { range: DateRangePreset | null; salonId: string | null; service: string | null; order: Order }
export const ALL: Narrow = { range: null, salonId: null, service: null, order: 'newest' };
export const narrowed = (n: Narrow): number => [n.range, n.salonId, n.service, n.order !== 'newest'].filter(Boolean).length;

const MINE = `${BOOKING_PATHS.bookings}/${BOOKING_PATHS.mine}`;
const yesterday = (): Date => { const d = new Date(); d.setDate(d.getDate() - 1); return d; };
const STATUS: Record<Show, string | null> = { all: null, done: 'COMPLETED', cancelled: 'CANCELLED,NO_SHOW,EXPIRED' };

/** Everything still ahead, soonest first (read from yesterday on: the salon's day may be another than the phone's). */
export async function visitsAhead(): Promise<BookingDetailDto[]> {
  const out: BookingDetailDto[] = [];
  let cursor: string | null = null;
  for (let page = 0; page < 5; page++) {
    const r: PaginatedResult<BookingDetailDto> = await apiFetch(`${MINE}?status=CONFIRMED,PENDING_PAYMENT&from=${presetRange('today', yesterday()).from}&sort=oldest${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
    out.push(...r.items);
    cursor = r.nextCursor;
    if (!cursor) break;
  }
  return out.filter((b) => isCustomerBookingUpcoming(b));
}

export function visitsBefore(show: Show, n: Narrow, cursor?: string): Promise<PaginatedResult<BookingDetailDto>> {
  const range = n.range ? presetRange(n.range) : null;
  const q = [
    STATUS[show] && `status=${STATUS[show]}`, range && `from=${range.from}&to=${range.to}`, n.salonId && `salonId=${n.salonId}`,
    `sort=${n.order === 'oldest' ? 'oldest' : 'newest'}`, cursor && `cursor=${encodeURIComponent(cursor)}`,
  ].filter(Boolean).join('&');
  return apiFetch<PaginatedResult<BookingDetailDto>>(`${MINE}?${q}`);
}

/** One line of the past: a booked visit or one from the live line. */
export type Past = { kind: 'booked'; at: string; key: string; booking: BookingDetailDto } | { kind: 'line'; at: string; key: string; visit: CustomerQueueHistoryItemDto };
const CLOSED = ['COMPLETED', 'CANCELLED', 'NO_SHOW', 'EXPIRED'];
const namesOf = (b: BookingDetailDto): string[] => (b.services.length ? b.services.map((s) => s.name) : [b.serviceName]);
export const serviceNames = (list: readonly BookingDetailDto[]): string[] => [...new Set(list.flatMap(namesOf))].sort();

/**
 * Both kinds of visit in one time line. Booked visits come page by page: while there are more of them,
 * visits from the line that lie beyond the last page are held back, so nothing appears out of order.
 */
export function pastOf(bookings: readonly BookingDetailDto[], line: readonly CustomerQueueHistoryItemDto[], show: Show, n: Narrow, more: boolean): Past[] {
  const booked = bookings.filter((b) => !isCustomerBookingUpcoming(b) && (!n.service || namesOf(b).includes(n.service)));
  const range = n.range ? presetRange(n.range) : null;
  const edge = more && bookings.length ? bookings[bookings.length - 1].slotStart : null;
  const old = n.order === 'oldest';
  const walked = line.filter((v) => {
    const day = zonedDateKey(v.joinedAt, v.salonTimezone);
    return CLOSED.includes(v.status) && (show === 'all' || (show === 'done') === (v.status === 'COMPLETED'))
      && (!n.salonId || v.salonId === n.salonId) && (!n.service || (v.serviceName ?? '').includes(n.service)) && (!range || (day >= range.from && day <= range.to))
      && (!edge || (old ? v.joinedAt <= edge : v.joinedAt >= edge));
  });
  // The line does not say what was paid: sorted by price, only booked visits can be shown.
  if (n.order === 'dear' || n.order === 'cheap') {
    const way = n.order === 'dear' ? -1 : 1;
    return [...booked].sort((a, b) => way * (a.payableAmount - b.payableAmount)).map((booking) => ({ kind: 'booked', at: booking.slotStart, key: booking.id, booking }));
  }
  const all: Past[] = [
    ...booked.map((booking): Past => ({ kind: 'booked', at: booking.slotStart, key: booking.id, booking })),
    ...walked.map((visit): Past => ({ kind: 'line', at: visit.joinedAt, key: visit.id, visit })),
  ];
  return all.sort((a, b) => (old ? 1 : -1) * (Date.parse(a.at) - Date.parse(b.at)));
}

/** The words for how a visit ended. A past booking the salon never closed is never called confirmed. */
export function endOf(status: string, say: Say, booking?: BookingDetailDto): { text: string; tone: 'go' | 'warn' | 'mut' } {
  if (booking && isCustomerBookingPastUnfinished(booking)) return { text: say('Time passed, not marked done', 'समय निकल गया, पूरा दर्ज नहीं हुआ'), tone: 'mut' };
  switch (status) {
    case 'CONFIRMED': return { text: say('Confirmed', 'पक्की'), tone: 'go' };
    case 'PENDING_PAYMENT': return { text: say('Payment pending', 'पेमेंट बाकी'), tone: 'warn' };
    case 'COMPLETED': return { text: say('Done', 'पूरी हुई'), tone: 'go' };
    case 'NO_SHOW': return { text: say('Missed', 'छूट गई'), tone: 'warn' };
    case 'EXPIRED': return { text: say('Expired', 'समय निकल गया'), tone: 'mut' };
    default: return { text: say('Cancelled', 'रद्द हुई'), tone: 'mut' };
  }
}

/** "Today", "Tomorrow" or "Sat, 28 Dec" on the salon's own calendar. */
export function dayText(iso: string, zone: string | null | undefined, say: Say, locale: string): string {
  const day = zonedDateKey(iso, zone);
  const today = zonedDateKey(new Date().toISOString(), zone);
  if (day === today) return say('Today', 'आज');
  if (day === addZonedCalendarDays(today, 1)) return say('Tomorrow', 'कल');
  return formatZonedCalendarDate(day, locale, { weekday: 'short', day: 'numeric', month: 'short', ...(day.slice(0, 4) === today.slice(0, 4) ? {} : { year: 'numeric' }) });
}
export const dayAndMonth = (iso: string, zone: string | null | undefined, locale: string): [string, string] => [formatZonedDateTime(iso, zone, locale, { day: 'numeric' }), formatZonedDateTime(iso, zone, locale, { month: 'short' })];

/** "in 2 h 10 min": how long until the chair. */
export function untilText(iso: string, say: Say, now = Date.now()): string {
  const minutes = Math.max(0, Math.round((Date.parse(iso) - now) / 60_000));
  if (minutes < 60) return say(`in ${minutes} min`, `${minutes} मिनट में`);
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return minutes % 60 && hours < 10 ? say(`in ${hours} h ${minutes % 60} min`, `${hours} घंटे ${minutes % 60} मिनट में`) : say(`in ${hours} h`, `${hours} घंटे में`);
  const days = Math.round(hours / 24);
  return days === 1 ? say('in 1 day', '1 दिन में') : say(`in ${days} days`, `${days} दिन में`);
}

/** The server opens check-in this long before the time and decides itself; here it only shows the button. */
const CHECK_IN_MINUTES = 15;
export const canCheckIn = (b: BookingDetailDto): boolean => b.status === 'CONFIRMED' && isBookingSlotInFuture(b.slotStart) && Date.parse(b.slotStart) - Date.now() <= CHECK_IN_MINUTES * 60_000;
export const canChange = (b: BookingDetailDto): boolean => ['CONFIRMED', 'PENDING_PAYMENT'].includes(b.status) && isCustomerBookingActionable(b);
export const shortId = (id: string): string => id.replace(/-/g, '').slice(0, 8).toUpperCase();
export const servicesText = (b: BookingDetailDto): string => namesOf(b).join(', ');
