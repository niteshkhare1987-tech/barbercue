import { createHash } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  CatalogErrorCode,
  InventoryErrorCode,
  InventorySuiteErrorCode as Code,
  SENSITIVE_STOCK_KINDS,
  SIMILAR_NAME,
  STOCK_IMPORT_MAX_ROWS,
  mayApproveStock,
  nameSimilarity,
  normalizeBarcode,
  parseInvoiceText,
  quickAddProductSchema,
  type ApprovalDecisionInput,
  type DuplicateCandidateDto,
  type DuplicatesQuery,
  type InventoryBatchDto,
  type InventoryProductDetailsInput,
  type InventoryProductDto,
  type InvoiceDraftDto,
  type QuickAddProductInput,
  type SetUnknownCostInput,
  type StockActionInput,
  type StockActionResultDto,
  type StockApprovalDto,
  type StockImportPreviewDto,
  type StockImportResultDto,
  type UpdateBatchInput,
} from '@barbercue/shared';
import { Prisma } from '@prisma/client';
import { AppException } from '../../common/exceptions/app.exception';
import { SalonAccessService } from '../../common/salon-access/salon-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { detectImageMimeType } from '../../storage/image-signature';
import { InventoryService, movementRelations } from '../inventory.service';
import { readSpreadsheet } from '../upload/spreadsheet-reader';
import {
  TX,
  assertEnough,
  audit,
  cost,
  dayDate,
  dec,
  fail,
  hashOf,
  isUnique,
  isoDay,
  lockProducts,
  normalName,
  notFound,
  once,
  postEntry,
  q3,
  requireKey,
  trimmed,
  type Tx,
} from './inventory-kit';
import { InvoiceOcrService } from './ocr.service';
import { parseStockSheet, type ParsedImport } from './stock-import';
import { personNames } from './stock-reader';

const approvalInclude = {
  product: { select: { name: true, unit: true, customUnitName: true } },
} satisfies Prisma.InventoryApprovalInclude;
type ApprovalRow = Prisma.InventoryApprovalGetPayload<{
  include: typeof approvalInclude;
}>;

/** Adding products, keeping their details right, and single stock changes with their approvals. */
@Injectable()
export class InventoryProductsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalonAccessService,
    private readonly inventory: InventoryService,
    private readonly ocr: InvoiceOcrService,
  ) {}

  // ---------- Duplicates ----------

  async duplicates(
    userId: string,
    salonId: string,
    q: DuplicatesQuery,
  ): Promise<DuplicateCandidateDto[]> {
    await this.access.assertInventoryAccess(userId, salonId);
    return this.findDuplicates(this.prisma, salonId, q);
  }

  private async findDuplicates(
    db: Pick<Tx, 'inventoryProduct'>,
    salonId: string,
    q: DuplicatesQuery,
  ): Promise<DuplicateCandidateDto[]> {
    const parsed = q.barcode ? normalizeBarcode(q.barcode) : null;
    const code = parsed?.ok ? parsed.code : null;
    const sku = q.sku?.trim().toUpperCase() || null;
    if (!q.name && !sku && !code) return [];
    const rows = await db.inventoryProduct.findMany({
      where: { salonId, isActive: true },
      select: {
        id: true,
        name: true,
        brand: true,
        sku: true,
        stockOnHand: true,
        unit: true,
        customUnitName: true,
        imageUrl: true,
        globalProduct: {
          select: {
            brand: true,
            barcodes: { select: { code: true } },
            images: {
              select: { url: true },
              orderBy: { sortOrder: 'asc' },
              take: 1,
            },
          },
        },
      },
    });
    const out: (DuplicateCandidateDto & { score: number })[] = [];
    for (const r of rows) {
      let match: DuplicateCandidateDto['match'] | null = null;
      let score = 0;
      if (code && r.globalProduct?.barcodes.some((b) => b.code === code)) {
        match = 'BARCODE';
        score = 4;
      } else if (sku && r.sku === sku) {
        match = 'SKU';
        score = 3;
      } else if (q.name) {
        const s = nameSimilarity(q.name, r.name);
        if (s === 1) match = 'NAME';
        else if (s >= SIMILAR_NAME) match = 'SIMILAR';
        score = s;
      }
      if (match)
        out.push({
          id: r.id,
          name: r.name,
          brand: r.brand ?? r.globalProduct?.brand ?? null,
          sku: r.sku,
          stockOnHand: q3(r.stockOnHand),
          unit: r.unit,
          customUnitName: r.customUnitName,
          imageUrl: r.imageUrl ?? r.globalProduct?.images[0]?.url ?? null,
          match,
          score,
        });
    }
    return out
      .sort((a, b) => b.score - a.score)
      .slice(0, 5)
      .map(({ score: _s, ...d }) => (void _s, d));
  }

  // ---------- Add product ----------

  /**
   * Creates the product and, when there is stock, its first ledger entry, in one step. The product's
   * id comes from the request's key, so a repeated request finds the product instead of adding it
   * again. Adding is one at a time per shop, so two phones cannot both slip past the duplicate check.
   */
  async quickAdd(
    userId: string,
    salonId: string,
    rawKey: string | undefined,
    raw: QuickAddProductInput,
  ): Promise<{ product: InventoryProductDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const input = quickAddProductSchema.parse(raw);
    const id = productIdFor(salonId, key);
    const requestHash = hashOf(input);
    const existing = async () => {
      const p = await this.prisma.inventoryProduct.findFirst({
        where: { id, salonId },
        select: { id: true },
      });
      if (!p) return null;
      const log = await this.prisma.auditLog.findFirst({
        where: {
          entityType: 'InventoryProduct',
          entityId: id,
          action: 'INVENTORY_PRODUCT_CREATED',
        },
        select: { metadata: true },
      });
      return {
        requestHash: String(
          (log?.metadata as { requestHash?: string } | null)?.requestHash ??
            requestHash,
        ),
      };
    };
    let created: boolean;
    try {
      ({ created } = await once(existing, requestHash, async () => {
        await this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw(
            Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`inventory-add:${salonId}`}))::text`,
          );
          const duplicates = await this.findDuplicates(tx, salonId, {
            name: input.name,
            sku: input.sku ?? undefined,
            barcode: input.barcode ?? undefined,
          });
          // A similar name is a warning a person can overrule; the same SKU never can be saved twice.
          const blocking = duplicates.filter(
            (d) =>
              d.match === 'SKU' ||
              (!input.allowDuplicate && d.match !== 'SIMILAR'),
          );
          if (blocking.length)
            throw fail(
              Code.DUPLICATE_PRODUCT,
              `${blocking[0].name} is already in your inventory. Add stock to it instead.`,
              HttpStatus.CONFLICT,
              { duplicates: blocking },
            );
          const catalog = await this.catalogProduct(tx, userId, salonId, input);
          const categoryId =
            (await this.own(
              tx,
              'inventoryCategory',
              salonId,
              input.categoryId,
            )) ??
            (await this.byName(
              tx,
              'inventoryCategory',
              salonId,
              input.categoryName,
            ));
          const supplierId =
            (await this.own(
              tx,
              'inventorySupplier',
              salonId,
              input.supplierId,
            )) ??
            (await this.byName(
              tx,
              'inventorySupplier',
              salonId,
              input.supplierName,
            ));
          await tx.inventoryProduct.create({
            data: {
              id,
              salonId,
              globalProductId: catalog,
              name: input.name,
              normalizedName: normalName(input.name),
              unit: input.unit,
              ...this.details(input),
              usage: input.usage,
              categoryId,
              supplierId,
            },
          });
          if (input.quantity > 0) {
            const unitCost =
              input.unitCost == null ? null : dec(input.unitCost.toFixed(4));
            await postEntry(tx, {
              salonId,
              productId: id,
              actorUserId: userId,
              kind: supplierId ? 'PURCHASE' : 'OPENING',
              delta: dec(input.quantity.toFixed(3)),
              unitCost,
              costUnknown: unitCost === null,
              supplierId,
              reference: trimmed(input.invoiceNumber),
              reason: input.purchasedOn
                ? `Bought on ${input.purchasedOn}`
                : null,
              batchNumber: input.batchNumber,
              manufacturedOn: dayDate(input.manufacturedOn),
              expiryDate: dayDate(input.expiryDate),
              key: `add:${id}`,
            });
          }
          await audit(
            tx,
            userId,
            'INVENTORY_PRODUCT_CREATED',
            'InventoryProduct',
            id,
            {
              salonId,
              unit: input.unit,
              requestHash,
            },
          );
        }, TX);
        return { requestHash };
      }));
    } catch (error) {
      if (isUnique(error))
        throw fail(
          InventoryErrorCode.PRODUCT_EXISTS,
          'A product with this SKU or barcode is already in your inventory, perhaps among the archived ones.',
        );
      throw error;
    }
    return { product: await this.inventory.getProduct(salonId, id), created };
  }

  /** The shared catalog entry for a barcode: the known one, or a new one waiting for FastQue's check. */
  private async catalogProduct(
    tx: Tx,
    userId: string,
    salonId: string,
    input: Pick<
      QuickAddProductInput,
      | 'barcode'
      | 'globalProductId'
      | 'name'
      | 'brand'
      | 'mrp'
      | 'imageUrl'
      | 'hsnCode'
      | 'gstRatePercent'
    >,
  ): Promise<string | null> {
    if (input.barcode) {
      const b = normalizeBarcode(input.barcode);
      if (!b.ok)
        throw fail(
          CatalogErrorCode.INVALID_BARCODE,
          b.reason,
          HttpStatus.BAD_REQUEST,
        );
      const known = await tx.globalProductBarcode.findUnique({
        where: { code: b.code },
        select: { product: { select: { id: true, verificationStatus: true } } },
      });
      if (known) {
        if (known.product.verificationStatus === 'REJECTED')
          throw fail(
            CatalogErrorCode.NOT_USABLE,
            'FastQue has marked this barcode as not usable. Save the product without it.',
          );
        return known.product.id;
      }
      const product = await tx.globalProduct.create({
        data: {
          name: input.name,
          normalizedName: normalName(input.name),
          brand: trimmed(input.brand),
          mrp: input.mrp?.toFixed(2) ?? null,
          hsnCode: input.hsnCode ?? null,
          gstRatePercent: input.gstRatePercent?.toFixed(2) ?? null,
          currency: input.mrp != null ? 'INR' : null,
          dataSource: 'SALON_SUBMITTED',
          verificationStatus: 'PENDING',
          submittedBySalonId: salonId,
          createdByUserId: userId,
          barcodes: {
            create: { code: b.code, display: b.display, format: b.format },
          },
          ...(input.imageUrl
            ? { images: { create: { url: input.imageUrl, sortOrder: 0 } } }
            : {}),
        },
        select: { id: true },
      });
      return product.id;
    }
    if (!input.globalProductId) return null;
    const row = await tx.globalProduct.findFirst({
      where: {
        id: input.globalProductId,
        verificationStatus: { not: 'REJECTED' },
        OR: [{ visibility: 'GLOBAL' }, { ownerSalonId: salonId }],
      },
      select: { id: true },
    });
    if (!row) throw notFound('That catalog product');
    return row.id;
  }

  private async own(
    tx: Tx,
    table: 'inventoryCategory' | 'inventorySupplier',
    salonId: string,
    id: string | null | undefined,
  ): Promise<string | null> {
    if (!id) return null;
    const where = { id, salonId };
    const n =
      table === 'inventoryCategory'
        ? await tx.inventoryCategory.count({ where })
        : await tx.inventorySupplier.count({ where });
    if (!n)
      throw notFound(
        table === 'inventoryCategory' ? 'That category' : 'That supplier',
      );
    return id;
  }

  private async byName(
    tx: Tx,
    table: 'inventoryCategory' | 'inventorySupplier',
    salonId: string,
    name: string | null | undefined,
  ): Promise<string | null> {
    const clean = name?.trim();
    if (!clean) return null;
    const args = {
      where: {
        salonId_normalizedName: {
          salonId,
          normalizedName: clean.toLocaleLowerCase('en-US'),
        },
      },
      create: {
        salonId,
        name: clean,
        normalizedName: clean.toLocaleLowerCase('en-US'),
      },
      update: {},
      select: { id: true },
    };
    return (
      table === 'inventoryCategory'
        ? await tx.inventoryCategory.upsert(args)
        : await tx.inventorySupplier.upsert(args)
    ).id;
  }

  private details(i: InventoryProductDetailsInput) {
    const set = <T>(k: keyof InventoryProductDetailsInput, v: T) =>
      i[k] === undefined ? {} : { [k]: v };
    return {
      ...set('brand', trimmed(i.brand)),
      ...set('imageUrl', trimmed(i.imageUrl)),
      ...set('sku', trimmed(i.sku)?.toUpperCase() ?? null),
      ...set('customUnitName', trimmed(i.customUnitName)),
      ...set('purchaseUnitName', trimmed(i.purchaseUnitName)),
      ...set(
        'unitsPerPurchaseUnit',
        i.unitsPerPurchaseUnit?.toFixed(3) ?? null,
      ),
      ...set('contentSize', i.contentSize?.toFixed(3) ?? null),
      ...set('contentUnit', i.contentUnit ?? null),
      ...set('reorderThreshold', (i.reorderThreshold ?? 0).toFixed(3)),
      ...set('reorderQuantity', i.reorderQuantity?.toFixed(3) ?? null),
      ...set('shelfLifeAfterOpeningDays', i.shelfLifeAfterOpeningDays ?? null),
      ...set('sellingPrice', i.sellingPrice?.toFixed(2) ?? null),
      ...set('mrp', i.mrp?.toFixed(2) ?? null),
      ...set('hsnCode', i.hsnCode ?? null),
      ...set('gstRatePercent', i.gstRatePercent?.toFixed(2) ?? null),
      ...set('discountPercent', i.discountPercent?.toFixed(2) ?? null),
      ...set('storageLocation', trimmed(i.storageLocation)),
      ...set('usage', i.usage),
    };
  }

  /** Details only: a quantity cannot be sent here at all. */
  async updateDetails(
    userId: string,
    salonId: string,
    productId: string,
    input: InventoryProductDetailsInput,
  ): Promise<InventoryProductDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    if (!!input.contentSize !== !!input.contentUnit)
      throw fail(
        InventoryErrorCode.INVALID_MOVEMENT,
        'Give both how much one unit contains and its unit, or neither.',
        HttpStatus.BAD_REQUEST,
      );
    try {
      await this.prisma.$transaction(async (tx) => {
        await this.own(tx, 'inventoryCategory', salonId, input.categoryId);
        await this.own(tx, 'inventorySupplier', salonId, input.supplierId);
        const { count } = await tx.inventoryProduct.updateMany({
          where: { id: productId, salonId },
          data: {
            ...this.details(input),
            ...(input.categoryId !== undefined
              ? { categoryId: input.categoryId }
              : {}),
            ...(input.supplierId !== undefined
              ? { supplierId: input.supplierId }
              : {}),
          },
        });
        if (!count) throw notFound('That product');
        // Opened containers follow the new shelf life; the batch trigger works out the date.
        if (input.shelfLifeAfterOpeningDays !== undefined)
          await tx.$executeRaw(
            Prisma.sql`UPDATE "inventory_batches" SET "openedOn" = "openedOn" WHERE "productId" = ${productId} AND "openedOn" IS NOT NULL AND "remaining" > 0`,
          );
        await audit(
          tx,
          userId,
          'INVENTORY_PRODUCT_UPDATED',
          'InventoryProduct',
          productId,
          {
            salonId,
            changedFields: Object.keys(input),
          },
        );
      }, TX);
    } catch (error) {
      if (isUnique(error))
        throw fail(
          InventoryErrorCode.PRODUCT_EXISTS,
          'Another product already uses this SKU, or the same catalog product with this use.',
        );
      throw error;
    }
    return this.inventory.getProduct(salonId, productId);
  }

  // ---------- Batches and unknown cost ----------

  /** Corrects a batch's dates, or opens part of it: the opened amount becomes its own batch. */
  async updateBatch(
    userId: string,
    salonId: string,
    batchId: string,
    input: UpdateBatchInput,
  ): Promise<InventoryBatchDto[]> {
    await this.access.assertInventoryAccess(userId, salonId);
    const productId = await this.prisma.$transaction(async (tx) => {
      const found = await tx.inventoryBatch.findFirst({
        where: { id: batchId, salonId },
        select: { productId: true },
      });
      if (!found) throw notFound('That batch');
      await lockProducts(tx, salonId, [found.productId]);
      const batch = await tx.inventoryBatch.findUniqueOrThrow({
        where: { id: batchId },
      });
      const data = {
        ...(input.batchNumber !== undefined
          ? { batchNumber: trimmed(input.batchNumber) }
          : {}),
        ...(input.manufacturedOn !== undefined
          ? { manufacturedOn: dayDate(input.manufacturedOn) }
          : {}),
        ...(input.expiryDate !== undefined
          ? { expiryDate: dayDate(input.expiryDate) }
          : {}),
        ...(input.openedOn !== undefined
          ? { openedOn: dayDate(input.openedOn) }
          : {}),
      };
      const part = input.openedOn ? input.openedQuantity : null;
      if (part && batch.remaining.lessThan(part))
        throw fail(
          Code.TOO_MUCH,
          `Only ${Number(batch.remaining)} are left in this batch.`,
        );
      if (part && batch.remaining.greaterThan(part)) {
        await tx.inventoryBatch.update({
          where: { id: batchId },
          data: { remaining: batch.remaining.minus(part) },
        });
        await tx.inventoryBatch.create({
          data: {
            salonId,
            productId: batch.productId,
            sourceMovementId: batch.sourceMovementId,
            batchNumber: batch.batchNumber,
            manufacturedOn: batch.manufacturedOn,
            expiryDate: batch.expiryDate,
            unitCost: batch.unitCost,
            receivedAt: batch.receivedAt,
            ...data,
            receivedQuantity: part.toFixed(3),
            remaining: part.toFixed(3),
          },
        });
      } else await tx.inventoryBatch.update({ where: { id: batchId }, data });
      await audit(
        tx,
        userId,
        'INVENTORY_BATCH_UPDATED',
        'InventoryBatch',
        batchId,
        {
          salonId,
          productId: batch.productId,
          before: {
            expiryDate: isoDay(batch.expiryDate),
            openedOn: isoDay(batch.openedOn),
          },
          change: input,
        },
      );
      return batch.productId;
    }, TX);
    return this.batches(salonId, productId);
  }

  private async batches(
    salonId: string,
    productId: string,
  ): Promise<InventoryBatchDto[]> {
    const [{ today }] = await this.prisma.$queryRaw<Array<{ today: Date }>>(
      Prisma.sql`SELECT "fastque_inventory_today"(${salonId}) AS "today"`,
    );
    const rows = await this.prisma.inventoryBatch.findMany({
      where: { productId, salonId, remaining: { gt: 0 } },
      orderBy: [
        { useBy: { sort: 'asc', nulls: 'last' } },
        { receivedAt: 'asc' },
      ],
    });
    return rows.map((b) => ({
      id: b.id,
      batchNumber: b.batchNumber,
      manufacturedOn: isoDay(b.manufacturedOn),
      expiryDate: isoDay(b.expiryDate),
      openedOn: isoDay(b.openedOn),
      useBy: isoDay(b.useBy),
      expired: !!b.useBy && b.useBy < today,
      unitCost: cost(b.unitCost),
      receivedQuantity: q3(b.receivedQuantity),
      remaining: q3(b.remaining),
      receivedAt: b.receivedAt.toISOString(),
    }));
  }

  /** Fills in a cost nobody knew. A known cost is never changed here: it only moves with deliveries. */
  async setUnknownCost(
    userId: string,
    salonId: string,
    productId: string,
    input: SetUnknownCostInput,
  ): Promise<InventoryProductDto> {
    await this.access.assertInventoryAccess(userId, salonId, 'OWNER');
    await this.prisma.$transaction(async (tx) => {
      const p = (await lockProducts(tx, salonId, [productId])).get(productId)!;
      if (!p.costUnknown)
        throw fail(
          Code.COST_ALREADY_KNOWN,
          'The cost of this product is already known. It changes with the next purchase.',
        );
      await tx.$executeRaw(
        Prisma.sql`SELECT set_config('fastque.inventory_movement_write', 'on', true)`,
      );
      await tx.$executeRaw(
        Prisma.sql`UPDATE "inventory_products" SET "averageUnitCost" = ${input.unitCost}, "costUnknown" = false, "updatedAt" = now() WHERE "id" = ${productId}`,
      );
      await tx.$executeRaw(
        Prisma.sql`SELECT set_config('fastque.inventory_movement_write', 'off', true)`,
      );
      await tx.inventoryBatch.updateMany({
        where: { productId, unitCost: null },
        data: { unitCost: input.unitCost.toFixed(2) },
      });
      await audit(
        tx,
        userId,
        'INVENTORY_COST_SET',
        'InventoryProduct',
        productId,
        {
          salonId,
          before: p.averageUnitCost.toFixed(4),
          unitCost: input.unitCost.toFixed(2),
        },
      );
    }, TX);
    return this.inventory.getProduct(salonId, productId);
  }

  // ---------- Import and drafts ----------

  private readSheet(
    file: { buffer: Buffer; originalname: string } | undefined,
  ): {
    parsed: ParsedImport;
    fileHash: string;
  } {
    if (!file?.buffer?.length)
      throw fail(
        Code.FILE_INVALID,
        'Choose an Excel (.xlsx) or CSV file.',
        HttpStatus.BAD_REQUEST,
      );
    const book = readSpreadsheet(file.buffer, file.originalname);
    const parsed = book.sheets
      .map((s) =>
        parseStockSheet(
          s.rows.map((r) => Array.from(r, (c) => c?.text ?? null)),
        ),
      )
      .find((p) => p?.rows.length);
    if (!parsed)
      throw fail(
        Code.FILE_INVALID,
        'No products found. The first row needs a "Name" column; Unit, Quantity and Unit cost are read too.',
        HttpStatus.BAD_REQUEST,
      );
    if (parsed.rows.length > STOCK_IMPORT_MAX_ROWS)
      throw fail(
        Code.FILE_INVALID,
        `A file can hold ${STOCK_IMPORT_MAX_ROWS} products. Split it into smaller files.`,
        HttpStatus.BAD_REQUEST,
      );
    return {
      parsed,
      fileHash: createHash('sha256').update(file.buffer).digest('hex'),
    };
  }

  async importPreview(
    userId: string,
    salonId: string,
    file: { buffer: Buffer; originalname: string } | undefined,
  ): Promise<StockImportPreviewDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    const { parsed, fileHash } = this.readSheet(file);
    return { fileHash, ...(await this.previewRows(salonId, parsed)) };
  }

  private async previewRows(
    salonId: string,
    parsed: ParsedImport,
  ): Promise<Omit<StockImportPreviewDto, 'fileHash'>> {
    const mine = await this.prisma.inventoryProduct.findMany({
      where: { salonId, isActive: true },
      select: {
        id: true,
        name: true,
        sku: true,
        globalProduct: { select: { barcodes: { select: { code: true } } } },
      },
    });
    const seen = new Map<string, number>();
    const rows = parsed.rows.map((r) => {
      const errors = [...r.errors];
      const warnings: string[] = [];
      const sku = r.input?.sku?.trim().toUpperCase() ?? null;
      const scored = mine
        .map((p) => ({ p, s: nameSimilarity(r.name, p.name) }))
        .sort((a, b) => b.s - a.s)[0];
      const same =
        mine.find(
          (p) =>
            (r.barcode &&
              p.globalProduct?.barcodes.some((b) => b.code === r.barcode)) ||
            (sku && p.sku === sku),
        ) ?? (scored?.s === 1 ? scored.p : null);
      if (!same && scored && scored.s >= SIMILAR_NAME)
        warnings.push(`Similar to ${scored.p.name}`);
      for (const k of [
        `n:${normalName(r.name)}`,
        ...(sku ? [`s:${sku}`] : []),
        ...(r.barcode ? [`b:${r.barcode}`] : []),
      ]) {
        const first = seen.get(k);
        if (first !== undefined && r.name)
          errors.push(`Same product as line ${first}`);
        else seen.set(k, r.line);
      }
      if (r.input?.costUnknown) warnings.push('Cost not known');
      return {
        line: r.line,
        name: r.name,
        unit: r.input?.unit ?? null,
        quantity: r.input?.quantity ?? 0,
        unitCost: r.input?.unitCost ?? null,
        action: errors.length
          ? ('ERROR' as const)
          : same
            ? ('EXISTS' as const)
            : ('CREATE' as const),
        matchId: same?.id ?? null,
        matchName: same?.name ?? null,
        errors: [...new Set(errors)],
        warnings,
      };
    });
    const count = (a: string) => rows.filter((r) => r.action === a).length;
    return {
      columns: parsed.columns,
      ignoredColumns: parsed.ignored,
      rows,
      totals: {
        create: count('CREATE'),
        exists: count('EXISTS'),
        error: count('ERROR'),
      },
    };
  }

  /**
   * Adds the rows marked CREATE. Existing products are left alone: an import never changes stock that
   * is already there. Each row's key comes from the file, so sending it twice adds nothing twice.
   */
  async importCommit(
    userId: string,
    salonId: string,
    file: { buffer: Buffer; originalname: string } | undefined,
    expectedHash: string | undefined,
  ): Promise<StockImportResultDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    const { parsed, fileHash } = this.readSheet(file);
    if (expectedHash !== fileHash)
      throw fail(
        Code.FILE_INVALID,
        'The file has changed since it was checked. Check it again first.',
      );
    const preview = await this.previewRows(salonId, parsed);
    const result: StockImportResultDto = { created: 0, skipped: 0, failed: [] };
    for (const row of preview.rows) {
      const input = parsed.rows.find((r) => r.line === row.line)!.input;
      if (row.action !== 'CREATE' || !input) {
        result.skipped += 1;
        continue;
      }
      try {
        const { created } = await this.quickAdd(
          userId,
          salonId,
          `import:${fileHash.slice(0, 32)}:${row.line}`,
          input,
        );
        if (created) result.created += 1;
        else result.skipped += 1;
      } catch (error) {
        if (!(error instanceof AppException)) throw error;
        result.failed.push({
          line: row.line,
          name: row.name,
          message: error.message,
        });
      }
    }
    return result;
  }

  /** Reads a supplier invoice into a draft. Nothing is saved, not even the photo. */
  async invoiceDraft(
    userId: string,
    salonId: string,
    file: { buffer: Buffer } | undefined,
  ): Promise<InvoiceDraftDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    if (!file?.buffer?.length || !detectImageMimeType(file.buffer))
      throw fail(
        Code.FILE_INVALID,
        'Choose a photo of the invoice (JPG, PNG or WebP).',
        HttpStatus.BAD_REQUEST,
      );
    const { text, confidence } = await this.ocr.read(file.buffer);
    const draft = parseInvoiceText(text, confidence);
    if (!draft.lines.length && !draft.invoiceNumber && !draft.supplierName)
      throw fail(
        Code.OCR_UNREADABLE,
        'No invoice details could be read. Try a sharper, straight photo in good light, or add the products by hand.',
        HttpStatus.UNPROCESSABLE_ENTITY,
      );
    return draft;
  }

  // ---------- Stock out, corrections, approvals ----------

  async stockAction(
    userId: string,
    salonId: string,
    productId: string,
    rawKey: string | undefined,
    input: StockActionInput,
  ): Promise<StockActionResultDto> {
    const role = await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const up = input.kind === 'ADJUSTMENT' && input.direction === 'INCREASE';
    const delta = dec(input.quantity.toFixed(3)).times(up ? 1 : -1);
    const requestHash = hashOf({ productId, input });
    if (
      input.batchId &&
      !(await this.prisma.inventoryBatch.count({
        where: { id: input.batchId, productId, salonId },
      }))
    )
      throw notFound('That batch');

    if (
      !mayApproveStock(role) &&
      (SENSITIVE_STOCK_KINDS as readonly string[]).includes(input.kind)
    ) {
      const { row } = await once(
        () =>
          this.prisma.inventoryApproval.findUnique({
            where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
          }),
        requestHash,
        () =>
          this.prisma.$transaction(async (tx) => {
            const p = (await lockProducts(tx, salonId, [productId])).get(
              productId,
            )!;
            if (!up) assertEnough(p, delta.abs(), false);
            return tx.inventoryApproval.create({
              data: {
                salonId,
                productId,
                kind: input.kind,
                quantityDelta: q3(delta),
                reason: input.reason!.trim(),
                batchId: input.batchId ?? null,
                requestedByUserId: userId,
                idempotencyKey: key,
                requestHash,
              },
            });
          }, TX),
      );
      return {
        status: 'PENDING_APPROVAL',
        approval: (await this.approvalDtos(salonId, [row.id]))[0],
      };
    }

    const { row, created } = await once(
      () =>
        this.prisma.inventoryMovement.findUnique({
          where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
        }),
      requestHash,
      () =>
        this.prisma.$transaction(async (tx) => {
          const p = (await lockProducts(tx, salonId, [productId])).get(
            productId,
          )!;
          if (!up) assertEnough(p, delta.abs(), input.kind === 'CONSUMPTION');
          const m = await postEntry(tx, {
            salonId,
            productId,
            actorUserId: userId,
            kind: input.kind,
            delta,
            reason: input.reason,
            batchId: input.batchId,
            key,
            requestHash,
          });
          await audit(
            tx,
            userId,
            'INVENTORY_MOVEMENT_RECORDED',
            'InventoryMovement',
            m.id,
            {
              salonId,
              productId,
              kind: input.kind,
              quantityDelta: q3(delta),
              stockAfter: q3(m.stockAfter),
            },
          );
          return m;
        }, TX),
    );
    return {
      status: 'APPLIED',
      created,
      movement: this.inventory.toMovementDto(
        await this.prisma.inventoryMovement.findUniqueOrThrow({
          where: { id: row.id },
          include: movementRelations,
        }),
      ),
    };
  }

  async approvals(
    userId: string,
    salonId: string,
  ): Promise<StockApprovalDto[]> {
    await this.access.assertInventoryAccess(userId, salonId);
    return this.approvalDtos(salonId);
  }

  private async approvalDtos(
    salonId: string,
    ids?: string[],
  ): Promise<StockApprovalDto[]> {
    const rows: ApprovalRow[] = await this.prisma.inventoryApproval.findMany({
      where: { salonId, ...(ids ? { id: { in: ids } } : {}) },
      include: approvalInclude,
      // PENDING sorts first, then the newest.
      orderBy: [{ status: 'asc' }, { createdAt: 'desc' }],
      take: 100,
    });
    const names = await personNames(
      this.prisma,
      rows.flatMap((r) => [r.requestedByUserId, r.reviewedByUserId]),
      [salonId],
    );
    return rows.map((r) => ({
      id: r.id,
      productId: r.productId,
      productName: r.product.name,
      unit: r.product.unit,
      customUnitName: r.product.customUnitName,
      kind: r.kind,
      quantityDelta: q3(r.quantityDelta),
      reason: r.reason,
      status: r.status,
      requestedBy: names.get(r.requestedByUserId) ?? null,
      reviewedBy: names.get(r.reviewedByUserId ?? '') ?? null,
      reviewNote: r.reviewNote,
      createdAt: r.createdAt.toISOString(),
    }));
  }

  /** The ledger shows who asked; the audit log and the request itself show who approved. */
  async decide(
    userId: string,
    salonId: string,
    approvalId: string,
    input: ApprovalDecisionInput,
  ): Promise<StockApprovalDto> {
    await this.access.assertInventoryAccess(userId, salonId, 'OWNER');
    await this.prisma.$transaction(async (tx) => {
      await tx.$queryRaw(
        Prisma.sql`SELECT "id" FROM "inventory_approvals" WHERE "id" = ${approvalId} AND "salonId" = ${salonId} FOR UPDATE`,
      );
      const row = await tx.inventoryApproval.findFirst({
        where: { id: approvalId, salonId },
      });
      if (!row) throw notFound('That request');
      const wanted = input.approve ? 'APPROVED' : 'REJECTED';
      if (row.status === wanted) return;
      if (row.status !== 'PENDING')
        throw fail(Code.INVALID_STATE, 'This request was already decided.');
      let movementId: string | null = null;
      if (input.approve) {
        const p = (await lockProducts(tx, salonId, [row.productId])).get(
          row.productId,
        )!;
        if (row.quantityDelta.lessThan(0))
          assertEnough(p, row.quantityDelta.abs(), false);
        movementId = (
          await postEntry(tx, {
            salonId,
            productId: row.productId,
            actorUserId: row.requestedByUserId,
            kind: row.kind,
            delta: row.quantityDelta,
            reason: row.reason,
            batchId: row.batchId,
            sourceType: 'APPROVAL',
            sourceId: row.id,
            key: `apr:${row.id}`,
          })
        ).id;
      }
      await tx.inventoryApproval.update({
        where: { id: approvalId },
        data: {
          status: wanted,
          reviewedByUserId: userId,
          reviewedAt: new Date(),
          reviewNote: trimmed(input.note),
          movementId,
        },
      });
      await audit(
        tx,
        userId,
        `INVENTORY_APPROVAL_${wanted}`,
        'InventoryApproval',
        approvalId,
        {
          salonId,
          productId: row.productId,
          kind: row.kind,
          quantityDelta: q3(row.quantityDelta),
        },
      );
    }, TX);
    return (await this.approvalDtos(salonId, [approvalId]))[0];
  }
}

/** The same request always means the same product id. */
export function productIdFor(salonId: string, key: string): string {
  const h = createHash('sha256').update(`${salonId}:${key}`).digest('hex');
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-4${h.slice(13, 16)}-8${h.slice(17, 20)}-${h.slice(20, 32)}`;
}
