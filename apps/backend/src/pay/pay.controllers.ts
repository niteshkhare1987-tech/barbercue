import {
  Body,
  CanActivate,
  Controller,
  Get,
  Headers,
  HttpCode,
  HttpStatus,
  Inject,
  Injectable,
  Param,
  ParseUUIDPipe,
  Post,
  Put,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import type { Request } from 'express';
import { z } from 'zod';
import {
  PayErrorCode,
  Role,
  payClientFailureSchema,
  payCommissionRuleSchema,
  payCouponSchema,
  payCreateIntentSchema,
  payLinkedAccountSchema,
  payListQuerySchema,
  payRefundDecisionSchema,
  payRefundRequestSchema,
  paySalonSettingsSchema,
  paySimulatorCompleteSchema,
  payVerifyCheckoutSchema,
  type AuthenticatedUser,
  type PayClientFailureInput,
  type PayCommissionRuleInput,
  type PayCouponInput,
  type PayCreateIntentInput,
  type PayLinkedAccountInput,
  type PayListQuery,
  type PayRefundDecisionInput,
  type PayRefundRequestInput,
  type PaySalonSettingsInput,
  type PaySimulatorCompleteInput,
  type PayVerifyCheckoutInput,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PrismaService } from '../prisma/prisma.service';
import { PAY_GATEWAY, type PayGateway } from './gateway/pay-gateway';
import { RAZORPAY_EVENT_ID_HEADER, RAZORPAY_SIGNATURE_HEADER } from './gateway/razorpay.gateway';
import { SimulatorPayGateway } from './gateway/simulator.gateway';
import { PayAdminService } from './pay-admin.service';
import { payEnabled, payError, payNotFound } from './pay-config';
import { PayIntentsService } from './pay-intents.service';
import { PayReconciliationService } from './pay-reconciliation.service';
import { PayRefundsService } from './pay-refunds.service';

/** Every FastQue Pay route answers 404 until PAY_ENABLED=true (except the public config probe). */
@Injectable()
export class PayEnabledGuard implements CanActivate {
  canActivate(): boolean {
    if (!payEnabled()) throw payError(PayErrorCode.DISABLED, 'Online payments are not available.', HttpStatus.NOT_FOUND);
    return true;
  }
}

const ADMIN_VIEW = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.PLATFORM_VIEWER];
const intentIdParam = new ParseUUIDPipe();
const toggleSchema = z.object({ isActive: z.boolean() });

@Controller('pay')
export class PayPublicController {
  constructor(private readonly admin: PayAdminService) {}

  /** Lets clients show or hide payment UI. Public, reveals no secrets. */
  @Public()
  @Get('config')
  config() {
    return this.admin.publicConfig();
  }
}

@Controller('pay')
@UseGuards(PayEnabledGuard)
export class PayCustomerController {
  constructor(
    private readonly intents: PayIntentsService,
    private readonly refunds: PayRefundsService,
  ) {}

  @Throttle({ default: { ttl: 60_000, limit: 20 } })
  @Post('intents')
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Headers('idempotency-key') key: string | undefined,
    @Body(new ZodValidationPipe(payCreateIntentSchema)) body: PayCreateIntentInput,
  ) {
    return this.intents.createIntent(user, body, key);
  }

  @Throttle({ default: { ttl: 60_000, limit: 30 } })
  @Post('intents/:id/verify')
  @HttpCode(HttpStatus.OK)
  verify(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', intentIdParam) id: string,
    @Body(new ZodValidationPipe(payVerifyCheckoutSchema)) body: PayVerifyCheckoutInput,
  ) {
    return this.intents.verifyCheckout(user, id, body);
  }

  @Post('intents/:id/client-failure')
  @HttpCode(HttpStatus.NO_CONTENT)
  async clientFailure(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', intentIdParam) id: string,
    @Body(new ZodValidationPipe(payClientFailureSchema)) body: PayClientFailureInput,
  ) {
    await this.intents.recordClientFailure(user, id, body);
  }

  @Get('intents/:id')
  get(@CurrentUser() user: AuthenticatedUser, @Param('id', intentIdParam) id: string) {
    return this.intents.getIntent(user, id);
  }

  @Get('intents/:id/receipt')
  receipt(@CurrentUser() user: AuthenticatedUser, @Param('id', intentIdParam) id: string) {
    return this.intents.receipt(user, id);
  }

  @Get('me/transactions')
  mine(@CurrentUser() user: AuthenticatedUser) {
    return this.intents.listMine(user);
  }

  /** Customer (own payment), salon owner (own salon) or finance role. Always needs approval. */
  @Throttle({ default: { ttl: 60_000, limit: 10 } })
  @Post('intents/:id/refunds')
  requestRefund(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', intentIdParam) id: string,
    @Body(new ZodValidationPipe(payRefundRequestSchema)) body: PayRefundRequestInput,
  ) {
    return this.refunds.request(user, id, body);
  }
}

/**
 * Provider webhooks. Public (the provider has no session) but every request must carry a valid
 * signature over the raw body; repeat deliveries of the same event id are acknowledged and ignored.
 */
@Controller('pay/webhooks')
@UseGuards(PayEnabledGuard)
export class PayWebhookController {
  constructor(private readonly intents: PayIntentsService) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 600 } })
  @Post(':provider')
  @HttpCode(HttpStatus.OK)
  webhook(@Param('provider') provider: string, @Req() req: Request & { rawBody?: Buffer }, @Headers() headers: Record<string, string | undefined>) {
    if (provider !== this.intents.gateway.name) throw payNotFound('Webhook');
    return this.intents.handleWebhook(req.rawBody, {
      [RAZORPAY_SIGNATURE_HEADER]: headers[RAZORPAY_SIGNATURE_HEADER],
      [RAZORPAY_EVENT_ID_HEADER]: headers[RAZORPAY_EVENT_ID_HEADER],
    });
  }
}

@Controller('admin/pay')
@UseGuards(PayEnabledGuard)
@Roles(...ADMIN_VIEW)
export class PayAdminController {
  constructor(
    private readonly admin: PayAdminService,
    private readonly refunds: PayRefundsService,
    private readonly reconciliation: PayReconciliationService,
  ) {}

  @Get('overview')
  overview(@CurrentUser() user: AuthenticatedUser, @Query('from') from?: string, @Query('to') to?: string) {
    return this.admin.overview(user, { from, to });
  }

  @Get('intents')
  intents(@CurrentUser() user: AuthenticatedUser, @Query(new ZodValidationPipe(payListQuerySchema)) q: PayListQuery) {
    return this.admin.listIntents(user, q);
  }

  @Get('intents/:id')
  intent(@CurrentUser() user: AuthenticatedUser, @Param('id', intentIdParam) id: string) {
    return this.admin.intentDetail(user, id);
  }

  @Get('refunds')
  refundQueue(@Query('status') status?: string) {
    const s = ['REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'PROCESSED', 'FAILED'].includes(status ?? '') ? (status as 'REQUESTED') : undefined;
    return this.refunds.listQueue(s);
  }

  @Post('refunds/:id/decision')
  @HttpCode(HttpStatus.OK)
  decide(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', intentIdParam) id: string,
    @Body(new ZodValidationPipe(payRefundDecisionSchema)) body: PayRefundDecisionInput,
  ) {
    return this.refunds.decide(user, id, body);
  }

  @Get('webhooks')
  webhooks(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.webhooks(user);
  }

  @Get('reconciliation')
  runs(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.reconciliationRuns(user);
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('reconciliation/run')
  @HttpCode(HttpStatus.OK)
  async runNow(@CurrentUser() user: AuthenticatedUser) {
    const run = await this.reconciliation.run(user.id);
    return run ?? { running: true };
  }

  @Get('commission-rules')
  rules(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.commissionRules(user);
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('commission-rules')
  setRule(@CurrentUser() user: AuthenticatedUser, @Body(new ZodValidationPipe(payCommissionRuleSchema)) body: PayCommissionRuleInput) {
    return this.admin.setCommissionRule(user, body);
  }

  @Get('linked-accounts')
  linked(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.linkedAccounts(user);
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Put('linked-accounts')
  setLinked(@CurrentUser() user: AuthenticatedUser, @Body(new ZodValidationPipe(payLinkedAccountSchema)) body: PayLinkedAccountInput) {
    return this.admin.upsertLinkedAccount(user, body);
  }

  @Get('coupons')
  coupons(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.coupons(user);
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('coupons')
  createCoupon(@CurrentUser() user: AuthenticatedUser, @Body(new ZodValidationPipe(payCouponSchema)) body: PayCouponInput) {
    return this.admin.createCoupon(user, body);
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('coupons/:id/active')
  @HttpCode(HttpStatus.OK)
  toggleCoupon(@CurrentUser() user: AuthenticatedUser, @Param('id', intentIdParam) id: string, @Body(new ZodValidationPipe(toggleSchema)) body: { isActive: boolean }) {
    return this.admin.setCouponActive(user, id, body.isActive);
  }
}

@Controller('owner/pay/salons/:salonId')
@UseGuards(PayEnabledGuard)
@Roles(Role.SALON_OWNER, Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
export class PayOwnerController {
  constructor(private readonly admin: PayAdminService) {}

  @Get('summary')
  summary(@CurrentUser() user: AuthenticatedUser, @Param('salonId') salonId: string) {
    return this.admin.salonSummary(user, salonId);
  }

  @Get('transactions')
  transactions(@CurrentUser() user: AuthenticatedUser, @Param('salonId') salonId: string, @Query(new ZodValidationPipe(payListQuerySchema)) q: PayListQuery) {
    return this.admin.salonTransactions(user, salonId, q);
  }

  @Get('transfers')
  transfers(@CurrentUser() user: AuthenticatedUser, @Param('salonId') salonId: string) {
    return this.admin.salonTransfers(user, salonId);
  }

  @Put('settings')
  settings(@CurrentUser() user: AuthenticatedUser, @Param('salonId') salonId: string, @Body(new ZodValidationPipe(paySalonSettingsSchema)) body: PaySalonSettingsInput) {
    return this.admin.setSalonSettings(user, salonId, body);
  }
}

/**
 * LOCAL SIMULATOR ONLY — 404 unless PAY_PROVIDER=simulator (which is refused in production).
 * Plays the customer's checkout and the provider's webhooks so the flow can be tested end to end
 * without Razorpay keys. The returned handler fields are then posted to /verify like real Checkout.
 */
@Controller('pay/simulator')
@UseGuards(PayEnabledGuard)
export class PaySimulatorController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly intents: PayIntentsService,
    @Inject(PAY_GATEWAY) private readonly gateway: PayGateway,
  ) {}

  private sim(): SimulatorPayGateway {
    if (!(this.gateway instanceof SimulatorPayGateway)) throw payNotFound('Simulator');
    return this.gateway;
  }

  @Post('intents/:id/checkout')
  @HttpCode(HttpStatus.OK)
  async checkout(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', intentIdParam) id: string,
    @Body(new ZodValidationPipe(paySimulatorCompleteSchema)) body: PaySimulatorCompleteInput,
    @Query('webhooks') webhooks?: string,
  ) {
    const sim = this.sim();
    const intent = await this.prisma.payIntent.findUnique({ where: { id } });
    if (!intent || intent.customerUserId !== user.id) throw payNotFound();
    const result = sim.simulateCheckout(intent.providerOrderId, body.outcome, body.method);
    // Webhooks are delivered by default, as Razorpay would; ?webhooks=none simulates a lost webhook.
    if (webhooks !== 'none') for (const w of result.webhooks) await this.intents.handleWebhook(w.rawBody, w.headers);
    return { handler: result.handler, paymentId: result.paymentId, webhooksDelivered: webhooks === 'none' ? 0 : result.webhooks.length };
  }

  @Roles(Role.PLATFORM_ADMIN)
  @Post('refunds/:id/settle')
  @HttpCode(HttpStatus.OK)
  async settleRefund(@Param('id', intentIdParam) id: string) {
    const sim = this.sim();
    const refund = await this.prisma.payRefund.findUnique({ where: { id } });
    if (!refund?.providerRefundId) throw payNotFound('Refund');
    const w = sim.settleRefund(refund.providerRefundId, 'processed');
    return this.intents.handleWebhook(w.rawBody, w.headers);
  }
}
