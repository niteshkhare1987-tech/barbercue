import { Injectable } from '@nestjs/common';
import {
  convertToStockUnit,
  roundOrderQuantity,
  type InventoryBranchDto,
  type PurchaseSuggestionDto,
  type ReplenishmentDto,
  type ServiceCapacityDto,
} from '@barbercue/shared';
import { Prisma } from '@prisma/client';
import { SalonAccessService } from '../../common/salon-access/salon-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { InventoryForecastService } from '../inventory-forecast.service';
import { dec, m2, q3, usableStock } from './inventory-kit';
import { stockRowsSql, type StockRecord } from './stock-reader';

const ORDER_RANK = { OUT_OF_STOCK: 0, ORDER_NOW: 1, ORDER_SOON: 2 } as Record<
  string,
  number
>;

/** What to buy, and how many services the stock on hand is good for. */
@Injectable()
export class InventoryPlanningService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalonAccessService,
    private readonly forecast: InventoryForecastService,
  ) {}

  /** Ordered from a supplier and not here yet, plus branch transfers on their way in. */
  async onOrder(salonIds: string[]): Promise<Map<string, Prisma.Decimal>> {
    const rows = await this.prisma.$queryRaw<
      Array<{ id: string; qty: Prisma.Decimal }>
    >(Prisma.sql`
      SELECT "id", SUM("qty") AS "qty" FROM (
        SELECT i."productId" AS "id", i."quantity" - i."receivedQuantity" AS "qty"
        FROM "inventory_purchase_items" i JOIN "inventory_purchases" o ON o."id" = i."purchaseId"
        WHERE o."salonId" IN (${Prisma.join(salonIds)}) AND o."status" IN ('ORDERED', 'PARTIALLY_RECEIVED')
        UNION ALL
        SELECT i."toProductId", i."quantity" - i."receivedQuantity" - i."returnedQuantity"
        FROM "inventory_transfer_items" i JOIN "inventory_transfers" t ON t."id" = i."transferId"
        WHERE t."toSalonId" IN (${Prisma.join(salonIds)}) AND t."status" IN ('DISPATCHED', 'PARTIALLY_RECEIVED') AND i."toProductId" IS NOT NULL
      ) x WHERE "qty" > 0 GROUP BY 1`);
    return new Map(rows.map((r) => [r.id, r.qty]));
  }

  async suggestions(
    branches: InventoryBranchDto[],
  ): Promise<PurchaseSuggestionDto[]> {
    if (!branches.length) return [];
    const ids = branches.map((b) => b.id);
    const [rows, onOrder, extras, ...forecasts] = await Promise.all([
      this.prisma.$queryRaw<StockRecord[]>(
        Prisma.sql`SELECT * FROM (${stockRowsSql(ids)}) r WHERE "isActive"`,
      ),
      this.onOrder(ids),
      this.prisma.inventoryProduct.findMany({
        where: { salonId: { in: ids }, isActive: true },
        select: {
          id: true,
          reorderQuantity: true,
          minimumOrderQuantity: true,
          supplier: { select: { phone: true } },
        },
      }),
      ...ids.map((id) => this.forecast.compute(id)),
    ]);
    const predicted = new Map(
      forecasts.flatMap((f) => f.products).map((p) => [p.productId, p]),
    );
    const extra = new Map(extras.map((e) => [e.id, e]));
    const out: (PurchaseSuggestionDto & { rank: number })[] = [];
    for (const r of rows) {
      const p = predicted.get(r.id);
      const x = extra.get(r.id);
      const level = r.usable.lessThanOrEqualTo(r.reorderThreshold);
      const wanted = p && p.status in ORDER_RANK;
      if (!level && !wanted) continue;
      const coming = onOrder.get(r.id) ?? dec(0);
      const moq = x?.minimumOrderQuantity
        ? Number(x.minimumOrderQuantity)
        : null;
      let basis: PurchaseSuggestionDto['basis'] = 'INSUFFICIENT_DATA';
      let need: number | null = null;
      if (p?.suggestedOrderQuantity) {
        basis = 'FORECAST';
        need = p.suggestedOrderQuantity;
      } else if (x?.reorderQuantity) {
        basis = 'REORDER_QUANTITY';
        need = Number(x.reorderQuantity);
      } else if (r.reorderThreshold.greaterThan(0)) {
        // No usage history and no usual order size: only what brings it back above the minimum.
        basis = 'MINIMUM';
        need = Number(r.reorderThreshold.times(2).minus(r.usable));
      }
      let quantity: string | null = null;
      if (need !== null) {
        const left = roundOrderQuantity(need - Number(coming), moq);
        if (left <= 0) continue; // Enough is already on its way.
        quantity = left.toFixed(3);
      } else if (coming.greaterThan(0)) continue;
      out.push({
        rank: p ? (ORDER_RANK[p.status] ?? 3) : 3,
        salonId: r.salonId,
        salonName: r.salonName,
        productId: r.id,
        name: r.name,
        imageUrl: r.imageUrl,
        unit: r.unit,
        customUnitName: r.customUnitName,
        stockOnHand: q3(r.usable),
        onOrder: q3(coming),
        quantity,
        basis,
        supplierId: r.supplierId,
        supplierName: r.supplierName,
        supplierPhone: x?.supplier?.phone ?? null,
        estimatedCost:
          quantity && !r.costUnknown && r.averageUnitCost.greaterThan(0)
            ? m2(r.averageUnitCost.times(quantity))
            : null,
        daysLeft: p?.daysLeft ?? null,
      });
    }
    return out
      .sort(
        (a, b) =>
          a.rank - b.rank ||
          (a.daysLeft ?? Infinity) - (b.daysLeft ?? Infinity) ||
          a.name.localeCompare(b.name),
      )
      .map(({ rank: _rank, ...s }) => (void _rank, s));
  }

  async replenishment(
    userId: string,
    salonId: string,
  ): Promise<ReplenishmentDto> {
    const branches = await this.access.inventoryBranches(userId, salonId);
    const [items, capacity] = await Promise.all([
      this.suggestions(branches),
      this.capacity(salonId),
    ]);
    return { items, capacity };
  }

  /**
   * How many times each service can still be done: the recipe line that runs out first decides. A
   * line without a usual product, or whose units cannot be converted, makes the answer unknown.
   */
  async capacity(salonId: string): Promise<ServiceCapacityDto[]> {
    const [rules, booked] = await Promise.all([
      this.prisma.serviceProductRule.findMany({
        where: { salonId, service: { isActive: true } },
        include: {
          service: { select: { name: true } },
          defaultProduct: {
            select: {
              id: true,
              name: true,
              unit: true,
              isActive: true,
              contentSize: true,
              contentUnit: true,
            },
          },
        },
        orderBy: { sortOrder: 'asc' },
      }),
      this.prisma.$queryRaw<Array<{ serviceId: string; n: bigint }>>(Prisma.sql`
        SELECT bs."serviceId", COUNT(*) AS n FROM "booking_services" bs JOIN "bookings" b ON b."id" = bs."bookingId"
        WHERE b."salonId" = ${salonId} AND b."status" = 'CONFIRMED' AND b."slotStart" >= now() AND b."slotStart" < now() + interval '14 days'
        GROUP BY 1`),
    ]);
    const stock = await usableStock(this.prisma, salonId, [
      ...new Set(rules.flatMap((r) => r.defaultProductId ?? [])),
    ]);
    const services = new Map<string, ServiceCapacityDto>();
    for (const r of rules) {
      const s = services.get(r.serviceId) ?? {
        serviceId: r.serviceId,
        serviceName: r.service.name,
        possible: Infinity,
        limitedBy: null,
        bookedNext14Days: Number(
          booked.find((b) => b.serviceId === r.serviceId)?.n ?? 0,
        ),
      };
      services.set(r.serviceId, s);
      const p = r.defaultProduct;
      const per = p?.isActive
        ? convertToStockUnit(Number(r.quantity), r.unit, {
            unit: p.unit,
            contentSize: p.contentSize?.toString() ?? null,
            contentUnit: p.contentUnit,
          })
        : null;
      if (!p || !per?.ok || per.quantity <= 0) s.possible = null;
      else if (s.possible !== null) {
        const n = Math.floor(
          Number(stock.get(p.id) ?? 0) / per.quantity + 1e-9,
        );
        if (n < s.possible) {
          s.possible = n;
          s.limitedBy = p.name;
        }
      }
    }
    return [...services.values()].sort(
      (a, b) =>
        (a.possible ?? Infinity) - (b.possible ?? Infinity) ||
        a.serviceName.localeCompare(b.serviceName),
    );
  }
}
