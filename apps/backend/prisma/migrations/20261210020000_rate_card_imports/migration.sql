-- Additive only: automatic salon rate-card extraction. When an onboarding application is
-- submitted, each MENU photo is read in the background and saved as DRAFT services that an admin
-- reviews and publishes. No existing table or row changes.

-- CreateEnum
CREATE TYPE "RateCardImportStatus" AS ENUM ('QUEUED', 'RUNNING', 'SUCCEEDED', 'REJECTED', 'FAILED', 'UNAVAILABLE');

-- CreateEnum
CREATE TYPE "RateCardPriceKind" AS ENUM ('FIXED', 'RANGE', 'STARTING_AT', 'UNCLEAR');

-- CreateEnum
CREATE TYPE "RateCardDurationSource" AS ENUM ('LISTED', 'ESTIMATED', 'REVIEWER', 'MISSING');

-- CreateEnum
CREATE TYPE "RateCardItemStatus" AS ENUM ('PENDING', 'ACCEPTED', 'REJECTED', 'PUBLISHED');

-- CreateTable
CREATE TABLE "rate_card_imports" (
    "id" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "mediaId" TEXT,
    "sha256" VARCHAR(64) NOT NULL,
    "status" "RateCardImportStatus" NOT NULL DEFAULT 'QUEUED',
    "statusMessage" VARCHAR(500),
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "model" VARCHAR(80),
    "modelVersion" VARCHAR(80),
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "estimatedCostUsd" DECIMAL(10,6),
    "businessType" VARCHAR(20),
    "skippedCount" INTEGER NOT NULL DEFAULT 0,
    "skippedNames" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "rawResult" JSONB,
    "queuedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rate_card_imports_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_card_draft_services" (
    "id" TEXT NOT NULL,
    "importId" TEXT NOT NULL,
    "applicationId" TEXT NOT NULL,
    "itemKey" VARCHAR(260) NOT NULL,
    "serviceName" VARCHAR(120) NOT NULL,
    "variant" VARCHAR(80),
    "category" VARCHAR(80),
    "gender" "OnboardingGender",
    "priceKind" "RateCardPriceKind" NOT NULL,
    "priceMin" DECIMAL(10,2),
    "priceMax" DECIMAL(10,2),
    "priceText" VARCHAR(80),
    "durationMinutes" INTEGER,
    "durationSource" "RateCardDurationSource" NOT NULL,
    "durationText" VARCHAR(80),
    "durationBasis" VARCHAR(160),
    "needsReview" BOOLEAN NOT NULL DEFAULT false,
    "reviewReasons" TEXT[] DEFAULT ARRAY[]::TEXT[],
    "status" "RateCardItemStatus" NOT NULL DEFAULT 'PENDING',
    "sortOrder" INTEGER NOT NULL DEFAULT 0,
    "reviewedById" TEXT,
    "reviewedAt" TIMESTAMP(3),
    "salonId" TEXT,
    "publishedServiceId" TEXT,
    "publishedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "rate_card_draft_services_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE UNIQUE INDEX "rate_card_imports_applicationId_sha256_key" ON "rate_card_imports"("applicationId", "sha256");

-- CreateIndex
CREATE INDEX "rate_card_imports_status_queuedAt_idx" ON "rate_card_imports"("status", "queuedAt");

-- CreateIndex
CREATE UNIQUE INDEX "rate_card_draft_services_importId_itemKey_key" ON "rate_card_draft_services"("importId", "itemKey");

-- CreateIndex
CREATE INDEX "rate_card_draft_services_applicationId_status_idx" ON "rate_card_draft_services"("applicationId", "status");

-- AddForeignKey
ALTER TABLE "rate_card_imports" ADD CONSTRAINT "rate_card_imports_applicationId_fkey" FOREIGN KEY ("applicationId") REFERENCES "salon_onboarding_applications"("id") ON DELETE CASCADE ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_card_imports" ADD CONSTRAINT "rate_card_imports_mediaId_fkey" FOREIGN KEY ("mediaId") REFERENCES "salon_onboarding_media"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rate_card_draft_services" ADD CONSTRAINT "rate_card_draft_services_importId_fkey" FOREIGN KEY ("importId") REFERENCES "rate_card_imports"("id") ON DELETE CASCADE ON UPDATE CASCADE;
