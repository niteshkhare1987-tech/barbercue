import { randomUUID } from 'node:crypto';
import { Prisma } from '@prisma/client';
import { Role, type AuthenticatedUser } from '@barbercue/shared';
import { RateCardService } from './rate-card.service';
import {
  RateCardReadError,
  UnconfiguredRateCardReader,
  type RateCardReadResult,
  type RateCardReader,
} from './rate-card-reader';

// ---------- A small in-memory Prisma: just what RateCardService uses, with the SAME unique keys
// as migration 20261213000000_rate_card_imports, so idempotency is tested against the constraint.

type Row = Record<string, any>;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    const v = row[k];
    if (cond && typeof cond === 'object' && !(cond instanceof Date) && !(cond instanceof Prisma.Decimal)) {
      if ('in' in cond) return cond.in.includes(v);
      if ('lt' in cond) return v !== null && v !== undefined && v < cond.lt;
      if ('gte' in cond) return v >= cond.gte;
    }
    return v === cond;
  });
}

function applyData(row: Row, data: Row): void {
  for (const [k, v] of Object.entries(data)) {
    if (v && typeof v === 'object' && 'increment' in v) row[k] = (row[k] ?? 0) + v.increment;
    else if (v !== undefined) row[k] = typeof v === 'number' && (k === 'priceMin' || k === 'priceMax') ? new Prisma.Decimal(v) : v;
  }
  row.updatedAt = new Date();
}

class Table {
  rows: Row[] = [];
  constructor(
    private readonly unique: string[][] = [],
    private readonly defaults: () => Row = () => ({}),
  ) {}
  private clash(row: Row): boolean {
    return this.unique.some((keys) => this.rows.some((r) => keys.every((k) => r[k] === row[k])));
  }
  insert(data: Row): Row {
    const row: Row = { id: randomUUID(), createdAt: new Date(), updatedAt: new Date(), ...this.defaults() };
    applyData(row, data);
    if (this.clash(row)) throw Object.assign(new Error('Unique constraint failed'), { code: 'P2002' });
    this.rows.push(row);
    return row;
  }
  createMany = async ({ data, skipDuplicates }: { data: Row[]; skipDuplicates?: boolean }) => {
    let count = 0;
    for (const d of data) {
      try {
        this.insert(d);
        count += 1;
      } catch (err) {
        if (!skipDuplicates) throw err;
      }
    }
    return { count };
  };
  create = async ({ data }: { data: Row }) => this.insert(data);
  findMany = async ({ where, take }: { where?: Row; take?: number } = {}) => this.rows.filter((r) => matches(r, where)).slice(0, take);
  findFirst = async ({ where }: { where?: Row } = {}) => this.rows.find((r) => matches(r, where)) ?? null;
  findUnique = async ({ where }: { where: Row }) => this.rows.find((r) => matches(r, where)) ?? null;
  findUniqueOrThrow = async ({ where }: { where: Row }) => {
    const r = this.rows.find((x) => matches(x, where));
    if (!r) throw new Error('not found');
    return r;
  };
  update = async ({ where, data }: { where: Row; data: Row }) => {
    const r = await this.findUniqueOrThrow({ where });
    applyData(r, data);
    return r;
  };
  updateMany = async ({ where, data }: { where: Row; data: Row }) => {
    const hit = this.rows.filter((r) => matches(r, where));
    hit.forEach((r) => applyData(r, data));
    return { count: hit.length };
  };
  deleteMany = async ({ where }: { where: Row }) => {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => !matches(r, where));
    return { count: before - this.rows.length };
  };
}

function makeDb() {
  const apps = new Table();
  const media = new Table();
  const imports = new Table([['applicationId', 'sha256']], () => ({
    status: 'QUEUED',
    attempts: 0,
    queuedAt: new Date(),
    startedAt: null,
    finishedAt: null,
    statusMessage: null,
    model: null,
    modelVersion: null,
    inputTokens: null,
    outputTokens: null,
    estimatedCostUsd: null,
    skippedCount: 0,
    skippedNames: [],
    mediaId: null,
  }));
  const drafts = new Table([['importId', 'itemKey']], () => ({
    status: 'PENDING',
    publishedServiceId: null,
    publishedAt: null,
    salonId: null,
    variant: null,
    category: null,
    gender: null,
    priceMin: null,
    priceMax: null,
  }));
  const services = new Table();
  const appServices = new Table([['applicationId', 'normalizedKey']]);
  const reviews = new Table();
  const withIncludes = (t: Table) => ({
    ...t,
    createMany: t.createMany,
    create: t.create,
    update: t.update,
    updateMany: t.updateMany,
    findFirst: t.findFirst,
    findUniqueOrThrow: t.findUniqueOrThrow,
    findMany: async (args: { where?: Row; take?: number } = {}) =>
      (await t.findMany(args)).map((r) => ({
        ...r,
        items: drafts.rows.filter((d) => d.importId === r.id),
        media: media.rows.find((m) => m.id === r.mediaId) ?? null,
      })),
  });
  const appTable = {
    ...apps,
    update: apps.update,
    findUnique: async ({ where }: { where: Row }) => {
      const a = apps.rows.find((r) => r.id === where.id);
      return a ? { ...a, assignedEmployee: { userId: a.employeeUserId } } : null;
    },
    findUniqueOrThrow: async ({ where }: { where: Row }) => {
      const a = apps.rows.find((r) => r.id === where.id);
      if (!a) throw new Error('not found');
      return { ...a, assignedEmployee: { userId: a.employeeUserId } };
    },
  };
  const db: any = {
    salonOnboardingApplication: appTable,
    salonOnboardingMedia: media,
    rateCardImport: withIncludes(imports),
    rateCardDraftService: drafts,
    service: services,
    salonOnboardingService: appServices,
    salonOnboardingReview: reviews,
    $queryRaw: async (_s: TemplateStringsArray, id: string) => apps.rows.filter((a) => a.id === id).map((a) => ({ id: a.id })),
    $transaction: async (fn: (tx: unknown) => unknown) => fn(db),
  };
  return { db, apps, media, imports, drafts, services, appServices, reviews };
}

const storage = { get: jest.fn(async () => Buffer.from('jpeg-bytes')) };

function reader(texts: Array<string | Error>): RateCardReader & { calls: number } {
  const r = {
    configured: true,
    model: 'gemini-test',
    calls: 0,
    async read(): Promise<RateCardReadResult> {
      const next = texts[Math.min(r.calls, texts.length - 1)];
      r.calls += 1;
      if (next instanceof Error) throw next;
      return { text: next, model: 'gemini-test', modelVersion: 'gemini-test-001', inputTokens: 1000, outputTokens: 500 };
    },
  };
  return r;
}

const RATE_CARD = JSON.stringify({
  isRateCard: true,
  businessType: 'SALON',
  items: [
    { service: 'Haircut', gender: 'MEN', isSalonOrSpaService: true, priceKind: 'FIXED', priceText: '₹200', priceMin: 200, priceMax: null, durationText: '30 min' },
    { service: 'Hair Spa', variant: 'Long', isSalonOrSpaService: true, priceKind: 'RANGE', priceText: '800-1200', priceMin: 800, priceMax: 1200, durationText: null },
    { service: 'Bridal Makeup', isSalonOrSpaService: true, priceKind: 'UNCLEAR', priceText: 'On consultation', priceMin: null, priceMax: null, durationText: null },
    { service: 'Cold Coffee', isSalonOrSpaService: false, priceKind: 'FIXED', priceText: '90', priceMin: 90, priceMax: null },
  ],
});

const admin = (id = 'admin-1', roles: Role[] = [Role.PLATFORM_ADMIN]) => ({ id, roles }) as unknown as AuthenticatedUser;

function setup(r: RateCardReader = reader([RATE_CARD]), autoAdd = false) {
  const ctx = makeDb();
  const app = ctx.apps.insert({ status: 'UNDER_REVIEW', version: 1, salonId: null, createdByUserId: 'emp-user', employeeUserId: 'emp-user' });
  const photo = ctx.media.insert({
    applicationId: app.id,
    category: 'MENU',
    sha256: 'a'.repeat(64),
    storageKey: 'onboarding/x/menu.jpg',
    mimeType: 'image/jpeg',
    originalFilename: 'menu.jpg',
    deletedAt: null,
  });
  ctx.media.insert({ applicationId: app.id, category: 'EXTERIOR', sha256: 'b'.repeat(64), storageKey: 'k2', mimeType: 'image/jpeg', deletedAt: null });
  const service = new RateCardService(ctx.db, storage as never, r);
  jest.spyOn(service, 'runInBackground').mockImplementation(() => undefined);
  // The manual review path is tested with the automatic add switched off.
  if (!autoAdd) jest.spyOn(service as any, 'autoAddClean').mockResolvedValue(undefined);
  return { ...ctx, app, photo, service };
}

async function enqueueAndRun(s: ReturnType<typeof setup>) {
  const ids = await s.service.enqueue(s.app.id);
  for (const id of ids) await s.service.run(id);
  return ids;
}

afterEach(() => {
  delete process.env.RATE_CARD_USD_PER_M_INPUT_TOKENS;
  delete process.env.RATE_CARD_USD_PER_M_OUTPUT_TOKENS;
});

describe('RateCardService: queueing and the background run', () => {
  it('queues only MENU photos, in the background, and saves salon items as drafts', async () => {
    const s = setup();
    const ids = await s.service.enqueue(s.app.id);
    expect(ids).toHaveLength(1);
    expect(s.service.runInBackground).toHaveBeenCalledWith(ids[0]);
    expect(s.imports.rows[0]).toMatchObject({ status: 'QUEUED', sha256: 'a'.repeat(64) });

    await s.service.run(ids[0]);
    expect(s.imports.rows[0]).toMatchObject({
      status: 'SUCCEEDED',
      model: 'gemini-test',
      modelVersion: 'gemini-test-001',
      inputTokens: 1000,
      outputTokens: 500,
      estimatedCostUsd: null, // no prices configured: never a made-up cost
      skippedNames: ['Cold Coffee'],
    });
    const rows = s.drafts.rows;
    expect(rows.map((d) => [d.serviceName, d.priceKind, d.status])).toEqual([
      ['Haircut', 'FIXED', 'PENDING'],
      ['Hair Spa', 'RANGE', 'PENDING'],
      ['Bridal Makeup', 'UNCLEAR', 'PENDING'],
    ]);
    expect(rows[0]).toMatchObject({ durationSource: 'LISTED', durationMinutes: 30 });
    expect(rows[1]).toMatchObject({ durationSource: 'ESTIMATED' });
    expect(rows[2]).toMatchObject({ needsReview: true, priceMin: null });
  });

  it('records the cost per call when prices are configured', async () => {
    process.env.RATE_CARD_USD_PER_M_INPUT_TOKENS = '1.5';
    process.env.RATE_CARD_USD_PER_M_OUTPUT_TOKENS = '7.5';
    const s = setup();
    await enqueueAndRun(s);
    // 1000 * 1.5 / 1e6 + 500 * 7.5 / 1e6 = 0.0015 + 0.00375
    expect(Number(s.imports.rows[0].estimatedCostUsd)).toBeCloseTo(0.00525, 6);
  });

  it('is idempotent: resubmitting or re-enqueuing never duplicates imports or drafts', async () => {
    const r = reader([RATE_CARD]);
    const s = setup(r);
    await enqueueAndRun(s);
    expect(await s.service.enqueue(s.app.id)).toEqual([]);
    // Same photo removed and uploaded again (new media row, same hash): still one import.
    s.photo.deletedAt = new Date();
    s.media.insert({ applicationId: s.app.id, category: 'MENU', sha256: 'a'.repeat(64), storageKey: 'k3', mimeType: 'image/jpeg', deletedAt: null });
    expect(await s.service.enqueue(s.app.id)).toEqual([]);
    // A second run of the same import does nothing (claim QUEUED -> RUNNING fails).
    await s.service.run(s.imports.rows[0].id);
    expect(s.imports.rows).toHaveLength(1);
    expect(s.drafts.rows).toHaveLength(3);
    expect(r.calls).toBe(1);
  });

  it('the unique keys themselves reject a second import and a second draft', async () => {
    const s = setup();
    await enqueueAndRun(s);
    await expect(s.db.rateCardImport.createMany({ data: [{ applicationId: s.app.id, sha256: 'a'.repeat(64) }] })).rejects.toMatchObject({ code: 'P2002' });
    const d = s.drafts.rows[0];
    await expect(s.db.rateCardDraftService.createMany({ data: [{ importId: d.importId, itemKey: d.itemKey }] })).rejects.toMatchObject({ code: 'P2002' });
  });

  it('a new MENU photo on resubmit gets its own import', async () => {
    const s = setup();
    await enqueueAndRun(s);
    s.media.insert({ applicationId: s.app.id, category: 'MENU', sha256: 'c'.repeat(64), storageKey: 'k4', mimeType: 'image/jpeg', deletedAt: null });
    expect(await s.service.enqueue(s.app.id)).toHaveLength(1);
    expect(s.imports.rows).toHaveLength(2);
  });

  it('marks a non-rate-card upload REJECTED with the reason and saves no drafts', async () => {
    const s = setup(reader([JSON.stringify({ isRateCard: false, businessType: 'OTHER', rejectionReason: 'This is a restaurant menu.', items: [] })]));
    await enqueueAndRun(s);
    expect(s.imports.rows[0]).toMatchObject({ status: 'REJECTED', statusMessage: 'This is a restaurant menu.' });
    expect(s.drafts.rows).toHaveLength(0);
  });

  it('marks the run UNAVAILABLE when extraction is switched off', async () => {
    const s = setup(new UnconfiguredRateCardReader());
    await enqueueAndRun(s);
    expect(s.imports.rows[0].status).toBe('UNAVAILABLE');
    expect(s.imports.rows[0].statusMessage).toMatch(/ONBOARDING_RATE_CARD_EXTRACTION_ENABLED/);
  });

  it('re-queues transient failures, then fails with a clear message', async () => {
    const s = setup(reader([new RateCardReadError('Google rate limit or quota reached. It will be retried.', true)]));
    const [id] = await s.service.enqueue(s.app.id);
    await s.service.run(id);
    expect(s.imports.rows[0]).toMatchObject({ status: 'QUEUED', attempts: 1 });
    await s.service.run(id);
    await s.service.run(id);
    expect(s.imports.rows[0]).toMatchObject({ status: 'FAILED', attempts: 3 });
    expect(s.imports.rows[0].statusMessage).toMatch(/rate limit/);
  });

  it('fails unreadable model output without saving anything', async () => {
    const s = setup(reader(['{"oops":']));
    await enqueueAndRun(s);
    expect(s.imports.rows[0]).toMatchObject({ status: 'FAILED', statusMessage: 'The reader returned output that is not JSON.' });
    expect(s.drafts.rows).toHaveLength(0);
  });

  it('the sweep re-queues a run lost to a restart and finishes it', async () => {
    const s = setup();
    await s.service.enqueue(s.app.id);
    Object.assign(s.imports.rows[0], { status: 'RUNNING', startedAt: new Date(Date.now() - 60 * 60_000), attempts: 1 });
    await s.service.sweep(new Date());
    expect(s.imports.rows[0].status).toBe('QUEUED');
    await s.service.sweep(new Date(Date.now() + 5 * 60_000));
    expect(s.imports.rows[0].status).toBe('SUCCEEDED');
  });

  it('waits for an offline reader without using up attempts', async () => {
    const s = setup(reader([new RateCardReadError('The menu reader is offline.', true, true), RATE_CARD]));
    const [id] = await s.service.enqueue(s.app.id);
    await s.service.run(id);
    expect(s.imports.rows[0]).toMatchObject({ status: 'QUEUED', attempts: 0 });
    expect(s.imports.rows[0].queuedAt.getTime()).toBeGreaterThan(Date.now());
    // Opening the page again does not hammer it; the sweep picks it up when it is due.
    expect(await s.service.enqueue(s.app.id)).toEqual([]);
    await s.service.sweep(new Date(Date.now() + 10 * 60_000));
    expect(s.imports.rows[0]).toMatchObject({ status: 'SUCCEEDED', attempts: 1 });
  });

  it('the timer reads a waiting menu when it is due and makes no query before or after', async () => {
    const start = Date.UTC(2100, 0, 1);
    jest.useFakeTimers({ now: start });
    try {
      const s = setup(reader([new RateCardReadError('The menu reader is offline.', true, true), RATE_CARD]));
      const queries = jest.spyOn(s.db.rateCardImport, 'findMany');
      const run = async (from: number, to: number) => {
        const asked: number[] = [];
        for (let m = from; m <= to; m += 2) {
          jest.setSystemTime(start + m * 60_000);
          queries.mockClear();
          await s.service.tick();
          if (queries.mock.calls.length) asked.push(m);
        }
        return asked;
      };
      await run(0, 10);
      expect(await run(12, 30)).toEqual([]);

      // Offline now: looked at once after the upload, then only when the next try is due (6 minutes).
      jest.setSystemTime(start + 30.5 * 60_000);
      await enqueueAndRun(s);
      expect(s.imports.rows[0].status).toBe('QUEUED');
      expect(await run(32, 60)).toEqual([32, 38]);
      expect(s.imports.rows[0].status).toBe('SUCCEEDED');
    } finally {
      jest.useRealTimers();
    }
  });

  it('FastQue\'s own model starts on upload and reads one photo at a time', async () => {
    const paid = setup();
    await paid.service.enqueueOnUpload(paid.app.id);
    expect(paid.imports.rows).toHaveLength(0); // each paid read is billed: only after the submit
    const s = setup(Object.assign(reader([RATE_CARD]), { selfHosted: true }));
    await s.service.enqueueOnUpload(s.app.id);
    s.media.insert({ applicationId: s.app.id, category: 'MENU', sha256: 'c'.repeat(64), storageKey: 'k4', mimeType: 'image/jpeg', deletedAt: null });
    await s.service.enqueueOnUpload(s.app.id);
    await Promise.all(s.imports.rows.map((r) => s.service.run(r.id)));
    expect(s.imports.rows.map((r) => r.status)).toEqual(['SUCCEEDED', 'QUEUED']);
  });

  it('never throws into the submit request', async () => {
    const s = setup();
    s.db.salonOnboardingMedia.findMany = async () => {
      throw new Error('db down');
    };
    await expect(s.service.enqueue(s.app.id)).resolves.toEqual([]);
  });
});

describe('RateCardService: admin review', () => {
  it('lets every onboarding reader see drafts but only deciders edit', async () => {
    const s = setup();
    await enqueueAndRun(s);
    const viewer = admin('viewer', [Role.PLATFORM_VIEWER]);
    const view = await s.service.overview(viewer, s.app.id);
    expect(view.canEdit).toBe(false);
    expect(view.imports[0].items).toHaveLength(3);
    for (const role of [Role.PLATFORM_VIEWER, Role.SALES_ADMIN]) {
      await expect(
        s.service.updateItem(admin('x', [role]), s.app.id, s.drafts.rows[0].id, { status: 'ACCEPTED' }),
      ).rejects.toMatchObject({ response: expect.objectContaining({ code: 'RATE_CARD_FORBIDDEN' }) });
    }
    expect((await s.service.overview(admin('co', [Role.CO_FOUNDER]), s.app.id)).canEdit).toBe(true);
  });

  it('never lets the submitting employee review their own rate card', async () => {
    const s = setup();
    await enqueueAndRun(s);
    const self = admin('emp-user', [Role.PLATFORM_ADMIN]);
    expect((await s.service.overview(self, s.app.id)).canEdit).toBe(false);
    await expect(s.service.publish(self, s.app.id, {})).rejects.toMatchObject({ status: 403 });
  });

  it('will not accept an unclear price until a reviewer enters it', async () => {
    const s = setup();
    await enqueueAndRun(s);
    const unclear = s.drafts.rows[2];
    await expect(s.service.updateItem(admin(), s.app.id, unclear.id, { status: 'ACCEPTED' })).rejects.toMatchObject({ status: 422 });
    const edited = await s.service.updateItem(admin(), s.app.id, unclear.id, { priceKind: 'STARTING_AT', priceMin: 15000, durationMinutes: 180 });
    expect(edited).toMatchObject({ priceKind: 'STARTING_AT', priceMin: '15000.00', durationSource: 'REVIEWER', needsReview: false, publishable: true });
    await expect(s.service.updateItem(admin(), s.app.id, unclear.id, { priceKind: 'RANGE', priceMin: 900, priceMax: 500 })).rejects.toMatchObject({ status: 422 });
  });

  it('retries only failed, unavailable or rejected imports', async () => {
    const s = setup();
    await enqueueAndRun(s);
    await expect(s.service.retry(admin(), s.app.id, s.imports.rows[0].id)).rejects.toMatchObject({ status: 409 });
    s.imports.rows[0].status = 'FAILED';
    const view = await s.service.retry(admin(), s.app.id, s.imports.rows[0].id);
    expect(view.imports[0].status).toBe('QUEUED');
  });

  it('after approval adds accepted drafts to the salon, once, without duplicating salon services', async () => {
    const s = setup();
    await enqueueAndRun(s);
    const [haircut, spa] = s.drafts.rows;
    await s.service.updateItem(admin(), s.app.id, haircut.id, { status: 'ACCEPTED' });
    await s.service.updateItem(admin(), s.app.id, spa.id, { status: 'ACCEPTED' });

    s.app.status = 'OWNER_INVITED';
    s.app.salonId = 'salon-1';
    s.services.insert({ salonId: 'salon-1', name: 'haircut' }); // already on the menu (e.g. typed by the employee)
    const result = await s.service.publish(admin(), s.app.id, {});
    expect(result.published).toBe(1);
    expect(result.skippedExisting).toEqual(['Haircut']);
    const created = s.services.rows.find((r) => r.name === 'Hair Spa (Long)')!;
    expect(created).toMatchObject({ salonId: 'salon-1', isActive: true });
    expect(Number(created.price)).toBe(800);
    expect(created.description).toMatch(/₹800 – ₹1,200/);
    expect(s.drafts.rows[1]).toMatchObject({ status: 'PUBLISHED', publishedServiceId: created.id, salonId: 'salon-1' });

    // Retrying the publish adds nothing new.
    await s.service.publish(admin(), s.app.id, {}).catch(() => undefined);
    expect(s.services.rows.filter((r) => r.name === 'Hair Spa (Long)')).toHaveLength(1);
    await expect(s.service.updateItem(admin(), s.app.id, spa.id, { priceMin: 900 })).rejects.toMatchObject({ status: 409 });
  });

  it('before approval adds every priced draft to the application and removes the default service', async () => {
    const s = setup();
    await enqueueAndRun(s);
    s.appServices.insert({ applicationId: s.app.id, serviceName: 'Services from menu photo', normalizedKey: 'default', sortOrder: 0 });
    // A hand-typed row is replaced by what the menu photo says.
    s.appServices.insert({ applicationId: s.app.id, serviceName: 'Typed by hand', normalizedKey: 'typed', sortOrder: 1, sourceType: 'MANUAL' });
    const [haircut, spa, bridal] = s.drafts.rows;
    const result = await s.service.publish(admin('co', [Role.CO_FOUNDER]), s.app.id, { acceptPending: true });
    expect(result.published).toBe(2);
    expect(s.appServices.rows.map((r) => [r.serviceName, Number(r.basePrice), r.durationMinutes, r.confirmedByEmployee])).toEqual([
      ['Haircut', 200, 30, true],
      ['Hair Spa (Long)', 800, spa.durationMinutes, true],
    ]);
    expect(s.appServices.rows[1].description).toMatch(/₹800 – ₹1,200/);
    expect(s.services.rows).toHaveLength(0); // the salon does not exist yet
    expect([haircut.status, spa.status, bridal.status]).toEqual(['PUBLISHED', 'PUBLISHED', 'PENDING']);
    expect(s.app.version).toBe(2);
    expect(s.reviews.rows[0]).toMatchObject({ reviewerId: 'co', decision: 'NOTE', comments: '2 service(s) added from the menu photo' });
    // The unpriced one is added later, after the reviewer enters its price.
    await s.service.updateItem(admin(), s.app.id, bridal.id, { priceKind: 'FIXED', priceMin: 15000, durationMinutes: 180 });
    expect((await s.service.publish(admin(), s.app.id, { acceptPending: true })).published).toBe(1);
    expect(s.appServices.rows).toHaveLength(3);
  });

  it('does not add services while the application is back with the employee', async () => {
    const s = setup();
    await enqueueAndRun(s);
    s.app.status = 'CHANGES_REQUESTED';
    await expect(s.service.publish(admin(), s.app.id, { acceptPending: true })).rejects.toMatchObject({ status: 409 });
    expect(s.appServices.rows).toHaveLength(0);
  });

  it('puts cleanly read services on a live shop by itself, and leaves doubtful ones as drafts', async () => {
    const s = setup(reader([RATE_CARD]), true);
    s.app.status = 'OWNER_INVITED';
    s.app.salonId = 'salon-1';
    s.services.insert({ salonId: 'salon-1', name: 'haircut' });
    await enqueueAndRun(s);
    expect(s.services.rows.map((r) => r.name)).toEqual(['haircut', 'Hair Spa (Long)']);
    expect(s.drafts.rows.map((d) => d.status)).toEqual(['PENDING', 'PUBLISHED', 'PENDING']);
  });

  it('before approval puts cleanly read services on the application by itself', async () => {
    const s = setup(reader([RATE_CARD]), true);
    await enqueueAndRun(s);
    expect(s.appServices.rows.map((r) => r.serviceName)).toEqual(['Haircut', 'Hair Spa (Long)']);
    expect(s.services.rows).toHaveLength(0);
  });

  it('the automatic add keeps hand-typed services and removes only the placeholder', async () => {
    const s = setup(reader([RATE_CARD]), true);
    s.appServices.insert({ applicationId: s.app.id, serviceName: 'Services from menu photo', normalizedKey: 'default', sortOrder: 0, sourceType: 'MANUAL' });
    s.appServices.insert({ applicationId: s.app.id, serviceName: 'Typed by hand', normalizedKey: 'typed', sortOrder: 1, sourceType: 'MANUAL' });
    await enqueueAndRun(s);
    expect(s.appServices.rows.map((r) => r.serviceName)).toEqual(['Typed by hand', 'Haircut', 'Hair Spa (Long)']);
  });

  it('the automatic add holds "(free)" combo offers for a reviewer', async () => {
    const combo = { service: 'Haircut + Eyebrow (free)', gender: 'WOMEN', isSalonOrSpaService: true, priceKind: 'FIXED', priceText: '200', priceMin: 200, priceMax: null, durationText: '30 min' };
    const card = JSON.parse(RATE_CARD);
    const s = setup(reader([JSON.stringify({ ...card, items: [...card.items, combo] })]), true);
    s.app.salonId = 'salon-1';
    s.app.status = 'OWNER_INVITED';
    await enqueueAndRun(s);
    expect(s.services.rows.map((r) => r.name)).toEqual(['Haircut', 'Hair Spa (Long)']);
    expect(s.drafts.rows.find((d) => d.serviceName === combo.service)?.status).toBe('PENDING');
  });

  it('with the automatic add off, nothing is published without an explicit publish', async () => {
    const s = setup();
    await enqueueAndRun(s);
    s.app.salonId = 'salon-1';
    await s.service.updateItem(admin(), s.app.id, s.drafts.rows[0].id, { status: 'ACCEPTED' });
    expect(s.services.rows).toHaveLength(0);
  });
});
