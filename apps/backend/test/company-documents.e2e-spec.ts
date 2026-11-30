import { randomUUID } from 'crypto';
import { mkdtemp, rm } from 'fs/promises';
import { tmpdir } from 'os';
import { join } from 'path';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import { ThrottlerStorage } from '@nestjs/throttler';
import { strToU8, unzipSync, zipSync } from 'fflate';
import request from 'supertest';
import type { App } from 'supertest/types';
import { Role, SessionAudience, UserStatus } from '@barbercue/shared';
import { AppModule } from '../src/app.module';
import { AllExceptionsFilter } from '../src/common/filters/all-exceptions.filter';
import { TokenService } from '../src/auth/services/token.service';
import { PrismaService } from '../src/prisma/prisma.service';

/** Company Documents end to end, on a DISPOSABLE database (name ending in _e2e) and a temp storage folder. */
const DATABASE_URL = process.env.DATABASE_URL ?? '';
const parsed = (() => {
  try {
    return new URL(DATABASE_URL);
  } catch {
    return null;
  }
})();
const DISPOSABLE =
  !!parsed && ['localhost', '127.0.0.1'].includes(parsed.hostname) && parsed.pathname.endsWith('_e2e');
const maybe = DISPOSABLE ? describe : describe.skip;

const PNG = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==',
  'base64',
);
const pdf = (text: string) => Buffer.from(`%PDF-1.4\n% ${text}\n%%EOF`);
const DOCX = Buffer.from(zipSync({ '[Content_Types].xml': strToU8('<x/>'), 'word/document.xml': strToU8('<w/>') }));

/** supertest buffers binary bodies only when asked. */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
const binary = (res: any, cb: (err: Error | null, body: any) => void) => {
  const chunks: Buffer[] = [];
  res.on('data', (c: Buffer) => chunks.push(c));
  res.on('end', () => cb(null, Buffer.concat(chunks)));
};

maybe('Company documents (e2e, disposable database)', () => {
  let app: INestApplication<App>;
  let prisma: PrismaService;
  let storageDir: string;
  const run = randomUUID().slice(0, 8);
  const tok: Record<string, string> = {};
  const ids: Record<string, string> = {};
  const base = '/api/v1/admin/company-documents';
  const http = () => request(app.getHttpServer());
  const upload = (who: string, path: string, buf: Buffer, name: string, fields: Record<string, string> = {}) => {
    let r = http().post(`${base}/${path}`).set('Authorization', `Bearer ${tok[who]}`);
    for (const [k, v] of Object.entries(fields)) r = r.field(k, v);
    return r.attach('file', buf, { filename: name, contentType: 'application/octet-stream' });
  };
  const get = (who: string, path = '') => http().get(`${base}${path ? `/${path}` : ''}`).set('Authorization', `Bearer ${tok[who]}`);
  const auditCount = (action: string) =>
    prisma.auditLog.count({ where: { action: `COMPANY_DOCUMENT_${action}`, actorUserId: { in: Object.values(ids) } } });

  beforeAll(async () => {
    storageDir = await mkdtemp(join(tmpdir(), 'company-docs-e2e-'));
    process.env.PRIVATE_STORAGE_DIR = storageDir;
    const mod = await Test.createTestingModule({ imports: [AppModule] })
      .overrideProvider(ThrottlerStorage)
      .useValue({
        increment: () => Promise.resolve({ totalHits: 1, timeToExpire: 60, isBlocked: false, timeToBlockExpire: 0 }),
      })
      .compile();
    app = mod.createNestApplication();
    app.setGlobalPrefix('api/v1');
    app.useGlobalFilters(new AllExceptionsFilter());
    await app.init();
    prisma = app.get(PrismaService);
    const tokens = app.get(TokenService);
    const user = async (label: string, roles: Role[]) => {
      const u = await prisma.user.create({
        data: { email: `cdoc-${run}-${label}@example.test`, emailVerifiedAt: new Date(), status: UserStatus.ACTIVE, phone: null },
      });
      for (const role of roles) await prisma.userRole.create({ data: { userId: u.id, role, salonId: null } });
      tok[label] = tokens.signAccessToken(u.id, roles, SessionAudience.ADMIN);
      ids[label] = u.id;
    };
    await user('admin', [Role.PLATFORM_ADMIN]);
    await user('cofounder', [Role.CO_FOUNDER]);
    await user('viewer', [Role.PLATFORM_VIEWER]);
    await user('hr', [Role.HR_ADMIN]);
    await user('sales', [Role.SALES_ADMIN]);
    // A disposable DB may hold boxes from an earlier run: archive them so this run starts empty.
    await prisma.companyDocument.updateMany({ where: { removedAt: null }, data: { removedAt: new Date(), removedByUserId: ids.admin } });
  });

  afterAll(async () => {
    await app?.close();
    delete process.env.PRIVATE_STORAGE_DIR;
    if (storageDir) await rm(storageDir, { recursive: true, force: true });
  });

  it('refuses every role except platform admin and co-founder', async () => {
    for (const who of ['viewer', 'hr', 'sales']) {
      await get(who).expect(403);
      await upload(who, 'slots/AOA', pdf('x'), 'aoa.pdf').expect(403);
      await get(who, 'download-all').expect(403);
    }
    await http().get(base).expect(401);
    const overview = await get('cofounder').expect(200);
    expect(overview.body.storageConfigured).toBe(true);
    expect(overview.body.slots.map((s: { type: string }) => s.type)).toEqual(
      expect.arrayContaining(['AOA', 'MOA', 'INCORPORATION_CERTIFICATE', 'PAN', 'TAN', 'GST_CERTIFICATE', 'BANK_DETAILS']),
    );
    expect(overview.body.slots.every((s: { document: unknown }) => s.document === null)).toBe(true);
  });

  it('nothing to zip yet answers 404 as JSON', async () => {
    const r = await get('admin', 'download-all').expect(404);
    expect(r.body.error.code).toBe('COMPANY_DOCUMENT_NOT_FOUND');
  });

  it('uploads into a box and validates the bytes, not the name', async () => {
    const first = await upload('admin', 'slots/AOA', pdf(`aoa ${run}`), 'Articles.pdf').expect(201);
    expect(first.body.version).toBe(1);
    ids.aoaDoc = first.body.documentId;
    ids.aoaV1 = first.body.versionId;
    const fake = await upload('admin', 'slots/MOA', Buffer.from('MZ not a pdf at all'), 'moa.pdf').expect(400);
    expect(fake.body.error.code).toBe('COMPANY_DOCUMENT_INVALID_FILE');
    await upload('admin', 'slots/MOA', Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), 'moa.png').expect(400);
    await upload('admin', 'slots/NOT_A_BOX', pdf('x'), 'x.pdf').expect(404);
    const big = Buffer.concat([pdf('big'), Buffer.alloc(10 * 1024 * 1024)]);
    const tooBig = await upload('admin', 'slots/MOA', big, 'big.pdf');
    expect([400, 413]).toContain(tooBig.status);
    // Images and Word files are accepted; the stored name takes the detected extension.
    const pan = await upload('cofounder', 'slots/PAN', PNG, 'pan-card.jpeg').expect(201);
    ids.panV1 = pan.body.versionId;
    await upload('cofounder', 'slots/BOARD_RESOLUTION', DOCX, 'resolution.docx').expect(201);
    const overview = await get('admin').expect(200);
    const panSlot = overview.body.slots.find((s: { type: string }) => s.type === 'PAN');
    expect(panSlot.document.current).toMatchObject({ fileName: 'pan-card.png', mimeType: 'image/png', sizeBytes: PNG.length });
    expect(panSlot.document.current.uploadedBy.name).toBe(`cdoc-${run}-cofounder@example.test`);
    expect(await auditCount('UPLOADED')).toBe(3);
  });

  it('replacing keeps every earlier version downloadable', async () => {
    await upload('admin', 'slots/AOA', pdf(`aoa ${run}`), 'same.pdf').expect(409);
    const second = await upload('cofounder', 'slots/AOA', pdf(`aoa v2 ${run}`), 'Articles v2.pdf').expect(201);
    expect(second.body).toMatchObject({ documentId: ids.aoaDoc, version: 2 });
    const overview = await get('admin').expect(200);
    const aoa = overview.body.slots.find((s: { type: string }) => s.type === 'AOA').document;
    expect(aoa.current.fileName).toBe('Articles v2.pdf');
    expect(aoa.previous.map((v: { id: string }) => v.id)).toEqual([ids.aoaV1]);
    const old = await get('admin', `versions/${ids.aoaV1}/file?download=1`).buffer(true).parse(binary).expect(200);
    expect(old.headers['content-disposition']).toContain('attachment; filename="Articles.pdf"');
    expect(old.headers['cache-control']).toBe('private, no-store');
    expect((old.body as Buffer).equals(pdf(`aoa ${run}`))).toBe(true);
    const preview = await get('admin', `versions/${ids.panV1}/file`).buffer(true).parse(binary).expect(200);
    expect(preview.headers['content-type']).toContain('image/png');
    expect(preview.headers['content-disposition']).toMatch(/^inline;/);
    await get('viewer', `versions/${ids.panV1}/file`).expect(403);
    expect(await auditCount('REPLACED')).toBe(1);
    expect(await auditCount('DOWNLOADED')).toBe(1);
    expect(await auditCount('VIEWED')).toBe(1);
    // Versions are history: the database refuses to rewrite or delete them.
    await expect(prisma.$executeRawUnsafe('DELETE FROM "company_document_versions"')).rejects.toThrow(/append-only/);
  });

  it('holds many titled miscellaneous files, and removal archives without destroying files', async () => {
    const lease = await upload('admin', 'misc', pdf(`lease ${run}`), 'lease.pdf', { title: 'Office lease' }).expect(201);
    await upload('admin', 'misc', pdf(`nda ${run}`), 'nda.pdf', { title: 'Office lease' }).expect(201);
    await upload('admin', 'misc', pdf('x'), 'x.pdf', { title: '   ' }).expect(400);
    const replaced = await upload('admin', `misc/${lease.body.documentId}`, pdf(`lease v2 ${run}`), 'lease-2.pdf').expect(201);
    expect(replaced.body.version).toBe(2);
    let overview = await get('admin').expect(200);
    expect(overview.body.miscellaneous).toHaveLength(2);

    const removed = await http()
      .delete(`${base}/documents/${lease.body.documentId}`)
      .set('Authorization', `Bearer ${tok.cofounder}`)
      .expect(200);
    expect(removed.body.id).toBe(lease.body.documentId);
    await http().delete(`${base}/documents/${lease.body.documentId}`).set('Authorization', `Bearer ${tok.admin}`).expect(404);
    await http().delete(`${base}/documents/${ids.aoaDoc}`).set('Authorization', `Bearer ${tok.viewer}`).expect(403);
    overview = await get('admin').expect(200);
    expect(overview.body.miscellaneous).toHaveLength(1);
    expect(overview.body.archivedMiscellaneous[0]).toMatchObject({ id: lease.body.documentId, title: 'Office lease' });
    // The archived file is still there.
    await get('admin', `versions/${replaced.body.versionId}/file?download=1`).expect(200);
    expect(await auditCount('REMOVED')).toBe(1);
  });

  it('downloads every current document as one streamed ZIP', async () => {
    const r = await get('cofounder', 'download-all').buffer(true).parse(binary).expect(200);
    expect(r.headers['content-type']).toBe('application/zip');
    expect(r.headers['content-disposition']).toMatch(/^attachment; filename="fastque-company-documents-\d{4}-\d{2}-\d{2}\.zip"/);
    const files = unzipSync(new Uint8Array(r.body as Buffer));
    const names = Object.keys(files).sort();
    expect(names).toEqual([
      '01 Articles of Association (AOA)/Articles v2.pdf',
      '04 Company PAN/pan-card.png',
      '11 Board resolution (authorised signatory)/resolution.docx',
      'Miscellaneous/Office lease.pdf',
    ]);
    expect(Buffer.from(files['01 Articles of Association (AOA)/Articles v2.pdf']).equals(pdf(`aoa v2 ${run}`))).toBe(true);
    expect(Buffer.from(files['Miscellaneous/Office lease.pdf']).equals(pdf(`nda ${run}`))).toBe(true);
    expect(await auditCount('DOWNLOADED_ALL')).toBe(1);
  });
});
