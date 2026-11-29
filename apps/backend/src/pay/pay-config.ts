import { HttpStatus } from '@nestjs/common';
import { PAY_PURPOSES, PayErrorCode, type PayPurpose } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';

/**
 * FastQue Pay runtime switches. Everything is OFF unless explicitly turned on.
 *
 *   PAY_ENABLED=true                 the /pay API answers at all (otherwise 404 everywhere)
 *   PAY_PROVIDER=razorpay            Razorpay, TEST MODE ONLY (see RazorpayGateway)
 *   PAY_PROVIDER=simulator           local simulator using Razorpay's signature scheme; never in production
 *   PAY_PURPOSES=SALON_BOOKING,...   which money flows may create payments (default: none)
 *   PAY_ROUTE_ENABLED=true           transfer payee shares with Razorpay Route after capture
 *   PAY_AUTO_REFUND_FULFILMENT_FAILURE=false   keep refunds for paid-but-unfulfilled items manual
 *                                     (default true: refunded automatically, audited)
 *   PAY_CAPTURE=manual               capture authorized payments explicitly (default: rely on
 *                                     Razorpay auto-capture, but still capture if one arrives authorized)
 *
 *   RAZORPAY_KEY_ID / RAZORPAY_KEY_SECRET / RAZORPAY_WEBHOOK_SECRET   server-side only, never committed
 *   RAZORPAY_MODE=test                must be exactly "test"; live mode is refused by this build
 *   PAY_SIMULATOR_SECRET / PAY_SIMULATOR_WEBHOOK_SECRET               ≥ 16 chars each (simulator only)
 */
export const isProduction = (): boolean => process.env.NODE_ENV === 'production';

export function payEnabled(): boolean {
  return process.env.PAY_ENABLED === 'true';
}

export type PayProviderName = 'razorpay' | 'simulator' | 'none';

export function configuredPayProvider(): PayProviderName {
  const raw = (process.env.PAY_PROVIDER ?? '').trim().toLowerCase();
  if (raw === 'razorpay') return 'razorpay';
  // The simulator moves no money and must never be selectable in production, even by mistake.
  if (raw === 'simulator' && !isProduction()) return 'simulator';
  return 'none';
}

export function enabledPayPurposes(): PayPurpose[] {
  const raw = (process.env.PAY_PURPOSES ?? '')
    .split(',')
    .map((s) => s.trim().toUpperCase())
    .filter(Boolean);
  if (raw.includes('ALL')) return [...PAY_PURPOSES];
  return PAY_PURPOSES.filter((p) => raw.includes(p));
}

export function payPurposeEnabled(purpose: PayPurpose): boolean {
  return payEnabled() && enabledPayPurposes().includes(purpose);
}

export function payRouteEnabled(): boolean {
  return process.env.PAY_ROUTE_ENABLED === 'true';
}

export function payAutoRefundOnFulfilmentFailure(): boolean {
  return process.env.PAY_AUTO_REFUND_FULFILMENT_FAILURE !== 'false';
}

export function payManualCapture(): boolean {
  return process.env.PAY_CAPTURE === 'manual';
}

export const payError = (
  code: string,
  message: string,
  status: HttpStatus = HttpStatus.BAD_REQUEST,
  details?: Record<string, unknown>,
) => new AppException(code, message, status, details);

export const payNotFound = (what = 'Payment') =>
  payError(PayErrorCode.NOT_FOUND, `${what} was not found.`, HttpStatus.NOT_FOUND);

export const payForbidden = (message = 'You do not have access to this payment.') =>
  payError(PayErrorCode.FORBIDDEN, message, HttpStatus.FORBIDDEN);

export const payInvalidState = (message: string, details?: Record<string, unknown>) =>
  payError(PayErrorCode.INVALID_STATE, message, HttpStatus.CONFLICT, details);
