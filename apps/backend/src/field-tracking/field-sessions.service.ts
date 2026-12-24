import { createHash, randomBytes } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import { type FieldTrackingSession } from '@prisma/client';
import {
  FIELD_NOTICE_POINTS,
  FIELD_NOTICE_VERSION,
  FieldErrorCode,
  Role,
  UserStatus,
  fieldWorkWindow,
  type FieldEndReason,
  type FieldIngestInput,
  type FieldIngestResult,
  type FieldMeDto,
  type FieldSessionStartDto,
  type FieldSettings,
  type FieldStartInput,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import {
  MAX_LATE_MS,
  clockOffset,
  flagClock,
  logEvent,
  raiseFlag,
  type Db,
} from './field-common';
import { FieldLiveService } from './field-live.service';
import {
  addDistance,
  findSuspiciousMovement,
  type TrackPoint,
} from './field-rules';
import { FieldSettingsService } from './field-settings.service';
import { FieldVisitsService } from './field-visits.service';

const sha256 = (s: string) => createHash('sha256').update(s).digest('hex');
/** Earlier points looked at together with a new batch (enough to see frozen coordinates). */
const CONTEXT_POINTS = 16;

const toTrack = (p: {
  recordedAt: Date;
  lat: number;
  lng: number;
  accuracy: number | null;
  status: string;
}): TrackPoint => ({
  at: p.recordedAt,
  lat: p.lat,
  lng: p.lng,
  accuracy: p.accuracy,
  mocked: p.status === 'MOCKED',
});

/** Employee side: consent notice, working-day sessions and location uploads. */
@Injectable()
export class FieldSessionsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly settings: FieldSettingsService,
    private readonly live: FieldLiveService,
    private readonly visits: FieldVisitsService,
  ) {}

  /** The caller's own profile, re-read from the database: the token only says who they were at sign-in. */
  async employee(userId: string) {
    const profile = await this.prisma.employeeProfile.findUnique({
      where: { userId },
      include: {
        fieldEnrollment: true,
        user: { select: { status: true, roles: { where: { salonId: null } } } },
      },
    });
    if (
      !profile ||
      profile.user.status !== UserStatus.ACTIVE ||
      !profile.user.roles.some((r) => r.role === Role.FIELD_EXECUTIVE)
    )
      throw new AppException(
        FieldErrorCode.FORBIDDEN,
        'This is only for FastQue field sales employees.',
        HttpStatus.FORBIDDEN,
      );
    return profile;
  }

  async enrolled(userId: string) {
    const profile = await this.employee(userId);
    if (!profile.fieldEnrollment?.enabled)
      throw new AppException(
        FieldErrorCode.NOT_ENROLLED,
        'Field tracking is not switched on for you.',
        HttpStatus.FORBIDDEN,
      );
    return { profile, enrollment: profile.fieldEnrollment };
  }

  /**
   * Switched on, and has agreed to a notice. An earlier version is enough here: a visit photographed
   * offline just before the text changed must not be lost.
   */
  async agreed(userId: string) {
    const found = await this.enrolled(userId);
    if (!found.enrollment.noticeVersion)
      throw new AppException(
        FieldErrorCode.NOTICE_REQUIRED,
        'Read and accept the location notice first.',
        HttpStatus.CONFLICT,
      );
    return found;
  }

  async me(userId: string, now = new Date()): Promise<FieldMeDto> {
    const profile = await this.employee(userId);
    const s = await this.settings.get();
    const hours = this.settings.hoursFor(s, profile.fieldEnrollment?.hours);
    const w = fieldWorkWindow(now, hours);
    return {
      enrolled: !!profile.fieldEnrollment?.enabled,
      notice: {
        version: FIELD_NOTICE_VERSION,
        points: [...FIELD_NOTICE_POINTS],
        accepted:
          profile.fieldEnrollment?.noticeVersion === FIELD_NOTICE_VERSION,
        locationRetentionDays: s.locationRetentionDays,
      },
      hours,
      withinHours: w.within,
      endsAt: w.end?.toISOString() ?? null,
      nextStartAt: w.nextStart?.toISOString() ?? null,
      intervals: this.intervals(s),
    };
  }

  private intervals(s: FieldSettings): FieldMeDto['intervals'] {
    return {
      movingSec: s.movingIntervalSec,
      stationarySec: s.stationaryIntervalSec,
      uploadSec: s.uploadIntervalSec,
    };
  }

  async acceptNotice(userId: string): Promise<FieldMeDto> {
    const { profile } = await this.enrolled(userId);
    await this.prisma.fieldTrackingEnrollment.update({
      where: { employeeProfileId: profile.id },
      data: {
        noticeVersion: FIELD_NOTICE_VERSION,
        noticeAcceptedAt: new Date(),
      },
    });
    return this.me(userId);
  }

  async start(
    userId: string,
    input: FieldStartInput,
    now = new Date(),
  ): Promise<FieldSessionStartDto> {
    const { profile, enrollment } = await this.enrolled(userId);
    if (enrollment.noticeVersion !== FIELD_NOTICE_VERSION)
      throw new AppException(
        FieldErrorCode.NOTICE_REQUIRED,
        'Read and accept the location notice first.',
        HttpStatus.CONFLICT,
      );
    const s = await this.settings.get();
    const w = fieldWorkWindow(now, this.settings.hoursFor(s, enrollment.hours));
    if (!w.end)
      throw new AppException(
        FieldErrorCode.OUTSIDE_HOURS,
        'It is outside your working hours, so tracking stays off.',
        HttpStatus.CONFLICT,
      );
    const token = randomBytes(32).toString('base64url');
    const end = w.end;
    const sessionId = await this.prisma.$transaction(async (tx) => {
      // One start at a time per employee, so two taps never make two active sessions.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${`field-session:${profile.id}`}))`;
      const state = {
        tokenHash: sha256(token),
        permission: input.permission,
        gpsEnabled: input.gpsEnabled,
        appVersion: input.appVersion ?? null,
        lastSeenAt: now,
      };
      const open = await tx.fieldTrackingSession.findMany({
        where: { employeeProfileId: profile.id, endedAt: null },
      });
      const same = open.find(
        (o) => o.deviceId === input.deviceId && o.scheduledEndAt > now,
      );
      for (const o of open)
        if (o !== same) await this.close(tx, o, 'REPLACED', now);
      if (same) {
        await tx.fieldTrackingSession.update({
          where: { id: same.id },
          data: state,
        });
        return same.id;
      }
      const row = await tx.fieldTrackingSession.create({
        data: {
          ...state,
          employeeProfileId: profile.id,
          deviceId: input.deviceId,
          platform: input.platform,
          startedAt: now,
          scheduledEndAt: end,
        },
      });
      await logEvent(tx, profile.id, 'SESSION_STARTED', now, row.id);
      return row.id;
    });
    this.live.changed();
    return {
      sessionId,
      token,
      endsAt: end.toISOString(),
      intervals: this.intervals(s),
    };
  }

  /** Ends a session. The stop time never passes the planned end of the working day. */
  async close(
    db: Db,
    session: Pick<
      FieldTrackingSession,
      'id' | 'employeeProfileId' | 'scheduledEndAt'
    >,
    reason: FieldEndReason,
    now: Date,
  ): Promise<void> {
    const endedAt = now > session.scheduledEndAt ? session.scheduledEndAt : now;
    const done = await db.fieldTrackingSession.updateMany({
      where: { id: session.id, endedAt: null },
      data: {
        endedAt,
        endReason: endedAt < now ? 'WORK_HOURS_END' : reason,
      },
    });
    if (done.count)
      await logEvent(
        db,
        session.employeeProfileId,
        'SESSION_ENDED',
        endedAt,
        session.id,
        {
          LOGOUT: 'Signed out',
          WORK_HOURS_END: 'Working hours ended',
          SWITCHED_OFF: 'Tracking was switched off by an admin',
          REPLACED: 'Started again on another phone',
        }[endedAt < now ? 'WORK_HOURS_END' : reason],
      );
  }

  async end(
    userId: string,
    sessionId: string,
    reason: 'LOGOUT' | 'WORK_HOURS_END',
  ): Promise<{ ended: true }> {
    const profile = await this.employee(userId);
    const session = await this.prisma.fieldTrackingSession.findFirst({
      where: { id: sessionId, employeeProfileId: profile.id },
    });
    if (!session)
      throw new AppException(
        FieldErrorCode.NOT_FOUND,
        'Session not found.',
        HttpStatus.NOT_FOUND,
      );
    await this.close(this.prisma, session, reason, new Date());
    this.live.changed();
    return { ended: true };
  }

  /**
   * Stores a batch from the phone. Everything the app promises is enforced again here: enrolled field
   * employee, own open session, inside that session's working hours. Repeats are harmless.
   */
  async ingest(
    token: string | undefined,
    input: FieldIngestInput,
    now = new Date(),
  ): Promise<FieldIngestResult> {
    const over = () =>
      new AppException(
        FieldErrorCode.SESSION_ENDED,
        'This tracking session is over.',
        HttpStatus.UNAUTHORIZED,
      );
    if (!token || token.length > 100) throw over();
    const found = await this.prisma.fieldTrackingSession.findUnique({
      where: { tokenHash: sha256(token) },
      include: { employeeProfile: { select: { userId: true } } },
    });
    if (!found) throw over();
    try {
      await this.enrolled(found.employeeProfile.userId);
    } catch (error) {
      await this.close(this.prisma, found, 'SWITCHED_OFF', now);
      throw error;
    }
    const closesAt = found.endedAt ?? found.scheduledEndAt;
    if (now.getTime() - closesAt.getTime() > MAX_LATE_MS) throw over();

    const s = await this.settings.get();
    const clock = clockOffset(now, input.sentAt);
    const shift = (at: string) => new Date(new Date(at).getTime() + clock.ms);
    const from = found.startedAt.getTime() - 60_000;
    const until = Math.min(closesAt.getTime(), now.getTime() + 60_000);
    const inHours = (at: Date) => at.getTime() >= from && at.getTime() <= until;
    const byTime = new Map(
      input.points
        .map((p) => ({ ...p, at: shift(p.at) }))
        .filter((p) => inHours(p.at))
        .map((p) => [p.at.getTime(), p]),
    );
    const incoming = [...byTime.values()].sort(
      (a, b) => a.at.getTime() - b.at.getTime(),
    );
    const events = input.events
      .map((e) => ({ ...e, at: shift(e.at) }))
      .filter((e) => inHours(e.at))
      .sort((a, b) => a.at.getTime() - b.at.getTime());

    const city = await this.visits.cityChange(
      found,
      incoming[incoming.length - 1],
    );
    const accepted = await this.prisma.$transaction(
      async (tx) => {
        await tx.$queryRaw`SELECT 1 AS ok FROM "field_tracking_sessions" WHERE "id" = ${found.id} FOR UPDATE`;
        const session = await tx.fieldTrackingSession.findUniqueOrThrow({
          where: { id: found.id },
        });
        const known = new Set(
          incoming.length
            ? (
                await tx.fieldLocationPoint.findMany({
                  where: {
                    sessionId: session.id,
                    recordedAt: { in: incoming.map((p) => p.at) },
                  },
                  select: { recordedAt: true },
                })
              ).map((p) => p.recordedAt.getTime())
            : [],
        );
        const rows = incoming
          .filter((p) => !known.has(p.at.getTime()))
          .map((p) => ({
            sessionId: session.id,
            recordedAt: p.at,
            receivedAt: now,
            lat: p.lat,
            lng: p.lng,
            accuracy: p.accuracy,
            speedKmh: p.speed == null ? null : p.speed * 3.6,
            heading: p.heading ?? null,
            motion: p.motion,
            status: p.mocked
              ? 'MOCKED'
              : p.accuracy === null || p.accuracy > s.maxAccuracyMeters
                ? 'LOW_ACCURACY'
                : 'OK',
          }));
        if (rows.length) await tx.fieldLocationPoint.createMany({ data: rows });

        const fresh = rows.map(toTrack);
        const inOrder =
          !session.lastPointAt ||
          (fresh.length > 0 && fresh[0].at > session.lastPointAt);
        const total = !fresh.length
          ? null
          : inOrder
            ? addDistance(
                {
                  meters: session.distanceMeters,
                  anchor:
                    session.anchorAt &&
                    session.anchorLat !== null &&
                    session.anchorLng !== null
                      ? {
                          at: session.anchorAt,
                          lat: session.anchorLat,
                          lng: session.anchorLng,
                          accuracy: session.anchorAccuracy,
                          mocked: false,
                        }
                      : null,
                },
                fresh,
                s,
              )
            : // Older points arrived late: measure the whole day again.
              addDistance(
                { meters: 0, anchor: null },
                (
                  await tx.fieldLocationPoint.findMany({
                    where: { sessionId: session.id },
                    orderBy: { recordedAt: 'asc' },
                  })
                ).map(toTrack),
                s,
              );
        const newest = inOrder ? rows[rows.length - 1] : undefined;
        const state = events.reduce(
          (acc, e) =>
            e.type === 'GPS_DISABLED'
              ? { ...acc, gpsEnabled: false }
              : e.type === 'GPS_ENABLED'
                ? { ...acc, gpsEnabled: true }
                : {
                    ...acc,
                    permission: {
                      PERMISSION_REVOKED: 'DENIED',
                      PERMISSION_REDUCED: 'APPROXIMATE',
                      PERMISSION_GRANTED: 'GRANTED',
                    }[e.type],
                  },
          {} as { gpsEnabled?: boolean; permission?: string },
        );
        await tx.fieldTrackingSession.update({
          where: { id: session.id },
          data: {
            ...state,
            lastSeenAt: now,
            interruptedAt: null,
            pointCount: { increment: rows.length },
            ...(city !== undefined ? { city } : {}),
            ...(total && {
              distanceMeters: total.meters,
              anchorLat: total.anchor?.lat ?? null,
              anchorLng: total.anchor?.lng ?? null,
              anchorAt: total.anchor?.at ?? null,
              anchorAccuracy: total.anchor?.accuracy ?? null,
            }),
            ...(newest && {
              lastPointAt: newest.recordedAt,
              lastLat: newest.lat,
              lastLng: newest.lng,
              lastAccuracy: newest.accuracy,
              lastSpeedKmh: newest.speedKmh,
              lastMotion: newest.motion,
              lastMocked: newest.status === 'MOCKED',
            }),
          },
        });
        for (const e of events) {
          await logEvent(
            tx,
            session.employeeProfileId,
            e.type,
            e.at,
            session.id,
          );
          if (e.type === 'PERMISSION_REVOKED' || e.type === 'GPS_DISABLED')
            await raiseFlag(tx, {
              employeeProfileId: session.employeeProfileId,
              sessionId: session.id,
              type: e.type,
              severity: 'MEDIUM',
              occurredAt: e.at,
              detail:
                e.type === 'GPS_DISABLED'
                  ? 'Location was switched off on the phone during working hours.'
                  : 'The app no longer has permission to read the location during working hours.',
              key: `${session.id}:${e.at.toISOString().slice(0, 13)}`,
            });
        }
        if (session.interruptedAt)
          await this.resumed(tx, session, fresh, s.interruptionMinutes, now);
        if (fresh.length) {
          const context = (
            await tx.fieldLocationPoint.findMany({
              where: {
                sessionId: session.id,
                recordedAt: { lt: fresh[0].at },
              },
              orderBy: { recordedAt: 'desc' },
              take: CONTEXT_POINTS,
            })
          )
            .reverse()
            .map(toTrack);
          for (const f of findSuspiciousMovement([...context, ...fresh], s))
            await raiseFlag(tx, {
              employeeProfileId: session.employeeProfileId,
              sessionId: session.id,
              type: f.type,
              severity: f.severity,
              occurredAt: f.at,
              detail: f.detail,
              key: `${session.id}:${f.at.toISOString().slice(0, 13)}`,
            });
        }
        if (clock.suspicious)
          await flagClock(tx, session.employeeProfileId, now, clock.ms);
        return rows.length;
      },
      { timeout: 15_000 },
    );
    if (incoming.length)
      await this.visits.refreshStays(
        found.employeeProfileId,
        incoming[0].at,
        incoming[incoming.length - 1].at,
      );
    this.live.changed();
    return {
      accepted,
      ignored: input.points.length - accepted,
      active: !found.endedAt && now < found.scheduledEndAt,
    };
  }

  /** The phone is back. If it kept recording without internet, say so on the flag instead of leaving it looking bad. */
  private async resumed(
    tx: Db,
    session: FieldTrackingSession,
    fresh: TrackPoint[],
    limitMinutes: number,
    now: Date,
  ): Promise<void> {
    const times = [
      session.lastPointAt?.getTime() ?? session.startedAt.getTime(),
      ...fresh.map((p) => p.at.getTime()),
    ];
    const longest = Math.max(0, ...times.slice(1).map((t, i) => t - times[i]));
    const kept = fresh.length > 0 && longest <= limitMinutes * 60_000;
    const minutes = Math.round(
      (now.getTime() - session.lastSeenAt.getTime()) / 60_000,
    );
    await logEvent(
      tx,
      session.employeeProfileId,
      'RESUMED',
      now,
      session.id,
      kept
        ? `Back after ${minutes} minutes. The phone kept recording, so it was probably without internet.`
        : `Back after ${minutes} minutes without location.`,
    );
    if (kept)
      await tx.fieldTrackingFlag.updateMany({
        where: {
          sessionId: session.id,
          type: 'TRACKING_INTERRUPTED',
          status: 'OPEN',
          occurredAt: session.interruptedAt!,
        },
        data: {
          severity: 'LOW',
          detail: `No contact for ${minutes} minutes, but the phone kept recording and sent the locations later. It was probably without internet.`,
        },
      });
  }
}
