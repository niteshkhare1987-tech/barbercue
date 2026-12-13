import { Body, Controller, Get, NotFoundException, Param, ParseUUIDPipe, Post, Put } from '@nestjs/common';
import { Role } from '@barbercue/shared';
import { z } from 'zod';
import { Public } from '../auth/decorators/public.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { PrismaService } from '../prisma/prisma.service';

const offerInput = z.object({
  title: z.string().trim().min(1).max(100),
  description: z.string().trim().max(240),
  published: z.boolean(),
});
type OfferInput = z.infer<typeof offerInput>;
const orderBy = [{ createdAt: 'desc' }, { id: 'asc' }] as const;

@Controller('landing/offers')
export class LandingOffersController {
  constructor(private readonly prisma: PrismaService) {}

  @Public()
  @Get()
  publicOffers() {
    return this.prisma.landingOffer.findMany({
      where: { published: true },
      orderBy: [...orderBy],
      select: { id: true, title: true, description: true },
    });
  }

  @Get('manage')
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  manage() {
    return this.prisma.landingOffer.findMany({ orderBy: [...orderBy] });
  }

  @Post()
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  create(@Body(new ZodValidationPipe(offerInput)) data: OfferInput) {
    return this.prisma.landingOffer.create({ data });
  }

  @Put(':id')
  @Roles(Role.PLATFORM_ADMIN, Role.CO_FOUNDER)
  async update(
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(offerInput)) data: OfferInput,
  ) {
    const result = await this.prisma.landingOffer.updateMany({ where: { id }, data });
    if (!result.count) throw new NotFoundException('Homepage offer not found.');
    return { id, ...data };
  }
}
