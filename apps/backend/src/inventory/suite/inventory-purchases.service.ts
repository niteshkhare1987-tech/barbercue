import { randomUUID } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  InventorySuiteErrorCode as Code,
  purchaseTotals,
  type ParsedPurchaseInput,
  type PurchaseDto,
  type PurchaseListDto,
  type PurchaseListQuery,
  type ReceivePurchaseInput,
  type ReturnPurchaseInput,
  type SupplierPaymentInput,
  type SupplierSummaryDto,
  type UpdateSupplierInput,
} from '@barbercue/shared';
import { Prisma } from '@prisma/client';
import { SalonAccessService } from '../../common/salon-access/salon-access.service';
import {
  cleanFileName,
  detectCompanyDocumentType,
} from '../../company-documents/company-document-file';
import { PrismaService } from '../../prisma/prisma.service';
import { PrivateObjectStorageService } from '../../storage/private-object-storage.service';
import {
  TX,
  audit,
  cost,
  dayDate,
  dec,
  fail,
  hashOf,
  isUnique,
  isoDay,
  lockProducts,
  m2,
  nextNumber,
  normalName,
  notFound,
  once,
  postEntry,
  q3,
  requireKey,
  trimmed,
  type Tx,
} from './inventory-kit';
import { OUTSTANDING_SQL, type Outstanding } from './purchase-money';

const include = {
  supplier: { select: { id: true, name: true, phone: true } },
  items: {
    include: {
      product: { select: { name: true, unit: true, customUnitName: true } },
    },
    orderBy: { sortOrder: 'asc' as const },
  },
  receipts: { orderBy: { receivedAt: 'asc' as const } },
  returns: { orderBy: { returnedAt: 'asc' as const } },
  payments: { orderBy: { createdAt: 'asc' as const } },
  attachments: { orderBy: { createdAt: 'asc' as const } },
} satisfies Prisma.InventoryPurchaseInclude;
type Row = Prisma.InventoryPurchaseGetPayload<{ include: typeof include }>;

const ATTACHMENT_TYPES = [
  'application/pdf',
  'image/jpeg',
  'image/png',
  'image/webp',
];
const MAX_ATTACHMENTS = 10;

/** Orders, deliveries, supplier payments and returns. Stock changes only through ledger entries. */
@Injectable()
export class InventoryPurchasesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalonAccessService,
    private readonly files: PrivateObjectStorageService,
  ) {}

  async list(
    userId: string,
    salonId: string,
    q: PurchaseListQuery,
  ): Promise<PurchaseListDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    const owed = await this.prisma.$queryRaw<Outstanding[]>(
      Prisma.sql`SELECT * FROM (${OUTSTANDING_SQL([salonId])}) o WHERE "owed" > 0`,
    );
    const number = /^#?(\d{1,9})$/.exec(q.q ?? '')?.[1];
    const text = q.q
      ? { contains: q.q, mode: 'insensitive' as const }
      : undefined;
    const rows = await this.prisma.inventoryPurchase.findMany({
      where: {
        salonId,
        ...(q.supplierId ? { supplierId: q.supplierId } : {}),
        ...(q.status === 'UNPAID'
          ? { id: { in: owed.map((o) => o.id) } }
          : q.status === 'OPEN'
            ? { status: { in: ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED'] } }
            : q.status
              ? { status: q.status }
              : {}),
        ...(text
          ? {
              OR: [
                { invoiceNumber: text },
                { supplier: { is: { name: text } } },
                { items: { some: { product: { is: { name: text } } } } },
                ...(number ? [{ number: Number(number) }] : []),
              ],
            }
          : {}),
      },
      include,
      orderBy: [{ createdAt: 'desc' }, { id: 'desc' }],
      skip: q.offset,
      take: q.limit + 1,
    });
    return {
      items: await this.toDtos(rows.slice(0, q.limit), salonId),
      hasMore: rows.length > q.limit,
      outstanding: m2(owed.reduce((a, o) => a.plus(o.owed), dec(0))),
      unpaidCount: owed.length,
    };
  }

  async get(
    userId: string,
    salonId: string,
    purchaseId: string,
  ): Promise<PurchaseDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    return this.read(salonId, purchaseId);
  }

  private async read(salonId: string, id: string): Promise<PurchaseDto> {
    const row = await this.prisma.inventoryPurchase.findFirst({
      where: { id, salonId },
      include,
    });
    if (!row) throw notFound('That purchase');
    return (await this.toDtos([row], salonId))[0];
  }

  async create(
    userId: string,
    salonId: string,
    rawKey: string | undefined,
    input: ParsedPurchaseInput,
  ): Promise<{ purchase: PurchaseDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    await this.assertReferences(salonId, input);
    const { row, created } = await once(
      () =>
        this.prisma.inventoryPurchase.findUnique({
          where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
        }),
      hashOf(input),
      () =>
        this.prisma.$transaction(async (tx) => {
          const row = await tx.inventoryPurchase.create({
            data: {
              salonId,
              number: await nextNumber(tx, 'inventory_purchases', salonId),
              actorUserId: userId,
              idempotencyKey: key,
              requestHash: hashOf(input),
              ...this.fields(input),
              // A delivery is an order whose goods arrive in the same step.
              status: input.status === 'DRAFT' ? 'DRAFT' : 'ORDERED',
              orderedAt: input.status === 'DRAFT' ? null : new Date(),
              items: { create: this.lines(salonId, input) },
            },
            include: { items: true },
          });
          if (input.status === 'RECEIVED')
            await this.applyReceipt(tx, userId, salonId, row.id, `${key}:in`, {
              lines: row.items.map((i) => ({
                itemId: i.id,
                quantity: Number(i.quantity),
              })),
            });
          await audit(
            tx,
            userId,
            'INVENTORY_PURCHASE_CREATED',
            'InventoryPurchase',
            row.id,
            { salonId, number: row.number, status: input.status },
          );
          return row;
        }, TX),
    );
    return { purchase: await this.read(salonId, row.id), created };
  }

  /** A draft can still be rewritten; once ordered, what was agreed with the supplier stays. */
  async updateDraft(
    userId: string,
    salonId: string,
    id: string,
    input: ParsedPurchaseInput,
  ): Promise<PurchaseDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    await this.assertReferences(salonId, input);
    if (input.status === 'RECEIVED')
      throw fail(
        Code.INVALID_STATE,
        'Place the order first, then receive the goods.',
      );
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, salonId, id);
      if (row.status !== 'DRAFT')
        throw fail(Code.INVALID_STATE, 'Only a draft can be changed.');
      await tx.inventoryPurchaseItem.deleteMany({ where: { purchaseId: id } });
      await tx.inventoryPurchase.update({
        where: { id },
        data: {
          ...this.fields(input),
          status: input.status,
          orderedAt: input.status === 'ORDERED' ? new Date() : null,
          items: { create: this.lines(salonId, input) },
        },
      });
      await audit(
        tx,
        userId,
        'INVENTORY_PURCHASE_UPDATED',
        'InventoryPurchase',
        id,
        { salonId },
      );
    }, TX);
    return this.read(salonId, id);
  }

  async setStatus(
    userId: string,
    salonId: string,
    id: string,
    to: 'ORDERED' | 'CANCELLED',
  ): Promise<PurchaseDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    await this.prisma.$transaction(async (tx) => {
      const row = await this.lock(tx, salonId, id);
      if (row.status === to) return;
      const allowed =
        to === 'ORDERED'
          ? ['DRAFT']
          : ['DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED'];
      if (!allowed.includes(row.status))
        throw fail(
          Code.INVALID_STATE,
          to === 'ORDERED'
            ? 'Only a draft can be ordered.'
            : 'Everything has already arrived. Record a return to the supplier instead.',
        );
      await tx.inventoryPurchase.update({
        where: { id },
        data:
          to === 'ORDERED'
            ? { status: to, orderedAt: new Date() }
            : { status: to, cancelledAt: new Date() },
      });
      await audit(
        tx,
        userId,
        `INVENTORY_PURCHASE_${to}`,
        'InventoryPurchase',
        id,
        { salonId },
      );
    }, TX);
    return this.read(salonId, id);
  }

  async receive(
    userId: string,
    salonId: string,
    id: string,
    rawKey: string | undefined,
    input: ReceivePurchaseInput,
  ): Promise<{ purchase: PurchaseDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const { created } = await once(
      () =>
        this.prisma.inventoryPurchaseReceipt.findUnique({
          where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
        }),
      hashOf({ id, input }),
      () =>
        this.prisma.$transaction(
          (tx) => this.applyReceipt(tx, userId, salonId, id, key, input),
          TX,
        ),
    );
    return { purchase: await this.read(salonId, id), created };
  }

  /** One delivery: a receipt row (its key makes a repeat a no-op) and one PURCHASE entry per line. */
  private async applyReceipt(
    tx: Tx,
    userId: string,
    salonId: string,
    purchaseId: string,
    key: string,
    input: ReceivePurchaseInput,
  ) {
    const row = await this.lock(tx, salonId, purchaseId);
    if (!['ORDERED', 'PARTIALLY_RECEIVED'].includes(row.status))
      throw fail(
        Code.INVALID_STATE,
        row.status === 'DRAFT'
          ? 'Place the order before receiving it.'
          : 'Nothing is left to receive on this purchase.',
      );
    const items = new Map(
      (await tx.inventoryPurchaseItem.findMany({ where: { purchaseId } })).map(
        (i) => [i.id, i],
      ),
    );
    const arriving = new Map<string, Prisma.Decimal>();
    for (const l of input.lines) {
      const item = items.get(l.itemId);
      if (!item) throw notFound('That purchase line');
      const sum = (arriving.get(l.itemId) ?? dec(0)).plus(l.quantity);
      if (item.receivedQuantity.plus(sum).greaterThan(item.quantity))
        throw fail(
          Code.TOO_MUCH,
          `Only ${Number(item.quantity.minus(item.receivedQuantity))} are still due on this line.`,
        );
      arriving.set(l.itemId, sum);
    }
    await lockProducts(
      tx,
      salonId,
      [...arriving.keys()].map((i) => items.get(i)!.productId),
    );
    const receipt = await tx.inventoryPurchaseReceipt.create({
      data: {
        purchaseId,
        salonId,
        lines: input.lines.map((l) => ({
          itemId: l.itemId,
          quantity: q3(dec(l.quantity)),
        })),
        note: trimmed(input.note),
        actorUserId: userId,
        idempotencyKey: key,
        requestHash: hashOf({ id: purchaseId, input }),
      },
    });
    for (const [index, l] of input.lines.entries()) {
      const item = items.get(l.itemId)!;
      await postEntry(tx, {
        salonId,
        productId: item.productId,
        actorUserId: userId,
        kind: 'PURCHASE',
        delta: dec(l.quantity),
        unitCost: item.unitCost,
        costUnknown: item.unitCost === null,
        supplierId: row.supplierId,
        reference: row.invoiceNumber ?? `PO-${row.number}`,
        reason: input.note,
        batchNumber: l.batchNumber ?? item.batchNumber,
        manufacturedOn: dayDate(l.manufacturedOn) ?? item.manufacturedOn,
        expiryDate: dayDate(l.expiryDate) ?? item.expiryDate,
        sourceType: 'PURCHASE',
        sourceId: purchaseId,
        key: `rcpt:${receipt.id}:${index}`,
      });
    }
    for (const [itemId, quantity] of arriving)
      await tx.inventoryPurchaseItem.update({
        where: { id: itemId },
        data: { receivedQuantity: { increment: quantity } },
      });
    const done = [...items.values()].every((i) =>
      i.receivedQuantity
        .plus(arriving.get(i.id) ?? 0)
        .greaterThanOrEqualTo(i.quantity),
    );
    await tx.inventoryPurchase.update({
      where: { id: purchaseId },
      data: { status: done ? 'RECEIVED' : 'PARTIALLY_RECEIVED' },
    });
    if (row.supplierId)
      await tx.inventoryProduct.updateMany({
        where: {
          id: { in: [...items.values()].map((i) => i.productId) },
          supplierId: null,
        },
        data: { supplierId: row.supplierId },
      });
    await audit(
      tx,
      userId,
      'INVENTORY_PURCHASE_RECEIVED',
      'InventoryPurchase',
      purchaseId,
      { salonId, receiptId: receipt.id },
    );
    return receipt;
  }

  async returnGoods(
    userId: string,
    salonId: string,
    id: string,
    rawKey: string | undefined,
    input: ReturnPurchaseInput,
  ): Promise<{ purchase: PurchaseDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const { created } = await once(
      () =>
        this.prisma.inventoryPurchaseReturn.findUnique({
          where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
        }),
      hashOf({ id, input }),
      () =>
        this.prisma.$transaction(async (tx) => {
          const row = await this.lock(tx, salonId, id);
          const items = await tx.inventoryPurchaseItem.findMany({
            where: { purchaseId: id },
          });
          const chosen = input.lines.map((l) => {
            const item = items.find((i) => i.id === l.itemId);
            if (!item) throw notFound('That purchase line');
            const open = item.receivedQuantity.minus(item.returnedQuantity);
            if (open.lessThan(l.quantity))
              throw fail(
                Code.TOO_MUCH,
                `Only ${Number(open)} can be sent back on this line.`,
              );
            return { item, quantity: dec(l.quantity) };
          });
          const products = await lockProducts(
            tx,
            salonId,
            chosen.map((c) => c.item.productId),
          );
          // The supplier credits what was charged: the line after the invoice discount, with its GST.
          const kept = row.subtotal.greaterThan(0)
            ? dec(1).minus(
                Prisma.Decimal.min(row.discountAmount, row.subtotal).div(
                  row.subtotal,
                ),
              )
            : dec(0);
          const credit = chosen.reduce(
            (a, c) =>
              a.plus(
                c.item.lineTotal
                  .times(kept)
                  .times(c.item.gstRatePercent.div(100).plus(1))
                  .times(c.quantity)
                  .div(c.item.quantity),
              ),
            dec(0),
          );
          const saved = await tx.inventoryPurchaseReturn.create({
            data: {
              purchaseId: id,
              salonId,
              lines: chosen.map((c) => ({
                itemId: c.item.id,
                quantity: q3(c.quantity),
              })),
              creditAmount: m2(credit),
              reason: input.reason,
              actorUserId: userId,
              idempotencyKey: key,
              requestHash: hashOf({ id, input }),
            },
          });
          for (const { item, quantity } of chosen) {
            const product = products.get(item.productId)!;
            if (product.stockOnHand.lessThan(quantity))
              throw fail(
                Code.TOO_MUCH,
                `Only ${Number(product.stockOnHand)} of ${product.name} are left to send back.`,
              );
            // From the delivery itself when it is still there, otherwise by first expiry.
            const batch = await tx.inventoryBatch.findFirst({
              where: {
                productId: item.productId,
                remaining: { gte: quantity },
                sourceMovementId: {
                  in: (
                    await tx.inventoryMovement.findMany({
                      where: {
                        salonId,
                        sourceType: 'PURCHASE',
                        sourceId: id,
                        productId: item.productId,
                      },
                      select: { id: true },
                    })
                  ).map((m) => m.id),
                },
              },
              select: { id: true },
            });
            await postEntry(tx, {
              salonId,
              productId: item.productId,
              actorUserId: userId,
              kind: 'RETURN',
              delta: quantity.negated(),
              supplierId: row.supplierId,
              reason: input.reason,
              reference: row.invoiceNumber ?? `PO-${row.number}`,
              batchId: batch?.id,
              sourceType: 'PURCHASE_RETURN',
              sourceId: id,
              key: `pret:${saved.id}:${item.id}`,
            });
            await tx.inventoryPurchaseItem.update({
              where: { id: item.id },
              data: { returnedQuantity: { increment: quantity } },
            });
          }
          await audit(
            tx,
            userId,
            'INVENTORY_PURCHASE_RETURNED',
            'InventoryPurchase',
            id,
            { salonId, returnId: saved.id, credit: m2(credit) },
          );
          return saved;
        }, TX),
    );
    return { purchase: await this.read(salonId, id), created };
  }

  /** Records a payment the shop made itself; no money moves through FastQue. */
  async pay(
    userId: string,
    salonId: string,
    id: string,
    rawKey: string | undefined,
    input: SupplierPaymentInput,
  ): Promise<{ purchase: PurchaseDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const { created } = await once(
      () =>
        this.prisma.inventorySupplierPayment.findUnique({
          where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
        }),
      hashOf({ id, input }),
      () =>
        this.prisma.$transaction(async (tx) => {
          const row = await this.lock(tx, salonId, id);
          const [money] = await tx.$queryRaw<Outstanding[]>(
            Prisma.sql`SELECT * FROM (${OUTSTANDING_SQL([salonId])}) o WHERE "id" = ${id}`,
          );
          if (money.owed.lessThan(input.amount))
            throw fail(
              Code.TOO_MUCH,
              `Only ${m2(money.owed)} is owed on this purchase.`,
            );
          const [{ today }] = await tx.$queryRaw<Array<{ today: Date }>>(
            Prisma.sql`SELECT "fastque_inventory_today"(${salonId}) AS "today"`,
          );
          const saved = await tx.inventorySupplierPayment.create({
            data: {
              salonId,
              supplierId: row.supplierId,
              purchaseId: id,
              amount: input.amount.toFixed(2),
              method: input.method,
              reference: trimmed(input.reference),
              paidOn: dayDate(input.paidOn) ?? today,
              actorUserId: userId,
              idempotencyKey: key,
              requestHash: hashOf({ id, input }),
            },
          });
          await audit(
            tx,
            userId,
            'INVENTORY_SUPPLIER_PAYMENT_RECORDED',
            'InventoryPurchase',
            id,
            { salonId, amount: input.amount.toFixed(2), method: input.method },
          );
          return saved;
        }, TX),
    );
    return { purchase: await this.read(salonId, id), created };
  }

  async attach(
    userId: string,
    salonId: string,
    id: string,
    file: { buffer: Buffer; originalname: string } | undefined,
  ): Promise<PurchaseDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    const mimeType = file?.buffer.length
      ? detectCompanyDocumentType(file.buffer)
      : null;
    if (!file || !mimeType || !ATTACHMENT_TYPES.includes(mimeType))
      throw fail(
        Code.FILE_INVALID,
        'Choose a photo (JPG, PNG, WebP) or a PDF.',
        HttpStatus.BAD_REQUEST,
      );
    const purchase = await this.prisma.inventoryPurchase.findFirst({
      where: { id, salonId },
      select: { _count: { select: { attachments: true } } },
    });
    if (!purchase) throw notFound('That purchase');
    if (purchase._count.attachments >= MAX_ATTACHMENTS)
      throw fail(
        Code.TOO_MUCH,
        `A purchase can hold ${MAX_ATTACHMENTS} files.`,
      );
    const storageKey = `inventory/${salonId}/${id}/${randomUUID()}`;
    await this.files.put(storageKey, file.buffer, mimeType);
    try {
      await this.prisma.inventoryAttachment.create({
        data: {
          salonId,
          purchaseId: id,
          storageKey,
          fileName: cleanFileName(file.originalname, mimeType),
          mimeType,
          sizeBytes: file.buffer.length,
          actorUserId: userId,
        },
      });
    } catch (error) {
      await this.files.delete(storageKey).catch(() => undefined);
      throw error;
    }
    return this.read(salonId, id);
  }

  async attachment(
    userId: string,
    salonId: string,
    purchaseId: string,
    attachmentId: string,
  ): Promise<{ body: Buffer; mimeType: string; fileName: string }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const row = await this.prisma.inventoryAttachment.findFirst({
      where: { id: attachmentId, purchaseId, salonId },
    });
    const body = row && (await this.files.get(row.storageKey));
    if (!row || !body) throw notFound('That file');
    return { body, mimeType: row.mimeType, fileName: row.fileName };
  }

  // ---------- Suppliers ----------

  async updateSupplier(
    userId: string,
    salonId: string,
    supplierId: string,
    input: UpdateSupplierInput,
  ): Promise<SupplierSummaryDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    const { name, leadTimeDays, ...rest } = input;
    try {
      const { count } = await this.prisma.inventorySupplier.updateMany({
        where: { id: supplierId, salonId },
        data: {
          ...(name ? { name, normalizedName: normalName(name) } : {}),
          ...(leadTimeDays !== undefined ? { leadTimeDays } : {}),
          ...Object.fromEntries(
            Object.entries(rest).map(([k, v]) => [k, trimmed(v)]),
          ),
        },
      });
      if (!count) throw notFound('That supplier');
    } catch (error) {
      if (isUnique(error))
        throw fail(
          'INVENTORY_SUPPLIER_EXISTS',
          'You already have a supplier with this name.',
        );
      throw error;
    }
    return this.supplierSummary(userId, salonId, supplierId);
  }

  async supplierSummary(
    userId: string,
    salonId: string,
    supplierId: string,
  ): Promise<SupplierSummaryDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    const s = await this.prisma.inventorySupplier.findFirst({
      where: { id: supplierId, salonId },
    });
    if (!s) throw notFound('That supplier');
    const [owed, purchases, history] = await Promise.all([
      this.prisma.$queryRaw<Outstanding[]>(
        Prisma.sql`SELECT * FROM (${OUTSTANDING_SQL([salonId])}) o WHERE "supplierId" = ${supplierId}`,
      ),
      this.prisma.inventoryPurchase.findMany({
        where: {
          salonId,
          supplierId,
          status: { in: ['PARTIALLY_RECEIVED', 'RECEIVED'] },
        },
        select: {
          orderedAt: true,
          expectedOn: true,
          receipts: {
            orderBy: { receivedAt: 'desc' },
            take: 1,
            select: { receivedAt: true },
          },
        },
      }),
      // Every price paid, whether it came through a purchase or a single stock entry.
      this.prisma.inventoryMovement.findMany({
        where: {
          salonId,
          supplierId,
          kind: 'PURCHASE',
          unitCost: { not: null },
        },
        orderBy: { recordedAt: 'desc' },
        take: 200,
        include: { product: { select: { name: true } } },
      }),
    ]);
    const spent = await this.prisma.$queryRaw<
      Array<{ v: Prisma.Decimal | null }>
    >(
      Prisma.sql`SELECT SUM("quantityDelta" * "unitCost") AS v FROM "inventory_movements" WHERE "salonId" = ${salonId} AND "supplierId" = ${supplierId} AND "kind" = 'PURCHASE'`,
    );
    const { days, onTime } = deliveryTimes(purchases);
    return {
      supplier: {
        id: s.id,
        salonId,
        name: s.name,
        contactName: s.contactName,
        phone: s.phone,
        email: s.email,
        notes: s.notes,
        leadTimeDays: s.leadTimeDays,
        createdAt: s.createdAt.toISOString(),
        gstin: s.gstin,
        address: s.address,
      },
      outstanding: m2(owed.reduce((a, o) => a.plus(o.owed), dec(0))),
      purchases: purchases.length,
      spent: m2(spent[0]?.v),
      averageDeliveryDays: days,
      onTimePercent: onTime,
      priceHistory: history.map((m) => ({
        productId: m.productId,
        productName: m.product.name,
        on: isoDay(m.recordedAt)!,
        unitCost: cost(m.unitCost)!,
        purchaseId: m.sourceType === 'PURCHASE' ? (m.sourceId ?? '') : '',
      })),
    };
  }

  // ---------- Shared ----------

  private async assertReferences(
    salonId: string,
    input: ParsedPurchaseInput,
  ): Promise<void> {
    const products = [...new Set(input.lines.map((l) => l.productId))];
    const [supplier, found] = await Promise.all([
      input.supplierId
        ? this.prisma.inventorySupplier.count({
            where: { id: input.supplierId, salonId },
          })
        : 1,
      this.prisma.inventoryProduct.count({
        where: { id: { in: products }, salonId, isActive: true },
      }),
    ]);
    if (!supplier) throw notFound('That supplier');
    if (found !== products.length) throw notFound('One of the products');
  }

  private fields(input: ParsedPurchaseInput) {
    const t = purchaseTotals(input);
    return {
      supplierId: input.supplierId ?? null,
      invoiceNumber: trimmed(input.invoiceNumber),
      invoiceDate: dayDate(input.invoiceDate),
      expectedOn: dayDate(input.expectedOn),
      dueOn: dayDate(input.dueOn),
      gstInCost: input.gstInCost,
      discountAmount: input.discountAmount.toFixed(2),
      otherCharges: input.otherCharges.toFixed(2),
      subtotal: t.subtotal.toFixed(2),
      gstAmount: t.gstAmount.toFixed(2),
      total: t.total.toFixed(2),
      notes: trimmed(input.notes),
    };
  }

  private lines(salonId: string, input: ParsedPurchaseInput) {
    const t = purchaseTotals(input);
    return input.lines.map((l, i) => ({
      salonId,
      productId: l.productId,
      purchaseUnitName: trimmed(l.purchaseUnitName),
      purchaseQuantity: l.purchaseQuantity.toFixed(3),
      unitsPerPurchaseUnit: l.unitsPerPurchaseUnit.toFixed(3),
      quantity: t.lines[i].quantity.toFixed(3),
      purchaseUnitPrice: l.purchaseUnitPrice?.toFixed(2) ?? null,
      gstRatePercent: l.gstRatePercent.toFixed(2),
      lineDiscount: l.lineDiscount.toFixed(2),
      lineTotal: t.lines[i].lineTotal.toFixed(2),
      unitCost: t.lines[i].unitCost?.toFixed(4) ?? null,
      batchNumber: trimmed(l.batchNumber),
      manufacturedOn: dayDate(l.manufacturedOn),
      expiryDate: dayDate(l.expiryDate),
      sortOrder: i,
    }));
  }

  private async lock(tx: Tx, salonId: string, id: string) {
    await tx.$queryRaw(
      Prisma.sql`SELECT "id" FROM "inventory_purchases" WHERE "id" = ${id} AND "salonId" = ${salonId} FOR UPDATE`,
    );
    const row = await tx.inventoryPurchase.findFirst({
      where: { id, salonId },
    });
    if (!row) throw notFound('That purchase');
    return row;
  }

  private async toDtos(rows: Row[], salonId: string): Promise<PurchaseDto[]> {
    if (!rows.length) return [];
    const money = new Map(
      (
        await this.prisma.$queryRaw<Outstanding[]>(
          Prisma.sql`SELECT * FROM (${OUTSTANDING_SQL([salonId])}) o WHERE "id" IN (${Prisma.join(rows.map((r) => r.id))})`,
        )
      ).map((o) => [o.id, o]),
    );
    const [{ today }] = await this.prisma.$queryRaw<Array<{ today: Date }>>(
      Prisma.sql`SELECT "fastque_inventory_today"(${salonId}) AS "today"`,
    );
    return rows.map((r) => {
      const o = money.get(r.id)!;
      return {
        id: r.id,
        salonId,
        number: r.number,
        status: r.status,
        supplier: r.supplier,
        invoiceNumber: r.invoiceNumber,
        invoiceDate: isoDay(r.invoiceDate),
        expectedOn: isoDay(r.expectedOn),
        dueOn: isoDay(r.dueOn),
        subtotal: m2(r.subtotal),
        discountAmount: m2(r.discountAmount),
        otherCharges: m2(r.otherCharges),
        gstAmount: m2(r.gstAmount),
        gstInCost: r.gstInCost,
        total: m2(r.total),
        returned: m2(o.returned),
        paid: m2(o.paid),
        outstanding: m2(o.owed),
        overdue: o.owed.greaterThan(0) && !!r.dueOn && r.dueOn < today,
        notes: r.notes,
        createdAt: r.createdAt.toISOString(),
        items: r.items.map((i) => ({
          id: i.id,
          productId: i.productId,
          productName: i.product.name,
          unit: i.product.unit,
          customUnitName: i.product.customUnitName,
          purchaseUnitName: i.purchaseUnitName,
          purchaseQuantity: q3(i.purchaseQuantity),
          unitsPerPurchaseUnit: q3(i.unitsPerPurchaseUnit),
          quantity: q3(i.quantity),
          receivedQuantity: q3(i.receivedQuantity),
          returnedQuantity: q3(i.returnedQuantity),
          purchaseUnitPrice: i.purchaseUnitPrice
            ? m2(i.purchaseUnitPrice)
            : null,
          gstRatePercent: m2(i.gstRatePercent),
          lineDiscount: m2(i.lineDiscount),
          lineTotal: m2(i.lineTotal),
          unitCost: cost(i.unitCost),
          batchNumber: i.batchNumber,
          expiryDate: isoDay(i.expiryDate),
        })),
        receipts: r.receipts.map((x) => ({
          id: x.id,
          receivedAt: x.receivedAt.toISOString(),
          note: x.note,
          lines: x.lines as { itemId: string; quantity: string }[],
        })),
        returns: r.returns.map((x) => ({
          id: x.id,
          returnedAt: x.returnedAt.toISOString(),
          reason: x.reason,
          creditAmount: m2(x.creditAmount),
        })),
        payments: r.payments.map((x) => ({
          id: x.id,
          amount: m2(x.amount),
          method: x.method,
          reference: x.reference,
          paidOn: isoDay(x.paidOn)!,
        })),
        attachments: r.attachments.map((x) => ({
          id: x.id,
          fileName: x.fileName,
          mimeType: x.mimeType,
          sizeBytes: x.sizeBytes,
        })),
      };
    });
  }
}

/** Only orders say anything about delivery time; a delivery typed in from its invoice does not. */
export function deliveryTimes(
  rows: {
    orderedAt: Date | null;
    expectedOn: Date | null;
    receipts: { receivedAt: Date }[];
  }[],
): { days: number | null; onTime: number | null } {
  const waits: number[] = [];
  let due = 0;
  let onTime = 0;
  for (const r of rows) {
    const arrived = r.receipts[0]?.receivedAt;
    if (!arrived || !r.orderedAt) continue;
    const ms = arrived.getTime() - r.orderedAt.getTime();
    if (ms < 60_000) continue;
    waits.push(ms / 864e5);
    if (r.expectedOn) {
      due += 1;
      if (isoDay(arrived)! <= isoDay(r.expectedOn)!) onTime += 1;
    }
  }
  return {
    days: waits.length
      ? Math.round((waits.reduce((a, b) => a + b, 0) / waits.length) * 10) / 10
      : null,
    onTime: due ? Math.round((onTime / due) * 100) : null,
  };
}
