import { HttpStatus, Logger } from '@nestjs/common';
import { GoogleGenAI, ApiError as GeminiApiError } from '@google/genai';
import {
  VIDEO_STUDIO_MODEL,
  VideoStudioErrorCode,
  type VideoStudioAspectRatio,
  type VideoStudioResolution,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';

export const VIDEO_GENERATION_PROVIDER = Symbol('VIDEO_GENERATION_PROVIDER');

export interface VideoGenerationRequest {
  prompt: string;
  durationSeconds: number;
  aspectRatio: VideoStudioAspectRatio;
  resolution: VideoStudioResolution;
}

export interface VideoGenerationResult {
  video: Buffer;
  mimeType: string;
  usage: {
    inputTokens: number;
    outputTokens: number;
    thoughtTokens: number;
  } | null;
}

export interface VideoGenerationProvider {
  readonly configured: boolean;
  generate(req: VideoGenerationRequest): Promise<VideoGenerationResult>;
}

/** A provider error that is safe to show in the admin UI (status and a short reason only). */
export class VideoGenerationError extends Error {
  constructor(
    message: string,
    readonly status?: number,
  ) {
    super(message);
  }
}

/** Used when the studio is switched off or GEMINI_API_KEY is unset. It never returns a fake video. */
export class UnconfiguredVideoProvider implements VideoGenerationProvider {
  readonly configured = false;
  async generate(): Promise<VideoGenerationResult> {
    throw new AppException(
      VideoStudioErrorCode.NOT_CONFIGURED,
      'The video studio is not switched on. Set VIDEO_STUDIO_ENABLED="true" and GEMINI_API_KEY on the backend.',
      HttpStatus.SERVICE_UNAVAILABLE,
    );
  }
}

/** The subset of the @google/genai client this provider uses, so specs can pass a fake. */
export interface GenAiLike {
  interactions: { create(params: Record<string, unknown>): Promise<unknown> };
  files: { get(params: { name: string }): Promise<{ state?: string }> };
}

type Fetcher = (
  url: string,
  init: { headers: Record<string, string> },
) => Promise<{
  ok: boolean;
  status: number;
  arrayBuffer(): Promise<ArrayBuffer>;
}>;

interface InteractionVideo {
  type?: string;
  data?: string;
  uri?: string;
  mime_type?: string;
}

/**
 * Gemini Omni 1.2 Flash through the Interactions API of the official Google Gen AI SDK. Above
 * 720p, Google's docs say to deliver by URI, so the provider polls the file until it is ACTIVE
 * and then downloads it. The key goes in a header, never in a URL or a log.
 */
export class GeminiOmniVideoProvider implements VideoGenerationProvider {
  readonly configured = true;
  private readonly logger = new Logger(GeminiOmniVideoProvider.name);

  constructor(
    private readonly apiKey: string,
    private readonly client: GenAiLike = new GoogleGenAI({
      apiKey,
    }) as unknown as GenAiLike,
    private readonly fetcher: Fetcher = (url, init) => fetch(url, init),
    private readonly pollMs = 5000,
  ) {}

  async generate(req: VideoGenerationRequest): Promise<VideoGenerationResult> {
    const delivery = req.resolution === '720p' ? 'inline' : 'uri';
    let interaction: Record<string, unknown>;
    try {
      interaction = (await this.client.interactions.create({
        model: VIDEO_STUDIO_MODEL,
        input: req.prompt,
        response_format: {
          type: 'video',
          duration: `${req.durationSeconds}s`,
          aspect_ratio: req.aspectRatio,
          resolution: req.resolution,
          delivery,
        },
        store: true,
      })) as Record<string, unknown>;
    } catch (err) {
      const info = describeGoogleError(err, this.apiKey);
      this.logger.warn(`Gemini Omni generation failed: ${info.log}`);
      throw new VideoGenerationError(info.message, info.status);
    }

    const video = findVideo(interaction);
    if (!video)
      throw new VideoGenerationError(
        'Google returned no video for this prompt.',
      );

    let bytes: Buffer;
    if (video.data) {
      bytes = Buffer.from(video.data, 'base64');
    } else if (video.uri) {
      try {
        bytes = await this.download(video.uri);
      } catch (err) {
        if (err instanceof VideoGenerationError) throw err;
        const info = describeGoogleError(err, this.apiKey);
        this.logger.warn(`Gemini Omni video download failed: ${info.log}`);
        throw new VideoGenerationError(
          `The video was made but downloading it failed. ${info.message}`,
          info.status,
        );
      }
    } else {
      throw new VideoGenerationError(
        'Google returned a video without data or a link.',
      );
    }
    if (bytes.length === 0)
      throw new VideoGenerationError('Google returned an empty video.');

    return {
      video: bytes,
      mimeType: video.mime_type ?? 'video/mp4',
      usage: readUsage(interaction),
    };
  }

  private async download(uri: string): Promise<Buffer> {
    const fileName = uri.match(/files\/[^/:?]+/)?.[0];
    if (fileName) {
      for (let i = 0; i < 120; i++) {
        const file = await this.client.files.get({ name: fileName });
        if (file.state === 'ACTIVE' || file.state === undefined) break;
        if (file.state === 'FAILED')
          throw new VideoGenerationError(
            'Google could not finish processing the video.',
          );
        await new Promise((r) => setTimeout(r, this.pollMs));
      }
    }
    const res = await this.fetcher(uri, {
      headers: { 'x-goog-api-key': this.apiKey },
    });
    if (!res.ok)
      throw new VideoGenerationError(
        `Downloading the video failed (HTTP ${res.status}).`,
        res.status,
      );
    return Buffer.from(await res.arrayBuffer());
  }
}

function findVideo(
  interaction: Record<string, unknown>,
): InteractionVideo | null {
  const direct = interaction.output_video as InteractionVideo | undefined;
  if (direct && (direct.data || direct.uri)) return direct;
  const steps =
    (interaction.steps as
      Array<{ content?: InteractionVideo[] }> | undefined) ?? [];
  for (const step of steps) {
    for (const item of step.content ?? []) {
      if (item?.type === 'video' && (item.data || item.uri)) return item;
    }
  }
  return null;
}

function readUsage(
  interaction: Record<string, unknown>,
): VideoGenerationResult['usage'] {
  const usage = (interaction.usage ?? interaction.total_usage) as
    Record<string, number> | undefined;
  if (!usage) return null;
  return {
    inputTokens: usage.total_input_tokens ?? 0,
    outputTokens: usage.total_output_tokens ?? 0,
    thoughtTokens: usage.total_thought_tokens ?? 0,
  };
}

/**
 * Turns an error from the Google Gen AI SDK into a message that is safe to show an admin and
 * a log line for the server.
 *
 * The Interactions API (used for video) throws its own error classes, such as BadRequestError,
 * RateLimitError and APIConnectionTimeoutError. The SDK does not export them, and they are not
 * the SDK's older `ApiError`, so this reads `status`, `name` and the error body by shape.
 * The API key is removed from anything that is logged or shown.
 */
export function describeGoogleError(
  err: unknown,
  apiKey = '',
): { status?: number; message: string; log: string } {
  const e = (err ?? {}) as {
    status?: unknown;
    statusCode?: unknown;
    name?: unknown;
    message?: unknown;
    error?: unknown;
    cause?: unknown;
  };
  const rawStatus =
    typeof e.status === 'number'
      ? e.status
      : typeof e.statusCode === 'number'
        ? e.statusCode
        : undefined;
  const status = err instanceof GeminiApiError ? err.status : rawStatus;
  const name =
    typeof e.name === 'string'
      ? e.name
      : err instanceof Error
        ? err.constructor.name
        : typeof err;
  const body = e.error as
    | { error?: { message?: unknown; status?: unknown }; message?: unknown }
    | undefined;
  const firstText = [body?.error?.message, body?.message, e.message].find(
    (v): v is string => typeof v === 'string' && v.length > 0,
  );
  const googleText = firstText ?? '';
  const scrub = (s: string) =>
    (apiKey ? s.split(apiKey).join('[key]') : s).replace(
      /AIza[0-9A-Za-z_-]{20,}/g,
      '[key]',
    );
  const reason = scrub(googleText).replace(/\s+/g, ' ').trim().slice(0, 160);
  const rawCause = (e.cause as { code?: unknown } | undefined)?.code;
  const causeCode = typeof rawCause === 'string' ? rawCause : '';
  const log = scrub(
    `${name} status=${status ?? 'none'}${causeCode ? ` cause=${causeCode}` : ''} ${googleText}`.replace(
      /\s+/g,
      ' ',
    ),
  ).slice(0, 400);

  const isTimeout =
    /timeout/i.test(name) ||
    /timed? ?out|ETIMEDOUT|UND_ERR_(HEADERS|BODY)_TIMEOUT/i.test(
      `${googleText} ${causeCode}`,
    );
  const isConnection =
    /connection/i.test(name) ||
    /ECONNRESET|ENOTFOUND|EAI_AGAIN|fetch failed|socket/i.test(
      `${googleText} ${causeCode}`,
    );
  const withReason = (base: string) =>
    reason ? `${base} Google said: "${reason}"` : base;

  let message: string;
  if (status === 400)
    message = withReason(
      'Google refused this prompt (status 400). It may break Google’s content rules, for example on-screen text, real products or app screens.',
    );
  else if (status === 401 || status === 403)
    message =
      'Google rejected the API key or the project has no access to this model (status ' +
      status +
      '). Check GEMINI_API_KEY and billing.';
  else if (status === 404)
    message =
      'Google could not find the video model (status 404). It may have been renamed or retired.';
  else if (status === 429)
    message = withReason(
      'Google rate limit or quota reached (status 429). Try again later, or check billing on the Google project.',
    );
  else if (status !== undefined && status >= 500)
    message = `Google had a server problem (status ${status}). Try again in a few minutes.`;
  else if (isTimeout)
    message =
      'The request to Google timed out before the video came back. Try again, or try a shorter or 720p video.';
  else if (isConnection)
    message =
      'The server could not reach Google (network error). Try again in a few minutes.';
  else if (status !== undefined)
    message = withReason(`Google returned an error (status ${status}).`);
  else message = withReason(`Google returned an unexpected error (${name}).`);

  return { status, message: message.slice(0, 300), log };
}
