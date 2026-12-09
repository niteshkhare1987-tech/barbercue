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
  usage: { inputTokens: number; outputTokens: number; thoughtTokens: number } | null;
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

type Fetcher = (url: string, init: { headers: Record<string, string> }) => Promise<{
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
    private readonly client: GenAiLike = new GoogleGenAI({ apiKey }) as unknown as GenAiLike,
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
      const status = err instanceof GeminiApiError ? err.status : undefined;
      this.logger.warn(`Gemini Omni generation failed (status: ${status ?? 'unknown'}).`);
      if (status === 429) {
        throw new VideoGenerationError('Google rate limit or quota reached. Try again later.', 429);
      }
      if (status === 400) {
        throw new VideoGenerationError('Google refused the request (it may break their content rules).', 400);
      }
      throw new VideoGenerationError(`Google returned an error (status ${status ?? 'unknown'}).`, status);
    }

    const video = findVideo(interaction);
    if (!video) throw new VideoGenerationError('Google returned no video for this prompt.');

    let bytes: Buffer;
    if (video.data) {
      bytes = Buffer.from(video.data, 'base64');
    } else if (video.uri) {
      bytes = await this.download(video.uri);
    } else {
      throw new VideoGenerationError('Google returned a video without data or a link.');
    }
    if (bytes.length === 0) throw new VideoGenerationError('Google returned an empty video.');

    return { video: bytes, mimeType: video.mime_type ?? 'video/mp4', usage: readUsage(interaction) };
  }

  private async download(uri: string): Promise<Buffer> {
    const fileName = uri.match(/files\/[^/:?]+/)?.[0];
    if (fileName) {
      for (let i = 0; i < 120; i++) {
        const file = await this.client.files.get({ name: fileName });
        if (file.state === 'ACTIVE' || file.state === undefined) break;
        if (file.state === 'FAILED') throw new VideoGenerationError('Google could not finish processing the video.');
        await new Promise((r) => setTimeout(r, this.pollMs));
      }
    }
    const res = await this.fetcher(uri, { headers: { 'x-goog-api-key': this.apiKey } });
    if (!res.ok) throw new VideoGenerationError(`Downloading the video failed (HTTP ${res.status}).`, res.status);
    return Buffer.from(await res.arrayBuffer());
  }
}

function findVideo(interaction: Record<string, unknown>): InteractionVideo | null {
  const direct = interaction.output_video as InteractionVideo | undefined;
  if (direct && (direct.data || direct.uri)) return direct;
  const steps = (interaction.steps as Array<{ content?: InteractionVideo[] }> | undefined) ?? [];
  for (const step of steps) {
    for (const item of step.content ?? []) {
      if (item?.type === 'video' && (item.data || item.uri)) return item;
    }
  }
  return null;
}

function readUsage(interaction: Record<string, unknown>): VideoGenerationResult['usage'] {
  const usage = (interaction.usage ?? interaction.total_usage) as Record<string, number> | undefined;
  if (!usage) return null;
  return {
    inputTokens: usage.total_input_tokens ?? 0,
    outputTokens: usage.total_output_tokens ?? 0,
    thoughtTokens: usage.total_thought_tokens ?? 0,
  };
}
