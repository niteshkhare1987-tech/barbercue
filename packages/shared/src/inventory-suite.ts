import { z } from "zod";
import { InventoryMovementKind, InventoryUnit, type InventoryMovementDto, type InventoryProductDto, type InventorySupplierDto } from "./inventory";
import { StockUsage } from "./product-catalog";

/**
 * The unified inventory: everything the redesigned Inventory page needs on top of the ledger
 * (inventory.ts), catalog (product-catalog.ts) and service usage (service-usage.ts) contracts.
 * Amounts travel as decimal strings; money is in the salon's currency.
 */
export const INVENTORY_SUITE_PATHS = {
  /** dashboard/inventory/... : across every branch the caller may manage (?salonId= narrows it). */
  all: "dashboard/inventory",
  branches: "branches",
  overview: "overview",
  stock: "stock",
  activity: "activity",
  reports: "reports",
  export: "export",
  /** Below: under dashboard/salons/:salonId/inventory/ */
  detail: "detail",
  cost: "cost",
  batches: "batches",
  quickAdd: "quick-add",
  duplicates: "duplicates",
  importPreview: "stock-import/preview",
  importCommit: "stock-import/commit",
  invoiceDraft: "invoice-draft",
  stockActions: "stock-actions",
  approvals: "approvals",
  decision: "decision",
  purchases: "purchases",
  order: "order",
  cancel: "cancel",
  receive: "receive",
  returns: "returns",
  payments: "payments",
  attachments: "attachments",
  summary: "summary",
  retailSales: "retail-sales",
  counts: "counts",
  submit: "submit",
  approve: "approve",
  branchTransfers: "branch-transfers",
  replenishment: "replenishment",
} as const;

export const InventorySuiteErrorCode = {
  APPROVAL_REQUIRED: "INVENTORY_APPROVAL_REQUIRED",
  OWNER_ONLY: "INVENTORY_OWNER_ONLY",
  DUPLICATE_PRODUCT: "INVENTORY_DUPLICATE_PRODUCT",
  EXPIRED_STOCK: "INVENTORY_EXPIRED_STOCK",
  COST_ALREADY_KNOWN: "INVENTORY_COST_ALREADY_KNOWN",
  NOT_FOUND: "INVENTORY_RECORD_NOT_FOUND",
  INVALID_STATE: "INVENTORY_INVALID_STATE",
  TOO_MUCH: "INVENTORY_QUANTITY_TOO_LARGE",
  FILE_INVALID: "INVENTORY_FILE_INVALID",
  OCR_UNREADABLE: "INVENTORY_OCR_UNREADABLE",
  SAME_BRANCH: "INVENTORY_SAME_BRANCH",
} as const;

/** What a person may do in one branch's inventory. */
export type InventoryRole = "OWNER" | "ADMIN" | "MANAGER";
export const mayApproveStock = (role: InventoryRole) => role !== "MANAGER";

/** Write-offs and corrections: a manager's go to the owner for approval. */
export const SENSITIVE_STOCK_KINDS: readonly InventoryMovementKind[] = ["ADJUSTMENT", "DAMAGE", "EXPIRY", "WASTAGE", "LOST"];

const key = z.string().uuid();
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Use YYYY-MM-DD").refine((v) => !Number.isNaN(Date.parse(`${v}T00:00:00Z`)) && new Date(`${v}T00:00:00Z`).toISOString().startsWith(v), "That date does not exist");
const near = (decimals: number) => (v: number) => Math.abs(v * 10 ** decimals - Math.round(v * 10 ** decimals)) < 1e-6;
const qty = z.number().finite().positive().max(999999.999).refine(near(3), "At most 3 decimals");
const qty0 = z.number().finite().nonnegative().max(999999.999).refine(near(3), "At most 3 decimals");
const money = z.number().finite().nonnegative().max(99999999.99).refine(near(2), "At most 2 decimals");
const percent = z.number().finite().min(0).max(100).refine(near(2), "At most 2 decimals");
const text = (max: number) => z.string().trim().max(max);
const opt = <T extends z.ZodTypeAny>(t: T) => t.optional().nullable();

// ---------- Overview, stock list, activity ----------

export const STOCK_STATUSES = ["ALL", "LOW", "OUT", "EXPIRING", "EXPIRED"] as const;
export type StockStatusFilter = (typeof STOCK_STATUSES)[number];
export const STOCK_SORTS = ["name", "stock", "value", "expiry"] as const;

const page = { offset: z.coerce.number().int().min(0).max(100000).default(0), limit: z.coerce.number().int().min(1).max(100).default(30) };
export const inventoryScopeSchema = z.object({ salonId: key.optional() }).strict();
export type InventoryScope = z.infer<typeof inventoryScopeSchema>;

export const stockListQuerySchema = z
  .object({
    ...page,
    salonId: key.optional(),
    q: text(120).optional(),
    status: z.enum(STOCK_STATUSES).default("ALL"),
    categoryId: key.optional(),
    brand: text(120).optional(),
    supplierId: key.optional(),
    usage: z.nativeEnum(StockUsage).optional(),
    sort: z.enum(STOCK_SORTS).default("name"),
    archived: z.enum(["true", "false"]).transform((v) => v === "true").optional(),
  })
  .strict();
export type StockListQuery = z.infer<typeof stockListQuerySchema>;

export const ACTIVITY_GROUPS = {
  IN: ["OPENING", "PURCHASE", "TRANSFER_IN", "CUSTOMER_RETURN"],
  USED: ["CONSUMPTION"],
  SOLD: ["SALE"],
  LOSS: ["DAMAGE", "EXPIRY", "WASTAGE", "LOST"],
  ADJUSTED: ["ADJUSTMENT"],
  RETURNED: ["RETURN"],
  MOVED: ["TRANSFER_IN", "TRANSFER_OUT"],
} as const satisfies Record<string, readonly InventoryMovementKind[]>;
export type ActivityGroup = keyof typeof ACTIVITY_GROUPS;

export const activityQuerySchema = z
  .object({
    ...page,
    salonId: key.optional(),
    q: text(120).optional(),
    group: z.enum(Object.keys(ACTIVITY_GROUPS) as [ActivityGroup, ...ActivityGroup[]]).optional(),
    productId: key.optional(),
    actorUserId: key.optional(),
    from: day.optional(),
    to: day.optional(),
  })
  .strict();
export type ActivityQuery = z.infer<typeof activityQuerySchema>;

export interface InventoryBranchDto { id: string; name: string; currency: string | null; /** Whose calendar "today" is; null means India's. */ timezone?: string | null; role: InventoryRole }

export type StockLevel = "OK" | "LOW" | "OUT";
export interface StockRowDto {
  id: string;
  salonId: string;
  salonName: string;
  name: string;
  brand: string | null;
  sku: string | null;
  barcode: string | null;
  imageUrl: string | null;
  unit: InventoryUnit;
  customUnitName: string | null;
  usage: StockUsage;
  categoryName: string | null;
  supplierName: string | null;
  stockOnHand: string;
  /** Without expired batches: what can still be used or sold. */
  usableStock: string;
  expiredStock: string;
  minimum: string;
  level: StockLevel;
  /** Nearest expiry among batches still in stock (expired ones included). */
  nextExpiry: string | null;
  expiringSoon: boolean;
  averageUnitCost: string;
  costUnknown: boolean;
  value: string;
  sellingPrice: string | null;
  isActive: boolean;
}
export interface StockListDto {
  items: StockRowDto[];
  total: number;
  counts: Record<StockStatusFilter, number>;
  categories: { id: string; name: string }[];
  brands: string[];
  suppliers: { id: string; name: string }[];
}

export interface ActivityDto extends InventoryMovementDto {
  salonName: string;
  actorName: string | null;
  unit: InventoryUnit;
  customUnitName: string | null;
  costUnknown: boolean;
  /** Value of the stock moved, at its cost at the time. Null when the cost was not known. */
  value: string | null;
  sourceType: string | null;
  sourceId: string | null;
}
export interface ActivityPageDto { items: ActivityDto[]; hasMore: boolean; actors: { id: string; name: string }[] }

export interface AttentionDto {
  kind: "OUT" | "LOW" | "EXPIRED" | "EXPIRING" | "PAYMENT" | "APPROVAL" | "TRANSFER" | "MISSING_USAGE" | "UNKNOWN_COST";
  count: number;
  /** PAYMENT: the amount still owed. */
  amount: string | null;
  names: string[];
  salonId: string | null;
}
export interface PurchaseSuggestionDto {
  salonId: string;
  salonName: string;
  productId: string;
  name: string;
  imageUrl: string | null;
  unit: InventoryUnit;
  customUnitName: string | null;
  stockOnHand: string;
  onOrder: string;
  /** Null: the shop has given no reorder quantity and there is too little history to work one out. */
  quantity: string | null;
  basis: "FORECAST" | "REORDER_QUANTITY" | "MINIMUM" | "INSUFFICIENT_DATA";
  supplierId: string | null;
  supplierName: string | null;
  supplierPhone: string | null;
  estimatedCost: string | null;
  daysLeft: number | null;
}
export interface InventoryOverviewDto {
  branches: InventoryBranchDto[];
  currency: string | null;
  stockValue: string;
  unknownCostProducts: number;
  totals: { products: number; low: number; out: number; expiring: number; expired: number };
  attention: AttentionDto[];
  purchaseList: PurchaseSuggestionDto[];
  recent: ActivityDto[];
}

// ---------- Product details ----------

export interface InventoryBatchDto {
  id: string;
  batchNumber: string | null;
  manufacturedOn: string | null;
  expiryDate: string | null;
  openedOn: string | null;
  /** The earlier of the printed expiry and opened-on + shelf life after opening. */
  useBy: string | null;
  expired: boolean;
  unitCost: string | null;
  receivedQuantity: string;
  remaining: string;
  receivedAt: string;
}
export interface InventoryProductDetailDto {
  product: InventoryProductDto;
  row: StockRowDto;
  role: InventoryRole;
  grossProfit: { amount: string; percent: number } | null;
  batches: InventoryBatchDto[];
  recent: ActivityDto[];
  recipes: { serviceId: string; serviceName: string; quantity: string; unit: InventoryUnit; autoDeduct: boolean }[];
  lastPurchase: { /** Null when it came in as a single stock entry. */ purchaseId: string | null; supplierName: string | null; invoiceNumber: string | null; on: string; unitCost: string | null } | null;
  onOrder: string;
  branchStock: { salonId: string; salonName: string; productId: string; stockOnHand: string }[];
  pendingApprovals: number;
}

export const updateBatchSchema = z
  .object({ batchNumber: opt(text(60)), manufacturedOn: opt(day), expiryDate: opt(day), openedOn: opt(day), /** How much was opened; the rest stays sealed. */ openedQuantity: opt(qty) })
  .strict()
  .refine((v) => Object.keys(v).length > 0, "Nothing to change")
  .refine((v) => !v.manufacturedOn || !v.expiryDate || v.manufacturedOn <= v.expiryDate, { path: ["expiryDate"], message: "Expiry must be after the manufacturing date" });
export type UpdateBatchInput = z.infer<typeof updateBatchSchema>;
export const setUnknownCostSchema = z.object({ unitCost: money }).strict();
export type SetUnknownCostInput = z.infer<typeof setUnknownCostSchema>;

// ---------- Adding products ----------

/** 2 boxes of 6 kits = 12 kits. */
export function stockUnitsFrom(purchaseQuantity: number, unitsPerPurchaseUnit: number): number {
  return Math.round(purchaseQuantity * unitsPerPurchaseUnit * 1000) / 1000;
}

const productDetails = {
  brand: opt(text(120)),
  imageUrl: opt(z.string().trim().url().max(600).refine((u) => /^https?:\/\//i.test(u), "Use a web address")),
  sku: opt(text(80)),
  categoryId: opt(key),
  supplierId: opt(key),
  customUnitName: opt(text(30)),
  purchaseUnitName: opt(text(30)),
  unitsPerPurchaseUnit: opt(qty),
  contentSize: opt(qty),
  contentUnit: opt(z.nativeEnum(InventoryUnit)),
  reorderThreshold: qty0.optional(),
  reorderQuantity: opt(qty),
  shelfLifeAfterOpeningDays: opt(z.number().int().min(1).max(3650)),
  sellingPrice: opt(money),
  mrp: opt(money),
  hsnCode: opt(z.string().trim().regex(/^\d{4,8}$/, "4 to 8 digits")),
  gstRatePercent: opt(percent),
  discountPercent: opt(percent),
  storageLocation: opt(text(80)),
};

export const inventoryProductDetailsSchema = z.object({ usage: z.nativeEnum(StockUsage).optional(), ...productDetails }).strict();
export type InventoryProductDetailsInput = z.infer<typeof inventoryProductDetailsSchema>;

export const quickAddProductSchema = z
  .object({
    name: z.string().trim().min(1).max(120),
    unit: z.nativeEnum(InventoryUnit),
    usage: z.nativeEnum(StockUsage),
    ...productDetails,
    /** New category by name, when it is not in the list yet. */
    categoryName: opt(text(80)),
    supplierName: opt(text(120)),
    barcode: opt(text(60)),
    globalProductId: opt(key),
    /** Opening stock in stock units; 0 = none yet. */
    quantity: qty0,
    /** Cost of one stock unit. Leave out with costUnknown when nobody knows it. */
    unitCost: opt(z.number().finite().nonnegative().max(99999999).refine(near(4), "At most 4 decimals")),
    costUnknown: z.boolean().default(false),
    batchNumber: opt(text(60)),
    manufacturedOn: opt(day),
    expiryDate: opt(day),
    purchasedOn: opt(day),
    invoiceNumber: opt(text(60)),
    /** Add it although a similar product exists. */
    allowDuplicate: z.boolean().default(false),
  })
  .strict()
  .superRefine((v, ctx) => {
    const fail = (path: string, message: string) => ctx.addIssue({ code: z.ZodIssueCode.custom, path: [path], message });
    if (v.quantity > 0 && v.unitCost == null && !v.costUnknown) fail("unitCost", "Enter what one unit cost, or choose cost not known");
    if (v.costUnknown && v.unitCost != null) fail("unitCost", "Leave the cost empty when it is not known");
    if (v.unit === "OTHER" && !v.customUnitName) fail("customUnitName", "Name your unit");
    if (!!v.contentSize !== !!v.contentUnit) fail("contentSize", "Give both the amount and its unit");
    if (v.manufacturedOn && v.expiryDate && v.manufacturedOn > v.expiryDate) fail("expiryDate", "Expiry must be after the manufacturing date");
  });
export type QuickAddProductInput = z.input<typeof quickAddProductSchema>;

export interface DuplicateCandidateDto { id: string; name: string; brand: string | null; sku: string | null; stockOnHand: string; unit: InventoryUnit; customUnitName: string | null; imageUrl: string | null; match: "BARCODE" | "SKU" | "NAME" | "SIMILAR" }
export const duplicatesQuerySchema = z.object({ name: text(120).optional(), sku: text(80).optional(), barcode: text(60).optional(), unit: z.nativeEnum(InventoryUnit).optional() }).strict();
export type DuplicatesQuery = z.infer<typeof duplicatesQuerySchema>;

const words = (s: string) => s.toLowerCase().normalize("NFKD").replace(/[\u0300-\u036f]/g, "").replace(/[^\p{L}\p{M}\p{N}]+/gu, " ").trim().split(" ").filter(Boolean);
/** 0–1: how alike two product names are, by shared letter pairs. Numbers must agree (100 ml is not 200 ml). */
export function nameSimilarity(a: string, b: string): number {
  const x = words(a), y = words(b);
  if (!x.length || !y.length) return 0;
  const nums = (w: string[]) => w.join(" ").match(/\d+/g)?.sort().join(",") ?? "";
  if (nums(x) !== nums(y)) return 0;
  const p = x.join(" "), q = y.join(" ");
  if (p === q || [...x].sort().join(" ") === [...y].sort().join(" ")) return 1;
  const pairs = (s: string) => { const m = new Map<string, number>(); for (let i = 0; i < s.length - 1; i++) { const g = s.slice(i, i + 2); m.set(g, (m.get(g) ?? 0) + 1); } return m; };
  const pa = pairs(p), pb = pairs(q);
  let shared = 0;
  for (const [g, n] of pa) shared += Math.min(n, pb.get(g) ?? 0);
  const total = Math.max(0, p.length - 1) + Math.max(0, q.length - 1);
  return total ? (2 * shared) / total : 0;
}
export const SIMILAR_NAME = 0.82;

export interface StockImportRowDto { line: number; name: string; unit: InventoryUnit | null; quantity: number; unitCost: number | null; action: "CREATE" | "EXISTS" | "ERROR"; matchId: string | null; matchName: string | null; errors: string[]; warnings: string[] }
export interface StockImportPreviewDto { fileHash: string; columns: string[]; ignoredColumns: string[]; rows: StockImportRowDto[]; totals: { create: number; exists: number; error: number } }
export interface StockImportResultDto { created: number; skipped: number; failed: { line: number; name: string; message: string }[] }
export const STOCK_IMPORT_HEADERS = ["Name", "Unit", "Quantity", "Unit cost", "Usage", "Selling price", "Brand", "SKU", "Barcode", "Category", "Supplier", "Minimum stock", "Reorder quantity", "Batch", "Expiry", "MRP", "GST %"] as const;
export const STOCK_IMPORT_MAX_ROWS = 500;

// ---------- Drafts from an invoice photo or from speech: always reviewed, never saved by themselves ----------

export interface DraftLine {
  name: string;
  quantity: number | null;
  unit: InventoryUnit | null;
  /** Price of one counted unit, before GST. */
  unitPrice: number | null;
  lineTotal: number | null;
  gstRatePercent: number | null;
  hsnCode: string | null;
  batchNumber: string | null;
  expiryDate: string | null;
  /** True only when quantity × price matches the printed total. */
  checked: boolean;
  source: string;
}
export interface InvoiceDraftDto {
  supplierName: string | null;
  supplierGstin: string | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  total: number | null;
  lines: DraftLine[];
  /** 0–100, from the reader itself. */
  confidence: number;
  rawText: string;
}

const UNIT_WORDS: [RegExp, InventoryUnit][] = [
  [/^(kgs?|kilo|kilos|kilograms?|किलो|किलोग्राम)$/i, "KILOGRAM"],
  [/^(g|gm|gms|grams?|ग्राम)$/i, "GRAM"],
  [/^(ml|mls|millilit(er|re)s?|एमएल|मिली|मिलीलीटर)$/i, "MILLILITER"],
  [/^(l|ltr|ltrs|lit(er|re)s?|लीटर)$/i, "LITER"],
  [/^(btl|btls|bottles?|botal|bottal|बोतल|बोतलें|बॉटल)$/i, "BOTTLE"],
  [/^(tubes?|ट्यूब)$/i, "TUBE"],
  [/^(box|boxes|bx|dabba|dabbe|डिब्बा|डिब्बे|बॉक्स)$/i, "BOX"],
  [/^(pkt|pkts|packs?|packets?|पैक|पैकेट)$/i, "PACK"],
  [/^(kits?|किट)$/i, "KIT"],
  [/^(pc|pcs|pieces?|nos?|each|units?|ea|piis|पीस|नग)$/i, "EACH"],
];
export function unitFromWord(word: string): InventoryUnit | null {
  const w = word.trim().replace(/[.,:;]+$/, "");
  return UNIT_WORDS.find(([re]) => re.test(w))?.[1] ?? null;
}

const MONTHS = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const iso = (y: number, m: number, d: number): string | null => {
  if (y < 100) y += 2000;
  const t = new Date(Date.UTC(y, m - 1, d));
  return y >= 2000 && y < 2100 && t.getUTCMonth() === m - 1 && t.getUTCDate() === d ? t.toISOString().slice(0, 10) : null;
};
/** Day-first dates as printed in India: 05/11/2026, 5-Nov-26, 2026-11-05. */
export function readPrintedDate(s: string): string | null {
  let m = /\b(20\d{2})[-/.](\d{1,2})[-/.](\d{1,2})\b/.exec(s);
  if (m) return iso(+m[1], +m[2], +m[3]);
  m = /\b(\d{1,2})[-/.](\d{1,2})[-/.](20\d{2}|\d{2})\b/.exec(s);
  if (m) return iso(+m[3], +m[2], +m[1]);
  m = /\b(\d{1,2})[-\s.]*([a-z]{3})[a-z]*[-\s.,]*(20\d{2}|\d{2})\b/i.exec(s);
  if (m) { const at = MONTHS.indexOf(m[2].toLowerCase()); return at < 0 ? null : iso(+m[3], at + 1, +m[1]); }
  return null;
}
const amountOf = (s: string) => Number(s.replace(/[₹,]/g, ""));

/**
 * Reads supplier, number, date, total and product lines out of an invoice's text. A line only counts
 * as a product line when it has words and at least two numbers; what does not add up stays empty.
 */
export function parseInvoiceText(raw: string, confidence = 0): InvoiceDraftDto {
  const rows = raw.split(/\r?\n/).map((l) => l.replace(/[|_]+/g, " ").replace(/\s+/g, " ").trim()).filter(Boolean);
  const all = rows.join("\n");
  const gst = /\b\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]\b/.exec(all.toUpperCase());
  const number = /\b(?:tax\s+)?(?:invoice|bill|inv)\s*(?:no|number|num|#)\.?\s*[:#-]?\s*([A-Z0-9][A-Z0-9/-]{1,30})/i.exec(all);
  const dated = rows.find((r) => /\bdate\b|dated/i.test(r) && !/expiry|exp\.?\s*date|due/i.test(r) && readPrintedDate(r));
  const totals = rows.filter((r) => /\b(grand\s*total|total\s*amount|net\s*(amount|payable)|amount\s*payable|invoice\s*total)\b/i.test(r) || /^total\b/i.test(r));
  const lastNumber = (r: string) => { const n = r.match(/\d[\d,]*(?:\.\d{1,2})?/g); return n ? amountOf(n[n.length - 1]) : null; };
  const grand = totals.find((r) => /grand|payable|net/i.test(r)) ?? totals[totals.length - 1];
  const supplier = rows.slice(0, 8).find((r) => /[a-z\u0900-\u097f]{3}/i.test(r) && !/invoice|bill|gst|phone|mob|email|original|copy|date|@|address|\bto\b/i.test(r) && (r.match(/\d/g)?.length ?? 0) < 5) ?? null;
  const skip = /total|gstin|cgst|sgst|igst|tax\s*(amount|value)|round|discount|bank|ifsc|a\/c|phone|mob|invoice|bill\s*no|date\b|terms|signature|address|description|particulars|state\s*code|pin\s*code/i;
  const lines: DraftLine[] = [];
  for (const row of rows) {
    if (skip.test(row) || lines.length >= 60) continue;
    let rest = row.replace(/^\s*\d{1,3}[.)\s]+(?=\D)/, " ");
    const exp = /\b(?:exp(?:iry)?\.?(?:\s*date)?)\s*[:-]?\s*([0-9a-z./-]+(?:\s+\d{2,4})?)/i.exec(rest);
    const expiryDate = exp ? readPrintedDate(exp[1]) : null;
    if (exp) rest = rest.replace(exp[0], " ");
    const batch = /\b(?:batch|lot|b\.?no)\.?\s*(?:no\.?)?\s*[:#-]?\s*([A-Z0-9-]{2,20})/i.exec(rest);
    if (batch) rest = rest.replace(batch[0], " ");
    const rate = /(\d{1,2}(?:\.\d{1,2})?)\s*%/.exec(rest);
    if (rate) rest = rest.replace(rate[0], " ");
    const tokens = rest.trim().split(" ");
    // The product's own size ("Shampoo 500 ml") belongs to its name, so numbers are read from the right.
    const tail: { value: number; decimals: boolean; at: number; unit: InventoryUnit | null }[] = [];
    let cut = tokens.length;
    for (let i = tokens.length - 1; i > 0; i--) {
      const t = tokens[i].replace(/^(rs\.?|inr|₹)/i, "");
      const measure = ["GRAM", "KILOGRAM", "MILLILITER", "LITER"].includes(unitFromWord(tokens[i + 1] ?? "") ?? "");
      if (measure && tail.length >= 3) { cut = i + 2; break; }
      if (/^\d[\d,]*(\.\d+)?$/.test(t)) { tail.unshift({ value: amountOf(t), decimals: t.includes("."), at: i, unit: unitFromWord(tokens[i + 1] ?? "") }); cut = i; continue; }
      const glued = /^(\d+(?:\.\d+)?)([a-z]+)$/i.exec(t);
      if (glued && unitFromWord(glued[2]) && tail.length && tail.length < 3) { tail.unshift({ value: Number(glued[1]), decimals: false, at: i, unit: unitFromWord(glued[2]) }); cut = i; continue; }
      if ((unitFromWord(t) && (unitFromWord(t) !== "KIT" || /^\d/.test(tokens[i - 1]))) || /^(rs\.?|inr|₹|x|@|-)$/i.test(tokens[i])) { cut = i; continue; }
      break;
    }
    const hsnAt = tail.findIndex((n) => !n.decimals && /^\d{4}(\d{2}){0,2}$/.test(String(n.value)) && !n.unit && tail.length > 2 && tail.indexOf(n) === 0);
    const hsnCode = hsnAt === 0 ? String(tail.shift()!.value) : null;
    const name = tokens.slice(0, cut).join(" ").replace(/[-–:,.\s]+$/, "").trim();
    if ((name.match(/\p{L}/gu)?.length ?? 0) < 3 || tail.length < 2) continue;
    // quantity × price = total, wherever those three stand in the row.
    let found: { q: number; p: number; t: number; unit: InventoryUnit | null } | null = null;
    for (let a = 0; a < tail.length && !found; a++) for (let b = a + 1; b < tail.length && !found; b++) for (let c = b + 1; c < tail.length && !found; c++)
      if (tail[a].value > 0 && tail[b].value > 0 && Math.abs(tail[a].value * tail[b].value - tail[c].value) <= Math.max(0.05, tail[c].value * 0.001)) {
        const swap = !!tail[b].unit && !tail[a].unit;
        const q = swap ? tail[b] : tail[a], p = swap ? tail[a] : tail[b];
        found = { q: q.value, p: p.value, t: tail[c].value, unit: q.unit };
      }
    const first = tail[0];
    lines.push({
      name: name.slice(0, 120),
      quantity: found?.q ?? (first.value > 0 && first.value < 10000 && !first.decimals ? first.value : null),
      unit: found?.unit ?? first.unit,
      unitPrice: found?.p ?? null,
      lineTotal: found?.t ?? (tail[tail.length - 1].decimals ? tail[tail.length - 1].value : null),
      gstRatePercent: rate ? Number(rate[1]) : null,
      hsnCode,
      batchNumber: batch?.[1] ?? null,
      expiryDate,
      checked: !!found,
      source: row.slice(0, 200),
    });
  }
  return { supplierName: supplier?.slice(0, 120) ?? null, supplierGstin: gst?.[0] ?? null, invoiceNumber: number?.[1] ?? null, invoiceDate: dated ? readPrintedDate(dated.replace(/invoice\s*no.*?(?=date)/i, "")) : null, total: grand ? lastNumber(grand) : null, lines, confidence: Math.round(confidence), rawText: raw.slice(0, 8000) };
}

const NUMBER_WORDS: Record<string, number> = {
  zero: 0, one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, seven: 7, eight: 8, nine: 9, ten: 10, eleven: 11, twelve: 12, thirteen: 13, fourteen: 14, fifteen: 15, sixteen: 16, seventeen: 17, eighteen: 18, nineteen: 19, twenty: 20, thirty: 30, forty: 40, fifty: 50, sixty: 60, seventy: 70, eighty: 80, ninety: 90,
  ek: 1, do: 2, teen: 3, char: 4, chaar: 4, paanch: 5, panch: 5, chhe: 6, chhah: 6, saat: 7, aath: 8, nau: 9, das: 10, gyarah: 11, barah: 12, pandrah: 15, bees: 20, pachees: 25, pachis: 25, tees: 30, chalis: 40, pachas: 50, saath: 60, sattar: 70, assi: 80, nabbe: 90,
  "एक": 1, "दो": 2, "तीन": 3, "चार": 4, "पांच": 5, "पाँच": 5, "छह": 6, "छः": 6, "छे": 6, "सात": 7, "आठ": 8, "नौ": 9, "दस": 10, "ग्यारह": 11, "बारह": 12, "पंद्रह": 15, "पन्द्रह": 15, "बीस": 20, "पच्चीस": 25, "तीस": 30, "चालीस": 40, "पचास": 50, "साठ": 60, "सत्तर": 70, "अस्सी": 80, "नब्बे": 90,
};
const SCALE: Record<string, number> = { hundred: 100, sau: 100, "सौ": 100, thousand: 1000, hazar: 1000, hazaar: 1000, "हजार": 1000, "हज़ार": 1000 };
const HALF: Record<string, number> = { dedh: 1.5, "डेढ़": 1.5, dhai: 2.5, "ढाई": 2.5 };

/** Spoken numbers as digits: "paanch sau" → 500, "ढाई सौ" → 250, "two hundred fifty" → 250. */
function digits(tokens: string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < tokens.length; ) {
    let total = 0, current: number | null = null, j = i;
    for (; j < tokens.length; j++) {
      const w = tokens[j].toLowerCase();
      if (w in HALF) { if (current !== null) break; current = HALF[w]; }
      else if (w in NUMBER_WORDS) { const n = NUMBER_WORDS[w]; if (current !== null && !(current >= 20 && current % 10 === 0 && n < 10)) break; current = (current ?? 0) + n; }
      else if (/^\d+(\.\d+)?$/.test(w) && current === null && total === 0) current = Number(w);
      else if (w in SCALE && (current !== null || j === i)) { total += (current ?? 1) * SCALE[w]; current = null; if (j === i && current === null && !(tokens[i + 1])) { j++; break; } }
      else break;
    }
    if (j > i) { out.push(String(total + (current ?? 0))); i = j; } else out.push(tokens[i++]);
  }
  return out;
}

export interface VoiceDraft { name: string; quantity: number | null; unit: InventoryUnit | null; unitCost: number | null; sellingPrice: number | null; usage: StockUsage | null; heard: string }
/**
 * "Add twelve gold facial kits at 500 rupees each for salon" / "बारह गोल्ड फेशियल किट 500 रुपये का".
 * Fills only what was said. Always shown for review before anything is saved.
 */
export function parseSpokenProduct(heard: string): VoiceDraft {
  const clean = heard.replace(/[₹]/g, " rupees ").replace(/(\d),(?=\d{3}\b)/g, "$1").replace(/[.,!?।](?!\d)/g, " ").replace(/(\d)([a-z\u0900-\u097f])/gi, "$1 $2").replace(/\s+/g, " ").trim();
  let t = digits(clean.split(" ").filter(Boolean));
  const has = (re: RegExp) => t.some((w) => re.test(w));
  const both = has(/^(both|dono|दोनों)$/i);
  const retail = has(/^(retail|resale|bechne|बेचने|रिटेल)$/i);
  const salon = has(/^(salon|parlou?r|सैलून|पार्लर)$/i);
  const isNum = (w: string | undefined) => !!w && /^\d+(\.\d+)?$/.test(w);
  const RUPEE = /^(rs|rupees?|rupay|rupaye|rupaya|inr|रुपए|रुपये|रुपया|रूपये|रुपयों)$/i;
  const SELL = /^(sell|selling|sale|mrp|bechna|bikri|बेचना|बिक्री|सेल|सेलिंग)$/i;
  const COST = /^(cost|costs|costing|at|purchase|bought|buying|kharid|lagat|खरीद|लागत|कीमत|price|rate|daam|दाम|रेट)$/i;
  let unitCost: number | null = null, sellingPrice: number | null = null;
  const drop = new Set<number>();
  for (let i = 0; i < t.length; i++) {
    if (!isNum(t[i])) continue;
    let from = i - 1; while (from >= 0 && (RUPEE.test(t[from]) || /^(price|rate|of|for|is|कीमत|दाम|मूल्य)$/i.test(t[from]) )) from--;
    const before = t[from] ?? "", near1 = t[from + 1] ?? "";
    const rupee = RUPEE.test(t[i + 1] ?? "") || RUPEE.test(t[i - 1] ?? "");
    const sell = SELL.test(before), cost = COST.test(before) || (from + 1 < i && COST.test(near1));
    if (!rupee && !sell && !cost) continue;
    if (sell && sellingPrice === null) sellingPrice = Number(t[i]); else if (unitCost === null) unitCost = Number(t[i]); else if (sellingPrice === null) sellingPrice = Number(t[i]);
    const start = sell || cost ? Math.max(0, COST.test(near1) && !sell ? Math.min(from + 1, i) : from) : i;
    for (let k = start; k <= i; k++) drop.add(k);
    if (RUPEE.test(t[i - 1] ?? "")) drop.add(i - 1);
    for (let k = i + 1; k < t.length && (RUPEE.test(t[k]) || /^(each|per|ka|ki|ke|mein|me|का|की|के|में|प्रति|hai|है)$/i.test(t[k])); k++) { drop.add(k); if (/^(per|प्रति)$/i.test(t[k]) && unitFromWord(t[k + 1] ?? "")) drop.add(++k); }
  }
  t = t.filter((_, i) => !drop.has(i));
  let quantity: number | null = null, unit: InventoryUnit | null = null;
  const pairAt = t.findIndex((w, i) => isNum(w) && unitFromWord(t[i + 1] ?? "") !== null);
  const numbers = t.map((w, i) => (isNum(w) ? i : -1)).filter((i) => i >= 0);
  // "10 bottles shampoo 500 ml": the first number is the count; a later "500 ml" is part of the name.
  if (pairAt >= 0 && (numbers[0] === pairAt || numbers.length === 1)) { quantity = Number(t[pairAt]); unit = unitFromWord(t[pairAt + 1]); t.splice(pairAt, 2); }
  else if (numbers.length) { quantity = Number(t[numbers[0]]); t.splice(numbers[0], 1); const at = t.findIndex((w, i) => unitFromWord(w) !== null && !isNum(t[i - 1])); if (at >= 0) { unit = unitFromWord(t[at]); /* "facial kits" is a name as well as a unit */ if (unit !== "KIT") t.splice(at, 1); } }
  const FILLER = /^(add|please|new|product|stock|naya|nayi|jodo|jodein|jod|dalo|daalo|karo|kar|and|the|a|of|for|to|with|each|per|use|ke|ka|ki|liye|mein|me|hai|both|dono|retail|resale|salon|bechne|जोड़ो|जोड़ें|जोड़|डालो|करो|नया|नयी|नई|प्रोडक्ट|स्टॉक|और|का|की|के|लिए|में|है|दोनों|रिटेल|बेचने|सैलून|पार्लर)$/i;
  while (t.length && FILLER.test(t[0])) t.shift();
  while (t.length && FILLER.test(t[t.length - 1])) t.pop();
  const name = t.filter((w) => !/^(for|के|लिए|liye)$/i.test(w)).join(" ");
  return { name: name.charAt(0).toUpperCase() + name.slice(1, 120), quantity, unit, unitCost, sellingPrice, usage: both || (retail && salon) ? "BOTH" : retail ? "RETAIL" : salon ? "PROFESSIONAL" : null, heard: heard.slice(0, 500) };
}

// ---------- Stock out / corrections / approvals ----------

export const stockActionSchema = z
  .object({
    kind: z.enum(["CONSUMPTION", "ADJUSTMENT", "DAMAGE", "EXPIRY", "WASTAGE", "LOST"]),
    quantity: qty,
    direction: z.enum(["INCREASE", "DECREASE"]).optional(),
    reason: text(300).optional(),
    batchId: opt(key),
  })
  .strict()
  .superRefine((v, ctx) => {
    if (v.kind === "ADJUSTMENT" && !v.direction) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["direction"], message: "Choose more or less" });
    if (v.kind !== "CONSUMPTION" && !v.reason?.trim()) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["reason"], message: "Give a reason" });
  });
export type StockActionInput = z.infer<typeof stockActionSchema>;
export interface StockApprovalDto { id: string; productId: string; productName: string; unit: InventoryUnit; customUnitName: string | null; kind: InventoryMovementKind; quantityDelta: string; reason: string; status: "PENDING" | "APPROVED" | "REJECTED"; requestedBy: string | null; reviewedBy: string | null; reviewNote: string | null; createdAt: string }
export type StockActionResultDto = { status: "APPLIED"; movement: InventoryMovementDto; created: boolean } | { status: "PENDING_APPROVAL"; approval: StockApprovalDto };
export const approvalDecisionSchema = z.object({ approve: z.boolean(), note: text(300).optional() }).strict();
export type ApprovalDecisionInput = z.infer<typeof approvalDecisionSchema>;

// ---------- Purchases ----------

export const PURCHASE_STATUSES = ["DRAFT", "ORDERED", "PARTIALLY_RECEIVED", "RECEIVED", "CANCELLED"] as const;
export type PurchaseStatus = (typeof PURCHASE_STATUSES)[number];
export const PAYMENT_METHODS = ["CASH", "UPI", "CARD", "BANK", "CHEQUE", "OTHER"] as const;
export type InventoryPaymentMethod = (typeof PAYMENT_METHODS)[number];

export const purchaseLineSchema = z
  .object({
    productId: key,
    purchaseUnitName: opt(text(30)),
    purchaseQuantity: qty,
    unitsPerPurchaseUnit: qty.default(1),
    /** Price of one purchase unit before GST; null = not known yet. */
    purchaseUnitPrice: opt(money),
    gstRatePercent: percent.default(0),
    lineDiscount: money.default(0),
    batchNumber: opt(text(60)),
    manufacturedOn: opt(day),
    expiryDate: opt(day),
  })
  .strict();
export const createPurchaseSchema = z
  .object({
    supplierId: opt(key),
    /** DRAFT and ORDERED are purchase orders; RECEIVED is a delivery entered from its invoice. */
    status: z.enum(["DRAFT", "ORDERED", "RECEIVED"]),
    invoiceNumber: opt(text(60)),
    invoiceDate: opt(day),
    expectedOn: opt(day),
    dueOn: opt(day),
    gstInCost: z.boolean().default(true),
    discountAmount: money.default(0),
    otherCharges: money.default(0),
    notes: opt(text(500)),
    lines: z.array(purchaseLineSchema).min(1).max(100),
  })
  .strict()
  .superRefine((v, ctx) => v.lines.forEach((l, i) => {
    if (l.manufacturedOn && l.expiryDate && l.manufacturedOn > l.expiryDate) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", i, "expiryDate"], message: "Expiry must be after the manufacturing date" });
    if (stockUnitsFrom(l.purchaseQuantity, l.unitsPerPurchaseUnit) <= 0) ctx.addIssue({ code: z.ZodIssueCode.custom, path: ["lines", i, "purchaseQuantity"], message: "The quantity is too small" });
  }));
export type CreatePurchaseInput = z.input<typeof createPurchaseSchema>;
export type ParsedPurchaseInput = z.output<typeof createPurchaseSchema>;

/**
 * Money and unit costs of a purchase. Discount and charges on the whole invoice are shared by line
 * value; GST is part of the cost unless the shop reclaims it. Paise are exact: the totals add up.
 */
export function purchaseTotals(v: Pick<ParsedPurchaseInput, "lines" | "discountAmount" | "otherCharges" | "gstInCost">) {
  const round = (n: number, d = 2) => Math.round((n + Number.EPSILON) * 10 ** d) / 10 ** d;
  const net = v.lines.map((l) => (l.purchaseUnitPrice == null ? null : round(Math.max(0, l.purchaseQuantity * l.purchaseUnitPrice - l.lineDiscount))));
  const subtotal = round(net.reduce<number>((a, n) => a + (n ?? 0), 0));
  const discount = Math.min(v.discountAmount, subtotal);
  const lines = v.lines.map((l, i) => {
    const quantity = stockUnitsFrom(l.purchaseQuantity, l.unitsPerPurchaseUnit);
    const n = net[i];
    if (n === null) return { quantity, lineTotal: 0, gst: 0, unitCost: null as number | null };
    const share = subtotal > 0 ? n / subtotal : 0;
    const taxable = n - discount * share;
    const gst = (taxable * l.gstRatePercent) / 100;
    return { quantity, lineTotal: n, gst, unitCost: round((taxable + v.otherCharges * share + (v.gstInCost ? gst : 0)) / quantity, 4) };
  });
  const gstAmount = round(lines.reduce((a, l) => a + l.gst, 0));
  return { lines, subtotal, gstAmount, total: round(subtotal - discount + gstAmount + v.otherCharges) };
}

export const receivePurchaseSchema = z
  .object({
    lines: z.array(z.object({ itemId: key, quantity: qty, batchNumber: opt(text(60)), manufacturedOn: opt(day), expiryDate: opt(day) }).strict()).min(1).max(200),
    note: opt(text(300)),
  })
  .strict();
export type ReceivePurchaseInput = z.infer<typeof receivePurchaseSchema>;
export const returnPurchaseSchema = z.object({ lines: z.array(z.object({ itemId: key, quantity: qty }).strict()).min(1).max(100), reason: z.string().trim().min(3).max(300) }).strict()
  .refine((v) => new Set(v.lines.map((l) => l.itemId)).size === v.lines.length, { path: ["lines"], message: "Each product can appear once" });
export type ReturnPurchaseInput = z.infer<typeof returnPurchaseSchema>;
export const supplierPaymentSchema = z.object({ amount: money.refine((v) => v > 0, "Enter an amount above 0"), method: z.enum(PAYMENT_METHODS), reference: opt(text(120)), paidOn: day.optional() }).strict();
export type SupplierPaymentInput = z.infer<typeof supplierPaymentSchema>;
export const purchaseListQuerySchema = z.object({ ...page, status: z.enum([...PURCHASE_STATUSES, "OPEN", "UNPAID"]).optional(), supplierId: key.optional(), q: text(120).optional() }).strict();
export type PurchaseListQuery = z.infer<typeof purchaseListQuerySchema>;

export interface PurchaseItemDto { id: string; productId: string; productName: string; unit: InventoryUnit; customUnitName: string | null; purchaseUnitName: string | null; purchaseQuantity: string; unitsPerPurchaseUnit: string; quantity: string; receivedQuantity: string; returnedQuantity: string; purchaseUnitPrice: string | null; gstRatePercent: string; lineDiscount: string; lineTotal: string; unitCost: string | null; batchNumber: string | null; expiryDate: string | null }
export interface PurchaseDto {
  id: string;
  salonId: string;
  number: number;
  status: PurchaseStatus;
  supplier: { id: string; name: string; phone: string | null } | null;
  invoiceNumber: string | null;
  invoiceDate: string | null;
  expectedOn: string | null;
  dueOn: string | null;
  subtotal: string;
  discountAmount: string;
  otherCharges: string;
  gstAmount: string;
  gstInCost: boolean;
  total: string;
  returned: string;
  paid: string;
  /** Owed for a delivered purchase. Nothing is owed on an order that has not arrived. */
  outstanding: string;
  overdue: boolean;
  notes: string | null;
  createdAt: string;
  items: PurchaseItemDto[];
  receipts: { id: string; receivedAt: string; note: string | null; lines: { itemId: string; quantity: string }[] }[];
  returns: { id: string; returnedAt: string; reason: string; creditAmount: string }[];
  payments: { id: string; amount: string; method: string; reference: string | null; paidOn: string }[];
  attachments: { id: string; fileName: string; mimeType: string; sizeBytes: number }[];
}
export interface PurchaseListDto { items: PurchaseDto[]; hasMore: boolean; outstanding: string; unpaidCount: number }

export const updateSupplierSchema = z.object({ name: z.string().trim().min(1).max(120).optional(), contactName: opt(text(120)), phone: opt(text(40)), email: opt(z.string().trim().email().max(254)), notes: opt(text(500)), leadTimeDays: opt(z.number().int().min(0).max(90)), gstin: opt(z.string().trim().toUpperCase().regex(/^\d{2}[A-Z]{5}\d{4}[A-Z][1-9A-Z]Z[0-9A-Z]$/, "Enter a valid GSTIN")), address: opt(text(300)) }).strict();
export type UpdateSupplierInput = z.infer<typeof updateSupplierSchema>;
export interface SupplierSummaryDto {
  supplier: InventorySupplierDto & { gstin: string | null; address: string | null };
  outstanding: string;
  purchases: number;
  spent: string;
  averageDeliveryDays: number | null;
  onTimePercent: number | null;
  priceHistory: { productId: string; productName: string; on: string; unitCost: string; purchaseId: string }[];
}

/** A plain order message for WhatsApp. The person reviews it and presses send in WhatsApp themselves. */
export function orderMessage(shop: string, lines: { name: string; quantity: string; unit: string }[], number?: number): string {
  return [`${shop}${number ? ` - Order #${number}` : " - Order"}`, "", ...lines.map((l, i) => `${i + 1}. ${l.name} - ${l.quantity} ${l.unit}`), "", "Please confirm availability, price and delivery date."].join("\n");
}
/** wa.me needs the country code; a 10-digit Indian mobile gets 91. Null when it is not a phone number. */
export function whatsAppNumber(phone: string | null | undefined): string | null {
  const d = (phone ?? "").replace(/\D/g, "").replace(/^0+/, "");
  if (/^[6-9]\d{9}$/.test(d)) return `91${d}`;
  return d.length >= 11 && d.length <= 15 ? d : null;
}

// ---------- Counter sales and customer returns ----------

export const createRetailSaleSchema = z
  .object({
    lines: z.array(z.object({ productId: key, quantity: qty, unitPrice: money }).strict()).min(1).max(50),
    paymentMethod: z.enum(PAYMENT_METHODS),
    customerName: opt(text(120)),
    queueEntryId: opt(key),
    staffId: opt(key),
    note: opt(text(300)),
  })
  .strict()
  .refine((v) => new Set(v.lines.map((l) => l.productId)).size === v.lines.length, { path: ["lines"], message: "Each product can appear once" });
export type CreateRetailSaleInput = z.infer<typeof createRetailSaleSchema>;
export const retailReturnSchema = z
  .object({ lines: z.array(z.object({ itemId: key, quantity: qty, /** Put it back on the shelf? */ restock: z.boolean() }).strict()).min(1).max(50), refundAmount: money, reason: z.string().trim().min(3).max(300) })
  .strict()
  .refine((v) => new Set(v.lines.map((l) => l.itemId)).size === v.lines.length, { path: ["lines"], message: "Each product can appear once" });
export type RetailReturnInput = z.infer<typeof retailReturnSchema>;
export interface RetailSaleDto {
  id: string;
  number: number;
  soldAt: string;
  customerName: string | null;
  staffName: string | null;
  paymentMethod: string;
  total: string;
  refunded: string;
  items: { id: string; productId: string; productName: string; unit: InventoryUnit; customUnitName: string | null; quantity: string; returnedQuantity: string; unitPrice: string; lineTotal: string }[];
}
export const salesQuerySchema = z.object(page).strict();
export type SalesQuery = z.infer<typeof salesQuerySchema>;
export interface RetailSalePageDto { items: RetailSaleDto[]; hasMore: boolean }

// ---------- Counts ----------

export const saveCountSchema = z
  .object({ note: opt(text(300)), lines: z.array(z.object({ productId: key, countedQuantity: qty0, reason: opt(text(300)) }).strict()).max(500) })
  .strict()
  .refine((v) => new Set(v.lines.map((l) => l.productId)).size === v.lines.length, { path: ["lines"], message: "Each product can appear once" });
export type SaveCountInput = z.infer<typeof saveCountSchema>;
export interface StockCountDto {
  id: string;
  status: "DRAFT" | "SUBMITTED" | "APPROVED" | "CANCELLED";
  note: string | null;
  createdBy: string | null;
  createdAt: string;
  submittedAt: string | null;
  reviewedAt: string | null;
  reviewedBy: string | null;
  differences: number;
  items: { productId: string; productName: string; unit: InventoryUnit; customUnitName: string | null; systemQuantity: string; countedQuantity: string; difference: string; differenceValue: string | null; reason: string | null; applied: boolean }[];
}

// ---------- Branch transfers ----------

export const createBranchTransferSchema = z
  .object({ toSalonId: key, note: opt(text(300)), lines: z.array(z.object({ productId: key, quantity: qty, batchId: opt(key) }).strict()).min(1).max(100) })
  .strict()
  .refine((v) => new Set(v.lines.map((l) => l.productId)).size === v.lines.length, { path: ["lines"], message: "Each product can appear once" });
export type CreateBranchTransferInput = z.infer<typeof createBranchTransferSchema>;
export const receiveBranchTransferSchema = z
  .object({ lines: z.array(z.object({ itemId: key, quantity: qty0, discrepancyReason: opt(text(300)) }).strict()).min(1).max(100), /** Close it although some did not arrive. */ close: z.boolean().default(false) })
  .strict();
export type ReceiveBranchTransferInput = z.infer<typeof receiveBranchTransferSchema>;
export interface BranchTransferDto {
  id: string;
  direction: "OUT" | "IN";
  from: { id: string; name: string };
  to: { id: string; name: string };
  status: "DISPATCHED" | "PARTIALLY_RECEIVED" | "RECEIVED" | "CANCELLED";
  note: string | null;
  dispatchedAt: string;
  closedAt: string | null;
  items: { id: string; productName: string; unit: InventoryUnit; customUnitName: string | null; quantity: string; receivedQuantity: string; discrepancyReason: string | null }[];
}

/** Units and movement kinds in both languages, for the app and the exported files. */
export const INVENTORY_WORDS: Record<string, { en: string; hi: string }> = {
  EACH: { en: "pcs", hi: "नग" }, GRAM: { en: "g", hi: "ग्राम" }, KILOGRAM: { en: "kg", hi: "किलो" }, MILLILITER: { en: "ml", hi: "मिली" }, LITER: { en: "L", hi: "लीटर" },
  PACK: { en: "packs", hi: "पैक" }, BOX: { en: "boxes", hi: "डिब्बे" }, BOTTLE: { en: "bottles", hi: "बोतलें" }, TUBE: { en: "tubes", hi: "ट्यूब" }, KIT: { en: "kits", hi: "किट" }, OTHER: { en: "units", hi: "इकाई" },
  OPENING: { en: "Opening stock", hi: "शुरुआती स्टॉक" }, PURCHASE: { en: "Purchase", hi: "ख़रीद" }, CONSUMPTION: { en: "Used", hi: "इस्तेमाल" }, SALE: { en: "Sold", hi: "बिक्री" }, CUSTOMER_RETURN: { en: "Customer return", hi: "ग्राहक की वापसी" },
  ADJUSTMENT: { en: "Correction", hi: "सुधार" }, RETURN: { en: "Returned to supplier", hi: "सप्लायर को वापस" }, DAMAGE: { en: "Damaged", hi: "टूटा-फूटा" }, EXPIRY: { en: "Expired", hi: "एक्सपायर" }, WASTAGE: { en: "Wasted", hi: "बर्बाद" }, LOST: { en: "Lost", hi: "गुम" },
  TRANSFER_OUT: { en: "Sent out", hi: "भेजा" }, TRANSFER_IN: { en: "Received in", hi: "मिला" }, TRANSFER_SHORT: { en: "Missing in transfer", hi: "ट्रांसफ़र में कम" }, COUNT: { en: "Stock count", hi: "स्टॉक गिनती" },
};
export const inventoryWord = (code: string, lang: "en" | "hi" = "en"): string => INVENTORY_WORDS[code]?.[lang] ?? code;

// ---------- Replenishment, capacity, reports ----------

export interface ServiceCapacityDto { serviceId: string; serviceName: string; /** Null when a recipe line has no usual product or cannot be converted. */ possible: number | null; limitedBy: string | null; bookedNext14Days: number }
export interface ReplenishmentDto { items: PurchaseSuggestionDto[]; capacity: ServiceCapacityDto[] }

export const INVENTORY_REPORT_KEYS = ["valuation", "purchases", "consumption", "retail", "services", "turnover", "fast-movers", "losses", "employees", "suppliers", "branches", "reconciliation"] as const;
export type InventoryReportKey = (typeof INVENTORY_REPORT_KEYS)[number];
export const inventoryReportQuerySchema = z.object({ salonId: key.optional(), from: day.optional(), to: day.optional() }).strict();
export type InventoryReportQuery = z.infer<typeof inventoryReportQuerySchema>;
export const inventoryExportQuerySchema = z.object({ salonId: key.optional(), from: day.optional(), to: day.optional(), format: z.enum(["xlsx", "pdf"]), language: z.enum(["en", "hi"]).default("en") }).strict();
export type InventoryExportQuery = z.infer<typeof inventoryExportQuerySchema>;
export interface ReportColumn { key: string; label: string; labelHi: string; /** code: a unit or movement kind, worded with inventoryWord(). */ type: "text" | "number" | "money" | "percent" | "date" | "code" }
export interface InventoryTableReportDto {
  key: InventoryReportKey;
  from: string;
  to: string;
  currency: string | null;
  columns: ReportColumn[];
  rows: Record<string, string | number | null>[];
  totals: Record<string, string | number | null> | null;
  /** Machine codes for what the figures leave out; the app words them. */
  notes: ("UNKNOWN_COST" | "INSUFFICIENT_DATA" | "NO_SERVICE_PRICE" | "CURRENT_STOCK" | "MARKETPLACE_INCLUDED")[];
}
