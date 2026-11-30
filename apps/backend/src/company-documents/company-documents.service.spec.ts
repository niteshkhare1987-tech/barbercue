import { PassThrough } from 'stream';
import { strFromU8, unzipSync } from 'fflate';
import { COMPANY_DOCUMENT_MAX_BYTES } from '@barbercue/shared';
import {
  PrivateObjectStorageService,
  type PrivateStorageDriver,
} from '../storage/private-object-storage.service';
import type { PrismaService } from '../prisma/prisma.service';
import { CompanyDocumentsService } from './company-documents.service';

class MemoryDriver implements PrivateStorageDriver {
  readonly objects = new Map<string, Buffer>();
  async put(key: string, body: Buffer) {
    this.objects.set(key, body);
  }
  async get(key: string) {
    return this.objects.get(key) ?? null;
  }
  async delete(key: string) {
    this.objects.delete(key);
  }
}

const PDF = Buffer.from('%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF');
const file = (buffer: Buffer, originalname = 'aoa.pdf') =>
  ({ buffer, size: buffer.length, originalname, mimetype: 'application/pdf' }) as Express.Multer.File;

function setup(driver: PrivateStorageDriver | null = new MemoryDriver()) {
  const tx = {
    companyDocument: {
      findFirst: jest.fn().mockResolvedValue(null),
      create: jest.fn().mockResolvedValue({ id: 'doc-1' }),
    },
    companyDocumentVersion: {
      create: jest.fn(({ data }) => Promise.resolve({ id: 'ver-1', ...data })),
    },
    auditLog: { create: jest.fn().mockResolvedValue({}) },
  };
  const prisma = {
    $transaction: jest.fn((fn: (t: typeof tx) => unknown) => fn(tx)),
    auditLog: tx.auditLog,
  } as unknown as PrismaService;
  const service = new CompanyDocumentsService(prisma, PrivateObjectStorageService.withDriver(driver));
  return { service, tx };
}

describe('CompanyDocumentsService', () => {
  it('stores a new document privately and audits the upload', async () => {
    const driver = new MemoryDriver();
    const { service, tx } = setup(driver);
    const result = await service.uploadToSlot('admin-1', 'AOA', file(PDF, 'AOA final.PDF'));
    expect(result).toEqual({ documentId: 'doc-1', versionId: 'ver-1', version: 1 });
    expect(driver.objects.size).toBe(1);
    const [key] = driver.objects.keys();
    expect(key).toMatch(/^company-documents\/[0-9a-f-]{36}$/);
    expect(tx.companyDocumentVersion.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ fileName: 'AOA final.pdf', mimeType: 'application/pdf', storageKey: key }),
    });
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ action: 'COMPANY_DOCUMENT_UPLOADED', entityType: 'COMPANY_DOCUMENT', actorUserId: 'admin-1' }),
    });
  });

  it('replacing adds the next version and audits it as a replacement', async () => {
    const { service, tx } = setup();
    tx.companyDocument.findFirst.mockResolvedValue({
      id: 'doc-1',
      type: 'PAN',
      title: null,
      versions: [{ id: 'ver-1', version: 1, sha256: 'other', fileName: 'old.pdf' }],
    });
    const result = await service.uploadToSlot('admin-1', 'PAN', file(PDF));
    expect(result.version).toBe(2);
    expect(tx.companyDocument.create).not.toHaveBeenCalled();
    expect(tx.auditLog.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        action: 'COMPANY_DOCUMENT_REPLACED',
        metadata: expect.objectContaining({ previousVersionId: 'ver-1', version: 2 }),
      }),
    });
  });

  it('refuses files whose bytes are not an allowed type, empty files and oversize files', async () => {
    const driver = new MemoryDriver();
    const { service } = setup(driver);
    await expect(service.uploadToSlot('a', 'AOA', file(Buffer.from('not really a pdf')))).rejects.toMatchObject({
      code: 'COMPANY_DOCUMENT_INVALID_FILE',
    });
    await expect(service.uploadToSlot('a', 'AOA', undefined)).rejects.toMatchObject({ code: 'COMPANY_DOCUMENT_INVALID_FILE' });
    const big = Buffer.concat([PDF, Buffer.alloc(COMPANY_DOCUMENT_MAX_BYTES)]);
    await expect(service.uploadToSlot('a', 'AOA', file(big))).rejects.toMatchObject({
      message: 'Files can be up to 10 MB.',
    });
    expect(driver.objects.size).toBe(0);
  });

  it('answers 503 when private storage is not configured', async () => {
    const { service } = setup(null);
    await expect(service.uploadToSlot('a', 'AOA', file(PDF))).rejects.toMatchObject({
      code: 'COMPANY_DOCUMENT_STORAGE_NOT_CONFIGURED',
    });
  });

  it('cleans up the stored object if the database write fails', async () => {
    const driver = new MemoryDriver();
    const { service, tx } = setup(driver);
    tx.companyDocumentVersion.create.mockRejectedValueOnce(new Error('db down'));
    await expect(service.uploadToSlot('a', 'GST_CERTIFICATE', file(PDF))).rejects.toThrow('db down');
    expect(driver.objects.size).toBe(0);
  });

  it('streams a valid ZIP and notes files missing from storage', async () => {
    const driver = new MemoryDriver();
    driver.objects.set('k1', PDF);
    driver.objects.set('k2', Buffer.from('second'));
    const { service } = setup(driver);
    const out = new PassThrough();
    const chunks: Buffer[] = [];
    out.on('data', (c: Buffer) => chunks.push(c));
    const ended = new Promise((r) => out.on('end', r));
    await service.streamZip(
      [
        { name: '01 AOA/aoa.pdf', storageKey: 'k1', createdAt: new Date('2026-01-02') },
        { name: 'Miscellaneous/Lease.pdf', storageKey: 'k2', createdAt: new Date('2026-01-02') },
        { name: 'Miscellaneous/Gone.pdf', storageKey: 'missing', createdAt: new Date('2026-01-02') },
      ],
      out,
    );
    await ended;
    const files = unzipSync(new Uint8Array(Buffer.concat(chunks)));
    expect(Object.keys(files).sort()).toEqual(['01 AOA/aoa.pdf', 'MISSING-FILES.txt', 'Miscellaneous/Lease.pdf']);
    expect(Buffer.from(files['01 AOA/aoa.pdf']).equals(PDF)).toBe(true);
    expect(strFromU8(files['MISSING-FILES.txt'])).toContain('Miscellaneous/Gone.pdf');
  });
});
