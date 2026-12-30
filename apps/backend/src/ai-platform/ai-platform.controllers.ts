import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import { SkipThrottle } from '@nestjs/throttler';
import {
  AI_PLATFORM_PATHS,
  Role,
  aiAgentSettingsPatchSchema,
  type AiAgentSettingsPatch,
  type AuthenticatedUser,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { AiRunsService } from './ai-runs.service';
import { AiSettingsService } from './ai-settings.service';
import { aiFlag, aiNotFound } from './ai-support';

@Controller(AI_PLATFORM_PATHS.admin)
export class AiPlatformAdminController {
  constructor(private readonly settings: AiSettingsService) {}

  @Get()
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @Header('Cache-Control', 'private, no-store')
  status() {
    if (!aiFlag('AI_PLATFORM_ENABLED')) throw aiNotFound();
    return this.settings.status();
  }

  /** `*` changes the limits of all agents together, and OFF there stops every agent. */
  @Patch('agents/:id')
  @Roles(Role.PLATFORM_ADMIN)
  async patch(
    @Param('id') id: string,
    @Body(new ZodValidationPipe(aiAgentSettingsPatchSchema))
    body: AiAgentSettingsPatch,
    @CurrentUser() user: AuthenticatedUser,
  ) {
    if (!aiFlag('AI_PLATFORM_ENABLED')) throw aiNotFound();
    await this.settings.patch(id, body, user.id);
    return this.settings.status();
  }
}

/**
 * Tool calls from the AI Hub. No user session, so @Public(), but nothing works without a permit the
 * backend signed for a run that is going on right now. Not throttled by address: all calls come from
 * one hub, and each run has its own small limit.
 */
@Controller(AI_PLATFORM_PATHS.internal)
export class AiInternalController {
  constructor(private readonly runs: AiRunsService) {}

  @Public()
  @SkipThrottle()
  @Post('tools/:name')
  @HttpCode(HttpStatus.OK)
  tool(
    @Param('name') name: string,
    @Headers('authorization') authorization: string | undefined,
    @Body() body: unknown,
  ) {
    if (!aiFlag('AI_HUB_ENABLED')) throw aiNotFound();
    return this.runs.tool(authorization, name, body);
  }
}
