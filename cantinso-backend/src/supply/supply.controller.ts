import { Body, Controller, Delete, Get, Param, Patch, Post, Put, Query, UseGuards } from '@nestjs/common';
import { JwtAuthGuard } from '../auth/jwt-auth.guard';
import { RolesGuard } from '../common/roles.guard';
import { Roles } from '../common/roles.decorator';
import { AuthUser, CurrentUser } from '../common/current-user.decorator';
import { SupplyService } from './supply.service';
import { IngredientPublicTraceService } from './ingredient-public-trace.service';
import { StockVoucherService } from './stock-voucher.service';
import { SupplyPlanService } from './supply-plan.service';

@Controller('supply')
@UseGuards(JwtAuthGuard,RolesGuard)
@Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN','SCHOOL_ADMIN','UBND_ADMIN','PARENT')
export class SupplyController {
  constructor(private readonly service:SupplyService,private readonly vouchers:StockVoucherService,private readonly plans:SupplyPlanService,private readonly publicTrace:IngredientPublicTraceService){}
  @Get('ingredient-trace')
  ingredientTrace(@CurrentUser() user:AuthUser,@Query('lotCode') lotCode:string,@Query('ingredientName') ingredientName:string){return this.publicTrace.find(user,lotCode,ingredientName);}
  @Get(':kitchenId/ingredient-week')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  ingredientWeek(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Query('week') week:string){
    return this.plans.week(user,kitchenId,week);
  }
  @Get(':kitchenId/approved-plans')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  approvedPlans(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){return this.plans.list(user,kitchenId);}
  @Get(':kitchenId/approved-plans/:revisionId/requirements')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  planRequirements(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('revisionId') revisionId:string){return this.plans.detail(user,kitchenId,revisionId);}
  @Post(':kitchenId/vouchers/:voucherId/returns')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  returnIssue(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('voucherId') voucherId:string,@Body() body:unknown){return this.service.returnIssue(user,kitchenId,voucherId,body);}
  @Get(':kitchenId/report-vouchers')
  @Roles('CENTRAL_KITCHEN')
  reportVouchers(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Query('from') from:string,@Query('to') to:string){
    return this.vouchers.report(user,kitchenId,from,to);
  }
    @Get(':kitchenId/vouchers') vouchersList(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){return this.vouchers.list(user,kitchenId);}
  @Get(':kitchenId/vouchers/:voucherId/evidences/:evidenceId') voucherEvidence(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('voucherId') voucherId:string,@Param('evidenceId') evidenceId:string){return this.vouchers.evidence(user,kitchenId,voucherId,evidenceId);}
  @Get('kitchens') kitchens(@CurrentUser() user:AuthUser){return this.service.kitchens(user);}
  @Get(':kitchenId/schools') schools(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){return this.service.schools(user,kitchenId);}
  @Get(':kitchenId/recipe-ingredients')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  recipeIngredients(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){
    return this.service.recipeIngredientIds(user,kitchenId);
  }
  @Get(':kitchenId/ingredients') ingredients(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){return this.service.ingredients(user,kitchenId);}
  @Put(':kitchenId/ingredients/:ingredientId/default-price')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  saveMaterialPrice(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('ingredientId') ingredientId:string,@Body() body:unknown){
    return this.service.saveMaterialPrice(user,kitchenId,ingredientId,body);
  }
  @Get(':kitchenId/ingredients/next-code')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  nextMaterialCode(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){return this.service.previewMaterialCode(user,kitchenId);}
  @Post(':kitchenId/ingredients')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  createMaterial(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Body() body:unknown){return this.service.createMaterial(user,kitchenId,body);}
  @Get(':kitchenId/suppliers') suppliers(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){return this.service.suppliers(user,kitchenId);}
  @Post(':kitchenId/suppliers')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  createSupplier(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Body() body:unknown){return this.service.saveSupplier(user,kitchenId,body);}
  @Post(':kitchenId/suppliers/import')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  bulkImport(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Body() body:unknown){
    return this.service.importSuppliers(user,kitchenId,body);
  }
  @Patch(':kitchenId/suppliers/:supplierId')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  updateSupplier(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('supplierId') supplierId:string,@Body() body:unknown){return this.service.saveSupplier(user,kitchenId,body,supplierId);}
  @Patch(':kitchenId/suppliers/:supplierId/status')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  supplierStatus(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('supplierId') supplierId:string,@Body() body:{status?:string}){
    return this.service.supplierStatus(user,kitchenId,supplierId,body?.status);
  }
  @Get(':kitchenId/minimums')
  minimums(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){
    return this.service.minimums(user,kitchenId);
  }
  @Put(':kitchenId/minimums/:ingredientId')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  setMinimum(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('ingredientId') ingredientId:string,@Body() body:unknown){
    return this.service.setMinimum(user,kitchenId,ingredientId,body);
  }
  @Get(':kitchenId/lots') lots(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){return this.service.lots(user,kitchenId);}
  @Post(':kitchenId/receipts')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  receipt(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Body() body:unknown){return this.service.receipt(user,kitchenId,body);}
  @Post(':kitchenId/lots/:lotId/issues')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  issue(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('lotId') lotId:string,@Body() body:unknown){return this.service.issue(user,kitchenId,lotId,body);}
  @Get(':kitchenId/disposals')
  disposals(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){
    return this.service.disposalList(user,kitchenId);
  }
  @Post(':kitchenId/lots/:lotId/disposals')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  createDisposal(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('lotId') lotId:string,@Body() body:unknown){
    return this.service.createDisposal(user,kitchenId,lotId,body);
  }
  @Post(':kitchenId/disposals/:disposalId/attachments')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  addDisposalEvidence(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('disposalId') disposalId:string,@Body() body:unknown){
    return this.service.addDisposalEvidence(user,kitchenId,disposalId,body);
  }
  @Get(':kitchenId/disposals/:disposalId/attachments/:fileId')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN','SCHOOL_ADMIN','UBND_ADMIN')
  getDisposalEvidence(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('disposalId') disposalId:string,@Param('fileId') fileId:string){
    return this.service.getDisposalEvidence(user,kitchenId,disposalId,fileId);
  }
  @Delete(':kitchenId/disposals/:disposalId/attachments/:fileId')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  removeDisposalEvidence(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('disposalId') disposalId:string,@Param('fileId') fileId:string){
    return this.service.removeDisposalEvidence(user,kitchenId,disposalId,fileId);
  }
  @Post(':kitchenId/disposals/:disposalId/complete')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  completeDisposal(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('disposalId') disposalId:string){
    return this.service.completeDisposal(user,kitchenId,disposalId);
  }
  @Patch(':kitchenId/lots/:lotId/status')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  lotStatus(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('lotId') lotId:string,@Body() body:unknown){
    return this.service.lotStatus(user,kitchenId,lotId,body);
  }
  @Patch(':kitchenId/lots/:lotId/location')
  @Roles('CENTRAL_KITCHEN','SCHOOL_KITCHEN')
  moveLot(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string,@Param('lotId') lotId:string,@Body() body:unknown){
    return this.service.moveLot(user,kitchenId,lotId,body);
  }
  @Get(':kitchenId/movements')
  movements(@CurrentUser() user:AuthUser,@Param('kitchenId') kitchenId:string){return this.service.movements(user,kitchenId);}
}
