import { Prisma } from '@prisma/client';

/**
 * What a shop owes per purchase. Only what has arrived is owed: a part delivery owes its share of the
 * total by line value, less goods sent back and money paid. An order that has not arrived owes nothing.
 */
export const OUTSTANDING_SQL = (salonIds: string[]) => Prisma.sql`
  SELECT o."id", o."salonId", o."supplierId", o."dueOn", COALESCE(r."credit", 0) AS "returned", COALESCE(p."paid", 0) AS "paid",
    GREATEST(0, ROUND(o."total" * CASE WHEN o."status" = 'RECEIVED' THEN 1 WHEN o."subtotal" > 0 THEN i."arrived" / o."subtotal" ELSE 0 END, 2)
      - COALESCE(r."credit", 0) - COALESCE(p."paid", 0)) AS "owed"
  FROM "inventory_purchases" o
  JOIN LATERAL (SELECT COALESCE(SUM("lineTotal" * "receivedQuantity" / "quantity"), 0) AS "arrived" FROM "inventory_purchase_items" WHERE "purchaseId" = o."id") i ON true
  LEFT JOIN LATERAL (SELECT SUM("creditAmount") AS "credit" FROM "inventory_purchase_returns" WHERE "purchaseId" = o."id") r ON true
  LEFT JOIN LATERAL (SELECT SUM("amount") AS "paid" FROM "inventory_supplier_payments" WHERE "purchaseId" = o."id") p ON true
  WHERE o."salonId" IN (${Prisma.join(salonIds)})`;
export interface Outstanding {
  id: string;
  supplierId: string | null;
  dueOn: Date | null;
  returned: Prisma.Decimal;
  paid: Prisma.Decimal;
  owed: Prisma.Decimal;
}
