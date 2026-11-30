import { Module } from '@nestjs/common';
import { StorageModule } from '../storage/storage.module';
import { CompanyDocumentsController } from './company-documents.controller';
import { CompanyDocumentsService } from './company-documents.service';

/** Admin portal: the company's statutory and banking documents (AOA, MOA, PAN, TAN, GST, bank, ...). */
@Module({
  imports: [StorageModule],
  controllers: [CompanyDocumentsController],
  providers: [CompanyDocumentsService],
})
export class CompanyDocumentsModule {}
