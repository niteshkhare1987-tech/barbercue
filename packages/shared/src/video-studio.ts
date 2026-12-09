import { z } from "zod";
import { Role } from "./enums";

/**
 * Admin AI Video Studio: platform admins turn a prompt plus a "situation" preset into a short
 * FastQue brand clip with Google's Gemini Omni 1.2 Flash. It is admin-only because every
 * generation is a paid API call. The backend adds the brand style and the content rules to
 * every prompt, writes down the estimated cost before calling Google, and refuses any job that
 * would go past the daily or monthly cap.
 */
export const VIDEO_STUDIO_PATHS = {
  /** admin/video-studio */
  root: "admin/video-studio",
  config: "config",
  jobs: "jobs",
  video: "video",
  publish: "publish",
} as const;

/** Who may open the studio and spend on generations. */
export const VIDEO_STUDIO_ROLES: readonly Role[] = [Role.PLATFORM_ADMIN, Role.CO_FOUNDER];

export function canUseVideoStudio(roles: readonly Role[]): boolean {
  return roles.some((r) => VIDEO_STUDIO_ROLES.includes(r));
}

export const VIDEO_STUDIO_MODEL = "gemini-omni-1.2-flash";

/**
 * Official Gemini API prices for gemini-omni-1.2-flash, paid tier, checked 2026-12-08:
 * video output costs $12.00 per 1M tokens, and input costs $1.50 per 1M tokens. The tokens
 * billed per second of video depend on the resolution (1080p is upscaled from 720p).
 */
export const VIDEO_STUDIO_PRICING = {
  outputUsdPerMillionTokens: 12,
  inputUsdPerMillionTokens: 1.5,
  tokensPerSecond: { "720p": 5792, "1080p": 8688 },
  /** Thinking tokens are billed too and are unknown in advance: estimates add 10%. */
  thinkingMargin: 1.1,
} as const;

export const VIDEO_STUDIO_RESOLUTIONS = ["720p", "1080p"] as const;
export type VideoStudioResolution = (typeof VIDEO_STUDIO_RESOLUTIONS)[number];

export const VIDEO_STUDIO_ASPECT_RATIOS = ["16:9", "9:16"] as const;
export type VideoStudioAspectRatio = (typeof VIDEO_STUDIO_ASPECT_RATIOS)[number];

export const VIDEO_STUDIO_MIN_SECONDS = 3;
export const VIDEO_STUDIO_MAX_SECONDS = 15;
export const VIDEO_STUDIO_PROMPT_MAX = 1200;

export const VIDEO_STUDIO_SITUATIONS = ["HAIRCUT", "STYLING", "BEAUTY", "AMBIENCE"] as const;
export type VideoStudioSituation = (typeof VIDEO_STUDIO_SITUATIONS)[number];

export const VIDEO_STUDIO_SITUATION_LABEL: Record<VideoStudioSituation, string> = {
  HAIRCUT: "Haircut",
  STYLING: "Hair styling",
  BEAUTY: "Beauty treatment",
  AMBIENCE: "Salon ambience",
};

/** Scene direction the backend adds for each situation. */
export const VIDEO_STUDIO_SITUATION_DIRECTION: Record<VideoStudioSituation, string> = {
  HAIRCUT:
    "Setting: a premium Indian barbershop at night. A skilled barber gives a precise haircut to a relaxed client in a black cape in a leather barber chair.",
  STYLING:
    "Setting: a premium Indian hair salon. A stylist blow-dries and styles a client's hair in front of a glowing round mirror with a gold rim.",
  BEAUTY:
    "Setting: a calm, luxurious Indian salon spa room. A beauty therapist gives a facial or head massage under candle-warm golden light.",
  AMBIENCE:
    "Setting: the interior of an elegant, premium Indian salon, with happy clients and professional staff at work.",
};

export const VIDEO_STUDIO_JOB_STATUSES = ["QUEUED", "RUNNING", "SUCCEEDED", "FAILED"] as const;
export type VideoStudioJobStatus = (typeof VIDEO_STUDIO_JOB_STATUSES)[number];

export const createVideoStudioJobSchema = z.object({
  prompt: z.string().trim().min(10).max(VIDEO_STUDIO_PROMPT_MAX),
  situation: z.enum(VIDEO_STUDIO_SITUATIONS),
  aspectRatio: z.enum(VIDEO_STUDIO_ASPECT_RATIOS),
  durationSeconds: z.number().int().min(VIDEO_STUDIO_MIN_SECONDS).max(VIDEO_STUDIO_MAX_SECONDS),
  resolution: z.enum(VIDEO_STUDIO_RESOLUTIONS),
  /** The cost the admin saw and agreed to. The server recomputes it and refuses a mismatch. */
  confirmedEstimateUsd: z.number().nonnegative(),
});
export type CreateVideoStudioJobInput = z.infer<typeof createVideoStudioJobSchema>;

/** Estimated US$ for one clip, rounded up to the cent. */
export function estimateVideoStudioCostUsd(resolution: VideoStudioResolution, seconds: number): number {
  const p = VIDEO_STUDIO_PRICING;
  const usd = ((seconds * p.tokensPerSecond[resolution] * p.outputUsdPerMillionTokens) / 1e6) * p.thinkingMargin;
  // The prompt is at most ~400 input tokens, so allow one cent for input.
  return Math.ceil(usd * 100) / 100 + 0.01;
}

/** Actual US$ from the token counts Google returns. Thinking tokens are priced at the video rate. */
export function actualVideoStudioCostUsd(usage: {
  inputTokens: number;
  outputTokens: number;
  thoughtTokens: number;
}): number {
  const p = VIDEO_STUDIO_PRICING;
  return (
    ((usage.outputTokens + usage.thoughtTokens) * p.outputUsdPerMillionTokens +
      usage.inputTokens * p.inputUsdPerMillionTokens) /
    1e6
  );
}

export interface VideoStudioJobDto {
  id: string;
  createdById: string;
  createdByName: string | null;
  prompt: string;
  situation: VideoStudioSituation;
  aspectRatio: VideoStudioAspectRatio;
  durationSeconds: number;
  resolution: VideoStudioResolution;
  status: VideoStudioJobStatus;
  estimatedCostUsd: number;
  /** From Google's token counts; null until the job succeeds. */
  actualCostUsd: number | null;
  errorMessage: string | null;
  hasVideo: boolean;
  publicUrl: string | null;
  publishedAt: string | null;
  createdAt: string;
  startedAt: string | null;
  finishedAt: string | null;
}

export interface VideoStudioConfigDto {
  /** False when the studio is switched off or no Gemini key is set. */
  enabled: boolean;
  model: string;
  dailyCapUsd: number;
  monthlyCapUsd: number;
  /** Estimated spend so far that counts against the caps (jobs that did not fail). */
  spentTodayByMeUsd: number;
  spentThisMonthUsd: number;
}
