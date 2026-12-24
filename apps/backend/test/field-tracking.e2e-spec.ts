import { createHash, randomUUID } from 'crypto';
import { mkdtempSync, rmSync } from 'fs';
import { tmpdir } from 'os';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import sharp from 'sharp';
import request from 'supertest';
import type { App } from 'supertest/types';
import {
  FIELD_DEFAULT_SETTINGS,
  FIELD_SESSION_HEADER,
  Role,
  SessionAudience,
  type FieldFlagDto,
  type FieldLiveDto,
  type FieldOverviewDto,
  type FieldPerformanceRow,
  type FieldRouteDto,
  type FieldVisitDto,
} from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { TokenService } from '../src/auth/services/token.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { FieldMaintenanceService } from '../src/field-tracking/field-maintenance.service';
import { PrismaService } from '../src/prisma/prisma.service';

process.env.JWT_ACCESS_SECRET ??= 'field-e2e-only-jwt-secret';
process.env.TOTP_ENCRYPTION_KEY ??= 'field-e2e-only-encryption-secret';

const parsed = (() => {
  try {
    return new URL(process.env.DATABASE_URL ?? '');
  } catch {
    return null;
  }
})();
const DISPOSABLE =
  !!parsed &&
  ['localhost', '127.0.0.1'].includes(parsed.hostname) &&
  parsed.pathname.endsWith('_e2e');
const maybe = DISPOSABLE ? describe : describe.skip;
const run = Math.random().toString(36).slice(2, 8);

/** A Wednesday, 15:00 in India: inside the default working hours, whenever the tests run. */
const NOW = new Date('2026-12-23T15:00:00+05:30');
const TODAY = '2026-12-23';
const min = (n: number) => new Date(NOW.getTime() + n * 60_000);
/** A quiet spot nobody else's test data uses; `north` metres above it. */
const base = { lat: 24 + Math.random(), lng: 73 + Math.random() };
const north = (metres: number) => ({
  lat: base.lat + metres / 111_195,
  lng: base.lng,
});

maybe('Field sales tracking (authenticated, disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let maintenance: FieldMaintenanceService;
  let dir: string;
  /** Signed per call: the tests move the clock further than a sign-in lasts. */
  const tok: Record<string, () => string> = {};
  const profile: Record<string, string> = {};
  const users: string[] = [];
  let salonId = '';
  let cityName = '';

  const api = (
    method: 'get' | 'post' | 'put' | 'patch',
    path: string,
    who?: string,
  ) => {
    const r = request(app.getHttpServer())[method](
      `/api/v1/field-tracking/${path}`,
    );
    return who ? r.set('Authorization', `Bearer ${tok[who]()}`) : r;
  };
  const upload = (token: string, body: object) =>
    api('post', 'ingest').set(FIELD_SESSION_HEADER, token).send(body);
  const point = (at: Date, metres: number, extra: object = {}) => ({
    at: at.toISOString(),
    ...north(metres),
    accuracy: 8,
    speed: 1,
    motion: 'MOVING',
    ...extra,
  });
  const batch = (points: object[], events: object[] = []) => ({
    sentAt: new Date().toISOString(),
    points,
    events,
  });
  const startBody = (deviceId = 'device-0001') => ({
    deviceId,
    platform: 'android',
    permission: 'GRANTED',
    gpsEnabled: true,
  });
  const flagsOf = async (who: string) =>
    (
      await api(
        'get',
        `admin/flags?from=${TODAY}&to=${TODAY}&employeeId=${profile[who]}`,
        'admin',
      ).expect(200)
    ).body as FieldFlagDto[];
  let seed = 0;
  /** A different, busy picture every time. */
  const photo = (label = '') => {
    const s = ++seed;
    // Tiles of pseudo-random colour: stripes would all look alike to the similar-photo check.
    const shade = (n: number) =>
      createHash('sha256').update(`${s}:${n}`).digest('hex').slice(0, 6);
    const bars = Array.from(
      { length: 48 },
      (_, i) =>
        `<rect x="${(i % 8) * 105}" y="${Math.floor(i / 8) * 100}" width="105" height="100" fill="#${shade(i)}"/>`,
    ).join('');
    return sharp(
      Buffer.from(
        `<svg xmlns="http://www.w3.org/2000/svg" width="840" height="600">${label ? '<rect width="840" height="600" fill="white"/>' : bars}<text x="40" y="320" font-size="90" font-family="Arial" font-weight="bold">${label}</text></svg>`,
      ),
    )
      .jpeg()
      .toBuffer();
  };
  const capture = (
    who: string,
    body: Buffer,
    at: Date,
    metres: number,
    extra: Record<string, string> = {},
  ) =>
    api('post', 'visits', who)
      .field({
        captureId: randomUUID(),
        lat: String(north(metres).lat),
        lng: String(north(metres).lng),
        accuracy: '9',
        capturedAt: at.toISOString(),
        sentAt: new Date().toISOString(),
        ...extra,
      })
      .attach('photo', body, { filename: 'v.jpg', contentType: 'image/jpeg' });

  async function account(
    label: string,
    roles: Role[],
    audience: SessionAudience,
  ) {
    const user = await prisma.user.create({
      data: {
        email: `field-${run}-${label}@example.test`,
        emailVerifiedAt: new Date(),
      },
    });
    users.push(user.id);
    for (const role of roles)
      await prisma.userRole.create({ data: { userId: user.id, role } });
    if (roles.includes(Role.FIELD_EXECUTIVE))
      profile[label] = (
        await prisma.employeeProfile.create({
          data: {
            userId: user.id,
            employeeCode: `FT-${run}-${label}`,
            fullName: `Field ${label} ${run}`,
            territory: `Zone ${run}`,
          },
        })
      ).id;
    tok[label] = () =>
      app.get(TokenService).signAccessToken(user.id, roles, audience);
  }
  const enroll = (who: string, body: object = { enabled: true }) =>
    api('put', `admin/employees/${profile[who]}`, 'admin')
      .send(body)
      .expect(200);
  async function onDuty(who: string, deviceId?: string) {
    await enroll(who);
    await api('post', 'notice', who).expect(200);
    const r = await api('post', 'sessions', who)
      .send(startBody(deviceId))
      .expect(201);
    const { sessionId, token } = r.body as { sessionId: string; token: string };
    // The working day began two hours ago.
    await prisma.fieldTrackingSession.update({
      where: { id: sessionId },
      data: { startedAt: min(-120) },
    });
    return { sessionId, token };
  }

  beforeAll(async () => {
    jest.useFakeTimers({
      now: NOW,
      doNotFake: [
        'hrtime',
        'nextTick',
        'performance',
        'queueMicrotask',
        'setImmediate',
        'clearImmediate',
        'setInterval',
        'clearInterval',
        'setTimeout',
        'clearTimeout',
      ],
    });
    dir = mkdtempSync(join(tmpdir(), 'field-private-'));
    process.env.PRIVATE_STORAGE_DIR = dir;
    process.env.FIELD_TRACKING_ENABLED = 'true';
    delete process.env.FIELD_TRACKING_OCR_ENABLED;
    const ref = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = ref.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    maintenance = app.get(FieldMaintenanceService);
    await prisma.fieldTrackingSettings.deleteMany();
    // Photos of an earlier run would rightly count as duplicates.
    await prisma.fieldVisitCapture.deleteMany();
    for (const e of ['ana', 'bela', 'chi', 'dev', 'eli', 'fay', 'gul'])
      await account(e, [Role.FIELD_EXECUTIVE], SessionAudience.EMPLOYEE);
    await account('admin', [Role.PLATFORM_ADMIN], SessionAudience.ADMIN);
    await account('sales', [Role.SALES_ADMIN], SessionAudience.ADMIN);
    await account('viewer', [Role.PLATFORM_VIEWER], SessionAudience.ADMIN);
    await account('hr', [Role.HR_ADMIN], SessionAudience.ADMIN);
    await account('customer', [Role.CUSTOMER], SessionAudience.CUSTOMER);
    await account('owner', [Role.SALON_OWNER], SessionAudience.STAFF);
    const city = await prisma.city.create({
      data: {
        name: `Fieldpur ${run}`,
        slug: `fieldpur-${run}`,
        countryCode: 'IN',
        state: 'Test',
        country: 'India',
      },
    });
    cityName = city.name;
    const salon = await prisma.salon.create({
      data: {
        ownerUserId: users[users.length - 1],
        name: `Urban Edge ${run}`,
        slug: `urban-edge-${run}`,
        cityId: city.id,
        addressLine: '1 Test Road',
        status: 'ACTIVE',
        ...north(0),
      },
    });
    salonId = salon.id;
  });

  afterAll(async () => {
    await app?.close();
    rmSync(dir, { recursive: true, force: true });
    jest.useRealTimers();
  });

  describe('who may be tracked', () => {
    it('answers nothing while the feature is off', async () => {
      process.env.FIELD_TRACKING_ENABLED = 'false';
      try {
        const r = await api('get', 'me', 'ana').expect(404);
        expect(r.body.error.code).toBe('FIELD_TRACKING_DISABLED');
        await api('get', 'admin/live', 'admin').expect(404);
        await upload('x', batch([])).expect(404);
      } finally {
        process.env.FIELD_TRACKING_ENABLED = 'true';
      }
    });

    it.each(['customer', 'owner', 'admin', 'viewer'])(
      'refuses a %s on every employee route',
      async (who) => {
        await api('get', 'me', who).expect(403);
        await api('post', 'notice', who).expect(403);
        await api('post', 'sessions', who).send(startBody()).expect(403);
        await capture(who, await photo(), min(0), 0).expect(403);
      },
    );

    it('refuses to enrol anyone who is not a field employee', async () => {
      const p = await prisma.employeeProfile.create({
        data: {
          userId: users[users.length - 2],
          employeeCode: `FT-${run}-cust`,
          fullName: 'Not field staff',
        },
      });
      await api('put', `admin/employees/${p.id}`, 'admin')
        .send({ enabled: true })
        .expect(404);
    });

    it('needs sign-in, enrolment, the notice and working hours, in that order', async () => {
      await api('get', 'me').expect(401);
      const start = async (code: string, status: number) =>
        expect(
          (
            await api('post', 'sessions', 'ana')
              .send(startBody())
              .expect(status)
          ).body.error.code,
        ).toBe(code);
      await start('FIELD_TRACKING_NOT_ENROLLED', 403);
      await enroll('ana');
      await start('FIELD_TRACKING_NOTICE_REQUIRED', 409);
      expect(
        (await capture('ana', await photo(), min(-1), 0).expect(409)).body.error
          .code,
      ).toBe('FIELD_TRACKING_NOTICE_REQUIRED');
      const me = await api('post', 'notice', 'ana').expect(200);
      expect(me.body).toMatchObject({
        enrolled: true,
        withinHours: true,
        notice: { accepted: true },
        endsAt: new Date(`${TODAY}T19:00:00+05:30`).toISOString(),
      });
      await enroll('ana', {
        enabled: true,
        hours: { start: '10:00', end: '14:00', days: [3] },
      });
      await start('FIELD_TRACKING_OUTSIDE_HOURS', 409);
      await enroll('ana', { enabled: true, hours: null });
      await api('post', 'sessions', 'ana').send(startBody()).expect(201);
      expect(
        await prisma.fieldLocationPoint.count({
          where: { session: { employeeProfileId: profile.ana } },
        }),
      ).toBe(0);
    });

    it('keeps one session per employee and resumes it on the same phone', async () => {
      const again = await api('post', 'sessions', 'ana')
        .send(startBody())
        .expect(201);
      const other = await api('post', 'sessions', 'ana')
        .send(startBody('device-0002'))
        .expect(201);
      const rows = await prisma.fieldTrackingSession.findMany({
        where: { employeeProfileId: profile.ana },
        orderBy: { startedAt: 'asc' },
      });
      expect(rows).toHaveLength(2);
      expect(rows.find((r) => r.id === again.body.sessionId)?.endReason).toBe(
        'REPLACED',
      );
      expect(
        rows.find((r) => r.id === other.body.sessionId)?.endedAt,
      ).toBeNull();
      expect(JSON.stringify(rows)).not.toContain(other.body.token);
    });
  });

  describe('location upload', () => {
    let s: { sessionId: string; token: string };
    beforeAll(async () => {
      s = await onDuty('bela');
    });

    it('rejects a missing, wrong or sign-in token', async () => {
      await api('post', 'ingest').send(batch([])).expect(401);
      await upload('nope', batch([])).expect(401);
      await upload(tok.bela(), batch([])).expect(401);
    });

    it('stores points once, ignores those outside the session, and measures distance', async () => {
      const points = Array.from({ length: 11 }, (_, i) =>
        point(min(-100 + i), i * 100),
      );
      const body = batch([
        point(min(-300), 0), // before work
        point(min(30), 0), // in the future
        ...points,
      ]);
      expect((await upload(s.token, body).expect(200)).body).toEqual({
        accepted: 11,
        ignored: 2,
        active: true,
      });
      expect((await upload(s.token, body).expect(200)).body.accepted).toBe(0);
      const row = await prisma.fieldTrackingSession.findUniqueOrThrow({
        where: { id: s.sessionId },
      });
      expect(row.distanceMeters).toBeCloseTo(1000, -1);
      expect(row.city).toBe(cityName);
      expect(row.lastPointAt).toEqual(min(-90));
    });

    it('fits in points that arrive late, without moving the live position back', async () => {
      await upload(
        s.token,
        batch([point(min(-60), 3000), point(min(-59), 3100)]),
      ).expect(200);
      await upload(
        s.token,
        batch([point(min(-75), 2000), point(min(-70), 2500)]),
      ).expect(200);
      const row = await prisma.fieldTrackingSession.findUniqueOrThrow({
        where: { id: s.sessionId },
      });
      expect(row.distanceMeters).toBeCloseTo(3100, -1);
      expect(row.lastPointAt).toEqual(min(-59));
      expect(row.pointCount).toBe(15);
    });

    it('two copies of one upload at the same moment store one set', async () => {
      const body = batch([point(min(-50), 3150), point(min(-49), 3200)]);
      const r = await Promise.all([
        upload(s.token, body),
        upload(s.token, body),
      ]);
      expect(r.map((x) => x.status)).toEqual([200, 200]);
      expect(r.reduce((a, x) => a + (x.body.accepted as number), 0)).toBe(2);
    });

    it('flags fake GPS, impossible speed and a wrong clock for review, once', async () => {
      const body = batch([
        point(min(-40), 3200, { mocked: true }),
        point(min(-39), 3200),
        point(min(-38), 90_000),
      ]);
      await upload(s.token, body).expect(200);
      await upload(s.token, body).expect(200);
      await upload(s.token, {
        ...batch([]),
        sentAt: min(-90).toISOString(),
      }).expect(200);
      const flags = await flagsOf('bela');
      expect(flags.map((f) => f.type).sort()).toEqual([
        'CLOCK_MISMATCH',
        'IMPOSSIBLE_SPEED',
        'MOCK_LOCATION',
      ]);
      expect(flags.every((f) => f.status === 'OPEN')).toBe(true);
    });

    it('records permission and GPS changes and shows tracking as disabled', async () => {
      await upload(
        s.token,
        batch([], [{ type: 'GPS_DISABLED', at: min(-5).toISOString() }]),
      ).expect(200);
      const live = (
        await api(
          'get',
          `admin/live?employeeId=${profile.bela}`,
          'admin',
        ).expect(200)
      ).body as FieldLiveDto;
      expect(live.employees[0]).toMatchObject({
        status: 'TRACKING_DISABLED',
        reason: 'Phone location is off',
      });
      expect(live.alerts.map((a) => a.type)).toContain('GPS_DISABLED');
      expect((await flagsOf('bela')).map((f) => f.type)).toContain(
        'GPS_DISABLED',
      );
    });

    it('stops at sign-out: later positions are refused, earlier ones still sync', async () => {
      await api('post', `sessions/${s.sessionId}/end`, 'chi')
        .send({ reason: 'LOGOUT' })
        .expect(404);
      await api('post', `sessions/${s.sessionId}/end`, 'bela')
        .send({ reason: 'LOGOUT' })
        .expect(200);
      jest.setSystemTime(min(10));
      const r = await upload(
        s.token,
        batch([point(min(-10), 3300), point(min(5), 3400)]),
      ).expect(200);
      expect(r.body).toEqual({ accepted: 1, ignored: 1, active: false });
      jest.setSystemTime(min(73 * 60));
      await upload(s.token, batch([point(min(-9), 3300)])).expect(401);
      jest.setSystemTime(NOW);
    });

    it('stops at once when an admin switches the employee off or the account is blocked', async () => {
      const c = await onDuty('chi');
      await enroll('chi', { enabled: false });
      await upload(c.token, batch([point(min(-1), 0)])).expect(403);
      const e = await onDuty('eli');
      const { userId } = await prisma.employeeProfile.findUniqueOrThrow({
        where: { id: profile.eli },
      });
      await prisma.userRole.deleteMany({ where: { userId } });
      await upload(e.token, batch([point(min(-1), 0)])).expect(403);
      const rows = await prisma.fieldTrackingSession.findMany({
        where: { id: { in: [c.sessionId, e.sessionId] } },
        include: { points: true },
      });
      expect(rows.map((r) => [r.endReason, r.points.length])).toEqual([
        ['SWITCHED_OFF', 0],
        ['SWITCHED_OFF', 0],
      ]);
    });
  });

  describe('storefront visits', () => {
    let first: Buffer;
    beforeAll(async () => {
      await onDuty('dev');
      first = await photo();
    });

    it('matches the registered salon and is safe to send twice', async () => {
      const captureId = randomUUID();
      const send = () => capture('dev', first, min(-60), 30, { captureId });
      const a = await send().expect(201);
      expect(a.body).toMatchObject({
        shopName: `Urban Edge ${run}`,
        matched: 'SALON',
        distanceMeters: 30,
      });
      const b = await send().expect(201);
      expect(b.body.visitId).toBe(a.body.visitId);
      const visit = await prisma.employeeCrmVisit.findUniqueOrThrow({
        where: { id: a.body.visitId as string },
        include: { capture: true },
      });
      expect(visit.employeeProfileId).toBe(profile.dev);
      expect(visit.capture).toMatchObject({ salonId, withinGeofence: true });
    });

    it('links a prospect on the map and leaves an unknown shop unregistered', async () => {
      const lead = await prisma.employeeCrmLead.create({
        data: {
          employeeProfileId: profile.dev,
          shopName: `Prospect ${run}`,
          city: cityName,
          latitude: north(2000).lat,
          longitude: north(2000).lng,
          createdAt: min(-300),
        },
      });
      const a = await capture('dev', await photo(), min(-45), 2020).expect(201);
      expect(a.body).toMatchObject({
        matched: 'LEAD',
        shopName: `Prospect ${run}`,
      });
      expect(
        await prisma.crmLeadActivity.count({ where: { leadId: lead.id } }),
      ).toBe(1);
      const b = await capture('dev', await photo(), min(-30), 4000).expect(201);
      expect(b.body.matched).toBe('NONE');
      expect(await flagsOf('dev')).toEqual([]);
    });

    it('flags a reused photo, a repeated visit and visits too close together', async () => {
      await capture('dev', first, min(-29), 10).expect(201);
      const types = (await flagsOf('dev')).map((f) => f.type).sort();
      expect(types).toEqual([
        'DUPLICATE_PHOTO',
        'RAPID_VISITS',
        'REPEATED_VISIT',
      ]);
    });

    it('spots the same picture after it was re-saved smaller', async () => {
      const copy = await sharp(first)
        .resize(500)
        .jpeg({ quality: 50 })
        .toBuffer();
      const r = await capture('dev', copy, min(-1), 9000).expect(201);
      const mine = (await flagsOf('dev')).filter(
        (f) => f.visitId === r.body.visitId,
      );
      expect(mine.map((f) => f.type)).toEqual(['SIMILAR_PHOTO']);
    });

    it('refuses files that are not a camera photo, old photos and missing photos', async () => {
      const bad = async (body: Buffer, at = min(-1)) =>
        expect(
          (await capture('dev', body, at, 0).expect(400)).body.error.code,
        ).toBe('FIELD_TRACKING_BAD_PHOTO');
      await bad(Buffer.from('<html>not a photo</html>'));
      await bad(await sharp(first).png().toBuffer());
      await bad(first, min(-73 * 60));
      await api('post', 'visits', 'dev').field({ captureId: 'x' }).expect(400);
      await capture('gul', first, min(-1), 0).expect(403);
    });

    it('works out the time at the salon from points that arrive after the photo', async () => {
      const f = await onDuty('fay');
      const r = await capture('fay', await photo(), min(-60), 20).expect(201);
      await upload(
        f.token,
        batch([
          point(min(-75), 1500),
          point(min(-70), 30),
          point(min(-62), 20, { motion: 'STATIONARY', speed: 0 }),
          point(min(-50), 25, { motion: 'STATIONARY', speed: 0 }),
          point(min(-45), 1200),
        ]),
      ).expect(200);
      const list = (
        await api(
          'get',
          `admin/visits?from=${TODAY}&to=${TODAY}&employeeId=${profile.fay}`,
          'sales',
        ).expect(200)
      ).body as FieldVisitDto[];
      expect(list.find((v) => v.id === r.body.visitId)).toMatchObject({
        durationMinutes: 20,
        salonId,
        openFlags: 0,
      });
      // A visit claimed 9 km from where the phone was.
      const fake = await capture('fay', await photo(), min(-45), 9000).expect(
        201,
      );
      expect(
        (await flagsOf('fay'))
          .filter((x) => x.visitId === fake.body.visitId)
          .map((x) => x.type),
      ).toContain('ROUTE_MISMATCH');
    });

    it('reads the salon name from the photo and picks the right neighbour', async () => {
      process.env.FIELD_TRACKING_OCR_ENABLED = 'true';
      const { cityId, ownerUserId } = await prisma.salon.findUniqueOrThrow({
        where: { id: salonId },
      });
      const next = await prisma.salon.create({
        data: {
          ownerUserId,
          cityId,
          name: 'Golden Scissors',
          slug: `golden-${run}`,
          addressLine: '2 Test Road',
          status: 'ACTIVE',
          ...north(60),
        },
      });
      const r = await capture(
        'fay',
        await photo('GOLDEN SCISSORS'),
        min(-2),
        25,
      ).expect(201);
      expect(r.body.shopName).toBe(`Urban Edge ${run}`); // nearest, until the board is read
      let row = await prisma.fieldVisitCapture.findUniqueOrThrow({
        where: { visitId: r.body.visitId as string },
      });
      for (let i = 0; i < 100 && row.ocrStatus === 'PENDING'; i++) {
        await new Promise((done) => setTimeout(done, 200));
        row = await prisma.fieldVisitCapture.findUniqueOrThrow({
          where: { visitId: row.visitId },
        });
      }
      process.env.FIELD_TRACKING_OCR_ENABLED = 'false';
      expect(row).toMatchObject({ ocrStatus: 'DONE', salonId: next.id });
      expect(row.ocrMatch).toBeGreaterThan(0.75);
    });
  });

  describe('interruptions', () => {
    afterAll(() => jest.setSystemTime(NOW));

    it('raises an alert, explains it when the phone was only offline, and ends the day on time', async () => {
      const g = await onDuty('gul');
      await upload(g.token, batch([point(min(-1), 0)])).expect(200);
      jest.setSystemTime(min(25));
      await maintenance.sweep();
      await maintenance.sweep();
      let flags = await flagsOf('gul');
      expect(flags.map((f) => [f.type, f.severity])).toEqual([
        ['TRACKING_INTERRUPTED', 'MEDIUM'],
      ]);
      jest.setSystemTime(min(40));
      await upload(
        g.token,
        batch([10, 20, 30, 39].map((m) => point(min(m), m * 50))),
      ).expect(200);
      flags = await flagsOf('gul');
      expect(flags).toHaveLength(1);
      expect(flags[0]).toMatchObject({ severity: 'LOW', status: 'OPEN' });
      expect(flags[0].detail).toMatch(/without internet/);

      jest.setSystemTime(min(5 * 60)); // 20:00, after work
      await maintenance.sweep();
      const row = await prisma.fieldTrackingSession.findUniqueOrThrow({
        where: { id: g.sessionId },
      });
      expect(row).toMatchObject({
        endReason: 'WORK_HOURS_END',
        endedAt: new Date(`${TODAY}T19:00:00+05:30`),
      });
      const live = (
        await api(
          'get',
          `admin/live?employeeId=${profile.gul}`,
          'admin',
        ).expect(200)
      ).body as FieldLiveDto;
      expect(live.employees[0].status).toBe('OFF_DUTY');
      await api('post', 'sessions', 'gul').send(startBody()).expect(409);
      jest.setSystemTime(NOW);
    });
  });

  describe('admin side', () => {
    const paths = () => [
      'admin/me',
      'admin/live',
      'admin/overview',
      'admin/visits',
      'admin/flags',
      'admin/reports',
      'admin/reports/export',
      `admin/routes/${profile.fay}?date=${TODAY}`,
    ];

    it.each(['customer', 'owner', 'ana', 'viewer', 'hr'])(
      'is closed to %s',
      async (who) => {
        for (const p of paths()) await api('get', p, who).expect(403);
        await api('put', `admin/employees/${profile.ana}`, who)
          .send({ enabled: true })
          .expect(403);
      },
    );

    it('sends valid JSON from every endpoint', async () => {
      for (const p of paths().filter((x) => !x.endsWith('export'))) {
        const r = await api('get', p, 'admin').expect(200);
        expect(() => JSON.stringify(r.body)).not.toThrow();
        expect(r.headers['content-type']).toMatch(/json/);
      }
    });

    it('lets sales managers look but not configure, and admins can close it to them', async () => {
      await api('get', 'admin/live', 'sales').expect(200);
      await api('put', 'admin/settings', 'sales')
        .send(FIELD_DEFAULT_SETTINGS)
        .expect(403);
      await api('put', `admin/employees/${profile.ana}`, 'sales')
        .send({ enabled: true })
        .expect(403);
      await api('put', 'admin/settings', 'admin')
        .send({ ...FIELD_DEFAULT_SETTINGS, salesManagersCanView: false })
        .expect(200);
      await api('get', 'admin/live', 'sales').expect(403);
      await api('put', 'admin/settings', 'admin')
        .send(FIELD_DEFAULT_SETTINGS)
        .expect(200);
      await api('put', 'admin/settings', 'admin')
        .send({ ...FIELD_DEFAULT_SETTINGS, workEnd: '08:00' })
        .expect(400);
    });

    it('plays back a route and records who looked', async () => {
      const r = (
        await api(
          'get',
          `admin/routes/${profile.fay}?date=${TODAY}`,
          'sales',
        ).expect(200)
      ).body as FieldRouteDto;
      expect(r.points).toHaveLength(5);
      expect(r.points.map((p) => p.at)).toEqual(
        [...r.points.map((p) => p.at)].sort(),
      );
      expect(r.visits.length).toBeGreaterThanOrEqual(2);
      expect(
        await prisma.auditLog.count({
          where: { action: 'FIELD_ROUTE_VIEWED', entityId: profile.fay },
        }),
      ).toBeGreaterThan(0);
    });

    it('serves photos only to those allowed', async () => {
      const [v] = (
        await api(
          'get',
          `admin/visits?from=${TODAY}&to=${TODAY}&employeeId=${profile.dev}`,
          'admin',
        ).expect(200)
      ).body as FieldVisitDto[];
      const r = await api('get', `admin/visits/${v.id}/photo`, 'admin').expect(
        200,
      );
      expect(r.headers['content-type']).toBe('image/jpeg');
      expect(r.headers['cache-control']).toContain('no-store');
      await api('get', `admin/visits/${v.id}/photo`, 'dev').expect(403);
      await api('get', `admin/visits/${v.id}/photo`).expect(401);
    });

    it('counts visits, salons and CRM results, and filters', async () => {
      await prisma.employeeCrmLead.updateMany({
        where: { shopName: `Prospect ${run}` },
        data: {
          onboardedAt: min(-5),
          onboardedSalonId: salonId,
          status: 'ONBOARDED',
        },
      });
      const q = `from=${TODAY}&to=${TODAY}&employeeId=${profile.dev}`;
      const o = (await api('get', `admin/overview?${q}`, 'admin').expect(200))
        .body as FieldOverviewDto;
      expect(o.totals).toMatchObject({
        visits: 5,
        uniqueSalons: 4,
        newLeads: 1,
        onboarded: 1,
        activated: 1,
        visitedLeads: 1,
        visitConversionPercent: 100,
      });
      for (const period of ['daily', 'weekly', 'monthly']) {
        const rows = (
          await api(
            'get',
            `admin/reports?${q}&period=${period}`,
            'admin',
          ).expect(200)
        ).body as FieldPerformanceRow[];
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({
          visits: 5,
          period: { daily: TODAY, weekly: '2026-12-21', monthly: '2026-12' }[
            period
          ],
        });
      }
      const count = async (extra: string) =>
        (
          (
            await api(
              'get',
              `admin/visits?from=${TODAY}&to=${TODAY}&${extra}`,
              'admin',
            ).expect(200)
          ).body as unknown[]
        ).length;
      expect(
        await count(`territory=${encodeURIComponent(`zone ${run}`)}`),
      ).toBeGreaterThanOrEqual(7);
      expect(await count('territory=Nowhere')).toBe(0);
      expect(
        await count(`city=${encodeURIComponent(cityName)}`),
      ).toBeGreaterThanOrEqual(7);
      expect(await count('city=Atlantis')).toBe(0);
      await api(
        'get',
        'admin/visits?from=2026-12-24&to=2026-12-20',
        'admin',
      ).expect(400);
      await api(
        'get',
        'admin/visits?from=2020-01-01&to=2026-12-20',
        'admin',
      ).expect(400);
    });

    it('exports Excel and CSV, keeping formulas harmless', async () => {
      const visit = await prisma.employeeCrmVisit.findFirstOrThrow({
        where: { employeeProfileId: profile.fay },
      });
      await prisma.employeeCrmVisit.update({
        where: { id: visit.id },
        data: { shopName: '=HYPERLINK("http://x")' },
      });
      for (const dataset of ['performance', 'visits', 'flags']) {
        const q = `admin/reports/export?from=${TODAY}&to=${TODAY}&dataset=${dataset}`;
        const x = await api('get', `${q}&format=xlsx`, 'admin')
          .buffer(true)
          .parse((res, done) => {
            const parts: Buffer[] = [];
            res.on('data', (c: Buffer) => parts.push(c));
            res.on('end', () => done(null, Buffer.concat(parts)));
          })
          .expect(200);
        expect((x.body as Buffer).subarray(0, 2).toString()).toBe('PK');
        const csv = await api('get', `${q}&format=csv`, 'admin').expect(200);
        expect(csv.text).toContain('Employee');
        if (dataset === 'visits') expect(csv.text).toContain(`"'=HYPERLINK(`);
      }
    });

    it('never decides on its own: a person clears or confirms, and that is recorded', async () => {
      const [flag] = await flagsOf('dev');
      await api('patch', `admin/flags/${flag.id}`, 'sales')
        .send({ status: 'CLEARED', note: 'Same shop, second floor' })
        .expect(200);
      const after = (await flagsOf('dev')).find((f) => f.id === flag.id);
      expect(after).toMatchObject({
        status: 'CLEARED',
        reviewNote: 'Same shop, second floor',
        reviewedBy: `field-${run}-sales@example.test`,
      });
      await api('patch', `admin/flags/${flag.id}`, 'dev')
        .send({ status: 'CLEARED' })
        .expect(403);
    });
  });

  it('deletes old routes and photos and keeps the totals', async () => {
    const before = await prisma.fieldTrackingSession.findFirstOrThrow({
      where: { employeeProfileId: profile.fay },
    });
    await maintenance.purge(min(91 * 24 * 60));
    expect(
      await prisma.fieldLocationPoint.count({
        where: { sessionId: before.id },
      }),
    ).toBe(0);
    const after = await prisma.fieldTrackingSession.findUniqueOrThrow({
      where: { id: before.id },
    });
    expect(after).toMatchObject({
      lastLat: null,
      distanceMeters: before.distanceMeters,
    });
    const photos = () =>
      prisma.fieldVisitCapture.count({
        where: { employeeProfileId: profile.fay, photoKey: { not: null } },
      });
    expect(await photos()).toBeGreaterThan(0);
    await maintenance.purge(min(181 * 24 * 60));
    expect(await photos()).toBe(0);
  });
});
