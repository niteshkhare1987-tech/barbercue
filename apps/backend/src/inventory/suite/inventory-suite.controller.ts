import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseEnumPipe,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
  Query,
  Res,
  StreamableFile,
  UploadedFile,
  UseInterceptors,
  Headers,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import {
  INVENTORY_PATHS,
  INVENTORY_REPORT_KEYS,
  INVENTORY_SUITE_PATHS as P,
  Role,
  activityQuerySchema,
  approvalDecisionSchema,
  createBranchTransferSchema,
  createPurchaseSchema,
  createRetailSaleSchema,
  duplicatesQuerySchema,
  inventoryExportQuerySchema,
  inventoryProductDetailsSchema,
  inventoryReportQuerySchema,
  inventoryScopeSchema,
  purchaseListQuerySchema,
  quickAddProductSchema,
  receiveBranchTransferSchema,
  receivePurchaseSchema,
  retailReturnSchema,
  returnPurchaseSchema,
  salesQuerySchema,
  saveCountSchema,
  setUnknownCostSchema,
  stockActionSchema,
  stockListQuerySchema,
  supplierPaymentSchema,
  updateBatchSchema,
  updateSupplierSchema,
  type ActivityQuery,
  type ApprovalDecisionInput,
  type AuthenticatedUser,
  type CreateBranchTransferInput,
  type CreateRetailSaleInput,
  type DuplicatesQuery,
  type InventoryExportQuery,
  type InventoryProductDetailsInput,
  type InventoryReportKey,
  type InventoryReportQuery,
  type InventoryScope,
  type ParsedPurchaseInput,
  type PurchaseListQuery,
  type QuickAddProductInput,
  type ReceiveBranchTransferInput,
  type ReceivePurchaseInput,
  type RetailReturnInput,
  type ReturnPurchaseInput,
  type SalesQuery,
  type SaveCountInput,
  type SetUnknownCostInput,
  type StockActionInput,
  type StockListQuery,
  type SupplierPaymentInput,
  type UpdateBatchInput,
  type UpdateSupplierInput,
} from '@barbercue/shared';
import { CurrentUser } from '../../auth/decorators/current-user.decorator';
import { Roles } from '../../auth/decorators/roles.decorator';
import { ZodValidationPipe } from '../../common/pipes/zod-validation.pipe';
import { InventoryOperationsService } from './inventory-operations.service';
import { InventoryOverviewService } from './inventory-overview.service';
import { InventoryPlanningService } from './inventory-planning.service';
import { InventoryProductsService } from './inventory-products.service';
import { InventoryPurchasesService } from './inventory-purchases.service';
import { InventoryReportsService } from './inventory-reports.service';

const ROOT = `dashboard/salons/:salonId/${INVENTORY_PATHS.root}`;
const oneFile = (field: string, megabytes: number) =>
  FileInterceptor(field, {
    storage: memoryStorage(),
    limits: { fileSize: megabytes * 1024 * 1024, files: 1, fields: 5 },
  });
const Key = () => Headers('idempotency-key');
const REPORT = Object.fromEntries(INVENTORY_REPORT_KEYS.map((k) => [k, k]));

function send(
  res: Response,
  f: { body: Buffer; mimeType: string; fileName: string },
): StreamableFile {
  res.set({
    'Content-Type': f.mimeType,
    'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(f.fileName)}`,
    'X-Content-Type-Options': 'nosniff',
    'Cache-Control': 'private, no-store',
  });
  return new StreamableFile(f.body);
}

/**
 * The unified inventory. SALON_STAFF is let through to the service, which admits only managers of
 * that salon's roster; a barber gets the same refusal as a stranger.
 */
@Controller()
@Roles(Role.SALON_OWNER, Role.PLATFORM_ADMIN, Role.CO_FOUNDER, Role.SALON_STAFF)
export class InventorySuiteController {
  constructor(
    private readonly overviews: InventoryOverviewService,
    private readonly products: InventoryProductsService,
    private readonly purchases: InventoryPurchasesService,
    private readonly operations: InventoryOperationsService,
    private readonly planning: InventoryPlanningService,
    private readonly reports: InventoryReportsService,
  ) {}

  // ---------- Across branches ----------

  @Get(`${P.all}/${P.branches}`)
  branches(@CurrentUser() u: AuthenticatedUser) {
    return this.overviews.branches(u.id);
  }

  @Get(`${P.all}/${P.overview}`)
  overview(
    @CurrentUser() u: AuthenticatedUser,
    @Query(new ZodValidationPipe(inventoryScopeSchema)) q: InventoryScope,
  ) {
    return this.overviews.overview(u.id, q.salonId);
  }

  @Get(`${P.all}/${P.stock}`)
  stock(
    @CurrentUser() u: AuthenticatedUser,
    @Query(new ZodValidationPipe(stockListQuerySchema)) q: StockListQuery,
  ) {
    return this.overviews.stock(u.id, q);
  }

  @Get(`${P.all}/${P.activity}`)
  activity(
    @CurrentUser() u: AuthenticatedUser,
    @Query(new ZodValidationPipe(activityQuerySchema)) q: ActivityQuery,
  ) {
    return this.overviews.activity(u.id, q);
  }

  @Get(`${P.all}/${P.reports}/:key`)
  report(
    @CurrentUser() u: AuthenticatedUser,
    @Param('key', new ParseEnumPipe(REPORT)) key: InventoryReportKey,
    @Query(new ZodValidationPipe(inventoryReportQuerySchema))
    q: InventoryReportQuery,
  ) {
    return this.reports.report(u.id, key, q);
  }

  @Get(`${P.all}/${P.reports}/:key/${P.export}`)
  async exportReport(
    @CurrentUser() u: AuthenticatedUser,
    @Param('key', new ParseEnumPipe(REPORT)) key: InventoryReportKey,
    @Query(new ZodValidationPipe(inventoryExportQuerySchema))
    q: InventoryExportQuery,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(res, await this.reports.export(u.id, key, q));
  }

  // ---------- Products ----------

  @Get(`${ROOT}/${INVENTORY_PATHS.products}/:productId/${P.detail}`)
  detail(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
  ) {
    return this.overviews.detail(u.id, salonId, productId);
  }

  @Patch(`${ROOT}/${INVENTORY_PATHS.products}/:productId/${P.detail}`)
  updateDetails(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body(new ZodValidationPipe(inventoryProductDetailsSchema))
    body: InventoryProductDetailsInput,
  ) {
    return this.products.updateDetails(u.id, salonId, productId, body);
  }

  @Put(`${ROOT}/${INVENTORY_PATHS.products}/:productId/${P.cost}`)
  setCost(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Body(new ZodValidationPipe(setUnknownCostSchema))
    body: SetUnknownCostInput,
  ) {
    return this.products.setUnknownCost(u.id, salonId, productId, body);
  }

  @Patch(`${ROOT}/${P.batches}/:batchId`)
  updateBatch(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('batchId', ParseUUIDPipe) batchId: string,
    @Body(new ZodValidationPipe(updateBatchSchema)) body: UpdateBatchInput,
  ) {
    return this.products.updateBatch(u.id, salonId, batchId, body);
  }

  @Get(`${ROOT}/${P.duplicates}`)
  duplicates(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Query(new ZodValidationPipe(duplicatesQuerySchema)) q: DuplicatesQuery,
  ) {
    return this.products.duplicates(u.id, salonId, q);
  }

  @Post(`${ROOT}/${P.quickAdd}`)
  quickAdd(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(quickAddProductSchema))
    body: QuickAddProductInput,
  ) {
    return this.products.quickAdd(u.id, salonId, key, body);
  }

  @Post(`${ROOT}/${P.importPreview}`)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(oneFile('file', 5))
  importPreview(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.products.importPreview(u.id, salonId, file);
  }

  @Post(`${ROOT}/${P.importCommit}`)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(oneFile('file', 5))
  importCommit(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
    @Body('fileHash') fileHash: unknown,
  ) {
    return this.products.importCommit(
      u.id,
      salonId,
      file,
      typeof fileHash === 'string' ? fileHash : undefined,
    );
  }

  @Post(`${ROOT}/${P.invoiceDraft}`)
  @HttpCode(HttpStatus.OK)
  @UseInterceptors(oneFile('file', 10))
  invoiceDraft(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.products.invoiceDraft(u.id, salonId, file);
  }

  @Post(`${ROOT}/${INVENTORY_PATHS.products}/:productId/${P.stockActions}`)
  stockAction(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('productId', ParseUUIDPipe) productId: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(stockActionSchema)) body: StockActionInput,
  ) {
    return this.products.stockAction(u.id, salonId, productId, key, body);
  }

  @Get(`${ROOT}/${P.approvals}`)
  approvals(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
  ) {
    return this.products.approvals(u.id, salonId);
  }

  @Post(`${ROOT}/${P.approvals}/:id/${P.decision}`)
  @HttpCode(HttpStatus.OK)
  decide(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(approvalDecisionSchema))
    body: ApprovalDecisionInput,
  ) {
    return this.products.decide(u.id, salonId, id, body);
  }

  @Get(`${ROOT}/${P.replenishment}`)
  replenishment(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
  ) {
    return this.planning.replenishment(u.id, salonId);
  }

  // ---------- Purchases and suppliers ----------

  @Get(`${ROOT}/${P.purchases}`)
  listPurchases(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Query(new ZodValidationPipe(purchaseListQuerySchema)) q: PurchaseListQuery,
  ) {
    return this.purchases.list(u.id, salonId, q);
  }

  @Get(`${ROOT}/${P.purchases}/:id`)
  getPurchase(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.purchases.get(u.id, salonId, id);
  }

  @Post(`${ROOT}/${P.purchases}`)
  createPurchase(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(createPurchaseSchema))
    body: ParsedPurchaseInput,
  ) {
    return this.purchases.create(u.id, salonId, key, body);
  }

  @Put(`${ROOT}/${P.purchases}/:id`)
  updatePurchase(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(createPurchaseSchema))
    body: ParsedPurchaseInput,
  ) {
    return this.purchases.updateDraft(u.id, salonId, id, body);
  }

  @Post(`${ROOT}/${P.purchases}/:id/${P.order}`)
  @HttpCode(HttpStatus.OK)
  order(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.purchases.setStatus(u.id, salonId, id, 'ORDERED');
  }

  @Post(`${ROOT}/${P.purchases}/:id/${P.cancel}`)
  @HttpCode(HttpStatus.OK)
  cancelPurchase(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.purchases.setStatus(u.id, salonId, id, 'CANCELLED');
  }

  @Post(`${ROOT}/${P.purchases}/:id/${P.receive}`)
  receive(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(receivePurchaseSchema))
    body: ReceivePurchaseInput,
  ) {
    return this.purchases.receive(u.id, salonId, id, key, body);
  }

  @Post(`${ROOT}/${P.purchases}/:id/${P.returns}`)
  returnPurchase(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(returnPurchaseSchema))
    body: ReturnPurchaseInput,
  ) {
    return this.purchases.returnGoods(u.id, salonId, id, key, body);
  }

  @Post(`${ROOT}/${P.purchases}/:id/${P.payments}`)
  pay(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(supplierPaymentSchema))
    body: SupplierPaymentInput,
  ) {
    return this.purchases.pay(u.id, salonId, id, key, body);
  }

  @Post(`${ROOT}/${P.purchases}/:id/${P.attachments}`)
  @UseInterceptors(oneFile('file', 10))
  attach(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.purchases.attach(u.id, salonId, id, file);
  }

  @Get(`${ROOT}/${P.purchases}/:id/${P.attachments}/:attachmentId`)
  async attachment(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Param('attachmentId', ParseUUIDPipe) attachmentId: string,
    @Res({ passthrough: true }) res: Response,
  ) {
    return send(
      res,
      await this.purchases.attachment(u.id, salonId, id, attachmentId),
    );
  }

  @Get(`${ROOT}/${INVENTORY_PATHS.suppliers}/:supplierId/${P.summary}`)
  supplier(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('supplierId', ParseUUIDPipe) supplierId: string,
  ) {
    return this.purchases.supplierSummary(u.id, salonId, supplierId);
  }

  @Patch(`${ROOT}/${INVENTORY_PATHS.suppliers}/:supplierId`)
  updateSupplier(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('supplierId', ParseUUIDPipe) supplierId: string,
    @Body(new ZodValidationPipe(updateSupplierSchema))
    body: UpdateSupplierInput,
  ) {
    return this.purchases.updateSupplier(u.id, salonId, supplierId, body);
  }

  // ---------- Counter sales ----------

  @Get(`${ROOT}/${P.retailSales}`)
  listSales(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Query(new ZodValidationPipe(salesQuerySchema)) q: SalesQuery,
  ) {
    return this.operations.listSales(u.id, salonId, q);
  }

  @Post(`${ROOT}/${P.retailSales}`)
  sell(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(createRetailSaleSchema))
    body: CreateRetailSaleInput,
  ) {
    return this.operations.sell(u.id, salonId, key, body);
  }

  @Post(`${ROOT}/${P.retailSales}/:id/${P.returns}`)
  returnSale(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(retailReturnSchema)) body: RetailReturnInput,
  ) {
    return this.operations.returnSale(u.id, salonId, id, key, body);
  }

  // ---------- Counts ----------

  @Get(`${ROOT}/${P.counts}`)
  counts(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
  ) {
    return this.operations.listCounts(u.id, salonId);
  }

  @Get(`${ROOT}/${P.counts}/:id`)
  count(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.operations.getCount(u.id, salonId, id);
  }

  @Post(`${ROOT}/${P.counts}`)
  createCount(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(saveCountSchema)) body: SaveCountInput,
  ) {
    return this.operations.createCount(u.id, salonId, key, body);
  }

  @Put(`${ROOT}/${P.counts}/:id`)
  saveCount(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Body(new ZodValidationPipe(saveCountSchema)) body: SaveCountInput,
  ) {
    return this.operations.saveCount(u.id, salonId, id, body);
  }

  @Post(`${ROOT}/${P.counts}/:id/${P.submit}`)
  @HttpCode(HttpStatus.OK)
  submitCount(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.operations.submitCount(u.id, salonId, id);
  }

  @Post(`${ROOT}/${P.counts}/:id/${P.approve}`)
  @HttpCode(HttpStatus.OK)
  approveCount(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.operations.approveCount(u.id, salonId, id);
  }

  @Post(`${ROOT}/${P.counts}/:id/${P.cancel}`)
  @HttpCode(HttpStatus.OK)
  cancelCount(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.operations.cancelCount(u.id, salonId, id);
  }

  // ---------- Branch transfers ----------

  @Get(`${ROOT}/${P.branchTransfers}`)
  transfers(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
  ) {
    return this.operations.listTransfers(u.id, salonId);
  }

  @Post(`${ROOT}/${P.branchTransfers}`)
  dispatch(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(createBranchTransferSchema))
    body: CreateBranchTransferInput,
  ) {
    return this.operations.dispatch(u.id, salonId, key, body);
  }

  @Post(`${ROOT}/${P.branchTransfers}/:id/${P.receive}`)
  @HttpCode(HttpStatus.OK)
  receiveTransfer(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
    @Key() key: string | undefined,
    @Body(new ZodValidationPipe(receiveBranchTransferSchema))
    body: ReceiveBranchTransferInput,
  ) {
    return this.operations.receiveTransfer(u.id, salonId, id, key, body);
  }

  @Post(`${ROOT}/${P.branchTransfers}/:id/${P.cancel}`)
  @HttpCode(HttpStatus.OK)
  cancelTransfer(
    @CurrentUser() u: AuthenticatedUser,
    @Param('salonId', ParseUUIDPipe) salonId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.operations.cancelTransfer(u.id, salonId, id);
  }
}
