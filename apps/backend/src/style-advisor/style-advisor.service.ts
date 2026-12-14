import { BadRequestException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import {
  HairstylePreviewDto,
  STYLE_ADVISOR_FREE_DEFAULTS,
  STYLE_GALLERY_CATALOG,
  StyleAdvisorErrorCode,
  type StyleAdvisorAllowanceDto,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { AiCreditService } from '../premium/ai-credit.service';
import { AI_IMAGE_PROVIDER, AiImageProvider, type StyleTarget } from './ai-image-provider';

const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5MB — a phone selfie comfortably fits well under this.
const ALLOWED_MIME_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp']);

/** Today's date in India (YYYY-MM-DD): free looks reset at IST midnight. */
export function istDay(now: Date = new Date()): string {
  return new Date(now.getTime() + 330 * 60_000).toISOString().slice(0, 10);
}

function envInt(name: string, fallback: number, max: number): number {
  const n = Number(process.env[name]);
  return Number.isInteger(n) && n >= 0 && n <= max ? n : fallback;
}

/**
 * Free looks (owner request, 9 Dec 2026): any signed-in customer gets a few Gemini pictures a day,
 * and the whole site has a daily ceiling so the bill cannot run away.
 *   STYLE_ADVISOR_FREE_IMAGES_PER_DAY   per customer (default 6; 0 = Premium credits only)
 *   STYLE_ADVISOR_DAILY_IMAGE_CAP       all customers together (default 200)
 */
export function freeLimits() {
  return {
    perCustomer: envInt(
      'STYLE_ADVISOR_FREE_IMAGES_PER_DAY',
      STYLE_ADVISOR_FREE_DEFAULTS.imagesPerCustomerPerDay,
      100,
    ),
    allCustomers: envInt(
      'STYLE_ADVISOR_DAILY_IMAGE_CAP',
      STYLE_ADVISOR_FREE_DEFAULTS.imagesPerDayAllCustomers,
      100_000,
    ),
  };
}

class FreeAllowanceExhausted extends Error {}

type Payment =
  | { kind: 'free'; userId: string; day: string; images: number }
  | { kind: 'credit'; subscriptionId: string };

@Injectable()
export class StyleAdvisorService {
  constructor(
    @Inject(AI_IMAGE_PROVIDER)
    private readonly provider: AiImageProvider,
    private readonly aiCredits: AiCreditService,
    private readonly prisma: PrismaService,
  ) {}

  /**
   * `file` is validated here — before it ever reaches the provider — so a bad upload fails fast
   * with a clear client error instead of an opaque provider-side failure. The image buffer lives
   * only in this call's memory (see StyleAdvisorController's multer config: memoryStorage, never
   * disk) and is discarded the moment this method returns; nothing here writes it anywhere.
   *
   * Paying for it: today's free pictures first, then (when those are used up) a Premium AI credit.
   * Either is reserved BEFORE the provider is called and given back on any failure, so a customer
   * never loses a free look or a credit for a picture that was not made.
   *
   * `styleId` (AI Style Gallery): put exactly that gallery look on the photo. Only ids from the
   * shared STYLE_GALLERY_CATALOG are accepted. A custom hairstyle description requests one image.
   */
  async generate(
    userId: string,
    file: Express.Multer.File | undefined,
    styleId?: string,
    prompt?: unknown,
  ): Promise<{ results: HairstylePreviewDto[]; freeLeftToday: number | null }> {
    let styles: StyleTarget[] | undefined;
    if (prompt !== undefined) {
      if (typeof prompt !== 'string' || !prompt.trim() || prompt.length > 400 || styleId) {
        throw new BadRequestException('Describe one hairstyle in 400 characters or fewer.');
      }
      styles = [{ id: 'custom', name: 'Custom hairstyle', kind: 'hair', description: prompt.trim() }];
    }
    if (styleId !== undefined && styleId !== '') {
      const look = STYLE_GALLERY_CATALOG.find((s) => s.id === styleId);
      if (!look) {
        throw new AppException(
          StyleAdvisorErrorCode.UNKNOWN_STYLE,
          'Please pick a look from the AI Style Gallery.',
          HttpStatus.BAD_REQUEST,
        );
      }
      styles = [{ id: look.id, name: look.name, kind: look.kind }];
    }
    if (!file) {
      throw new AppException(
        StyleAdvisorErrorCode.IMAGE_REQUIRED,
        'Please upload a photo to continue.',
        HttpStatus.BAD_REQUEST,
      );
    }
    if (!ALLOWED_MIME_TYPES.has(file.mimetype) || file.size > MAX_IMAGE_BYTES) {
      throw new AppException(
        StyleAdvisorErrorCode.INVALID_IMAGE,
        'Please upload a JPEG, PNG, or WebP photo under 5MB.',
        HttpStatus.BAD_REQUEST,
      );
    }

    const images = styles?.length ?? STYLE_ADVISOR_FREE_DEFAULTS.advisorRunImages;
    const payment = await this.reserve(userId, images);
    try {
      const results = styles
        ? await this.provider.generate(file.buffer, file.mimetype, styles)
        : await this.provider.generate(file.buffer, file.mimetype);
      if (payment.kind === 'credit') await this.aiCredits.consumeCredit(payment.subscriptionId);
      const freeLeftToday =
        payment.kind === 'free' ? (await this.allowance(userId)).freeLeftToday : null;
      return { results, freeLeftToday };
    } catch (err) {
      await this.giveBack(payment);
      throw err;
    }
  }

  async allowance(userId: string): Promise<StyleAdvisorAllowanceDto> {
    const day = istDay();
    const limits = freeLimits();
    const [mine, all] = await Promise.all([
      this.prisma.styleAdvisorUsage.findUnique({ where: { userId_day: { userId, day } } }),
      this.prisma.styleAdvisorUsage.aggregate({ where: { day }, _sum: { images: true } }),
    ]);
    const configured =
      process.env.AI_IMAGE_PROVIDER === 'gemini' && !!process.env.GEMINI_API_KEY?.trim();
    return {
      available: configured && (all._sum.images ?? 0) < limits.allCustomers,
      freePerDay: limits.perCustomer,
      freeLeftToday: Math.max(0, limits.perCustomer - (mine?.images ?? 0)),
      advisorRunImages: STYLE_ADVISOR_FREE_DEFAULTS.advisorRunImages,
    };
  }

  private async reserve(userId: string, images: number): Promise<Payment> {
    const day = istDay();
    const limits = freeLimits();
    try {
      await this.prisma.$transaction(async (tx) => {
        const all = await tx.styleAdvisorUsage.aggregate({
          where: { day },
          _sum: { images: true },
        });
        if ((all._sum.images ?? 0) + images > limits.allCustomers) {
          throw new AppException(
            StyleAdvisorErrorCode.DAILY_CAPACITY_REACHED,
            'So many people made looks today that we have paused it until tomorrow. Please try again tomorrow.',
            HttpStatus.SERVICE_UNAVAILABLE,
          );
        }
        const row = await tx.styleAdvisorUsage.upsert({
          where: { userId_day: { userId, day } },
          create: { userId, day, images },
          update: { images: { increment: images } },
        });
        // Rolls the increment back: today's free looks are not enough for this request.
        if (row.images > limits.perCustomer) throw new FreeAllowanceExhausted();
      });
      return { kind: 'free', userId, day, images };
    } catch (err) {
      if (!(err instanceof FreeAllowanceExhausted)) throw err;
    }
    try {
      return { kind: 'credit', subscriptionId: await this.aiCredits.reserveCredit(userId) };
    } catch (err) {
      const code = (err as { code?: string }).code;
      if (code === StyleAdvisorErrorCode.PREMIUM_REQUIRED) {
        throw new AppException(
          StyleAdvisorErrorCode.FREE_LIMIT_REACHED,
          "You have used today's free AI looks. Come back tomorrow for more.",
          HttpStatus.TOO_MANY_REQUESTS,
        );
      }
      throw err;
    }
  }

  private async giveBack(payment: Payment): Promise<void> {
    if (payment.kind === 'credit') {
      await this.aiCredits.releaseCredit(payment.subscriptionId);
      return;
    }
    await this.prisma.styleAdvisorUsage.updateMany({
      where: { userId: payment.userId, day: payment.day, images: { gte: payment.images } },
      data: { images: { decrement: payment.images } },
    });
  }
}
