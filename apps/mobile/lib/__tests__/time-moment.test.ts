import { advice } from '../../time/advice';
import { daysOf } from '../../time/salon-data';
import { clock, leaveIn, momentOf, opensNextOf, peopleAhead, soonestFirst, travelMinutes, waitStep, whenOpens } from '../../time/moment';

const say = (english: string): string => english;
const shut = { isClosedForToday: false, isOpenNow: false, queuePaused: false, queueWait: null, opensNext: null };
const line = (estimatedWaitMinutes: number, waitingCount = 1) => ({ ...shut, isOpenNow: true, queueWait: { estimatedWaitMinutes, waitingCount } }) as never;

describe('what a salon offers right now', () => {
  it('says only what the server knows', () => {
    expect(momentOf(line(12, 3))).toEqual({ kind: 'now', minutes: 12, ahead: 3 });
    expect(momentOf({ ...shut, isOpenNow: true } as never)).toEqual({ kind: 'book' });
    expect(momentOf({ ...(line(12) as object), queuePaused: true } as never)).toEqual({ kind: 'book' });
    expect(momentOf({ ...shut, opensNext: { time: '09:00', inDays: 1, dayOfWeek: 5 } } as never)).toMatchObject({ kind: 'later', time: '09:00', inDays: 1 });
    expect(momentOf(shut as never)).toEqual({ kind: 'closed' });
    expect(momentOf({ ...shut, isOpenNow: null } as never)).toEqual({ kind: 'unknown' });
  });

  it('puts the soonest chair first, and the nearer one when they are equal', () => {
    const a = { id: 'closed', ...shut } as never;
    const b = { id: 'far', ...(line(5) as object), distanceKm: 9 } as never;
    const c = { id: 'near', ...(line(5) as object), distanceKm: 1 } as never;
    const d = { id: 'free', ...(line(0, 0) as object) } as never;
    const e = { id: 'tomorrow', ...shut, opensNext: { time: '09:00', inDays: 1, dayOfWeek: 5 } } as never;
    expect(soonestFirst([a, e, b, c, d] as never[]).map((s) => (s as { id: string }).id)).toEqual(['free', 'near', 'far', 'tomorrow', 'closed']);
  });

  it('writes times the way people say them', () => {
    expect([clock('00:00'), clock('09:30'), clock('12:00'), clock('21:00'), clock('21:00', true)]).toEqual(['12 AM', '9:30 AM', '12 PM', '9 PM', '9:00 PM']);
    expect([waitStep(0), waitStep(10), waitStep(20), waitStep(35), waitStep(36)]).toEqual([0, 1, 2, 3, 4]);
    expect([peopleAhead(0, say), peopleAhead(1, say), peopleAhead(4, say)]).toEqual(['No one ahead', '1 person ahead', '4 people ahead']);
  });

  it('finds the next opening on the salon’s own clock', () => {
    const operatingHours = [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openTime: '09:00', closeTime: '21:00', isClosed: dayOfWeek === 5 }));
    const salon = { operatingHours, salonTimezone: 'Asia/Kolkata', isClosedForToday: false } as never;
    // Thursday 24 December 2026, 8 AM and 10 PM in India. Friday is the day off.
    expect(opensNextOf(salon, new Date('2026-12-24T02:30:00Z'))).toEqual({ inDays: 0, dayOfWeek: 4, time: '09:00' });
    expect(opensNextOf(salon, new Date('2026-12-24T16:30:00Z'))).toEqual({ inDays: 2, dayOfWeek: 6, time: '09:00' });
    expect(opensNextOf({ operatingHours: [], salonTimezone: 'Asia/Kolkata', isClosedForToday: false } as never)).toBeNull();
    expect(whenOpens({ kind: 'later', time: '09:00', inDays: 2, dayOfWeek: 6 }, say)).toBe('Saturday');
  });
});

describe('which days can be booked', () => {
  const week = (openTime: string, closeTime: string) => ({ operatingHours: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ dayOfWeek, openTime, closeTime, isClosed: dayOfWeek === 6 })), salonTimezone: 'Asia/Kolkata', isClosedForToday: false }) as never;
  const closed = (salon: never, now: string) => daysOf(salon, 3, new Date(now)).map((d) => d.closed);
  it('leaves today out once it is over', () => {
    expect(closed(week('09:00', '21:00'), '2026-12-24T10:00:00Z')).toEqual([false, false, true]);
    expect(closed(week('09:00', '21:00'), '2026-12-24T16:00:00Z')).toEqual([true, false, true]);
    expect(closed(week('18:00', '02:00'), '2026-12-24T16:00:00Z')).toEqual([false, false, true]);
    expect(closed({ ...(week('09:00', '21:00') as object), isClosedForToday: true } as never, '2026-12-24T10:00:00Z')).toEqual([true, false, true]);
  });
});

describe('when to leave for the salon', () => {
  const entry = { status: 'WAITING', position: 3, estimatedWaitMinutes: 30, turnApproaching: false, arrivedAt: null } as never;
  const about = (change: object, km: number | null) => advice({ ...(entry as object), ...change } as never, km, 'Royal', say).title;

  it('is the wait less the way there, never below zero', () => {
    expect(travelMinutes(4)).toBe(16);
    expect(leaveIn(30, 4)).toBe(14);
    expect(leaveIn(5, 4)).toBe(0);
  });

  it('is said only when the place of the phone and the wait are known', () => {
    expect(about({}, 4)).toBe('Leave in 14 minutes');
    expect(about({ estimatedWaitMinutes: 10 }, 4)).toBe('Time to go');
    expect(about({}, null)).toBe('You are number 3');
    expect(about({}, 400)).toBe('You are number 3');
    expect(about({ estimatedWaitMinutes: null }, 4)).toBe('You are number 3');
  });

  it('gives way to what matters more', () => {
    expect(about({ status: 'CALLED' }, 4)).toBe('It is your turn');
    expect(about({ status: 'IN_SERVICE' }, 4)).toBe('Enjoy your visit');
    expect(about({ status: 'COMPLETED' }, 4)).toBe('This visit is over');
    expect(about({ position: 1 }, null)).toBe('You are next');
    expect(about({ arrivedAt: '2026-12-24T10:00:00Z' }, 4)).toBe('Almost there');
    expect(about({ customerArrivalResponse: true }, 4)).toBe('Almost there');
  });
});
