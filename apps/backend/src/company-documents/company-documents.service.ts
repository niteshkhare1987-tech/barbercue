import { createHash, randomUUID } from 'crypto';
import { once } from 'events';
import type { Writable } from 'stream';
import { HttpStatus, Injectable, Logger } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { Zip, ZipPassThrough, strToU8 } from 'fflate';
import {
  COMPANY_DOCUMENT_MAX_BYTES,
  COMPANY_DOCUMENT_MISC,
  COMPANY_DOCUMENT_SLOTS,
  companyDocumentSlotTypeSchema,
  type CompanyDocumentArchivedDto,
  type CompanyDocumentDto,
  type CompanyDocumentSlotType,
  type CompanyDocumentVersionDto,
  type CompanyDocumentsOverviewDto,
} from '@barbercue/shared';
import { AppException } from '../common/exceptions/app.exception';
import { PrismaService } from '../prisma/prisma.service';
import { PrivateObjectStorageService } from '../storage/private-object-storage.service';
import {
  cleanFileName,
  detectCompanyDocumentType,
  zipEntryName,
} from './company-document-file';

export const COMPANY_DOCUMENT_ERRORS = {
  INVALID_FILE: 'COMPANY_DOCUMENT_INVALID_FILE',
  NOT_FOUND: 'COMPANY_DOCUMENT_NOT_FOUND',
  CONFLICT: 'COMPANY_DOCUMENT_CONFLICT',
  STORAGE: 'COMPANY_DOCUMENT_STORAGE_NOT_CONFIGURED',
} as const;

const AUDIT_ENTITY = 'COMPANY_DOCUMENT';

type Tx = Prisma.TransactionClient;
type DocRow = Prisma.CompanyDocumentGetPayload<{ include: { versions: true } }>;
type VersionRow = DocRow['versions'][number];

export interface ZipEntry {
  name: string;
  storageKey: string;
  createdAt: Date;
}

const invalid = (message: string) =>
  new AppException(
    COMPANY_DOCUMENT_ERRORS.INVALID_FILE,
    message,
    HttpStatus.BAD_REQUEST,
  );
const notFound = (message = 'That document was not found.') =>
  new AppException(
    COMPANY_DOCUMENT_ERRORS.NOT_FOUND,
    message,
    HttpStatus.NOT_FOUND,
  );
const conflict = (message: string) =>
  new AppException(
    COMPANY_DOCUMENT_ERRORS.CONFLICT,
    message,
    HttpStatus.CONFLICT,
  );

/**
 * Company Documents: statutory and banking papers of the company. Files go to private object storage
 * (never a public URL); the database keeps metadata, versions and the storage key. Nothing here ever
 * deletes a stored file: replacing adds a version, removing archives the document.
 */
@Injectable()
export class CompanyDocumentsService {
  private readonly logger = new Logger(CompanyDocumentsService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly files: PrivateObjectStorageService,
  ) {}

  // ------------------------------------------------------------------ read

  async overview(): Promise<CompanyDocumentsOverviewDto> {
    const docs = await this.prisma.companyDocument.findMany({
      include: { versions: { orderBy: { version: 'desc' } } },
      orderBy: { createdAt: 'asc' },
    });
    const names = await this.names(
      docs.flatMap((d) => [
        d.removedByUserId,
        ...d.versions.map((v) => v.uploadedByUserId),
      ]),
    );
    const active = (d: DocRow) => !d.removedAt && d.versions.length > 0;
    const archivedOf = (list: DocRow[]) =>
      list
        .filter((d) => d.removedAt && d.versions.length > 0)
        .sort((a, b) => b.removedAt!.getTime() - a.removedAt!.getTime())
        .map((d) => this.archivedDto(d, names));
    return {
      storageConfigured: this.files.isConfigured,
      slots: COMPANY_DOCUMENT_SLOTS.map((slot) => {
        const ofType = docs.filter((d) => d.type === slot.type);
        const current = ofType.find(active);
        return {
          type: slot.type,
          label: slot.label,
          hint: slot.hint,
          document: current ? this.docDto(current, names) : null,
          archived: archivedOf(ofType),
        };
      }),
      miscellaneous: docs
        .filter((d) => d.type === COMPANY_DOCUMENT_MISC && active(d))
        .map((d) => this.docDto(d, names)),
      archivedMiscellaneous: archivedOf(
        docs.filter((d) => d.type === COMPANY_DOCUMENT_MISC),
      ),
    };
  }

  /** One stored file, for preview (inline) or download. Every call is audited. */
  async file(
    actorUserId: string,
    versionId: string,
    mode: 'view' | 'download',
  ) {
    const v = await this.prisma.companyDocumentVersion.findUnique({
      where: { id: versionId },
      include: { document: { select: { id: true, type: true, title: true } } },
    });
    if (!v) throw notFound();
    const data = await this.storage().get(v.storageKey);
    if (!data) throw notFound('The stored file is missing. Upload it again.');
    await this.audit(
      this.prisma,
      actorUserId,
      mode === 'view' ? 'VIEWED' : 'DOWNLOADED',
      v.document.id,
      {
        type: v.document.type,
        versionId: v.id,
        version: v.version,
        fileName: v.fileName,
      },
    );
    return { fileName: v.fileName, mimeType: v.mimeType, data };
  }

  // ----------------------------------------------------------------- write

  /** Uploads the first file into a box, or replaces the current one (the old file stays as a version). */
  async uploadToSlot(
    actorUserId: string,
    type: CompanyDocumentSlotType,
    file: Express.Multer.File | undefined,
  ): Promise<{ documentId: string; versionId: string; version: number }> {
    // Route params skip ZodValidationPipe (see its doc comment), so the box is checked here.
    if (!companyDocumentSlotTypeSchema.safeParse(type).success)
      throw notFound('There is no such document box.');
    const checked = this.check(file);
    return this.store(checked, async (tx, storageKey) => {
      const existing = await tx.companyDocument.findFirst({
        where: { type, removedAt: null },
        include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
      });
      if (existing)
        return this.addVersion(tx, actorUserId, existing, checked, storageKey);
      return this.createDocument(
        tx,
        actorUserId,
        type,
        null,
        checked,
        storageKey,
      );
    });
  }

  async createMisc(
    actorUserId: string,
    title: string,
    file: Express.Multer.File | undefined,
  ): Promise<{ documentId: string; versionId: string; version: number }> {
    const checked = this.check(file);
    return this.store(checked, (tx, storageKey) =>
      this.createDocument(
        tx,
        actorUserId,
        COMPANY_DOCUMENT_MISC,
        title,
        checked,
        storageKey,
      ),
    );
  }

  async replaceMisc(
    actorUserId: string,
    documentId: string,
    file: Express.Multer.File | undefined,
  ): Promise<{ documentId: string; versionId: string; version: number }> {
    const checked = this.check(file);
    return this.store(checked, async (tx, storageKey) => {
      const existing = await tx.companyDocument.findFirst({
        where: { id: documentId, type: COMPANY_DOCUMENT_MISC, removedAt: null },
        include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
      });
      if (!existing) throw notFound();
      return this.addVersion(tx, actorUserId, existing, checked, storageKey);
    });
  }

  /** Takes a document out of its box. Its files and versions are kept and stay downloadable. */
  async remove(
    actorUserId: string,
    documentId: string,
  ): Promise<{ id: string }> {
    return this.prisma.$transaction(async (tx) => {
      const doc = await tx.companyDocument.findUnique({
        where: { id: documentId },
        include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
      });
      if (!doc || doc.removedAt) throw notFound();
      const { count } = await tx.companyDocument.updateMany({
        where: { id: documentId, removedAt: null },
        data: { removedAt: new Date(), removedByUserId: actorUserId },
      });
      if (count === 0) throw notFound();
      await this.audit(tx, actorUserId, 'REMOVED', documentId, {
        type: doc.type,
        title: doc.title,
        currentVersionId: doc.versions[0]?.id ?? null,
        fileName: doc.versions[0]?.fileName ?? null,
      });
      return { id: documentId };
    });
  }

  // ------------------------------------------------------------- zip export

  /** The current file of every document in its box, named by box; audited once as DOWNLOADED_ALL. */
  async prepareZip(
    actorUserId: string,
  ): Promise<{ fileName: string; entries: ZipEntry[] }> {
    const docs = await this.prisma.companyDocument.findMany({
      where: { removedAt: null },
      include: { versions: { orderBy: { version: 'desc' }, take: 1 } },
      orderBy: { createdAt: 'asc' },
    });
    const used = new Set<string>();
    const entries: ZipEntry[] = [];
    COMPANY_DOCUMENT_SLOTS.forEach((slot, i) => {
      const v = docs.find((d) => d.type === slot.type)?.versions[0];
      if (!v) return;
      const folder = `${String(i + 1).padStart(2, '0')} ${slot.label}`;
      entries.push({
        name: zipEntryName(used, folder, v.fileName),
        storageKey: v.storageKey,
        createdAt: v.createdAt,
      });
    });
    for (const d of docs.filter((x) => x.type === COMPANY_DOCUMENT_MISC)) {
      const v = d.versions[0];
      if (!v) continue;
      const dot = v.fileName.lastIndexOf('.');
      const ext = dot > 0 ? v.fileName.slice(dot) : '';
      entries.push({
        name: zipEntryName(
          used,
          'Miscellaneous',
          `${d.title ?? 'Document'}${ext}`,
        ),
        storageKey: v.storageKey,
        createdAt: v.createdAt,
      });
    }
    if (!entries.length)
      throw notFound('No company documents have been uploaded yet.');
    this.storage();
    await this.audit(this.prisma, actorUserId, 'DOWNLOADED_ALL', 'ALL', {
      fileCount: entries.length,
      files: entries.map((e) => e.name),
    });
    const day = new Date().toISOString().slice(0, 10);
    return { fileName: `fastque-company-documents-${day}.zip`, entries };
  }

  /**
   * Streams the ZIP: one file is read from storage at a time and written straight to the response
   * (stored, not recompressed: PDFs, images and Office files are already compressed), so memory stays
   * at one document whatever the total size. A file missing from storage is listed in a note inside
   * the ZIP instead of failing the whole download.
   */
  async streamZip(entries: ZipEntry[], out: Writable): Promise<void> {
    const zip = new Zip();
    const finished = new Promise<void>((resolve, reject) => {
      zip.ondata = (err, chunk, final) => {
        if (err) return reject(err);
        if (!out.destroyed) out.write(Buffer.from(chunk));
        if (final) resolve();
      };
    });
    const missing: string[] = [];
    for (const entry of entries) {
      if (out.destroyed) break;
      const data = await this.files.get(entry.storageKey);
      if (!data) {
        missing.push(entry.name);
        continue;
      }
      const f = new ZipPassThrough(entry.name);
      f.mtime = entry.createdAt;
      zip.add(f);
      f.push(
        new Uint8Array(data.buffer, data.byteOffset, data.byteLength),
        true,
      );
      if (out.writableNeedDrain && !out.destroyed) await once(out, 'drain');
    }
    if (missing.length) {
      this.logger.warn(
        `Company documents ZIP: ${missing.length} stored file(s) missing.`,
      );
      const note = new ZipPassThrough('MISSING-FILES.txt');
      zip.add(note);
      note.push(
        strToU8(
          `These files could not be read from storage:\r\n${missing.join('\r\n')}\r\n`,
        ),
        true,
      );
    }
    zip.end();
    await finished;
    out.end();
  }

  // --------------------------------------------------------------- helpers

  private storage(): PrivateObjectStorageService {
    if (!this.files.isConfigured)
      throw new AppException(
        COMPANY_DOCUMENT_ERRORS.STORAGE,
        'Document uploads are not available because private file storage is not configured on the server.',
        HttpStatus.SERVICE_UNAVAILABLE,
      );
    return this.files;
  }

  private check(file: Express.Multer.File | undefined) {
    if (!file?.buffer?.length) throw invalid('Choose a file to upload.');
    if (
      file.size > COMPANY_DOCUMENT_MAX_BYTES ||
      file.buffer.length > COMPANY_DOCUMENT_MAX_BYTES
    )
      throw invalid('Files can be up to 10 MB.');
    const mimeType = detectCompanyDocumentType(file.buffer);
    if (!mimeType)
      throw invalid(
        'Upload a PDF, JPG, PNG or WebP image, or a Word (.docx) or Excel (.xlsx) file.',
      );
    return {
      buffer: file.buffer,
      mimeType,
      sizeBytes: file.buffer.length,
      fileName: cleanFileName(file.originalname, mimeType),
      sha256: createHash('sha256').update(file.buffer).digest('hex'),
    };
  }

  /** Writes the bytes first, then the rows; if the rows fail, the just-written object is cleaned up. */
  private async store<T>(
    checked: ReturnType<CompanyDocumentsService['check']>,
    write: (tx: Tx, storageKey: string) => Promise<T>,
  ): Promise<T> {
    const storage = this.storage();
    const storageKey = `company-documents/${randomUUID()}`;
    await storage.put(storageKey, checked.buffer, checked.mimeType);
    try {
      return await this.prisma.$transaction((tx) => write(tx, storageKey));
    } catch (err) {
      await storage.delete(storageKey);
      if (
        err instanceof Prisma.PrismaClientKnownRequestError &&
        err.code === 'P2002'
      )
        throw conflict(
          'Someone else changed this document at the same moment. Refresh and try again.',
        );
      throw err;
    }
  }

  private async createDocument(
    tx: Tx,
    actorUserId: string,
    type: string,
    title: string | null,
    checked: ReturnType<CompanyDocumentsService['check']>,
    storageKey: string,
  ) {
    const doc = await tx.companyDocument.create({
      data: { type, title, createdByUserId: actorUserId },
    });
    const v = await tx.companyDocumentVersion.create({
      data: this.versionData(doc.id, 1, actorUserId, checked, storageKey),
    });
    await this.audit(tx, actorUserId, 'UPLOADED', doc.id, {
      type,
      title,
      versionId: v.id,
      version: 1,
      fileName: v.fileName,
      sizeBytes: v.sizeBytes,
      sha256: v.sha256,
    });
    return { documentId: doc.id, versionId: v.id, version: 1 };
  }

  private async addVersion(
    tx: Tx,
    actorUserId: string,
    doc: DocRow,
    checked: ReturnType<CompanyDocumentsService['check']>,
    storageKey: string,
  ) {
    const latest = doc.versions[0];
    if (latest?.sha256 === checked.sha256)
      throw conflict(
        'This file is already the current version of this document.',
      );
    const version = (latest?.version ?? 0) + 1;
    const v = await tx.companyDocumentVersion.create({
      data: this.versionData(doc.id, version, actorUserId, checked, storageKey),
    });
    await this.audit(tx, actorUserId, 'REPLACED', doc.id, {
      type: doc.type,
      title: doc.title,
      versionId: v.id,
      version,
      fileName: v.fileName,
      sizeBytes: v.sizeBytes,
      sha256: v.sha256,
      previousVersionId: latest?.id ?? null,
      previousFileName: latest?.fileName ?? null,
    });
    return { documentId: doc.id, versionId: v.id, version };
  }

  private versionData(
    documentId: string,
    version: number,
    actorUserId: string,
    checked: ReturnType<CompanyDocumentsService['check']>,
    storageKey: string,
  ): Prisma.CompanyDocumentVersionUncheckedCreateInput {
    return {
      documentId,
      version,
      fileName: checked.fileName,
      mimeType: checked.mimeType,
      sizeBytes: checked.sizeBytes,
      sha256: checked.sha256,
      storageKey,
      uploadedByUserId: actorUserId,
    };
  }

  private async audit(
    db: Tx | PrismaService,
    actorUserId: string,
    action: string,
    entityId: string,
    metadata: Record<string, unknown>,
  ): Promise<void> {
    await db.auditLog.create({
      data: {
        actorUserId,
        action: `COMPANY_DOCUMENT_${action}`,
        entityType: AUDIT_ENTITY,
        entityId,
        metadata: metadata as Prisma.InputJsonValue,
      },
    });
  }

  private async names(
    userIds: Array<string | null>,
  ): Promise<Map<string, string>> {
    const ids = [...new Set(userIds.filter((v): v is string => !!v))];
    if (!ids.length) return new Map();
    const users = await this.prisma.user.findMany({
      where: { id: { in: ids } },
      select: {
        id: true,
        email: true,
        phone: true,
        employeeProfile: { select: { fullName: true } },
      },
    });
    return new Map(
      users.map((u) => [
        u.id,
        u.employeeProfile?.fullName ?? u.email ?? u.phone ?? 'FastQue admin',
      ]),
    );
  }

  private versionDto(
    v: VersionRow,
    names: Map<string, string>,
  ): CompanyDocumentVersionDto {
    return {
      id: v.id,
      version: v.version,
      fileName: v.fileName,
      mimeType: v.mimeType,
      sizeBytes: v.sizeBytes,
      uploadedAt: v.createdAt.toISOString(),
      uploadedBy: {
        id: v.uploadedByUserId,
        name: names.get(v.uploadedByUserId) ?? 'FastQue admin',
      },
    };
  }

  private docDto(d: DocRow, names: Map<string, string>): CompanyDocumentDto {
    const [current, ...previous] = d.versions.map((v) =>
      this.versionDto(v, names),
    );
    return {
      id: d.id,
      type: d.type as CompanyDocumentDto['type'],
      title: d.title,
      current,
      previous,
    };
  }

  private archivedDto(
    d: DocRow,
    names: Map<string, string>,
  ): CompanyDocumentArchivedDto {
    return {
      id: d.id,
      title: d.title,
      removedAt: d.removedAt!.toISOString(),
      removedBy: d.removedByUserId
        ? {
            id: d.removedByUserId,
            name: names.get(d.removedByUserId) ?? 'FastQue admin',
          }
        : null,
      versions: d.versions.map((v) => this.versionDto(v, names)),
    };
  }
}
