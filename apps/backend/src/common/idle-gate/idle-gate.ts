import { reconcileIntervalMs } from '../db-deadline-scheduler/db-deadline-scheduler.service';

/**
 * During a deploy the old server keeps working for a few minutes next to the new one, and what it
 * writes last cannot arm the new server's timers. So a gate stays open for this long after boot.
 */
export const BOOT_OVERLAP_MS = 10 * 60_000;
/** An arm made inside a transaction may come before the commit: look once more after this long. */
const COMMIT_GRACE_MS = 60_000;

/**
 * Lets a background timer query the database only when there can be work, so that an idle site lets
 * the Neon compute sleep (it needs 5 minutes without a query).
 *
 * The timer keeps its own schedule and calls run() on every tick. The check behind it runs when
 *  - the server started within the last BOOT_OVERLAP_MS (work left by a restart, or by the old
 *    server during a deploy),
 *  - arm() was called and that moment has come. Code that creates or retries work calls it,
 *  - the next due time found by the last check has come, or
 *  - a new safety period has begun (reconcileIntervalMs(), 6 hours by default). Periods follow the
 *    clock, so all timers look at about the same moment and wake the database once, not once each.
 *
 * A check returns the time of the next pending work: null when nothing is pending, a time that has
 * passed to look again on the next tick. A check that throws is repeated on the next tick.
 */
export class IdleGate {
  private wakeAt = 0;
  private armedWakeAt = Infinity;
  private lastArmAt = -Infinity;
  private period: number | null = null;
  private readonly overlapEndsAt = Date.now() + BOOT_OVERLAP_MS;

  /** There is work now, or there will be at `at`. */
  arm(at?: Date): void {
    const now = Date.now();
    const wakeAt = at?.getTime() ?? now;
    this.armedWakeAt =
      now - this.lastArmAt > COMMIT_GRACE_MS
        ? wakeAt
        : Math.min(this.armedWakeAt, wakeAt);
    this.lastArmAt = now;
    this.wakeAt = Math.min(this.wakeAt, wakeAt);
  }

  /** True when the next tick may query the database. */
  isOpen(): boolean {
    const now = Date.now();
    return (
      now >= this.wakeAt ||
      now < this.overlapEndsAt ||
      this.period !== safetyPeriod(now)
    );
  }

  /** One timer tick. `force` runs the check although the gate is closed. */
  async run(check: () => Promise<Date | null>, force = false): Promise<void> {
    if (!force && !this.isOpen()) return;
    const startedAt = Date.now();
    let next: number;
    try {
      next = (await check())?.getTime() ?? Infinity;
    } catch (error) {
      this.wakeAt = 0;
      throw error;
    }
    this.period = safetyPeriod(startedAt);
    if (startedAt < this.overlapEndsAt)
      next = Math.min(next, this.overlapEndsAt);
    // Armed during this check or just before it: the check may have missed that work.
    if (this.lastArmAt > startedAt - COMMIT_GRACE_MS)
      next = Math.min(next, this.armedWakeAt);
    this.wakeAt = next;
  }
}

function safetyPeriod(now: number): number {
  return Math.floor(now / reconcileIntervalMs());
}

/** The earliest of several due times; null when there is none. */
export function earliest(
  ...times: Array<Date | null | undefined>
): Date | null {
  const ms = times.flatMap((t) => (t ? [t.getTime()] : []));
  return ms.length ? new Date(Math.min(...ms)) : null;
}
