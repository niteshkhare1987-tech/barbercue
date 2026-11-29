import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BookingStatus,
  InvoicePaymentKind,
  InvoicePaymentMethod,
  InvoiceStatus,
  Prisma,
} from '@prisma/client';
import {
  PayErrorCode,
  computeAdvancePaise,
  decimalStringToPaise,
  type AuthenticatedUser,
  type PayIntentKind,
} from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { payError, payNotFound } from '../pay-config';
import type { FulfilResult, PayableIntent, PayableQuote, PayableResolver, Tx } from './payable';

export const nothingDue = (message = 'Nothing is due for this.') =>
  payError(PayErrorCode.NOTHING_DUE, message, HttpStatus.CONFLICT);

const toPaise = (d: Prisma.Decimal | null | undefined) => (d ? decimalStringToPaise(d.toString()) : 0);

/** Same invariant BookingsService exposes as payableAmount: services − online discount − credits. */
export function bookingPayablePaise(b: {
  services: { price: Prisma.Decimal }[];
  onlineBookingDiscountAmount: Prisma.Decimal | null;
  creditsRedeemedAmount: Prisma.Decimal | null;
}): number {
  const services = b.services.reduce((s, x) => s + toPaise(x.price), 0);
  return Math.max(0, services - toPaise(b.onlineBookingDiscountAmount) - toPaise(b.creditsRedeemedAmount));
}

const PAYABLE_BOOKING_STATUSES: BookingStatus[] = [
  BookingStatus.PENDING_PAYMENT,
  BookingStatus.CONFIRMED,
  BookingStatus.COMPLETED,
];

/** Appointment prepayment: ADVANCE (salon policy %), FULL, or BALANCE after an advance. */
@Injectable()
export class SalonBookingPayable implements PayableResolver {
  readonly purpose = 'SALON_BOOKING' as const;
  constructor(private readonly prisma: PrismaService) {}

  async quote(
    input: { referenceId: string; kind: PayIntentKind },
    actor: AuthenticatedUser,
    alreadyPaidPaise: number,
  ): Promise<PayableQuote> {
    const b = await this.prisma.booking.findUnique({
      where: { id: input.referenceId },
      include: {
        services: { select: { price: true } },
        salon: { select: { id: true, name: true, paymentPolicy: true } },
      },
    });
    if (!b || b.customerId !== actor.id) throw payNotFound('Booking');
    if (!PAYABLE_BOOKING_STATUSES.includes(b.status)) throw nothingDue('This booking can no longer be paid.');
    if (!b.salon.paymentPolicy?.gatewayEnabled)
      throw payError(PayErrorCode.PURPOSE_DISABLED, 'This salon does not accept online payment yet. Please pay at the salon.', HttpStatus.CONFLICT);
    const total = bookingPayablePaise(b);
    let gross: number;
    if (input.kind === 'ADVANCE') {
      if (alreadyPaidPaise > 0) throw nothingDue('The advance for this booking is already paid.');
      gross = b.prepaymentRequiredAmount
        ? toPaise(b.prepaymentRequiredAmount)
        : computeAdvancePaise(total, b.salon.paymentPolicy.prepaymentPercentage ?? 100);
    } else if (input.kind === 'BALANCE') {
      gross = total - alreadyPaidPaise;
    } else {
      if (alreadyPaidPaise > 0) throw nothingDue('Part of this booking is already paid. Pay the balance instead.');
      gross = total;
    }
    if (gross <= 0) throw nothingDue();
    const label = input.kind === 'ADVANCE' ? 'Advance' : input.kind === 'BALANCE' ? 'Balance' : 'Payment';
    return {
      grossPaise: gross,
      description: `${label} for your booking at ${b.salon.name}`.slice(0, 200),
      payeeType: 'SALON',
      payeeId: b.salonId,
      salonId: b.salonId,
      customerUserId: actor.id,
    };
  }

  async fulfil(tx: Tx, intent: PayableIntent): Promise<FulfilResult> {
    const b = await tx.booking.findUnique({ where: { id: intent.referenceId }, select: { id: true, status: true } });
    if (!b) return { ok: false, reason: 'Booking no longer exists.' };
    if (b.status === BookingStatus.PENDING_PAYMENT) {
      // Compare-and-set: a concurrent expiry sweep wins or loses atomically.
      const claimed = await tx.booking.updateMany({
        where: { id: b.id, status: BookingStatus.PENDING_PAYMENT },
        data: { status: BookingStatus.CONFIRMED },
      });
      if (claimed.count === 0) return { ok: false, reason: 'The booking hold expired before the payment completed.' };
      await tx.auditLog.create({
        data: {
          actorUserId: intent.customerUserId,
          action: 'BOOKING_CONFIRMED_BY_PAYMENT',
          entityType: 'Booking',
          entityId: b.id,
          metadata: { payIntentId: intent.id, amountPaise: intent.amountPaise },
        },
      });
      return { ok: true };
    }
    if (b.status === BookingStatus.CONFIRMED || b.status === BookingStatus.COMPLETED) return { ok: true };
    return { ok: false, reason: `The booking is ${b.status.toLowerCase().replace(/_/g, ' ')}.` };
  }
}

/** Live-queue visit / counter bill / balance after an advance: pays a salon invoice's balance. */
@Injectable()
export class SalonInvoicePayable implements PayableResolver {
  readonly purpose = 'SALON_INVOICE' as const;
  constructor(private readonly prisma: PrismaService) {}

  private async balancePaise(db: Tx | PrismaService, invoiceId: string) {
    const inv = await db.invoice.findUnique({
      where: { id: invoiceId },
      include: { payments: { select: { kind: true, amount: true } }, salon: { select: { name: true } } },
    });
    if (!inv) return null;
    const paid = inv.payments.reduce(
      (s, p) => s + (p.kind === InvoicePaymentKind.PAYMENT ? 1 : -1) * toPaise(p.amount),
      0,
    );
    return { inv, balance: toPaise(inv.total) - paid };
  }

  async quote(input: { referenceId: string }, actor: AuthenticatedUser): Promise<PayableQuote> {
    const r = await this.balancePaise(this.prisma, input.referenceId);
    if (!r || r.inv.customerId !== actor.id) throw payNotFound('Invoice');
    if (r.inv.status !== InvoiceStatus.ISSUED) throw nothingDue('This bill is void.');
    if (r.balance <= 0) throw nothingDue('This bill is already paid.');
    return {
      grossPaise: r.balance,
      description: `Bill ${r.inv.number} at ${r.inv.salon.name}`.slice(0, 200),
      payeeType: 'SALON',
      payeeId: r.inv.salonId,
      salonId: r.inv.salonId,
      customerUserId: actor.id,
    };
  }

  async fulfil(tx: Tx, intent: PayableIntent, payment: { providerPaymentId: string; method: string | null }): Promise<FulfilResult> {
    const r = await this.balancePaise(tx, intent.referenceId);
    if (!r || r.inv.status !== InvoiceStatus.ISSUED) return { ok: false, reason: 'The bill was voided.' };
    // The intent amount may be less than the balance if a coupon applied; the gross is what was
    // owed. Anything already settled at the counter in the meantime makes this an overpayment.
    if (r.balance <= 0) return { ok: false, reason: 'The bill was already paid at the salon.' };
    const method =
      payment.method === 'upi' ? InvoicePaymentMethod.UPI : payment.method === 'card' ? InvoicePaymentMethod.CARD : InvoicePaymentMethod.OTHER;
    await tx.invoicePayment.create({
      data: {
        invoiceId: r.inv.id,
        salonId: r.inv.salonId,
        kind: InvoicePaymentKind.PAYMENT,
        method,
        amount: new Prisma.Decimal(Math.min(intent.amountPaise, r.balance)).div(100),
        reference: `fastque-pay:${payment.providerPaymentId}`.slice(0, 80),
        note: 'Paid online with FastQue Pay',
        recordedByUserId: intent.customerUserId ?? 'fastque-pay',
        idempotencyKey: `pay:${intent.id}`,
      },
    });
    return { ok: true };
  }

  async onRefunded(tx: Tx, intent: PayableIntent, refund: { id: string; amountPaise: number }): Promise<void> {
    const inv = await tx.invoice.findUnique({ where: { id: intent.referenceId }, select: { id: true, salonId: true } });
    if (!inv) return;
    // One REFUND row per processed refund, keyed so a repeat call is a no-op.
    await tx.invoicePayment.upsert({
      where: { idempotencyKey: `pay-refund:${refund.id}` },
      update: {},
      create: {
        invoiceId: inv.id,
        salonId: inv.salonId,
        kind: InvoicePaymentKind.REFUND,
        method: InvoicePaymentMethod.OTHER,
        amount: new Prisma.Decimal(refund.amountPaise).div(100),
        reference: `fastque-pay-refund:${intent.id}`.slice(0, 80),
        note: 'Refunded through FastQue Pay',
        recordedByUserId: 'fastque-pay',
        idempotencyKey: `pay-refund:${refund.id}`,
      },
    });
  }
}
