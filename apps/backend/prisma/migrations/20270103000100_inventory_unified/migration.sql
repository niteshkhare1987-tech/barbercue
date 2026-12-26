-- Unified inventory, part 2 of 2. Additive: no product, stock figure or ledger row is changed or removed.
-- Two cost columns only gain decimals (12.50 becomes 12.5000). Rules and backfills are at the end.
DROP TRIGGER "inventory_products_stock_write_guard" ON "inventory_products";

CREATE TYPE "InventoryPurchaseStatus" AS ENUM ('DRAFT', 'ORDERED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');

CREATE TYPE "InventoryCountStatus" AS ENUM ('DRAFT', 'SUBMITTED', 'APPROVED', 'CANCELLED');

CREATE TYPE "InventoryApprovalStatus" AS ENUM ('PENDING', 'APPROVED', 'REJECTED');

CREATE TYPE "InventoryTransferStatus" AS ENUM ('DISPATCHED', 'PARTIALLY_RECEIVED', 'RECEIVED', 'CANCELLED');

DROP INDEX "service_product_rules_serviceId_inventoryCategoryId_key";

ALTER TABLE "inventory_movements" ADD COLUMN     "batchId" TEXT,
ADD COLUMN     "costUnknown" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "manufacturedOn" DATE,
ADD COLUMN     "reversesMovementId" TEXT,
ADD COLUMN     "sourceId" TEXT,
ADD COLUMN     "sourceType" VARCHAR(30),
ALTER COLUMN "unitCost" SET DATA TYPE DECIMAL(14,4),
ALTER COLUMN "averageUnitCostAfter" SET DATA TYPE DECIMAL(14,4);

ALTER TABLE "inventory_products" ADD COLUMN     "brand" VARCHAR(120),
ADD COLUMN     "costUnknown" BOOLEAN NOT NULL DEFAULT false,
ADD COLUMN     "customUnitName" VARCHAR(30),
ADD COLUMN     "discountPercent" DECIMAL(5,2),
ADD COLUMN     "gstRatePercent" DECIMAL(5,2),
ADD COLUMN     "hsnCode" VARCHAR(8),
ADD COLUMN     "imageUrl" VARCHAR(600),
ADD COLUMN     "mrp" DECIMAL(12,2),
ADD COLUMN     "purchaseUnitName" VARCHAR(30),
ADD COLUMN     "reorderQuantity" DECIMAL(12,3),
ADD COLUMN     "shelfLifeAfterOpeningDays" INTEGER,
ADD COLUMN     "unitsPerPurchaseUnit" DECIMAL(12,3),
ALTER COLUMN "averageUnitCost" SET DATA TYPE DECIMAL(14,4);

ALTER TABLE "inventory_suppliers" ADD COLUMN     "address" VARCHAR(300),
ADD COLUMN     "gstin" VARCHAR(15);

ALTER TABLE "service_usages" ADD COLUMN     "recipeVersionId" TEXT,
ADD COLUMN     "stockRestored" BOOLEAN;

CREATE TABLE "inventory_batches" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "sourceMovementId" TEXT,
    "batchNumber" VARCHAR(60),
    "manufacturedOn" DATE,
    "expiryDate" DATE,
    "openedOn" DATE,
    "useBy" DATE,
    "unitCost" DECIMAL(14,4),
    "receivedQuantity" DECIMAL(12,3) NOT NULL,
    "remaining" DECIMAL(12,3) NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_batches_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_batch_allocations" (
    "id" TEXT NOT NULL,
    "movementId" TEXT NOT NULL,
    "batchId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "restored" DECIMAL(12,3) NOT NULL DEFAULT 0,

    CONSTRAINT "inventory_batch_allocations_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_purchases" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "supplierId" TEXT,
    "number" INTEGER NOT NULL,
    "status" "InventoryPurchaseStatus" NOT NULL DEFAULT 'DRAFT',
    "invoiceNumber" VARCHAR(60),
    "invoiceDate" DATE,
    "expectedOn" DATE,
    "dueOn" DATE,
    "gstInCost" BOOLEAN NOT NULL DEFAULT true,
    "discountAmount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "otherCharges" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "subtotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "gstAmount" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "total" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "notes" VARCHAR(500),
    "actorUserId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "orderedAt" TIMESTAMPTZ(6),
    "cancelledAt" TIMESTAMPTZ(6),
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_purchases_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_purchase_items" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "purchaseUnitName" VARCHAR(30),
    "purchaseQuantity" DECIMAL(12,3) NOT NULL,
    "unitsPerPurchaseUnit" DECIMAL(12,3) NOT NULL DEFAULT 1,
    "quantity" DECIMAL(12,3) NOT NULL,
    "purchaseUnitPrice" DECIMAL(12,2),
    "gstRatePercent" DECIMAL(5,2) NOT NULL DEFAULT 0,
    "lineDiscount" DECIMAL(12,2) NOT NULL DEFAULT 0,
    "lineTotal" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(14,4),
    "receivedQuantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "returnedQuantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "batchNumber" VARCHAR(60),
    "manufacturedOn" DATE,
    "expiryDate" DATE,
    "sortOrder" INTEGER NOT NULL DEFAULT 0,

    CONSTRAINT "inventory_purchase_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_purchase_receipts" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "note" VARCHAR(300),
    "actorUserId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "receivedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_purchase_receipts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_purchase_returns" (
    "id" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "creditAmount" DECIMAL(14,2) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "returnedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_purchase_returns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_supplier_payments" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "supplierId" TEXT,
    "purchaseId" TEXT NOT NULL,
    "amount" DECIMAL(14,2) NOT NULL,
    "method" VARCHAR(20) NOT NULL,
    "reference" VARCHAR(120),
    "paidOn" DATE NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_supplier_payments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_attachments" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "purchaseId" TEXT NOT NULL,
    "storageKey" VARCHAR(300) NOT NULL,
    "fileName" VARCHAR(160) NOT NULL,
    "mimeType" VARCHAR(60) NOT NULL,
    "sizeBytes" INTEGER NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_attachments_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_retail_sales" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "number" INTEGER NOT NULL,
    "queueEntryId" TEXT,
    "staffId" TEXT,
    "customerName" VARCHAR(120),
    "paymentMethod" VARCHAR(20) NOT NULL,
    "total" DECIMAL(14,2) NOT NULL,
    "note" VARCHAR(300),
    "actorUserId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "soldAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_retail_sales_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_retail_sale_items" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "quantity" DECIMAL(12,3) NOT NULL,
    "unitPrice" DECIMAL(12,2) NOT NULL,
    "lineTotal" DECIMAL(14,2) NOT NULL,
    "unitCost" DECIMAL(14,4),
    "returnedQuantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "movementId" TEXT NOT NULL,

    CONSTRAINT "inventory_retail_sale_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_retail_returns" (
    "id" TEXT NOT NULL,
    "saleId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "lines" JSONB NOT NULL,
    "refundAmount" DECIMAL(14,2) NOT NULL,
    "restockedCost" DECIMAL(14,2) NOT NULL DEFAULT 0,
    "reason" VARCHAR(300) NOT NULL,
    "actorUserId" TEXT NOT NULL,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "returnedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_retail_returns_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_counts" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "status" "InventoryCountStatus" NOT NULL DEFAULT 'DRAFT',
    "note" VARCHAR(300),
    "createdByUserId" TEXT NOT NULL,
    "submittedAt" TIMESTAMPTZ(6),
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMPTZ(6),
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updatedAt" TIMESTAMPTZ(6) NOT NULL,

    CONSTRAINT "inventory_counts_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_count_items" (
    "id" TEXT NOT NULL,
    "countId" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "systemQuantity" DECIMAL(12,3) NOT NULL,
    "countedQuantity" DECIMAL(12,3) NOT NULL,
    "reason" VARCHAR(300),
    "movementId" TEXT,

    CONSTRAINT "inventory_count_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_approvals" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "kind" "InventoryMovementKind" NOT NULL,
    "quantityDelta" DECIMAL(12,3) NOT NULL,
    "reason" VARCHAR(300) NOT NULL,
    "batchId" TEXT,
    "status" "InventoryApprovalStatus" NOT NULL DEFAULT 'PENDING',
    "requestedByUserId" TEXT NOT NULL,
    "reviewedByUserId" TEXT,
    "reviewedAt" TIMESTAMPTZ(6),
    "reviewNote" VARCHAR(300),
    "movementId" TEXT,
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "inventory_approvals_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_transfers" (
    "id" TEXT NOT NULL,
    "fromSalonId" TEXT NOT NULL,
    "toSalonId" TEXT NOT NULL,
    "status" "InventoryTransferStatus" NOT NULL DEFAULT 'DISPATCHED',
    "note" VARCHAR(300),
    "dispatchedBy" TEXT NOT NULL,
    "dispatchedAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "closedBy" TEXT,
    "closedAt" TIMESTAMPTZ(6),
    "idempotencyKey" VARCHAR(128) NOT NULL,
    "requestHash" VARCHAR(64) NOT NULL,

    CONSTRAINT "inventory_transfers_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "inventory_transfer_items" (
    "id" TEXT NOT NULL,
    "transferId" TEXT NOT NULL,
    "fromSalonId" TEXT NOT NULL,
    "productId" TEXT NOT NULL,
    "toProductId" TEXT,
    "quantity" DECIMAL(12,3) NOT NULL,
    "receivedQuantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "returnedQuantity" DECIMAL(12,3) NOT NULL DEFAULT 0,
    "unitCost" DECIMAL(14,4),
    "discrepancyReason" VARCHAR(300),
    "outMovementId" TEXT NOT NULL,

    CONSTRAINT "inventory_transfer_items_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "service_recipe_versions" (
    "id" TEXT NOT NULL,
    "salonId" TEXT NOT NULL,
    "serviceId" TEXT NOT NULL,
    "version" INTEGER NOT NULL,
    "lines" JSONB NOT NULL,
    "createdByUserId" TEXT,
    "createdAt" TIMESTAMPTZ(6) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "service_recipe_versions_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "inventory_batches_productId_useBy_idx" ON "inventory_batches"("productId", "useBy");

CREATE INDEX "inventory_batches_salonId_useBy_idx" ON "inventory_batches"("salonId", "useBy");

CREATE INDEX "inventory_batch_allocations_movementId_idx" ON "inventory_batch_allocations"("movementId");

CREATE INDEX "inventory_batch_allocations_batchId_idx" ON "inventory_batch_allocations"("batchId");

CREATE INDEX "inventory_purchases_salonId_status_createdAt_idx" ON "inventory_purchases"("salonId", "status", "createdAt");

CREATE INDEX "inventory_purchases_supplierId_idx" ON "inventory_purchases"("supplierId");

CREATE UNIQUE INDEX "inventory_purchases_salonId_number_key" ON "inventory_purchases"("salonId", "number");

CREATE UNIQUE INDEX "inventory_purchases_salonId_idempotencyKey_key" ON "inventory_purchases"("salonId", "idempotencyKey");

CREATE INDEX "inventory_purchase_items_purchaseId_idx" ON "inventory_purchase_items"("purchaseId");

CREATE INDEX "inventory_purchase_items_productId_idx" ON "inventory_purchase_items"("productId");

CREATE INDEX "inventory_purchase_receipts_purchaseId_idx" ON "inventory_purchase_receipts"("purchaseId");

CREATE UNIQUE INDEX "inventory_purchase_receipts_salonId_idempotencyKey_key" ON "inventory_purchase_receipts"("salonId", "idempotencyKey");

CREATE INDEX "inventory_purchase_returns_purchaseId_idx" ON "inventory_purchase_returns"("purchaseId");

CREATE UNIQUE INDEX "inventory_purchase_returns_salonId_idempotencyKey_key" ON "inventory_purchase_returns"("salonId", "idempotencyKey");

CREATE INDEX "inventory_supplier_payments_purchaseId_idx" ON "inventory_supplier_payments"("purchaseId");

CREATE UNIQUE INDEX "inventory_supplier_payments_salonId_idempotencyKey_key" ON "inventory_supplier_payments"("salonId", "idempotencyKey");

CREATE INDEX "inventory_attachments_purchaseId_idx" ON "inventory_attachments"("purchaseId");

CREATE INDEX "inventory_retail_sales_salonId_soldAt_idx" ON "inventory_retail_sales"("salonId", "soldAt");

CREATE UNIQUE INDEX "inventory_retail_sales_salonId_number_key" ON "inventory_retail_sales"("salonId", "number");

CREATE UNIQUE INDEX "inventory_retail_sales_salonId_idempotencyKey_key" ON "inventory_retail_sales"("salonId", "idempotencyKey");

CREATE UNIQUE INDEX "inventory_retail_sale_items_movementId_key" ON "inventory_retail_sale_items"("movementId");

CREATE INDEX "inventory_retail_sale_items_saleId_idx" ON "inventory_retail_sale_items"("saleId");

CREATE INDEX "inventory_retail_sale_items_productId_idx" ON "inventory_retail_sale_items"("productId");

CREATE INDEX "inventory_retail_returns_salonId_returnedAt_idx" ON "inventory_retail_returns"("salonId", "returnedAt");

CREATE UNIQUE INDEX "inventory_retail_returns_salonId_idempotencyKey_key" ON "inventory_retail_returns"("salonId", "idempotencyKey");

CREATE INDEX "inventory_counts_salonId_status_createdAt_idx" ON "inventory_counts"("salonId", "status", "createdAt");

CREATE UNIQUE INDEX "inventory_counts_salonId_idempotencyKey_key" ON "inventory_counts"("salonId", "idempotencyKey");

CREATE UNIQUE INDEX "inventory_count_items_movementId_key" ON "inventory_count_items"("movementId");

CREATE UNIQUE INDEX "inventory_count_items_countId_productId_key" ON "inventory_count_items"("countId", "productId");

CREATE UNIQUE INDEX "inventory_approvals_movementId_key" ON "inventory_approvals"("movementId");

CREATE INDEX "inventory_approvals_salonId_status_createdAt_idx" ON "inventory_approvals"("salonId", "status", "createdAt");

CREATE UNIQUE INDEX "inventory_approvals_salonId_idempotencyKey_key" ON "inventory_approvals"("salonId", "idempotencyKey");

CREATE INDEX "inventory_transfers_toSalonId_status_idx" ON "inventory_transfers"("toSalonId", "status");

CREATE INDEX "inventory_transfers_fromSalonId_dispatchedAt_idx" ON "inventory_transfers"("fromSalonId", "dispatchedAt");

CREATE UNIQUE INDEX "inventory_transfers_fromSalonId_idempotencyKey_key" ON "inventory_transfers"("fromSalonId", "idempotencyKey");

CREATE UNIQUE INDEX "inventory_transfer_items_outMovementId_key" ON "inventory_transfer_items"("outMovementId");

CREATE INDEX "inventory_transfer_items_transferId_idx" ON "inventory_transfer_items"("transferId");

CREATE INDEX "service_recipe_versions_salonId_idx" ON "service_recipe_versions"("salonId");

CREATE UNIQUE INDEX "service_recipe_versions_serviceId_version_key" ON "service_recipe_versions"("serviceId", "version");

CREATE INDEX "inventory_movements_salonId_sourceType_sourceId_idx" ON "inventory_movements"("salonId", "sourceType", "sourceId");

CREATE UNIQUE INDEX "service_product_rules_serviceId_inventoryCategoryId_default_key" ON "service_product_rules"("serviceId", "inventoryCategoryId", "defaultProductId");

ALTER TABLE "service_usages" ADD CONSTRAINT "service_usages_recipeVersionId_fkey" FOREIGN KEY ("recipeVersionId") REFERENCES "service_recipe_versions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_productId_salonId_fkey" FOREIGN KEY ("productId", "salonId") REFERENCES "inventory_products"("id", "salonId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_batch_allocations" ADD CONSTRAINT "inventory_batch_allocations_movementId_fkey" FOREIGN KEY ("movementId") REFERENCES "inventory_movements"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_batch_allocations" ADD CONSTRAINT "inventory_batch_allocations_batchId_fkey" FOREIGN KEY ("batchId") REFERENCES "inventory_batches"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_purchases" ADD CONSTRAINT "inventory_purchases_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_purchases" ADD CONSTRAINT "inventory_purchases_supplierId_salonId_fkey" FOREIGN KEY ("supplierId", "salonId") REFERENCES "inventory_suppliers"("id", "salonId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_purchase_items" ADD CONSTRAINT "inventory_purchase_items_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "inventory_purchases"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inventory_purchase_items" ADD CONSTRAINT "inventory_purchase_items_productId_salonId_fkey" FOREIGN KEY ("productId", "salonId") REFERENCES "inventory_products"("id", "salonId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_purchase_receipts" ADD CONSTRAINT "inventory_purchase_receipts_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "inventory_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_purchase_returns" ADD CONSTRAINT "inventory_purchase_returns_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "inventory_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_supplier_payments" ADD CONSTRAINT "inventory_supplier_payments_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_supplier_payments" ADD CONSTRAINT "inventory_supplier_payments_supplierId_salonId_fkey" FOREIGN KEY ("supplierId", "salonId") REFERENCES "inventory_suppliers"("id", "salonId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_supplier_payments" ADD CONSTRAINT "inventory_supplier_payments_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "inventory_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_attachments" ADD CONSTRAINT "inventory_attachments_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_attachments" ADD CONSTRAINT "inventory_attachments_purchaseId_fkey" FOREIGN KEY ("purchaseId") REFERENCES "inventory_purchases"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_retail_sales" ADD CONSTRAINT "inventory_retail_sales_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_retail_sale_items" ADD CONSTRAINT "inventory_retail_sale_items_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "inventory_retail_sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_retail_sale_items" ADD CONSTRAINT "inventory_retail_sale_items_productId_salonId_fkey" FOREIGN KEY ("productId", "salonId") REFERENCES "inventory_products"("id", "salonId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_retail_returns" ADD CONSTRAINT "inventory_retail_returns_saleId_fkey" FOREIGN KEY ("saleId") REFERENCES "inventory_retail_sales"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_counts" ADD CONSTRAINT "inventory_counts_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_count_items" ADD CONSTRAINT "inventory_count_items_countId_fkey" FOREIGN KEY ("countId") REFERENCES "inventory_counts"("id") ON DELETE CASCADE ON UPDATE CASCADE;

ALTER TABLE "inventory_count_items" ADD CONSTRAINT "inventory_count_items_productId_salonId_fkey" FOREIGN KEY ("productId", "salonId") REFERENCES "inventory_products"("id", "salonId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_approvals" ADD CONSTRAINT "inventory_approvals_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_approvals" ADD CONSTRAINT "inventory_approvals_productId_salonId_fkey" FOREIGN KEY ("productId", "salonId") REFERENCES "inventory_products"("id", "salonId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_fromSalonId_fkey" FOREIGN KEY ("fromSalonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_toSalonId_fkey" FOREIGN KEY ("toSalonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_transfer_items" ADD CONSTRAINT "inventory_transfer_items_transferId_fkey" FOREIGN KEY ("transferId") REFERENCES "inventory_transfers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "inventory_transfer_items" ADD CONSTRAINT "inventory_transfer_items_productId_fromSalonId_fkey" FOREIGN KEY ("productId", "fromSalonId") REFERENCES "inventory_products"("id", "salonId") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "service_recipe_versions" ADD CONSTRAINT "service_recipe_versions_salonId_fkey" FOREIGN KEY ("salonId") REFERENCES "salons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- ---------- Rules the schema file cannot express ----------

ALTER TABLE "inventory_batches" ADD CONSTRAINT "inventory_batches_remaining_check" CHECK ("remaining" >= 0 AND "receivedQuantity" > 0);
ALTER TABLE "inventory_batch_allocations" ADD CONSTRAINT "inventory_batch_allocations_quantity_check" CHECK ("quantity" <> 0 AND "restored" >= 0 AND "restored" <= abs("quantity"));
ALTER TABLE "inventory_purchase_items" ADD CONSTRAINT "inventory_purchase_items_quantity_check" CHECK (
  "purchaseQuantity" > 0 AND "unitsPerPurchaseUnit" > 0 AND "quantity" > 0
  AND "receivedQuantity" >= 0 AND "receivedQuantity" <= "quantity"
  AND "returnedQuantity" >= 0 AND "returnedQuantity" <= "receivedQuantity");
ALTER TABLE "inventory_supplier_payments" ADD CONSTRAINT "inventory_supplier_payments_amount_check" CHECK ("amount" > 0);
ALTER TABLE "inventory_retail_sale_items" ADD CONSTRAINT "inventory_retail_sale_items_quantity_check" CHECK (
  "quantity" > 0 AND "returnedQuantity" >= 0 AND "returnedQuantity" <= "quantity");
ALTER TABLE "inventory_transfer_items" ADD CONSTRAINT "inventory_transfer_items_quantity_check" CHECK (
  "quantity" > 0 AND "receivedQuantity" >= 0 AND "returnedQuantity" >= 0 AND "receivedQuantity" + "returnedQuantity" <= "quantity");
ALTER TABLE "inventory_transfers" ADD CONSTRAINT "inventory_transfers_branches_check" CHECK ("fromSalonId" <> "toSalonId");
ALTER TABLE "inventory_count_items" ADD CONSTRAINT "inventory_count_items_quantity_check" CHECK ("systemQuantity" >= 0 AND "countedQuantity" >= 0);

-- The guard was tied to the column whose type changed above.
CREATE TRIGGER "inventory_products_stock_write_guard"
  BEFORE UPDATE OF "stockOnHand", "averageUnitCost" ON "inventory_products"
  FOR EACH ROW EXECUTE FUNCTION "fastque_inventory_stock_write_guard"();

ALTER TABLE "inventory_movements" DROP CONSTRAINT "inventory_movements_kind_shape_check";
ALTER TABLE "inventory_movements" ADD CONSTRAINT "inventory_movements_kind_shape_check" CHECK (
  ("costUnknown" = false OR "unitCost" IS NULL)
  AND (
    ("kind" IN ('OPENING', 'PURCHASE') AND "quantityDelta" > 0 AND ("unitCost" IS NOT NULL OR "costUnknown")
      AND ("kind" = 'PURCHASE' OR "supplierId" IS NULL))
    OR ("kind" IN ('CONSUMPTION', 'SALE') AND "quantityDelta" < 0 AND "unitCost" IS NULL AND "supplierId" IS NULL)
    OR ("kind" = 'ADJUSTMENT' AND "unitCost" IS NULL AND "supplierId" IS NULL
      AND length(btrim(COALESCE("reason", ''))) > 0)
    OR ("kind" IN ('DAMAGE', 'EXPIRY', 'WASTAGE', 'LOST') AND "quantityDelta" < 0 AND "unitCost" IS NULL AND "supplierId" IS NULL)
    OR ("kind" = 'RETURN' AND "quantityDelta" < 0 AND "unitCost" IS NULL)
    OR ("kind" = 'CUSTOMER_RETURN' AND "quantityDelta" > 0 AND "unitCost" IS NULL AND "supplierId" IS NULL)
    OR ("kind" = 'TRANSFER_OUT' AND "quantityDelta" < 0 AND "unitCost" IS NULL AND "supplierId" IS NULL
      AND "transferGroupId" IS NOT NULL)
    OR ("kind" = 'TRANSFER_IN' AND "quantityDelta" > 0 AND ("unitCost" IS NOT NULL OR "costUnknown") AND "supplierId" IS NULL
      AND "transferGroupId" IS NOT NULL)
  )
);

-- Same function as 20261031100100, plus: sales, customer returns and lost stock; stock received
-- without a known cost; and average cost kept to four decimals (2 boxes of 6 at Rs 500 is exactly
-- Rs 1,000 again, and a millilitre can cost less than a paisa). Valuation stays weighted average.
CREATE OR REPLACE FUNCTION "fastque_inventory_apply_movement"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_stock DECIMAL(12,3);
  v_average_cost DECIMAL(14,4);
  v_unknown BOOLEAN;
  v_new_stock DECIMAL(12,3);
  v_new_average_cost DECIMAL(14,4);
  v_new_unknown BOOLEAN;
BEGIN
  IF NEW."quantityDelta" = 0 THEN
    RAISE EXCEPTION 'inventory movement quantity must be nonzero' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" IN ('OPENING', 'PURCHASE', 'TRANSFER_IN')
     AND (NEW."quantityDelta" <= 0 OR (NEW."unitCost" IS NULL AND NOT NEW."costUnknown")) THEN
    RAISE EXCEPTION 'incoming inventory movement requires positive quantity and unit cost'
      USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" IN ('CONSUMPTION', 'SALE', 'DAMAGE', 'EXPIRY', 'WASTAGE', 'LOST', 'TRANSFER_OUT')
     AND (NEW."quantityDelta" >= 0 OR NEW."unitCost" IS NOT NULL OR NEW."supplierId" IS NOT NULL) THEN
    RAISE EXCEPTION 'outgoing movement shape is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" = 'RETURN' AND (NEW."quantityDelta" >= 0 OR NEW."unitCost" IS NOT NULL) THEN
    RAISE EXCEPTION 'return movement shape is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" = 'CUSTOMER_RETURN' AND (NEW."quantityDelta" <= 0 OR NEW."unitCost" IS NOT NULL OR NEW."supplierId" IS NOT NULL) THEN
    RAISE EXCEPTION 'customer return movement shape is invalid' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" IN ('TRANSFER_IN', 'TRANSFER_OUT') AND NEW."transferGroupId" IS NULL THEN
    RAISE EXCEPTION 'shelf transfers require a transfer group' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" = 'ADJUSTMENT' AND (NEW."unitCost" IS NOT NULL OR NEW."supplierId" IS NOT NULL OR length(btrim(COALESCE(NEW."reason", ''))) = 0) THEN
    RAISE EXCEPTION 'adjustment requires a reason and cannot set cost or supplier' USING ERRCODE = 'check_violation';
  END IF;
  IF NEW."kind" = 'OPENING' AND NEW."supplierId" IS NOT NULL THEN
    RAISE EXCEPTION 'opening movement cannot specify a supplier' USING ERRCODE = 'check_violation';
  END IF;

  SELECT "stockOnHand", "averageUnitCost", "costUnknown"
    INTO v_stock, v_average_cost, v_unknown
    FROM "inventory_products"
    WHERE "id" = NEW."productId" AND "salonId" = NEW."salonId"
    FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'inventory product not found in salon' USING ERRCODE = 'foreign_key_violation';
  END IF;
  IF NEW."kind" = 'OPENING' AND (
      v_stock <> 0 OR EXISTS (SELECT 1 FROM "inventory_movements" m WHERE m."productId" = NEW."productId")
    ) THEN
    RAISE EXCEPTION 'opening stock may only be recorded once before any other movement'
      USING ERRCODE = 'check_violation';
  END IF;

  v_new_stock := v_stock + NEW."quantityDelta";
  IF v_new_stock < 0 THEN
    RAISE EXCEPTION 'inventory movement would result in negative stock' USING ERRCODE = 'check_violation';
  END IF;

  v_new_average_cost := v_average_cost;
  v_new_unknown := v_unknown;
  IF NEW."kind" IN ('OPENING', 'PURCHASE', 'TRANSFER_IN') THEN
    IF NEW."costUnknown" THEN
      v_new_unknown := true;
      IF v_stock = 0 THEN v_new_average_cost := 0; END IF;
    ELSIF v_stock = 0 THEN
      v_new_average_cost := NEW."unitCost";
      v_new_unknown := false;
    ELSIF v_unknown AND v_average_cost = 0 THEN
      -- The stock already here has no known cost: do not blend a real price with an invented zero.
      v_new_average_cost := NEW."unitCost";
    ELSE
      v_new_average_cost := round(((v_stock * v_average_cost) + (NEW."quantityDelta" * NEW."unitCost")) / v_new_stock, 4);
    END IF;
  ELSE
    -- What leaves (or comes back) while the cost is unknown is marked so reports can say so.
    NEW."costUnknown" := v_unknown;
  END IF;

  PERFORM set_config('fastque.inventory_movement_write', 'on', true);
  UPDATE "inventory_products"
    SET "stockOnHand" = v_new_stock,
        "averageUnitCost" = v_new_average_cost,
        "costUnknown" = v_new_unknown,
        "updatedAt" = CURRENT_TIMESTAMP
    WHERE "id" = NEW."productId" AND "salonId" = NEW."salonId";
  PERFORM set_config('fastque.inventory_movement_write', 'off', true);

  NEW."stockAfter" := v_new_stock;
  NEW."averageUnitCostAfter" := v_new_average_cost;
  RETURN NEW;
END;
$$;

-- The shop's own calendar day, which decides when a batch has expired.
CREATE FUNCTION "fastque_inventory_today"(p_salon TEXT) RETURNS date
LANGUAGE sql STABLE AS $$
  SELECT (now() AT TIME ZONE COALESCE((SELECT NULLIF("timezone", '') FROM "salons" WHERE "id" = p_salon), 'Asia/Kolkata'))::date
$$;

-- A batch must be used by its printed expiry or, once opened, within the product's shelf life after
-- opening - whichever comes first.
CREATE FUNCTION "fastque_inventory_batch_use_by"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE v_days INTEGER;
BEGIN
  IF NEW."openedOn" IS NOT NULL THEN
    SELECT "shelfLifeAfterOpeningDays" INTO v_days FROM "inventory_products" WHERE "id" = NEW."productId";
  END IF;
  NEW."useBy" := LEAST(NEW."expiryDate", NEW."openedOn" + v_days);
  RETURN NEW;
END;
$$;
CREATE TRIGGER "inventory_batches_use_by"
  BEFORE INSERT OR UPDATE ON "inventory_batches"
  FOR EACH ROW EXECUTE FUNCTION "fastque_inventory_batch_use_by"();

-- Keeps batches in step with every ledger entry, whoever writes it. First expiry, first out;
-- services, sales and transfers may never take expired stock.
CREATE FUNCTION "fastque_inventory_track_batches"() RETURNS trigger
LANGUAGE plpgsql AS $$
DECLARE
  v_today date := "fastque_inventory_today"(NEW."salonId");
  v_left DECIMAL(12,3);
  v_take DECIMAL(12,3);
  v_batch TEXT;
  v_usable_only BOOLEAN := NEW."kind" IN ('CONSUMPTION', 'SALE', 'TRANSFER_OUT');
  v_unexpired_first BOOLEAN := NEW."kind" = 'ADJUSTMENT' AND NEW."idempotencyKey" LIKE 'shop-sale:%';
  r RECORD;
BEGIN
  IF NEW."quantityDelta" > 0 THEN
    v_left := NEW."quantityDelta";
    -- Undoing an entry: back into the batches it came from.
    IF NEW."reversesMovementId" IS NOT NULL THEN
      FOR r IN
        SELECT a."id", a."batchId", -a."quantity" - a."restored" AS "open"
        FROM "inventory_batch_allocations" a JOIN "inventory_batches" b ON b."id" = a."batchId"
        WHERE a."movementId" = NEW."reversesMovementId" AND a."quantity" < 0 AND b."productId" = NEW."productId"
        ORDER BY b."useBy" DESC NULLS FIRST, b."receivedAt" DESC, b."id" FOR UPDATE OF a
      LOOP
        v_take := LEAST(v_left, r."open");
        CONTINUE WHEN v_take <= 0;
        UPDATE "inventory_batches" SET "remaining" = "remaining" + v_take WHERE "id" = r."batchId";
        UPDATE "inventory_batch_allocations" SET "restored" = "restored" + v_take WHERE "id" = r."id";
        INSERT INTO "inventory_batch_allocations" ("id", "movementId", "batchId", "quantity")
          VALUES (gen_random_uuid()::text, NEW."id", r."batchId", v_take);
        v_left := v_left - v_take;
      END LOOP;
    -- Arriving from another shelf or branch: the same batch details travel with it.
    ELSIF NEW."kind" = 'TRANSFER_IN' THEN
      FOR r IN
        SELECT a."id", -a."quantity" - a."restored" AS "open", b."batchNumber", b."manufacturedOn", b."expiryDate", b."openedOn", b."unitCost"
        FROM "inventory_movements" o
        JOIN "inventory_batch_allocations" a ON a."movementId" = o."id" AND a."quantity" < 0
        JOIN "inventory_batches" b ON b."id" = a."batchId"
        WHERE o."transferGroupId" = NEW."transferGroupId" AND o."kind" = 'TRANSFER_OUT'
        ORDER BY b."useBy" ASC NULLS LAST, b."receivedAt", b."id" FOR UPDATE OF a
      LOOP
        v_take := LEAST(v_left, r."open");
        CONTINUE WHEN v_take <= 0;
        v_batch := gen_random_uuid()::text;
        INSERT INTO "inventory_batches" ("id", "salonId", "productId", "sourceMovementId", "batchNumber", "manufacturedOn", "expiryDate", "openedOn", "unitCost", "receivedQuantity", "remaining", "receivedAt")
          VALUES (v_batch, NEW."salonId", NEW."productId", NEW."id", r."batchNumber", r."manufacturedOn", r."expiryDate", r."openedOn", COALESCE(r."unitCost", NEW."unitCost"), v_take, v_take, NEW."recordedAt");
        UPDATE "inventory_batch_allocations" SET "restored" = "restored" + v_take WHERE "id" = r."id";
        INSERT INTO "inventory_batch_allocations" ("id", "movementId", "batchId", "quantity")
          VALUES (gen_random_uuid()::text, NEW."id", v_batch, v_take);
        v_left := v_left - v_take;
      END LOOP;
    END IF;
    IF v_left > 0 AND NEW."batchId" IS NOT NULL THEN
      UPDATE "inventory_batches" SET "remaining" = "remaining" + v_left
        WHERE "id" = NEW."batchId" AND "productId" = NEW."productId";
      IF NOT FOUND THEN RAISE EXCEPTION 'inventory batch not found for product' USING ERRCODE = 'foreign_key_violation'; END IF;
      INSERT INTO "inventory_batch_allocations" ("id", "movementId", "batchId", "quantity")
        VALUES (gen_random_uuid()::text, NEW."id", NEW."batchId", v_left);
      v_left := 0;
    END IF;
    IF v_left > 0 THEN
      v_batch := gen_random_uuid()::text;
      INSERT INTO "inventory_batches" ("id", "salonId", "productId", "sourceMovementId", "batchNumber", "manufacturedOn", "expiryDate", "unitCost", "receivedQuantity", "remaining", "receivedAt")
        VALUES (v_batch, NEW."salonId", NEW."productId", NEW."id", NEW."batchNumber", NEW."manufacturedOn", NEW."expiryDate", NEW."unitCost", v_left, v_left, NEW."recordedAt");
      INSERT INTO "inventory_batch_allocations" ("id", "movementId", "batchId", "quantity")
        VALUES (gen_random_uuid()::text, NEW."id", v_batch, v_left);
    END IF;
    RETURN NULL;
  END IF;

  v_left := -NEW."quantityDelta";
  FOR r IN
    SELECT b."id", b."remaining" FROM "inventory_batches" b
    WHERE b."productId" = NEW."productId" AND b."remaining" > 0
      AND (NEW."batchId" IS NULL OR b."id" = NEW."batchId")
      AND (NOT v_usable_only OR b."useBy" IS NULL OR b."useBy" >= v_today)
    ORDER BY (v_unexpired_first AND b."useBy" IS NOT NULL AND b."useBy" < v_today),
      b."useBy" ASC NULLS LAST, b."receivedAt", b."id"
    FOR UPDATE
  LOOP
    EXIT WHEN v_left <= 0;
    v_take := LEAST(v_left, r."remaining");
    UPDATE "inventory_batches" SET "remaining" = "remaining" - v_take WHERE "id" = r."id";
    INSERT INTO "inventory_batch_allocations" ("id", "movementId", "batchId", "quantity")
      VALUES (gen_random_uuid()::text, NEW."id", r."id", -v_take);
    v_left := v_left - v_take;
  END LOOP;
  IF v_left > 0 THEN
    RAISE EXCEPTION 'not enough usable stock in the inventory batches' USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

-- ---------- Existing stock becomes batches ----------
-- Stock on hand is assumed to be the newest deliveries (the same assumption the expiry estimates
-- have always used). No product or ledger row is changed.
INSERT INTO "inventory_batches" ("id", "salonId", "productId", "sourceMovementId", "batchNumber", "expiryDate", "unitCost", "receivedQuantity", "remaining", "receivedAt")
SELECT gen_random_uuid()::text, x."salonId", x."productId", x."id", x."batchNumber", x."expiryDate", x."unitCost", x."quantityDelta",
  LEAST(x."quantityDelta", x."stockOnHand" - x."newer"), x."recordedAt"
FROM (
  SELECT m.*, p."stockOnHand",
    COALESCE(SUM(m."quantityDelta") OVER (PARTITION BY m."productId" ORDER BY m."recordedAt" DESC, m."id" DESC ROWS BETWEEN UNBOUNDED PRECEDING AND 1 PRECEDING), 0) AS "newer"
  FROM "inventory_movements" m JOIN "inventory_products" p ON p."id" = m."productId"
  WHERE m."kind" IN ('OPENING', 'PURCHASE', 'TRANSFER_IN') AND p."stockOnHand" > 0
) x
WHERE x."stockOnHand" - x."newer" > 0;

-- Stock that came from corrections rather than deliveries.
INSERT INTO "inventory_batches" ("id", "salonId", "productId", "receivedQuantity", "remaining", "receivedAt")
SELECT gen_random_uuid()::text, p."salonId", p."id", p."stockOnHand" - COALESCE(b."total", 0), p."stockOnHand" - COALESCE(b."total", 0), p."createdAt"
FROM "inventory_products" p
LEFT JOIN (SELECT "productId", SUM("remaining") AS "total" FROM "inventory_batches" GROUP BY 1) b ON b."productId" = p."id"
WHERE p."stockOnHand" - COALESCE(b."total", 0) > 0;

CREATE TRIGGER "inventory_movements_track_batches"
  AFTER INSERT ON "inventory_movements"
  FOR EACH ROW EXECUTE FUNCTION "fastque_inventory_track_batches"();

-- ---------- Today's recipes become version 1 ----------
-- Services completed before now keep no version: which recipe they used was never recorded.
INSERT INTO "service_recipe_versions" ("id", "salonId", "serviceId", "version", "lines")
SELECT gen_random_uuid()::text, r."salonId", r."serviceId", 1,
  jsonb_agg(jsonb_build_object('inventoryCategoryId', r."inventoryCategoryId", 'categoryName', c."name", 'quantity', r."quantity"::text,
    'unit', r."unit"::text, 'defaultProductId', r."defaultProductId", 'defaultProductName', p."name", 'autoDeduct', r."autoDeduct") ORDER BY r."sortOrder", r."createdAt")
FROM "service_product_rules" r
JOIN "inventory_categories" c ON c."id" = r."inventoryCategoryId"
LEFT JOIN "inventory_products" p ON p."id" = r."defaultProductId"
GROUP BY r."salonId", r."serviceId";
