import {
  Body,
  Controller,
  Get,
  Post,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import { memoryStorage } from 'multer';
import {
  Role,
  STYLE_ADVISOR_PATHS,
  type AuthenticatedUser,
  type StyleAdvisorAllowanceDto,
  type StyleAdvisorResultDto,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { StyleAdvisorService } from './style-advisor.service';

// Stricter than AUTH_THROTTLE (5/60s) — this is the most abuse-prone/costly endpoint in the app
// once a real (paid, per-call) AiImageProvider is wired; keep the limit tight even while the
// provider is unconfigured, so this doesn't need revisiting later.
// 9 Dec: 6 per 10 min (a gallery try-on is one picture, so customers try several looks in a row);
// the free-looks counter in StyleAdvisorService is the real daily limit.
const STYLE_ADVISOR_THROTTLE = { default: { limit: 6, ttl: 600_000 } };

const MAX_UPLOAD_BYTES = 5 * 1024 * 1024;

@Controller(STYLE_ADVISOR_PATHS.styleAdvisor)
@Roles(Role.CUSTOMER)
export class StyleAdvisorController {
  constructor(private readonly styleAdvisorService: StyleAdvisorService) {}

  @Post(STYLE_ADVISOR_PATHS.generate)
  @Throttle(STYLE_ADVISOR_THROTTLE)
  @UseInterceptors(
    FileInterceptor('image', {
      // Memory only, never disk — see StyleAdvisorService's doc comment. This is the only place
      // multer's storage engine is configured, so there is structurally no path that ever writes
      // an uploaded selfie to disk.
      storage: memoryStorage(),
      limits: { fileSize: MAX_UPLOAD_BYTES },
    }),
  )
  async generate(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('styleId') styleId: unknown,
    @Body('prompt') prompt: unknown,
  ): Promise<StyleAdvisorResultDto> {
    return this.styleAdvisorService.generate(
      user.id,
      file,
      typeof styleId === 'string' ? styleId.slice(0, 64) : undefined,
      prompt,
    );
  }

  /** Free looks left today and whether making looks is switched on. */
  @Get(STYLE_ADVISOR_PATHS.allowance)
  allowance(@CurrentUser() user: AuthenticatedUser): Promise<StyleAdvisorAllowanceDto> {
    return this.styleAdvisorService.allowance(user.id);
  }
}
