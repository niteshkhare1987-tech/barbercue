-- FastQue Pay: central payment layer (flag-gated, off by default). Additive only.

-- CreateEnum
CREATE TYPE "PayPurpose" AS ENUM ('SALON_BOOKING', 'SALON_INVOICE', 'HOME_BOOKING', 'SHOP_ORDER', 'COMMERCE_ORDER', 'SALON_SUBSCRIPTION', 'CUSTOMER_MEMBERSHIP');

-- CreateEnum
CREATE TYPE "PayIntentKind" AS ENUM ('FULL', 'ADVANCE', 'BALANCE');

-- CreateEnum
CREATE TYPE "PayIntentStatus" AS ENUM ('CREATED', 'ATTEMPTED', 'PAID', 'FAILED', 'EXPIRED', 'CANCELLED', 'PARTIALLY_REFUNDED', 'REFUNDED');

-- CreateEnum
CREATE TYPE "PayFulfilment" AS ENUM ('PENDING', 'FULFILLED', 'FAILED');

-- CreateEnum
CREATE TYPE "PayPaymentStatus" AS ENUM ('CREATED', 'AUTHORIZED', 'CAPTURED', 'FAILED');

-- CreateEnum
CREATE TYPE "PayRefundStatus" AS ENUM ('REQUESTED', 'APPROVED', 'REJECTED', 'PROCESSING', 'PROCESSED', 'FAILED');

-- CreateEnum
CREATE TYPE "PayRefundReason" AS ENUM ('CUSTOMER_REQUEST', 'CANCELLED_BY_BUSINESS', 'SERVICE_ISSUE', 'DUPLICATE', 'FULFILMENT_FAILED', 'OTHER');

-- CreateEnum
CREATE TYPE "PayTransferStatus" AS ENUM ('PENDING', 'CREATED', 'PROCESSED', 'FAILED', 'REVERSED', 'PARTIALLY_REVERSED');

-- CreateEnum
CREATE TYPE "PayPayeeType" AS ENUM ('PLATFORM', 'SALON', 'HOME_PROVIDER', 'COMMERCE_SELLER');

-- CreateEnum
CREATE TYPE "PayLinkedAccountStatus" AS ENUM ('PENDING', 'ACTIVE', 'SUSPENDED');

-- CreateEnum
CREATE TYPE "PayCouponKind" AS ENUM ('PERCENT', 'FIXED');

-- AlterEnum
-- This migration adds more than one value to an enum.
-- With PostgreSQL versions 11 and earlier, this is not possible
-- in a single migration. This can be worked around by creating
-- multiple migrations, each migration adding only one value to
-- the enum.


ALTER TYPE "CommercePaymentStatus" ADD VALUE 'PAID_ONLINE';
ALTER TYPE "CommercePaymentStatus" ADD VALUE 'REFUNDED_ONLINE';

-- AlterTable
ALTER TABLE "salon_payment_policies" ADD COLUMN     "gatewayEnabled" BOOLEAN NOT NULL DEFAULT false;

-- CreateTable
CREATE TABLE "pay_intents" (
    "id" TEXT NOT NULL,
    "purpose" "PayPurpose" NOT NULL,
    "referenceId" VARCHAR(60) NOT NULL,
    "kind" "PayIntentKind" NOT NULL DEFAULT 'FULL',
    "planId" VARCHAR(60),
    "customerUserId" TEXT,
    "payeeType" "PayPayeeType" NOT NULL,
    "payeeId" VARCHAR(60),
    "salonId" TEXT,
    "grossPaise" INTEGER NOT NULL,
    "discountPaise" INTEGER NOT NULL DEFAULT 0,
    "amountPaise" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL DEFAULT 'INR',
    "couponId" TEXT,
    "commissionBps" INTEGER NOT NULL DEFAULT 0,
    "commissionFlatPaise" INTEGER NOT NULL DEFAULT 0,
    "commissionPaise" INTEGER NOT NULL DEFAULT 0,
    "amountRefundedPaise" INTEGER NOT NULL DEFAULT 0,
    "provider" VARCHAR(20) NOT NULL,
    "providerOrderId" VARCHAR(80) NOT NULL,
    "receipt" VARCHAR(40) NOT NULL,
    "idempotencyKey" VARCHAR(160) NOT NULL,
    "status" "PayIntentStatus" NOT NULL DEFAULT 'CREATED',
    "fulfilment" "PayFulfilment" NOT NULL DEFAULT 'PENDING',
    "description" VARCHAR(200) NOT NULL,
    "attemptCount" INTEGER NOT NULL DEFAULT 0,
    "failureCode" VARCHAR(60),
    "failureReason" VARCHAR(200),
    "expiresAt" TIMESTAMPTZ(6) NOT NULL,
    "paidAt" TIMESTAMPTZ(6),
    "fulfilledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pay_intents_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_payments" (
    "id" TEXT NOT NULL,
    "intentId" TEXT NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "providerPaymentId" VARCHAR(80) NOT NULL,
    "status" "PayPaymentStatus" NOT NULL DEFAULT 'CREATED',
    "method" VARCHAR(30),
    "amountPaise" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "feePaise" INTEGER,
    "taxPaise" INTEGER,
    "errorCode" VARCHAR(60),
    "errorReason" VARCHAR(200),
    "signatureVerifiedAt" TIMESTAMPTZ(6),
    "capturedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pay_payments_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_refunds" (
    "id" TEXT NOT NULL,
    "intentId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "reason" "PayRefundReason" NOT NULL,
    "note" VARCHAR(500),
    "status" "PayRefundStatus" NOT NULL DEFAULT 'REQUESTED',
    "requestedById" TEXT,
    "decidedById" TEXT,
    "decidedAt" TIMESTAMPTZ(6),
    "decisionNote" VARCHAR(500),
    "providerRefundId" VARCHAR(80),
    "idempotencyKey" VARCHAR(80) NOT NULL,
    "failureReason" VARCHAR(200),
    "processedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pay_refunds_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_webhook_events" (
    "id" TEXT NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "providerEventId" VARCHAR(120) NOT NULL,
    "eventType" VARCHAR(60) NOT NULL,
    "payload" JSONB NOT NULL,
    "processedAt" TIMESTAMPTZ(6),
    "error" VARCHAR(300),
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_webhook_events_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_linked_accounts" (
    "id" TEXT NOT NULL,
    "payeeType" "PayPayeeType" NOT NULL,
    "payeeId" VARCHAR(60) NOT NULL,
    "provider" VARCHAR(20) NOT NULL,
    "providerAccountId" VARCHAR(60) NOT NULL,
    "status" "PayLinkedAccountStatus" NOT NULL DEFAULT 'PENDING',
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pay_linked_accounts_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_commission_rules" (
    "id" TEXT NOT NULL,
    "purpose" "PayPurpose" NOT NULL,
    "payeeType" "PayPayeeType",
    "payeeId" VARCHAR(60),
    "bps" INTEGER NOT NULL,
    "flatPaise" INTEGER NOT NULL DEFAULT 0,
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pay_commission_rules_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_transfers" (
    "id" TEXT NOT NULL,
    "intentId" TEXT NOT NULL,
    "paymentId" TEXT NOT NULL,
    "linkedAccountId" TEXT NOT NULL,
    "amountPaise" INTEGER NOT NULL,
    "commissionPaise" INTEGER NOT NULL,
    "reversedPaise" INTEGER NOT NULL DEFAULT 0,
    "status" "PayTransferStatus" NOT NULL DEFAULT 'PENDING',
    "providerTransferId" VARCHAR(80),
    "idempotencyKey" VARCHAR(80) NOT NULL,
    "failureReason" VARCHAR(200),
    "processedAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "pay_transfers_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_coupons" (
    "id" TEXT NOT NULL,
    "code" VARCHAR(30) NOT NULL,
    "description" VARCHAR(200),
    "kind" "PayCouponKind" NOT NULL,
    "value" INTEGER NOT NULL,
    "maxDiscountPaise" INTEGER,
    "minAmountPaise" INTEGER NOT NULL DEFAULT 0,
    "purposes" "PayPurpose"[],
    "usageLimit" INTEGER,
    "perCustomer" INTEGER NOT NULL DEFAULT 1,
    "startsAt" TIMESTAMPTZ(6),
    "endsAt" TIMESTAMPTZ(6),
    "isActive" BOOLEAN NOT NULL DEFAULT true,
    "createdById" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_coupons_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_coupon_redemptions" (
    "id" TEXT NOT NULL,
    "couponId" TEXT NOT NULL,
    "intentId" TEXT NOT NULL,
    "customerUserId" TEXT NOT NULL,
    "released" BOOLEAN NOT NULL DEFAULT false,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_coupon_redemptions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_audit_logs" (
    "id" TEXT NOT NULL,
    "actorUserId" TEXT,
    "action" VARCHAR(60) NOT NULL,
    "entityType" VARCHAR(40) NOT NULL,
    "entityId" VARCHAR(80) NOT NULL,
    "metadata" JSONB,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_audit_logs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_reconciliation_runs" (
    "id" TEXT NOT NULL,
    "triggeredById" TEXT,
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),
    "checked" INTEGER NOT NULL DEFAULT 0,
    "recovered" INTEGER NOT NULL DEFAULT 0,
    "expired" INTEGER NOT NULL DEFAULT 0,
    "mismatches" INTEGER NOT NULL DEFAULT 0,
    "summary" JSONB,

    CONSTRAINT "pay_reconciliation_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_reconciliation_items" (
    "id" TEXT NOT NULL,
    "runId" TEXT NOT NULL,
    "intentId" TEXT,
    "kind" VARCHAR(40) NOT NULL,
    "detail" VARCHAR(300) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_reconciliation_items_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "pay_salon_plan_periods" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "planId" TEXT NOT NULL,
    "intentId" TEXT NOT NULL,
    "periodStart" TIMESTAMPTZ(6) NOT NULL,
    "periodEnd" TIMESTAMPTZ(6) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "pay_salon_plan_periods_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "pay_intents_providerOrderId_key" ON "pay_intents"("providerOrderId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_intents_receipt_key" ON "pay_intents"("receipt");

-- CreateIndex
CREATE UNIQUE INDEX "pay_intents_idempotencyKey_key" ON "pay_intents"("idempotencyKey");

-- CreateIndex
CREATE INDEX "pay_intents_purpose_referenceId_idx" ON "pay_intents"("purpose", "referenceId");

-- CreateIndex
CREATE INDEX "pay_intents_customerUserId_createdAt_idx" ON "pay_intents"("customerUserId", "createdAt");

-- CreateIndex
CREATE INDEX "pay_intents_salonId_createdAt_idx" ON "pay_intents"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "pay_intents_status_createdAt_idx" ON "pay_intents"("status", "createdAt");

-- CreateIndex
CREATE INDEX "pay_intents_payeeType_payeeId_idx" ON "pay_intents"("payeeType", "payeeId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_payments_providerPaymentId_key" ON "pay_payments"("providerPaymentId");

-- CreateIndex
CREATE INDEX "pay_payments_intentId_idx" ON "pay_payments"("intentId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_refunds_providerRefundId_key" ON "pay_refunds"("providerRefundId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_refunds_idempotencyKey_key" ON "pay_refunds"("idempotencyKey");

-- CreateIndex
CREATE INDEX "pay_refunds_intentId_idx" ON "pay_refunds"("intentId");

-- CreateIndex
CREATE INDEX "pay_refunds_status_createdAt_idx" ON "pay_refunds"("status", "createdAt");

-- CreateIndex
CREATE INDEX "pay_webhook_events_receivedAt_idx" ON "pay_webhook_events"("receivedAt");

-- CreateIndex
CREATE UNIQUE INDEX "pay_webhook_events_provider_providerEventId_key" ON "pay_webhook_events"("provider", "providerEventId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_linked_accounts_payeeType_payeeId_provider_key" ON "pay_linked_accounts"("payeeType", "payeeId", "provider");

-- CreateIndex
CREATE INDEX "pay_commission_rules_purpose_isActive_idx" ON "pay_commission_rules"("purpose", "isActive");

-- CreateIndex
CREATE UNIQUE INDEX "pay_transfers_providerTransferId_key" ON "pay_transfers"("providerTransferId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_transfers_paymentId_key" ON "pay_transfers"("paymentId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_transfers_idempotencyKey_key" ON "pay_transfers"("idempotencyKey");

-- CreateIndex
CREATE INDEX "pay_transfers_intentId_idx" ON "pay_transfers"("intentId");

-- CreateIndex
CREATE INDEX "pay_transfers_status_createdAt_idx" ON "pay_transfers"("status", "createdAt");

-- CreateIndex
CREATE UNIQUE INDEX "pay_coupons_code_key" ON "pay_coupons"("code");

-- CreateIndex
CREATE UNIQUE INDEX "pay_coupon_redemptions_intentId_key" ON "pay_coupon_redemptions"("intentId");

-- CreateIndex
CREATE INDEX "pay_coupon_redemptions_couponId_customerUserId_idx" ON "pay_coupon_redemptions"("couponId", "customerUserId");

-- CreateIndex
CREATE INDEX "pay_audit_logs_entityType_entityId_idx" ON "pay_audit_logs"("entityType", "entityId");

-- CreateIndex
CREATE INDEX "pay_audit_logs_createdAt_idx" ON "pay_audit_logs"("createdAt");

-- CreateIndex
CREATE INDEX "pay_reconciliation_runs_startedAt_idx" ON "pay_reconciliation_runs"("startedAt");

-- CreateIndex
CREATE INDEX "pay_reconciliation_items_runId_idx" ON "pay_reconciliation_items"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "pay_salon_plan_periods_intentId_key" ON "pay_salon_plan_periods"("intentId");

-- CreateIndex
CREATE INDEX "pay_salon_plan_periods_salonId_periodEnd_idx" ON "pay_salon_plan_periods"("salonId", "periodEnd");

-- AddForeignKey
ALTER TABLE "pay_intents" ADD CONSTRAINT "pay_intents_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "pay_coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_payments" ADD CONSTRAINT "pay_payments_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "pay_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_refunds" ADD CONSTRAINT "pay_refunds_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "pay_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_refunds" ADD CONSTRAINT "pay_refunds_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "pay_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_transfers" ADD CONSTRAINT "pay_transfers_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "pay_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_transfers" ADD CONSTRAINT "pay_transfers_paymentId_fkey" FOREIGN KEY ("paymentId") REFERENCES "pay_payments"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_transfers" ADD CONSTRAINT "pay_transfers_linkedAccountId_fkey" FOREIGN KEY ("linkedAccountId") REFERENCES "pay_linked_accounts"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_coupon_redemptions" ADD CONSTRAINT "pay_coupon_redemptions_couponId_fkey" FOREIGN KEY ("couponId") REFERENCES "pay_coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_coupon_redemptions" ADD CONSTRAINT "pay_coupon_redemptions_intentId_fkey" FOREIGN KEY ("intentId") REFERENCES "pay_intents"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "pay_reconciliation_items" ADD CONSTRAINT "pay_reconciliation_items_runId_fkey" FOREIGN KEY ("runId") REFERENCES "pay_reconciliation_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- ---------------------------------------------------------------- integrity rules
-- Money is positive integer paise; a refund can never be zero or negative.
ALTER TABLE "pay_intents" ADD CONSTRAINT "pay_intents_amounts_chk" CHECK (
  "amountPaise" >= 100 AND "grossPaise" >= "amountPaise" AND "discountPaise" >= 0
  AND "discountPaise" = "grossPaise" - "amountPaise"
  AND "commissionPaise" >= 0 AND "commissionPaise" <= "amountPaise"
  AND "amountRefundedPaise" >= 0 AND "amountRefundedPaise" <= "amountPaise"
  AND "currency" = 'INR'
);
ALTER TABLE "pay_payments" ADD CONSTRAINT "pay_payments_amount_chk" CHECK ("amountPaise" > 0);
ALTER TABLE "pay_refunds" ADD CONSTRAINT "pay_refunds_amount_chk" CHECK ("amountPaise" > 0);
ALTER TABLE "pay_transfers" ADD CONSTRAINT "pay_transfers_amount_chk" CHECK ("amountPaise" > 0 AND "reversedPaise" >= 0 AND "reversedPaise" <= "amountPaise");
ALTER TABLE "pay_commission_rules" ADD CONSTRAINT "pay_commission_rules_chk" CHECK ("bps" BETWEEN 0 AND 5000 AND "flatPaise" >= 0);
ALTER TABLE "pay_coupons" ADD CONSTRAINT "pay_coupons_value_chk" CHECK ("value" > 0 AND ("kind" <> 'PERCENT' OR "value" <= 100));

-- At most one live payable per (purpose, reference, kind): two tabs or a double tap can never
-- produce two orders that could both be paid.
CREATE UNIQUE INDEX "pay_intents_one_live_per_reference"
  ON "pay_intents" ("purpose", "referenceId", "kind")
  WHERE "status" IN ('CREATED', 'ATTEMPTED', 'PAID', 'PARTIALLY_REFUNDED');

-- Only one active commission rule per scope.
CREATE UNIQUE INDEX "pay_commission_rules_one_active_scope"
  ON "pay_commission_rules" ("purpose", COALESCE("payeeType", 'PLATFORM'::"PayPayeeType"), COALESCE("payeeId", ''))
  WHERE "isActive";

-- The payment audit trail is append-only.
CREATE FUNCTION pay_audit_logs_append_only() RETURNS trigger AS $$
BEGIN
  RAISE EXCEPTION 'pay_audit_logs is append-only';
END;
$$ LANGUAGE plpgsql;
CREATE TRIGGER pay_audit_logs_no_update BEFORE UPDATE OR DELETE ON "pay_audit_logs"
  FOR EACH ROW EXECUTE FUNCTION pay_audit_logs_append_only();
