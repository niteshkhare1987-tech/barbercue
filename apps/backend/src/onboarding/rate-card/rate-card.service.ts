import { HttpStatus, Inject, Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { Prisma } from '@prisma/client';
import {
  ONBOARDING_REVIEWABLE,
  RATE_CARD_RETRYABLE,
  OnboardingErrorCode,
  RateCardErrorCode,
  Role,
  isOnboardingDefaultService,
  normalizeServiceText,
  onboardingServiceKey,
  rateCardPriceProblem,
  type AuthenticatedUser,
  type RateCardDraftServiceDto,
  type RateCardDraftUpdateInput,
  type RateCardImportDto,
  type RateCardItemStatus,
  type RateCardOverviewDto,
  type RateCardPriceKind,
  type RateCardPublishInput,
  type RateCardPublishResultDto,
} from '@barbercue/shared';
import { AppException } from '../../common/exceptions/app.exception';
import { IdleGate, earliest } from '../../common/idle-gate/idle-gate';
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
  type ParsedRateCardItem,
} from './rate-card-parser';

/** Transient failures (rate limit, 5xx, timeouts) are retried automatically this many times. */
export const RATE_CARD_MAX_ATTEMPTS = 3;
/** A run still RUNNING after this long is assumed lost (process restart) and re-queued. */
const STALE_RUNNING_MS = 45 * 60_000;
/** How long to wait before asking again when the reader was switched off or unreachable. */
const OFFLINE_RETRY_MS = 5 * 60_000;
/** Used when neither the menu nor FastQue's defaults say how long a service takes. */
const GENERAL_DURATION_MINUTES = 30;
/** QUEUED rows older than this are picked up by the sweep (the immediate run normally wins). */
const QUEUED_PICKUP_MS = 60_000;
const SWEEP_BATCH = 5;
/** When the sweep takes a menu that was queued at `queuedAt`. */
const pickupAt = (queuedAt: Date) =>
  new Date(queuedAt.getTime() + QUEUED_PICKUP_MS);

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
  name = publishedName(row),
): Prisma.ServiceUncheckedCreateInput {
  return {
    salonId,
    name,
    price: row.priceMin!,
    durationMinutes: row.durationMinutes!,
    category: row.category,
    description: priceNote(row),
    isActive: true,
  };
}

function priceNote(row: DraftRow): string | null {
  const min = Number(row.priceMin);
  const inr = (n: number) =>
    `₹${n.toLocaleString('en-IN', { maximumFractionDigits: 2 })}`;
  return row.priceKind === 'RANGE' && row.priceMax !== null
    ? `Price ${inr(min)} – ${inr(Number(row.priceMax))}, depending on the service.`
    : row.priceKind === 'STARTING_AT'
      ? `Price starts from ${inr(min)}.`
      : null;
}

function isFreeCombo(row: Pick<DraftRow, 'serviceName' | 'variant'>): boolean {
  return /\(\s*free\s*\)/i.test(publishedName(row));
}

/** Menus often list one service for men and for women; the name then says which one it is. */
function namesFor(rows: DraftRow[]): Map<string, string> {
  const genders = new Map<string, Set<string>>();
  for (const row of rows) {
    const key = normalizeServiceText(publishedName(row));
    genders.set(key, (genders.get(key) ?? new Set()).add(row.gender ?? ''));
  }
  const label = { MEN: 'Men', WOMEN: 'Women', UNISEX: 'Unisex' } as const;
  return new Map(
    rows.map((row) => {
      const name = publishedName(row);
      const shared = genders.get(normalizeServiceText(name))!.size > 1;
      return [
        row.id,
        shared && row.gender ? `${name} (${label[row.gender]})` : name,
      ];
    }),
  );
}

function publishedName(row: Pick<DraftRow, 'serviceName' | 'variant'>): string {
  return row.variant ? `${row.serviceName} (${row.variant})` : row.serviceName;
}

/**
 * Automatic rate-card extraction for onboarding applications.
 *
 *   upload / submit -> enqueue(): one RateCardImport per MENU photo, unique per (application, file hash)
 *           -> run() in the background (never blocks the HTTP request)
 *           -> DRAFT services (unique per import + item key)
 *   admin   -> overview / updateItem (edit, accept, reject) / retry / publish (add the services:
 *              to the application before approval, to the salon after it)
 *
 * Retries, resubmits and duplicate sweeps can never create a second import for the same photo or
 * a second draft for the same item: both are enforced by unique indexes, not only by code.
 */
@Injectable()
export class RateCardService {
  private readonly logger = new Logger(RateCardService.name);
  /** IRISH answers one photo at a time; a second request would only slow both down. */
  private selfHostedBusy = false;
  private readonly gate = new IdleGate();

  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: PrivateObjectStorageService,
    @Inject(RATE_CARD_READER) private readonly reader: RateCardReader,
  ) {}

  // ---------- Queueing and the background run ----------

  /** A menu photo was just uploaded: start now when reading is free, else wait for the submit. */
  async enqueueOnUpload(applicationId: string): Promise<void> {
    if (this.reader.selfHosted) await this.enqueue(applicationId);
  }

  /** The photo was removed from the application, so what was read from it goes too. */
  async forgetMedia(
    tx: Prisma.TransactionClient,
    applicationId: string,
    mediaId: string,
  ): Promise<void> {
    await tx.rateCardImport.deleteMany({ where: { applicationId, mediaId } });
  }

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
        select: { id: true, queuedAt: true },
      });
      const next = earliest(...queued.map((q) => q.queuedAt));
      if (next) this.gate.arm(pickupAt(next));
      // A queue time in the future means "try again later" (the reader was offline).
      const due = queued.filter((q) => q.queuedAt.getTime() <= Date.now());
      for (const q of due) this.runInBackground(q.id);
      return due.map((q) => q.id);
    } catch (err) {
      this.gate.arm(); // the menu may be queued already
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
    if (!this.reader.selfHosted) return this.runClaimed(importId);
    if (this.selfHostedBusy) return; // still QUEUED: the sweep takes it next
    this.selfHostedBusy = true;
    try {
      await this.runClaimed(importId);
    } finally {
      this.selfHostedBusy = false;
    }
  }

  private async runClaimed(importId: string): Promise<void> {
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
      if (safe.offline) {
        // Not a failed attempt: the menu waits for the reader, however long that takes.
        await this.finish(importId, {
          status: 'QUEUED',
          statusMessage: safe.message,
          mediaId: media.id,
          attempts: job.attempts - 1,
          queuedAt: new Date(Date.now() + OFFLINE_RETRY_MS),
          finishedAt: null,
        });
        return;
      }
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
    const items = await this.fillDurations(job.applicationId, parsed.items);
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
    await this.autoAddClean(importId, job.applicationId);
  }

  /**
   * Services read without any doubt go straight to the shop, so the owner and customers see what the
   * admin sees. Doubtful rows (needsReview), "(free)" combo offers (often misread) and names already
   * listed stay for the reviewer. Nothing a person entered is ever removed here; only the placeholder
   * row goes. A failure never loses the reading: the rows remain drafts with "Add services".
   */
  private async autoAddClean(importId: string, applicationId: string): Promise<void> {
    try {
      await this.prisma.$transaction(async (tx) => {
        await tx.$queryRaw`
          SELECT id FROM salon_onboarding_applications WHERE id = ${applicationId} FOR UPDATE`;
        const app = await tx.salonOnboardingApplication.findUnique({
          where: { id: applicationId },
          select: { status: true, salonId: true },
        });
        // Before approval the application's list is what approval copies; afterwards the salon's.
        if (!app || (!app.salonId && !ONBOARDING_REVIEWABLE.includes(app.status))) return;
        const rows = (
          await tx.rateCardDraftService.findMany({
            where: { importId, status: 'PENDING', needsReview: false, publishedServiceId: null },
            orderBy: { sortOrder: 'asc' },
          })
        ).filter((r) => isPublishable(r) && !isFreeCombo(r));
        if (!rows.length) return;
        const names = namesFor(rows);
        const done = app.salonId
          ? await this.addToSalon(tx, app.salonId, rows, names, ['PENDING'])
          : await this.addToApplication(tx, applicationId, rows, names, ['PENDING']);
        if (!done.published) return;
        if (!app.salonId) {
          const current = await tx.salonOnboardingService.findMany({
            where: { applicationId },
            select: { id: true, serviceName: true },
          });
          const defaults = current.filter(isOnboardingDefaultService);
          if (defaults.length)
            await tx.salonOnboardingService.deleteMany({
              where: { id: { in: defaults.map((d) => d.id) } },
            });
        }
        await tx.salonOnboardingApplication.update({
          where: { id: applicationId },
          data: { version: { increment: 1 } },
        });
      });
    } catch (err) {
      this.logger.warn(`Auto-add after menu reading failed for ${applicationId}: ${String(err)}`);
    }
  }

  /** Every service needs a duration to be bookable; the reviewer sees which ones were filled in. */
  private async fillDurations(
    applicationId: string,
    items: ParsedRateCardItem[],
  ): Promise<ParsedRateCardItem[]> {
    if (items.every((i) => i.durationMinutes !== null)) return items;
    const app = await this.prisma.salonOnboardingApplication.findUnique({
      where: { id: applicationId },
      select: { averageServiceMinutes: true },
    });
    const average = app?.averageServiceMinutes ?? null;
    const minutes = average ?? GENERAL_DURATION_MINUTES;
    const basis = average
      ? "the shop's average service time"
      : 'general default';
    return items.map((item) =>
      item.durationMinutes !== null
        ? item
        : {
            ...item,
            durationMinutes: minutes,
            durationSource: 'ESTIMATED' as const,
            durationBasis: basis,
            needsReview: true,
            reviewReasons: [
              ...item.reviewReasons,
              `${minutes} min is filled in. Check it.`,
            ],
          },
    );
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
    if (data.status === 'QUEUED')
      this.gate.arm(pickupAt(data.queuedAt as Date));
  }

  /** Every 2 minutes while a menu is waiting or being read; otherwise no query (see IdleGate). */
  @Cron('*/2 * * * *')
  async tick(): Promise<void> {
    await this.gate.run(() => this.sweep());
  }

  /**
   * Recovers work lost to a restart and picks up queued retries. Claiming keeps it single-run.
   * Returns when the next menu is due: null when none is waiting or being read.
   */
  async sweep(now = new Date()): Promise<Date | null> {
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
    const [queued, running] = await Promise.all([
      this.prisma.rateCardImport.findFirst({
        where: { status: 'QUEUED' },
        orderBy: { queuedAt: 'asc' },
        select: { queuedAt: true },
      }),
      this.prisma.rateCardImport.findFirst({
        where: { status: 'RUNNING' },
        orderBy: { startedAt: 'asc' },
        select: { startedAt: true },
      }),
    ]);
    return earliest(
      queued && pickupAt(queued.queuedAt),
      running?.startedAt &&
        new Date(running.startedAt.getTime() + STALE_RUNNING_MS),
    );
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
    const canEdit = canDecideOnboarding(user) && !isSubmitter(user.id, app);
    // Menus uploaded before background reading existed are read when a reviewer opens them.
    if (canEdit && this.reader.selfHosted) await this.enqueue(applicationId);
    const imports = await this.prisma.rateCardImport.findMany({
      where: { applicationId },
      include: { items: true, media: { select: { originalFilename: true } } },
      orderBy: { queuedAt: 'asc' },
    });
    return {
      enabled: this.reader.configured,
      canEdit,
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
    this.gate.arm(pickupAt(new Date()));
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
   * Adds drafts as services and removes the default service. Before approval they become confirmed
   * services of the application (approval then creates them on the salon); after approval they
   * become live services of the salon. Idempotent: added drafts are marked and never added again,
   * and a name that is already there is skipped, not duplicated.
   */
  async publish(
    user: AuthenticatedUser,
    applicationId: string,
    input: RateCardPublishInput,
  ): Promise<RateCardPublishResultDto> {
    const result = await this.prisma.$transaction(async (tx) => {
      const app = await lockForRateCardEdit(tx, user, applicationId);
      if (!app.salonId && !ONBOARDING_REVIEWABLE.includes(app.status)) {
        throw rcError(
          RateCardErrorCode.NOT_PUBLISHABLE,
          'Services can be added while the application is in review or after it is approved.',
          HttpStatus.CONFLICT,
        );
      }
      const statuses: RateCardItemStatus[] = input.acceptPending
        ? ['ACCEPTED', 'PENDING']
        : ['ACCEPTED'];
      const rows = (
        await tx.rateCardDraftService.findMany({
          where: {
            applicationId,
            status: { in: statuses },
            publishedServiceId: null,
            ...(input.itemIds ? { id: { in: input.itemIds } } : {}),
          },
          orderBy: [{ importId: 'asc' }, { sortOrder: 'asc' }],
        })
      ).filter(isPublishable);
      if (!rows.length) {
        throw rcError(
          RateCardErrorCode.NOT_PUBLISHABLE,
          'There is no service with a price and a duration to add yet.',
          HttpStatus.UNPROCESSABLE_ENTITY,
        );
      }
      const names = namesFor(rows);
      // Services read from the menu photo replace whatever was typed or imported by hand.
      if (!app.salonId) {
        await tx.salonOnboardingService.deleteMany({
          where: { applicationId, sourceType: 'MANUAL' },
        });
      }
      const done = app.salonId
        ? await this.addToSalon(tx, app.salonId, rows, names, statuses)
        : await this.addToApplication(tx, applicationId, rows, names, statuses);
      if (done.published || done.skippedExisting.length) {
        const current = await tx.salonOnboardingService.findMany({
          where: { applicationId },
          select: { id: true, serviceName: true },
        });
        const defaults = current.filter(isOnboardingDefaultService);
        if (defaults.length)
          await tx.salonOnboardingService.deleteMany({
            where: { id: { in: defaults.map((d) => d.id) } },
          });
      }
      const updated = await tx.salonOnboardingApplication.update({
        where: { id: applicationId },
        data: { version: { increment: 1 } },
      });
      await tx.salonOnboardingReview.create({
        data: {
          applicationId,
          reviewerId: user.id,
          decision: 'NOTE',
          comments: `${done.published} service(s) added from the menu photo`,
          details: {
            added: done.published,
            alreadyListed: done.skippedExisting.length,
          },
          applicationVersion: updated.version,
        },
      });
      return done;
    });
    return { ...result, overview: await this.overview(user, applicationId) };
  }

  private async addToSalon(
    tx: Prisma.TransactionClient,
    salonId: string,
    rows: DraftRow[],
    names: Map<string, string>,
    statuses: RateCardItemStatus[],
  ) {
    const existing = await tx.service.findMany({
      where: { salonId },
      select: { name: true },
    });
    const taken = new Set(existing.map((s) => normalizeServiceText(s.name)));
    const skippedExisting: string[] = [];
    let published = 0;
    for (const row of rows) {
      const name = names.get(row.id)!;
      const key = normalizeServiceText(name);
      if (taken.has(key)) {
        skippedExisting.push(name);
        continue;
      }
      taken.add(key);
      const service = await tx.service.create({
        data: serviceFromDraft(row, salonId, name),
        select: { id: true },
      });
      await markAdded(tx, row.id, statuses, {
        publishedServiceId: service.id,
        salonId,
      });
      published += 1;
    }
    return { published, skippedExisting };
  }

  private async addToApplication(
    tx: Prisma.TransactionClient,
    applicationId: string,
    rows: DraftRow[],
    names: Map<string, string>,
    statuses: RateCardItemStatus[],
  ) {
    const existing = await tx.salonOnboardingService.findMany({
      where: { applicationId },
      select: { normalizedKey: true, sortOrder: true },
    });
    const taken = new Set(existing.map((s) => s.normalizedKey));
    let sortOrder = existing.reduce((m, s) => Math.max(m, s.sortOrder), -1) + 1;
    const skippedExisting: string[] = [];
    let published = 0;
    for (const row of rows) {
      const name = names.get(row.id)!.slice(0, 120);
      const key = onboardingServiceKey(name, row.gender);
      if (taken.has(key)) {
        skippedExisting.push(name);
        continue;
      }
      taken.add(key);
      const note = row.priceKind === 'RANGE' ? priceNote(row) : null;
      await tx.salonOnboardingService.create({
        data: {
          applicationId,
          serviceName: name,
          normalizedKey: key,
          category: row.category,
          applicableGender: row.gender,
          basePrice: row.priceMin,
          // Approval adds "Price starts from" for STARTS_FROM rows itself.
          priceType: row.priceKind === 'STARTING_AT' ? 'STARTS_FROM' : 'FIXED',
          durationMinutes: row.durationMinutes,
          description: note,
          sourceType: 'AI_EXTRACTED',
          uncertainFields: [],
          // The reviewer checked the list; approval copies only confirmed services.
          confirmedByEmployee: true,
          sortOrder: sortOrder++,
        },
      });
      await markAdded(tx, row.id, statuses, {});
      published += 1;
    }
    return { published, skippedExisting };
  }
}

async function markAdded(
  tx: Prisma.TransactionClient,
  id: string,
  statuses: RateCardItemStatus[],
  target: { publishedServiceId?: string; salonId?: string },
): Promise<void> {
  const marked = await tx.rateCardDraftService.updateMany({
    where: { id, status: { in: statuses }, publishedServiceId: null },
    data: { status: 'PUBLISHED', publishedAt: new Date(), ...target },
  });
  if (!marked.count) throw new Error('Draft changed while it was being added');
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
      status: true,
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
