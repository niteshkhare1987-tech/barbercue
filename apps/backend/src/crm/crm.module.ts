import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { CrmAccessService } from './crm-access.service';
import { CrmActivityService } from './crm-activity.service';
import { CrmAnalyticsService } from './crm-analytics.service';
import { CrmAnnouncementsService } from './crm-announcements.service';
import { CrmController } from './crm.controller';
import { CrmLeadsService } from './crm-leads.service';
import { CrmRecordingsService } from './crm-recordings.service';
import { CrmSchedulerService } from './crm-scheduler.service';
import { CrmTicketsService } from './crm-tickets.service';
import { PartnerAgentSyncController } from './partner-agent-sync.controller';
import { PartnerAgentSyncService } from './partner-agent-sync.service';

/** FastQue Employee CRM 2.0 — field sales CRM on top of the existing employee CRM and onboarding. */
@Module({
  imports: [StorageModule],
  // The partner agent's machine route is registered first so no CRM route can shadow it.
  controllers: [PartnerAgentSyncController, CrmController],
  providers: [
    PartnerAgentSyncService,
    CrmAccessService,
    CrmLeadsService,
    CrmActivityService,
    CrmRecordingsService,
    CrmTicketsService,
    CrmAnalyticsService,
    CrmAnnouncementsService,
    CrmSchedulerService,
  ],
  // Visitor Intelligence creates market-opportunity tasks through the CRM's own access rules.
  exports: [CrmAccessService, CrmActivityService],
})
export class CrmModule {}
