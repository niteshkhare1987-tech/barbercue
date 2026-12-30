-- FastQue AI platform (docs/ai-platform/README.md). Additive only: four new ai_* tables, no change to any
-- existing table. Rollback: docs/ai-platform/rollback.sql.

-- CreateTable
CREATE TABLE "ai_agent_settings" (
    "agentId" VARCHAR(60) NOT NULL,
    "mode" VARCHAR(10) NOT NULL DEFAULT 'OFF',
    "model" VARCHAR(80),
    "dailyMicroUsd" BIGINT NOT NULL,
    "monthlyMicroUsd" BIGINT NOT NULL,
    "updatedByUserId" TEXT,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "ai_agent_settings_pkey" PRIMARY KEY ("agentId")
);

-- CreateTable
CREATE TABLE "ai_runs" (
    "id" UUID NOT NULL,
    "agentId" VARCHAR(60) NOT NULL,
    "agentVersion" VARCHAR(20) NOT NULL,
    "promptVersion" VARCHAR(20) NOT NULL,
    "mode" VARCHAR(10) NOT NULL,
    "salonId" TEXT,
    "actorUserId" TEXT,
    "status" VARCHAR(10) NOT NULL DEFAULT 'RUNNING',
    "outcome" VARCHAR(40),
    "errorCode" VARCHAR(60),
    "startedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "finishedAt" TIMESTAMPTZ(6),
    "durationMs" INTEGER,

    CONSTRAINT "ai_runs_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_usage" (
    "id" UUID NOT NULL,
    "runId" UUID,
    "agentId" VARCHAR(60) NOT NULL,
    "salonId" TEXT,
    "provider" VARCHAR(40) NOT NULL,
    "model" VARCHAR(80) NOT NULL,
    "state" VARCHAR(10) NOT NULL DEFAULT 'RESERVED',
    "reservedMicroUsd" BIGINT NOT NULL,
    "countedMicroUsd" BIGINT NOT NULL,
    "measured" BOOLEAN NOT NULL DEFAULT false,
    "inputTokens" INTEGER NOT NULL DEFAULT 0,
    "outputTokens" INTEGER NOT NULL DEFAULT 0,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "settledAt" TIMESTAMPTZ(6),

    CONSTRAINT "ai_usage_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "ai_tool_calls" (
    "id" UUID NOT NULL,
    "runId" UUID NOT NULL,
    "seq" INTEGER NOT NULL,
    "tool" VARCHAR(60) NOT NULL,
    "result" VARCHAR(20) NOT NULL,
    "inputHash" VARCHAR(64) NOT NULL,
    "durationMs" INTEGER NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "ai_tool_calls_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "ai_runs_agentId_startedAt_idx" ON "ai_runs"("agentId", "startedAt");

-- CreateIndex
CREATE INDEX "ai_runs_startedAt_idx" ON "ai_runs"("startedAt");

-- CreateIndex
CREATE INDEX "ai_usage_createdAt_idx" ON "ai_usage"("createdAt");

-- CreateIndex
CREATE INDEX "ai_usage_agentId_createdAt_idx" ON "ai_usage"("agentId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_usage_salonId_createdAt_idx" ON "ai_usage"("salonId", "createdAt");

-- CreateIndex
CREATE INDEX "ai_usage_runId_idx" ON "ai_usage"("runId");

-- CreateIndex
CREATE UNIQUE INDEX "ai_tool_calls_runId_seq_key" ON "ai_tool_calls"("runId", "seq");

-- AddForeignKey
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ai_runs"("id") ON DELETE SET NULL ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "ai_tool_calls" ADD CONSTRAINT "ai_tool_calls_runId_fkey" FOREIGN KEY ("runId") REFERENCES "ai_runs"("id") ON DELETE CASCADE ON UPDATE CASCADE;


-- Checks, written the way PostgreSQL stores them so a restored backup compares equal.
ALTER TABLE "ai_agent_settings" ADD CONSTRAINT "ai_agent_settings_mode_check" CHECK (("mode")::text = ANY (ARRAY['OFF'::text, 'SHADOW'::text, 'LIVE'::text]));
ALTER TABLE "ai_agent_settings" ADD CONSTRAINT "ai_agent_settings_limits_check" CHECK ("dailyMicroUsd" >= 0 AND "monthlyMicroUsd" >= 0);
ALTER TABLE "ai_runs" ADD CONSTRAINT "ai_runs_status_check" CHECK (("status")::text = ANY (ARRAY['RUNNING'::text, 'OK'::text, 'FAILED'::text, 'REFUSED'::text]));
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_state_check" CHECK (("state")::text = ANY (ARRAY['RESERVED'::text, 'SETTLED'::text]));
ALTER TABLE "ai_usage" ADD CONSTRAINT "ai_usage_cost_check" CHECK ("reservedMicroUsd" >= 0 AND "countedMicroUsd" >= 0);
