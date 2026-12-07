-- Additive only: links FastQue partner agent leads and call attempts to the CRM rows they created, so a re-sent
-- result is idempotent. No existing table or row changes.

-- CreateTable
CREATE TABLE "partner_agent_links" (
    "ref" VARCHAR(100) NOT NULL,
    "leadId" TEXT NOT NULL,
    "callId" UUID,
    "meetingId" UUID,
    "taskId" UUID,
    "followUpCallId" UUID,
    "outcome" VARCHAR(20),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "partner_agent_links_pkey" PRIMARY KEY ("ref")
);

-- CreateIndex
CREATE INDEX "partner_agent_links_leadId_idx" ON "partner_agent_links"("leadId");

-- AddForeignKey
ALTER TABLE "partner_agent_links" ADD CONSTRAINT "partner_agent_links_leadId_fkey" FOREIGN KEY ("leadId") REFERENCES "employee_crm_leads"("id") ON DELETE CASCADE ON UPDATE CASCADE;
