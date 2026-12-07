import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { PrismaService } from '../src/prisma/prisma.service';

// FastQue partner agent → CRM sync (POST crm/partner-agent/results). Synthetic numbers only; nothing is sent.
process.env.JWT_ACCESS_SECRET ??= 'partner-agent-e2e-only-jwt-secret';
process.env.TOTP_ENCRYPTION_KEY ??= 'partner-agent-e2e-only-encryption';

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
const SECRET = `partner-agent-e2e-secret-${'x'.repeat(32)}`;
const digits = run.replace(/\D/g, '').padEnd(4, '7').slice(0, 4);
const phone = (n: number) => `+9197${digits}${String(n).padStart(4, '0')}`;

maybe('Partner agent → CRM sync (disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  const ids: Record<string, string> = {};
  const post = (body: unknown, auth = `Bearer ${SECRET}`) =>
    request(app.getHttpServer())
      .post('/api/v1/crm/partner-agent/results')
      .set('Authorization', auth)
      .send(body as object);

  const result = (n: number, extra: Record<string, unknown> = {}) => ({
    attemptId: randomUUID(),
    lead: {
      key: `${run}${String(n).padStart(4, '0')}abcdef12`.replace(
        /[^0-9a-f]/g,
        'a',
      ),
      name: `Agent Salon ${run} ${n}`,
      city: 'Greater Noida',
      area: 'Alpha 1',
      address: `${n} Fixture Lane`,
      phone: phone(n),
      rep: '',
      sources: `fixture:${n}`,
    },
    campaign: 'e2e-campaign',
    outcome: 'declined',
    role: 'owner',
    calledAt: new Date().toISOString(),
    durationSeconds: 49,
    ...extra,
  });

  async function employee(label: string) {
    const user = await prisma.user.create({
      data: {
        email: `pa-${run}-${label}@example.test`,
        emailVerifiedAt: new Date(),
      },
    });
    const p = await prisma.employeeProfile.create({
      data: {
        userId: user.id,
        employeeCode: `PA-${run}-${label}`,
        fullName: `Agent ${label} ${run}`,
      },
    });
    ids[label] = p.id;
    ids[`${label}User`] = user.id;
  }

  beforeAll(async () => {
    delete process.env.PARTNER_AGENT_SYNC_ENABLED;
    const moduleRef = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();
    app = moduleRef.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    await employee('bot');
    await employee('rep');
  });

  afterAll(async () => {
    await app?.close();
  });

  const configure = (ledger = false) => {
    process.env.PARTNER_AGENT_SYNC_ENABLED = 'true';
    process.env.PARTNER_AGENT_SYNC_SECRET = SECRET;
    process.env.PARTNER_AGENT_EMPLOYEE_CODE = `PA-${run}-bot`;
    if (ledger) {
      process.env.CONTACT_LEDGER_ENABLED = 'true';
      process.env.CONTACT_LEDGER_HASH_KEY =
        'partner-agent-e2e-ledger-hash-key-0123456789';
    } else {
      delete process.env.CONTACT_LEDGER_ENABLED;
    }
  };

  it('stays closed until configured, then requires the exact secret before reading the body', async () => {
    const closed = await post({ results: [] });
    expect(closed.status).toBe(503);
    expect(closed.body.error.code).toBe('PARTNER_AGENT_SYNC_NOT_CONFIGURED');
    configure();
    expect((await post({ results: [] }, `Bearer ${SECRET}x`)).status).toBe(401);
    expect((await post({ nonsense: true }, '')).status).toBe(401);
    expect((await post({ nonsense: true })).status).toBe(400);
    expect(
      (await post({ results: [result(9, { outcome: 'booked' })] })).status,
    ).toBe(400);
  });

  it('a booked demo becomes a lead for the named rep, a logged call and a phone meeting; re-sending changes nothing', async () => {
    configure();
    const startsAt = new Date(Date.now() + 2 * 86_400_000).toISOString();
    const r = result(1, {
      outcome: 'booked',
      lead: { ...result(1).lead, rep: `PA-${run}-rep` },
      demo: { startsAt, rep: `Agent rep ${run}` },
    });
    const res = await post({ results: [r] });
    expect(res.status).toBe(200);
    expect(res.body.results).toEqual([
      expect.objectContaining({
        attemptId: r.attemptId,
        status: 'CREATED',
        newLead: true,
      }),
    ]);
    const leadId = res.body.results[0].leadId;
    const lead = await prisma.employeeCrmLead.findUniqueOrThrow({
      where: { id: leadId },
      include: { calls: true, meetings: true },
    });
    expect(lead.employeeProfileId).toBe(ids.rep);
    expect(lead.status).toBe('DEMO_SCHEDULED');
    expect(lead.phone).toBe(phone(1));
    expect(lead.contactAttempts).toBe(1);
    expect(lead.calls).toHaveLength(1);
    expect(lead.calls[0].outcome).toBe('MEETING_SCHEDULED');
    expect(lead.meetings).toHaveLength(1);
    expect(lead.meetings[0]).toMatchObject({
      mode: 'PHONE',
      employeeProfileId: ids.rep,
      status: 'SCHEDULED',
    });
    expect(lead.meetings[0].startsAt.toISOString()).toBe(startsAt);
    const note = await prisma.notification.findFirst({
      where: { userId: ids.repUser, type: 'crm.meeting_reminder' },
    });
    expect(note).not.toBeNull();

    const again = await post({ results: [r] });
    expect(again.body.results[0]).toMatchObject({
      status: 'UNCHANGED',
      leadId,
    });
    expect(await prisma.crmCall.count({ where: { leadId } })).toBe(1);
    expect(await prisma.crmMeeting.count({ where: { leadId } })).toBe(1);
    ids.bookedLead = leadId;
    ids.bookedAttempt = r.attemptId;
    ids.bookedResult = JSON.stringify(r);
  });

  it('a callback for a salon already in the CRM attaches to that lead and schedules the call', async () => {
    configure();
    const existing = await prisma.employeeCrmLead.create({
      data: {
        employeeProfileId: ids.rep,
        shopName: 'Field-visit name',
        phone: `0${phone(2).slice(3)}`,
        city: 'Noida',
      },
    });
    const callbackAt = new Date(Date.now() + 86_400_000).toISOString();
    const res = await post({
      results: [result(2, { outcome: 'callback', callbackAt })],
    });
    expect(res.body.results[0]).toMatchObject({
      status: 'CREATED',
      leadId: existing.id,
      newLead: false,
    });
    const lead = await prisma.employeeCrmLead.findUniqueOrThrow({
      where: { id: existing.id },
      include: { calls: true },
    });
    expect(lead.status).toBe('CALLBACK_REQUESTED');
    expect(lead.nextFollowUpAt?.toISOString()).toBe(callbackAt);
    const scheduled = lead.calls.filter((c) => c.outcome === null);
    expect(scheduled).toHaveLength(1);
    expect(scheduled[0].scheduledAt?.toISOString()).toBe(callbackAt);
  });

  it('a pricing handoff and an unresolved call become rep tasks; the default owner is the agent employee', async () => {
    configure();
    const res = await post({
      results: [
        result(3, { outcome: 'handoff', handoffReason: 'pricing' }),
        result(4, { outcome: 'review' }),
      ],
    });
    expect(res.status).toBe(200);
    const [handoff, review] = res.body.results;
    const t1 = await prisma.crmTask.findFirstOrThrow({
      where: { leadId: handoff.leadId },
    });
    expect(t1).toMatchObject({
      type: 'PRICING_FOLLOW_UP',
      assigneeEmployeeId: ids.bot,
      status: 'NOT_STARTED',
    });
    const t2 = await prisma.crmTask.findFirstOrThrow({
      where: { leadId: review.leadId },
    });
    expect(t2).toMatchObject({ type: 'OTHER', priority: 'HIGH' });
  });

  it('a later opt-out cancels the booked demo, closes the lead and lists the number platform-wide', async () => {
    configure(true);
    const r = {
      ...JSON.parse(ids.bookedResult),
      outcome: 'opt_out',
      demo: null,
    };
    const res = await post({
      results: [r],
      suppressions: [phone(1), phone(1)],
    });
    expect(res.status).toBe(200);
    expect(res.body.results[0]).toMatchObject({
      status: 'UPDATED',
      leadId: ids.bookedLead,
    });
    expect(res.body.suppressions).toMatchObject({
      received: 1,
      platformListed: 1,
      platformListConfigured: true,
    });
    const lead = await prisma.employeeCrmLead.findUniqueOrThrow({
      where: { id: ids.bookedLead },
      include: { meetings: true, calls: true },
    });
    expect(lead.status).toBe('LOST');
    expect(lead.lostReason).toMatch(/partner agent/);
    expect(lead.meetings[0].status).toBe('CANCELLED');
    expect(lead.calls).toHaveLength(1);
    expect(lead.calls[0].outcome).toBe('NOT_INTERESTED');
    expect(lead.contactAttempts).toBe(1);
    const again = await post({ suppressions: [phone(1)] });
    expect(again.body.suppressions).toMatchObject({
      platformListed: 0,
      leadsClosed: 0,
    });
  });
});
