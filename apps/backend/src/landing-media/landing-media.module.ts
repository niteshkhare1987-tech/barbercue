import { LandingOffersController } from './landing-offers.controller';
import { randomUUID } from 'node:crypto';
import {
  BadRequestException, Controller, Delete, Get, Module, NotFoundException,
  Param, ParseUUIDPipe, Post, UploadedFile, UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { memoryStorage } from 'multer';
import { Role } from '@barbercue/shared';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { ObjectStorageService } from '../storage/object-storage.service';
import { StorageModule } from '../storage/storage.module';

const MAX_VIDEO_BYTES = 16 * 1024 * 1024;

@Controller('landing/videos')
class LandingMediaController {
  constructor(
    private readonly prisma: PrismaService,
    private readonly storage: ObjectStorageService,
  ) {}

  @Public()
  @Get()
  list() {
    return this.prisma.landingVideo.findMany({
      orderBy: [{ createdAt: 'asc' }, { id: 'asc' }],
      select: { id: true, url: true },
    });
  }

  @Post()
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  @UseInterceptors(FileInterceptor('video', {
    storage: memoryStorage(),
    limits: { fileSize: MAX_VIDEO_BYTES, files: 1 },
  }))
  async upload(@UploadedFile() video?: Express.Multer.File) {
    const data = video?.buffer;
    if (!data || data.length < 12 || data.length > MAX_VIDEO_BYTES) {
      throw new BadRequestException('Choose an MP4 video up to 16 MB.');
    }
    const boxSize = data.readUInt32BE(0);
    const majorBrand = data.toString('ascii', 8, 12);
    const isMp4 = data.toString('ascii', 4, 8) === 'ftyp' &&
      boxSize >= 16 && boxSize <= data.length &&
      ['isom', 'iso2', 'mp41', 'mp42', 'avc1', 'M4V ', 'MSNV'].includes(majorBrand);
    if (!isMp4) throw new BadRequestException('Upload an MP4 video.');
    const id = randomUUID();
    const url = await this.storage.putPublicObject(`landing/videos/${id}.mp4`, data, 'video/mp4');
    try {
      return await this.prisma.landingVideo.create({ data: { id, url }, select: { id: true, url: true } });
    } catch (error) {
      await this.storage.deleteObject(url).catch(() => undefined);
      throw error;
    }
  }

  @Delete(':id')
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  async remove(@Param('id', ParseUUIDPipe) id: string) {
    const video = await this.prisma.landingVideo.findUnique({ where: { id } });
    if (!video) throw new NotFoundException('Video not found.');
    const removed = await this.prisma.landingVideo.deleteMany({ where: { id } });
    if (removed.count && !video.url.startsWith("/landing/")) {
      await this.storage.deleteObject(video.url).catch(() => undefined);
    }
    return { removed: true };
  }
}

@Module({ imports: [StorageModule], controllers: [LandingMediaController, LandingOffersController] })
export class LandingMediaModule {}
