import { Module } from '@nestjs/common';
import { NotificationsModule } from '../notifications/notifications.module';
import { AssignmentReleaseModule } from '../queue/assignment-release.module';
import { StorageModule } from '../storage/storage.module';
import { AdminInventoryController } from './admin-inventory.controller';
import { AdminInventoryService } from './admin-inventory.service';
import { InventoryForecastController } from './inventory-forecast.controller';
import { InventoryForecastService } from './inventory-forecast.service';
import { InventoryController } from './inventory.controller';
import { InventoryService } from './inventory.service';
import { OpenBeautyFactsClient } from './open-beauty-facts.client';
import { ProductCatalogController } from './product-catalog.controller';
import { ProductCatalogService } from './product-catalog.service';
import { ServiceUsageController } from './service-usage.controller';
import { ServiceUsageService } from './service-usage.service';
import { InventoryOperationsService } from './suite/inventory-operations.service';
import { InventoryOverviewService } from './suite/inventory-overview.service';
import { InventoryPlanningService } from './suite/inventory-planning.service';
import { InventoryProductsService } from './suite/inventory-products.service';
import { InventoryPurchasesService } from './suite/inventory-purchases.service';
import { InventoryReportsService } from './suite/inventory-reports.service';
import { InventorySuiteController } from './suite/inventory-suite.controller';
import { InvoiceOcrService } from './suite/ocr.service';
import {
  InventoryUploadController,
  OwnerCatalogController,
} from './upload/inventory-upload.controller';
import { InventoryUploadService } from './upload/inventory-upload.service';
import { OwnerCatalogService } from './upload/owner-catalog.service';

@Module({
  // AssignmentReleaseModule provides the shared ServiceCompletedHook (Phase 2 auto-deduction).
  imports: [StorageModule, AssignmentReleaseModule, NotificationsModule],
  controllers: [
    // First: its fixed paths must win over the older :productId routes.
    InventorySuiteController,
    InventoryController,
    ProductCatalogController,
    AdminInventoryController,
    ServiceUsageController,
    InventoryForecastController,
    InventoryUploadController,
    OwnerCatalogController,
  ],
  providers: [
    InventoryService,
    ProductCatalogService,
    AdminInventoryService,
    OpenBeautyFactsClient,
    ServiceUsageService,
    InventoryForecastService,
    InventoryUploadService,
    OwnerCatalogService,
    InventoryOverviewService,
    InventoryPlanningService,
    InventoryProductsService,
    InventoryPurchasesService,
    InventoryOperationsService,
    InventoryReportsService,
    InvoiceOcrService,
  ],
})
export class InventoryModule {}
