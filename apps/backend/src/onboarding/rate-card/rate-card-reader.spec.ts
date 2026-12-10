import { Reflector } from '@nestjs/core';
import { ApiError } from '@google/genai';
import { Role } from '@barbercue/shared';
import { ROLES_KEY } from '../../auth/decorators/roles.decorator';
import { RateCardController } from './rate-card.controller';
import {
  GeminiRateCardReader,
  RateCardReadError,
  UnconfiguredRateCardReader,
  describeRateCardError,
  rateCardCostUsd,
  rateCardReaderFromEnv,
} from './rate-card-reader';
import { RATE_CARD_RESPONSE_SCHEMA } from './rate-card-parser';

const KEY = 'test-key-not-real-123';

describe('rateCardReaderFromEnv', () => {
  it('is off unless the flag is exactly "true" and a key exists', () => {
    expect(rateCardReaderFromEnv({ GEMINI_API_KEY: KEY })).toBeInstanceOf(UnconfiguredRateCardReader);
    expect(rateCardReaderFromEnv({ ONBOARDING_RATE_CARD_EXTRACTION_ENABLED: 'yes', GEMINI_API_KEY: KEY })).toBeInstanceOf(UnconfiguredRateCardReader);
    expect(rateCardReaderFromEnv({ ONBOARDING_RATE_CARD_EXTRACTION_ENABLED: 'true' })).toBeInstanceOf(UnconfiguredRateCardReader);
    const on = rateCardReaderFromEnv({ ONBOARDING_RATE_CARD_EXTRACTION_ENABLED: 'true', GEMINI_API_KEY: KEY });
    expect(on).toBeInstanceOf(GeminiRateCardReader);
    expect(on.model).toBe('gemini-3.5-flash');
    expect(
      rateCardReaderFromEnv({ ONBOARDING_RATE_CARD_EXTRACTION_ENABLED: 'true', GEMINI_API_KEY: KEY, RATE_CARD_GEMINI_MODEL: 'gemini-3.6-flash' }).model,
    ).toBe('gemini-3.6-flash');
  });
});

describe('GeminiRateCardReader', () => {
  it('sends the image with a JSON response schema and reports usage', async () => {
    const generateContent = jest.fn().mockResolvedValue({
      modelVersion: 'gemini-3.6-flash-001',
      candidates: [{ content: { parts: [{ text: '{"isRateCard":false}' }] } }],
      usageMetadata: { promptTokenCount: 1200, candidatesTokenCount: 300, thoughtsTokenCount: 100 },
    });
    const r = new GeminiRateCardReader(KEY, 'gemini-3.6-flash', { models: { generateContent } });
    const out = await r.read(Buffer.from('img'), 'image/jpeg');
    expect(out).toEqual({ text: '{"isRateCard":false}', model: 'gemini-3.6-flash', modelVersion: 'gemini-3.6-flash-001', inputTokens: 1200, outputTokens: 400 });
    const params = generateContent.mock.calls[0][0];
    expect(params.model).toBe('gemini-3.6-flash');
    expect(params.config).toMatchObject({ responseMimeType: 'application/json', responseJsonSchema: RATE_CARD_RESPONSE_SCHEMA, temperature: 0 });
    expect(params.contents[0].parts[1].inlineData).toEqual({ mimeType: 'image/jpeg', data: Buffer.from('img').toString('base64') });
    expect(JSON.stringify(params)).not.toContain(KEY);
  });

  it('turns SDK errors into safe messages without the key or body', async () => {
    const err = new ApiError({ message: `bad key ${KEY} body`, status: 403 });
    const r = new GeminiRateCardReader(KEY, 'm', { models: { generateContent: jest.fn().mockRejectedValue(err) } });
    const thrown = await r.read(Buffer.from('x'), 'image/jpeg').catch((e: unknown) => e);
    expect(thrown).toBeInstanceOf(RateCardReadError);
    expect((thrown as Error).message).not.toContain(KEY);
    expect((thrown as RateCardReadError).transient).toBe(false);
    expect(describeRateCardError(new ApiError({ message: 'x', status: 429 })).transient).toBe(true);
    expect(describeRateCardError(new ApiError({ message: 'x', status: 503 })).transient).toBe(true);
    expect(describeRateCardError(new Error('socket hang up')).transient).toBe(true);
  });

  it('fails clearly when Google returns no answer', async () => {
    const r = new GeminiRateCardReader(KEY, 'm', {
      models: { generateContent: jest.fn().mockResolvedValue({ candidates: [{ finishReason: 'MAX_TOKENS' }] }) },
    });
    await expect(r.read(Buffer.from('x'), 'image/jpeg')).rejects.toThrow('too long');
  });
});

describe('rateCardCostUsd', () => {
  it('is null unless both prices are configured; never a guessed number', () => {
    expect(rateCardCostUsd(1000, 500, {})).toBeNull();
    expect(rateCardCostUsd(1000, 500, { RATE_CARD_USD_PER_M_INPUT_TOKENS: '1.5' })).toBeNull();
    expect(rateCardCostUsd(null, 500, { RATE_CARD_USD_PER_M_INPUT_TOKENS: '1.5', RATE_CARD_USD_PER_M_OUTPUT_TOKENS: '7.5' })).toBeNull();
    expect(rateCardCostUsd(1_000_000, 1_000_000, { RATE_CARD_USD_PER_M_INPUT_TOKENS: '1.5', RATE_CARD_USD_PER_M_OUTPUT_TOKENS: '7.5' })).toBe(9);
  });
});

describe('RateCardController access', () => {
  const reflector = new Reflector();
  const proto = RateCardController.prototype as unknown as Record<string, () => void>;

  it('reads for onboarding readers; writes only for PLATFORM_ADMIN and CO_FOUNDER', () => {
    expect(reflector.get(ROLES_KEY, RateCardController)).toEqual([Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.SALES_ADMIN, Role.PLATFORM_VIEWER]);
    expect(reflector.get(ROLES_KEY, proto.overview)).toBeUndefined();
    for (const write of ['publish', 'retry', 'updateItem']) {
      expect(reflector.get(ROLES_KEY, proto[write])).toEqual([Role.PLATFORM_ADMIN, Role.CO_FOUNDER]);
    }
  });

  it('is an admin route with nothing public', () => {
    expect(String(Reflect.getMetadata('path', RateCardController))).toMatch(/^admin\//);
    for (const name of ['overview', 'publish', 'retry', 'updateItem']) {
      expect(reflector.get('isPublic', proto[name])).toBeUndefined();
    }
    const allowed = reflector.get<Role[]>(ROLES_KEY, RateCardController);
    for (const r of [Role.SALON_OWNER, Role.SALON_STAFF, Role.CUSTOMER]) expect(allowed).not.toContain(r);
  });
});
