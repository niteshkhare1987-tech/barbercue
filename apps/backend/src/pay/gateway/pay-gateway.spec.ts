import { createHmac } from 'crypto';
import {
  RAZORPAY_EVENT_ID_HEADER,
  RAZORPAY_SIGNATURE_HEADER,
  RazorpayGateway,
  assertRazorpayTestMode,
  razorpayCheckoutSignature,
  verifyRazorpayStyleWebhook,
  type FetchLike,
} from './razorpay.gateway';
import { SimulatorPayGateway } from './simulator.gateway';
import { UnconfiguredPayGateway } from './pay-gateway';
import { configuredPayProvider, enabledPayPurposes } from '../pay-config';

const creds = { keyId: 'rzp_test_unitkey00', keySecret: 'unit-key-secret-0123456789', webhookSecret: 'unit-webhook-secret-0123456789', mode: 'test' };

function mockFetch(responses: Array<{ status: number; body: unknown }>) {
  const calls: Array<{ url: string; init: RequestInit }> = [];
  const impl: FetchLike = (url, init) => {
    calls.push({ url, init });
    const r = responses.shift() ?? { status: 500, body: {} };
    return Promise.resolve({ ok: r.status >= 200 && r.status < 300, status: r.status, json: () => Promise.resolve(r.body) });
  };
  return { impl, calls };
}

describe('Razorpay signatures (razorpay.com/docs formulas)', () => {
  it('checkout signature is HMAC-SHA256(key_secret, order_id|payment_id) in hex', () => {
    const expected = createHmac('sha256', creds.keySecret).update('order_ABC123|pay_DEF456').digest('hex');
    expect(razorpayCheckoutSignature(creds.keySecret, 'order_ABC123', 'pay_DEF456')).toBe(expected);
    const g = new RazorpayGateway(creds, mockFetch([]).impl);
    expect(g.verifyCheckoutSignature('order_ABC123', 'pay_DEF456', expected)).toBe(true);
    // The browser cannot swap in another order id.
    expect(g.verifyCheckoutSignature('order_OTHER1', 'pay_DEF456', expected)).toBe(false);
    expect(g.verifyCheckoutSignature('order_ABC123', 'pay_DEF456', 'nothex')).toBe(false);
  });

  it('verifies webhooks over the raw body with the webhook secret and parses the envelope', () => {
    const body = Buffer.from(
      JSON.stringify({
        entity: 'event',
        account_id: 'acc_X',
        event: 'payment.captured',
        contains: ['payment'],
        payload: { payment: { entity: { id: 'pay_AAA111', entity: 'payment', amount: 50000, currency: 'INR', status: 'captured', order_id: 'order_BBB222', method: 'upi', captured: true, vpa: 'someone@bank', email: 'x@y.z' } } },
        created_at: 1700000000,
      }),
    );
    const sig = createHmac('sha256', creds.webhookSecret).update(body).digest('hex');
    const ev = verifyRazorpayStyleWebhook(creds.webhookSecret, body, { [RAZORPAY_SIGNATURE_HEADER]: sig, [RAZORPAY_EVENT_ID_HEADER]: 'evt_unit123' });
    expect(ev).toMatchObject({ eventId: 'evt_unit123', type: 'payment.captured', orderId: 'order_BBB222' });
    expect(ev.payment).toMatchObject({ id: 'pay_AAA111', amountPaise: 50000, status: 'captured', captured: true, method: 'upi' });
    // Contact and VPA details are not carried into FastQue's model.
    expect(JSON.stringify(ev)).not.toContain('someone@bank');

    // Re-serialised JSON (different bytes) must not verify.
    const reserialised = Buffer.from(JSON.stringify(JSON.parse(body.toString()), null, 2));
    expect(() => verifyRazorpayStyleWebhook(creds.webhookSecret, reserialised, { [RAZORPAY_SIGNATURE_HEADER]: sig, [RAZORPAY_EVENT_ID_HEADER]: 'evt_unit123' })).toThrow();
    // Wrong secret, missing event id, tampered body.
    expect(() => verifyRazorpayStyleWebhook('another-secret-xxxxxxxx', body, { [RAZORPAY_SIGNATURE_HEADER]: sig, [RAZORPAY_EVENT_ID_HEADER]: 'evt_unit123' })).toThrow();
    expect(() => verifyRazorpayStyleWebhook(creds.webhookSecret, body, { [RAZORPAY_SIGNATURE_HEADER]: sig })).toThrow();
    const tampered = Buffer.from(body.toString().replace('50000', '5000'));
    expect(() => verifyRazorpayStyleWebhook(creds.webhookSecret, tampered, { [RAZORPAY_SIGNATURE_HEADER]: sig, [RAZORPAY_EVENT_ID_HEADER]: 'evt_unit123' })).toThrow();
  });
});

describe('RazorpayGateway (test mode only)', () => {
  it('refuses live mode, live keys and missing secrets', () => {
    expect(() => assertRazorpayTestMode({ ...creds, mode: 'live' })).toThrow(/test/);
    expect(() => assertRazorpayTestMode({ ...creds, keyId: 'rzp_live_abc' })).toThrow(/live/);
    expect(() => assertRazorpayTestMode({ ...creds, webhookSecret: '' })).toThrow();
    expect(() => assertRazorpayTestMode(creds)).not.toThrow();
  });

  it('creates orders with Basic auth, paise and receipt, and rejects unexpected responses', async () => {
    const { impl, calls } = mockFetch([
      { status: 200, body: { id: 'order_NEW1234', amount: 12345, currency: 'INR', receipt: 'FQSB-x', status: 'created' } },
      { status: 200, body: { id: 'order_BAD1234', amount: 1, currency: 'INR', status: 'created' } },
    ]);
    const g = new RazorpayGateway(creds, impl, 'https://api.example.test');
    const o = await g.createOrder({ amountPaise: 12345, currency: 'INR', receipt: 'FQSB-x', notes: { a: 'b' } });
    expect(o.id).toBe('order_NEW1234');
    expect(calls[0].url).toBe('https://api.example.test/v1/orders');
    expect((calls[0].init.headers as Record<string, string>).Authorization).toBe(`Basic ${Buffer.from(`${creds.keyId}:${creds.keySecret}`).toString('base64')}`);
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ amount: 12345, currency: 'INR', receipt: 'FQSB-x', notes: { a: 'b' } });
    await expect(g.createOrder({ amountPaise: 12345, currency: 'INR', receipt: 'r', notes: {} })).rejects.toMatchObject({ code: 'PAY_PROVIDER_ERROR' });
  });

  it('sends refunds with the X-Refund-Idempotency header and maps statuses', async () => {
    const { impl, calls } = mockFetch([{ status: 200, body: { id: 'rfnd_R1', payment_id: 'pay_P1', amount: 500, status: 'pending' } }]);
    const g = new RazorpayGateway(creds, impl, 'https://api.example.test');
    const r = await g.createRefund({ paymentId: 'pay_P1', amountPaise: 500, idempotencyKey: 'fqrf_abcdef123456', receipt: 'FQR-1', notes: {} });
    expect(r).toEqual({ id: 'rfnd_R1', paymentId: 'pay_P1', amountPaise: 500, status: 'pending' });
    expect(calls[0].url).toBe('https://api.example.test/v1/payments/pay_P1/refund');
    expect((calls[0].init.headers as Record<string, string>)['X-Refund-Idempotency']).toBe('fqrf_abcdef123456');
    expect(JSON.parse(String(calls[0].init.body))).toMatchObject({ amount: 500, speed: 'normal' });
  });

  it('retries GETs on 5xx/429 but never retries a POST automatically', async () => {
    const get = mockFetch([
      { status: 503, body: {} },
      { status: 429, body: {} },
      { status: 200, body: { id: 'pay_OK1', amount: 100, currency: 'INR', status: 'captured', order_id: 'order_1', captured: true } },
    ]);
    const g = new RazorpayGateway(creds, get.impl, 'https://api.example.test');
    await expect(g.fetchPayment('pay_OK1')).resolves.toMatchObject({ status: 'captured' });
    expect(get.calls).toHaveLength(3);
    const post = mockFetch([{ status: 503, body: { error: { code: 'SERVER_ERROR' } } }]);
    const g2 = new RazorpayGateway(creds, post.impl, 'https://api.example.test');
    await expect(g2.capturePayment('pay_1', 100, 'INR')).rejects.toMatchObject({ code: 'PAY_PROVIDER_ERROR' });
    expect(post.calls).toHaveLength(1);
  });

  it('creates Route transfers and reversals on the documented endpoints', async () => {
    const { impl, calls } = mockFetch([
      { status: 200, body: { entity: 'collection', items: [{ id: 'trf_T1', recipient: 'acc_L1', amount: 900, status: 'processed' }] } },
      { status: 200, body: { id: 'rvrsl_V1', amount: 450 } },
    ]);
    const g = new RazorpayGateway(creds, impl, 'https://api.example.test');
    await expect(g.createTransfer({ paymentId: 'pay_P1', account: 'acc_L1', amountPaise: 900, notes: {} })).resolves.toMatchObject({ id: 'trf_T1', status: 'processed' });
    expect(calls[0].url).toBe('https://api.example.test/v1/payments/pay_P1/transfers');
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ transfers: [{ account: 'acc_L1', amount: 900, currency: 'INR', notes: {} }] });
    await expect(g.reverseTransfer('trf_T1', 450)).resolves.toEqual({ id: 'rvrsl_V1', amountPaise: 450 });
    expect(calls[1].url).toBe('https://api.example.test/v1/transfers/trf_T1/reversals');
  });
});

describe('Simulator and configuration', () => {
  const OLD = { ...process.env };
  afterEach(() => {
    process.env = { ...OLD };
  });

  it('is refused in production, even if selected', () => {
    process.env.NODE_ENV = 'production';
    process.env.PAY_PROVIDER = 'simulator';
    expect(configuredPayProvider()).toBe('none');
    expect(() => new SimulatorPayGateway('x'.repeat(16), 'y'.repeat(16))).toThrow(/production/);
  });

  it('enables only listed purposes', () => {
    process.env.PAY_PURPOSES = 'salon_booking, HOME_BOOKING,bogus';
    expect(enabledPayPurposes()).toEqual(['SALON_BOOKING', 'HOME_BOOKING']);
    process.env.PAY_PURPOSES = '';
    expect(enabledPayPurposes()).toEqual([]);
  });

  it('produces Razorpay-compatible signatures for checkout and webhooks', async () => {
    process.env.NODE_ENV = 'test';
    const sim = new SimulatorPayGateway('sim-checkout-secret-01', 'sim-webhook-secret-001');
    const order = await sim.createOrder({ amountPaise: 2500, currency: 'INR', receipt: 'r', notes: {} } as never);
    const r = sim.simulateCheckout(order.id, 'SUCCESS', 'upi');
    expect(sim.verifyCheckoutSignature(order.id, r.handler!.razorpay_payment_id, r.handler!.razorpay_signature)).toBe(true);
    const events = r.webhooks.map((w) => sim.verifyAndParseWebhook(w.rawBody, w.headers));
    expect(events.map((e) => e.type)).toEqual(['payment.authorized', 'payment.captured', 'order.paid']);
    expect(events[1].payment).toMatchObject({ amountPaise: 2500, status: 'captured', orderId: order.id });
    const failed = sim.simulateCheckout(order.id, 'FAILURE', 'card');
    expect(failed.handler).toBeNull();
    expect(sim.verifyAndParseWebhook(failed.webhooks[0].rawBody, failed.webhooks[0].headers).payment?.status).toBe('failed');
  });

  it('the unconfigured gateway fails closed', async () => {
    const g = new UnconfiguredPayGateway();
    await expect(g.createOrder()).rejects.toMatchObject({ code: 'PAY_NOT_CONFIGURED' });
    expect(g.verifyCheckoutSignature()).toBe(false);
    expect(() => g.verifyAndParseWebhook()).toThrow();
  });
});
