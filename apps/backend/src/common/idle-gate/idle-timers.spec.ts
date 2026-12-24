import { CrmActivityService } from '../../crm/crm-activity.service';
import { CrmAnalyticsService } from '../../crm/crm-analytics.service';
import { CrmSchedulerService } from '../../crm/crm-scheduler.service';
import { RateCardService } from '../../onboarding/rate-card/rate-card.service';
import { PayAuditService } from '../../pay/pay-audit.service';
import { payReconcileGate } from '../../pay/pay-reconcile-gate';
import { PayReconciliationService } from '../../pay/pay-reconciliation.service';
import { SalonActivationService } from '../../salon-setup/salon-activation.service';
import { SalonSubscriptionService } from '../../salon-setup/salon-subscription.service';
import { ShopOrderService } from '../../shop/shop-order.service';
import { VideoStudioService } from '../../video-studio/video-studio.service';
import { ViAlertsService } from '../../visitor-intel/vi-alerts.service';
import { ViReportsService } from '../../visitor-intel/vi-reports.service';

/**
 * The background timers, run against a database that only counts what it is asked. An idle server
 * must not ask anything (Neon sleeps after 5 minutes without a query), and work must still be done
 * on time.
 */

const MIN = 60_000;
const HOUR = 60 * MIN;
const DAY = 24 * HOUR;

type Args = any;
type Answers = Record<string, (args: Args, ...rest: Args[]) => unknown>;

const NOTHING: Record<string, unknown> = {
  findMany: [],
  findFirst: null,
  findUnique: null,
  count: 0,
  updateMany: { count: 0 },
  createMany: { count: 0 },
  create: { id: 'new' },
  update: { id: 'changed' },
};

/** A database with nothing in it. `answers` gives what it holds, as 'model.operation'. */
function database(answers: Answers = {}) {
  const queries: Array<{ minute: number; name: string; args: Args }> = [];
  const ask = async (name: string, args: Args[], nothing: unknown) => {
    queries.push({ minute: (Date.now() - start) / MIN, name, args: args[0] });
    return answers[name] ? answers[name](...(args as [Args])) : nothing;
  };
  const model = (name: string) =>
    new Proxy(
      {},
      {
        get: (_t, op: string) => (args: Args) =>
          ask(`${name}.${op}`, [args], NOTHING[op]),
      },
    );
  const prisma: Args = new Proxy(
    {},
    {
      get: (_t, key: string) => {
        if (key === '$transaction')
          return (work: (tx: unknown) => unknown) => work(prisma);
        if (key.startsWith('$')) return (...args: Args[]) => ask(key, args, []);
        return model(key);
      },
    },
  );
  return {
    prisma,
    queries,
    /** The minutes of the day, from `from` on, in which the database was asked something. */
    awake: (from = 0) => [
      ...new Set(queries.map((q) => q.minute).filter((m) => m >= from)),
    ],
    asked: (name: string) => queries.filter((q) => q.name === name),
  };
}

/** Every test has its own day, because some gates live as long as the process. */
let start = Date.UTC(2100, 0, 1);
const minute = (m: number) => new Date(start + m * MIN);

/** Lets the timer tick on its own schedule, like the clock does. */
async function run(
  tick: () => Promise<unknown>,
  every: number,
  from: number,
  to: number,
) {
  for (let m = from; m <= to; m += every) {
    jest.setSystemTime(minute(m));
    await tick();
  }
}

const none = {} as never;
const ingest = () => ({ stats: { bots: 0, processed: 0 } });

const crm = (prisma: Args) => {
  const access = {
    assertWrite: () => undefined,
    ownerFor: async () => 'employee-1',
  };
  const activity = new CrmActivityService(prisma, access as never);
  const scheduler = new CrmSchedulerService(activity, none);
  return { activity, tick: () => scheduler.reminders() };
};
const pay = (prisma: Args) => {
  const audit = new PayAuditService(prisma);
  const gateway = { fetchSettlementRecon: async () => [] };
  const service = new PayReconciliationService(
    prisma,
    audit,
    none,
    none,
    none,
    gateway as never,
    [],
  );
  return { audit, tick: () => service['tick']() };
};

/** name, minutes between two ticks, and how to start it. */
const TIMERS: Array<
  [string, number, (prisma: Args) => () => Promise<unknown>]
> = [
  [
    'video studio',
    1,
    (prisma) => {
      const provider = { configured: true };
      const s = new VideoStudioService(prisma, none, none, provider as never);
      return () => s.tick();
    },
  ],
  [
    'menu reading',
    2,
    (prisma) => {
      const s = new RateCardService(prisma, none, none);
      return () => s.tick();
    },
  ],
  [
    'shop order expiry',
    10,
    (prisma) => {
      const s = new ShopOrderService(prisma);
      return () => s.tick();
    },
  ],
  ['CRM reminders', 15, (prisma) => crm(prisma).tick],
  [
    'visitor alerts',
    15,
    (prisma) => {
      const s = new ViAlertsService(prisma, ingest() as never);
      return () => s.tick();
    },
  ],
  [
    'visitor reports',
    60,
    (prisma) => {
      const s = new ViReportsService(prisma, none, none, none);
      return () => s.tick();
    },
  ],
  [
    'shop trials',
    60,
    (prisma) => {
      const s = new SalonSubscriptionService(prisma, none);
      return () => s.sweepTrials();
    },
  ],
  ['payment reconciliation', 5, (prisma) => pay(prisma).tick],
];

beforeEach(() => {
  start += DAY;
  jest.useFakeTimers();
  jest.setSystemTime(start);
  process.env.VI_TRACKING_ENABLED = 'true';
});
afterEach(() => {
  jest.useRealTimers();
  delete process.env.VI_TRACKING_ENABLED;
});

describe('an idle server', () => {
  it.each(TIMERS)(
    '%s: no query except the check every 6 hours',
    async (_name, every, make) => {
      const db = database();
      await run(make(db.prisma), every, 0, 24 * 60 - 1);
      expect(db.awake()).toContain(0); // what a restart left behind is looked for at once
      expect(db.awake(61)).toEqual([360, 720, 1080]);
    },
  );
});

describe('work is still done on time', () => {
  it('a shop order expires on the first tick after its time', async () => {
    const order = {
      id: 'order-1',
      status: 'PLACED',
      acceptBy: minute(185),
      placedAt: minute(0),
      salon: {},
      items: [],
      events: [],
      subtotal: 0,
      discountTotal: 0,
      total: 0,
    };
    const db = database({
      'shopOrder.findMany': () =>
        order.status === 'PLACED' && order.acceptBy < new Date() ? [order] : [],
      'shopOrder.findFirst': () => (order.status === 'PLACED' ? order : null),
      'shopOrder.findUnique': () => order,
      'shopOrder.updateMany': ({ data }) => {
        order.status = data.status;
        return { count: 1 };
      },
      'shopOrder.findUniqueOrThrow': () => order,
    });
    const service = new ShopOrderService(db.prisma);
    await payReconcileGate.run(async () => null);
    await run(() => service.tick(), 10, 0, 180);
    expect(db.awake(11)).toEqual([]);
    expect(order.status).toBe('PLACED');
    expect(payReconcileGate.isOpen()).toBe(false);

    await run(() => service.tick(), 10, 190, 350);
    expect(order.status).toBe('EXPIRED');
    expect(db.awake(11)).toEqual([190]);
    expect(payReconcileGate.isOpen()).toBe(true); // it may have been paid online
  });

  it('a CRM task created while the timer rests is reminded at its due time', async () => {
    const due = minute(140);
    let task: Args = null;
    const db = database({
      'employeeProfile.findUnique': () => ({ userId: 'user-1' }),
      'crmTask.create': ({ data }) =>
        (task = {
          ...data,
          id: 'task-1',
          number: 1,
          status: 'NOT_STARTED',
          assignee: { userId: 'user-1' },
          createdBy: {},
          createdAt: new Date(),
          updatedAt: new Date(),
        }),
      'crmTask.findMany': () => (task && due < new Date() ? [task] : []),
      'crmTask.findFirst': () => (task && due >= new Date() ? task : null),
      'notification.findFirst': () => ({ id: 'unread' }), // only the timing matters here
    });
    const { activity, tick } = crm(db.prisma);
    await run(tick, 15, 0, 60);
    jest.setSystemTime(minute(62));
    await activity.createTask(
      { userId: 'user-1' } as never,
      { subject: 'Call the shop', dueAt: due.toISOString() } as never,
    );
    await run(tick, 15, 75, 345);
    expect(db.awake(63)).toEqual([75, 150]);
    const reminders = db
      .asked('notification.findFirst')
      .filter((q) => q.args.where.type === 'crm.task_overdue');
    expect(reminders.map((q) => q.minute)).toEqual([150]);
  });

  it('a CRM meeting is reminded within the hour before it', async () => {
    const meeting = { startsAt: minute(250) };
    const db = database({
      'crmMeeting.findFirst': ({ where }) =>
        meeting.startsAt >= where.startsAt.gte ? meeting : null,
    });
    await run(crm(db.prisma).tick, 15, 0, 345);
    expect(db.awake(16)).toEqual([195]); // due from minute 190 on
  });

  it('a CRM reminder that was read is looked at again', async () => {
    const db = database({ 'notification.updateMany': () => ({ count: 1 }) });
    const { tick } = crm(db.prisma);
    await run(tick, 15, 0, 60);
    jest.setSystemTime(minute(70));
    await new CrmAnalyticsService(db.prisma, none).markRead(
      { userId: 'user-1' } as never,
      'all',
    );
    await run(tick, 15, 75, 345);
    expect(db.awake(71)).toEqual([75]);
  });

  it('visitor alerts follow new visitors and bursts of bots, not a few bots', async () => {
    const stats = ingest();
    const db = database({
      'viAlertRule.count': () => 1,
      'viAlertRule.findMany': ({ where }) =>
        where.kind
          ? []
          : [{ id: 'r', kind: 'BOT_ACTIVITY', threshold: 500, channels: [] }],
    });
    const service = new ViAlertsService(db.prisma, stats as never);
    const tick = () => service.tick();
    await run(tick, 15, 0, 60);
    stats.stats.processed += 3;
    await run(tick, 15, 75, 120);
    expect(db.awake(61)).toEqual([75]);

    // 400 bots in each quarter hour never reach 500, however long the timer rests.
    for (const m of [135, 150, 165]) {
      stats.stats.bots += 400;
      await run(tick, 15, m, m);
    }
    expect(db.awake(76)).toEqual([]);
    stats.stats.bots += 500;
    await run(tick, 15, 180, 240);
    expect(db.awake(76)).toEqual([180]);
    expect(db.asked('viAlertEvent.create')).toHaveLength(1);
  });

  it('a traffic drop is reported on time although no visitor wakes the timer', async () => {
    // The last 7 days had 3 sessions in every quarter hour from 03:00 to 05:00. Today nobody comes.
    const sessions: number[] = [];
    for (let d = 1; d <= 7; d++)
      for (let q = 0; q < 8; q++)
        for (let i = 0; i < 3; i++)
          sessions.push(start - d * DAY + 3 * HOUR + q * 15 * MIN + i * MIN);
    const rule = {
      id: 'r',
      kind: 'TRAFFIC_DROP',
      threshold: 50,
      windowMinutes: 60,
      cooldownMinutes: 240,
      lastFiredAt: null as Date | null,
      channels: [],
    };
    const db = database({
      'viAlertRule.count': () => 1,
      'viAlertRule.findMany': () => [rule],
      'viAlertRule.update': ({ data }) => Object.assign(rule, data),
      $queryRaw: (sql: string[], from: Date, to?: Date) => {
        const hit = sessions.filter(
          (s) => s >= from.getTime() && (!to || s < to.getTime()),
        );
        if (!sql.join('').includes('GROUP BY')) return [{ n: hit.length }];
        const slots = new Map<number, number>();
        for (const s of hit) {
          const slot = Math.floor(s / (15 * MIN));
          slots.set(slot, (slots.get(slot) ?? 0) + 1);
        }
        return [...slots].map(([slot, n]) => ({ slot, n }));
      },
    });
    const service = new ViAlertsService(db.prisma, ingest() as never);
    await run(() => service.tick(), 15, 0, 345);
    // At 04:00 the hour before it has 12 sessions on a normal day; at 03:45 only 9 (10 are needed).
    expect(db.asked('viAlertEvent.create').map((q) => q.minute)).toEqual([240]);
    expect(db.awake(16)).toEqual([240]);
  });

  it('a new report schedule runs at its hour', async () => {
    let schedule: Args = null;
    const db = database({
      'viReportSchedule.create': ({ data }) => (schedule = data),
      'viReportSchedule.findFirst': () => schedule,
    });
    const service = new ViReportsService(db.prisma, none, none, none);
    const tick = () => service.tick();
    await run(tick, 60, 0, 60);
    jest.setSystemTime(minute(70));
    await service.createSchedule({ frequency: 'DAILY' } as never, 'user-1');
    expect(schedule.nextRunAt).toEqual(minute(150)); // 08:00 in India
    await run(tick, 60, 120, 180);
    expect(db.awake(71)).toEqual([180]);
  });

  it('the trial of a shop that goes live starts within the hour', async () => {
    const db = database({
      'salon.findUnique': () => ({ id: 'salon-1', status: 'SUSPENDED' }),
      'salon.update': () => ({ id: 'salon-1', status: 'ACTIVE' }),
    });
    const access = { assertOwnerAccess: async () => undefined };
    const trials = new SalonSubscriptionService(db.prisma, none);
    const tick = () => trials.sweepTrials();
    await run(tick, 60, 0, 60);
    jest.setSystemTime(minute(70));
    await new SalonActivationService(db.prisma, access as never).updateStatus(
      'user-1',
      'salon-1',
      { status: 'ACTIVE' } as never,
    );
    await run(tick, 60, 120, 300);
    expect(db.awake(71)).toEqual([120]);
  });

  it('payments are reconciled while one is waiting, and after every payment change', async () => {
    let waiting = false;
    const db = database({
      'payIntent.findFirst': () => (waiting ? { id: 'intent-1' } : null),
    });
    const { audit, tick } = pay(db.prisma);
    await run(tick, 5, 0, 60);
    waiting = true;
    jest.setSystemTime(minute(62));
    await audit.log(null, {
      actorUserId: null,
      action: 'INTENT_CREATED',
      entityType: 'PayIntent',
      entityId: 'intent-1',
    });
    await run(tick, 5, 65, 80);
    waiting = false;
    await run(tick, 5, 85, 350);
    expect(db.awake(63)).toEqual([65, 70, 75, 80, 85]);
  });
});
