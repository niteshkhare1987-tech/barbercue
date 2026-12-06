import { HttpStatus, Injectable } from '@nestjs/common';
import { UserStatus } from '@prisma/client';
import {
  AuthErrorCode,
  OtpPurpose,
  type OwnerActivationCompleteInput,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { OtpService } from '../auth/services/otp.service';
import { PasswordService } from '../auth/services/password.service';
import { isPhoneOtpConfigured } from '../auth/services/otp-config';
import { markOwnerActivatedInTx } from './onboarding-invitation';
import { OnboardingNotifierService } from './onboarding-notifier.service';

// A code the owner asks for on /owner/activate is used straight away; the one sent at approval
// lives as long as the invitation (see OnboardingApprovalService.deliverSms).
const PAGE_CODE_TTL_MINUTES = 10;

const AWAITING_OWNER = [
  'APPROVED',
  'OWNER_INVITED',
  'AWAITING_OWNER_ACTIVATION',
] as const;

/**
 * Owner activation by SMS code, the mobile counterpart of the emailed set-password link. Only an
 * active account whose number is on an approved, not-yet-activated onboarded salon with an open,
 * unexpired invitation can activate. Unknown or ineligible numbers get the same public responses
 * as eligible ones, so the page cannot be used to discover owners or to send SMS to anyone else.
 */
@Injectable()
export class OnboardingOwnerActivationService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly otp: OtpService,
    private readonly passwords: PasswordService,
    private readonly notifier: OnboardingNotifierService,
  ) {}

  async requestCode(phone: string): Promise<{ expiresInSeconds: number }> {
    if (!isPhoneOtpConfigured()) {
      throw new AppException(
        AuthErrorCode.OTP_DELIVERY_FAILED,
        'SMS codes are not available right now. Use the set-up link sent to your email, or ask FastQue to resend your invitation.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
    const target = await this.findActivatable(phone);
    if (!target) return { expiresInSeconds: PAGE_CODE_TTL_MINUTES * 60 };
    return this.otp.requestOtp(
      phone,
      OtpPurpose.OWNER_ACTIVATION,
      target.userId,
      PAGE_CODE_TTL_MINUTES,
    );
  }

  async complete(
    input: OwnerActivationCompleteInput,
  ): Promise<{ success: true; hasEmail: boolean }> {
    const target = await this.findActivatable(input.phone);
    if (!target) throw this.invalidCode();
    try {
      await this.otp.verifyOtp(
        input.phone,
        input.code,
        OtpPurpose.OWNER_ACTIVATION,
        target.userId,
      );
    } catch (err) {
      // One message for wrong, expired, used-up and missing codes (no owner enumeration).
      if (err instanceof AppException) throw this.invalidCode();
      throw err;
    }

    const passwordHash = await this.passwords.hash(input.newPassword);
    const accepted = await this.prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.user.update({
        where: { id: target.userId },
        data: { passwordHash },
      });
      // The code reached this number, so the number is verified (owner SMS login needs this).
      await tx.user.updateMany({
        where: { id: target.userId, phoneVerifiedAt: null },
        data: { phoneVerifiedAt: now },
      });
      await tx.refreshToken.updateMany({
        where: { userId: target.userId, revokedAt: null },
        data: { revokedAt: now },
      });
      const app = await tx.salonOnboardingApplication.findUniqueOrThrow({
        where: { id: target.applicationId },
        select: {
          id: true,
          status: true,
          reference: true,
          salonName: true,
          assignedEmployeeId: true,
        },
      });
      const result = await markOwnerActivatedInTx(
        tx,
        app,
        target.userId,
        now,
        'Owner verified their mobile number with the SMS code and set a password',
      );
      await tx.auditLog.create({
        data: {
          actorUserId: target.userId,
          action: 'ONBOARDING_OWNER_ACTIVATED',
          entityType: 'SalonOnboardingApplication',
          entityId: app.id,
          metadata: { method: 'sms_otp' },
        },
      });
      return result;
    });

    const payload = {
      reference: accepted.reference,
      salonName: accepted.salonName,
    };
    await this.notifier.toAdmins(
      'onboarding.owner_activated',
      accepted.applicationId,
      payload,
    );
    await this.notifier.toEmployee(
      accepted.assignedEmployeeId,
      'onboarding.owner_activated',
      accepted.applicationId,
      payload,
    );
    return { success: true, hasEmail: target.hasEmail };
  }

  private async findActivatable(phone: string): Promise<{
    userId: string;
    applicationId: string;
    hasEmail: boolean;
  } | null> {
    const user = await this.prisma.user.findUnique({
      where: { phone },
      select: { id: true, status: true, deletedAt: true, email: true },
    });
    if (!user || user.status !== UserStatus.ACTIVE || user.deletedAt) {
      return null;
    }
    const app = await this.prisma.salonOnboardingApplication.findFirst({
      where: {
        status: { in: [...AWAITING_OWNER] },
        salon: { ownerUserId: user.id },
        invitations: {
          some: {
            ownerUserId: user.id,
            status: { notIn: ['ACCEPTED', 'REVOKED'] },
            expiresAt: { gt: new Date() },
          },
        },
      },
      orderBy: { approvedAt: 'desc' },
      select: { id: true },
    });
    return app
      ? { userId: user.id, applicationId: app.id, hasEmail: !!user.email }
      : null;
  }

  private invalidCode(): AppException {
    return new AppException(
      AuthErrorCode.OTP_INVALID,
      'That code is not valid or has expired. Check the number, or request a new code.',
      HttpStatus.BAD_REQUEST,
    );
  }
}
