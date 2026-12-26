-- Unified inventory, part 1 of 2: new enum values only. PostgreSQL cannot use a newly added enum
-- value in the transaction that added it, so everything that uses them is in the next migration.
ALTER TYPE "InventoryUnit" ADD VALUE IF NOT EXISTS 'BOTTLE';
ALTER TYPE "InventoryUnit" ADD VALUE IF NOT EXISTS 'TUBE';
ALTER TYPE "InventoryUnit" ADD VALUE IF NOT EXISTS 'KIT';
ALTER TYPE "InventoryMovementKind" ADD VALUE IF NOT EXISTS 'SALE';
ALTER TYPE "InventoryMovementKind" ADD VALUE IF NOT EXISTS 'CUSTOMER_RETURN';
ALTER TYPE "InventoryMovementKind" ADD VALUE IF NOT EXISTS 'LOST';
ALTER TYPE "StockUsage" ADD VALUE IF NOT EXISTS 'BOTH';
