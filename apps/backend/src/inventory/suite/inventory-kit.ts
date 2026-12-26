import { createHash } from 'crypto';
import { HttpStatus } from '@nestjs/common';
import {
  InventoryErrorCode,
  InventorySuiteErrorCode as Code,
  unitCostText,
} from '@barbercue/shared';
import {
  Prisma,
  type InventoryMovementKind,
  type InventoryUnit,
  type PrismaClient,
} from '@prisma/client';
import { AppException } from '../../common/exceptions/app.exception';

export type Tx = Prisma.TransactionClient;
export type Db = Tx | PrismaClient;
export const TX = {
  isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted,
  timeout: 20000,
  maxWait: 10000,
} as const;

export const dec = (v: number | string | Prisma.Decimal | null | undefined) =>
  new Prisma.Decimal(v ?? 0);
export const q3 = (v: Prisma.Decimal | number | null | undefined) =>
  dec(v).toFixed(3);
export const m2 = (v: Prisma.Decimal | number | null | undefined) =>
  dec(v).toFixed(2);
export const cost = (v: Prisma.Decimal | null | undefined) =>
  v == null ? null : unitCostText(v.toString());
export const isoDay = (v: Date | null | undefined) =>
  v ? v.toISOString().slice(0, 10) : null;
export const dayDate = (v: string | null | undefined) =>
  v ? new Date(`${v}T00:00:00.000Z`) : null;
export const trimmed = (v: string | null | undefined) => v?.trim() || null;
export const normalName = (v: string) =>
  v.trim().replace(/\s+/g, ' ').toLocaleLowerCase('en-US');
export const hashOf = (v: unknown) =>
  createHash('sha256').update(JSON.stringify(v)).digest('hex');

export const fail = (
  code: string,
  message: string,
  status: HttpStatus = HttpStatus.CONFLICT,
  details?: Record<string, unknown>,
) => new AppException(code, message, status, details);
export const notFound = (what: string) =>
  fail(Code.NOT_FOUND, `${what} was not found.`, HttpStatus.NOT_FOUND);

export const isUnique = (e: unknown) =>
  e instanceof Prisma.PrismaClientKnownRequestError && e.code === 'P2002';

/** Room is left for the suffixes that make one key per ledger entry. */
export function requireKey(value: string | undefined): string {
  const key = value?.trim() ?? '';
  if (!/^[A-Za-z0-9._:-]{8,80}$/.test(key))
    throw fail(
      InventoryErrorCode.IDEMPOTENCY_KEY_REQUIRED,
      'A valid Idempotency-Key header is required.',
      HttpStatus.BAD_REQUEST,
    );
  return key;
}

const reused = () =>
  fail(
    InventoryErrorCode.IDEMPOTENCY_KEY_REUSED,
    'This idempotency key was already used for a different request.',
  );

/**
 * Runs `create` at most once per key: a retry (or two at the same moment) gets the first result, and
 * the same key with different content is refused.
 */
export async function once<T extends { requestHash: string }>(
  find: () => Promise<T | null>,
  requestHash: string,
  create: () => Promise<T>,
): Promise<{ row: T; created: boolean }> {
  const seen = (row: T | null) => {
    if (row && row.requestHash !== requestHash) throw reused();
    return row;
  };
  const before = seen(await find());
  if (before) return { row: before, created: false };
  try {
    return { row: await create(), created: true };
  } catch (error) {
    // Whatever stopped this attempt, a twin that got through is the answer.
    const twin = seen(await find());
    if (twin) return { row: twin, created: false };
    throw error;
  }
}

export interface LockedProduct {
  id: string;
  name: string;
  unit: InventoryUnit;
  usage: string;
  isActive: boolean;
  stockOnHand: Prisma.Decimal;
  averageUnitCost: Prisma.Decimal;
  costUnknown: boolean;
  /** Without batches past their use-by date. */
  usable: Prisma.Decimal;
}

/** Locks products in id order (so two writers cannot deadlock) and reads what is truly there. */
export async function lockProducts(
  tx: Tx,
  salonId: string,
  productIds: string[],
): Promise<Map<string, LockedProduct>> {
  const ids = [...new Set(productIds)].sort();
  if (!ids.length) return new Map();
  const rows = await tx.$queryRaw<LockedProduct[]>(Prisma.sql`
    SELECT "id", "name", "unit"::text AS "unit", "usage"::text AS "usage", "isActive", "stockOnHand", "averageUnitCost", "costUnknown"
    FROM "inventory_products" WHERE "salonId" = ${salonId} AND "id" IN (${Prisma.join(ids)})
    ORDER BY "id" FOR UPDATE`);
  if (rows.length !== ids.length)
    throw fail(
      InventoryErrorCode.PRODUCT_NOT_FOUND,
      'Inventory product not found.',
      HttpStatus.NOT_FOUND,
    );
  const usable = await usableStock(tx, salonId, ids);
  return new Map(
    rows.map((r) => [r.id, { ...r, usable: usable.get(r.id) ?? dec(0) }]),
  );
}

export async function usableStock(
  db: Pick<Tx, '$queryRaw'>,
  salonId: string,
  productIds: string[],
): Promise<Map<string, Prisma.Decimal>> {
  if (!productIds.length) return new Map();
  const rows = await db.$queryRaw<
    Array<{ id: string; usable: Prisma.Decimal }>
  >(Prisma.sql`
    SELECT "productId" AS "id", SUM("remaining") AS "usable" FROM "inventory_batches"
    WHERE "productId" IN (${Prisma.join(productIds)}) AND "remaining" > 0
      AND ("useBy" IS NULL OR "useBy" >= "fastque_inventory_today"(${salonId}))
    GROUP BY 1`);
  return new Map(rows.map((r) => [r.id, r.usable]));
}

/** Refuses before the database would, in words a person can act on. */
export function assertEnough(
  product: Pick<LockedProduct, 'name' | 'stockOnHand' | 'usable'>,
  quantity: Prisma.Decimal,
  usableOnly: boolean,
): void {
  if (product.stockOnHand.lessThan(quantity))
    throw fail(
      InventoryErrorCode.INSUFFICIENT_STOCK,
      `Not enough stock of ${product.name}: ${Number(product.stockOnHand)} left.`,
    );
  if (usableOnly && product.usable.lessThan(quantity))
    throw fail(
      Code.EXPIRED_STOCK,
      `Only ${Number(product.usable)} of ${product.name} can be used; the rest is past its expiry date.`,
    );
}

export interface Entry {
  salonId: string;
  productId: string;
  actorUserId: string;
  kind: InventoryMovementKind;
  delta: Prisma.Decimal;
  key: string;
  unitCost?: Prisma.Decimal | null;
  costUnknown?: boolean;
  supplierId?: string | null;
  reason?: string | null;
  reference?: string | null;
  batchId?: string | null;
  batchNumber?: string | null;
  manufacturedOn?: Date | null;
  expiryDate?: Date | null;
  reversesMovementId?: string | null;
  transferGroupId?: string | null;
  sourceType?: string;
  sourceId?: string;
  /** Content hash, for entries whose key comes straight from a request. */
  requestHash?: string;
}

/** The only way this folder changes stock: one append-only ledger entry; the database does the rest. */
export function postEntry(tx: Tx, e: Entry) {
  return tx.inventoryMovement.create({
    data: {
      salonId: e.salonId,
      productId: e.productId,
      actorUserId: e.actorUserId,
      kind: e.kind,
      quantityDelta: e.delta.toFixed(3),
      unitCost: e.unitCost?.toFixed(4) ?? null,
      costUnknown: e.costUnknown ?? false,
      supplierId: e.supplierId ?? null,
      reason: e.reason?.trim().slice(0, 300) || null,
      reference: e.reference?.slice(0, 120) || null,
      batchId: e.batchId ?? null,
      batchNumber: trimmed(e.batchNumber),
      manufacturedOn: e.manufacturedOn ?? null,
      expiryDate: e.expiryDate ?? null,
      reversesMovementId: e.reversesMovementId ?? null,
      transferGroupId: e.transferGroupId ?? null,
      sourceType: e.sourceType ?? null,
      sourceId: e.sourceId ?? null,
      idempotencyKey: e.key,
      requestHash: e.requestHash ?? hashOf(e.key),
    },
  });
}

export const audit = (
  tx: Tx,
  actorUserId: string,
  action: string,
  entityType: string,
  entityId: string,
  metadata: Prisma.InputJsonObject,
) =>
  tx.auditLog.create({
    data: { actorUserId, action, entityType, entityId, metadata },
  });

/** Next human number (1, 2, 3...) of a shop's purchases or sales. The salon's row lock keeps it unique. */
export async function nextNumber(
  tx: Tx,
  table: 'inventory_purchases' | 'inventory_retail_sales',
  salonId: string,
): Promise<number> {
  await tx.$queryRaw(
    Prisma.sql`SELECT pg_advisory_xact_lock(hashtext(${`${table}:${salonId}`}))::text`,
  );
  const [row] = await tx.$queryRaw<Array<{ n: number }>>(
    Prisma.sql`SELECT COALESCE(MAX("number"), 0)::int + 1 AS n FROM ${Prisma.raw(`"${table}"`)} WHERE "salonId" = ${salonId}`,
  );
  return row.n;
}
