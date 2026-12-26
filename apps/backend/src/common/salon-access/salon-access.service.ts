import { HttpStatus, Injectable } from '@nestjs/common';
import {
  BookingErrorCode,
  InventorySuiteErrorCode,
  QueueErrorCode,
  Role,
  SalonStatus,
  type InventoryBranchDto,
  type InventoryRole,
} from '@barbercue/shared';
import { PrismaService } from '../../prisma/prisma.service';
import { AppException } from '../exceptions/app.exception';
import { assertSubscriptionOpen } from './subscription-lock';

export type SalonAccessActor = 'OWNER' | 'PLATFORM_ADMIN' | 'CO_FOUNDER';

/** How a caller relates to ONE salon — used for attribution (who cancelled/created/etc.), never
 * for authorization: every operation still passes through one of the assert* methods below. */
export type SalonActorKind = 'OWNER' | 'STAFF' | 'PLATFORM_ADMIN' | 'CO_FOUNDER';

/**
 * "May this authenticated user operate the dashboard for salonId X" — checked against `UserRole`,
 * NOT `SalonStaff`. An owner has authority over their salon but no roster row (only barbers/
 * managers who can actually be assigned to serve customers get a `SalonStaff` entry) — see
 * prisma/seed.ts. Shared by both the queue module's REST endpoints and the realtime gateway's
 * `join:salon` handler, so the two never drift.
 */
@Injectable()
export class SalonAccessService {
  constructor(private readonly prisma: PrismaService) {}

  async assertAccess(userId: string, salonId: string): Promise<void> {
    await this.assertRoles(userId, salonId, [
      Role.SALON_STAFF,
      Role.SALON_OWNER,
    ]);
    await assertSubscriptionOpen(this.prisma, salonId);
  }

  /**
   * Owner-only controllers still need a salon-scoped owner check. RolesGuard proves that the
   * caller owns *a* salon, not necessarily this one; accepting a SALON_STAFF membership here
   * would let an owner of salon A use owner-only routes at salon B where they are only staff.
   */
  async assertOwnerAccess(userId: string, salonId: string): Promise<void> {
    await this.assertRoles(userId, salonId, [Role.SALON_OWNER]);
    await assertSubscriptionOpen(this.prisma, salonId);
  }

  /** The subscription and payment routes: they must stay open when the subscription has ended. */
  async assertBillingAccess(userId: string, salonId: string): Promise<void> {
    const owner = await this.prisma.userRole.findFirst({
      where: { userId, salonId, role: Role.SALON_OWNER },
    });
    if (owner) return;
    try {
      await this.assertGlobalAdminAccess(userId, salonId);
    } catch (err) {
      if (!(err instanceof AppException) || err.code !== QueueErrorCode.SALON_ACCESS_DENIED) throw err;
      await this.assertGlobalCoFounderAccess(userId, salonId);
    }
  }

  /**
   * Part 2 (admin delegated shop management) — grants access to the salon's owner, OR a
   * PLATFORM_ADMIN performing explicit delegated management on a selected salon in any operational
   * status. Deliberately a NEW, opt-in
   * method rather than a change to assertOwnerAccess above: every existing owner-only call site
   * keeps its exact current behavior unless a service explicitly switches to this one, so admin
   * access only ever reaches the specific mutations that have been reviewed and wired for it (and
   * paired with an AuditLog write — see each caller) — never silently broadened everywhere
   * assertOwnerAccess happens to be used.
   *
   * PLATFORM_ADMIN is a global role (UserRole row with salonId: null — see auth.service.ts's own
   * `roles = user.roles.map(r => r.role)`), so RolesGuard's `@Roles(Role.PLATFORM_ADMIN)` already
   * proves "this caller is a real admin" from their JWT; this method's own DB read of the admin's
   * UserRole is a defense-in-depth re-check, not the only line of defense. Lifecycle transitions
   * apply their own server-side readiness and status rules.
   */
  async assertOwnerOrAdminAccess(
    userId: string,
    salonId: string,
  ): Promise<SalonAccessActor>;
  /** `managers`: inventory routes that a manager on this salon's roster may use as well. */
  async assertOwnerOrAdminAccess(
    userId: string,
    salonId: string,
    options: { managers: true },
  ): Promise<SalonAccessActor | 'MANAGER'>;
  async assertOwnerOrAdminAccess(
    userId: string,
    salonId: string,
    options?: { managers: true },
  ): Promise<SalonAccessActor | 'MANAGER'> {
    if (options?.managers && (await this.isInventoryManager(userId, salonId))) {
      await assertSubscriptionOpen(this.prisma, salonId);
      return 'MANAGER';
    }
    const ownerMembership = await this.prisma.userRole.findFirst({
      where: { userId, salonId, role: Role.SALON_OWNER },
    });
    if (ownerMembership) {
      await assertSubscriptionOpen(this.prisma, salonId);
      return 'OWNER';
    }
    try {
      return await this.assertGlobalAdminAccess(userId, salonId);
    } catch (err) {
      if (!(err instanceof AppException) || err.code !== QueueErrorCode.SALON_ACCESS_DENIED) throw err;
      return this.assertGlobalCoFounderAccess(userId, salonId);
    }
  }

  /**
   * Unified inventory: the owner, a delegated admin, or a manager on this salon's roster whose
   * access is intact. OWNER level leaves managers out (approvals, unknown costs, alert settings).
   * A barber is never let in here; recording products for their own visit has its own check.
   */
  async assertInventoryAccess(
    userId: string,
    salonId: string,
    level: 'OPERATE' | 'OWNER' = 'OPERATE',
  ): Promise<InventoryRole> {
    const actor = await this.assertOwnerOrAdminAccess(userId, salonId, {
      managers: true,
    });
    if (actor === 'MANAGER' && level === 'OWNER')
      throw new AppException(
        InventorySuiteErrorCode.OWNER_ONLY,
        'Only the shop owner can do this.',
        HttpStatus.FORBIDDEN,
      );
    return actor === 'OWNER' || actor === 'MANAGER' ? actor : 'ADMIN';
  }

  /** On the roster as MANAGER with access intact, and not also this salon's owner. */
  private async isInventoryManager(
    userId: string,
    salonId: string,
  ): Promise<boolean> {
    const manager = await this.prisma.salonStaff.findFirst({
      where: { userId, salonId, roleInSalon: 'MANAGER', accessRevokedAt: null },
      select: { id: true },
    });
    if (!manager) return false;
    const roles = await this.prisma.userRole.findMany({
      where: {
        userId,
        salonId,
        role: { in: [Role.SALON_STAFF, Role.SALON_OWNER] },
      },
      select: { role: true },
    });
    return (
      roles.length > 0 &&
      !roles.some((r) => (r.role as Role) === Role.SALON_OWNER)
    );
  }

  /** Every branch whose inventory this person may open, or just `salonId` when given. */
  async inventoryBranches(
    userId: string,
    salonId?: string,
  ): Promise<InventoryBranchDto[]> {
    if (salonId) {
      const role = await this.assertInventoryAccess(userId, salonId);
      const s = await this.prisma.salon.findUniqueOrThrow({
        where: { id: salonId },
        select: { id: true, name: true, currency: true, timezone: true },
      });
      return [{ ...s, role }];
    }
    const memberships = await this.prisma.userRole.findMany({
      where: {
        userId,
        salonId: { not: null },
        role: { in: [Role.SALON_OWNER, Role.SALON_STAFF] },
      },
      select: {
        salonId: true,
        salon: {
          select: { id: true, name: true, currency: true, timezone: true },
        },
      },
      orderBy: { createdAt: 'asc' },
    });
    const seen = new Map(memberships.map((m) => [m.salonId, m.salon]));
    const out: InventoryBranchDto[] = [];
    for (const salon of seen.values()) {
      if (!salon) continue;
      try {
        out.push({
          ...salon,
          role: await this.assertInventoryAccess(userId, salon.id),
        });
      } catch (error) {
        // A branch they only serve customers at, or whose subscription has ended, is left out.
        if (!(error instanceof AppException)) throw error;
      }
    }
    return out;
  }

  /**
   * Part 2 (admin delegated shop management) — the Live Queue equivalent of
   * assertOwnerOrAdminAccess above: queue operations (call/assign/reassign/no-show/cancel/
   * complete/getDashboardQueue/getCapacitySummary) are legitimately run by ordinary SALON_STAFF
   * too, not just the owner — see assertAccess above, which this mirrors — so the owner-only
   * variant would incorrectly reject a real barber. The delegated path still requires a global
   * admin role and a selected existing salon.
   */
  async assertAccessOrAdminAccess(
    userId: string,
    salonId: string,
  ): Promise<'STAFF_OR_OWNER' | 'PLATFORM_ADMIN' | 'CO_FOUNDER'> {
    const membership = await this.prisma.userRole.findFirst({
      where: {
        userId,
        salonId,
        role: { in: [Role.SALON_STAFF, Role.SALON_OWNER] },
      },
    });
    if (membership) {
      await assertSubscriptionOpen(this.prisma, salonId);
      return 'STAFF_OR_OWNER';
    }
    try {
      return await this.assertGlobalAdminOperationalAccess(userId, salonId);
    } catch (err) {
      if (!(err instanceof AppException) || err.code !== QueueErrorCode.SALON_ACCESS_DENIED) throw err;
      return this.assertGlobalCoFounderAccess(userId, salonId, true);
    }
  }

  /**
   * Owner-operations mission — which capacity the caller acts in at THIS salon (owner beats staff
   * beats global platform admin), or null when none. A pure lookup used to record trusted
   * attribution (e.g. Booking.cancelledByActor); it grants nothing by itself.
   */
  async getActorKind(
    userId: string,
    salonId: string,
  ): Promise<SalonActorKind | null> {
    const owner = await this.prisma.userRole.findFirst({
      where: { userId, salonId, role: Role.SALON_OWNER },
    });
    if (owner) return 'OWNER';
    const staff = await this.prisma.userRole.findFirst({
      where: { userId, salonId, role: Role.SALON_STAFF },
    });
    if (staff) return 'STAFF';
    const admin = await this.prisma.userRole.findFirst({
      where: { userId, role: Role.PLATFORM_ADMIN, salonId: null },
    });
    if (admin) return 'PLATFORM_ADMIN';
    const coFounder = await this.prisma.userRole.findFirst({
      where: { userId, role: Role.CO_FOUNDER, salonId: null },
    });
    return coFounder ? 'CO_FOUNDER' : null;
  }

  /**
   * Explicit Co-Founder delegated shop access. This is NOT Super Admin access:
   * never reuse for TOTP approval, shop deletion or account security mutations.
   * A real ADMIN-audience session is required by the calling RolesGuard.
   */
  private async assertGlobalCoFounderAccess(
    userId: string,
    salonId: string,
    operational = false,
  ): Promise<'CO_FOUNDER'> {
    // Fail closed before even looking up shop metadata for an unauthorized role.
    const membership = await this.prisma.userRole.findFirst({
      where: { userId, role: Role.CO_FOUNDER, salonId: null },
    });
    if (!membership) {
      throw new AppException(
        QueueErrorCode.SALON_ACCESS_DENIED,
        'You do not have access to this salon.',
        HttpStatus.FORBIDDEN,
      );
    }
    const [caller, salon] = await Promise.all([
      this.prisma.user.findUnique({
        where: { id: userId },
        select: { status: true },
      }),
      this.prisma.salon.findUnique({
        where: { id: salonId },
        select: { status: true },
      }),
    ]);
    if (caller?.status !== 'ACTIVE') {
      throw new AppException(
        QueueErrorCode.SALON_ACCESS_DENIED,
        'You do not have access to this salon.',
        HttpStatus.FORBIDDEN,
      );
    }
    if (!salon) {
      throw new AppException(
        BookingErrorCode.SALON_NOT_FOUND,
        'Shop not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (operational && salon.status !== SalonStatus.ACTIVE) {
      throw new AppException(
        QueueErrorCode.SALON_ACCESS_DENIED,
        'This shop is not currently operating.',
        HttpStatus.FORBIDDEN,
      );
    }
    return 'CO_FOUNDER';
  }

  /** Explicit platform-admin gate for lifecycle operations. */
  async assertPlatformAdminAccess(
    userId: string,
    salonId: string,
  ): Promise<'PLATFORM_ADMIN'> {
    return this.assertGlobalAdminAccess(userId, salonId);
  }

  /**
   * Global-admin-scope fix: PLATFORM_ADMIN is only ever a global role — explicitly required here
   * rather than assumed, so a hypothetical salon-scoped PLATFORM_ADMIN row (which a DB CHECK
   * constraint now also makes impossible to persist at all) could never grant delegated access.
   * This path is used by setup/lifecycle management across PENDING, ACTIVE, and SUSPENDED salons;
   * queue/operational delegated access uses assertGlobalAdminOperationalAccess instead and remains
   * restricted to ACTIVE salons.
   */
  private async assertGlobalAdminAccess(
    userId: string,
    salonId: string,
  ): Promise<'PLATFORM_ADMIN'> {
    const adminMembership = await this.prisma.userRole.findFirst({
      where: { userId, role: Role.PLATFORM_ADMIN, salonId: null },
    });
    if (adminMembership) {
      const salon = await this.prisma.salon.findUnique({
        where: { id: salonId },
        select: { status: true },
      });
      if (!salon) {
        throw new AppException(
          BookingErrorCode.SALON_NOT_FOUND,
          'Shop not found.',
          HttpStatus.NOT_FOUND,
        );
      }
      return 'PLATFORM_ADMIN';
    }

    throw new AppException(
      QueueErrorCode.SALON_ACCESS_DENIED,
      'You do not have access to this salon.',
      HttpStatus.FORBIDDEN,
    );
  }

  /**
   * Queue/operational delegated access remains limited to ACTIVE salons. Setup and lifecycle
   * management use assertGlobalAdminAccess above so admins can support PENDING and SUSPENDED
   * salons without accidentally exposing queue operations for non-operational shops.
   */
  private async assertGlobalAdminOperationalAccess(
    userId: string,
    salonId: string,
  ): Promise<'PLATFORM_ADMIN'> {
    const adminMembership = await this.prisma.userRole.findFirst({
      where: { userId, role: Role.PLATFORM_ADMIN, salonId: null },
    });
    if (!adminMembership) {
      throw new AppException(
        QueueErrorCode.SALON_ACCESS_DENIED,
        'You do not have access to this salon.',
        HttpStatus.FORBIDDEN,
      );
    }

    const salon = await this.prisma.salon.findUnique({
      where: { id: salonId },
      select: { status: true },
    });
    if (!salon) {
      throw new AppException(
        BookingErrorCode.SALON_NOT_FOUND,
        'Shop not found.',
        HttpStatus.NOT_FOUND,
      );
    }
    if (salon.status !== SalonStatus.ACTIVE) {
      throw new AppException(
        QueueErrorCode.SALON_ACCESS_DENIED,
        'You do not have access to this salon.',
        HttpStatus.FORBIDDEN,
      );
    }
    return 'PLATFORM_ADMIN';
  }

  private async assertRoles(
    userId: string,
    salonId: string,
    roles: Role[],
  ): Promise<void> {
    const membership = await this.prisma.userRole.findFirst({
      where: {
        userId,
        salonId,
        role: { in: roles },
      },
    });
    if (!membership) {
      throw new AppException(
        QueueErrorCode.SALON_ACCESS_DENIED,
        'You do not have access to this salon.',
        HttpStatus.FORBIDDEN,
      );
    }
  }
}
