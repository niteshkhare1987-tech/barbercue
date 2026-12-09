import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { VideoStudioController } from './video-studio.controller';
import { VideoStudioService } from './video-studio.service';
import {
  GeminiOmniVideoProvider,
  UnconfiguredVideoProvider,
  VIDEO_GENERATION_PROVIDER,
  type VideoGenerationProvider,
} from './video-generation-provider';

/**
 * Turning the studio on takes two settings: VIDEO_STUDIO_ENABLED="true" and GEMINI_API_KEY.
 * Every generation is paid, and other features also use the Gemini key, so the key alone does
 * not turn it on.
 */
export function videoGenerationProviderFromEnv(env: NodeJS.ProcessEnv = process.env): VideoGenerationProvider {
  if (env.VIDEO_STUDIO_ENABLED !== 'true') return new UnconfiguredVideoProvider();
  const apiKey = env.GEMINI_API_KEY?.trim();
  if (!apiKey) return new UnconfiguredVideoProvider();
  return new GeminiOmniVideoProvider(apiKey);
}

@Module({
  imports: [StorageModule],
  controllers: [VideoStudioController],
  providers: [
    VideoStudioService,
    { provide: VIDEO_GENERATION_PROVIDER, useFactory: () => videoGenerationProviderFromEnv() },
  ],
})
export class VideoStudioModule {}
