import { Injectable } from '@nestjs/common';
import {
  ACTIVITY_GROUPS,
  type ActivityPageDto,
  type ActivityQuery,
  type AttentionDto,
  type InventoryBranchDto,
  type InventoryOverviewDto,
  type InventoryProductDetailDto,
  type StockListDto,
  type StockListQuery,
} from '@barbercue/shared';
import { Prisma } from '@prisma/client';
import { SalonAccessService } from '../../common/salon-access/salon-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryService } from '../inventory.service';
import { ServiceUsageService } from '../service-usage.service';
import { InventoryPlanningService } from './inventory-planning.service';
import { cost, dec, isoDay, m2, notFound, q3 } from './inventory-kit';
import { OUTSTANDING_SQL } from './purchase-money';
import {
  LEVEL_SQL,
  activityInclude,
  dayRange,
  percentOf,
  personNames,
  sharedCurrency,
  stockRowsSql,
  toActivity,
  toStockRow,
  type StockRecord,
} from './stock-reader';

const like = (q: string) => `%${q.replace(/[\\%_]/g, '\\$&')}%`;

/** Reading: overview, product list, one product, and the activity ledger. Nothing here changes stock. */
@Injectable()
export class InventoryOverviewService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalonAccessService,
    private readonly inventory: InventoryService,
    private readonly usage: ServiceUsageService,
    private readonly planning: InventoryPlanningService,
  ) {}

  branches(userId: string): Promise<InventoryBranchDto[]> {
    return this.access.inventoryBranches(userId);
  }

  async stock(userId: string, q: StockListQuery): Promise<StockListDto> {
    const branches = await this.access.inventoryBranches(userId, q.salonId);
    const empty = { ALL: 0, LOW: 0, OUT: 0, EXPIRING: 0, EXPIRED: 0 };
    if (!branches.length)
      return {
        items: [],
        total: 0,
        counts: empty,
        categories: [],
        brands: [],
        suppliers: [],
      };
    const ids = branches.map((b) => b.id);
    const where = [Prisma.sql`"isActive" = ${!q.archived}`];
    if (q.q) {
      const term = like(q.q);
      const code = q.q.replace(/[\s-]/g, '');
      where.push(
        Prisma.sql`("name" ILIKE ${term} OR "sku" ILIKE ${term} OR "brand" ILIKE ${term} OR "barcode" ILIKE ${like(code)} OR "barcodeCode" ILIKE ${like(code)})`,
      );
    }
    if (q.categoryId) where.push(Prisma.sql`"categoryId" = ${q.categoryId}`);
    if (q.supplierId) where.push(Prisma.sql`"supplierId" = ${q.supplierId}`);
    if (q.brand) where.push(Prisma.sql`lower("brand") = lower(${q.brand})`);
    if (q.usage) where.push(Prisma.sql`"usage" = ${q.usage}`);
    const status = {
      ALL: Prisma.sql`true`,
      LOW: Prisma.sql`"level" = 'LOW'`,
      OUT: Prisma.sql`"level" = 'OUT'`,
      EXPIRING: Prisma.sql`"soon"`,
      EXPIRED: Prisma.sql`"expired" > 0`,
    };
    const order = {
      name: Prisma.sql`"normalizedName"`,
      stock: Prisma.sql`"usable", "normalizedName"`,
      value: Prisma.sql`"value" DESC, "normalizedName"`,
      expiry: Prisma.sql`"nextExpiry" ASC NULLS LAST, "normalizedName"`,
    }[q.sort];
    const base = Prisma.sql`SELECT * FROM (SELECT r.*, ${LEVEL_SQL} AS "level" FROM (${stockRowsSql(ids)}) r) x WHERE ${Prisma.join(where, ' AND ')}`;
    const [rows, [n], categories, brands, suppliers] = await Promise.all([
      this.prisma.$queryRaw<StockRecord[]>(
        Prisma.sql`SELECT * FROM (${base}) y WHERE ${status[q.status]} ORDER BY ${order}, "id" LIMIT ${q.limit} OFFSET ${q.offset}`,
      ),
      this.prisma.$queryRaw<
        Array<Record<keyof typeof empty, bigint>>
      >(Prisma.sql`
        SELECT COUNT(*) AS "ALL", COUNT(*) FILTER (WHERE ${status.LOW}) AS "LOW", COUNT(*) FILTER (WHERE ${status.OUT}) AS "OUT",
          COUNT(*) FILTER (WHERE ${status.EXPIRING}) AS "EXPIRING", COUNT(*) FILTER (WHERE ${status.EXPIRED}) AS "EXPIRED" FROM (${base}) y`),
      this.prisma.inventoryCategory.findMany({
        where: { salonId: { in: ids } },
        select: { id: true, name: true },
        orderBy: { normalizedName: 'asc' },
      }),
      this.prisma.$queryRaw<Array<{ brand: string }>>(Prisma.sql`
        SELECT MIN(COALESCE(p."brand", g."brand")) AS "brand" FROM "inventory_products" p LEFT JOIN "global_products" g ON g."id" = p."globalProductId"
        WHERE p."salonId" IN (${Prisma.join(ids)}) AND p."isActive" AND COALESCE(p."brand", g."brand", '') <> ''
        GROUP BY lower(COALESCE(p."brand", g."brand")) ORDER BY 1 LIMIT 200`),
      this.prisma.inventorySupplier.findMany({
        where: { salonId: { in: ids } },
        select: { id: true, name: true },
        orderBy: { normalizedName: 'asc' },
      }),
    ]);
    const counts = Object.fromEntries(
      Object.keys(empty).map((k) => [k, Number(n[k as keyof typeof empty])]),
    ) as typeof empty;
    return {
      items: rows.map(toStockRow),
      total: counts[q.status],
      counts,
      categories,
      brands: brands.map((b) => b.brand),
      suppliers,
    };
  }

  async activity(userId: string, q: ActivityQuery): Promise<ActivityPageDto> {
    const branches = await this.access.inventoryBranches(userId, q.salonId);
    if (!branches.length) return { items: [], hasMore: false, actors: [] };
    return this.activityIn(branches, q);
  }

  private async activityIn(
    branches: InventoryBranchDto[],
    q: ActivityQuery,
  ): Promise<ActivityPageDto> {
    const ids = branches.map((b) => b.id);
    const text = q.q ? { contains: q.q, mode: 'insensitive' as const } : null;
    const recordedAt =
      q.from || q.to
        ? await dayRange(this.prisma, ids[0], q.from, q.to)
        : undefined;
    const [rows, people] = await Promise.all([
      this.prisma.inventoryMovement.findMany({
        where: {
          salonId: { in: ids },
          ...(q.productId ? { productId: q.productId } : {}),
          ...(q.actorUserId ? { actorUserId: q.actorUserId } : {}),
          ...(q.group ? { kind: { in: [...ACTIVITY_GROUPS[q.group]] } } : {}),
          ...(recordedAt ? { recordedAt } : {}),
          ...(text
            ? {
                OR: [
                  { product: { is: { name: text } } },
                  { product: { is: { sku: text } } },
                  { reference: text },
                  { reason: text },
                  { batchNumber: text },
                  { supplier: { is: { name: text } } },
                ],
              }
            : {}),
        },
        include: activityInclude,
        orderBy: [{ recordedAt: 'desc' }, { id: 'desc' }],
        skip: q.offset,
        take: q.limit + 1,
      }),
      this.prisma.inventoryMovement.findMany({
        where: { salonId: { in: ids } },
        distinct: ['actorUserId'],
        select: { actorUserId: true },
        take: 100,
      }),
    ]);
    const names = await personNames(
      this.prisma,
      people.map((p) => p.actorUserId),
      ids,
    );
    const branch = new Map(branches.map((b) => [b.id, b.name]));
    return {
      items: rows
        .slice(0, q.limit)
        .map((m) => toActivity(m, branch.get(m.salonId) ?? '', names)),
      hasMore: rows.length > q.limit,
      actors: [...names]
        .map(([id, name]) => ({ id, name }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }

  async overview(
    userId: string,
    salonId?: string,
  ): Promise<InventoryOverviewDto> {
    const branches = await this.access.inventoryBranches(userId, salonId);
    const totals = { products: 0, low: 0, out: 0, expiring: 0, expired: 0 };
    if (!branches.length)
      return {
        branches,
        currency: null,
        stockValue: '0.00',
        unknownCostProducts: 0,
        totals,
        attention: [],
        purchaseList: [],
        recent: [],
      };
    const ids = branches.map((b) => b.id);
    const [rows, owed, approvals, counts, transfers, missing, list, recent] =
      await Promise.all([
        this.prisma.$queryRaw<StockRecord[]>(
          Prisma.sql`SELECT * FROM (${stockRowsSql(ids)}) r WHERE "isActive" ORDER BY "normalizedName"`,
        ),
        this.prisma.$queryRaw<
          Array<{ supplier: string | null; owed: Prisma.Decimal }>
        >(Prisma.sql`
          SELECT s."name" AS "supplier", o."owed" FROM (${OUTSTANDING_SQL(ids)}) o LEFT JOIN "inventory_suppliers" s ON s."id" = o."supplierId"
          WHERE o."owed" > 0 ORDER BY o."dueOn" ASC NULLS LAST, o."owed" DESC`),
        this.prisma.inventoryApproval.findMany({
          where: { salonId: { in: ids }, status: 'PENDING' },
          select: { product: { select: { name: true } } },
        }),
        this.prisma.inventoryCount.count({
          where: { salonId: { in: ids }, status: 'SUBMITTED' },
        }),
        this.prisma.inventoryTransfer.findMany({
          where: {
            toSalonId: { in: ids },
            status: { in: ['DISPATCHED', 'PARTIALLY_RECEIVED'] },
          },
          select: { fromSalon: { select: { name: true } } },
        }),
        Promise.all(
          ids.map((id) =>
            this.usage.listVisits(userId, id, { filter: 'missing' }),
          ),
        ),
        this.planning.suggestions(branches),
        this.activityIn(branches, { offset: 0, limit: 8 }),
      ]);
    const stock = rows.map(toStockRow);
    const attention: AttentionDto[] = [];
    const add = (
      kind: AttentionDto['kind'],
      names: (string | null)[],
      amount: string | null = null,
      count = names.length,
    ) => {
      if (count)
        attention.push({
          kind,
          count,
          amount,
          names: [...new Set(names.filter((x): x is string => !!x))].slice(
            0,
            3,
          ),
          salonId: ids.length === 1 ? ids[0] : null,
        });
    };
    const named = (f: (r: (typeof stock)[number]) => boolean) =>
      stock.filter(f).map((r) => r.name);
    const out = named((r) => r.level === 'OUT');
    const low = named((r) => r.level === 'LOW');
    const expired = named((r) => Number(r.expiredStock) > 0);
    const expiring = named((r) => r.expiringSoon);
    const unknown = named((r) => r.costUnknown && Number(r.stockOnHand) > 0);
    add('OUT', out);
    add('EXPIRED', expired);
    add('LOW', low);
    add('EXPIRING', expiring);
    add(
      'PAYMENT',
      owed.map((o) => o.supplier),
      m2(owed.reduce((a, o) => a.plus(o.owed), dec(0))),
    );
    add(
      'APPROVAL',
      approvals.map((a) => a.product.name),
      null,
      approvals.length + counts,
    );
    add(
      'TRANSFER',
      transfers.map((t) => t.fromSalon.name),
    );
    add(
      'MISSING_USAGE',
      [],
      null,
      missing.reduce((a, v) => a + v.missingCount, 0),
    );
    add('UNKNOWN_COST', unknown);
    return {
      branches,
      currency: sharedCurrency(branches),
      stockValue: m2(rows.reduce((a, r) => a.plus(r.value), dec(0))),
      unknownCostProducts: unknown.length,
      totals: {
        products: stock.length,
        low: low.length,
        out: out.length,
        expiring: expiring.length,
        expired: expired.length,
      },
      attention,
      purchaseList: list.slice(0, 20),
      recent: recent.items,
    };
  }

  async detail(
    userId: string,
    salonId: string,
    productId: string,
  ): Promise<InventoryProductDetailDto> {
    const [branch] = await this.access.inventoryBranches(userId, salonId);
    const [row] = await this.prisma.$queryRaw<StockRecord[]>(
      Prisma.sql`SELECT * FROM (${stockRowsSql([salonId])}) r WHERE "id" = ${productId}`,
    );
    if (!row) throw notFound('That product');
    const product = await this.inventory.getProduct(salonId, productId);
    const [batches, recent, rules, purchase, onOrder, pendingApprovals, all] =
      await Promise.all([
        this.prisma.inventoryBatch.findMany({
          where: { productId, remaining: { gt: 0 } },
          orderBy: [
            { useBy: { sort: 'asc', nulls: 'last' } },
            { receivedAt: 'asc' },
          ],
        }),
        this.activityIn([branch], { productId, offset: 0, limit: 5 }),
        this.prisma.serviceProductRule.findMany({
          where: {
            salonId,
            OR: [
              { defaultProductId: productId },
              ...(product.category
                ? [
                    {
                      defaultProductId: null,
                      inventoryCategoryId: product.category.id,
                    },
                  ]
                : []),
            ],
          },
          include: { service: { select: { name: true } } },
          orderBy: { service: { name: 'asc' } },
        }),
        this.prisma.inventoryPurchaseItem.findFirst({
          where: { productId, salonId, receivedQuantity: { gt: 0 } },
          include: {
            purchase: { include: { supplier: { select: { name: true } } } },
          },
          orderBy: { purchase: { createdAt: 'desc' } },
        }),
        this.planning.onOrder([salonId]),
        this.prisma.inventoryApproval.count({
          where: { productId, status: 'PENDING' },
        }),
        this.access.inventoryBranches(userId),
      ]);
    const others = all.filter((b) => b.id !== salonId);
    const elsewhere = others.length
      ? await this.prisma.inventoryProduct.findMany({
          where: {
            salonId: { in: others.map((b) => b.id) },
            isActive: true,
            unit: product.unit,
            // The same catalog product, or failing that the same name counted in the same unit.
            ...(product.globalProductId
              ? { globalProductId: product.globalProductId }
              : { normalizedName: product.name.trim().toLowerCase() }),
          },
          select: { id: true, salonId: true, stockOnHand: true },
        })
      : [];
    const [{ today }] = await this.prisma.$queryRaw<Array<{ today: Date }>>(
      Prisma.sql`SELECT "fastque_inventory_today"(${salonId}) AS "today"`,
    );
    const entry = purchase
      ? null
      : await this.prisma.inventoryMovement.findFirst({
          where: { productId, kind: 'PURCHASE' },
          include: { supplier: { select: { name: true } } },
          orderBy: { recordedAt: 'desc' },
        });
    const price = row.sellingPrice;
    return {
      product,
      row: toStockRow(row),
      role: branch.role,
      grossProfit:
        price && price.greaterThan(0) && !row.costUnknown
          ? {
              amount: m2(price.minus(row.averageUnitCost)),
              percent: percentOf(price.minus(row.averageUnitCost), price),
            }
          : null,
      batches: batches.map((b) => ({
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
      })),
      recent: recent.items,
      recipes: rules.map((r) => ({
        serviceId: r.serviceId,
        serviceName: r.service.name,
        quantity: q3(r.quantity),
        unit: r.unit,
        autoDeduct: r.autoDeduct,
      })),
      lastPurchase: purchase
        ? {
            purchaseId: purchase.purchaseId,
            supplierName: purchase.purchase.supplier?.name ?? null,
            invoiceNumber: purchase.purchase.invoiceNumber,
            on:
              isoDay(purchase.purchase.invoiceDate) ??
              purchase.purchase.createdAt.toISOString().slice(0, 10),
            unitCost: cost(purchase.unitCost),
          }
        : entry
          ? {
              purchaseId: null,
              supplierName: entry.supplier?.name ?? null,
              invoiceNumber: entry.reference,
              on: isoDay(entry.recordedAt)!,
              unitCost: cost(entry.unitCost),
            }
          : null,
      onOrder: q3(onOrder.get(productId)),
      branchStock: elsewhere.map((p) => ({
        salonId: p.salonId,
        salonName: others.find((b) => b.id === p.salonId)!.name,
        productId: p.id,
        stockOnHand: q3(p.stockOnHand),
      })),
      pendingApprovals,
    };
  }
}
