import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ADMIN_PATHS,
  RATE_CARD_PATHS,
  Role,
  rateCardDraftUpdateSchema,
  rateCardPublishSchema,
  type AuthenticatedUser,
  type RateCardDraftUpdateInput,
  type RateCardPublishInput,
} from '@barbercue/shared';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { RateCardService } from './rate-card.service';

const BASE = `${ADMIN_PATHS.admin}/${ADMIN_PATHS.onboardingApplications}`;
const RC = RATE_CARD_PATHS.rateCards;

/**
 * Rate-card drafts of an onboarding application. Read: everyone who can read onboarding
 * applications. Writes: PLATFORM_ADMIN and CO_FOUNDER (role guard here, re-checked in the service
 * together with "never your own application"). The admin TOTP session applies as for every
 * admin route (global guards).
 */
@Controller(BASE)
@Roles(
  Role.PLATFORM_ADMIN,
  Role.CO_FOUNDER,
  Role.SALES_ADMIN,
  Role.PLATFORM_VIEWER,
)
export class RateCardController {
  constructor(private readonly rateCards: RateCardService) {}

  @Get(`:id/${RC}`)
  overview(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.rateCards.overview(user, id);
  }

  @Post(`:id/${RC}/${RATE_CARD_PATHS.publish}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  publish(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(rateCardPublishSchema))
    body: RateCardPublishInput,
  ) {
    return this.rateCards.publish(user, id, body);
  }

  @Post(`:id/${RC}/:importId/${RATE_CARD_PATHS.retry}`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  retry(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('importId', ParseUUIDPipe) importId: string,
  ) {
    return this.rateCards.retry(user, id, importId);
  }

  @Patch(`:id/${RC}/${RATE_CARD_PATHS.items}/:itemId`)
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  updateItem(
    @CurrentUser() user: AuthenticatedUser,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('itemId', ParseUUIDPipe) itemId: string,
    @Body(new ZodValidationPipe(rateCardDraftUpdateSchema))
    body: RateCardDraftUpdateInput,
  ) {
    return this.rateCards.updateItem(user, id, itemId, body);
  }
}
