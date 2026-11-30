import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Post,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  COMPANY_DOCUMENT_MAX_BYTES,
  COMPANY_DOCUMENT_PATHS as P,
  COMPANY_DOCUMENT_ROLES,
  companyDocumentMiscTitleSchema,
  companyDocumentSlotTypeSchema,
  type AuthenticatedUser,
  type CompanyDocumentMiscTitleInput,
  type CompanyDocumentSlotType,
} from '@barbercue/shared';
import { CurrentUser } from '../auth/decorators/current-user.decorator';
import { Roles } from '../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../common/pipes/zod-validation.pipe';
import { contentDisposition } from './company-document-file';
import { CompanyDocumentsService } from './company-documents.service';

const uuid = new ParseUUIDPipe({ version: '4' });
// One byte over the limit reaches the service, which answers with a friendly 400 instead of multer's 413.
const upload = FileInterceptor('file', {
  storage: memoryStorage(),
  limits: { fileSize: COMPANY_DOCUMENT_MAX_BYTES + 1, files: 1, fields: 5 },
});

/** Admin → Company Documents. Every route: PLATFORM_ADMIN or CO_FOUNDER (admin session). */
@Controller(P.root)
@Roles(...COMPANY_DOCUMENT_ROLES)
export class CompanyDocumentsController {
  constructor(private readonly docs: CompanyDocumentsService) {}

  @Get()
  overview() {
    return this.docs.overview();
  }

  @Post(`${P.slots}/:type`)
  @UseInterceptors(upload)
  uploadToSlot(
    @CurrentUser() u: AuthenticatedUser,
    @Param('type', new ZodValidationPipe(companyDocumentSlotTypeSchema)) type: CompanyDocumentSlotType,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.docs.uploadToSlot(u.id, type, file);
  }

  @Post(P.misc)
  @UseInterceptors(upload)
  createMisc(
    @CurrentUser() u: AuthenticatedUser,
    @Body(new ZodValidationPipe(companyDocumentMiscTitleSchema)) b: CompanyDocumentMiscTitleInput,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.docs.createMisc(u.id, b.title, file);
  }

  @Post(`${P.misc}/:id`)
  @UseInterceptors(upload)
  replaceMisc(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', uuid) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.docs.replaceMisc(u.id, id, file);
  }

  @Delete(`${P.documents}/:id`)
  remove(@CurrentUser() u: AuthenticatedUser, @Param('id', uuid) id: string) {
    return this.docs.remove(u.id, id);
  }

  @Get(`${P.versions}/:id/${P.file}`)
  async file(
    @CurrentUser() u: AuthenticatedUser,
    @Param('id', uuid) id: string,
    @Query('download') download: string | undefined,
    @Res({ passthrough: true }) res: Response,
  ) {
    const mode = download === '1' ? 'download' : 'view';
    const f = await this.docs.file(u.id, id, mode);
    res.setHeader('Content-Type', f.mimeType);
    res.setHeader('Content-Disposition', contentDisposition(mode === 'view' ? 'inline' : 'attachment', f.fileName));
    res.setHeader('Content-Length', String(f.data.length));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'; img-src 'self'; style-src 'unsafe-inline'; sandbox");
    return new StreamableFile(f.data);
  }

  @Get(P.downloadAll)
  async downloadAll(@CurrentUser() u: AuthenticatedUser, @Res() res: Response) {
    // Everything that can fail with a JSON error (nothing uploaded, storage off) happens before headers go out.
    const { fileName, entries } = await this.docs.prepareZip(u.id);
    res.status(200);
    res.setHeader('Content-Type', 'application/zip');
    res.setHeader('Content-Disposition', contentDisposition('attachment', fileName));
    res.setHeader('Cache-Control', 'private, no-store');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    try {
      await this.docs.streamZip(entries, res);
    } catch {
      // Headers are already sent: cut the connection so the browser reports a failed download
      // rather than saving a truncated ZIP.
      res.destroy();
    }
  }
}
