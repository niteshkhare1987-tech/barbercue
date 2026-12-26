import type {
  ActivityDto,
  InventoryBranchDto,
  StockRowDto,
} from '@barbercue/shared';
import { Prisma, type InventoryUnit, type StockUsage } from '@prisma/client';
import { cost, dec, isoDay, m2, q3, type Db } from './inventory-kit';

/** Stock expiring within this many days is called out. The same horizon the forecast uses. */
export const EXPIRING_DAYS = 30;

/**
 * One row per product with everything lists and totals need. `usable` leaves out batches past their
 * use-by date on the shop's own calendar day.
 */
export const stockRowsSql = (salonIds: string[]) => Prisma.sql`
  SELECT p."id", p."salonId", s."name" AS "salonName", p."name", p."normalizedName", p."sku", p."unit"::text AS "unit",
    p."customUnitName", p."usage"::text AS "usage", p."categoryId", p."supplierId", c."name" AS "categoryName", sup."name" AS "supplierName",
    COALESCE(p."brand", g."brand") AS "brand", bc."display" AS "barcode", bc."code" AS "barcodeCode",
    COALESCE(p."imageUrl", img."url") AS "imageUrl",
    p."stockOnHand", p."averageUnitCost", p."costUnknown", p."sellingPrice", p."reorderThreshold", p."isActive",
    p."stockOnHand" - COALESCE(b."expired", 0) AS "usable", COALESCE(b."expired", 0) AS "expired", b."next" AS "nextExpiry",
    COALESCE(b."soon", false) AS "soon", p."stockOnHand" * p."averageUnitCost" AS "value"
  FROM "inventory_products" p
  JOIN (SELECT "id", "name", "fastque_inventory_today"("id") AS "today" FROM "salons" WHERE "id" IN (${Prisma.join(salonIds)})) s ON s."id" = p."salonId"
  LEFT JOIN "inventory_categories" c ON c."id" = p."categoryId"
  LEFT JOIN "inventory_suppliers" sup ON sup."id" = p."supplierId"
  LEFT JOIN "global_products" g ON g."id" = p."globalProductId"
  LEFT JOIN LATERAL (SELECT "display", "code" FROM "global_product_barcodes" WHERE "productId" = p."globalProductId" ORDER BY "createdAt" LIMIT 1) bc ON true
  LEFT JOIN LATERAL (SELECT "url" FROM "global_product_images" WHERE "productId" = p."globalProductId" ORDER BY "sortOrder" LIMIT 1) img ON true
  LEFT JOIN LATERAL (
    SELECT SUM("remaining") FILTER (WHERE "useBy" < s."today") AS "expired", MIN("useBy") AS "next",
      BOOL_OR("useBy" >= s."today" AND "useBy" <= s."today" + ${EXPIRING_DAYS}::int) AS "soon"
    FROM "inventory_batches" WHERE "productId" = p."id" AND "remaining" > 0
  ) b ON true`;

export interface StockRecord {
  id: string;
  salonId: string;
  salonName: string;
  name: string;
  sku: string | null;
  unit: InventoryUnit;
  customUnitName: string | null;
  usage: StockUsage;
  categoryName: string | null;
  supplierId: string | null;
  supplierName: string | null;
  brand: string | null;
  barcode: string | null;
  imageUrl: string | null;
  stockOnHand: Prisma.Decimal;
  averageUnitCost: Prisma.Decimal;
  costUnknown: boolean;
  sellingPrice: Prisma.Decimal | null;
  reorderThreshold: Prisma.Decimal;
  isActive: boolean;
  usable: Prisma.Decimal;
  expired: Prisma.Decimal;
  nextExpiry: Date | null;
  soon: boolean;
  value: Prisma.Decimal;
}

/** Out: nothing usable. Low: at or below the shop's own minimum. */
export const LEVEL_SQL = Prisma.sql`CASE WHEN "usable" <= 0 THEN 'OUT' WHEN "usable" <= "reorderThreshold" THEN 'LOW' ELSE 'OK' END`;

export function toStockRow(r: StockRecord): StockRowDto {
  return {
    id: r.id,
    salonId: r.salonId,
    salonName: r.salonName,
    name: r.name,
    brand: r.brand,
    sku: r.sku,
    barcode: r.barcode,
    imageUrl: r.imageUrl,
    unit: r.unit,
    customUnitName: r.customUnitName,
    usage: r.usage,
    categoryName: r.categoryName,
    supplierName: r.supplierName,
    stockOnHand: q3(r.stockOnHand),
    usableStock: q3(r.usable),
    expiredStock: q3(r.expired),
    minimum: q3(r.reorderThreshold),
    level: r.usable.lessThanOrEqualTo(0)
      ? 'OUT'
      : r.usable.lessThanOrEqualTo(r.reorderThreshold)
        ? 'LOW'
        : 'OK',
    nextExpiry: isoDay(r.nextExpiry),
    expiringSoon: r.soon,
    averageUnitCost: cost(r.averageUnitCost)!,
    costUnknown: r.costUnknown,
    value: m2(r.value),
    sellingPrice: r.sellingPrice ? m2(r.sellingPrice) : null,
    isActive: r.isActive,
  };
}

export const activityInclude = {
  product: {
    select: {
      id: true,
      name: true,
      sku: true,
      unit: true,
      customUnitName: true,
    },
  },
  supplier: { select: { id: true, name: true } },
} satisfies Prisma.InventoryMovementInclude;
export type ActivityRecord = Prisma.InventoryMovementGetPayload<{
  include: typeof activityInclude;
}>;

export function toActivity(
  m: ActivityRecord,
  salonName: string,
  names: Map<string, string>,
): ActivityDto {
  const unitCost = m.unitCost ?? m.averageUnitCostAfter;
  return {
    id: m.id,
    salonId: m.salonId,
    salonName,
    productId: m.productId,
    productName: m.product.name,
    sku: m.product.sku,
    unit: m.product.unit,
    customUnitName: m.product.customUnitName,
    kind: m.kind,
    quantityDelta: q3(m.quantityDelta),
    unitCost: cost(m.unitCost),
    costUnknown: m.costUnknown,
    value: m.costUnknown ? null : m2(m.quantityDelta.abs().times(unitCost)),
    stockAfter: q3(m.stockAfter),
    averageUnitCostAfter: cost(m.averageUnitCostAfter)!,
    supplier: m.supplier,
    actorUserId: m.actorUserId,
    actorName: names.get(m.actorUserId) ?? null,
    reason: m.reason,
    reference: m.reference,
    recordedAt: m.recordedAt.toISOString(),
    batchNumber: m.batchNumber,
    expiryDate: isoDay(m.expiryDate),
    sourceType: m.sourceType,
    sourceId: m.sourceId,
  };
}

/** Names as the shop knows people: the roster first, then the person's own profile. Never an e-mail. */
export async function personNames(
  db: Db,
  userIds: (string | null | undefined)[],
  salonIds: string[],
): Promise<Map<string, string>> {
  const ids = [...new Set(userIds.filter((u): u is string => !!u))];
  if (!ids.length) return new Map();
  const [profiles, staff] = await Promise.all([
    db.userProfile.findMany({
      where: { userId: { in: ids }, displayName: { not: null } },
      select: { userId: true, displayName: true },
    }),
    db.salonStaff.findMany({
      where: { userId: { in: ids }, salonId: { in: salonIds } },
      select: { userId: true, displayName: true },
    }),
  ]);
  return new Map([
    ...profiles.map((p) => [p.userId, p.displayName!] as const),
    ...staff.map((s) => [s.userId, s.displayName] as const),
  ]);
}

/** One currency for a total, or null when the branches do not share one (then nothing is summed as money). */
export const sharedCurrency = (branches: InventoryBranchDto[]) => {
  const all = new Set(branches.map((b) => b.currency));
  return all.size === 1 ? [...all][0] : null;
};

export async function dayRange(
  db: Pick<Db, '$queryRaw'>,
  salonId: string,
  from: string | undefined,
  to: string | undefined,
): Promise<{ gte?: Date; lt?: Date }> {
  const [r] = await db.$queryRaw<
    Array<{ gte: Date | null; lt: Date | null }>
  >(Prisma.sql`
    SELECT (${from ?? null}::date::timestamp AT TIME ZONE z.tz) AS "gte", ((${to ?? null}::date + 1)::timestamp AT TIME ZONE z.tz) AS "lt"
    FROM (SELECT COALESCE((SELECT NULLIF("timezone", '') FROM "salons" WHERE "id" = ${salonId}), 'Asia/Kolkata') AS tz) z`);
  return { ...(r.gte ? { gte: r.gte } : {}), ...(r.lt ? { lt: r.lt } : {}) };
}

export const percentOf = (part: Prisma.Decimal, whole: Prisma.Decimal) =>
  whole.isZero() ? 0 : Number(part.div(whole).times(100).toFixed(1));
export const zero = () => dec(0);
