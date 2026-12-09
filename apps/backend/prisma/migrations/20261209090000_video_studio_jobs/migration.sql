-- Admin AI Video Studio: paid Gemini Omni generation jobs with estimated and actual cost. Additive only.
CREATE TABLE "video_studio_jobs" (
    "id" TEXT NOT NULL,
    "createdById" TEXT NOT NULL,
    "prompt" TEXT NOT NULL,
    "situation" VARCHAR(20) NOT NULL,
    "aspectRatio" VARCHAR(8) NOT NULL,
    "durationSeconds" INTEGER NOT NULL,
    "resolution" VARCHAR(8) NOT NULL,
    "model" VARCHAR(60) NOT NULL,
    "status" VARCHAR(12) NOT NULL DEFAULT 'QUEUED',
    "estimatedCostUsd" DECIMAL(10,4) NOT NULL,
    "actualCostUsd" DECIMAL(10,4),
    "inputTokens" INTEGER,
    "outputTokens" INTEGER,
    "thoughtTokens" INTEGER,
    "videoKey" VARCHAR(200),
    "videoBytes" INTEGER,
    "publicUrl" VARCHAR(500),
    "errorMessage" VARCHAR(300),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "startedAt" TIMESTAMP(3),
    "finishedAt" TIMESTAMP(3),
    "publishedAt" TIMESTAMP(3),
    CONSTRAINT "video_studio_jobs_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "video_studio_jobs_createdById_createdAt_idx" ON "video_studio_jobs"("createdById", "createdAt");
CREATE INDEX "video_studio_jobs_status_createdAt_idx" ON "video_studio_jobs"("status", "createdAt");
ALTER TABLE "video_studio_jobs" ADD CONSTRAINT "video_studio_jobs_createdById_fkey" FOREIGN KEY ("createdById") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
