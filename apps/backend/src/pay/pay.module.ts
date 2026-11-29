import { Logger, Module } from '@nestjs/common';
import { PAY_GATEWAY, UnconfiguredPayGateway, type PayGateway } from './gateway/pay-gateway';
import { RazorpayGateway } from './gateway/razorpay.gateway';
import { SimulatorPayGateway } from './gateway/simulator.gateway';
import { PayAdminService } from './pay-admin.service';
import { PayAuditService } from './pay-audit.service';
import { configuredPayProvider, payManualCapture } from './pay-config';
import {
  PayAdminController,
  PayCustomerController,
  PayEnabledGuard,
  PayOwnerController,
  PayPublicController,
  PaySimulatorController,
  PayWebhookController,
} from './pay.controllers';
import { PayIntentsService } from './pay-intents.service';
import { PayReconciliationService } from './pay-reconciliation.service';
import { PayRefundsService } from './pay-refunds.service';
import { PayRouteService } from './pay-route.service';
import { CommerceOrderPayable, HomeBookingPayable, ShopOrderPayable } from './payables/commerce.payables';
import { PAYABLE_RESOLVERS, type PayableResolver } from './payables/payable';
import { CustomerMembershipPayable, SalonSubscriptionPayable } from './payables/plans.payables';
import { SalonBookingPayable, SalonInvoicePayable } from './payables/salon.payables';

export function createPayGateway(): PayGateway {
  const logger = new Logger('PayModule');
  const provider = configuredPayProvider();
  if (provider === 'razorpay') {
    // Throws (and stops startup) if the mode is not "test" or credentials are missing.
    const g = new RazorpayGateway({
      keyId: process.env.RAZORPAY_KEY_ID ?? '',
      keySecret: process.env.RAZORPAY_KEY_SECRET ?? '',
      webhookSecret: process.env.RAZORPAY_WEBHOOK_SECRET ?? '',
      mode: (process.env.RAZORPAY_MODE ?? '').trim().toLowerCase(),
    });
    logger.warn('FastQue Pay is using Razorpay in TEST MODE. No real money moves.');
    return g;
  }
  if (provider === 'simulator') {
    logger.warn('FastQue Pay is using the LOCAL SIMULATOR. No provider is contacted and no money moves.');
    return new SimulatorPayGateway(process.env.PAY_SIMULATOR_SECRET ?? '', process.env.PAY_SIMULATOR_WEBHOOK_SECRET ?? '', payManualCapture());
  }
  return new UnconfiguredPayGateway();
}

/**
 * FastQue Pay — central, provider-agnostic payments (Razorpay first, test mode only).
 * Off by default (PAY_ENABLED); see pay-config.ts and docs/pay/.
 */
@Module({
  controllers: [
    PayPublicController,
    PayCustomerController,
    PayWebhookController,
    PayAdminController,
    PayOwnerController,
    PaySimulatorController,
  ],
  providers: [
    PayEnabledGuard,
    PayAuditService,
    PayRouteService,
    PayRefundsService,
    PayIntentsService,
    PayReconciliationService,
    PayAdminService,
    SalonBookingPayable,
    SalonInvoicePayable,
    HomeBookingPayable,
    ShopOrderPayable,
    CommerceOrderPayable,
    SalonSubscriptionPayable,
    CustomerMembershipPayable,
    { provide: PAY_GATEWAY, useFactory: createPayGateway },
    {
      provide: PAYABLE_RESOLVERS,
      useFactory: (...r: PayableResolver[]) => r,
      inject: [
        SalonBookingPayable,
        SalonInvoicePayable,
        HomeBookingPayable,
        ShopOrderPayable,
        CommerceOrderPayable,
        SalonSubscriptionPayable,
        CustomerMembershipPayable,
      ],
    },
  ],
  exports: [PayAdminService],
})
export class PayModule {}
