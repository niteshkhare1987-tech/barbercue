import {
  Body,
  Controller,
  Headers,
  HttpCode,
  HttpStatus,
  Post,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  PARTNER_AGENT_PATHS as P,
  partnerAgentSyncSchema,
  type PartnerAgentSyncInput,
  type PartnerAgentSyncResponse,
} from '@barbercue/shared';
import { Public } from '../auth/decorators/public.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PartnerAgentSyncService } from './partner-agent-sync.service';

/**
 * Machine route for the FastQue partner agent (tools/partner-agent). It has no user session, so it is
 * @Public() and authenticates with its own shared secret instead; it stays 503 until configured.
 */
@Controller(P.root)
export class PartnerAgentSyncController {
  constructor(private readonly sync: PartnerAgentSyncService) {}

  @Public()
  @Throttle({ default: { ttl: 60_000, limit: 60 } })
  @Post(P.results)
  @HttpCode(HttpStatus.OK)
  async results(
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ): Promise<PartnerAgentSyncResponse> {
    // Authenticate before validating, so an unauthenticated caller learns nothing about the payload shape.
    this.sync.assertAuthorized(authorization);
    const input = new ZodValidationPipe(partnerAgentSyncSchema).transform(
      body,
      { type: 'body' },
    ) as PartnerAgentSyncInput;
    return this.sync.sync(input);
  }
}
