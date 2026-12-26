import { randomUUID } from 'crypto';
import { HttpStatus, Injectable } from '@nestjs/common';
import {
  InventoryErrorCode,
  InventorySuiteErrorCode as Code,
  type BranchTransferDto,
  type CreateBranchTransferInput,
  type CreateRetailSaleInput,
  type ReceiveBranchTransferInput,
  type RetailReturnInput,
  type RetailSaleDto,
  type RetailSalePageDto,
  type SaveCountInput,
  type StockCountDto,
} from '@barbercue/shared';
import { Prisma } from '@prisma/client';
import { SalonAccessService } from '../../common/salon-access/salon-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { availableUnits, reservedUnits } from '../../shop/shop-stock';
import {
  TX,
  assertEnough,
  audit,
  dec,
  fail,
  hashOf,
  lockProducts,
  m2,
  nextNumber,
  notFound,
  once,
  postEntry,
  q3,
  requireKey,
  trimmed,
  type Tx,
} from './inventory-kit';
import { personNames } from './stock-reader';

const countInclude = {
  items: {
    include: {
      product: {
        select: {
          name: true,
          unit: true,
          customUnitName: true,
          averageUnitCost: true,
          costUnknown: true,
        },
      },
    },
    orderBy: { product: { normalizedName: 'asc' as const } },
  },
} satisfies Prisma.InventoryCountInclude;
const transferInclude = {
  fromSalon: { select: { id: true, name: true } },
  toSalon: { select: { id: true, name: true } },
  items: {
    include: {
      product: { select: { name: true, unit: true, customUnitName: true } },
    },
    orderBy: { product: { normalizedName: 'asc' as const } },
  },
} satisfies Prisma.InventoryTransferInclude;
type TransferRow = Prisma.InventoryTransferGetPayload<{
  include: typeof transferInclude;
}>;
const saleInclude = {
  items: {
    include: {
      product: { select: { name: true, unit: true, customUnitName: true } },
    },
  },
  returns: { select: { refundAmount: true } },
} satisfies Prisma.InventoryRetailSaleInclude;

/** Counting, moving stock between branches, and selling over the counter. */
@Injectable()
export class InventoryOperationsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalonAccessService,
  ) {}

  // ---------- Counts ----------

  async listCounts(userId: string, salonId: string): Promise<StockCountDto[]> {
    await this.access.assertInventoryAccess(userId, salonId);
    return this.countDtos(salonId);
  }

  async getCount(
    userId: string,
    salonId: string,
    id: string,
  ): Promise<StockCountDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    return this.oneCount(salonId, id);
  }

  private async oneCount(salonId: string, id: string): Promise<StockCountDto> {
    const [c] = await this.countDtos(salonId, id);
    if (!c) throw notFound('That count');
    return c;
  }

  async createCount(
    userId: string,
    salonId: string,
    rawKey: string | undefined,
    input: SaveCountInput,
  ): Promise<{ count: StockCountDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const requestHash = hashOf(input);
    const { row, created } = await once(
      () =>
        this.prisma.inventoryCount.findUnique({
          where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
        }),
      requestHash,
      () =>
        this.prisma.$transaction(async (tx) => {
          const count = await tx.inventoryCount.create({
            data: {
              salonId,
              createdByUserId: userId,
              note: trimmed(input.note),
              idempotencyKey: key,
              requestHash,
            },
          });
          await this.saveLines(tx, salonId, count.id, input);
          return count;
        }, TX),
    );
    return { count: await this.oneCount(salonId, row.id), created };
  }

  async saveCount(
    userId: string,
    salonId: string,
    id: string,
    input: SaveCountInput,
  ): Promise<StockCountDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    await this.prisma.$transaction(async (tx) => {
      const count = await this.lockCount(tx, salonId, id);
      if (count.status !== 'DRAFT')
        throw fail(Code.INVALID_STATE, 'This count was already submitted.');
      await tx.inventoryCount.update({
        where: { id },
        data: { note: trimmed(input.note) },
      });
      await this.saveLines(tx, salonId, id, input);
    }, TX);
    return this.oneCount(salonId, id);
  }

  /**
   * The system quantity is read when a product's count is first entered or changed. Later sales then
   * do not look like missing stock: only the difference found while counting is ever posted.
   */
  private async saveLines(
    tx: Tx,
    salonId: string,
    countId: string,
    input: SaveCountInput,
  ): Promise<void> {
    const products = await lockProducts(
      tx,
      salonId,
      input.lines.map((l) => l.productId),
    );
    const old = new Map(
      (await tx.inventoryCountItem.findMany({ where: { countId } })).map(
        (i) => [i.productId, i],
      ),
    );
    await tx.inventoryCountItem.deleteMany({
      where: {
        countId,
        productId: { notIn: input.lines.map((l) => l.productId) },
      },
    });
    for (const l of input.lines) {
      const before = old.get(l.productId);
      const counted = l.countedQuantity.toFixed(3);
      const reason = trimmed(l.reason);
      if (!before)
        await tx.inventoryCountItem.create({
          data: {
            countId,
            salonId,
            productId: l.productId,
            countedQuantity: counted,
            systemQuantity: products.get(l.productId)!.stockOnHand,
            reason,
          },
        });
      else
        await tx.inventoryCountItem.update({
          where: { id: before.id },
          data: {
            reason,
            ...(before.countedQuantity.equals(counted)
              ? {}
              : {
                  countedQuantity: counted,
                  systemQuantity: products.get(l.productId)!.stockOnHand,
                }),
          },
        });
    }
  }

  async submitCount(
    userId: string,
    salonId: string,
    id: string,
  ): Promise<StockCountDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    await this.prisma.$transaction(async (tx) => {
      const count = await this.lockCount(tx, salonId, id);
      if (count.status === 'SUBMITTED') return;
      if (count.status !== 'DRAFT')
        throw fail(Code.INVALID_STATE, 'This count is already closed.');
      const items = await tx.inventoryCountItem.findMany({
        where: { countId: id },
        include: { product: { select: { name: true } } },
      });
      if (!items.length)
        throw fail(
          Code.INVALID_STATE,
          'Count at least one product first.',
          HttpStatus.BAD_REQUEST,
        );
      const silent = items.filter(
        (i) => !i.countedQuantity.equals(i.systemQuantity) && !i.reason,
      );
      if (silent.length)
        throw fail(
          Code.INVALID_STATE,
          `Give a reason for the difference in ${silent
            .slice(0, 3)
            .map((i) => i.product.name)
            .join(', ')}.`,
          HttpStatus.BAD_REQUEST,
          { productIds: silent.map((i) => i.productId) },
        );
      await tx.inventoryCount.update({
        where: { id },
        data: { status: 'SUBMITTED', submittedAt: new Date() },
      });
      await audit(
        tx,
        userId,
        'INVENTORY_COUNT_SUBMITTED',
        'InventoryCount',
        id,
        { salonId, products: items.length },
      );
    }, TX);
    return this.oneCount(salonId, id);
  }

  /** Owner only: turns the differences into adjustments, all of them or none. */
  async approveCount(
    userId: string,
    salonId: string,
    id: string,
  ): Promise<StockCountDto> {
    await this.access.assertInventoryAccess(userId, salonId, 'OWNER');
    await this.prisma.$transaction(async (tx) => {
      const count = await this.lockCount(tx, salonId, id);
      if (count.status === 'APPROVED') return;
      if (count.status !== 'SUBMITTED')
        throw fail(Code.INVALID_STATE, 'Submit the count first.');
      const items = await tx.inventoryCountItem.findMany({
        where: { countId: id },
      });
      const products = await lockProducts(
        tx,
        salonId,
        items.map((i) => i.productId),
      );
      for (const i of items) {
        const delta = i.countedQuantity.minus(i.systemQuantity);
        if (delta.isZero()) continue;
        const p = products.get(i.productId)!;
        if (p.stockOnHand.plus(delta).lessThan(0))
          throw fail(
            InventoryErrorCode.INSUFFICIENT_STOCK,
            `${p.name} has moved since it was counted. Count it again.`,
          );
        const m = await postEntry(tx, {
          salonId,
          productId: i.productId,
          actorUserId: count.createdByUserId,
          kind: 'ADJUSTMENT',
          delta,
          reason: `Stock count: ${i.reason}`,
          sourceType: 'COUNT',
          sourceId: id,
          key: `cnt:${i.id}`,
        });
        await tx.inventoryCountItem.update({
          where: { id: i.id },
          data: { movementId: m.id },
        });
      }
      await tx.inventoryCount.update({
        where: { id },
        data: {
          status: 'APPROVED',
          reviewedAt: new Date(),
          reviewedByUserId: userId,
        },
      });
      await audit(
        tx,
        userId,
        'INVENTORY_COUNT_APPROVED',
        'InventoryCount',
        id,
        { salonId },
      );
    }, TX);
    return this.oneCount(salonId, id);
  }

  async cancelCount(
    userId: string,
    salonId: string,
    id: string,
  ): Promise<StockCountDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    await this.prisma.$transaction(async (tx) => {
      const count = await this.lockCount(tx, salonId, id);
      if (count.status === 'CANCELLED') return;
      if (count.status === 'APPROVED')
        throw fail(
          Code.INVALID_STATE,
          'This count was already applied to the stock.',
        );
      await tx.inventoryCount.update({
        where: { id },
        data: { status: 'CANCELLED' },
      });
      await audit(
        tx,
        userId,
        'INVENTORY_COUNT_CANCELLED',
        'InventoryCount',
        id,
        { salonId },
      );
    }, TX);
    return this.oneCount(salonId, id);
  }

  private async lockCount(tx: Tx, salonId: string, id: string) {
    await tx.$queryRaw(
      Prisma.sql`SELECT "id" FROM "inventory_counts" WHERE "id" = ${id} AND "salonId" = ${salonId} FOR UPDATE`,
    );
    const row = await tx.inventoryCount.findFirst({ where: { id, salonId } });
    if (!row) throw notFound('That count');
    return row;
  }

  private async countDtos(
    salonId: string,
    id?: string,
  ): Promise<StockCountDto[]> {
    const rows = await this.prisma.inventoryCount.findMany({
      where: { salonId, ...(id ? { id } : {}) },
      include: countInclude,
      orderBy: { createdAt: 'desc' },
      take: 30,
    });
    const names = await personNames(
      this.prisma,
      rows.flatMap((r) => [r.createdByUserId, r.reviewedByUserId]),
      [salonId],
    );
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      note: r.note,
      createdBy: names.get(r.createdByUserId) ?? null,
      createdAt: r.createdAt.toISOString(),
      submittedAt: r.submittedAt?.toISOString() ?? null,
      reviewedAt: r.reviewedAt?.toISOString() ?? null,
      reviewedBy: names.get(r.reviewedByUserId ?? '') ?? null,
      differences: r.items.filter(
        (i) => !i.countedQuantity.equals(i.systemQuantity),
      ).length,
      items: r.items.map((i) => {
        const difference = i.countedQuantity.minus(i.systemQuantity);
        return {
          productId: i.productId,
          productName: i.product.name,
          unit: i.product.unit,
          customUnitName: i.product.customUnitName,
          systemQuantity: q3(i.systemQuantity),
          countedQuantity: q3(i.countedQuantity),
          difference: q3(difference),
          differenceValue: i.product.costUnknown
            ? null
            : m2(difference.times(i.product.averageUnitCost)),
          reason: i.reason,
          applied: !!i.movementId,
        };
      }),
    }));
  }

  // ---------- Branch transfers ----------

  async listTransfers(
    userId: string,
    salonId: string,
  ): Promise<BranchTransferDto[]> {
    await this.access.assertInventoryAccess(userId, salonId);
    const rows = await this.prisma.inventoryTransfer.findMany({
      where: { OR: [{ fromSalonId: salonId }, { toSalonId: salonId }] },
      include: transferInclude,
      orderBy: { dispatchedAt: 'desc' },
      take: 100,
    });
    return rows.map((r) => transferDto(r, salonId));
  }

  /** Stock leaves this branch now and arrives only when the other branch confirms it. */
  async dispatch(
    userId: string,
    salonId: string,
    rawKey: string | undefined,
    input: CreateBranchTransferInput,
  ): Promise<{ transfer: BranchTransferDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    if (input.toSalonId === salonId)
      throw fail(
        Code.SAME_BRANCH,
        'Choose another branch.',
        HttpStatus.BAD_REQUEST,
      );
    // Both ends must be this person's own: stock can never be pushed into a stranger's shop.
    await this.access.assertInventoryAccess(userId, input.toSalonId);
    const key = requireKey(rawKey);
    const requestHash = hashOf(input);
    const { row, created } = await once(
      () =>
        this.prisma.inventoryTransfer.findUnique({
          where: {
            fromSalonId_idempotencyKey: {
              fromSalonId: salonId,
              idempotencyKey: key,
            },
          },
        }),
      requestHash,
      () =>
        this.prisma.$transaction(async (tx) => {
          const products = await lockProducts(
            tx,
            salonId,
            input.lines.map((l) => l.productId),
          );
          const transfer = await tx.inventoryTransfer.create({
            data: {
              fromSalonId: salonId,
              toSalonId: input.toSalonId,
              note: trimmed(input.note),
              dispatchedBy: userId,
              idempotencyKey: key,
              requestHash,
            },
          });
          for (const l of input.lines) {
            const p = products.get(l.productId)!;
            const quantity = dec(l.quantity.toFixed(3));
            assertEnough(p, quantity, true);
            const itemId = randomUUID();
            const out = await postEntry(tx, {
              salonId,
              productId: l.productId,
              actorUserId: userId,
              kind: 'TRANSFER_OUT',
              delta: quantity.negated(),
              reason: input.note,
              batchId: l.batchId,
              // One group per line ties the arrival to exactly the batches that left.
              transferGroupId: itemId,
              sourceType: 'BRANCH_TRANSFER',
              sourceId: transfer.id,
              key: `tr-out:${itemId}`,
            });
            await tx.inventoryTransferItem.create({
              data: {
                id: itemId,
                transferId: transfer.id,
                fromSalonId: salonId,
                productId: l.productId,
                toProductId: await this.twin(tx, l.productId, input.toSalonId),
                quantity,
                unitCost: p.costUnknown ? null : p.averageUnitCost,
                outMovementId: out.id,
              },
            });
          }
          await audit(
            tx,
            userId,
            'INVENTORY_TRANSFER_DISPATCHED',
            'InventoryTransfer',
            transfer.id,
            { salonId, toSalonId: input.toSalonId, lines: input.lines.length },
          );
          return transfer;
        }, TX),
    );
    return { transfer: await this.oneTransfer(salonId, row.id), created };
  }

  /** The same product in the other branch: the same catalog product, or the same name and unit; else a copy. */
  private async twin(
    tx: Tx,
    productId: string,
    toSalonId: string,
  ): Promise<string> {
    const p = await tx.inventoryProduct.findUniqueOrThrow({
      where: { id: productId },
      include: { category: { select: { name: true, normalizedName: true } } },
    });
    await tx.$queryRaw(
      Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`inventory-add:${toSalonId}`}))::text`,
    );
    const found = await tx.inventoryProduct.findFirst({
      where: {
        salonId: toSalonId,
        unit: p.unit,
        customUnitName: p.customUnitName,
        ...(p.globalProductId
          ? { globalProductId: p.globalProductId, usage: p.usage }
          : { normalizedName: p.normalizedName }),
      },
      orderBy: { isActive: 'desc' },
      select: { id: true, isActive: true },
    });
    if (found) {
      if (!found.isActive)
        await tx.inventoryProduct.update({
          where: { id: found.id },
          data: { isActive: true },
        });
      return found.id;
    }
    const category = p.category
      ? await tx.inventoryCategory.upsert({
          where: {
            salonId_normalizedName: {
              salonId: toSalonId,
              normalizedName: p.category.normalizedName,
            },
          },
          create: { salonId: toSalonId, ...p.category },
          update: {},
          select: { id: true },
        })
      : null;
    // The same catalog product counted in another unit there would break the one-per-use rule.
    const linked =
      p.globalProductId &&
      (await tx.inventoryProduct.count({
        where: {
          salonId: toSalonId,
          globalProductId: p.globalProductId,
          usage: p.usage,
        },
      }));
    const created = await tx.inventoryProduct.create({
      data: {
        salonId: toSalonId,
        globalProductId: linked ? null : p.globalProductId,
        usage: p.usage,
        name: p.name,
        normalizedName: p.normalizedName,
        unit: p.unit,
        categoryId: category?.id ?? null,
        contentSize: p.contentSize,
        contentUnit: p.contentUnit,
        brand: p.brand,
        imageUrl: p.imageUrl,
        customUnitName: p.customUnitName,
        purchaseUnitName: p.purchaseUnitName,
        unitsPerPurchaseUnit: p.unitsPerPurchaseUnit,
        shelfLifeAfterOpeningDays: p.shelfLifeAfterOpeningDays,
        sellingPrice: p.sellingPrice,
        mrp: p.mrp,
        hsnCode: p.hsnCode,
        gstRatePercent: p.gstRatePercent,
      },
      select: { id: true },
    });
    return created.id;
  }

  async receiveTransfer(
    userId: string,
    salonId: string,
    id: string,
    rawKey: string | undefined,
    input: ReceiveBranchTransferInput,
  ): Promise<BranchTransferDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const prefix = `tr-in:${hashOf(`${id}:${key}`).slice(0, 40)}`;
    await this.prisma.$transaction(async (tx) => {
      const t = await this.lockTransfer(tx, id, { toSalonId: salonId });
      // The same tap again: what it received is already here.
      if (
        await tx.inventoryMovement.count({
          where: { salonId, idempotencyKey: { startsWith: `${prefix}:` } },
        })
      )
        return;
      if (t.status === 'RECEIVED' && input.lines.every((l) => !l.quantity))
        return;
      if (!['DISPATCHED', 'PARTIALLY_RECEIVED'].includes(t.status))
        throw fail(Code.INVALID_STATE, 'This transfer is already closed.');
      const items = await tx.inventoryTransferItem.findMany({
        where: { transferId: id },
        include: { product: { select: { name: true } } },
      });
      const given = new Map(input.lines.map((l) => [l.itemId, l]));
      for (const l of input.lines)
        if (!items.some((i) => i.id === l.itemId))
          throw notFound('That transfer line');
      await lockProducts(
        tx,
        salonId,
        items.map((i) => i.toProductId!),
      );
      let open = false;
      for (const i of items) {
        const l = given.get(i.id);
        const quantity = dec(l?.quantity.toFixed(3));
        const left = i.quantity
          .minus(i.receivedQuantity)
          .minus(i.returnedQuantity);
        if (quantity.greaterThan(left))
          throw fail(
            Code.TOO_MUCH,
            `Only ${Number(left)} of ${i.product.name} are still on the way.`,
          );
        const short = left.minus(quantity);
        const why = trimmed(l?.discrepancyReason) ?? i.discrepancyReason;
        if (short.greaterThan(0)) {
          if (input.close && !why)
            throw fail(
              Code.INVALID_STATE,
              `Say what happened to the missing ${i.product.name}.`,
              HttpStatus.BAD_REQUEST,
            );
          open = true;
        }
        if (quantity.greaterThan(0))
          await postEntry(tx, {
            salonId,
            productId: i.toProductId!,
            actorUserId: userId,
            kind: 'TRANSFER_IN',
            delta: quantity,
            unitCost: i.unitCost,
            costUnknown: i.unitCost === null,
            transferGroupId: i.id,
            sourceType: 'BRANCH_TRANSFER',
            sourceId: id,
            key: `${prefix}:${i.id}`,
          });
        await tx.inventoryTransferItem.update({
          where: { id: i.id },
          data: {
            receivedQuantity: { increment: quantity },
            discrepancyReason: why,
          },
        });
      }
      const closed = !open || input.close;
      await tx.inventoryTransfer.update({
        where: { id },
        data: closed
          ? { status: 'RECEIVED', closedAt: new Date(), closedBy: userId }
          : { status: 'PARTIALLY_RECEIVED' },
      });
      await audit(
        tx,
        userId,
        'INVENTORY_TRANSFER_RECEIVED',
        'InventoryTransfer',
        id,
        { salonId, closed, short: open },
      );
    }, TX);
    return this.oneTransfer(salonId, id);
  }

  /** The sending branch takes back a transfer nobody has received; each batch gets its stock back. */
  async cancelTransfer(
    userId: string,
    salonId: string,
    id: string,
  ): Promise<BranchTransferDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    await this.prisma.$transaction(async (tx) => {
      const t = await this.lockTransfer(tx, id, { fromSalonId: salonId });
      if (t.status === 'CANCELLED') return;
      if (t.status !== 'DISPATCHED')
        throw fail(
          Code.INVALID_STATE,
          'The other branch has already received some of it.',
        );
      const items = await tx.inventoryTransferItem.findMany({
        where: { transferId: id },
      });
      await lockProducts(
        tx,
        salonId,
        items.map((i) => i.productId),
      );
      for (const i of items) {
        await postEntry(tx, {
          salonId,
          productId: i.productId,
          actorUserId: userId,
          kind: 'TRANSFER_IN',
          delta: i.quantity,
          unitCost: i.unitCost,
          costUnknown: i.unitCost === null,
          reason: 'Transfer cancelled',
          transferGroupId: i.id,
          reversesMovementId: i.outMovementId,
          sourceType: 'BRANCH_TRANSFER',
          sourceId: id,
          key: `tr-back:${i.id}`,
        });
        await tx.inventoryTransferItem.update({
          where: { id: i.id },
          data: { returnedQuantity: i.quantity },
        });
      }
      await tx.inventoryTransfer.update({
        where: { id },
        data: { status: 'CANCELLED', closedAt: new Date(), closedBy: userId },
      });
      await audit(
        tx,
        userId,
        'INVENTORY_TRANSFER_CANCELLED',
        'InventoryTransfer',
        id,
        { salonId },
      );
    }, TX);
    return this.oneTransfer(salonId, id);
  }

  private async lockTransfer(
    tx: Tx,
    id: string,
    side: { toSalonId: string } | { fromSalonId: string },
  ) {
    await tx.$queryRaw(
      Prisma.sql`SELECT "id" FROM "inventory_transfers" WHERE "id" = ${id} FOR UPDATE`,
    );
    const row = await tx.inventoryTransfer.findFirst({
      where: { id, ...side },
    });
    if (!row) throw notFound('That transfer');
    return row;
  }

  private async oneTransfer(
    salonId: string,
    id: string,
  ): Promise<BranchTransferDto> {
    return transferDto(
      await this.prisma.inventoryTransfer.findUniqueOrThrow({
        where: { id },
        include: transferInclude,
      }),
      salonId,
    );
  }

  // ---------- Counter sales ----------

  async listSales(
    userId: string,
    salonId: string,
    page: { offset: number; limit: number },
  ): Promise<RetailSalePageDto> {
    await this.access.assertInventoryAccess(userId, salonId);
    const items = await this.saleDtos(salonId, {}, page.offset, page.limit + 1);
    return {
      items: items.slice(0, page.limit),
      hasMore: items.length > page.limit,
    };
  }

  /** Saving a sale is finalising it: stock leaves here, once, and nowhere else. */
  async sell(
    userId: string,
    salonId: string,
    rawKey: string | undefined,
    input: CreateRetailSaleInput,
  ): Promise<{ sale: RetailSaleDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const [staff, visit] = await Promise.all([
      input.staffId
        ? this.prisma.salonStaff.count({
            where: { id: input.staffId, salonId },
          })
        : 1,
      input.queueEntryId
        ? this.prisma.queueEntry.count({
            where: { id: input.queueEntryId, salonId },
          })
        : 1,
    ]);
    if (!staff) throw notFound('That team member');
    if (!visit) throw notFound('That visit');
    const requestHash = hashOf(input);
    const { row, created } = await once(
      () =>
        this.prisma.inventoryRetailSale.findUnique({
          where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
        }),
      requestHash,
      () =>
        this.prisma.$transaction(async (tx) => {
          const ids = input.lines.map((l) => l.productId);
          const products = await lockProducts(tx, salonId, ids);
          const held = await reservedUnits(tx, ids);
          const lines = input.lines.map((l) => ({
            ...l,
            qty: dec(l.quantity.toFixed(3)),
            total: dec(l.quantity).times(l.unitPrice).toDecimalPlaces(2),
          }));
          for (const l of lines) {
            const p = products.get(l.productId)!;
            if (!p.isActive || p.usage === 'PROFESSIONAL')
              throw fail(
                Code.INVALID_STATE,
                `${p.name} is kept for salon use. Change its use to Retail or Both to sell it.`,
              );
            assertEnough(p, l.qty, true);
            // Units promised to online orders are not sold a second time over the counter.
            const promised = held.get(l.productId) ?? 0;
            if (
              promised > 0 &&
              l.qty.greaterThan(p.stockOnHand.minus(promised))
            )
              throw fail(
                InventoryErrorCode.INSUFFICIENT_STOCK,
                `Only ${availableUnits(p.stockOnHand, promised)} of ${p.name} are free to sell; the rest is held for online orders or expired.`,
              );
          }
          const sale = await tx.inventoryRetailSale.create({
            data: {
              salonId,
              number: await nextNumber(tx, 'inventory_retail_sales', salonId),
              queueEntryId: input.queueEntryId ?? null,
              staffId: input.staffId ?? null,
              customerName: trimmed(input.customerName),
              paymentMethod: input.paymentMethod,
              total: m2(lines.reduce((a, l) => a.plus(l.total), dec(0))),
              note: trimmed(input.note),
              actorUserId: userId,
              idempotencyKey: key,
              requestHash,
            },
          });
          for (const l of lines) {
            const p = products.get(l.productId)!;
            const m = await postEntry(tx, {
              salonId,
              productId: l.productId,
              actorUserId: userId,
              kind: 'SALE',
              delta: l.qty.negated(),
              reference: `S-${sale.number}`,
              reason: input.note,
              sourceType: 'SALE',
              sourceId: sale.id,
              key: `sale:${sale.id}:${l.productId}`,
            });
            await tx.inventoryRetailSaleItem.create({
              data: {
                saleId: sale.id,
                salonId,
                productId: l.productId,
                quantity: l.qty,
                unitPrice: l.unitPrice.toFixed(2),
                lineTotal: l.total,
                unitCost: p.costUnknown ? null : p.averageUnitCost,
                movementId: m.id,
              },
            });
          }
          await audit(
            tx,
            userId,
            'INVENTORY_SALE_RECORDED',
            'InventoryRetailSale',
            sale.id,
            { salonId, number: sale.number, total: m2(sale.total) },
          );
          return sale;
        }, TX),
    );
    return { sale: await this.oneSale(salonId, row.id), created };
  }

  /** A return goes back on the shelf only for the lines a person marked so. */
  async returnSale(
    userId: string,
    salonId: string,
    saleId: string,
    rawKey: string | undefined,
    input: RetailReturnInput,
  ): Promise<{ sale: RetailSaleDto; created: boolean }> {
    await this.access.assertInventoryAccess(userId, salonId);
    const key = requireKey(rawKey);
    const requestHash = hashOf({ saleId, input });
    const { created } = await once(
      () =>
        this.prisma.inventoryRetailReturn.findUnique({
          where: { salonId_idempotencyKey: { salonId, idempotencyKey: key } },
        }),
      requestHash,
      () =>
        this.prisma.$transaction(async (tx) => {
          await tx.$queryRaw(
            Prisma.sql`SELECT "id" FROM "inventory_retail_sales" WHERE "id" = ${saleId} FOR UPDATE`,
          );
          const sale = await tx.inventoryRetailSale.findFirst({
            where: { id: saleId, salonId },
            include: {
              items: { include: { product: { select: { name: true } } } },
              returns: { select: { refundAmount: true } },
            },
          });
          if (!sale) throw notFound('That sale');
          const chosen = input.lines.map((l) => {
            const item = sale.items.find((i) => i.id === l.itemId);
            if (!item) throw notFound('That sale line');
            const open = item.quantity.minus(item.returnedQuantity);
            if (open.lessThan(l.quantity))
              throw fail(
                Code.TOO_MUCH,
                `Only ${Number(open)} of ${item.product.name} can be returned.`,
              );
            return {
              item,
              qty: dec(l.quantity.toFixed(3)),
              restock: l.restock,
            };
          });
          const refunded = sale.returns.reduce(
            (a, r) => a.plus(r.refundAmount),
            dec(0),
          );
          if (refunded.plus(input.refundAmount).greaterThan(sale.total))
            throw fail(
              Code.TOO_MUCH,
              `At most ${m2(sale.total.minus(refunded))} can still be refunded on this sale.`,
            );
          await lockProducts(
            tx,
            salonId,
            chosen.map((c) => c.item.productId),
          );
          const saved = await tx.inventoryRetailReturn.create({
            data: {
              saleId,
              salonId,
              lines: chosen.map((c) => ({
                itemId: c.item.id,
                quantity: q3(c.qty),
                restock: c.restock,
              })),
              refundAmount: input.refundAmount.toFixed(2),
              restockedCost: m2(
                chosen
                  .filter((c) => c.restock)
                  .reduce(
                    (a, c) => a.plus(c.qty.times(c.item.unitCost ?? 0)),
                    dec(0),
                  ),
              ),
              reason: input.reason,
              actorUserId: userId,
              idempotencyKey: key,
              requestHash,
            },
          });
          for (const c of chosen) {
            await tx.inventoryRetailSaleItem.update({
              where: { id: c.item.id },
              data: { returnedQuantity: { increment: c.qty } },
            });
            if (c.restock)
              await postEntry(tx, {
                salonId,
                productId: c.item.productId,
                actorUserId: userId,
                kind: 'CUSTOMER_RETURN',
                delta: c.qty,
                reason: input.reason,
                reference: `S-${sale.number}`,
                reversesMovementId: c.item.movementId,
                sourceType: 'SALE_RETURN',
                sourceId: saleId,
                key: `sret:${saved.id}:${c.item.id}`,
              });
          }
          await audit(
            tx,
            userId,
            'INVENTORY_SALE_RETURNED',
            'InventoryRetailSale',
            saleId,
            { salonId, refund: input.refundAmount.toFixed(2) },
          );
          return saved;
        }, TX),
    );
    return { sale: await this.oneSale(salonId, saleId), created };
  }

  private async oneSale(salonId: string, id: string): Promise<RetailSaleDto> {
    return (await this.saleDtos(salonId, { id }, 0, 1))[0];
  }

  private async saleDtos(
    salonId: string,
    where: { id?: string },
    skip: number,
    take: number,
  ): Promise<RetailSaleDto[]> {
    const rows = await this.prisma.inventoryRetailSale.findMany({
      where: { salonId, ...where },
      include: saleInclude,
      orderBy: [{ soldAt: 'desc' }, { number: 'desc' }],
      skip,
      take,
    });
    const staff = new Map(
      (
        await this.prisma.salonStaff.findMany({
          where: { salonId, id: { in: rows.flatMap((r) => r.staffId ?? []) } },
          select: { id: true, displayName: true },
        })
      ).map((s) => [s.id, s.displayName]),
    );
    return rows.map((r) => ({
      id: r.id,
      number: r.number,
      soldAt: r.soldAt.toISOString(),
      customerName: r.customerName,
      staffName: staff.get(r.staffId ?? '') ?? null,
      paymentMethod: r.paymentMethod,
      total: m2(r.total),
      refunded: m2(r.returns.reduce((a, x) => a.plus(x.refundAmount), dec(0))),
      items: r.items.map((i) => ({
        id: i.id,
        productId: i.productId,
        productName: i.product.name,
        unit: i.product.unit,
        customUnitName: i.product.customUnitName,
        quantity: q3(i.quantity),
        returnedQuantity: q3(i.returnedQuantity),
        unitPrice: m2(i.unitPrice),
        lineTotal: m2(i.lineTotal),
      })),
    }));
  }
}

function transferDto(r: TransferRow, salonId: string): BranchTransferDto {
  return {
    id: r.id,
    direction: r.fromSalonId === salonId ? 'OUT' : 'IN',
    from: r.fromSalon,
    to: r.toSalon,
    status: r.status,
    note: r.note,
    dispatchedAt: r.dispatchedAt.toISOString(),
    closedAt: r.closedAt?.toISOString() ?? null,
    items: r.items.map((i) => ({
      id: i.id,
      productName: i.product.name,
      unit: i.product.unit,
      customUnitName: i.product.customUnitName,
      quantity: q3(i.quantity),
      receivedQuantity: q3(i.receivedQuantity),
      discrepancyReason: i.discrepancyReason,
    })),
  };
}
