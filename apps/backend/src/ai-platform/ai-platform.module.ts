import { Global, Module } from '@nestjs/common';
import { AiLedgerService } from './ai-ledger.service';
import { AiPermitService } from './ai-permit.service';
import {
  AiInternalController,
  AiPlatformAdminController,
} from './ai-platform.controllers';
import { AiRunsService } from './ai-runs.service';
import { AiSettingsService } from './ai-settings.service';

/** Switches, limits, cost ledger and the only door between FastQue and the AI Hub (docs/ai-platform/). */
@Global()
@Module({
  controllers: [AiPlatformAdminController, AiInternalController],
  providers: [
    AiLedgerService,
    AiPermitService,
    AiSettingsService,
    AiRunsService,
  ],
  exports: [AiLedgerService, AiRunsService],
})
export class AiPlatformModule {}
