import {
  estimateVideoStudioCostUsd,
  VideoStudioErrorCode,
} from '@barbercue/shared';
import type { PrismaService } from '../prisma/prisma.service';
import {
  PrivateObjectStorageService,
  type PrivateStorageDriver,
} from '../storage/private-object-storage.service';
import type { ObjectStorageService } from '../storage/object-storage.service';
import { AppException } from '../common/exceptions/app.exception';
import {
  chargeableUsd,
  istWindowStarts,
  VideoStudioService,
} from './video-studio.service';
import {
  VideoGenerationError,
  type VideoGenerationProvider,
} from './video-generation-provider';

type Row = Record<string, any>;

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([k, cond]) => {
    const v = row[k];
    if (cond && typeof cond === 'object' && !(cond instanceof Date)) {
      if ('in' in cond) return cond.in.includes(v);
      if ('gte' in cond) return v >= cond.gte;
      if ('lt' in cond) return v !== null && v < cond.lt;
    }
    return v === cond;
  });
}

function fakePrisma(rows: Row[] = []) {
  let n = 0;
  const withUser = (r: Row) => ({
    ...r,
    createdBy: { email: 'admin@example.test' },
  });
  const videoStudioJob = {
    findMany: jest.fn(async ({ where }: Row = {}) =>
      rows.filter((r) => matches(r, where)).map(withUser),
    ),
    count: jest.fn(
      async ({ where }: Row) => rows.filter((r) => matches(r, where)).length,
    ),
    create: jest.fn(async ({ data }: Row) => {
      const row = {
        id: `00000000-0000-4000-8000-00000000000${++n}`,
        actualCostUsd: null,
        videoKey: null,
        publicUrl: null,
        errorMessage: null,
        createdAt: new Date(),
        startedAt: null,
        finishedAt: null,
        publishedAt: null,
        ...data,
      };
      rows.push(row);
      return withUser(row);
    }),
    updateMany: jest.fn(async ({ where, data }: Row) => {
      const hit = rows.filter((r) => matches(r, where));
      hit.forEach((r) => Object.assign(r, data));
      return { count: hit.length };
    }),
    update: jest.fn(async ({ where, data }: Row) => {
      const r = rows.find((x) => x.id === where.id)!;
      Object.assign(r, data);
      return withUser(r);
    }),
    findUnique: jest.fn(async ({ where }: Row) => {
      const r = rows.find((x) => x.id === where.id);
      return r ? withUser(r) : null;
    }),
    findUniqueOrThrow: jest.fn(async ({ where }: Row) =>
      withUser(rows.find((x) => x.id === where.id)!),
    ),
  };
  const prisma: Row = { videoStudioJob, $executeRaw: jest.fn(async () => 0) };
  prisma.$transaction = jest.fn(async (cb: (tx: unknown) => unknown) =>
    cb(prisma),
  );
  return { prisma: prisma as unknown as PrismaService, rows };
}

function memoryDriver(): PrivateStorageDriver & { files: Map<string, Buffer> } {
  const files = new Map<string, Buffer>();
  return {
    files,
    put: async (k, b) => void files.set(k, b),
    get: async (k) => files.get(k) ?? null,
    delete: async (k) => void files.delete(k),
  };
}

function provider(
  over: Partial<VideoGenerationProvider> = {},
): VideoGenerationProvider {
  return {
    configured: true,
    generate: jest.fn(async () => ({
      video: Buffer.from('mp4-bytes'),
      mimeType: 'video/mp4',
      usage: { inputTokens: 234, outputTokens: 52128, thoughtTokens: 1197 },
    })),
    ...over,
  };
}

const publicStorage = {
  putPublicObject: jest.fn(
    async (key: string) => `https://cdn.example.test/${key}`,
  ),
} as unknown as ObjectStorageService;

const input = (over: Row = {}) => {
  const resolution = over.resolution ?? '1080p';
  const durationSeconds = over.durationSeconds ?? 6;
  return {
    prompt: 'A barber gives a precise fade to a smiling client.',
    situation: 'HAIRCUT' as const,
    aspectRatio: '16:9' as const,
    durationSeconds,
    resolution,
    confirmedEstimateUsd: estimateVideoStudioCostUsd(
      resolution,
      durationSeconds,
    ),
    ...over,
  };
};

async function code(p: Promise<unknown>): Promise<string> {
  try {
    await p;
  } catch (e) {
    return (e as AppException).code;
  }
  return 'NO_ERROR';
}

describe('VideoStudioService', () => {
  const OLD_ENV = process.env;
  beforeEach(() => {
    process.env = {
      ...OLD_ENV,
      VIDEO_STUDIO_DAILY_CAP_USD: '2',
      VIDEO_STUDIO_MONTHLY_CAP_USD: '3',
      VIDEO_STUDIO_MAX_ACTIVE_JOBS: '2',
    };
    jest.spyOn(global, 'setImmediate').mockImplementation((() => 0) as never);
  });
  afterEach(() => {
    process.env = OLD_ENV;
    jest.restoreAllMocks();
  });

  function build(rows: Row[] = [], prov = provider()) {
    const { prisma } = fakePrisma(rows);
    const driver = memoryDriver();
    const service = new VideoStudioService(
      prisma,
      PrivateObjectStorageService.withDriver(driver),
      publicStorage,
      prov,
    );
    return { service, prisma, rows, driver, prov };
  }

  it('estimates 6 s at 1080p at about US$0.70 (tokens x $12/1M + 10% + 1 cent)', () => {
    expect(estimateVideoStudioCostUsd('1080p', 6)).toBeCloseTo(0.7, 2);
    expect(estimateVideoStudioCostUsd('720p', 10)).toBeCloseTo(0.78, 2);
  });

  it('refuses when the studio is not configured, before checking anything else', async () => {
    const { service, rows } = build([], provider({ configured: false }));
    expect(await code(service.create('u1', input()))).toBe(
      VideoStudioErrorCode.NOT_CONFIGURED,
    );
    expect(rows).toHaveLength(0);
  });

  it('rejects prompts about real people or minors without creating a job', async () => {
    const { service, rows } = build();
    expect(
      await code(
        service.create(
          'u1',
          input({ prompt: 'A famous Bollywood actor getting a haircut' }),
        ),
      ),
    ).toBe(VideoStudioErrorCode.PROMPT_REJECTED);
    expect(
      await code(
        service.create(
          'u1',
          input({ prompt: 'A 10 year old boy getting his first haircut' }),
        ),
      ),
    ).toBe(VideoStudioErrorCode.PROMPT_REJECTED);
    expect(rows).toHaveLength(0);
  });

  it('refuses a stale estimate the admin did not agree to', async () => {
    const { service } = build();
    expect(
      await code(service.create('u1', input({ confirmedEstimateUsd: 0.1 }))),
    ).toBe(VideoStudioErrorCode.ESTIMATE_MISMATCH);
  });

  it('queues a job with the estimate stored, and takes the budget lock', async () => {
    const { service, rows, prisma } = build();
    const dto = await service.create('u1', input());
    expect(dto.status).toBe('QUEUED');
    expect(rows[0].estimatedCostUsd).toBeCloseTo(0.7, 2);
    expect((prisma as any).$executeRaw).toHaveBeenCalled();
  });

  it('enforces the per-user daily cap', async () => {
    const now = new Date();
    const { service } = build([
      {
        id: 'a',
        createdById: 'u1',
        status: 'SUCCEEDED',
        estimatedCostUsd: 0.7,
        actualCostUsd: 1.5,
        createdAt: now,
      },
    ]);
    expect(await code(service.create('u1', input(), now))).toBe(
      VideoStudioErrorCode.DAILY_CAP_REACHED,
    );
    // Another admin still has their own daily allowance.
    expect(await code(service.create('u2', input(), now))).toBe('NO_ERROR');
  });

  it('enforces the global monthly cap across admins', async () => {
    const now = new Date();
    const { service } = build([
      {
        id: 'a',
        createdById: 'u2',
        status: 'SUCCEEDED',
        estimatedCostUsd: 1,
        actualCostUsd: 1.4,
        createdAt: now,
      },
      {
        id: 'b',
        createdById: 'u3',
        status: 'SUCCEEDED',
        estimatedCostUsd: 1,
        actualCostUsd: 1.4,
        createdAt: now,
      },
    ]);
    expect(await code(service.create('u1', input(), now))).toBe(
      VideoStudioErrorCode.MONTHLY_CAP_REACHED,
    );
  });

  it('does not count failed, uncharged jobs against the caps', async () => {
    const now = new Date();
    const failed = {
      createdById: 'u1',
      status: 'FAILED',
      estimatedCostUsd: 0.7,
      actualCostUsd: null,
      createdAt: now,
    };
    const { service } = build([
      { id: 'a', ...failed },
      { id: 'b', ...failed },
      { id: 'c', ...failed },
    ]);
    expect(await code(service.create('u1', input(), now))).toBe('NO_ERROR');
    expect(chargeableUsd(failed)).toBe(0);
    expect(chargeableUsd({ ...failed, actualCostUsd: 0.64 })).toBe(0.64);
  });

  it('refuses when too many jobs are already queued or running', async () => {
    const now = new Date();
    const busy = {
      createdById: 'u9',
      estimatedCostUsd: 0,
      actualCostUsd: null,
      createdAt: now,
    };
    const { service } = build([
      { id: 'a', status: 'RUNNING', ...busy },
      { id: 'b', status: 'QUEUED', ...busy },
    ]);
    expect(await code(service.create('u1', input(), now))).toBe(
      VideoStudioErrorCode.BUSY,
    );
  });

  it('runs a job: sends the brand-styled prompt, stores the video, records actual cost from usage', async () => {
    const { service, rows, driver, prov } = build();
    const job = await service.create('u1', input());
    await service.run(job.id);
    const sent = (prov.generate as jest.Mock).mock.calls[0][0];
    expect(sent.prompt).toContain('#f2295c');
    expect(sent.prompt).toContain('No text');
    expect(sent.prompt).toContain('precise fade');
    expect(sent).toMatchObject({
      durationSeconds: 6,
      aspectRatio: '16:9',
      resolution: '1080p',
    });
    expect(rows[0].status).toBe('SUCCEEDED');
    expect(rows[0].actualCostUsd).toBeCloseTo(0.6399, 3);
    expect(driver.files.get(`video-studio/${job.id}.mp4`)?.toString()).toBe(
      'mp4-bytes',
    );
    expect((await service.video(job.id)).toString()).toBe('mp4-bytes');
  });

  it('runs a job only once even if two callers start it', async () => {
    const { service, prov } = build();
    const job = await service.create('u1', input());
    await Promise.all([service.run(job.id), service.run(job.id)]);
    expect(prov.generate).toHaveBeenCalledTimes(1);
  });

  it('marks a job FAILED with a safe message when Google refuses it', async () => {
    const prov = provider({
      generate: jest.fn(async () => {
        throw new VideoGenerationError(
          'Google rate limit or quota reached. Try again later.',
          429,
        );
      }),
    });
    const { service, rows } = build([], prov);
    const job = await service.create('u1', input());
    await service.run(job.id);
    expect(rows[0]).toMatchObject({
      status: 'FAILED',
      errorMessage: 'Google rate limit or quota reached. Try again later.',
    });
    expect(chargeableUsd(rows[0] as never)).toBe(0);
  });

  it('names the error type when the provider throws something unexpected', async () => {
    const prov = provider({
      generate: jest.fn(async () => {
        throw new RangeError('boom');
      }),
    });
    const { service, rows } = build([], prov);
    const job = await service.create('u1', input());
    await service.run(job.id);
    expect(rows[0]).toMatchObject({
      status: 'FAILED',
      errorMessage: 'The video could not be generated (unexpected RangeError).',
    });
  });

  it('keeps the cost on the row when Google charged but storage failed', async () => {
    const { prisma, rows } = fakePrisma();
    const broken = PrivateObjectStorageService.withDriver({
      put: async () => {
        throw new Error('disk full');
      },
      get: async () => null,
      delete: async () => undefined,
    });
    const service = new VideoStudioService(
      prisma,
      broken,
      publicStorage,
      provider(),
    );
    const job = await service.create('u1', input());
    await service.run(job.id);
    expect(rows[0].status).toBe('FAILED');
    expect(chargeableUsd(rows[0] as never)).toBeGreaterThan(0.6);
  });

  it('sweep times out lost RUNNING jobs and keeps their estimate against the caps', async () => {
    const now = new Date();
    const { service, rows } = build([
      {
        id: 'lost',
        createdById: 'u1',
        status: 'RUNNING',
        estimatedCostUsd: 0.7,
        actualCostUsd: null,
        createdAt: new Date(now.getTime() - 3_600_000),
        startedAt: new Date(now.getTime() - 3_600_000),
      },
    ]);
    await service.sweep(now);
    expect(rows[0].status).toBe('FAILED');
    expect(chargeableUsd(rows[0] as never)).toBe(0.7);
  });

  it('the timer watches an open job every minute and makes no query afterwards', async () => {
    const start = Date.UTC(2100, 0, 1);
    jest.useFakeTimers({ now: start });
    try {
      const { service, prisma, rows } = build();
      const jobs = prisma.videoStudioJob as unknown as Record<
        string,
        jest.Mock
      >;
      const queries = () =>
        jobs.findMany.mock.calls.length + jobs.count.mock.calls.length;
      /** The minutes in which the timer asked the database something. */
      const run = async (from: number, to: number) => {
        const asked: number[] = [];
        for (let m = from; m <= to; m++) {
          jest.setSystemTime(start + m * 60_000);
          const before = queries();
          await service.tick();
          if (queries() > before) asked.push(m);
        }
        return asked;
      };
      await run(0, 10);
      expect(await run(11, 30)).toEqual([]);

      await service.create('u1', input());
      // A restart loses the run: the job stays RUNNING until the timer gives up on it.
      Object.assign(rows[0], { status: 'RUNNING', startedAt: new Date() });
      const watched = await run(31, 120);
      expect(rows[0].status).toBe('FAILED');
      const minutes = (rows[0].finishedAt.getTime() - start) / 60_000 - 30;
      expect(watched).toEqual(
        Array.from({ length: minutes }, (_, i) => 31 + i),
      );
    } finally {
      jest.useRealTimers();
    }
  });

  it('publish copies a finished video to public storage once', async () => {
    const { service } = build();
    const job = await service.create('u1', input());
    await service.run(job.id);
    const out = await service.publish(job.id);
    expect(out.publicUrl).toBe(
      `https://cdn.example.test/video-studio/${job.id}.mp4`,
    );
    await service.publish(job.id);
    expect(publicStorage.putPublicObject).toHaveBeenCalledTimes(1);
  });

  it('will not serve or publish a video that is not ready', async () => {
    const { service } = build();
    const job = await service.create('u1', input());
    expect(await code(service.video(job.id))).toBe(
      VideoStudioErrorCode.VIDEO_NOT_READY,
    );
    expect(
      await code(service.get('00000000-0000-4000-8000-999999999999')),
    ).toBe(VideoStudioErrorCode.JOB_NOT_FOUND);
  });

  it('uses India-time day and month windows', () => {
    // 2026-12-09 01:00 IST is 2026-12-08 19:30 UTC.
    const { dayStart, monthStart } = istWindowStarts(
      new Date('2026-12-08T19:30:00Z'),
    );
    expect(dayStart.toISOString()).toBe('2026-12-08T18:30:00.000Z');
    expect(monthStart.toISOString()).toBe('2026-11-30T18:30:00.000Z');
  });
});
