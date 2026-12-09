-- Reserve the customer queue QR token at employee submit; approval copies it onto the salon.
ALTER TABLE "salon_onboarding_applications" ADD COLUMN "publicQueueToken" TEXT;

CREATE UNIQUE INDEX "salon_onboarding_applications_publicQueueToken_key" ON "salon_onboarding_applications"("publicQueueToken");
