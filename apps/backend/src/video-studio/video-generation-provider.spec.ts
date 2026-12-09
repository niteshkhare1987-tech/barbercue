import { ApiError } from '@google/genai';
import { VIDEO_STUDIO_MODEL } from '@barbercue/shared';
import { GeminiOmniVideoProvider, UnconfiguredVideoProvider, VideoGenerationError, type GenAiLike } from './video-generation-provider';
import { videoGenerationProviderFromEnv } from './video-studio.module';

const req = { prompt: 'p', durationSeconds: 6, aspectRatio: '16:9' as const, resolution: '1080p' as const };
const usage = { total_input_tokens: 234, total_output_tokens: 52128, total_thought_tokens: 1197 };

function client(response: unknown, states: string[] = ['ACTIVE']): GenAiLike & { create: jest.Mock; get: jest.Mock } {
  const create = jest.fn(async () => response);
  const get = jest.fn(async () => ({ state: states.shift() ?? 'ACTIVE' }));
  return { create, get, interactions: { create }, files: { get } };
}

describe('GeminiOmniVideoProvider', () => {
  it('asks for URI delivery above 720p, polls the file, and downloads with the key in a header', async () => {
    const c = client(
      { steps: [{ type: 'model_output', content: [{ type: 'video', mime_type: 'video/mp4', uri: 'https://generativelanguage.googleapis.com/v1beta/files/abc123:download?alt=media' }] }], usage },
      ['PROCESSING', 'ACTIVE'],
    );
    const fetcher = jest.fn(async () => ({ ok: true, status: 200, arrayBuffer: async () => new TextEncoder().encode('vid').buffer }));
    const p = new GeminiOmniVideoProvider('secret-key', c, fetcher, 0);
    const out = await p.generate(req);

    expect(c.create).toHaveBeenCalledWith({
      model: VIDEO_STUDIO_MODEL,
      input: 'p',
      response_format: { type: 'video', duration: '6s', aspect_ratio: '16:9', resolution: '1080p', delivery: 'uri' },
      store: true,
    });
    expect(c.get).toHaveBeenCalledWith({ name: 'files/abc123' });
    expect(c.get).toHaveBeenCalledTimes(2);
    const [url, init] = fetcher.mock.calls[0] as unknown as [string, { headers: Record<string, string> }];
    expect(url).not.toContain('secret-key');
    expect(init.headers['x-goog-api-key']).toBe('secret-key');
    expect(out.video.toString()).toBe('vid');
    expect(out.usage).toEqual({ inputTokens: 234, outputTokens: 52128, thoughtTokens: 1197 });
  });

  it('decodes inline base64 video at 720p', async () => {
    const c = client({ output_video: { data: Buffer.from('inline').toString('base64'), mime_type: 'video/mp4' } });
    const out = await new GeminiOmniVideoProvider('k', c, jest.fn(), 0).generate({ ...req, resolution: '720p' });
    expect((c.create.mock.calls[0] as any)[0].response_format.delivery).toBe('inline');
    expect(out.video.toString()).toBe('inline');
    expect(out.usage).toBeNull();
  });

  it('maps a 429 to a safe rate-limit message', async () => {
    const c = client(null);
    c.create.mockRejectedValueOnce(new ApiError({ message: 'Rate limit exceeded... secret details', status: 429 }));
    const err = await new GeminiOmniVideoProvider('k', c, jest.fn(), 0).generate(req).catch((e) => e);
    expect(err).toBeInstanceOf(VideoGenerationError);
    expect(err.status).toBe(429);
    expect(err.message).not.toContain('secret');
  });

  it('fails when Google returns no video or the file processing fails', async () => {
    await expect(new GeminiOmniVideoProvider('k', client({ steps: [] }), jest.fn(), 0).generate(req)).rejects.toThrow('no video');
    const c = client({ output_video: { uri: 'https://x/v1beta/files/f1:download' } }, ['FAILED']);
    await expect(new GeminiOmniVideoProvider('k', c, jest.fn(), 0).generate(req)).rejects.toThrow('could not finish');
  });
});

describe('videoGenerationProviderFromEnv', () => {
  it('needs both VIDEO_STUDIO_ENABLED="true" and a key', () => {
    expect(videoGenerationProviderFromEnv({ GEMINI_API_KEY: 'k' })).toBeInstanceOf(UnconfiguredVideoProvider);
    expect(videoGenerationProviderFromEnv({ VIDEO_STUDIO_ENABLED: 'true' })).toBeInstanceOf(UnconfiguredVideoProvider);
    expect(videoGenerationProviderFromEnv({ VIDEO_STUDIO_ENABLED: 'true', GEMINI_API_KEY: ' ' })).toBeInstanceOf(UnconfiguredVideoProvider);
    expect(videoGenerationProviderFromEnv({ VIDEO_STUDIO_ENABLED: 'yes', GEMINI_API_KEY: 'k' })).toBeInstanceOf(UnconfiguredVideoProvider);
    expect(videoGenerationProviderFromEnv({ VIDEO_STUDIO_ENABLED: 'true', GEMINI_API_KEY: 'k' }).configured).toBe(true);
  });
});
