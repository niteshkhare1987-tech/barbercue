import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import {
  RATE_CARD_RETRYABLE,
  OnboardingErrorCode,
  RateCardErrorCode,
  Role,
  normalizeServiceText,
  rateCardPriceProblem,
  type AuthenticatedUser,
  type RateCardDraftServiceDto,
  type RateCardDraftUpdateInput,
  type RateCardImportDto,
  type RateCardOverviewDto,
  type RateCardPriceKind,
  type RateCardPublishInput,
  type RateCardPublishResultDto,
} from '@barbercue/shared';
import { AppException } from '../../common/exceptions/app.exception';
import { PrismaService } from '../../prisma/prisma.service';
import { PrivateObjectStorageService } from '../../storage/private-object-storage.service';
import {
  RATE_CARD_NOT_CONFIGURED_MESSAGE,
  RATE_CARD_READER,
  RateCardReadError,
  rateCardCostUsd,
  type RateCardReadResult,
  type RateCardReader,
} from './rate-card-reader';
import {
  RateCardParseError,
  parseRateCardJson,
  type ParsedRateCard,
} from './rate-card-parser';

/** Transient failures (rate limit, 5xx, timeouts) are retried automatically this many times. */
export const RATE_CARD_MAX_ATTEMPTS = 3;
/** A run still RUNNING after this long is assumed lost (process restart) and re-queued. */
const STALE_RUNNING_MS = 10 * 60_000;
/** QUEUED rows older than this are picked up by the sweep (the immediate run normally wins). */
const QUEUED_PICKUP_MS = 60_000;
const SWEEP_BATCH = 5;

type ImportWithItems = Prisma.RateCardImportGetPayload<{
  include: { items: true; media: { select: { originalFilename: true } } };
}>;
type DraftRow = Prisma.RateCardDraftServiceGetPayload<object>;

// Kept local (not imported from admin-onboarding.service / onboarding.service) so OnboardingService
// can depend on this service without an import cycle. Same rule: PLATFORM_ADMIN and CO_FOUNDER.
export function canDecideOnboarding(
  user: Pick<AuthenticatedUser, 'roles'>,
): boolean {
  return user.roles.some(
    (r) => r === Role.PLATFORM_ADMIN || r === Role.CO_FOUNDER,
  );
}

function onboardingNotFound(): AppException {
  return new AppException(
    OnboardingErrorCode.NOT_FOUND,
    'Onboarding application not found.',
    HttpStatus.NOT_FOUND,
  );
}

function rcError(
  code: string,
  message: string,
  status: HttpStatus,
): AppException {
  return new AppException(code, message, status);
}

const dec = (v: Prisma.Decimal | null): string | null =>
  v === null ? null : v.toFixed(2);
const decNum = (v: Prisma.Decimal | null): number | null =>
  v === null ? null : Number(v);

export function isPublishable(
  row: Pick<
    DraftRow,
    'priceKind' | 'priceMin' | 'priceMax' | 'durationMinutes'
  >,
): boolean {
  return (
    rateCardPriceProblem(
      row.priceKind,
      decNum(row.priceMin),
      decNum(row.priceMax),
    ) === null && !!row.durationMinutes
  );
}

export function toDraftDto(row: DraftRow): RateCardDraftServiceDto {
  return {
    id: row.id,
    serviceName: row.serviceName,
    variant: row.variant,
    category: row.category,
    gender: row.gender,
    priceKind: row.priceKind,
    priceMin: dec(row.priceMin),
    priceMax: dec(row.priceMax),
    priceText: row.priceText,
    durationMinutes: row.durationMinutes,
    durationSource: row.durationSource,
    durationText: row.durationText,
    durationBasis: row.durationBasis,
    needsReview: row.needsReview,
    reviewReasons: row.reviewReasons,
    status: row.status,
    publishable: isPublishable(row),
    publishedServiceId: row.publishedServiceId,
    publishedAt: row.publishedAt?.toISOString() ?? null,
  };
}

export function toImportDto(row: ImportWithItems): RateCardImportDto {
  return {
    id: row.id,
    mediaId: row.mediaId,
    mediaFilename: row.media?.originalFilename ?? null,
    status: row.status,
    statusMessage: row.statusMessage,
    attempts: row.attempts,
    model: row.model,
    modelVersion: row.modelVersion,
    inputTokens: row.inputTokens,
    outputTokens: row.outputTokens,
    estimatedCostUsd:
      row.estimatedCostUsd === null ? null : row.estimatedCostUsd.toFixed(6),
    skippedCount: row.skippedCount,
    skippedNames: row.skippedNames,
    queuedAt: row.queuedAt.toISOString(),
    finishedAt: row.finishedAt?.toISOString() ?? null,
    retryable: RATE_CARD_RETRYABLE.includes(row.status),
    items: [...row.items]
      .sort((a, b) => a.sortOrder - b.sortOrder)
      .map(toDraftDto),
  };
}

/** The Service row a published draft becomes. Ranges and starting-at prices keep their wording. */
export function serviceFromDraft(
  row: DraftRow,
  salonId: string,
): Prisma.ServiceUncheckedCreateInput {
  const min = Number(row.priceMin);
  const inr = (n: number) =>
    `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  const note =
    row.priceKind === 'RANGE' && row.priceMax !== null
      ? `Price ${inr(min)} – ${inr(Number(row.priceMax))}, depending on the service.`
      : row.priceKind === 'STARTING_AT'
        ? `Price starts from ${inr(min)}.`
        : null;
  return {
    salonId,
    name: publishedName(row),
    price: row.priceMin!,
    durationMinutes: row.durationMinutes!,
    category: row.category,
    description: note,
    isActive: true,
  };
}

function publishedName(row: Pick<DraftRow, 'serviceName' | 'variant'>): string {
  return row.variant ? `${row.serviceName} (${row.variant})` : row.serviceName;
}

/**
 * Automatic rate-card extraction for onboarding applications.
 *
 *   submit  -> enqueue(): one RateCardImport per MENU photo, unique per (application, file hash)
 *           -> run() in the background (never blocks the HTTP request)
 *           -> DRAFT services (unique per import + item key)
 *   admin   -> overview / updateItem (edit, accept, reject) / retry / publish
 *
 * Retries, resubmits and duplicate sweeps can never create a second import for the same photo or
 * a second draft for the same item: both are enforced by unique indexes, not only by code.
 */
@Injectable()
export class RateCardService {
  private readonly logger = new Logger(RateCardService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PrivateObjectStorageService,
    @Inject(RATE_CARD_READER) private readonly reader: RateCardReader,
  ) {}

  // ---------- Queueing and the background run ----------

  /**
   * Called after an employee submits or resubmits. Creates an import for every MENU photo that has
   * none yet and starts reading in the background. Returns the ids it queued. Never throws into
   * the submit request: errors are logged and the sweep picks the work up later.
   */
  async enqueue(applicationId: string): Promise<string[]> {
    try {
      const media = await this.prisma.salonOnboardingMedia.findMany({
        where: { applicationId, category: 'MENU', deletedAt: null },
        select: { id: true, sha256: true },
        orderBy: { createdAt: 'asc' },
      });
      if (!media.length) return [];
      const unique = [...new Map(media.map((m) => [m.sha256, m])).values()];
      await this.prisma.rateCardImport.createMany({
        data: unique.map((m) => ({
          applicationId,
          mediaId: m.id,
          sha256: m.sha256,
        })),
        skipDuplicates: true,
      });
      const queued = await this.prisma.rateCardImport.findMany({
        where: {
          applicationId,
          status: 'QUEUED',
          sha256: { in: unique.map((m) => m.sha256) },
        },
        select: { id: true },
      });
      for (const q of queued) this.runInBackground(q.id);
      return queued.map((q) => q.id);
    } catch (err) {
      this.logger.error(
        `Could not queue rate-card reading for application ${applicationId}: ${err instanceof Error ? err.message : 'unknown'}`,
      );
      return [];
    }
  }

  runInBackground(importId: string): void {
    setImmediate(() => {
      this.run(importId).catch((err) =>
        this.logger.error(
          `Rate-card import ${importId} crashed: ${err instanceof Error ? err.message : 'unknown'}`,
        ),
      );
    });
  }

  /** Reads one import. Safe to call twice: only the caller that claims QUEUED -> RUNNING proceeds. */
  async run(importId: string): Promise<void> {
    const claimed = await this.prisma.rateCardImport.updateMany({
      where: { id: importId, status: 'QUEUED' },
      data: {
        status: 'RUNNING',
        startedAt: new Date(),
        attempts: { increment: 1 },
        statusMessage: null,
      },
    });
    if (!claimed.count) return;
    const job = await this.prisma.rateCardImport.findUniqueOrThrow({
      where: { id: importId },
    });

    if (!this.reader.configured) {
      await this.finish(importId, {
        status: 'UNAVAILABLE',
        statusMessage: RATE_CARD_NOT_CONFIGURED_MESSAGE,
      });
      return;
    }
    // The photo may have been removed and uploaded again: any live MENU file with the same hash.
    const media = await this.prisma.salonOnboardingMedia.findFirst({
      where: {
        applicationId: job.applicationId,
        sha256: job.sha256,
        deletedAt: null,
        category: 'MENU',
      },
      orderBy: { createdAt: 'desc' },
    });
    if (!media) {
      await this.finish(importId, {
        status: 'FAILED',
        statusMessage: 'The rate-card photo was removed from the application.',
      });
      return;
    }
    const body = await this.storage.get(media.storageKey);
    if (!body) {
      await this.finish(importId, {
        status: 'FAILED',
        statusMessage: 'The rate-card file is missing from storage.',
        mediaId: media.id,
      });
      return;
    }

    let read: RateCardReadResult;
    try {
      read = await this.reader.read(body, media.mimeType);
    } catch (err) {
      const safe =
        err instanceof RateCardReadError
          ? err
          : new RateCardReadError('The rate card could not be read.', true);
      const usage = (err as { usage?: RateCardReadResult }).usage;
      // job.attempts already counts this run (incremented by the claim).
      const retry = safe.transient && job.attempts < RATE_CARD_MAX_ATTEMPTS;
      await this.finish(importId, {
        status: retry ? 'QUEUED' : 'FAILED',
        statusMessage: retry
          ? `${safe.message} (attempt ${job.attempts} of ${RATE_CARD_MAX_ATTEMPTS})`
          : safe.message,
        mediaId: media.id,
        ...(usage ? this.usageData(usage) : { model: this.reader.model }),
        ...(retry ? { queuedAt: new Date(), finishedAt: null } : {}),
      });
      return;
    }

    const usage = this.usageData(read);
    let parsed: ParsedRateCard;
    try {
      parsed = parseRateCardJson(read.text);
    } catch (err) {
      await this.finish(importId, {
        status: 'FAILED',
        statusMessage:
          err instanceof RateCardParseError
            ? err.message
            : 'The reader returned an unusable answer.',
        mediaId: media.id,
        ...usage,
      });
      return;
    }
    const rawResult = safeJson(read.text);
    if (parsed.kind === 'REJECTED') {
      await this.finish(importId, {
        status: 'REJECTED',
        statusMessage: parsed.reason,
        businessType: parsed.businessType,
        mediaId: media.id,
        rawResult,
        ...usage,
      });
      return;
    }
    const items = parsed.items;
    await this.prisma.$transaction(async (tx) => {
      // Still ours? (A stale-run sweep may have re-queued it; then the other run writes.)
      const still = await tx.rateCardImport.updateMany({
        where: { id: importId, status: 'RUNNING' },
        data: {
          status: 'SUCCEEDED',
          statusMessage: null,
          businessType: parsed.businessType,
          skippedCount: parsed.skippedNames.length,
          skippedNames: parsed.skippedNames,
          mediaId: media.id,
          rawResult,
          finishedAt: new Date(),
          ...usage,
        },
      });
      if (!still.count) return;
      await tx.rateCardDraftService.createMany({
        data: items.map((item, i) => ({
          importId,
          applicationId: job.applicationId,
          itemKey: item.itemKey,
          serviceName: item.serviceName,
          variant: item.variant,
          category: item.category,
          gender: item.gender,
          priceKind: item.priceKind,
          priceMin: item.priceMin,
          priceMax: item.priceMax,
          priceText: item.priceText,
          durationMinutes: item.durationMinutes,
          durationSource: item.durationSource,
          durationText: item.durationText,
          durationBasis: item.durationBasis,
          needsReview: item.needsReview,
          reviewReasons: item.reviewReasons,
          sortOrder: i,
        })),
        skipDuplicates: true,
      });
    });
  }

  private usageData(
    read: Pick<
      RateCardReadResult,
      'model' | 'modelVersion' | 'inputTokens' | 'outputTokens'
    >,
  ) {
    const cost = rateCardCostUsd(read.inputTokens, read.outputTokens);
    return {
      model: read.model,
      modelVersion: read.modelVersion,
      inputTokens: read.inputTokens,
      outputTokens: read.outputTokens,
      estimatedCostUsd: cost === null ? null : new Prisma.Decimal(cost),
    };
  }

  private async finish(
    importId: string,
    data: Prisma.RateCardImportUncheckedUpdateManyInput,
  ): Promise<void> {
    await this.prisma.rateCardImport.updateMany({
      where: { id: importId, status: 'RUNNING' },
      data: { finishedAt: new Date(), ...data },
    });
  }

  /** Recovers work lost to a restart and picks up queued retries. Claiming keeps it single-run. */
  @Cron('*/2 * * * *')
  async sweep(now = new Date()): Promise<void> {
    const stale = new Date(now.getTime() - STALE_RUNNING_MS);
    await this.prisma.rateCardImport.updateMany({
      where: {
        status: 'RUNNING',
        startedAt: { lt: stale },
        attempts: { gte: RATE_CARD_MAX_ATTEMPTS },
      },
      data: {
        status: 'FAILED',
        statusMessage: 'Reading timed out.',
        finishedAt: now,
      },
    });
    await this.prisma.rateCardImport.updateMany({
      where: { status: 'RUNNING', startedAt: { lt: stale } },
      data: {
        status: 'QUEUED',
        queuedAt: now,
        statusMessage: 'Reading was interrupted; it will be retried.',
      },
    });
    const due = await this.prisma.rateCardImport.findMany({
      where: {
        status: 'QUEUED',
        queuedAt: { lt: new Date(now.getTime() - QUEUED_PICKUP_MS) },
      },
      orderBy: { queuedAt: 'asc' },
      take: SWEEP_BATCH,
      select: { id: true },
    });
    for (const d of due) {
      try {
        await this.run(d.id);
      } catch (err) {
        this.logger.error(
          `Rate-card sweep failed for ${d.id}: ${err instanceof Error ? err.message : 'unknown'}`,
        );
      }
    }
  }

  // ---------- Admin review ----------

  async overview(
    user: AuthenticatedUser,
    applicationId: string,
  ): Promise<RateCardOverviewDto> {
    const app = await this.prisma.salonOnboardingApplication.findUnique({
      where: { id: applicationId },
      select: {
        id: true,
        salonId: true,
        createdByUserId: true,
        assignedEmployee: { select: { userId: true } },
      },
    });
    if (!app) throw onboardingNotFound();
    const imports = await this.prisma.rateCardImport.findMany({
      where: { applicationId },
      include: { items: true, media: { select: { originalFilename: true } } },
      orderBy: { queuedAt: 'asc' },
    });
    return {
      enabled: this.reader.configured,
      canEdit: canDecideOnboarding(user) && !isSubmitter(user.id, app),
      salonId: app.salonId,
      imports: imports.map(toImportDto),
    };
  }

  async retry(
    user: AuthenticatedUser,
    applicationId: string,
    importId: string,
  ): Promise<RateCardOverviewDto> {
    await this.prisma.$transaction(async (tx) => {
      await lockForRateCardEdit(tx, user, applicationId);
      const job = await tx.rateCardImport.findFirst({
        where: { id: importId, applicationId },
      });
      if (!job)
        throw rcError(
          RateCardErrorCode.NOT_FOUND,
          'Rate-card import not found.',
          HttpStatus.NOT_FOUND,
        );
      if (!RATE_CARD_RETRYABLE.includes(job.status)) {
        throw rcError(
          RateCardErrorCode.NOT_RETRYABLE,
          job.status === 'SUCCEEDED'
            ? 'This rate card was already read. Edit the draft services instead.'
            : 'This rate card is already being read.',
          HttpStatus.CONFLICT,
        );
      }
      await tx.rateCardImport.update({
        where: { id: importId },
        data: {
          status: 'QUEUED',
          statusMessage: null,
          attempts: 0,
          queuedAt: new Date(),
          startedAt: null,
          finishedAt: null,
        },
      });
    });
    this.runInBackground(importId);
    return this.overview(user, applicationId);
  }

  async updateItem(
    user: AuthenticatedUser,
    applicationId: string,
    itemId: string,
    input: RateCardDraftUpdateInput,
  ): Promise<RateCardDraftServiceDto> {
    return this.prisma.$transaction(async (tx) => {
      await lockForRateCardEdit(tx, user, applicationId);
      const row = await tx.rateCardDraftService.findFirst({
        where: { id: itemId, applicationId },
      });
      if (!row)
        throw rcError(
          RateCardErrorCode.NOT_FOUND,
          'Draft service not found.',
          HttpStatus.NOT_FOUND,
        );
      if (row.status === 'PUBLISHED') {
        throw rcError(
          RateCardErrorCode.ALREADY_PUBLISHED,
          'This service is already published. Change it in the salon’s service list.',
          HttpStatus.CONFLICT,
        );
      }
      const priceTouched =
        input.priceKind !== undefined ||
        input.priceMin !== undefined ||
        input.priceMax !== undefined;
      const kind: RateCardPriceKind = input.priceKind ?? row.priceKind;
      let min =
        input.priceMin !== undefined ? input.priceMin : decNum(row.priceMin);
      let max =
        input.priceMax !== undefined ? input.priceMax : decNum(row.priceMax);
      if (kind === 'UNCLEAR') {
        min = null;
        max = null;
      } else if (kind === 'FIXED' || kind === 'STARTING_AT') {
        if (input.priceMax === undefined) max = null;
      }
      const duration =
        input.durationMinutes !== undefined
          ? input.durationMinutes
          : row.durationMinutes;
      const status = input.status ?? row.status;
      if (priceTouched && kind !== 'UNCLEAR') {
        const problem = rateCardPriceProblem(kind, min, max);
        if (problem)
          throw rcError(
            RateCardErrorCode.NOT_PUBLISHABLE,
            problem,
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
      }
      if (status === 'ACCEPTED') {
        const problem =
          rateCardPriceProblem(kind, min, max) ??
          (duration ? null : 'Enter the duration before accepting.');
        if (problem)
          throw rcError(
            RateCardErrorCode.NOT_PUBLISHABLE,
            problem,
            HttpStatus.UNPROCESSABLE_ENTITY,
          );
      }
      const name = input.serviceName ?? row.serviceName;
      const updated = await tx.rateCardDraftService.update({
        where: { id: itemId },
        data: {
          serviceName: name,
          variant:
            input.variant !== undefined ? input.variant || null : row.variant,
          category:
            input.category !== undefined
              ? input.category || null
              : row.category,
          gender: input.gender !== undefined ? input.gender : row.gender,
          priceKind: kind,
          priceMin: min,
          priceMax: max,
          ...(input.durationMinutes !== undefined
            ? {
                durationMinutes: input.durationMinutes,
                durationSource:
                  input.durationMinutes === null ? 'MISSING' : 'REVIEWER',
                durationBasis: null,
              }
            : {}),
          needsReview: kind === 'UNCLEAR' || !duration,
          status,
          reviewedById: user.id,
          reviewedAt: new Date(),
        },
      });
      return toDraftDto(updated);
    });
  }

  /**
   * Publishes ACCEPTED drafts as live services of the application's salon. Needs the salon, which
   * approval creates. Idempotent: published drafts carry the new service id and are never
   * published again; a name the salon already offers is skipped, not duplicated.
   */
  async publish(
    user: AuthenticatedUser,
    applicationId: string,
    input: RateCardPublishInput,
  ): Promise<RateCardPublishResultDto> {
    const result = await this.prisma.$transaction(async (tx) => {
      const app = await lockForRateCardEdit(tx, user, applicationId);
      if (!app.salonId) {
        throw rcError(
          RateCardErrorCode.NO_SALON,
          'Approve the application first. Publishing adds the services to the salon created at approval.',
          HttpStatus.CONFLICT,
        );
      }
      const salonId = app.salonId;
      const rows = await tx.rateCardDraftService.findMany({
        where: {
          applicationId,
          status: 'ACCEPTED',
          publishedServiceId: null,
          ...(input.itemIds ? { id: { in: input.itemIds } } : {}),
        },
        orderBy: [{ importId: 'asc' }, { sortOrder: 'asc' }],
      });
      if (!rows.length) {
        throw rcError(
          RateCardErrorCode.NOT_PUBLISHABLE,
          'Accept at least one draft service first.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const existing = await tx.service.findMany({
        where: { salonId },
        select: { name: true },
      });
      const taken = new Set(existing.map((s) => normalizeServiceText(s.name)));
      const skippedExisting: string[] = [];
      let published = 0;
      for (const row of rows) {
        if (!isPublishable(row)) continue;
        const key = normalizeServiceText(publishedName(row));
        if (taken.has(key)) {
          skippedExisting.push(publishedName(row));
          continue;
        }
        taken.add(key);
        const service = await tx.service.create({
          data: serviceFromDraft(row, salonId),
          select: { id: true },
        });
        const marked = await tx.rateCardDraftService.updateMany({
          where: { id: row.id, status: 'ACCEPTED', publishedServiceId: null },
          data: {
            status: 'PUBLISHED',
            publishedServiceId: service.id,
            salonId,
            publishedAt: new Date(),
          },
        });
        if (!marked.count) throw new Error('Draft changed while publishing');
        published += 1;
      }
      return { published, skippedExisting };
    });
    return { ...result, overview: await this.overview(user, applicationId) };
  }
}

function isSubmitter(
  userId: string,
  app: { createdByUserId: string; assignedEmployee: { userId: string } },
): boolean {
  return (
    app.createdByUserId === userId || app.assignedEmployee.userId === userId
  );
}

/** Same rule as every onboarding decision: decide roles only, never on your own application. */
export async function lockForRateCardEdit(
  tx: Prisma.TransactionClient,
  user: AuthenticatedUser,
  applicationId: string,
) {
  if (!canDecideOnboarding(user)) {
    throw rcError(
      RateCardErrorCode.FORBIDDEN,
      'You can view rate-card drafts but not change them.',
      HttpStatus.FORBIDDEN,
    );
  }
  const locked = await tx.$queryRaw<Array<{ id: string }>>`
    SELECT id FROM salon_onboarding_applications WHERE id = ${applicationId} FOR UPDATE`;
  if (!locked.length) throw onboardingNotFound();
  const app = await tx.salonOnboardingApplication.findUniqueOrThrow({
    where: { id: applicationId },
    select: {
      id: true,
      salonId: true,
      createdByUserId: true,
      assignedEmployee: { select: { userId: true } },
    },
  });
  if (isSubmitter(user.id, app)) {
    throw rcError(
      RateCardErrorCode.FORBIDDEN,
      'You cannot review the rate card of an application you submitted.',
      HttpStatus.FORBIDDEN,
    );
  }
  return app;
}

function safeJson(text: string): Prisma.InputJsonValue | undefined {
  if (text.length > 200_000) return undefined;
  try {
    return JSON.parse(text) as Prisma.InputJsonValue;
  } catch {
    return undefined;
  }
}
