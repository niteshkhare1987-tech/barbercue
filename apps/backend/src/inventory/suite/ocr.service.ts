import { dirname, join } from 'path';
import {
  HttpStatus,
  Injectable,
  Logger,
  OnModuleDestroy,
} from '@nestjs/common';
import { InventorySuiteErrorCode as Code } from '@barbercue/shared';
import sharp from 'sharp';
import type { Worker } from 'tesseract.js';
import { fail } from './inventory-kit';

const IDLE_MS = 60_000;
const MAX_WAITING = 5;

/**
 * Reads a supplier invoice photo with Tesseract on this server, the way field tracking reads
 * storefronts: no paid service, and the photo goes nowhere else and is not kept. Printed English
 * text only. One photo at a time; the engine is released a minute after the last one.
 */
@Injectable()
export class InvoiceOcrService implements OnModuleDestroy {
  private readonly log = new Logger(InvoiceOcrService.name);
  private worker: Promise<Worker> | null = null;
  private idle: NodeJS.Timeout | null = null;
  private queue: Promise<unknown> = Promise.resolve();
  private waiting = 0;

  async read(photo: Buffer): Promise<{ text: string; confidence: number }> {
    if (this.waiting >= MAX_WAITING)
      throw fail(
        'INVENTORY_OCR_BUSY',
        'Many invoices are being read right now. Try again in a minute.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    this.waiting += 1;
    const job = this.queue.then(() => this.recognise(photo));
    this.queue = job.catch(() => undefined);
    try {
      return await job;
    } catch (error) {
      this.log.warn(
        `Invoice could not be read: ${error instanceof Error ? error.message : 'unknown error'}`,
      );
      throw fail(
        Code.OCR_UNREADABLE,
        'This photo could not be read. Try a sharper photo, or add the products by hand.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    } finally {
      this.waiting -= 1;
    }
  }

  private async recognise(photo: Buffer) {
    if (this.idle) clearTimeout(this.idle);
    this.idle = null;
    try {
      const image = await sharp(photo, { limitInputPixels: 60_000_000 })
        .rotate()
        .resize(2400, 2400, { fit: 'inside', withoutEnlargement: true })
        .greyscale()
        .normalise()
        .png()
        .toBuffer();
      this.worker ??= this.start();
      const worker = await this.worker;
      const { PSM } = await import('tesseract.js');
      // One block of text keeps an invoice row on one line, which the parser needs.
      await worker.setParameters({
        tessedit_pageseg_mode: PSM.SINGLE_BLOCK,
        preserve_interword_spaces: '1',
      });
      const { data } = await worker.recognize(image);
      return { text: data.text, confidence: data.confidence };
    } catch (error) {
      await this.stop();
      throw error;
    } finally {
      this.idle = setTimeout(() => void this.stop(), IDLE_MS);
      this.idle.unref();
    }
  }

  private async start(): Promise<Worker> {
    const { createWorker, OEM } = await import('tesseract.js');
    return createWorker('eng', OEM.LSTM_ONLY, {
      langPath: join(
        dirname(require.resolve('@tesseract.js-data/eng/package.json')),
        '4.0.0_best_int',
      ),
      cacheMethod: 'none',
      gzip: true,
      // Without this a bad image is thrown outside any promise and would stop the server.
      errorHandler: (e: unknown) => this.log.warn(`OCR: ${String(e)}`),
    });
  }

  private async stop(): Promise<void> {
    const worker = this.worker;
    this.worker = null;
    await worker?.then((w) => w.terminate()).catch(() => undefined);
  }

  async onModuleDestroy(): Promise<void> {
    if (this.idle) clearTimeout(this.idle);
    await this.stop();
  }
}
