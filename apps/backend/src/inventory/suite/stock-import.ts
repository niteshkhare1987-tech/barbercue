import {
  InventoryUnit,
  normalizeBarcode,
  quickAddProductSchema,
  readPrintedDate,
  unitFromWord,
  STOCK_IMPORT_HEADERS,
  type QuickAddProductInput,
} from '@barbercue/shared';

type Header = (typeof STOCK_IMPORT_HEADERS)[number];
const ALIASES: Record<Header, string[]> = {
  Name: ['name', 'product', 'product name', 'item', 'item name', 'नाम'],
  Unit: ['unit', 'uom', 'units', 'इकाई'],
  Quantity: [
    'quantity',
    'qty',
    'stock',
    'opening stock',
    'opening quantity',
    'मात्रा',
  ],
  'Unit cost': [
    'unit cost',
    'cost',
    'cost price',
    'purchase cost',
    'purchase price',
    'लागत',
  ],
  Usage: ['usage', 'use', 'use for', 'type', 'उपयोग'],
  'Selling price': ['selling price', 'sale price', 'price', 'retail price'],
  Brand: ['brand', 'ब्रांड'],
  SKU: ['sku', 'code', 'item code', 'product code'],
  Barcode: ['barcode', 'ean', 'upc', 'gtin', 'बारकोड'],
  Category: ['category', 'श्रेणी'],
  Supplier: ['supplier', 'vendor', 'distributor'],
  'Minimum stock': [
    'minimum stock',
    'min stock',
    'minimum',
    'reorder level',
    'low stock at',
  ],
  'Reorder quantity': ['reorder quantity', 'reorder qty', 'order quantity'],
  Batch: ['batch', 'batch number', 'batch no', 'lot'],
  Expiry: ['expiry', 'expiry date', 'exp', 'exp date', 'best before'],
  MRP: ['mrp', 'maximum retail price'],
  'GST %': ['gst', 'gst %', 'gst rate', 'gst percent', 'tax %'],
};
const plain = (s: string) =>
  s
    .trim()
    .toLowerCase()
    .replace(/[_*:]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();

export interface ParsedImportRow {
  line: number;
  name: string;
  input: QuickAddProductInput | null;
  errors: string[];
  barcode: string | null;
}
export interface ParsedImport {
  columns: string[];
  ignored: string[];
  rows: ParsedImportRow[];
}

/** Turns a sheet into add-product inputs. What cannot be read is an error on its row, never a guess. */
export function parseStockSheet(
  cells: (string | null)[][],
): ParsedImport | null {
  const headAt = cells.findIndex((r) =>
    r.some((c) => c && ALIASES.Name.includes(plain(c))),
  );
  if (headAt < 0) return null;
  const at = new Map<Header, number>();
  const ignored: string[] = [];
  cells[headAt].forEach((c, i) => {
    if (!c?.trim()) return;
    const key = STOCK_IMPORT_HEADERS.find(
      (h) =>
        !at.has(h) && (plain(h) === plain(c) || ALIASES[h].includes(plain(c))),
    );
    if (key) at.set(key, i);
    else ignored.push(c.trim());
  });
  const rows: ParsedImportRow[] = [];
  for (let r = headAt + 1; r < cells.length; r++) {
    const get = (h: Header) => {
      const i = at.get(h);
      return (i === undefined ? '' : (cells[r][i] ?? '')).trim();
    };
    if (!cells[r].some((c) => c?.trim())) continue;
    const errors: string[] = [];
    const num = (h: Header): number | undefined => {
      const raw = get(h).replace(/[₹,%\s]|rs\.?/gi, '');
      if (!raw) return undefined;
      const n = Number(raw);
      if (!Number.isFinite(n) || n < 0) {
        errors.push(`${h}: "${get(h)}" is not a number`);
        return undefined;
      }
      return n;
    };
    const unitText = get('Unit');
    const unit: InventoryUnit | null = !unitText
      ? 'EACH'
      : (unitFromWord(unitText) ??
        (unitText.toUpperCase() in InventoryUnit
          ? (unitText.toUpperCase() as InventoryUnit)
          : null));
    const usageText = plain(get('Usage'));
    const usage = !usageText
      ? 'PROFESSIONAL'
      : /both|दोनों/.test(usageText)
        ? 'BOTH'
        : /retail|sale|sell|बिक्री/.test(usageText)
          ? 'RETAIL'
          : /salon|service|professional|सैलून/.test(usageText)
            ? 'PROFESSIONAL'
            : null;
    if (!usage) errors.push(`Usage: write Salon, Retail or Both`);
    let expiry: string | null = null;
    if (get('Expiry')) {
      expiry = readPrintedDate(get('Expiry')) ?? excelDay(get('Expiry'));
      if (!expiry) errors.push(`Expiry: "${get('Expiry')}" is not a date`);
    }
    let barcode: string | null = null;
    if (get('Barcode')) {
      const b = normalizeBarcode(get('Barcode'));
      if (b.ok) barcode = b.code;
      else errors.push(`Barcode: ${b.reason}`);
    }
    const quantity = num('Quantity') ?? 0;
    const unitCost = num('Unit cost');
    const candidate = {
      name: get('Name'),
      // A unit the app does not know is kept as the shop's own unit.
      unit: unit ?? 'OTHER',
      customUnitName: unit ? null : unitText.slice(0, 30),
      usage: usage ?? 'PROFESSIONAL',
      quantity,
      unitCost: unitCost ?? null,
      costUnknown: unitCost === undefined && quantity > 0,
      sellingPrice: num('Selling price') ?? null,
      brand: get('Brand') || null,
      sku: get('SKU') || null,
      barcode: barcode ? get('Barcode') : null,
      categoryName: get('Category') || null,
      supplierName: get('Supplier') || null,
      reorderThreshold: num('Minimum stock') ?? 0,
      reorderQuantity: num('Reorder quantity') || null,
      batchNumber: get('Batch') || null,
      expiryDate: expiry,
      mrp: num('MRP') ?? null,
      gstRatePercent: num('GST %') ?? null,
    } satisfies QuickAddProductInput;
    const checked = quickAddProductSchema.safeParse(candidate);
    if (!checked.success)
      errors.push(
        ...checked.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`),
      );
    rows.push({
      line: r + 1,
      name: candidate.name,
      input: errors.length ? null : candidate,
      errors,
      barcode,
    });
  }
  return { columns: [...at.keys()], ignored, rows };
}

/** Excel stores dates as days since 1899-12-30. */
function excelDay(v: string): string | null {
  const n = Number(v);
  return Number.isInteger(n) && n > 36526 && n < 73050
    ? new Date(Date.UTC(1899, 11, 30) + n * 864e5).toISOString().slice(0, 10)
    : null;
}
