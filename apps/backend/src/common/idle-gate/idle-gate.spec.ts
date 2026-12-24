import { BOOT_OVERLAP_MS, IdleGate, earliest } from './idle-gate';

const MIN = 60_000;
const HOUR = 60 * MIN;
/** The start of a 6-hour safety period. */
const START = Date.UTC(2100, 0, 1);

describe('IdleGate', () => {
  let gate: IdleGate;
  let check: jest.Mock<Promise<Date | null>>;

  const at = (ms: number) => jest.setSystemTime(START + ms);
  /** One timer tick at that moment; true when the check (and so the database) was used. */
  const tick = async (ms: number) => {
    at(ms);
    const before = check.mock.calls.length;
    await gate.run(check);
    return check.mock.calls.length > before;
  };

  beforeEach(() => {
    jest.useFakeTimers();
    at(0);
    gate = new IdleGate();
    check = jest.fn(async () => null);
  });
  afterEach(() => {
    jest.useRealTimers();
    delete process.env.DB_DEADLINE_RECONCILE_MS;
  });

  it('checks after a restart, then rests when nothing is pending', async () => {
    expect(await tick(0)).toBe(true);
    // The old server may still be writing: keep looking until it is gone, and once after that.
    expect(await tick(5 * MIN)).toBe(true);
    expect(await tick(BOOT_OVERLAP_MS)).toBe(true);
    for (let m = 11; m < 360; m++) expect(await tick(m * MIN)).toBe(false);
  });

  it('a timer slower than the overlap still looks once after it', async () => {
    expect(await tick(1 * MIN)).toBe(true);
    expect(await tick(61 * MIN)).toBe(true);
    expect(await tick(121 * MIN)).toBe(false);
  });

  it('looks again once in every safety period, on the clock', async () => {
    await tick(0);
    await tick(BOOT_OVERLAP_MS);
    expect(await tick(6 * HOUR - 1)).toBe(false);
    expect(await tick(6 * HOUR)).toBe(true);
    expect(await tick(6 * HOUR + MIN)).toBe(false);
    expect(await tick(12 * HOUR)).toBe(true);
  });

  it('the safety period follows DB_DEADLINE_RECONCILE_MS', async () => {
    process.env.DB_DEADLINE_RECONCILE_MS = String(HOUR);
    await tick(0);
    await tick(BOOT_OVERLAP_MS);
    expect(await tick(59 * MIN)).toBe(false);
    expect(await tick(HOUR)).toBe(true);
  });

  describe('after the overlap', () => {
    beforeEach(async () => {
      await tick(0);
      await tick(BOOT_OVERLAP_MS);
      expect(await tick(20 * MIN)).toBe(false);
    });

    it('opens on the next tick when work is created', async () => {
      gate.arm();
      expect(gate.isOpen()).toBe(true);
      expect(await tick(21 * MIN)).toBe(true);
      expect(await tick(23 * MIN)).toBe(false);
    });

    it('opens at the due time of the work, not before', async () => {
      at(20 * MIN);
      gate.arm(new Date(START + 50 * MIN));
      expect(await tick(49 * MIN)).toBe(false);
      expect(await tick(50 * MIN)).toBe(true);
    });

    it('keeps the earliest of several due times', async () => {
      gate.arm(new Date(START + 50 * MIN));
      gate.arm(new Date(START + 40 * MIN));
      gate.arm(new Date(START + 60 * MIN));
      expect(await tick(39 * MIN)).toBe(false);
      expect(await tick(40 * MIN)).toBe(true);
    });

    it('opens again at the next due time that the check returned', async () => {
      check.mockResolvedValueOnce(new Date(START + 90 * MIN));
      gate.arm();
      await tick(30 * MIN);
      expect(await tick(89 * MIN)).toBe(false);
      expect(await tick(90 * MIN)).toBe(true);
    });

    it('stays open while the check returns a time that has passed', async () => {
      check.mockImplementation(async () => new Date());
      gate.arm();
      expect(await tick(30 * MIN)).toBe(true);
      expect(await tick(31 * MIN)).toBe(true);
      expect(await tick(32 * MIN)).toBe(true);
    });

    it('does not lose work created while the check was running', async () => {
      gate.arm();
      check.mockImplementationOnce(async () => {
        at(30 * MIN + 5_000);
        gate.arm();
        return null;
      });
      expect(await tick(30 * MIN)).toBe(true);
      expect(await tick(32 * MIN)).toBe(true);
      expect(await tick(34 * MIN)).toBe(false);
    });

    it('looks once more after an arm that may have come before its commit', async () => {
      at(30 * MIN - 1_000);
      gate.arm();
      expect(await tick(30 * MIN)).toBe(true); // the transaction was still open: found nothing
      expect(await tick(31 * MIN)).toBe(true);
      expect(await tick(32 * MIN)).toBe(false);
    });

    it('tries again on the next tick after an error', async () => {
      gate.arm();
      check.mockRejectedValueOnce(new Error('database unreachable'));
      await expect(tick(30 * MIN)).rejects.toThrow('database unreachable');
      expect(await tick(31 * MIN)).toBe(true);
      expect(await tick(33 * MIN)).toBe(false);
    });
  });
});

describe('earliest', () => {
  it('ignores missing times', () => {
    const a = new Date(2_000);
    const b = new Date(1_000);
    expect(earliest(null, a, undefined, b)).toEqual(b);
    expect(earliest(null, undefined)).toBeNull();
    expect(earliest()).toBeNull();
  });
});
