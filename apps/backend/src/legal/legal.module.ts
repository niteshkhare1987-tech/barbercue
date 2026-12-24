import { Module } from '@nestjs/common';
import { LegalController } from './legal.controller';
import { LegalService } from './legal.service';

/** Records who accepted which version of the terms (shop owners and customers). */
@Module({ controllers: [LegalController], providers: [LegalService] })
export class LegalModule {}
