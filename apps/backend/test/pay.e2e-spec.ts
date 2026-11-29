import { randomUUID } from 'crypto';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Role, SessionAudience, UserStatus } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { TokenService } from '../src/auth/services/token.service';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { zonedWallTimeToUtc } from '../src/common/timezone/timezone';
import { PrismaService } from '../src/prisma/prisma.service';
import { PAY_GATEWAY } from '../src/pay/gateway/pay-gateway';
import { SimulatorPayGateway } from '../src/pay/gateway/simulator.gateway';

/**
 * FastQue Pay end to end on a DISPOSABLE database (localhost, name ending in _e2e), with the local
 * simulator provider (Razorpay signature scheme, no network, no money). Flags are switched per test.
 */
process.env.JWT_ACCESS_SECRET ??= 'pay-e2e-only-jwt-secret-not-production';
process.env.OTP_HASH_SECRET ??= 'pay-e2e-only-otp-secret-not-production';
process.env.TOTP_ENCRYPTION_KEY ??= 'pay-e2e-only-enc-secret-not-production';
process.env.PAY_PROVIDER = 'simulator';
process.env.PAY_SIMULATOR_SECRET ??= 'pay-e2e-simulator-checkout-secret';
process.env.PAY_SIMULATOR_WEBHOOK_SECRET ??= 'pay-e2e-simulator-webhook-secret';
process.env.PAY_RECONCILE_INTERVAL_SECONDS = '0';
process.env.PAY_ENABLED = 'false';
process.env.PAY_PURPOSES = '';
process.env.PAY_ROUTE_ENABLED = 'false';

let disposable = false;
try {
  const u = new URL(process.env.DATABASE_URL ?? '');
  disposable = ['127.0.0.1', 'localhost'].includes(u.hostname) && u.pathname.endsWith('_e2e');
} catch {
  disposable = false;
}
const maybe = disposable ? describe : describe.skip;
const TZ = 'Asia/Kolkata';

maybe('FastQue Pay (real AppModule, simulator provider, disposable PostgreSQL)', () => {
  let app: INestApplication<App>;
  let db: PrismaService;
  let sim: SimulatorPayGateway;
  const run = randomUUID().slice(0, 6);
  const t: Record<string, string> = {};
  const uid: Record<string, string> = {};
  const ids: Record<string, string> = {};
  let slot = 0;

  const api = (m: 'get' | 'post' | 'put', path: string, who?: string | null, body?: object, headers: Record<string, string> = {}) => {
    let r = request(app.getHttpServer())[m](`/api/v1/${path}`);
    if (who) r = r.set('Authorization', `Bearer ${t[who]}`);
    for (const [k, v] of Object.entries(headers)) r = r.set(k, v);
    return body === undefined ? r : r.send(body);
  };
  const flags = (on: boolean, route = false) => {
    process.env.PAY_ENABLED = on ? 'true' : 'false';
    process.env.PAY_PURPOSES = on ? 'ALL' : '';
    process.env.PAY_ROUTE_ENABLED = route ? 'true' : 'false';
  };
  const nextSlot = () => {
    const day = new Date(Date.now() + (5 + Math.floor(slot / 12)) * 86_400_000 + 330 * 60_000).toISOString().slice(0, 10);
    const hh = String(9 + (slot % 12)).padStart(2, '0');
    slot++;
    return zonedWallTimeToUtc(day, `${hh}:00`, TZ)!;
  };
  async function book(who = 'cust'): Promise<{ id: string; status: string }> {
    const r = await api('post', 'bookings', who, { salonId: ids.salon, serviceIds: [ids.haircut], slotStart: nextSlot().toISOString() }, { 'Idempotency-Key': randomUUID() });
    if (r.status !== 201) throw new Error(`booking failed ${r.status} ${JSON.stringify(r.body)}`);
    return { id: r.body.id, status: r.body.status };
  }
  const intent = (who: string, body: object, key: string = randomUUID()) => api('post', 'pay/intents', who, body, { 'Idempotency-Key': key });
  const checkout = (who: string, intentId: string, outcome: 'SUCCESS' | 'FAILURE', webhooks = true) =>
    api('post', `pay/simulator/intents/${intentId}/checkout${webhooks ? '' : '?webhooks=none'}`, who, { outcome, method: 'upi' });
  const deliver = (w: { rawBody: Buffer; headers: Record<string, string> }) => {
    let r = request(app.getHttpServer()).post('/api/v1/pay/webhooks/simulator').set('Content-Type', 'application/json');
    for (const [k, v] of Object.entries(w.headers)) r = r.set(k, v);
    return r.send(w.rawBody.toString('utf8'));
  };

  async function user(label: string, roles: Role[], audience: SessionAudience, phone?: string) {
    const u = await db.user.create({
      data: { email: `pay-${run}-${label}@example.test`, phone: phone ?? null, status: UserStatus.ACTIVE, emailVerifiedAt: new Date() },
    });
    uid[label] = u.id;
    t[label] = app.get(TokenService).signAccessToken(u.id, roles, audience);
  }

  beforeAll(async () => {
    const mod = await Test.createTestingModule({ imports: [AppModule] }).compile();
    app = mod.createNestApplication({ rawBody: true });
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    db = app.get(PrismaService);
    sim = app.get(PAY_GATEWAY);
    expect(sim).toBeInstanceOf(SimulatorPayGateway);
    const { ThrottlerGuard } = await import('@nestjs/throttler');
    jest.spyOn(ThrottlerGuard.prototype, 'canActivate').mockResolvedValue(true);

    const city = await db.city.create({ data: { name: `Payville ${run}`, slug: `pay-${run}`, countryCode: 'IN', state: 'Delhi', country: 'India' } });
    await user('owner', [Role.SALON_OWNER], SessionAudience.STAFF);
    await user('owner2', [Role.SALON_OWNER], SessionAudience.STAFF);
    const salon = await db.salon.create({
      data: { ownerUserId: uid.owner, name: `Pay Salon ${run}`, slug: `pay-salon-${run}`, cityId: city.id, addressLine: '1 Test Road', status: 'ACTIVE', timezone: TZ, currency: 'INR', serviceBufferMinutes: 0, queueAutoAssignEnabled: false },
    });
    ids.salon = salon.id;
    await db.userRole.create({ data: { userId: uid.owner, role: Role.SALON_OWNER, salonId: salon.id } });
    const other = await db.salon.create({ data: { ownerUserId: uid.owner2, name: `Other ${run}`, slug: `pay-other-${run}`, cityId: city.id, addressLine: '2 Test Road', status: 'ACTIVE', timezone: TZ, currency: 'INR' } });
    await db.userRole.create({ data: { userId: uid.owner2, role: Role.SALON_OWNER, salonId: other.id } });
    await db.operatingHours.createMany({ data: [0, 1, 2, 3, 4, 5, 6].map((dayOfWeek) => ({ salonId: salon.id, dayOfWeek, openTime: '00:00', closeTime: '23:59' })) });
    ids.haircut = (await db.service.create({ data: { salonId: salon.id, name: 'Haircut', price: '250.00', durationMinutes: 30 } })).id;
    for (const label of ['C1', 'C2', 'C3']) await db.chair.create({ data: { salonId: salon.id, label } });
    for (const label of ['sty1', 'sty2', 'sty3']) {
      await user(label, [Role.SALON_STAFF], SessionAudience.STAFF);
      await db.userRole.create({ data: { userId: uid[label], role: Role.SALON_STAFF, salonId: salon.id } });
      await db.salonStaff.create({ data: { salonId: salon.id, userId: uid[label], displayName: label, roleInSalon: 'BARBER', status: 'ACTIVE', services: { create: [{ serviceId: ids.haircut }] } } });
    }
    // Advance booking policy: 20% online, and the salon has opted into gateway payments.
    await db.salonPaymentPolicy.create({ data: { salonId: salon.id, prepaymentRequirement: 'PARTIAL', prepaymentPercentage: 20, gatewayEnabled: true } });
    const phone = () => `+9199${String(Math.floor(Math.random() * 1e8)).padStart(8, '0')}`;
    await user('cust', [Role.CUSTOMER], SessionAudience.CUSTOMER, phone());
    await user('cust2', [Role.CUSTOMER], SessionAudience.CUSTOMER, phone());
    for (const [label, role] of [['admin', Role.PLATFORM_ADMIN], ['cofounder', Role.CO_FOUNDER], ['viewer', Role.PLATFORM_VIEWER]] as const) {
      await user(label, [role], SessionAudience.ADMIN);
      await db.userRole.create({ data: { userId: uid[label], role } });
    }
  });

  afterAll(async () => {
    flags(false);
    await app?.close();
  });

  it('is invisible while PAY_ENABLED is off, and bookings keep today\'s behaviour', async () => {
    flags(false);
    const cfg = await api('get', 'pay/config').expect(200);
    expect(cfg.body).toMatchObject({ enabled: false, purposes: [] });
    const r = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: randomUUID(), kind: 'ADVANCE' }).expect(404);
    expect(r.body.error.code).toBe('PAY_DISABLED');
    await api('get', 'admin/pay/overview', 'admin').expect(404);
    // No payment QR and the gateway flag off: the PARTIAL policy does not hold the booking.
    const b = await book();
    expect(b.status).toBe('CONFIRMED');
  });

  it('takes an advance for a booking: server-computed amount, idempotent, signature + provider verified', async () => {
    flags(true);
    expect((await api('get', 'pay/config').expect(200)).body).toMatchObject({ enabled: true, simulator: true, testMode: true });
    const b = await book();
    expect(b.status).toBe('PENDING_PAYMENT');
    ids.b1 = b.id;
    await api('post', 'pay/intents', 'cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' }).expect(400); // no Idempotency-Key
    await intent('cust2', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' }).expect(404); // not their booking
    const key = randomUUID();
    const c1 = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE', amountPaise: 1 }, key).expect(201);
    expect(c1.body).toMatchObject({ amountPaise: 5000, currency: 'INR', name: 'FastQue', simulator: true });
    const c2 = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' }, key).expect(201);
    expect(c2.body.intentId).toBe(c1.body.intentId);
    // A different key for the same booking resumes the live intent instead of a second order.
    const c3 = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' }).expect(201);
    expect(c3.body.intentId).toBe(c1.body.intentId);
    ids.i1 = c1.body.intentId;

    // A forged handler response is refused and changes nothing.
    const forged = await api('post', `pay/intents/${ids.i1}/verify`, 'cust', { razorpay_payment_id: 'pay_FORGED00001', razorpay_order_id: c1.body.orderId, razorpay_signature: 'a'.repeat(64) }).expect(401);
    expect(forged.body.error.code).toBe('PAY_SIGNATURE_INVALID');
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('PENDING_PAYMENT');

    const sc = await checkout('cust', ids.i1, 'SUCCESS', false).expect(200);
    // The handler fields cannot be replayed against another order.
    await api('post', `pay/intents/${ids.i1}/verify`, 'cust', { ...sc.body.handler, razorpay_order_id: 'order_SOMEOTHER0001' }).expect(401);
    const v = await api('post', `pay/intents/${ids.i1}/verify`, 'cust', sc.body.handler).expect(200);
    expect(v.body).toMatchObject({ status: 'PAID', fulfilment: 'FULFILLED', amountPaise: 5000, method: 'upi' });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('CONFIRMED');
    // Verifying again is harmless.
    await api('post', `pay/intents/${ids.i1}/verify`, 'cust', sc.body.handler).expect(200);
    expect(await db.payPayment.count({ where: { intentId: ids.i1 } })).toBe(1);
    // Paying the same advance again is refused.
    expect((await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' }).expect(409)).body.error.code).toBe('PAY_NOTHING_DUE');
    // Receipt and history.
    const rc = await api('get', `pay/intents/${ids.i1}/receipt`, 'cust').expect(200);
    expect(rc.body).toMatchObject({ amountPaise: 5000, issuedBy: 'FastQue', testMode: true, status: 'PAID' });
    await api('get', `pay/intents/${ids.i1}/receipt`, 'cust2').expect(404);
    const mine = await api('get', 'pay/me/transactions', 'cust').expect(200);
    expect(mine.body.some((i: { id: string }) => i.id === ids.i1)).toBe(true);
  });

  it('dedupes webhook redeliveries and rejects forged or tampered webhooks', async () => {
    const p = await db.payPayment.findFirstOrThrow({ where: { intentId: ids.i1 } });
    const i = await db.payIntent.findUniqueOrThrow({ where: { id: ids.i1 } });
    const entity = { id: p.providerPaymentId, entity: 'payment', amount: 5000, currency: 'INR', status: 'captured', order_id: i.providerOrderId, method: 'upi', captured: true };
    const w = sim.webhook('payment.captured', { payment: entity }, `evt_dup${run}`);
    expect((await deliver(w).expect(200)).body).toMatchObject({ ok: true });
    expect((await deliver(w).expect(200)).body).toMatchObject({ ok: true, duplicate: true });
    expect(await db.payWebhookEvent.count({ where: { providerEventId: `evt_dup${run}` } })).toBe(1);
    await deliver({ rawBody: w.rawBody, headers: { ...w.headers, 'x-razorpay-signature': 'b'.repeat(64) } }).expect(401);
    const tampered = Buffer.from(w.rawBody.toString().replace('"amount":5000', '"amount":1'));
    await deliver({ rawBody: tampered, headers: { ...w.headers, 'x-razorpay-event-id': `evt_t${run}` } }).expect(401);
    // Signed but for the wrong amount: acknowledged, audited, never applied.
    const wrong = sim.webhook('payment.captured', { payment: { ...entity, id: `pay_WRONG${run}AMT`, amount: 4000 } });
    await deliver(wrong).expect(200);
    expect(await db.payAuditLog.count({ where: { entityId: ids.i1, action: 'PAYMENT_MISMATCH' } })).toBeGreaterThan(0);
    expect(await db.payPayment.count({ where: { intentId: ids.i1 } })).toBe(1);
  });

  it('recovers from a failed attempt and confirms by webhook alone', async () => {
    const b = await book();
    const c = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'FULL' }).expect(201);
    expect(c.body.amountPaise).toBe(25000);
    await checkout('cust', c.body.intentId, 'FAILURE').expect(200);
    let i = await db.payIntent.findUniqueOrThrow({ where: { id: c.body.intentId } });
    expect(i).toMatchObject({ status: 'ATTEMPTED', attemptCount: 1, failureReason: 'payment_failed' });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('PENDING_PAYMENT');
    await checkout('cust', c.body.intentId, 'SUCCESS').expect(200); // webhooks only, no /verify
    i = await db.payIntent.findUniqueOrThrow({ where: { id: c.body.intentId } });
    expect(i).toMatchObject({ status: 'PAID', fulfilment: 'FULFILLED', failureReason: null });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('CONFIRMED');
  });

  it('reconciliation settles a payment whose webhook was lost and whose tab was closed', async () => {
    const b = await book();
    const c = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' }).expect(201);
    await checkout('cust', c.body.intentId, 'SUCCESS', false).expect(200); // no webhook, no verify
    await db.payIntent.update({ where: { id: c.body.intentId }, data: { createdAt: new Date(Date.now() - 5 * 60_000) } });
    await api('post', 'admin/pay/reconciliation/run', 'cofounder').expect(403); // configure = platform admin
    const run1 = await api('post', 'admin/pay/reconciliation/run', 'admin').expect(200);
    expect(run1.body.recovered).toBeGreaterThanOrEqual(1);
    expect(await db.payIntent.findUniqueOrThrow({ where: { id: c.body.intentId } })).toMatchObject({ status: 'PAID', fulfilment: 'FULFILLED' });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('CONFIRMED');
  });

  it('refunds automatically when the booking failed after a successful payment', async () => {
    const b = await book();
    const c = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' }).expect(201);
    await db.booking.update({ where: { id: b.id }, data: { status: 'EXPIRED' } }); // hold timed out meanwhile
    await checkout('cust', c.body.intentId, 'SUCCESS').expect(200);
    const i = await db.payIntent.findUniqueOrThrow({ where: { id: c.body.intentId }, include: { refunds: true } });
    expect(i).toMatchObject({ status: 'PAID', fulfilment: 'FAILED' });
    expect(i.refunds).toHaveLength(1);
    expect(i.refunds[0]).toMatchObject({ reason: 'FULFILMENT_FAILED', status: 'PROCESSING', amountPaise: 5000, requestedById: null });
    expect((await db.booking.findUniqueOrThrow({ where: { id: b.id } })).status).toBe('EXPIRED');
    await api('post', `pay/simulator/refunds/${i.refunds[0].id}/settle`, 'admin').expect(200);
    expect(await db.payIntent.findUniqueOrThrow({ where: { id: i.id } })).toMatchObject({ status: 'REFUNDED', amountRefundedPaise: 5000 });
  });

  it('runs partial refunds through approval: no self-approval, never more than was paid', async () => {
    const req = await api('post', `pay/intents/${ids.i1}/refunds`, 'cust', { amountPaise: 2000, reason: 'CUSTOMER_REQUEST', note: 'Changed plans' }).expect(201);
    expect(req.body).toMatchObject({ status: 'REQUESTED', amountPaise: 2000 });
    await api('post', `pay/intents/${ids.i1}/refunds`, 'cust2', { reason: 'CUSTOMER_REQUEST' }).expect(404);
    await api('post', `pay/intents/${ids.i1}/refunds`, 'owner2', { reason: 'CANCELLED_BY_BUSINESS' }).expect(404);
    const over = await api('post', `pay/intents/${ids.i1}/refunds`, 'owner', { amountPaise: 3500, reason: 'CANCELLED_BY_BUSINESS' }).expect(409);
    expect(over.body.error.code).toBe('PAY_REFUND_EXCEEDS_PAID');
    await api('post', `admin/pay/refunds/${req.body.id}/decision`, 'cust', { action: 'APPROVE' }).expect(403);
    await api('post', `admin/pay/refunds/${req.body.id}/decision`, 'viewer', { action: 'APPROVE' }).expect(403);
    const own = await api('post', `pay/intents/${ids.i1}/refunds`, 'admin', { amountPaise: 1000, reason: 'OTHER' }).expect(201);
    expect((await api('post', `admin/pay/refunds/${own.body.id}/decision`, 'admin', { action: 'APPROVE' }).expect(403)).body.error.code).toBe('PAY_SELF_APPROVAL');
    await api('post', `admin/pay/refunds/${own.body.id}/decision`, 'cofounder', { action: 'REJECT', note: 'Not needed' }).expect(200);
    const ok = await api('post', `admin/pay/refunds/${req.body.id}/decision`, 'cofounder', { action: 'APPROVE' }).expect(200);
    expect(ok.body).toMatchObject({ status: 'PROCESSING', decidedById: uid.cofounder });
    await api('post', `admin/pay/refunds/${req.body.id}/decision`, 'admin', { action: 'REJECT' }).expect(409);
    // Reconciliation looks up refunds stuck in PROCESSING (the simulator settles them on lookup).
    await db.payRefund.update({ where: { id: req.body.id }, data: { updatedAt: new Date(Date.now() - 5 * 60_000) } });
    await api('post', 'admin/pay/reconciliation/run', 'admin').expect(200);
    expect(await db.payRefund.findUniqueOrThrow({ where: { id: req.body.id } })).toMatchObject({ status: 'PROCESSED' });
    expect(await db.payIntent.findUniqueOrThrow({ where: { id: ids.i1 } })).toMatchObject({ status: 'PARTIALLY_REFUNDED', amountRefundedPaise: 2000 });
  });

  it('takes the configured commission and settles the salon share with Route, reversing it on refund', async () => {
    flags(true, true);
    await api('post', 'admin/pay/commission-rules', 'viewer', { purpose: 'SALON_BOOKING', bps: 1000 }).expect(403);
    await api('post', 'admin/pay/commission-rules', 'admin', { purpose: 'SALON_BOOKING', bps: 1000 }).expect(201);
    await api('put', 'admin/pay/linked-accounts', 'admin', { payeeType: 'SALON', payeeId: ids.salon, providerAccountId: 'acc_SIMSALON0001' }).expect(200);
    const b = await book();
    const c = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'FULL' }).expect(201);
    await checkout('cust', c.body.intentId, 'SUCCESS').expect(200);
    const i = await db.payIntent.findUniqueOrThrow({ where: { id: c.body.intentId }, include: { transfers: true } });
    expect(i).toMatchObject({ amountPaise: 25000, commissionBps: 1000, commissionPaise: 2500 });
    expect(i.transfers).toHaveLength(1);
    expect(i.transfers[0]).toMatchObject({ amountPaise: 22500, commissionPaise: 2500, status: 'PROCESSED' });
    const summary = await api('get', `owner/pay/salons/${ids.salon}/summary`, 'owner').expect(200);
    expect(summary.body).toMatchObject({ gatewayEnabled: true, linkedAccount: { providerAccountId: 'acc_SIMSALON0001', status: 'ACTIVE' } });
    expect(summary.body.transferredPaise).toBeGreaterThanOrEqual(22500);
    await api('get', `owner/pay/salons/${ids.salon}/summary`, 'owner2').expect(403);
    // Full refund, approved by someone else, reverses the transfer.
    const r = await api('post', `pay/intents/${i.id}/refunds`, 'owner', { reason: 'CANCELLED_BY_BUSINESS' }).expect(201);
    await api('post', `admin/pay/refunds/${r.body.id}/decision`, 'admin', { action: 'APPROVE' }).expect(200);
    await api('post', `pay/simulator/refunds/${r.body.id}/settle`, 'admin').expect(200);
    expect(await db.payTransfer.findFirstOrThrow({ where: { intentId: i.id } })).toMatchObject({ status: 'REVERSED', reversedPaise: 22500 });
    expect(await db.payIntent.findUniqueOrThrow({ where: { id: i.id } })).toMatchObject({ status: 'REFUNDED' });
    flags(true, false);
  });

  it('applies platform coupons once per customer and releases them when an intent expires', async () => {
    const code = `PAY${run}`.toUpperCase();
    await api('post', 'admin/pay/coupons', 'admin', { code, kind: 'PERCENT', value: 10, maxDiscountPaise: 2000, purposes: ['SALON_BOOKING'], perCustomer: 1 }).expect(201);
    const b = await book();
    const c = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'FULL', couponCode: code.toLowerCase() }).expect(201);
    expect(c.body).toMatchObject({ amountPaise: 23000, discountPaise: 2000 });
    const b2 = await book();
    expect((await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b2.id, kind: 'FULL', couponCode: code }).expect(400)).body.error.code).toBe('PAY_COUPON_INVALID');
    // Abandoned: reconciliation expires the intent and frees the coupon for another booking.
    await db.payIntent.update({ where: { id: c.body.intentId }, data: { createdAt: new Date(Date.now() - 60 * 60_000), expiresAt: new Date(Date.now() - 60_000) } });
    await api('post', 'admin/pay/reconciliation/run', 'admin').expect(200);
    expect(await db.payIntent.findUniqueOrThrow({ where: { id: c.body.intentId } })).toMatchObject({ status: 'EXPIRED' });
    const again = await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b2.id, kind: 'FULL', couponCode: code }).expect(201);
    expect(again.body.discountPaise).toBe(2000);
  });

  it('pays a counter bill, a customer membership and a salon plan', async () => {
    // Live-queue / counter bill.
    const inv = await db.invoice.create({
      data: {
        salonId: ids.salon, sequence: 900000 + Math.floor(Math.random() * 99999), number: `PAY-${run}`, sourceType: 'BOOKING', bookingId: ids.b1, customerId: uid.cust, currency: 'INR',
        subtotal: '300.00', total: '300.00', sellerLegalName: 'Pay Salon', serviceDate: new Date(), issuedByUserId: uid.owner,
      },
    });
    const ci = await intent('cust', { purpose: 'SALON_INVOICE', referenceId: inv.id }).expect(201);
    expect(ci.body.amountPaise).toBe(30000);
    await checkout('cust', ci.body.intentId, 'SUCCESS').expect(200);
    const ip = await db.invoicePayment.findFirstOrThrow({ where: { invoiceId: inv.id } });
    expect(ip).toMatchObject({ kind: 'PAYMENT', method: 'UPI' });
    expect(ip.amount.toString()).toBe('300');
    expect((await intent('cust', { purpose: 'SALON_INVOICE', referenceId: inv.id }).expect(409)).body.error.code).toBe('PAY_NOTHING_DUE');

    // Membership.
    const planId = `paytest-${run}`;
    await db.customerPremiumPlan.create({ data: { id: planId, name: `Test ${run}`, priceInr: '499.00', aiCreditsPerYear: 10 } });
    await intent('cust', { purpose: 'CUSTOMER_MEMBERSHIP', referenceId: uid.cust2, planId }).expect(404);
    const cm = await intent('cust', { purpose: 'CUSTOMER_MEMBERSHIP', referenceId: uid.cust, planId }).expect(201);
    expect(cm.body.amountPaise).toBe(49900);
    await checkout('cust', cm.body.intentId, 'SUCCESS').expect(200);
    expect(await db.customerSubscription.findFirst({ where: { userId: uid.cust, status: 'ACTIVE', planId } })).not.toBeNull();
    expect(await db.payIntent.findUniqueOrThrow({ where: { id: cm.body.intentId } })).toMatchObject({ payeeType: 'PLATFORM', commissionPaise: 0 });

    // Salon plan, paid by the owner only.
    const plan = await db.plan.create({ data: { name: `Pro ${run}`, priceMonthly: '999.00' } });
    await intent('owner2', { purpose: 'SALON_SUBSCRIPTION', referenceId: ids.salon, planId: plan.id }).expect(403);
    const sp = await intent('owner', { purpose: 'SALON_SUBSCRIPTION', referenceId: ids.salon, planId: plan.id }).expect(201);
    await checkout('owner', sp.body.intentId, 'SUCCESS').expect(200);
    expect(await db.paySalonPlanPeriod.findUnique({ where: { intentId: sp.body.intentId } })).toMatchObject({ salonId: ids.salon, planId: plan.id });
    expect((await db.salon.findUniqueOrThrow({ where: { id: ids.salon } })).planId).toBe(plan.id);
  });

  it('fails closed on provider outages without creating anything, and keeps one live intent under concurrency', async () => {
    const b = await book();
    sim.failNextCalls = 1;
    const key = randomUUID();
    expect((await intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' }, key).expect(503)).body.error.code).toBe('PAY_PROVIDER_ERROR');
    expect(await db.payIntent.count({ where: { referenceId: b.id } })).toBe(0);
    const results = await Promise.all([1, 2, 3].map(() => intent('cust', { purpose: 'SALON_BOOKING', referenceId: b.id, kind: 'ADVANCE' })));
    const okIds = new Set(results.filter((r) => r.status === 201).map((r) => r.body.intentId));
    expect(okIds.size).toBe(1);
    expect(await db.payIntent.count({ where: { referenceId: b.id, status: { in: ['CREATED', 'ATTEMPTED'] } } })).toBe(1);
  });

  it('gives finance an overview, keeps the audit trail append-only and limits access', async () => {
    const o = await api('get', 'admin/pay/overview', 'viewer').expect(200);
    expect(o.body.capturedCount).toBeGreaterThanOrEqual(6);
    expect(o.body.refundedPaise).toBeGreaterThanOrEqual(5000 + 2000 + 25000);
    expect(o.body.byPurpose.map((p: { purpose: string }) => p.purpose)).toEqual(expect.arrayContaining(['SALON_BOOKING', 'SALON_INVOICE', 'CUSTOMER_MEMBERSHIP', 'SALON_SUBSCRIPTION']));
    expect(o.body).toMatchObject({ testMode: true, provider: 'simulator' });
    await api('get', 'admin/pay/overview', 'cust').expect(403);
    await api('get', 'admin/pay/overview', 'owner').expect(403);
    const detail = await api('get', `admin/pay/intents/${ids.i1}`, 'viewer').expect(200);
    expect(detail.body.audit.map((a: { action: string }) => a.action)).toEqual(expect.arrayContaining(['INTENT_CREATED', 'PAYMENT_CAPTURED', 'REFUND_REQUESTED', 'REFUND_APPROVED', 'REFUND_PROCESSED']));
    const log = await db.payAuditLog.findFirstOrThrow();
    await expect(db.payAuditLog.update({ where: { id: log.id }, data: { action: 'tampered' } })).rejects.toThrow();
    await expect(db.payAuditLog.delete({ where: { id: log.id } })).rejects.toThrow();
    // Nothing card-, UPI-PIN- or OTP-like is stored on payments.
    const cols = await db.$queryRaw<Array<{ column_name: string }>>`SELECT column_name FROM information_schema.columns WHERE table_name = 'pay_payments'`;
    expect(cols.map((c) => c.column_name).join(',')).not.toMatch(/card|vpa|pin|otp|cvv/i);
  });
});
