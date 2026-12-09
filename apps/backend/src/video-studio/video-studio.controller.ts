import { Body, Controller, Get, Header, Param, ParseUUIDPipe, Post, StreamableFile } from '@nestjs/common';
import {
  VIDEO_STUDIO_PATHS,
  VIDEO_STUDIO_ROLES,
  createVideoStudioJobSchema,
  type AuthenticatedUser,
  type CreateVideoStudioJobInput,
} from '@barbercue/shared';
import { Roles } from '../auth/decorators/roles.decorator';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { VideoStudioService } from './video-studio.service';

/**
 * Admin AI Video Studio. Only platform admins and co-founders can use it, because every POST
 * to jobs spends real money with Google. The global RolesGuard also requires an admin (TOTP)
 * session for these roles. Anonymous visitors never reach this controller.
 */
@Controller(VIDEO_STUDIO_PATHS.root)
@Roles(...VIDEO_STUDIO_ROLES)
export class VideoStudioController {
  constructor(private readonly studio: VideoStudioService) {}

  @Get(VIDEO_STUDIO_PATHS.config)
  config(@CurrentUser() user: AuthenticatedUser) {
    return this.studio.config(user.id);
  }

  @Get(VIDEO_STUDIO_PATHS.jobs)
  list() {
    return this.studio.list();
  }

  @Post(VIDEO_STUDIO_PATHS.jobs)
  create(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(createVideoStudioJobSchema)) body: CreateVideoStudioJobInput,
  ) {
    return this.studio.create(user.id, body);
  }

  @Get(`${VIDEO_STUDIO_PATHS.jobs}/:id`)
  get(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.studio.get(id);
  }

  @Get(`${VIDEO_STUDIO_PATHS.jobs}/:id/${VIDEO_STUDIO_PATHS.video}`)
  @Header('Content-Type', 'video/mp4')
  @Header('Cache-Control', 'private, max-age=300')
  async video(@Param('id', new ParseUUIDPipe()) id: string) {
    return new StreamableFile(await this.studio.video(id));
  }

  @Post(`${VIDEO_STUDIO_PATHS.jobs}/:id/${VIDEO_STUDIO_PATHS.publish}`)
  publish(@Param('id', new ParseUUIDPipe()) id: string) {
    return this.studio.publish(id);
  }
}
