import {
  HttpStatus,
  Inject,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { Interval } from '@nestjs/schedule';
import {
  VIDEO_STUDIO_MODEL,
  VideoStudioErrorCode,
  actualVideoStudioCostUsd,
  estimateVideoStudioCostUsd,
  type CreateVideoStudioJobInput,
  type VideoStudioAspectRatio,
  type VideoStudioConfigDto,
  type VideoStudioJobDto,
  type VideoStudioJobStatus,
  type VideoStudioResolution,
  type VideoStudioSituation,
} from '@barbercue/shared';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import { ObjectStorageService } from '../storage/object-storage.service';
import { AppException } from '../common/exceptions/app.exception';
import { IdleGate } from '../common/idle-gate/idle-gate';
import {
  VIDEO_GENERATION_PROVIDER,
  VideoGenerationError,
  type VideoGenerationProvider,
} from './video-generation-provider';
import {
  checkVideoStudioPrompt,
  composeVideoStudioPrompt,
} from './video-studio-prompt';

/** Spend limits, read from env. Only a positive number counts; anything else uses the default. */
export function videoStudioLimits(env: NodeJS.ProcessEnv = process.env) {
  const num = (v: string | undefined, fallback: number) => {
    const n = Number(v);
    return Number.isFinite(n) && n > 0 ? n : fallback;
  };
  return {
    dailyCapUsd: num(env.VIDEO_STUDIO_DAILY_CAP_USD, 5),
    monthlyCapUsd: num(env.VIDEO_STUDIO_MONTHLY_CAP_USD, 25),
    maxActiveJobs: Math.floor(num(env.VIDEO_STUDIO_MAX_ACTIVE_JOBS, 2)),
  };
}

const IST_OFFSET_MS = 5.5 * 60 * 60 * 1000;

/** Start of today and of this month, in India time, as UTC instants. */
export function istWindowStarts(now: Date): {
  dayStart: Date;
  monthStart: Date;
} {
  const ist = new Date(now.getTime() + IST_OFFSET_MS);
  const day = Date.UTC(
    ist.getUTCFullYear(),
    ist.getUTCMonth(),
    ist.getUTCDate(),
  );
  const month = Date.UTC(ist.getUTCFullYear(), ist.getUTCMonth(), 1);
  return {
    dayStart: new Date(day - IST_OFFSET_MS),
    monthStart: new Date(month - IST_OFFSET_MS),
  };
}

/** A RUNNING job older than this is assumed lost (for example, the server restarted mid-call). */
const RUNNING_TIMEOUT_MS = 15 * 60 * 1000;

type JobRow = {
  id: string;
  createdById: string;
  prompt: string;
  situation: string;
  aspectRatio: string;
  durationSeconds: number;
  resolution: string;
  status: string;
  estimatedCostUsd: unknown;
  actualCostUsd: unknown;
  videoKey: string | null;
  publicUrl: string | null;
  errorMessage: string | null;
  createdAt: Date;
  startedAt: Date | null;
  finishedAt: Date | null;
  publishedAt: Date | null;
  createdBy?: { email: string | null } | null;
};

/**
 * What a job counts against the caps. Use the actual cost when Google reported one. Otherwise,
 * use the estimate, except for a job that FAILED with no reported usage: Google doesn't charge
 * when no video is produced.
 */
export function chargeableUsd(
  job: Pick<JobRow, 'status' | 'estimatedCostUsd' | 'actualCostUsd'>,
): number {
  if (job.actualCostUsd !== null && job.actualCostUsd !== undefined)
    return Number(job.actualCostUsd);
  if (job.status === 'FAILED') return 0;
  return Number(job.estimatedCostUsd);
}

@Injectable()
export class VideoStudioService implements OnModuleDestroy {
  private readonly logger = new Logger(VideoStudioService.name);
  private readonly running = new Set<string>();
  private destroyed = false;
  private readonly gate = new IdleGate();

  constructor(
    private readonly prisma: PrismaService,
    private readonly privateStorage: PrivateObjectStorageService,
    private readonly publicStorage: ObjectStorageService,
    @Inject(VIDEO_GENERATION_PROVIDER)
    private readonly provider: VideoGenerationProvider,
  ) {}

  onModuleDestroy() {
    this.destroyed = true;
  }

  private requireEnabled() {
    if (!this.provider.configured) {
      throw new AppException(
        VideoStudioErrorCode.NOT_CONFIGURED,
        'The video studio is not switched on. Set VIDEO_STUDIO_ENABLED="true" and GEMINI_API_KEY on the backend.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    }
  }

  async config(
    userId: string,
    now = new Date(),
  ): Promise<VideoStudioConfigDto> {
    const limits = videoStudioLimits();
    const spend = await this.spend(userId, now);
    return {
      enabled: this.provider.configured,
      model: VIDEO_STUDIO_MODEL,
      dailyCapUsd: limits.dailyCapUsd,
      monthlyCapUsd: limits.monthlyCapUsd,
      spentTodayByMeUsd: round4(spend.today),
      spentThisMonthUsd: round4(spend.month),
    };
  }

  private async spend(
    userId: string,
    now: Date,
    tx: Pick<PrismaService, 'videoStudioJob'> = this.prisma,
  ) {
    const { dayStart, monthStart } = istWindowStarts(now);
    const rows = await tx.videoStudioJob.findMany({
      where: { createdAt: { gte: monthStart } },
      select: {
        createdById: true,
        createdAt: true,
        status: true,
        estimatedCostUsd: true,
        actualCostUsd: true,
      },
    });
    let month = 0;
    let today = 0;
    for (const r of rows) {
      const usd = chargeableUsd(r);
      month += usd;
      if (r.createdById === userId && r.createdAt >= dayStart) today += usd;
    }
    return { today, month };
  }

  async create(
    userId: string,
    input: CreateVideoStudioJobInput,
    now = new Date(),
  ): Promise<VideoStudioJobDto> {
    this.requireEnabled();

    const check = checkVideoStudioPrompt(input.prompt);
    if (!check.ok) {
      throw new AppException(
        VideoStudioErrorCode.PROMPT_REJECTED,
        check.reason,
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    }

    const estimate = estimateVideoStudioCostUsd(
      input.resolution,
      input.durationSeconds,
    );
    if (Math.abs(estimate - input.confirmedEstimateUsd) > 0.005) {
      throw new AppException(
        VideoStudioErrorCode.ESTIMATE_MISMATCH,
        `The cost estimate is now US$${estimate.toFixed(2)}. Check it and confirm again.`,
        HttpStatus.CONFLICT,
        { estimateUsd: estimate },
      );
    }

    const limits = videoStudioLimits();
    const job = await this.prisma.$transaction(async (tx) => {
      // Serialise cap checks so two admins can't both squeeze under the cap at the same moment.
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('video_studio_budget'))`;

      const active = await tx.videoStudioJob.count({
        where: { status: { in: ['QUEUED', 'RUNNING'] } },
      });
      if (active >= limits.maxActiveJobs) {
        throw new AppException(
          VideoStudioErrorCode.BUSY,
          `${active} video${active === 1 ? ' is' : 's are'} already being made. Wait for one to finish.`,
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }

      const spend = await this.spend(userId, now, tx);
      if (spend.today + estimate > limits.dailyCapUsd + 1e-9) {
        throw new AppException(
          VideoStudioErrorCode.DAILY_CAP_REACHED,
          `This would take your spend today to US$${(spend.today + estimate).toFixed(2)}, over your daily cap of US$${limits.dailyCapUsd.toFixed(2)}.`,
          HttpStatus.PAYMENT_REQUIRED,
        );
      }
      if (spend.month + estimate > limits.monthlyCapUsd + 1e-9) {
        throw new AppException(
          VideoStudioErrorCode.MONTHLY_CAP_REACHED,
          `This would take FastQue's video spend this month to US$${(spend.month + estimate).toFixed(2)}, over the monthly cap of US$${limits.monthlyCapUsd.toFixed(2)}.`,
          HttpStatus.PAYMENT_REQUIRED,
        );
      }

      return tx.videoStudioJob.create({
        data: {
          createdById: userId,
          prompt: input.prompt.trim(),
          situation: input.situation,
          aspectRatio: input.aspectRatio,
          durationSeconds: input.durationSeconds,
          resolution: input.resolution,
          model: VIDEO_STUDIO_MODEL,
          status: 'QUEUED',
          estimatedCostUsd: estimate,
        },
        include: { createdBy: { select: { email: true } } },
      });
    });

    this.gate.arm();
    // Run it now, in the background. The HTTP request returns straight away, and the admin page polls.
    setImmediate(() => void this.run(job.id));
    return toDto(job as JobRow);
  }

  /** Claim a QUEUED job and generate it. Safe to call twice, because only one caller can claim. */
  async run(jobId: string): Promise<void> {
    if (this.running.has(jobId) || this.destroyed) return;
    this.running.add(jobId);
    try {
      const claimed = await this.prisma.videoStudioJob.updateMany({
        where: { id: jobId, status: 'QUEUED' },
        data: { status: 'RUNNING', startedAt: new Date() },
      });
      if (claimed.count === 0) return;
      const job = await this.prisma.videoStudioJob.findUniqueOrThrow({
        where: { id: jobId },
      });

      let result;
      try {
        result = await this.provider.generate({
          prompt: composeVideoStudioPrompt(
            job.situation as VideoStudioSituation,
            job.prompt,
          ),
          durationSeconds: job.durationSeconds,
          aspectRatio: job.aspectRatio as VideoStudioAspectRatio,
          resolution: job.resolution as VideoStudioResolution,
        });
      } catch (err) {
        if (err instanceof VideoGenerationError) {
          await this.fail(jobId, err.message);
        } else {
          // Not a Google error the provider recognised: keep the type in the log so it can be traced.
          const name = err instanceof Error ? err.name : typeof err;
          this.logger.error(
            `Video studio job ${jobId} failed with an unexpected ${name}.`,
          );
          await this.fail(
            jobId,
            `The video could not be generated (unexpected ${name}).`,
          );
        }
        return;
      }

      const usage = result.usage;
      const actual = usage ? round4(actualVideoStudioCostUsd(usage)) : null;
      const videoKey = `video-studio/${jobId}.mp4`;
      try {
        await this.privateStorage.put(videoKey, result.video, 'video/mp4');
      } catch {
        // Google has charged for this video, so keep the cost on the row even though it failed.
        await this.prisma.videoStudioJob.update({
          where: { id: jobId },
          data: {
            status: 'FAILED',
            finishedAt: new Date(),
            errorMessage:
              'The video was made but could not be saved (private storage error).',
            actualCostUsd: actual ?? Number(job.estimatedCostUsd),
            inputTokens: usage?.inputTokens,
            outputTokens: usage?.outputTokens,
            thoughtTokens: usage?.thoughtTokens,
          },
        });
        return;
      }

      await this.prisma.videoStudioJob.update({
        where: { id: jobId },
        data: {
          status: 'SUCCEEDED',
          finishedAt: new Date(),
          videoKey,
          videoBytes: result.video.length,
          actualCostUsd: actual,
          inputTokens: usage?.inputTokens,
          outputTokens: usage?.outputTokens,
          thoughtTokens: usage?.thoughtTokens,
        },
      });
    } catch (err) {
      this.logger.error(
        `Video studio job ${jobId} crashed: ${(err as Error)?.message ?? err}`,
      );
      await this.fail(jobId, 'The video could not be generated.').catch(
        () => undefined,
      );
    } finally {
      this.running.delete(jobId);
    }
  }

  private async fail(jobId: string, message: string) {
    await this.prisma.videoStudioJob.updateMany({
      where: { id: jobId, status: { in: ['QUEUED', 'RUNNING'] } },
      data: {
        status: 'FAILED',
        finishedAt: new Date(),
        errorMessage: message.slice(0, 300),
      },
    });
  }

  /** Every minute while a job is queued or running; otherwise no query at all (see IdleGate). */
  @Interval(60_000)
  async tick(): Promise<void> {
    if (!this.provider.configured || this.destroyed) return;
    await this.gate.run(() => this.sweep());
  }

  /**
   * Recovery after a restart: start queued jobs that nobody is running, and mark RUNNING jobs
   * that have gone quiet as failed. A timed-out job keeps its estimate against the caps,
   * because Google may have charged for it. Returns when to look again: null when no job is left.
   */
  async sweep(now = new Date()): Promise<Date | null> {
    if (!this.provider.configured || this.destroyed) return null;
    const stale = new Date(now.getTime() - RUNNING_TIMEOUT_MS);
    const lost = await this.prisma.videoStudioJob.findMany({
      where: { status: 'RUNNING', startedAt: { lt: stale } },
      select: { id: true, estimatedCostUsd: true },
    });
    for (const job of lost) {
      if (this.running.has(job.id)) continue;
      await this.prisma.videoStudioJob.updateMany({
        where: { id: job.id, status: 'RUNNING' },
        data: {
          status: 'FAILED',
          finishedAt: now,
          actualCostUsd: job.estimatedCostUsd,
          errorMessage:
            'Timed out. Google may still have charged for it, so the estimate is kept against the caps.',
        },
      });
    }
    const queued = await this.prisma.videoStudioJob.findMany({
      where: {
        status: 'QUEUED',
        createdAt: { lt: new Date(now.getTime() - 10_000) },
      },
      orderBy: { createdAt: 'asc' },
      select: { id: true },
      take: videoStudioLimits().maxActiveJobs,
    });
    for (const { id } of queued) void this.run(id);
    const active = await this.prisma.videoStudioJob.count({
      where: { status: { in: ['QUEUED', 'RUNNING'] } },
    });
    return active ? now : null;
  }

  async list(): Promise<VideoStudioJobDto[]> {
    const rows = await this.prisma.videoStudioJob.findMany({
      orderBy: { createdAt: 'desc' },
      take: 50,
      include: { createdBy: { select: { email: true } } },
    });
    return rows.map((r) => toDto(r as JobRow));
  }

  async get(id: string): Promise<VideoStudioJobDto> {
    return toDto(await this.find(id));
  }

  private async find(id: string): Promise<JobRow> {
    const row = await this.prisma.videoStudioJob.findUnique({
      where: { id },
      include: { createdBy: { select: { email: true } } },
    });
    if (!row)
      throw new AppException(
        VideoStudioErrorCode.JOB_NOT_FOUND,
        'That video job does not exist.',
        HttpStatus.NOT_FOUND,
      );
    return row as JobRow;
  }

  async video(id: string): Promise<Buffer> {
    const job = await this.find(id);
    const bytes =
      job.status === 'SUCCEEDED' && job.videoKey
        ? await this.privateStorage.get(job.videoKey)
        : null;
    if (!bytes) {
      throw new AppException(
        VideoStudioErrorCode.VIDEO_NOT_READY,
        'This video is not ready.',
        HttpStatus.CONFLICT,
      );
    }
    return bytes;
  }

  /** Copy an approved video to public storage, so pages such as the landing hero can use its URL. */
  async publish(id: string): Promise<VideoStudioJobDto> {
    const job = await this.find(id);
    if (job.publicUrl) return toDto(job);
    const bytes = await this.video(id);
    let url: string;
    try {
      url = await this.publicStorage.putPublicObject(
        `video-studio/${id}.mp4`,
        bytes,
        'video/mp4',
      );
    } catch {
      throw new AppException(
        VideoStudioErrorCode.PUBLISH_FAILED,
        'The video could not be published because public storage is not available.',
        HttpStatus.BAD_GATEWAY,
      );
    }
    const updated = await this.prisma.videoStudioJob.update({
      where: { id },
      data: { publicUrl: url, publishedAt: new Date() },
      include: { createdBy: { select: { email: true } } },
    });
    return toDto(updated as JobRow);
  }
}

function round4(n: number) {
  return Math.round(n * 10_000) / 10_000;
}

export function toDto(r: JobRow): VideoStudioJobDto {
  return {
    id: r.id,
    createdById: r.createdById,
    createdByName: r.createdBy?.email ?? null,
    prompt: r.prompt,
    situation: r.situation as VideoStudioSituation,
    aspectRatio: r.aspectRatio as VideoStudioAspectRatio,
    durationSeconds: r.durationSeconds,
    resolution: r.resolution as VideoStudioResolution,
    status: r.status as VideoStudioJobStatus,
    estimatedCostUsd: Number(r.estimatedCostUsd),
    actualCostUsd:
      r.actualCostUsd === null || r.actualCostUsd === undefined
        ? null
        : Number(r.actualCostUsd),
    errorMessage: r.errorMessage,
    hasVideo: r.status === 'SUCCEEDED' && !!r.videoKey,
    publicUrl: r.publicUrl,
    publishedAt: r.publishedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
    startedAt: r.startedAt?.toISOString() ?? null,
    finishedAt: r.finishedAt?.toISOString() ?? null,
  };
}
