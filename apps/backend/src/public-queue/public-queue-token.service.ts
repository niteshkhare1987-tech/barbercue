import { HttpStatus, Injectable } from '@nestjs/common';
import { randomBytes } from 'crypto';
import { BookingErrorCode, SalonStatus } from '@barbercue/shared';
import type { PublicQueueInfoDto } from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';

/**
 * Owns Salon.publicQueueToken — the one, existing, already-migrated public identifier for the
 * Phase 9 QR/queue-entry flow. Does NOT introduce a second token field or mechanism.
 *
 * Deliberately NOT Salon.publicId (that's a sequential "BC-SHOP-000001" counter — enumerable,
 * unsuitable for a link anyone can join a queue through) and NOT Salon.id (the internal PK, never
 * exposed here). Generated lazily, server-side, via Node's crypto.randomBytes — same convention
 * as auth.service.ts's password-reset token — rather than a DB sequence default, since a
 * cryptographically random value isn't a Postgres built-in without the pgcrypto extension.
 */
/** A fresh random queue QR token. One format for Salon and onboarding-application tokens. */
export function newPublicQueueToken(): string {
  return randomBytes(24).toString('hex');
}

export function buildPublicQueueUrl(token: string): string {
  const webBaseUrl = process.env.WEB_BASE_URL ?? 'http://localhost:3001';
  return `${webBaseUrl}/q/${token}`;
}

/**
 * What a QR resolves to before its salon is live: the shop name and a "coming soon" flag, never
 * services, counts or any other unpublished detail.
 */
export function comingSoonInfo(salonName: string): PublicQueueInfoDto {
  return {
    salonName,
    queueAvailable: false,
    comingSoon: true,
    services: [],
    waitingCount: 0,
    estimatedWaitMinutes: null,
  };
}

@Injectable()
export class PublicQueueTokenService {
  constructor(private readonly prisma: PrismaService) {}

  /**
   * Resolves a public queue token to its salon. Returns null for an unknown/malformed token —
   * callers map that to a generic, detail-free "not found" so token-guessing gives no signal
   * about whether a token is merely wrong vs. syntactically odd vs. anything else.
   */
  async resolveToken(token: string) {
    if (!token) return null;
    return this.prisma.salon.findUnique({ where: { publicQueueToken: token } });
  }

  /**
   * A QR token reserved by a submitted onboarding application whose salon does not exist yet
   * (approval copies the token onto the salon). Rejected applications resolve to nothing, so
   * their QR shows the generic "no longer available" page.
   */
  async resolvePendingApplication(token: string) {
    if (!token) return null;
    const app = await this.prisma.salonOnboardingApplication.findUnique({
      where: { publicQueueToken: token },
      select: { salonName: true, status: true, salonId: true },
    });
    if (
      !app ||
      app.salonId ||
      app.status === 'REJECTED' ||
      app.status === 'DRAFT'
    ) {
      return null;
    }
    return app;
  }

  /**
   * Returns the calling (already-authorized) salon's existing token, generating one if it
   * doesn't have one yet. Race-safe: the conditional UPDATE only succeeds for the first caller
   * when two requests race to generate a token for the same never-tokened salon; the loser
   * re-reads and gets the winner's value, so a salon can never end up with two tokens or a
   * uniqueness violation.
   */
  async getOrCreateToken(salonId: string): Promise<string> {
    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: { publicQueueToken: true },
    });
    if (!salon) {
      throw new AppException(
        BookingErrorCode.SALON_NOT_FOUND,
        'Salon not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (salon.publicQueueToken) return salon.publicQueueToken;

    const candidate = newPublicQueueToken();
    const claim = await this.prisma.salon.updateMany({
      where: { id: salonId, publicQueueToken: null },
      data: { publicQueueToken: candidate },
    });
    if (claim.count === 1) return candidate;

    // Lost the race to a concurrent caller — re-read rather than retry-generate, so we never end
    // up creating (and discarding) a second unused token.
    const current = await this.prisma.salon.findUniqueOrThrow({
      where: { id: salonId },
      select: { publicQueueToken: true },
    });
    // Not reachable in practice (the row now has SOME token after the race), but satisfies the
    // return type without a non-null assertion.
    return current.publicQueueToken ?? candidate;
  }

  buildPublicQueueUrl(token: string): string {
    return buildPublicQueueUrl(token);
  }

  isQueueAvailable(salon: {
    status: SalonStatus;
    isClosedForToday?: boolean;
    queuePaused?: boolean;
  }): boolean {
    return (
      salon.status === SalonStatus.ACTIVE &&
      salon.isClosedForToday !== true &&
      salon.queuePaused !== true
    );
  }
}
