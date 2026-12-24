import {
  Body,
  Controller,
  Get,
  Header,
  Headers,
  HttpCode,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { Throttle } from '@nestjs/throttler';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  FIELD_ADMIN_ROLES,
  FIELD_PATHS as P,
  FIELD_PHOTO_MAX_BYTES,
  FIELD_SESSION_HEADER,
  Role,
  fieldEndSchema,
  fieldEnrollmentSchema,
  fieldExportQuerySchema,
  fieldFilterSchema,
  fieldFlagQuerySchema,
  fieldFlagReviewSchema,
  fieldIngestSchema,
  fieldReportQuerySchema,
  fieldRouteQuerySchema,
  fieldSettingsSchema,
  fieldStartSchema,
  fieldVisitMetaSchema,
  type AuthenticatedUser,
  type FieldEnrollmentInput,
  type FieldExportQuery,
  type FieldFilters,
  type FieldFlagQuery,
  type FieldFlagReview,
  type FieldIngestInput,
  type FieldReportQuery,
  type FieldSettings,
  type FieldStartInput,
  type FieldVisitMeta,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { FieldAdminService } from './field-admin.service';
import { FieldFeatureGuard } from './field-common';
import { FieldSessionsService } from './field-sessions.service';
import { FieldVisitsService } from './field-visits.service';

const NO_STORE = 'private, no-store';
const photoUpload = FileInterceptor('photo', {
  storage: memoryStorage(),
  limits: { fileSize: FIELD_PHOTO_MAX_BYTES, files: 1, fields: 12 },
});

/** The employee's own phone. Only a FIELD_EXECUTIVE signed in as an employee gets past the role check. */
@Controller(P.root)
@UseGuards(FieldFeatureGuard)
@Roles(Role.FIELD_EXECUTIVE)
export class FieldTrackingController {
  constructor(
    private readonly sessions: FieldSessionsService,
    private readonly visits: FieldVisitsService,
  ) {}

  @Get(P.me)
  @Header('Cache-Control', NO_STORE)
  me(@CurrentUser() user: AuthenticatedUser) {
    return this.sessions.me(user.id);
  }

  @Post(P.notice)
  @HttpCode(200)
  accept(@CurrentUser() user: AuthenticatedUser) {
    return this.sessions.acceptNotice(user.id);
  }

  @Post(P.sessions)
  start(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(fieldStartSchema)) body: FieldStartInput,
  ) {
    return this.sessions.start(user.id, body);
  }

  @Post(`${P.sessions}/:id/${P.end}`)
  @HttpCode(200)
  end(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(fieldEndSchema))
    body: { reason: 'LOGOUT' | 'WORK_HOURS_END' },
  ) {
    return this.sessions.end(user.id, id, body.reason);
  }

  @Post(P.visits)
  @UseInterceptors(photoUpload)
  async capture(
    @CurrentUser() user: AuthenticatedUser,
    @UploadedFile() photo: Express.Multer.File | undefined,
    @Body(new ZodValidationPipe(fieldVisitMetaSchema)) meta: FieldVisitMeta,
  ) {
    const { profile, enrollment } = await this.sessions.agreed(user.id);
    return this.visits.capture(
      { id: profile.id, userId: user.id, hours: enrollment.hours },
      meta,
      photo?.buffer,
    );
  }
}

/**
 * Location upload from the background task. Not a login route: the token can only add points to one
 * session, is useless after it, and the service re-checks the employee every time. It exists because a
 * locked phone cannot read the normal sign-in secret. Its own class, so no role rule applies to it.
 */
@Controller(P.root)
@UseGuards(FieldFeatureGuard)
export class FieldTrackingIngestController {
  constructor(private readonly sessions: FieldSessionsService) {}

  @Public()
  @Throttle({ default: { limit: 240, ttl: 60_000 } })
  @Post(P.ingest)
  @HttpCode(200)
  ingest(
    @Headers(FIELD_SESSION_HEADER) token: string | undefined,
    @Body(new ZodValidationPipe(fieldIngestSchema)) body: FieldIngestInput,
  ) {
    return this.sessions.ingest(token, body);
  }
}

/** Field Intelligence dashboard. */
@Controller(`${P.root}/${P.admin}`)
@UseGuards(FieldFeatureGuard)
@Roles(...FIELD_ADMIN_ROLES)
export class FieldTrackingAdminController {
  constructor(private readonly admin: FieldAdminService) {}

  @Get(P.me)
  @Header('Cache-Control', NO_STORE)
  meta(@CurrentUser() user: AuthenticatedUser) {
    return this.admin.meta(user);
  }

  @Put(P.settings)
  settings(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(fieldSettingsSchema)) body: FieldSettings,
  ) {
    return this.admin.updateSettings(user, body);
  }

  @Put(`${P.employees}/:id`)
  enroll(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(fieldEnrollmentSchema))
    body: FieldEnrollmentInput,
  ) {
    return this.admin.enroll(user, id, body);
  }

  @Get(P.live)
  @Header('Cache-Control', NO_STORE)
  async live(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(fieldFilterSchema)) q: FieldFilters,
  ) {
    await this.admin.access(user);
    return this.admin.liveView(q);
  }

  @Get(P.overview)
  @Header('Cache-Control', NO_STORE)
  async overview(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(fieldFilterSchema)) q: FieldFilters,
  ) {
    await this.admin.access(user);
    return this.admin.overview(q);
  }

  @Get(`${P.routes}/:id`)
  @Header('Cache-Control', NO_STORE)
  async route(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Query(new ZodValidationPipe(fieldRouteQuerySchema)) q: { date: string },
  ) {
    await this.admin.access(user);
    return this.admin.route(user, id, q.date);
  }

  @Get(P.visits)
  @Header('Cache-Control', NO_STORE)
  async visits(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(fieldFilterSchema)) q: FieldFilters,
  ) {
    await this.admin.access(user);
    return this.admin.visits(q);
  }

  @Get(`${P.visits}/:id/${P.photo}`)
  async photo(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    await this.admin.access(user);
    const body = await this.admin.photo(user, id);
    res
      .set({
        'Content-Type': 'image/jpeg',
        'Cache-Control': NO_STORE,
        'X-Content-Type-Options': 'nosniff',
      })
      .send(body);
  }

  @Get(P.flags)
  @Header('Cache-Control', NO_STORE)
  async flags(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(fieldFlagQuerySchema)) q: FieldFlagQuery,
  ) {
    await this.admin.access(user);
    return this.admin.flags(q);
  }

  @Patch(`${P.flags}/:id`)
  async review(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(fieldFlagReviewSchema)) body: FieldFlagReview,
  ) {
    await this.admin.access(user);
    return this.admin.reviewFlag(user, id, body);
  }

  @Get(P.reports)
  @Header('Cache-Control', NO_STORE)
  async report(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(fieldReportQuerySchema)) q: FieldReportQuery,
  ) {
    await this.admin.access(user);
    return this.admin.report(q);
  }

  @Get(`${P.reports}/${P.export}`)
  async export(
    @CurrentUser() user: AuthenticatedUser,
    @Query(new ZodValidationPipe(fieldExportQuerySchema)) q: FieldExportQuery,
    @Res() res: Response,
  ) {
    await this.admin.access(user);
    const file = await this.admin.export(user, q);
    res
      .set({
        'Content-Type': file.type,
        'Content-Disposition': `attachment; filename="${file.name}"`,
        'Cache-Control': NO_STORE,
      })
      .send(file.body);
  }
}
