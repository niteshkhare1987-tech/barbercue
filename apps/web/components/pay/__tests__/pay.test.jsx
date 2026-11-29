import React, { act } from 'react';
import TestRenderer from 'react-test-renderer';
import { Role } from '@barbercue/shared';
import { PayButton } from '../PayButton';
import { AdminPay } from '../AdminPay';
import { apiFetch } from '../../../lib/api';
import { payLinksEnabled, policyPagesEnabled } from '../../../lib/dashboard-flags';
import { canOpenAdminPath } from '../../../lib/admin-route-access';

jest.mock('next/navigation', () => ({
  useRouter: () => ({ replace: jest.fn() }),
  usePathname: () => '/dashboard/admin/payments',
  useSearchParams: () => new URLSearchParams('tab=refunds'),
}));
jest.mock('next/link', () => ({ __esModule: true, default: ({ children, href }) => <a href={href}>{children}</a> }));
jest.mock('../../../lib/api', () => {
  class ApiError extends Error {
    constructor(status, body) {
      super(body?.error?.message ?? 'Request failed');
      this.status = status;
      this.code = body?.error?.code;
    }
  }
  return { apiFetch: jest.fn(), ApiError };
});

const textOf = (node) => (typeof node === 'string' ? node : (node.children ?? []).map(textOf).join(''));
const flush = () => act(async () => { await new Promise((r) => setTimeout(r, 0)); });
const byText = (root, t) => root.findAll((n) => n.type === 'button' && textOf(n).includes(t))[0];

const checkout = { intentId: 'i-1', status: 'CREATED', provider: 'simulator', simulator: true, keyId: 'rzp_test_simulator', orderId: 'order_SIM1', amountPaise: 5000, currency: 'INR', discountPaise: 0, name: 'FastQue', description: 'Advance', expiresAt: '2030-01-01T00:00:00Z' };
const handler = { razorpay_payment_id: 'pay_SIM1', razorpay_order_id: 'order_SIM1', razorpay_signature: 'a'.repeat(64) };

beforeEach(() => apiFetch.mockReset());

describe('FastQue Pay flags', () => {
  it('are off unless explicitly "true"', () => {
    expect(payLinksEnabled(undefined)).toBe(false);
    expect(payLinksEnabled('1')).toBe(false);
    expect(payLinksEnabled('true')).toBe(true);
    expect(policyPagesEnabled(undefined)).toBe(false);
  });

  it('opens admin payments only to platform finance roles', () => {
    expect(canOpenAdminPath([Role.PLATFORM_ADMIN], '/dashboard/admin/payments')).toBe(true);
    expect(canOpenAdminPath([Role.PLATFORM_VIEWER], '/dashboard/admin/payments')).toBe(true);
    expect(canOpenAdminPath([Role.HR_ADMIN], '/dashboard/admin/payments')).toBe(false);
  });
});

describe('PayButton', () => {
  it('pays through the simulator and shows success only after server verification', async () => {
    const onPaid = jest.fn();
    apiFetch.mockImplementation((path, opts) => {
      if (path === 'pay/intents') {
        expect(opts.headers['Idempotency-Key']).toEqual(expect.any(String));
        expect(JSON.parse(opts.body)).not.toHaveProperty('amountPaise');
        return Promise.resolve(checkout);
      }
      if (path === 'pay/simulator/intents/i-1/checkout') return Promise.resolve({ handler, paymentId: 'pay_SIM1' });
      if (path === 'pay/intents/i-1/verify') {
        expect(JSON.parse(opts.body)).toEqual(handler);
        return Promise.resolve({ id: 'i-1', status: 'PAID', fulfilment: 'FULFILLED', amountPaise: 5000 });
      }
      return Promise.reject(new Error(`unexpected ${path}`));
    });
    let r;
    await act(async () => { r = TestRenderer.create(<PayButton input={{ purpose: 'SALON_BOOKING', referenceId: 'b-1', kind: 'ADVANCE' }} label="Pay advance" onPaid={onPaid} />); });
    await act(async () => byText(r.root, 'Pay advance').props.onClick());
    await flush();
    expect(textOf(r.toJSON())).toContain('Test payment simulator');
    expect(textOf(r.toJSON())).toContain('No money moves');
    await act(async () => byText(r.root, 'Pay successfully').props.onClick());
    await flush();
    expect(textOf(r.toJSON())).toContain('Paid ₹50.00');
    expect(onPaid).toHaveBeenCalledWith(expect.objectContaining({ status: 'PAID' }));
  });

  it('reports a failed test payment and lets the customer retry', async () => {
    apiFetch.mockImplementation((path) => {
      if (path === 'pay/intents') return Promise.resolve(checkout);
      if (path.endsWith('/checkout')) return Promise.resolve({ handler: null, paymentId: 'pay_F' });
      return Promise.reject(new Error(path));
    });
    let r;
    await act(async () => { r = TestRenderer.create(<PayButton input={{ purpose: 'SALON_BOOKING', referenceId: 'b-1', kind: 'ADVANCE' }} />); });
    await act(async () => byText(r.root, 'Pay online').props.onClick());
    await flush();
    await act(async () => byText(r.root, 'Simulate failure').props.onClick());
    await flush();
    expect(textOf(r.toJSON())).toContain('The test payment failed');
    expect(byText(r.root, 'Try again')).toBeTruthy();
  });

  it('tells the customer when a paid booking could not be confirmed and is being refunded', async () => {
    apiFetch.mockImplementation((path) => {
      if (path === 'pay/intents') return Promise.resolve(checkout);
      if (path.endsWith('/checkout')) return Promise.resolve({ handler, paymentId: 'pay_SIM1' });
      if (path.endsWith('/verify')) return Promise.resolve({ id: 'i-1', status: 'PAID', fulfilment: 'FAILED', amountPaise: 5000, failureReason: 'The booking hold expired' });
      return Promise.reject(new Error(path));
    });
    let r;
    await act(async () => { r = TestRenderer.create(<PayButton input={{ purpose: 'SALON_BOOKING', referenceId: 'b-1', kind: 'ADVANCE' }} />); });
    await act(async () => byText(r.root, 'Pay online').props.onClick());
    await flush();
    await act(async () => byText(r.root, 'Pay successfully').props.onClick());
    await flush();
    expect(textOf(r.toJSON())).toContain('full refund has been started automatically');
  });
});

describe('AdminPay refund approvals', () => {
  it('lists requested refunds and sends an approval decision', async () => {
    const refunds = [{ id: 'r-1', intentId: 'i-1', amountPaise: 2000, reason: 'CUSTOMER_REQUEST', note: null, status: 'REQUESTED', requestedById: 'u-1', decidedById: null, decisionNote: null, providerRefundId: null, failureReason: null, createdAt: '2026-11-29T10:00:00Z', processedAt: null, description: 'Advance for your booking', purpose: 'SALON_BOOKING' }];
    apiFetch.mockImplementation((path, opts) => {
      if (path.startsWith('admin/pay/refunds?')) return Promise.resolve(refunds);
      if (path === 'admin/pay/refunds/r-1/decision') {
        expect(JSON.parse(opts.body)).toEqual({ action: 'APPROVE' });
        return Promise.resolve({ ...refunds[0], status: 'PROCESSING' });
      }
      return Promise.reject(new Error(path));
    });
    let r;
    await act(async () => { r = TestRenderer.create(<AdminPay />); });
    await flush();
    expect(textOf(r.toJSON())).toContain('Advance for your booking');
    expect(textOf(r.toJSON())).toContain('₹20.00');
    await act(async () => byText(r.root, 'Approve').props.onClick());
    await flush();
    expect(apiFetch).toHaveBeenCalledWith('admin/pay/refunds/r-1/decision', expect.objectContaining({ method: 'POST' }));
    expect(textOf(r.toJSON())).toContain('Approved and sent');
  });
});
