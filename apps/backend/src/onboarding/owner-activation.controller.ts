import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  UsePipes,
} from '@nestjs/common';
import { Throttle } from '@nestjs/throttler';
import {
  AUTH_PATHS,
  ownerActivationCompleteSchema,
  ownerActivationRequestSchema,
  type OwnerActivationCompleteInput,
  type OwnerActivationRequestInput,
} from '@barbercue/shared';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { Public } from '../auth/decorators/public.decorator';
import { OnboardingOwnerActivationService } from './onboarding-owner-activation.service';

// Same per-route limit as the other public auth endpoints.
const AUTH_THROTTLE = { default: { limit: 5, ttl: 60_000 } };

/** Public /owner/activate endpoints: an onboarded salon owner activates with the SMS code. */
@Controller('auth')
export class OwnerActivationController {
  constructor(private readonly activation: OnboardingOwnerActivationService) {}

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post(AUTH_PATHS.ownerActivationRequest)
  @UsePipes(new ZodValidationPipe(ownerActivationRequestSchema))
  requestCode(@Body() body: OwnerActivationRequestInput) {
    return this.activation.requestCode(body.phone);
  }

  @Public()
  @Throttle(AUTH_THROTTLE)
  @HttpCode(HttpStatus.OK)
  @Post(AUTH_PATHS.ownerActivationComplete)
  @UsePipes(new ZodValidationPipe(ownerActivationCompleteSchema))
  complete(@Body() body: OwnerActivationCompleteInput) {
    return this.activation.complete(body);
  }
}
