/**
 * Every Visitor Intelligence response must survive JSON serialisation. Postgres bigint columns arrive as JS
 * BigInt, which JSON.stringify rejects, so one unconverted column turns a whole tab into "Something went wrong".
 * Runs against a disposable migrated database (VI_TEST_DATABASE_URL), like visitor-intel.integration.spec.ts.
 */
import { randomUUID } from 'node:crypto';
import {
  VI_CAPABILITIES,
  VI_REPORT_TYPES,
  resolveViRange,
  type ViFilters,
} from '@barbercue/shared';
import type { ViActor } from './vi-access.service';

const url = process.env.VI_TEST_DATABASE_URL;
if (url) process.env.DATABASE_URL = url;
process.env.VI_DEMO_DATA_ENABLED = 'true';

/* eslint-disable @typescript-eslint/no-require-imports */
const { PrismaService } =
  require('../prisma/prisma.service') as typeof import('../prisma/prisma.service');
const { ViConfigService } =
  require('./vi-config.service') as typeof import('./vi-config.service');
const { ViIngestService } =
  require('./vi-ingest.service') as typeof import('./vi-ingest.service');
const { ViAnalyticsService, VI_BREAKDOWN_DIMS, VI_FUNNELS } =
  require('./vi-analytics.service') as typeof import('./vi-analytics.service');
const { ViMaintenanceService } =
  require('./vi-maintenance.service') as typeof import('./vi-maintenance.service');
const { ViSegmentsService } =
  require('./vi-segments.service') as typeof import('./vi-segments.service');
const { ViAlertsService } =
  require('./vi-alerts.service') as typeof import('./vi-alerts.service');
const { ViCampaignsService } =
  require('./vi-campaigns.service') as typeof import('./vi-campaigns.service');
const { ViInsightsService } =
  require('./vi-insights.service') as typeof import('./vi-insights.service');
const { ViReportsService } =
  require('./vi-reports.service') as typeof import('./vi-reports.service');
const { ViAskService } =
  require('./vi-ask.service') as typeof import('./vi-ask.service');
/* eslint-enable @typescript-eslint/no-require-imports */

(url ? describe : describe.skip)('Visitor Intelligence responses', () => {
  const prisma = new PrismaService();
  const config = new ViConfigService(prisma);
  const ingest = new ViIngestService(prisma, config);
  const analytics = new ViAnalyticsService(prisma, config);
  const maintenance = new ViMaintenanceService(prisma, config);
  const segments = new ViSegmentsService(prisma);
  const alerts = new ViAlertsService(prisma, ingest);
  const campaigns = new ViCampaignsService(
    prisma,
    {} as never,
    {} as never,
    analytics,
  );
  const insights = new ViInsightsService(prisma, analytics, campaigns, config);
  const reports = new ViReportsService(prisma, analytics, campaigns, segments);
  const ask = new ViAskService(prisma, analytics, config);
  const actor: ViActor = {
    userId: randomUUID(),
    roles: [],
    staffRoles: [],
    capabilities: new Set(VI_CAPABILITIES),
    scope: { kind: 'platform' },
  };
  // Read-only viewer: no contact details.
  const viewer: ViActor = {
    ...actor,
    capabilities: new Set(VI_CAPABILITIES.filter((c) => c !== 'pii')),
  };
  const q = (filters: Partial<ViFilters> = {}) => {
    const f = { period: '90d', ...filters } as ViFilters;
    return { filters: f, range: resolveViRange(f.period, new Date()) };
  };
  const ok = async (value: Promise<unknown>) => {
    const v = await value;
    expect(() => JSON.stringify(v)).not.toThrow();
    return v;
  };
  const FILTERS: Array<Partial<ViFilters>> = [
    {},
    { period: 'today' },
    { module: 'CONTENT' },
    { module: 'CONTENT', period: 'today' },
    { city: 'Indore' },
    { state: 'Delhi' },
    { country: 'India' },
    { channel: 'SALON_QR' },
    { device: 'mobile' },
    { visitorType: 'new' },
    { visitorType: 'returning' },
    { visitorType: 'registered' },
    { visitorType: 'anonymous' },
    { period: 'year' },
  ];
  let visitorId = '';
  let campaignId = '';

  beforeAll(async () => {
    await maintenance.seedDemo(60);
    // Values that only appear with real traffic: engagement time, revenue and a linked account.
    const user = await prisma.user.findFirst({ select: { id: true } });
    const v = await prisma.viVisitor.findFirstOrThrow({
      where: { visitorKey: { startsWith: 'demo' } },
    });
    visitorId = v.id;
    await prisma.viVisitor.update({
      where: { id: v.id },
      data: {
        engagedMs: 123456n,
        revenuePaise: 50000n,
        userId: user?.id ?? null,
        lastSeenAt: new Date(),
      },
    });
    const c = await campaigns.create(
      {
        name: 'Serialisation check',
        kind: 'UTM_LINK',
        landingPath: '/',
        budgetInr: 1500,
      },
      actor.userId,
    );
    campaignId = c.id;
  }, 120_000);

  afterAll(async () => {
    await prisma.viCampaign.deleteMany({ where: { id: campaignId } });
    await maintenance.clearDemo();
    await prisma.$disconnect();
  }, 60_000);

  it.each(FILTERS)('visitor history %j', async (f) => {
    for (const a of [actor, viewer]) {
      for (const sort of ['last', 'first', 'visits', 'revenue'])
        await ok(analytics.visitors(q(f), a, 1, 50, undefined, sort));
      await ok(analytics.visitors(q(f), a, 1, 50, 'Guest #1'));
      await ok(analytics.visitors(q(f), a, 1, 50, 'indore'));
    }
  });

  it('visitor history returns the values as numbers', async () => {
    const r = (await analytics.visitors(q(), actor, 1, 200)) as {
      items: Array<Record<string, unknown>>;
    };
    const row = r.items.find((i) => i.id === visitorId);
    expect(row?.engagedSeconds).toBe(123);
    expect(row?.revenuePaise).toBe(50000);
  });

  it('visitor profile and session timeline', async () => {
    for (const a of [actor, viewer]) {
      const d = (await ok(analytics.visitorDetail(visitorId, a))) as {
        sessions: Array<{ id: string }>;
      };
      await ok(analytics.timeline(d.sessions[0].id, a));
    }
  });

  it.each(FILTERS)('analytics tabs %j', async (f) => {
    const query = q(f);
    await ok(analytics.overview(query, actor));
    await ok(analytics.live(query, actor));
    await ok(analytics.search(query, actor));
    await ok(analytics.sources(query, actor));
    await ok(analytics.conversions(query, actor));
    await ok(analytics.opportunities(query, actor));
    for (const level of ['country', 'state', 'city', 'locality'] as const)
      await ok(analytics.geo(query, actor, level));
    await ok(campaigns.list(query));
  });

  it('every drill-down and funnel', async () => {
    for (const dim of VI_BREAKDOWN_DIMS)
      await ok(analytics.breakdown(q(), actor.scope, dim));
    for (const key of Object.keys(VI_FUNNELS))
      for (const split of ['device', 'city', 'channel', 'campaign'] as const)
        await ok(analytics.funnel(q(), actor, key, split));
  });

  it('marketing, AI, alerts, segments, privacy and settings', async () => {
    await ok(campaigns.detail(campaignId, q(), actor));
    await ok(campaigns.compare([campaignId], q()));
    await ok(campaigns.expenseCandidates());
    await ok(campaigns.assignees());
    await ok(segments.list());
    await ok(segments.audience('system-0', actor, 'WHATSAPP'));
    await ok(insights.generate());
    await ok(insights.list('ALL', undefined, 1, 60));
    await ok(insights.counts());
    await ok(alerts.rules());
    await ok(alerts.evaluate());
    await ok(alerts.events(false, 1, 50));
    await ok(maintenance.privacyRequests());
    await ok(maintenance.demoStatus());
    await ok(reports.schedules());
    for (const question of [
      'visitors today?',
      'which city has most demand?',
      'where should we onboard the next 100 salons?',
      'why are bookings abandoned?',
      'compare Delhi-NCR vs Indore',
      'top searches',
      'which channel',
      'conversion',
      'revenue',
      'online right now',
    ])
      await ok(ask.ask(question, actor));
  });

  it('every report', async () => {
    for (const type of VI_REPORT_TYPES)
      await ok(reports.rows(type, q(), actor));
  });
});
