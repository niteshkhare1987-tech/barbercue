import { syncLeadFromOnboarding } from '../crm/crm-events';
import { Prisma, type OnboardingStatus } from '@prisma/client';
import {
  assertOnboardingTransition,
  canOnboardingTransition,
} from './onboarding-transitions';

export interface AcceptedOnboardingInvitation {
  applicationId: string;
  reference: string;
  salonName: string;
  assignedEmployeeId: string;
}

/**
 * Called inside AuthService.resetPassword's transaction after a token is claimed. If the token
 * belongs to a salon onboarding invitation, the owner has just proved control of the invited email
 * address (the single-use link only reached that inbox) and set their own password, so:
 * the email is marked verified, the invitation ACCEPTED, and the application moves to
 * READY_TO_PUBLISH. Ordinary password resets are untouched (returns null).
 */
export async function acceptOnboardingInvitationInTx(
  tx: Prisma.TransactionClient,
  passwordResetTokenId: string,
  userId: string,
): Promise<AcceptedOnboardingInvitation | null> {
  const invitation = await tx.salonOnboardingInvitation.findUnique({
    where: { passwordResetTokenId },
    include: {
      application: {
        select: {
          id: true,
          status: true,
          reference: true,
          salonName: true,
          assignedEmployeeId: true,
        },
      },
    },
  });
  if (
    !invitation ||
    invitation.ownerUserId !== userId ||
    invitation.status === 'REVOKED'
  ) {
    return null;
  }
  const now = new Date();
  await tx.user.updateMany({
    where: { id: userId, emailVerifiedAt: null },
    data: { emailVerifiedAt: now },
  });
  return markOwnerActivatedInTx(
    tx,
    invitation.application,
    userId,
    now,
    'Owner accepted the email invitation and set a password',
  );
}

/**
 * The owner has proved control of one invitation channel (the email link or the SMS code) and set
 * a password. Every open invitation for the application is closed, so the other channel's link or
 * code stops working, and the application moves to READY_TO_PUBLISH.
 */
export async function markOwnerActivatedInTx(
  tx: Prisma.TransactionClient,
  app: {
    id: string;
    status: OnboardingStatus;
    reference: string;
    salonName: string;
    assignedEmployeeId: string;
  },
  userId: string,
  now: Date,
  reason: string,
): Promise<AcceptedOnboardingInvitation> {
  const open = await tx.salonOnboardingInvitation.findMany({
    where: {
      applicationId: app.id,
      ownerUserId: userId,
      status: { notIn: ['ACCEPTED', 'REVOKED'] },
    },
    select: { id: true, passwordResetTokenId: true },
  });
  await tx.salonOnboardingInvitation.updateMany({
    where: { id: { in: open.map((inv) => inv.id) } },
    data: { status: 'ACCEPTED', acceptedAt: now },
  });
  const tokenIds = open.flatMap((inv) =>
    inv.passwordResetTokenId ? [inv.passwordResetTokenId] : [],
  );
  if (tokenIds.length) {
    await tx.passwordResetToken.updateMany({
      where: { id: { in: tokenIds }, usedAt: null },
      data: { usedAt: now },
    });
  }
  await tx.otpRequest.updateMany({
    where: {
      purpose: 'OWNER_ACTIVATION',
      subjectUserId: userId,
      verifiedAt: null,
    },
    data: { verifiedAt: now },
  });
  if (canOnboardingTransition('OWNER_ACTIVATED', app.status, 'SYSTEM')) {
    const next = assertOnboardingTransition(
      'OWNER_ACTIVATED',
      app.status,
      'SYSTEM',
    );
    await tx.salonOnboardingApplication.update({
      where: { id: app.id },
      data: { status: next },
    });
    await tx.salonOnboardingStatusHistory.create({
      data: {
        applicationId: app.id,
        previousStatus: app.status,
        newStatus: next,
        actorId: userId,
        reason,
      },
    });
    await syncLeadFromOnboarding(
      tx,
      app.id,
      app.status,
      next,
      userId,
      'Owner accepted the invitation',
    );
  }
  return {
    applicationId: app.id,
    reference: app.reference,
    salonName: app.salonName,
    assignedEmployeeId: app.assignedEmployeeId,
  };
}
