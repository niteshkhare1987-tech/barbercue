import { HttpStatus, Injectable } from '@nestjs/common';
import {
  InventorySuiteErrorCode as Code,
  addDays,
  daysBetween,
  type InventoryBranchDto,
  type InventoryExportQuery,
  type InventoryReportKey,
  type InventoryReportQuery,
  type InventoryTableReportDto,
  type ReportColumn,
} from '@barbercue/shared';
import { Prisma } from '@prisma/client';
import { SalonAccessService } from '../../common/salon-access/salon-access.service';
import { PrismaService } from '../../prisma/prisma.service';
import { dec, fail, isoDay, m2, q3 } from './inventory-kit';
import { deliveryTimes } from './inventory-purchases.service';
import { OUTSTANDING_SQL, type Outstanding } from './purchase-money';
import { reportPdf, reportXlsx } from './report-file';
import {
  dayRange,
  percentOf,
  personNames,
  sharedCurrency,
  stockRowsSql,
  toStockRow,
  type StockRecord,
} from './stock-reader';

type D = Prisma.Decimal | null;
type Row = Record<string, string | number | null>;
interface Scope {
  branches: InventoryBranchDto[];
  ids: string[];
  start: Date;
  end: Date;
  from: string;
  to: string;
}
type Body = Pick<
  InventoryTableReportDto,
  'columns' | 'rows' | 'totals' | 'notes'
>;

const col = (
  key: string,
  label: string,
  labelHi: string,
  type: ReportColumn['type'] = 'text',
): ReportColumn => ({ key, label, labelHi, type });
const PRODUCT = col('product', 'Product', 'उत्पाद');
const BRANCH = col('branch', 'Branch', 'शाखा');
const UNIT = col('unit', 'Unit', 'इकाई', 'code');
const QTY = col('quantity', 'Quantity', 'मात्रा', 'number');

export const REPORT_TITLES: Record<
  InventoryReportKey,
  { en: string; hi: string }
> = {
  valuation: { en: 'Stock valuation', hi: 'स्टॉक का मूल्य' },
  purchases: { en: 'Purchase spending', hi: 'ख़रीद का ख़र्च' },
  consumption: { en: 'Material used', hi: 'इस्तेमाल हुआ सामान' },
  retail: { en: 'Retail sales and profit', hi: 'बिक्री और मुनाफ़ा' },
  services: { en: 'Service material cost', hi: 'सेवा में सामान की लागत' },
  turnover: { en: 'Stock turnover', hi: 'स्टॉक टर्नओवर' },
  'fast-movers': { en: 'Fast movers', hi: 'तेज़ चलने वाले' },
  losses: { en: 'Wastage and expiry', hi: 'बर्बादी और एक्सपायरी' },
  employees: { en: 'Usage by employee', hi: 'कर्मचारी के अनुसार इस्तेमाल' },
  suppliers: { en: 'Supplier performance', hi: 'सप्लायर का प्रदर्शन' },
  branches: { en: 'Branch comparison', hi: 'शाखाओं की तुलना' },
  reconciliation: { en: 'Count differences', hi: 'गिनती का फ़र्क' },
};

/** Stock that left by being used or sold: services, manual use, counter sales, collected online orders. */
const OUT = Prisma.sql`(m."kind" IN ('CONSUMPTION', 'SALE') OR (m."kind" = 'ADJUSTMENT' AND m."idempotencyKey" LIKE 'shop-sale:%'))`;
/** Corrections that put wrongly recorded material back, and goods customers returned to the shelf. */
const BACK = Prisma.sql`(m."kind" = 'CUSTOMER_RETURN' OR m."idempotencyKey" LIKE 'svc-usage-rev:%')`;
const LOSS = Prisma.sql`m."kind" IN ('DAMAGE', 'EXPIRY', 'WASTAGE', 'LOST')`;
/** Cost of what moved, positive when stock left. Unknown costs count as nothing and are noted. */
const COST = Prisma.sql`(CASE WHEN m."costUnknown" THEN 0 ELSE -m."quantityDelta" * COALESCE(m."unitCost", m."averageUnitCostAfter") END)`;

/**
 * Twelve reports from the ledger and its documents. Every figure is stored data for the chosen
 * period; when there is nothing to go on the answer says so instead of estimating.
 */
@Injectable()
export class InventoryReportsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly access: SalonAccessService,
  ) {}

  async report(
    userId: string,
    key: InventoryReportKey,
    q: InventoryReportQuery,
  ): Promise<InventoryTableReportDto> {
    return (await this.build(userId, key, q)).report;
  }

  private async build(
    userId: string,
    key: InventoryReportKey,
    q: InventoryReportQuery,
  ) {
    const branches = await this.access.inventoryBranches(userId, q.salonId);
    if (!branches.length)
      throw fail(
        Code.NOT_FOUND,
        'No branch to report on.',
        HttpStatus.NOT_FOUND,
      );
    const currency = sharedCurrency(branches);
    if (!currency && new Set(branches.map((b) => b.currency)).size > 1)
      throw fail(
        Code.INVALID_STATE,
        'Your branches use different currencies. Choose one branch.',
        HttpStatus.BAD_REQUEST,
      );
    const [{ today }] = await this.prisma.$queryRaw<Array<{ today: Date }>>(
      Prisma.sql`SELECT "fastque_inventory_today"(${branches[0].id}) AS "today"`,
    );
    const to = q.to ?? isoDay(today)!;
    const from = q.from ?? addDays(to, -29);
    if (from > to || daysBetween(from, to) > 366)
      throw fail(
        Code.INVALID_STATE,
        'Choose a period of up to a year, with the start before the end.',
        HttpStatus.BAD_REQUEST,
      );
    const range = await dayRange(this.prisma, branches[0].id, from, to);
    const scope: Scope = {
      branches,
      ids: branches.map((b) => b.id),
      start: range.gte!,
      end: range.lt!,
      from,
      to,
    };
    const run: Record<InventoryReportKey, () => Promise<Body>> = {
      valuation: () => this.valuation(scope),
      purchases: () => this.purchases(scope),
      consumption: () => this.consumption(scope),
      retail: () => this.retail(scope),
      services: () => this.services(scope),
      turnover: () => this.turnover(scope),
      'fast-movers': () => this.fastMovers(scope),
      losses: () => this.losses(scope),
      employees: () => this.employees(scope),
      suppliers: () => this.suppliers(scope),
      branches: () => this.branchwise(scope),
      reconciliation: () => this.reconciliation(scope),
    };
    const body = await run[key]();
    // The branch column only earns its place when there is more than one branch.
    if (branches.length === 1 && key !== 'branches')
      body.columns = body.columns.filter((c) => c.key !== 'branch');
    return {
      scope,
      report: { key, from, to, currency, ...body } as InventoryTableReportDto,
    };
  }

  async export(
    userId: string,
    key: InventoryReportKey,
    q: InventoryExportQuery,
  ): Promise<{ body: Buffer; mimeType: string; fileName: string }> {
    const { format, language, ...query } = q;
    const { report, scope } = await this.build(userId, key, query);
    const shop =
      scope.branches.length === 1
        ? scope.branches[0].name
        : `${scope.branches.length} branches`;
    const fileName = `inventory-${key}-${report.from}-to-${report.to}.${format}`;
    return format === 'xlsx'
      ? {
          body: reportXlsx(report, language),
          mimeType:
            'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet',
          fileName,
        }
      : {
          body: reportPdf(report, REPORT_TITLES[key].en, shop),
          mimeType: 'application/pdf',
          fileName,
        };
  }

  private within(s: Scope) {
    return Prisma.sql`m."salonId" IN (${Prisma.join(s.ids)}) AND m."recordedAt" >= ${s.start} AND m."recordedAt" < ${s.end}`;
  }
  private branch(s: Scope, id: string) {
    return s.branches.find((b) => b.id === id)?.name ?? '';
  }
  private sum(rows: Row[], keys: string[]): Row {
    return Object.fromEntries(
      keys.map((k) => [
        k,
        m2(rows.reduce((a, r) => a.plus(r[k] ?? 0), dec(0))),
      ]),
    );
  }
  private notes(
    unknown: boolean,
    empty: boolean,
    ...more: InventoryTableReportDto['notes']
  ): InventoryTableReportDto['notes'] {
    return [
      ...more,
      ...(unknown ? (['UNKNOWN_COST'] as const) : []),
      ...(empty ? (['INSUFFICIENT_DATA'] as const) : []),
    ];
  }

  private async valuation(s: Scope): Promise<Body> {
    const rows = (
      await this.prisma.$queryRaw<StockRecord[]>(
        Prisma.sql`SELECT * FROM (${stockRowsSql(s.ids)}) r WHERE "stockOnHand" > 0 ORDER BY "value" DESC, "normalizedName"`,
      )
    ).map(toStockRow);
    const out = rows.map((r) => ({
      product: r.name,
      branch: r.salonName,
      category: r.categoryName,
      quantity: r.stockOnHand,
      unit: r.customUnitName ?? r.unit,
      cost:
        r.costUnknown && Number(r.averageUnitCost) === 0
          ? null
          : r.averageUnitCost,
      value: r.costUnknown && Number(r.averageUnitCost) === 0 ? null : r.value,
    }));
    return {
      columns: [
        PRODUCT,
        BRANCH,
        col('category', 'Category', 'श्रेणी'),
        QTY,
        UNIT,
        col('cost', 'Cost each', 'प्रति इकाई लागत', 'money'),
        col('value', 'Value', 'मूल्य', 'money'),
      ],
      rows: out,
      totals: this.sum(out, ['value']),
      notes: this.notes(
        rows.some((r) => r.costUnknown),
        !rows.length,
        'CURRENT_STOCK',
      ),
    };
  }

  private async purchases(s: Scope): Promise<Body> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        salonId: string;
        name: string;
        unit: string;
        supplier: string | null;
        qty: D;
        spent: D;
        back: D;
        unknown: boolean;
      }>
    >(Prisma.sql`
      SELECT m."salonId", p."name", COALESCE(p."customUnitName", p."unit"::text) AS "unit", s."name" AS "supplier",
        SUM(m."quantityDelta") FILTER (WHERE m."kind" = 'PURCHASE') AS "qty",
        SUM(m."quantityDelta" * m."unitCost") FILTER (WHERE m."kind" = 'PURCHASE') AS "spent",
        SUM(${COST}) FILTER (WHERE m."kind" = 'RETURN') AS "back", BOOL_OR(m."costUnknown") AS "unknown"
      FROM "inventory_movements" m JOIN "inventory_products" p ON p."id" = m."productId" LEFT JOIN "inventory_suppliers" s ON s."id" = m."supplierId"
      WHERE ${this.within(s)} AND m."kind" IN ('PURCHASE', 'RETURN')
      GROUP BY m."salonId", p."id", s."id" ORDER BY "spent" DESC NULLS LAST, p."name"`);
    const out = rows.map((r) => ({
      product: r.name,
      branch: this.branch(s, r.salonId),
      supplier: r.supplier,
      quantity: q3(r.qty),
      unit: r.unit,
      spent: r.unknown && !r.spent ? null : m2(r.spent),
      returned: m2(r.back),
    }));
    return {
      columns: [
        PRODUCT,
        BRANCH,
        col('supplier', 'Supplier', 'सप्लायर'),
        QTY,
        UNIT,
        col('spent', 'Spent', 'ख़र्च', 'money'),
        col('returned', 'Sent back', 'वापस भेजा', 'money'),
      ],
      rows: out,
      totals: this.sum(out, ['spent', 'returned']),
      notes: this.notes(
        rows.some((r) => r.unknown),
        !rows.length,
      ),
    };
  }

  private async consumption(s: Scope): Promise<Body> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        salonId: string;
        name: string;
        unit: string;
        qty: D;
        cost: D;
        times: bigint;
        unknown: boolean;
      }>
    >(Prisma.sql`
      SELECT m."salonId", p."name", COALESCE(p."customUnitName", p."unit"::text) AS "unit", SUM(-m."quantityDelta") AS "qty", SUM(${COST}) AS "cost",
        COUNT(*) FILTER (WHERE m."kind" = 'CONSUMPTION') AS "times", BOOL_OR(m."costUnknown") AS "unknown"
      FROM "inventory_movements" m JOIN "inventory_products" p ON p."id" = m."productId"
      WHERE ${this.within(s)} AND (m."kind" = 'CONSUMPTION' OR m."idempotencyKey" LIKE 'svc-usage-rev:%')
      GROUP BY m."salonId", p."id" ORDER BY "cost" DESC NULLS LAST, p."name"`);
    const out = rows.map((r) => ({
      product: r.name,
      branch: this.branch(s, r.salonId),
      times: Number(r.times),
      quantity: q3(r.qty),
      unit: r.unit,
      cost: m2(r.cost),
    }));
    return {
      columns: [
        PRODUCT,
        BRANCH,
        col('times', 'Times used', 'कितनी बार', 'number'),
        QTY,
        UNIT,
        col('cost', 'Cost', 'लागत', 'money'),
      ],
      rows: out,
      totals: this.sum(out, ['cost']),
      notes: this.notes(
        rows.some((r) => r.unknown),
        !rows.length,
      ),
    };
  }

  /** Counter sales, less refunds and goods put back on the shelf, plus collected online orders. */
  private async retail(s: Scope): Promise<Body> {
    const [sales, returns, online] = await Promise.all([
      this.prisma.inventoryRetailSaleItem.findMany({
        where: {
          salonId: { in: s.ids },
          sale: { soldAt: { gte: s.start, lt: s.end } },
        },
      }),
      this.prisma.inventoryRetailReturn.findMany({
        where: {
          salonId: { in: s.ids },
          returnedAt: { gte: s.start, lt: s.end },
        },
        include: { sale: { include: { items: true } } },
      }),
      this.prisma.$queryRaw<
        Array<{
          productId: string;
          salonId: string;
          qty: D;
          sales: D;
          cost: D;
          unknown: boolean;
        }>
      >(Prisma.sql`
        SELECT m."productId", m."salonId", SUM(i."quantity")::decimal AS "qty", SUM(i."lineTotal") AS "sales", SUM(${COST}) AS "cost", BOOL_OR(m."costUnknown") AS "unknown"
        FROM "shop_order_items" i JOIN "inventory_movements" m ON m."id" = i."stockMovementId" WHERE ${this.within(s)} GROUP BY 1, 2`),
    ]);
    const by = new Map<
      string,
      {
        salonId: string;
        qty: Prisma.Decimal;
        sales: Prisma.Decimal;
        refunds: Prisma.Decimal;
        cost: Prisma.Decimal;
        unknown: boolean;
      }
    >();
    const at = (productId: string, salonId: string) => {
      const x = by.get(productId) ?? {
        salonId,
        qty: dec(0),
        sales: dec(0),
        refunds: dec(0),
        cost: dec(0),
        unknown: false,
      };
      by.set(productId, x);
      return x;
    };
    for (const i of sales) {
      const x = at(i.productId, i.salonId);
      x.qty = x.qty.plus(i.quantity);
      x.sales = x.sales.plus(i.lineTotal);
      x.cost = x.cost.plus(i.quantity.times(i.unitCost ?? 0));
      x.unknown ||= i.unitCost === null;
    }
    for (const o of online) {
      const x = at(o.productId, o.salonId);
      x.qty = x.qty.plus(o.qty ?? 0);
      x.sales = x.sales.plus(o.sales ?? 0);
      x.cost = x.cost.plus(o.cost ?? 0);
      x.unknown ||= o.unknown;
    }
    for (const r of returns) {
      const lines = (
        r.lines as { itemId: string; quantity: string; restock: boolean }[]
      ).map((l) => ({
        ...l,
        item: r.sale.items.find((i) => i.id === l.itemId)!,
      }));
      const worth = lines.reduce(
        (a, l) => a.plus(l.item.unitPrice.times(l.quantity)),
        dec(0),
      );
      for (const l of lines) {
        const x = at(l.item.productId, r.salonId);
        x.qty = x.qty.minus(l.quantity);
        // One refund for the whole return: shared by what the returned goods sold for.
        x.refunds = x.refunds.plus(
          worth.isZero()
            ? r.refundAmount.div(lines.length)
            : r.refundAmount
                .times(l.item.unitPrice.times(l.quantity))
                .div(worth),
        );
        if (l.restock)
          x.cost = x.cost.minus(dec(l.quantity).times(l.item.unitCost ?? 0));
      }
    }
    const products = new Map(
      (
        await this.prisma.inventoryProduct.findMany({
          where: { id: { in: [...by.keys()] } },
          select: { id: true, name: true, unit: true, customUnitName: true },
        })
      ).map((p) => [p.id, p]),
    );
    const out = [...by]
      .map(([id, x]) => {
        const net = x.sales.minus(x.refunds);
        const profit = net.minus(x.cost);
        const p = products.get(id)!;
        return {
          product: p.name,
          branch: this.branch(s, x.salonId),
          quantity: q3(x.qty),
          unit: p.customUnitName ?? p.unit,
          sales: m2(net),
          cost: x.unknown ? null : m2(x.cost),
          profit: x.unknown ? null : m2(profit),
          margin:
            x.unknown || net.lessThanOrEqualTo(0)
              ? null
              : percentOf(profit, net),
        };
      })
      .sort((a, b) => Number(b.sales) - Number(a.sales));
    return {
      columns: [
        PRODUCT,
        BRANCH,
        QTY,
        UNIT,
        col('sales', 'Sales', 'बिक्री', 'money'),
        col('cost', 'Cost', 'लागत', 'money'),
        col('profit', 'Gross profit', 'कुल मुनाफ़ा', 'money'),
        col('margin', 'Margin', 'मार्जिन', 'percent'),
      ],
      rows: out,
      totals: this.sum(out, ['sales', 'cost', 'profit']),
      notes: this.notes(
        out.some((r) => r.cost === null),
        !out.length,
        ...(online.length ? (['MARKETPLACE_INCLUDED'] as const) : []),
      ),
    };
  }

  private async services(s: Scope): Promise<Body> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        salonId: string;
        name: string;
        times: bigint;
        cost: D;
        income: D;
        priced: bigint;
        unknown: boolean;
      }>
    >(Prisma.sql`
      SELECT u."salonId", s."name", COUNT(*) AS "times", SUM(c."cost") AS "cost", SUM(pr."price") AS "income",
        COUNT(*) FILTER (WHERE pr."price" > 0) AS "priced", BOOL_OR(c."unknown") AS "unknown"
      FROM "service_usages" u JOIN "services" s ON s."id" = u."serviceId" JOIN "queue_entries" q ON q."id" = u."queueEntryId"
      JOIN LATERAL (SELECT SUM(${COST}) AS "cost", COALESCE(BOOL_OR(m."costUnknown"), false) AS "unknown"
        FROM "service_usage_items" i JOIN "inventory_movements" m ON m."id" = i."movementId" WHERE i."usageId" = u."id") c ON true
      LEFT JOIN LATERAL (SELECT COALESCE(
        (SELECT b."price" FROM "booking_services" b WHERE b."bookingId" = q."bookingId" AND b."serviceId" = u."serviceId" LIMIT 1),
        (SELECT a."price" FROM "queue_entry_add_ons" a WHERE a."queueEntryId" = q."id" AND a."serviceId" = u."serviceId" LIMIT 1),
        s."price") AS "price") pr ON true
      WHERE u."salonId" IN (${Prisma.join(s.ids)}) AND (u."status" = 'RECORDED' OR u."stockRestored" = false)
        AND u."recordedAt" >= ${s.start} AND u."recordedAt" < ${s.end}
      GROUP BY u."salonId", s."id" ORDER BY "cost" DESC NULLS LAST, s."name"`);
    const out = rows.map((r) => {
      const c = dec(r.cost);
      const income = dec(r.income);
      const known = Number(r.priced) === Number(r.times) && !r.unknown;
      return {
        service: r.name,
        branch: this.branch(s, r.salonId),
        times: Number(r.times),
        cost: m2(c),
        each: m2(c.div(Number(r.times))),
        income: Number(r.priced) ? m2(income) : null,
        profit: known ? m2(income.minus(c)) : null,
        margin: known ? percentOf(income.minus(c), income) : null,
      };
    });
    return {
      columns: [
        col('service', 'Service', 'सेवा'),
        BRANCH,
        col('times', 'Times done', 'कितनी बार', 'number'),
        col('cost', 'Material cost', 'सामान की लागत', 'money'),
        col('each', 'Cost each time', 'हर बार की लागत', 'money'),
        col('income', 'Service price total', 'सेवा की कुल कीमत', 'money'),
        col('profit', 'After materials', 'सामान के बाद', 'money'),
        col('margin', 'Margin', 'मार्जिन', 'percent'),
      ],
      rows: out,
      totals: this.sum(out, ['cost', 'income', 'profit']),
      notes: this.notes(
        rows.some((r) => r.unknown),
        !rows.length,
        ...(rows.some((r) => Number(r.priced) < Number(r.times))
          ? (['NO_SERVICE_PRICE'] as const)
          : []),
      ),
    };
  }

  /** Cost of what left ÷ average value on the shelf, from the ledger at both ends of the period. */
  private async turnover(s: Scope): Promise<Body> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        salonId: string;
        name: string;
        unit: string;
        stock: Prisma.Decimal;
        out: D;
        open: D;
        close: D;
        last: Date | null;
        unknown: boolean;
        since: Date | null;
      }>
    >(Prisma.sql`
      SELECT p."salonId", p."name", COALESCE(p."customUnitName", p."unit"::text) AS "unit", p."stockOnHand" AS "stock", p."costUnknown" AS "unknown",
        x."out", x."since", o."v" AS "open", c."v" AS "close",
        (SELECT MAX(m."recordedAt") FROM "inventory_movements" m WHERE m."productId" = p."id" AND ${OUT}) AS "last"
      FROM "inventory_products" p
      LEFT JOIN LATERAL (SELECT SUM(${COST}) FILTER (WHERE (${OUT} OR ${BACK}) AND m."recordedAt" >= ${s.start} AND m."recordedAt" < ${s.end}) AS "out", MIN(m."recordedAt") AS "since"
        FROM "inventory_movements" m WHERE m."productId" = p."id") x ON true
      LEFT JOIN LATERAL (SELECT m."stockAfter" * m."averageUnitCostAfter" AS "v" FROM "inventory_movements" m WHERE m."productId" = p."id" AND m."recordedAt" < ${s.start} ORDER BY m."recordedAt" DESC, m."id" DESC LIMIT 1) o ON true
      LEFT JOIN LATERAL (SELECT m."stockAfter" * m."averageUnitCostAfter" AS "v" FROM "inventory_movements" m WHERE m."productId" = p."id" AND m."recordedAt" < ${s.end} ORDER BY m."recordedAt" DESC, m."id" DESC LIMIT 1) c ON true
      WHERE p."salonId" IN (${Prisma.join(s.ids)}) AND p."isActive" AND x."since" IS NOT NULL AND x."since" < ${s.end}`);
    const days = daysBetween(s.from, s.to) + 1;
    const out = rows
      .map((r) => {
        const average = dec(r.open)
          .plus(r.close ?? 0)
          .div(2);
        const used = dec(r.out);
        const turns =
          r.unknown || average.lessThanOrEqualTo(0)
            ? null
            : Number(used.div(average).toFixed(2));
        return {
          product: r.name,
          branch: this.branch(s, r.salonId),
          stock: q3(r.stock),
          unit: r.unit,
          used: m2(used),
          turnover: turns,
          days: turns ? Math.round(days / turns) : null,
          last: isoDay(r.last),
        };
      })
      // Slowest first: that is where money is standing still.
      .sort(
        (a, b) =>
          (a.turnover ?? -1) - (b.turnover ?? -1) ||
          a.product.localeCompare(b.product),
      );
    return {
      columns: [
        PRODUCT,
        BRANCH,
        col('stock', 'In stock now', 'अभी स्टॉक', 'number'),
        UNIT,
        col('used', 'Cost used or sold', 'इस्तेमाल/बिक्री की लागत', 'money'),
        col('turnover', 'Turnover', 'टर्नओवर', 'number'),
        col('days', 'Days to sell through', 'ख़त्म होने के दिन', 'number'),
        col('last', 'Last used or sold', 'आख़िरी बार निकला', 'date'),
      ],
      rows: out,
      totals: this.sum(out, ['used']),
      notes: this.notes(
        rows.some((r) => r.unknown),
        !rows.some((r) => dec(r.out).greaterThan(0)),
      ),
    };
  }

  private async fastMovers(s: Scope): Promise<Body> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        salonId: string;
        name: string;
        unit: string;
        qty: Prisma.Decimal;
        times: bigint;
        stock: Prisma.Decimal;
      }>
    >(Prisma.sql`
      SELECT m."salonId", p."name", COALESCE(p."customUnitName", p."unit"::text) AS "unit", p."stockOnHand" AS "stock", SUM(-m."quantityDelta") AS "qty",
        COUNT(*) FILTER (WHERE ${OUT}) AS "times"
      FROM "inventory_movements" m JOIN "inventory_products" p ON p."id" = m."productId"
      WHERE ${this.within(s)} AND (${OUT} OR ${BACK})
      GROUP BY m."salonId", p."id" HAVING SUM(-m."quantityDelta") > 0 ORDER BY "times" DESC, "qty" DESC, p."name" LIMIT 100`);
    const weeks = (daysBetween(s.from, s.to) + 1) / 7;
    return {
      columns: [
        PRODUCT,
        BRANCH,
        col('times', 'Times used or sold', 'कितनी बार निकला', 'number'),
        QTY,
        UNIT,
        col('weekly', 'Per week', 'हर हफ़्ते', 'number'),
        col('stock', 'In stock now', 'अभी स्टॉक', 'number'),
      ],
      rows: rows.map((r) => ({
        product: r.name,
        branch: this.branch(s, r.salonId),
        times: Number(r.times),
        quantity: q3(r.qty),
        unit: r.unit,
        weekly: Number(r.qty.div(weeks).toFixed(1)),
        stock: q3(r.stock),
      })),
      totals: null,
      notes: this.notes(false, !rows.length),
    };
  }

  private async losses(s: Scope): Promise<Body> {
    const [rows, transit] = await Promise.all([
      this.prisma.$queryRaw<
        Array<{
          salonId: string;
          name: string;
          unit: string;
          kind: string;
          qty: Prisma.Decimal;
          cost: D;
          unknown: boolean;
        }>
      >(Prisma.sql`
        SELECT m."salonId", p."name", COALESCE(p."customUnitName", p."unit"::text) AS "unit", m."kind"::text AS "kind", SUM(-m."quantityDelta") AS "qty", SUM(${COST}) AS "cost", BOOL_OR(m."costUnknown") AS "unknown"
        FROM "inventory_movements" m JOIN "inventory_products" p ON p."id" = m."productId"
        WHERE ${this.within(s)} AND ${LOSS} GROUP BY m."salonId", p."id", m."kind"`),
      this.prisma.inventoryTransferItem.findMany({
        where: {
          fromSalonId: { in: s.ids },
          transfer: {
            status: 'RECEIVED',
            closedAt: { gte: s.start, lt: s.end },
          },
        },
        include: {
          product: { select: { name: true, unit: true, customUnitName: true } },
        },
      }),
    ]);
    const out = [
      ...rows.map((r) => ({
        product: r.name,
        branch: this.branch(s, r.salonId),
        kind: r.kind,
        quantity: q3(r.qty),
        unit: r.unit,
        cost: r.unknown ? null : m2(r.cost),
      })),
      ...transit.flatMap((t) => {
        const short = t.quantity
          .minus(t.receivedQuantity)
          .minus(t.returnedQuantity);
        return short.greaterThan(0)
          ? [
              {
                product: t.product.name,
                branch: this.branch(s, t.fromSalonId),
                kind: 'TRANSFER_SHORT',
                quantity: q3(short),
                unit: t.product.customUnitName ?? t.product.unit,
                cost: t.unitCost ? m2(short.times(t.unitCost)) : null,
              },
            ]
          : [];
      }),
    ].sort((a, b) => Number(b.cost ?? 0) - Number(a.cost ?? 0));
    return {
      columns: [
        PRODUCT,
        BRANCH,
        col('kind', 'Reason', 'वजह', 'code'),
        QTY,
        UNIT,
        col('cost', 'Cost lost', 'नुकसान', 'money'),
      ],
      rows: out,
      totals: this.sum(out, ['cost']),
      notes: this.notes(
        out.some((r) => r.cost === null),
        false,
      ),
    };
  }

  private async employees(s: Scope): Promise<Body> {
    const rows = await this.prisma.$queryRaw<
      Array<{
        salonId: string;
        name: string | null;
        services: bigint;
        products: bigint;
        cost: D;
        unknown: boolean;
      }>
    >(Prisma.sql`
      SELECT u."salonId", st."displayName" AS "name", COUNT(DISTINCT u."id") AS "services", COUNT(DISTINCT i."productId") AS "products", SUM(${COST}) AS "cost", BOOL_OR(m."costUnknown") AS "unknown"
      FROM "service_usages" u LEFT JOIN "salon_staff" st ON st."id" = u."staffId" JOIN "service_usage_items" i ON i."usageId" = u."id" JOIN "inventory_movements" m ON m."id" = i."movementId"
      WHERE u."salonId" IN (${Prisma.join(s.ids)}) AND (u."status" = 'RECORDED' OR u."stockRestored" = false) AND u."recordedAt" >= ${s.start} AND u."recordedAt" < ${s.end}
      GROUP BY u."salonId", st."id" ORDER BY "cost" DESC NULLS LAST`);
    const out = rows.map((r) => ({
      employee: r.name ?? '-',
      branch: this.branch(s, r.salonId),
      services: Number(r.services),
      products: Number(r.products),
      cost: m2(r.cost),
      each: m2(dec(r.cost).div(Number(r.services))),
    }));
    return {
      columns: [
        col('employee', 'Employee', 'कर्मचारी'),
        BRANCH,
        col('services', 'Services', 'सेवाएँ', 'number'),
        col('products', 'Different products', 'अलग-अलग उत्पाद', 'number'),
        col('cost', 'Material cost', 'सामान की लागत', 'money'),
        col('each', 'Cost per service', 'हर सेवा की लागत', 'money'),
      ],
      rows: out,
      totals: this.sum(out, ['cost']),
      notes: this.notes(
        rows.some((r) => r.unknown),
        !rows.length,
      ),
    };
  }

  private async suppliers(s: Scope): Promise<Body> {
    const [suppliers, spent, owed, orders] = await Promise.all([
      this.prisma.inventorySupplier.findMany({
        where: { salonId: { in: s.ids } },
        select: { id: true, name: true, salonId: true },
      }),
      this.prisma.$queryRaw<
        Array<{ id: string; spent: D; back: D; n: bigint }>
      >(Prisma.sql`
        SELECT m."supplierId" AS "id", SUM(m."quantityDelta" * m."unitCost") FILTER (WHERE m."kind" = 'PURCHASE') AS "spent", SUM(${COST}) FILTER (WHERE m."kind" = 'RETURN') AS "back",
          COUNT(DISTINCT COALESCE(m."sourceId", m."id")) FILTER (WHERE m."kind" = 'PURCHASE') AS "n"
        FROM "inventory_movements" m WHERE ${this.within(s)} AND m."supplierId" IS NOT NULL GROUP BY 1`),
      this.prisma.$queryRaw<Outstanding[]>(OUTSTANDING_SQL(s.ids)),
      this.prisma.inventoryPurchase.findMany({
        where: {
          salonId: { in: s.ids },
          supplierId: { not: null },
          receipts: { some: { receivedAt: { gte: s.start, lt: s.end } } },
        },
        select: {
          supplierId: true,
          orderedAt: true,
          expectedOn: true,
          receipts: {
            orderBy: { receivedAt: 'desc' },
            take: 1,
            select: { receivedAt: true },
          },
        },
      }),
    ]);
    const out = suppliers
      .map((x) => {
        const m = spent.find((r) => r.id === x.id);
        const t = deliveryTimes(orders.filter((o) => o.supplierId === x.id));
        return {
          supplier: x.name,
          branch: this.branch(s, x.salonId),
          deliveries: Number(m?.n ?? 0),
          spent: m2(m?.spent),
          returned: m2(m?.back),
          days: t.days,
          onTime: t.onTime,
          owed: m2(
            owed
              .filter((o) => o.supplierId === x.id)
              .reduce((a, o) => a.plus(o.owed), dec(0)),
          ),
        };
      })
      .filter((r) => r.deliveries || Number(r.owed) || Number(r.returned))
      .sort((a, b) => Number(b.spent) - Number(a.spent));
    return {
      columns: [
        col('supplier', 'Supplier', 'सप्लायर'),
        BRANCH,
        col('deliveries', 'Deliveries', 'डिलीवरी', 'number'),
        col('spent', 'Spent', 'ख़र्च', 'money'),
        col('returned', 'Sent back', 'वापस भेजा', 'money'),
        col('days', 'Average days', 'औसत दिन', 'number'),
        col('onTime', 'On time', 'समय पर', 'percent'),
        col('owed', 'Still to pay', 'बाकी भुगतान', 'money'),
      ],
      rows: out,
      totals: this.sum(out, ['spent', 'returned', 'owed']),
      notes: this.notes(false, !out.length),
    };
  }

  private async branchwise(s: Scope): Promise<Body> {
    const [stock, moves, retail] = await Promise.all([
      this.prisma.$queryRaw<StockRecord[]>(
        Prisma.sql`SELECT * FROM (${stockRowsSql(s.ids)}) r WHERE "isActive"`,
      ),
      this.prisma.$queryRaw<
        Array<{
          salonId: string;
          bought: D;
          used: D;
          lost: D;
          unknown: boolean;
        }>
      >(Prisma.sql`
        SELECT m."salonId", SUM(m."quantityDelta" * m."unitCost") FILTER (WHERE m."kind" = 'PURCHASE') AS "bought",
          SUM(${COST}) FILTER (WHERE m."kind" = 'CONSUMPTION' OR m."idempotencyKey" LIKE 'svc-usage-rev:%') AS "used",
          SUM(${COST}) FILTER (WHERE ${LOSS}) AS "lost", BOOL_OR(m."costUnknown") AS "unknown"
        FROM "inventory_movements" m WHERE ${this.within(s)} GROUP BY 1`),
      this.retail(s),
    ]);
    const rows = s.branches.map((b) => {
      const mine = stock.filter((r) => r.salonId === b.id);
      const m = moves.find((r) => r.salonId === b.id);
      return {
        branch: b.name,
        products: mine.length,
        low: mine.filter((r) => toStockRow(r).level !== 'OK').length,
        value: m2(mine.reduce((a, r) => a.plus(r.value), dec(0))),
        bought: m2(m?.bought),
        used: m2(m?.used),
        sales: m2(
          retail.rows
            .filter((r) => r.branch === b.name)
            .reduce((a, r) => a.plus(r.sales ?? 0), dec(0)),
        ),
        lost: m2(m?.lost),
      };
    });
    return {
      columns: [
        BRANCH,
        col('products', 'Products', 'उत्पाद', 'number'),
        col('low', 'Low or out', 'कम या ख़त्म', 'number'),
        col('value', 'Stock value', 'स्टॉक मूल्य', 'money'),
        col('bought', 'Bought', 'ख़रीदा', 'money'),
        col('used', 'Used', 'इस्तेमाल', 'money'),
        col('sales', 'Retail sales', 'बिक्री', 'money'),
        col('lost', 'Lost', 'नुकसान', 'money'),
      ],
      rows,
      totals: this.sum(rows, ['value', 'bought', 'used', 'sales', 'lost']),
      notes: this.notes(
        stock.some((r) => r.costUnknown) || moves.some((m) => m.unknown),
        false,
      ),
    };
  }

  /** Differences found by counting, and corrections typed in by hand. */
  private async reconciliation(s: Scope): Promise<Body> {
    const moves = await this.prisma.$queryRaw<
      Array<{
        salonId: string;
        name: string;
        unit: string;
        at: Date;
        delta: Prisma.Decimal;
        cost: D;
        unknown: boolean;
        reason: string | null;
        actor: string;
        source: string | null;
        system: D;
        counted: D;
      }>
    >(Prisma.sql`
      SELECT m."salonId", p."name", COALESCE(p."customUnitName", p."unit"::text) AS "unit", m."recordedAt" AS "at", m."quantityDelta" AS "delta", ${COST} AS "cost", m."costUnknown" AS "unknown",
        m."reason", m."actorUserId" AS "actor", m."sourceType" AS "source", ci."systemQuantity" AS "system", ci."countedQuantity" AS "counted"
      FROM "inventory_movements" m JOIN "inventory_products" p ON p."id" = m."productId" LEFT JOIN "inventory_count_items" ci ON ci."movementId" = m."id"
      WHERE ${this.within(s)} AND m."kind" = 'ADJUSTMENT' AND m."idempotencyKey" NOT LIKE 'svc-usage-rev:%' AND m."idempotencyKey" NOT LIKE 'shop-sale:%'
      ORDER BY m."recordedAt" DESC LIMIT 1000`);
    const names = await personNames(
      this.prisma,
      moves.map((m) => m.actor),
      s.ids,
    );
    const rows = moves.map((m) => ({
      product: m.name,
      branch: this.branch(s, m.salonId),
      on: isoDay(m.at),
      kind: m.source === 'COUNT' ? 'COUNT' : 'ADJUSTMENT',
      system: m.system ? q3(m.system) : null,
      counted: m.counted ? q3(m.counted) : null,
      difference: q3(m.delta),
      unit: m.unit,
      value: m.unknown ? null : m2(dec(m.cost).negated()),
      person: names.get(m.actor) ?? null,
      reason: m.reason?.replace(/^Stock count: /, '') ?? null,
    }));
    return {
      columns: [
        PRODUCT,
        BRANCH,
        col('on', 'Date', 'तारीख़', 'date'),
        col('kind', 'From', 'कहाँ से', 'code'),
        col('system', 'System', 'सिस्टम', 'number'),
        col('counted', 'Counted', 'गिना', 'number'),
        col('difference', 'Difference', 'फ़र्क', 'number'),
        UNIT,
        col('value', 'Value', 'मूल्य', 'money'),
        col('person', 'By', 'किसने'),
        col('reason', 'Reason', 'वजह'),
      ],
      rows,
      totals: this.sum(rows, ['value']),
      notes: this.notes(
        moves.some((m) => m.unknown),
        false,
      ),
    };
  }
}
