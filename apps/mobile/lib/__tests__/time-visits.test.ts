import type { BookingDetailDto, CustomerQueueHistoryItemDto } from '@barbercue/shared';
import { ALL, canChange, canCheckIn, dayText, endOf, narrowed, pastOf, shortId, untilText } from '../../time/visit-data';

jest.mock('../api', () => ({ apiFetch: jest.fn() }));
const say = (en: string) => en;
const hours = (n: number) => new Date(Date.now() + n * 3_600_000).toISOString();
const booking = (id: string, at: number, status = 'COMPLETED', more: Partial<BookingDetailDto> = {}) => ({ id, slotStart: hours(at), slotEnd: hours(at + 1), status, salonId: 's1', serviceName: 'Haircut', services: [], payableAmount: 100, salonTimezone: 'Asia/Kolkata', ...more }) as unknown as BookingDetailDto;
const walk = (id: string, at: number, status = 'COMPLETED') => ({ id, joinedAt: hours(at), status, salonId: 's1', serviceName: 'Beard', salonTimezone: 'Asia/Kolkata' }) as unknown as CustomerQueueHistoryItemDto;
const keys = (list: Array<{ key: string }>) => list.map((p) => p.key);

describe('the line of earlier visits', () => {
  it('mixes booked visits and visits from the live line, newest first, and leaves out what is still ahead', () => {
    const booked = [booking('later', 30, 'CONFIRMED'), booking('b1', -10), booking('b2', -100)];
    expect(keys(pastOf(booked, [walk('w1', -50), walk('now', -1, 'WAITING')], 'all', ALL, false))).toEqual(['b1', 'w1', 'b2']);
    expect(keys(pastOf(booked, [walk('w1', -50)], 'all', { ...ALL, order: 'oldest' }, false))).toEqual(['b2', 'w1', 'b1']);
  });
  it('holds back older visits from the line while more bookings can still be loaded', () => {
    expect(keys(pastOf([booking('b1', -10)], [walk('w1', -5), walk('w2', -50)], 'all', ALL, true))).toEqual(['w1', 'b1']);
  });
  it('keeps to the chosen kind, service and price order', () => {
    const line = [walk('done', -5), walk('gone', -6, 'CANCELLED')];
    expect(keys(pastOf([], line, 'done', ALL, false))).toEqual(['done']);
    expect(keys(pastOf([], line, 'cancelled', ALL, false))).toEqual(['gone']);
    expect(keys(pastOf([booking('b1', -10)], line, 'all', { ...ALL, service: 'Haircut' }, false))).toEqual(['b1']);
    expect(keys(pastOf([booking('a', -10), booking('b', -20, 'COMPLETED', { payableAmount: 900 })], line, 'all', { ...ALL, order: 'dear' }, false))).toEqual(['b', 'a']);
    expect(narrowed({ ...ALL, service: 'x', order: 'dear' })).toBe(2);
  });
});

describe('one visit', () => {
  it('never calls a past, unfinished booking confirmed', () => {
    expect(endOf('CONFIRMED', say, booking('b', 5, 'CONFIRMED')).text).toBe('Confirmed');
    expect(endOf('CONFIRMED', say, booking('b', -5, 'CONFIRMED')).text).toBe('Time passed, not marked done');
  });
  it('lets the customer check in a quarter of an hour early, and change only what is ahead', () => {
    expect(canCheckIn(booking('b', 0.2, 'CONFIRMED'))).toBe(true);
    expect(canCheckIn(booking('b', 0.5, 'CONFIRMED'))).toBe(false);
    expect(canChange(booking('b', 5, 'CONFIRMED'))).toBe(true);
    expect(canChange(booking('b', -5, 'CONFIRMED'))).toBe(false);
    expect(canChange(booking('b', 5, 'CANCELLED'))).toBe(false);
  });
  it('says the day and the time left in plain words', () => {
    expect(dayText(new Date().toISOString(), 'Asia/Kolkata', say, 'en-IN')).toBe('Today');
    const now = Date.parse('2026-12-25T10:00:00Z');
    expect(untilText('2026-12-25T10:25:00Z', say, now)).toBe('in 25 min');
    expect(untilText('2026-12-25T12:10:00Z', say, now)).toBe('in 2 h 10 min');
    expect(untilText('2026-12-27T10:00:00Z', say, now)).toBe('in 2 days');
    expect(shortId('0a1b2c3d-1111')).toBe('0A1B2C3D');
  });
});
