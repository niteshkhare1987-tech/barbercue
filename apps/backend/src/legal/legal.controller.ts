import { Body, Controller, Get, Headers, Ip, Post } from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  acceptTermsSchema,
  LEGAL_PATHS as P,
  type AcceptTermsInput,
  type AuthenticatedUser,
  type TermsStatusDto,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { LegalService } from './legal.service';

/** No @Roles: every signed-in account may ask, and only about itself. */
@Controller(P.root)
export class LegalController {
  constructor(private readonly legal: LegalService) {}

  @Get(P.terms)
  status(@CurrentUser() user: AuthenticatedUser): Promise<TermsStatusDto> {
    return this.legal.status(user);
  }

  @Post(P.accept)
  @Throttle({ default: { limit: 10, ttl: 60_000 } })
  accept(
    @CurrentUser() user: AuthenticatedUser,
    @Body(new ZodValidationPipe(acceptTermsSchema)) body: AcceptTermsInput,
    @Ip() ip: string,
    @Headers('user-agent') userAgent?: string,
  ): Promise<TermsStatusDto> {
    return this.legal.accept(user, body, { ip, userAgent });
  }
}
