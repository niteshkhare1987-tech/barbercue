import type { InvoiceDraftDto, StockStatusFilter, VoiceDraft } from '@barbercue/shared';

/** What a scan, a photo or speech found, waiting for a person to check it on the Add product page. */
export interface AddDraft {
  barcode?: string;
  globalProductId?: string;
  name?: string;
  brand?: string | null;
  imageUrl?: string | null;
  mrp?: string | null;
  hsnCode?: string | null;
  gstRatePercent?: string | null;
  contentSize?: string | null;
  contentUnit?: string | null;
  /** Where the filled-in details came from, shown above the form. */
  source?: 'catalog' | 'outside' | 'unknown-barcode' | 'voice' | 'invoice';
  voice?: VoiceDraft;
}
/** Every inventory page behind Overview, Products and Activity. One stack route shows them all. */
export type InventoryPageParams = { salonId?: string } & (
  | { page: 'product'; productId: string }
  | { page: 'add'; draft?: AddDraft }
  | { page: 'scan' }
  | { page: 'catalog'; barcode?: string }
  | { page: 'invoice'; draft?: InvoiceDraftDto }
  | { page: 'import' }
  | { page: 'purchases'; filter?: 'OPEN' | 'UNPAID' }
  | { page: 'purchase'; purchaseId: string }
  | { page: 'purchase-new'; lines?: { productId: string; quantity: string }[]; supplierId?: string | null; draft?: InvoiceDraftDto; direct?: boolean }
  | { page: 'suppliers' }
  | { page: 'supplier'; supplierId: string }
  | { page: 'sales' }
  | { page: 'counts' }
  | { page: 'count'; countId?: string; productId?: string }
  | { page: 'losses' }
  | { page: 'transfers' }
  | { page: 'transfer-new'; productId?: string }
  | { page: 'approvals' }
  | { page: 'categories' }
  | { page: 'recipes' }
  | { page: 'usage' }
  | { page: 'predictions' }
  | { page: 'reports' }
  | { page: 'charts' }
  | { page: 'settings' }
);
export type OwnerInventoryParams = { lowStock?: true; tab?: 'overview' | 'products' | 'activity'; status?: StockStatusFilter; salonId?: string; /** Opened from a manager's own tab, which has no shop page behind it. */ staff?: true } | undefined;
