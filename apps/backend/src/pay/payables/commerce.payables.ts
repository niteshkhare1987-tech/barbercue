import { Injectable } from '@nestjs/common';
import { HomeBookingStatus, HomePaymentStatus, HomeRefundStatus, Prisma } from '@prisma/client';
import { decimalStringToPaise, type AuthenticatedUser } from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { payNotFound } from '../pay-config';
import { nothingDue } from './salon.payables';
import type { FulfilResult, PayableIntent, PayableQuote, PayableResolver, Tx } from './payable';

const toPaise = (d: Prisma.Decimal) => decimalStringToPaise(d.toString());

/** Salon product marketplace: a pickup order is paid online instead of at the salon. */
@Injectable()
export class ShopOrderPayable implements PayableResolver {
  readonly purpose = 'SHOP_ORDER' as const;
  constructor(private readonly prisma: PrismaService) {}

  async quote(input: { referenceId: string }, actor: AuthenticatedUser): Promise<PayableQuote> {
    const o = await this.prisma.shopOrder.findUnique({
      where: { id: input.referenceId },
      include: { salon: { select: { name: true } } },
    });
    if (!o || o.customerUserId !== actor.id) throw payNotFound('Order');
    if (['CANCELLED', 'EXPIRED', 'COMPLETED'].includes(o.status) || o.paymentStatus !== 'UNPAID')
      throw nothingDue('This order is not awaiting payment.');
    return {
      grossPaise: toPaise(o.total),
      description: `Order ${o.orderNumber} from ${o.salon.name}`.slice(0, 200),
      payeeType: 'SALON',
      payeeId: o.salonId,
      salonId: o.salonId,
      customerUserId: actor.id,
    };
  }

  async fulfil(tx: Tx, intent: PayableIntent): Promise<FulfilResult> {
    const claimed = await tx.shopOrder.updateMany({
      where: { id: intent.referenceId, paymentStatus: 'UNPAID', status: { notIn: ['CANCELLED', 'EXPIRED'] } },
      data: { paymentMethod: 'ONLINE', paymentStatus: 'PAID_ONLINE' },
    });
    return claimed.count === 1 ? { ok: true } : { ok: false, reason: 'The order was cancelled or already paid.' };
  }

  async voided(intent: PayableIntent) {
    const o = await this.prisma.shopOrder.findUnique({ where: { id: intent.referenceId }, select: { status: true } });
    if (o && (o.status === 'CANCELLED' || o.status === 'EXPIRED')) return { auto: true, reason: `The order was ${o.status.toLowerCase()} after payment.` };
    return null;
  }

  async onRefunded(tx: Tx, intent: PayableIntent, _r: unknown, totalRefundedPaise: number): Promise<void> {
    if (totalRefundedPaise >= intent.amountPaise)
      await tx.shopOrder.updateMany({ where: { id: intent.referenceId, paymentStatus: 'PAID_ONLINE' }, data: { paymentStatus: 'REFUNDED' } });
  }
}

/** FastQue direct product sales: a cash-on-delivery order is prepaid online instead. */
@Injectable()
export class CommerceOrderPayable implements PayableResolver {
  readonly purpose = 'COMMERCE_ORDER' as const;
  constructor(private readonly prisma: PrismaService) {}

  async quote(input: { referenceId: string }, actor: AuthenticatedUser): Promise<PayableQuote> {
    const o = await this.prisma.commerceOrder.findUnique({ where: { id: input.referenceId } });
    if (!o || o.customerUserId !== actor.id) throw payNotFound('Order');
    if (!['PLACED', 'CONFIRMED', 'PROCESSING', 'PACKED'].includes(o.status) || o.paymentStatus !== 'COD_PENDING')
      throw nothingDue('This order is not awaiting payment.');
    return {
      grossPaise: toPaise(o.total),
      description: `FastQue order ${o.orderNumber}`.slice(0, 200),
      payeeType: 'COMMERCE_SELLER',
      payeeId: o.sellerId,
      salonId: null,
      customerUserId: actor.id,
    };
  }

  async fulfil(tx: Tx, intent: PayableIntent): Promise<FulfilResult> {
    const claimed = await tx.commerceOrder.updateMany({
      where: { id: intent.referenceId, paymentStatus: 'COD_PENDING', status: { in: ['PLACED', 'CONFIRMED', 'PROCESSING', 'PACKED'] } },
      data: { paymentMethod: 'ONLINE', paymentStatus: 'PAID_ONLINE' },
    });
    return claimed.count === 1 ? { ok: true } : { ok: false, reason: 'The order was cancelled, shipped or already paid.' };
  }

  async voided(intent: PayableIntent) {
    const o = await this.prisma.commerceOrder.findUnique({ where: { id: intent.referenceId }, select: { status: true } });
    if (o && ['CANCELLED', 'DELIVERY_FAILED', 'RETURN_TO_ORIGIN'].includes(o.status))
      return { auto: true, reason: `The order was ${o.status.toLowerCase().replace(/_/g, ' ')} after payment.` };
    return null;
  }

  async onRefunded(tx: Tx, intent: PayableIntent, _r: unknown, totalRefundedPaise: number): Promise<void> {
    if (totalRefundedPaise >= intent.amountPaise)
      await tx.commerceOrder.updateMany({ where: { id: intent.referenceId, paymentStatus: 'PAID_ONLINE' }, data: { paymentStatus: 'REFUNDED_ONLINE' } });
  }
}

const HOME_UNPAYABLE: HomeBookingStatus[] = [
  HomeBookingStatus.DRAFT,
  HomeBookingStatus.EXPIRED,
  HomeBookingStatus.NO_PROFESSIONAL,
  HomeBookingStatus.CANCELLED_BY_CUSTOMER,
  HomeBookingStatus.CANCELLED_BY_PROFESSIONAL,
  HomeBookingStatus.CANCELLED_BY_SALON,
  HomeBookingStatus.CANCELLED_BY_PLATFORM,
  HomeBookingStatus.CUSTOMER_NO_SHOW,
  HomeBookingStatus.PROFESSIONAL_NO_SHOW,
  HomeBookingStatus.CLOSED,
];

/** FastQue Home: the customer pays the quoted total online. */
@Injectable()
export class HomeBookingPayable implements PayableResolver {
  readonly purpose = 'HOME_BOOKING' as const;
  constructor(private readonly prisma: PrismaService) {}

  async quote(input: { referenceId: string }, actor: AuthenticatedUser): Promise<PayableQuote> {
    const b = await this.prisma.homeBooking.findUnique({
      where: { id: input.referenceId },
      include: { provider: { select: { id: true, displayName: true } } },
    });
    if (!b || b.customerId !== actor.id) throw payNotFound('Home booking');
    if (HOME_UNPAYABLE.includes(b.status) || b.paymentStatus === HomePaymentStatus.CONFIRMED || b.paymentStatus === HomePaymentStatus.PARTIAL)
      throw nothingDue('This home booking is not awaiting payment.');
    return {
      grossPaise: b.totalPaise,
      description: `FastQue Home booking ${b.code} with ${b.provider.displayName}`.slice(0, 200),
      payeeType: 'HOME_PROVIDER',
      payeeId: b.providerId,
      salonId: null,
      customerUserId: actor.id,
    };
  }

  async fulfil(tx: Tx, intent: PayableIntent): Promise<FulfilResult> {
    const claimed = await tx.homeBooking.updateMany({
      where: {
        id: intent.referenceId,
        status: { notIn: HOME_UNPAYABLE },
        paymentStatus: { in: [HomePaymentStatus.NOT_DUE, HomePaymentStatus.PENDING] },
      },
      data: { paymentStatus: HomePaymentStatus.CONFIRMED },
    });
    return claimed.count === 1 ? { ok: true } : { ok: false, reason: 'The home booking was cancelled or already paid.' };
  }

  async voided(intent: PayableIntent) {
    const b = await this.prisma.homeBooking.findUnique({ where: { id: intent.referenceId }, select: { status: true } });
    if (!b) return null;
    const businessSide: HomeBookingStatus[] = [
      HomeBookingStatus.CANCELLED_BY_PROFESSIONAL,
      HomeBookingStatus.CANCELLED_BY_SALON,
      HomeBookingStatus.CANCELLED_BY_PLATFORM,
      HomeBookingStatus.NO_PROFESSIONAL,
      HomeBookingStatus.PROFESSIONAL_NO_SHOW,
      HomeBookingStatus.EXPIRED,
    ];
    if (businessSide.includes(b.status)) return { auto: true, reason: `Home booking ${b.status.toLowerCase().replace(/_/g, ' ')} after payment.` };
    // Customer cancellations follow the cancellation terms, so a person reviews the refund.
    if (b.status === HomeBookingStatus.CANCELLED_BY_CUSTOMER) return { auto: false, reason: 'Customer cancelled after payment.' };
    return null;
  }

  async onRefunded(tx: Tx, intent: PayableIntent): Promise<void> {
    await tx.homeBooking.updateMany({
      where: { id: intent.referenceId },
      data: { refundStatus: HomeRefundStatus.RECORDED },
    });
  }
}
