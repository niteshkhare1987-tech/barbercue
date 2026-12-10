import { Logger } from '@nestjs/common';
import { ApiError as GeminiApiError, GoogleGenAI } from '@google/genai';
import { geminiTextModel } from '../../common/gemini-model';
import {
  RATE_CARD_PROMPT,
  RATE_CARD_RESPONSE_SCHEMA,
} from './rate-card-parser';

/**
 * Reads one rate-card image with Gemini on the server, using the same GEMINI_API_KEY as the Admin
 * AI Video Studio. The key never leaves the backend and is never logged.
 *
 * Model: RATE_CARD_GEMINI_MODEL, else GEMINI_TEXT_MODEL / the shared default (common/gemini-model).
 * It must accept images and support structured output (responseJsonSchema). Checked 9 Dec 2026
 * against https://ai.google.dev/gemini-api/docs/models: gemini-3.6-flash supports both;
 * gemini-3.5-flash is deprecated and routed by Google to gemini-3.6-flash.
 */
export const RATE_CARD_READER = Symbol('RATE_CARD_READER');

export interface RateCardReadResult {
  text: string;
  model: string;
  modelVersion: string | null;
  inputTokens: number | null;
  outputTokens: number | null;
}

export interface RateCardReader {
  readonly configured: boolean;
  readonly model: string | null;
  read(image: Buffer, mimeType: string): Promise<RateCardReadResult>;
}

/** A failure that is safe to store and show in the admin UI. */
export class RateCardReadError extends Error {
  constructor(
    message: string,
    /** True when retrying later may succeed (rate limit, timeout, 5xx). */
    readonly transient: boolean,
  ) {
    super(message);
  }
}

export const RATE_CARD_NOT_CONFIGURED_MESSAGE =
  'Automatic rate-card reading is switched off. Set ONBOARDING_RATE_CARD_EXTRACTION_ENABLED="true" and GEMINI_API_KEY on the backend, then re-run.';

export class UnconfiguredRateCardReader implements RateCardReader {
  readonly configured = false;
  readonly model = null;
  read(): Promise<RateCardReadResult> {
    return Promise.reject(
      new RateCardReadError(RATE_CARD_NOT_CONFIGURED_MESSAGE, false),
    );
  }
}

/** The subset of the SDK this reader uses, so specs can pass a fake. */
export interface GenerateContentLike {
  models: {
    generateContent(params: Record<string, unknown>): Promise<unknown>;
  };
}

interface GenerateResponse {
  text?: string;
  modelVersion?: string;
  candidates?: Array<{
    finishReason?: string;
    content?: { parts?: Array<{ text?: string }> };
  }>;
  usageMetadata?: {
    promptTokenCount?: number;
    candidatesTokenCount?: number;
    thoughtsTokenCount?: number;
  };
}

/** Turns an SDK error into a short message with no request details, key or response body. */
export function describeRateCardError(err: unknown): RateCardReadError {
  const status = err instanceof GeminiApiError ? err.status : undefined;
  if (status === 429)
    return new RateCardReadError(
      'Google rate limit or quota reached. It will be retried.',
      true,
    );
  if (status === 400)
    return new RateCardReadError(
      'Google refused the image (unsupported or unreadable).',
      false,
    );
  if (status === 401 || status === 403)
    return new RateCardReadError(
      'Google did not accept the server API key for this model.',
      false,
    );
  if (status === 404)
    return new RateCardReadError(
      'The configured Gemini model is not available.',
      false,
    );
  if (status !== undefined && status >= 500)
    return new RateCardReadError(
      `Google had a temporary error (status ${status}). It will be retried.`,
      true,
    );
  return new RateCardReadError(
    'Could not reach Google. It will be retried.',
    true,
  );
}

export class GeminiRateCardReader implements RateCardReader {
  readonly configured = true;
  private readonly logger = new Logger(GeminiRateCardReader.name);

  constructor(
    apiKey: string,
    readonly model: string,
    private readonly client: GenerateContentLike = new GoogleGenAI({
      apiKey,
    }) as unknown as GenerateContentLike,
  ) {}

  async read(image: Buffer, mimeType: string): Promise<RateCardReadResult> {
    let response: GenerateResponse;
    try {
      response = (await this.client.models.generateContent({
        model: this.model,
        contents: [
          {
            role: 'user',
            parts: [
              { text: RATE_CARD_PROMPT },
              { inlineData: { mimeType, data: image.toString('base64') } },
            ],
          },
        ],
        config: {
          responseMimeType: 'application/json',
          responseJsonSchema: RATE_CARD_RESPONSE_SCHEMA,
          temperature: 0,
          maxOutputTokens: 32_768,
        },
      })) as GenerateResponse;
    } catch (err) {
      const safe = describeRateCardError(err);
      // Status only: never the error body, which can echo request details.
      this.logger.warn(`Rate-card read failed: ${safe.message}`);
      throw safe;
    }
    const text =
      response.candidates?.[0]?.content?.parts?.find(
        (p) => typeof p.text === 'string',
      )?.text ??
      response.text ??
      '';
    const usage = response.usageMetadata;
    const output =
      usage?.candidatesTokenCount === undefined &&
      usage?.thoughtsTokenCount === undefined
        ? null
        : (usage?.candidatesTokenCount ?? 0) + (usage?.thoughtsTokenCount ?? 0);
    const result: RateCardReadResult = {
      text,
      model: this.model,
      modelVersion: response.modelVersion ?? null,
      inputTokens: usage?.promptTokenCount ?? null,
      outputTokens: output,
    };
    if (!text) {
      const reason = response.candidates?.[0]?.finishReason;
      throw Object.assign(
        new RateCardReadError(
          reason === 'MAX_TOKENS'
            ? 'The rate card is too long to read in one pass.'
            : `Google returned no answer${reason ? ` (${reason})` : ''}.`,
          false,
        ),
        { usage: result },
      );
    }
    return result;
  }
}

export function rateCardModel(env: NodeJS.ProcessEnv = process.env): string {
  return env.RATE_CARD_GEMINI_MODEL?.trim() || geminiTextModel(env);
}

export function rateCardReaderFromEnv(
  env: NodeJS.ProcessEnv = process.env,
): RateCardReader {
  // Its own switch: the key exists for other features (video studio), and each read is billed.
  if (env.ONBOARDING_RATE_CARD_EXTRACTION_ENABLED !== 'true')
    return new UnconfiguredRateCardReader();
  const key = env.GEMINI_API_KEY?.trim();
  return key
    ? new GeminiRateCardReader(key, rateCardModel(env))
    : new UnconfiguredRateCardReader();
}

/**
 * Cost of one call in USD from the configured per-million-token prices. Null when either price is
 * missing: FastQue never shows a cost it cannot back with the operator's own price setting.
 */
export function rateCardCostUsd(
  inputTokens: number | null,
  outputTokens: number | null,
  env: NodeJS.ProcessEnv = process.env,
): number | null {
  const inPrice = Number(env.RATE_CARD_USD_PER_M_INPUT_TOKENS ?? '');
  const outPrice = Number(env.RATE_CARD_USD_PER_M_OUTPUT_TOKENS ?? '');
  if (inputTokens === null || outputTokens === null) return null;
  if (
    !env.RATE_CARD_USD_PER_M_INPUT_TOKENS ||
    !env.RATE_CARD_USD_PER_M_OUTPUT_TOKENS
  )
    return null;
  if (
    !Number.isFinite(inPrice) ||
    !Number.isFinite(outPrice) ||
    inPrice < 0 ||
    outPrice < 0
  )
    return null;
  return (
    Math.round(
      ((inputTokens * inPrice + outputTokens * outPrice) / 1_000_000) *
        1_000_000,
    ) / 1_000_000
  );
}
