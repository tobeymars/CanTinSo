import { Module } from '@nestjs/common';
import { ProductCatalogController } from './product-catalog.controller';
import { ProductCatalogService } from './product-catalog.service';
import { SupplyController } from './supply.controller';
import { SupplyService } from './supply.service';
import { IngredientPublicTraceService } from './ingredient-public-trace.service';
import { SupplyFinanceService } from './supply-finance.service';
import { SupplierDocumentsService } from './supplier-documents.service';
import { SupplierDocumentsController } from './supplier-documents.controller';
import { SupplyFinanceController } from './supply-finance.controller';
import { StockVoucherService } from './stock-voucher.service';
import { SupplyPlanService } from './supply-plan.service';
@Module({controllers:[SupplyController,SupplyFinanceController,SupplierDocumentsController,ProductCatalogController],providers:[ProductCatalogService,IngredientPublicTraceService,SupplyService,SupplyFinanceService,SupplierDocumentsService,StockVoucherService,SupplyPlanService]})
export class SupplyModule {}
