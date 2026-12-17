import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';
import { Prisma } from '@prisma/client';
import { randomBytes } from 'node:crypto';
import { canonicalQuantity } from './quantity-units';
import { validateStockEvidence, validateStockInspection } from './stock-voucher-policy';
import { uuid, str } from './supply-input-policy';
import { warehouseCodeOrGenerate } from './warehouse-code';
import { parseDisposalEvidence } from './disposal-evidence-policy';
import { assertWarehouseAccess, isWarehouseOperator } from './warehouse-access-policy';
import { listSuppliers, saveSupplier, importSuppliers, supplierStatus } from './supplier-registry';
import { listStockMinimums, saveStockMinimum, listInventoryLots } from './inventory-query';
import { createDisposalTransaction, completeDisposalTransaction } from './disposal-transactions';

@Injectable()
export class SupplyService {
  constructor(private readonly prisma:PrismaService) {}
  async permitted(user:AuthUser, kitchenId:string, write=false) {
    if (!uuid(kitchenId)) throw new BadRequestException('Mã bếp không hợp lệ.');
    const kitchen=await this.prisma.kitchen.findUnique({where:{id:kitchenId},select:{id:true,name:true,type:true,schoolId:true,wardId:true,isActive:true}});
    if (!kitchen || !kitchen.isActive) throw new NotFoundException('Không tìm thấy bếp hoạt động.');
    assertWarehouseAccess(user,kitchen,write);
    return kitchen;
  }
  async kitchens(user:AuthUser) {
    if (isWarehouseOperator(user)) {
      if (!user.kitchenId) return [];
      return this.prisma.kitchen.findMany({where:{id:user.kitchenId,isActive:true},select:{id:true,name:true,type:true}});
    }
    if (user.role==='SCHOOL_ADMIN' && user.schoolId) return this.prisma.kitchen.findMany({
      where:{isActive:true,type:'SCHOOL',schoolId:user.schoolId},
      select:{id:true,name:true,type:true},
    });
    if (user.role==='UBND_ADMIN' && user.wardId) return this.prisma.kitchen.findMany({
      where:{isActive:true,wardId:user.wardId},select:{id:true,name:true,type:true}});
    return [];
  }
  async schools(user:AuthUser,kitchenId:string) {
    const kitchen=await this.permitted(user,kitchenId);
    const assigned=await this.prisma.kitchenSchoolAssignment.findMany({
      where:{kitchenId,isActive:true,OR:[{endsAt:null},{endsAt:{gte:new Date()}}]},
      include:{school:{select:{id:true,name:true}}},
      orderBy:{createdAt:'desc'},
    });
    const rows=assigned.map(item=>item.school);
    if(kitchen.schoolId&&!rows.some(item=>item.id===kitchen.schoolId)){
      const school=await this.prisma.school.findUnique({where:{id:kitchen.schoolId},select:{id:true,name:true}});
      if(school)rows.push(school);
    }
    return rows.filter((item,index)=>rows.findIndex(x=>x.id===item.id)===index);
  }
  async ingredients(user:AuthUser,kitchenId:string) {
    await this.permitted(user,kitchenId);
    const items=await this.prisma.ingredient.findMany({select:{id:true,code:true,name:true,unit:true,category:true},orderBy:{name:'asc'},take:1000});
    const prices=await this.prisma.kitchenMaterialPrice.findMany({where:{kitchenId},select:{ingredientId:true,unitPrice:true}});
    const byId=new Map(prices.map(price=>[price.ingredientId,price.unitPrice.toString()]));
    return items.map(item=>({...item,defaultUnitPrice:byId.get(item.id)??null}));
  }
  // Distinct recipe ingredients for this kitchen, including legacy shared dishes.
  // The receiving form uses the IDs only for catalog filtering; the user
  // decides which materials and quantities to put on the actual receipt.
  async recipeIngredientIds(user:AuthUser,kitchenId:string) {
    await this.permitted(user,kitchenId);
    const rows=await this.prisma.dishIngredient.findMany({
      where:{dishVersion:{dish:{OR:[{kitchenId},{kitchenId:null}]}}},
      select:{ingredientId:true},
      distinct:['ingredientId'],
    });
    return {ingredientIds:rows.map(row=>row.ingredientId)};
  }
  async saveMaterialPrice(user:AuthUser,kitchenId:string,ingredientId:string,body:unknown) {
    await this.permitted(user,kitchenId,true);
    if(!uuid(ingredientId))throw new BadRequestException('Mã nguyên vật liệu không hợp lệ.');
    if(!body||typeof body!=='object'||Array.isArray(body))throw new BadRequestException('Dữ liệu giá không hợp lệ.');
    const raw=(body as Record<string,unknown>).unitPrice;
    if(typeof raw!=='string'&&typeof raw!=='number')throw new BadRequestException('Đơn giá phải là số.');
    const value=String(raw).trim();
    if(!/^(?:[0-9]{1,12})(?:\.[0-9]{1,6})?$/.test(value)||Number(value)<=0)
      throw new BadRequestException('Đơn giá phải lớn hơn 0, tối đa 6 chữ số thập phân.');
    const ingredient=await this.prisma.ingredient.findUnique({where:{id:ingredientId},select:{id:true}});
    if(!ingredient)throw new NotFoundException('Không tìm thấy nguyên vật liệu.');
    const result=await this.prisma.kitchenMaterialPrice.upsert({
      where:{kitchenId_ingredientId:{kitchenId,ingredientId}},
      create:{kitchenId,ingredientId,unitPrice:new Prisma.Decimal(value)},
      update:{unitPrice:new Prisma.Decimal(value)},
      select:{ingredientId:true,unitPrice:true},
    });
    return {ingredientId:result.ingredientId,defaultUnitPrice:result.unitPrice.toString()};
  }
  private newMaterialCode():string {
    return 'NVL-'+randomBytes(8).toString('hex').toUpperCase();
  }
  async previewMaterialCode(user:AuthUser,kitchenId:string) {
    await this.permitted(user,kitchenId,true);
    return {code:this.newMaterialCode()};
  }
  async createMaterial(user:AuthUser,kitchenId:string,body:unknown) {
    await this.permitted(user,kitchenId,true);
    if(!body || typeof body!=='object' || Array.isArray(body))throw new BadRequestException('Dữ liệu nguyên vật liệu không hợp lệ.');
    const input=body as Record<string,unknown>;
    const suppliedCode=typeof input.code==='string'?input.code.trim().toUpperCase():'';
    const generated=!suppliedCode;
    let code=suppliedCode||this.newMaterialCode();
    const name=typeof input.name==='string'?input.name.trim():'';
    const unit=typeof input.unit==='string'?input.unit.trim().toLowerCase():'';
    const category=typeof input.category==='string'?input.category.trim():'';
    if(!/^[A-Z0-9_-]{2,40}$/.test(code))throw new BadRequestException('Mã gồm 2–40 ký tự chữ in hoa, số, gạch ngang hoặc gạch dưới.');
    if(name.length<2||name.length>160)throw new BadRequestException('Tên nguyên vật liệu phải có 2–160 ký tự.');
    if(!['mg','g','dag','hg','kg','yến','tạ','tấn','ml','cl','dl','l','lít'].includes(unit))throw new BadRequestException('Đơn vị kho không được hỗ trợ.');
    if(!['Gia vị','Dầu ăn','Nước chấm','Phụ liệu thực phẩm','Nguyên liệu thực phẩm','Khác'].includes(category))throw new BadRequestException('Chọn nhóm nguyên vật liệu hợp lệ.');
    const duplicateName=await this.prisma.ingredient.findFirst({where:{name:{equals:name,mode:'insensitive'}},select:{id:true}});
    if(duplicateName)throw new ConflictException('Tên nguyên vật liệu đã tồn tại trong danh mục.');
    for(let attempt=0;attempt<4;attempt++){
      try{
        return await this.prisma.ingredient.create({data:{code,name,unit,category},select:{id:true,code:true,name:true,unit:true,category:true}});
      }catch(error){
        if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002'){
          if(generated){code=this.newMaterialCode();continue;}
          throw new ConflictException('Mã nguyên vật liệu đã tồn tại. Hãy mở lại biểu mẫu để lấy mã mới.');
        }
        throw error;
      }
    }
    throw new ConflictException('Chưa tạo được mã nguyên vật liệu duy nhất. Vui lòng thử lại.');
  }
  async suppliers(user:AuthUser,kitchenId:string) {
    await this.permitted(user,kitchenId);
    return listSuppliers(this.prisma,kitchenId);
  }
  async saveSupplier(user:AuthUser,kitchenId:string,input:any,id?:string) {
    await this.permitted(user,kitchenId,true);
    return saveSupplier(this.prisma,kitchenId,input,id);
  }
  async importSuppliers(user:AuthUser,kitchenId:string,input:unknown) {
    await this.permitted(user,kitchenId,true);
    return importSuppliers(this.prisma,kitchenId,input);
  }
  async supplierStatus(user:AuthUser,kitchenId:string,id:string,status:unknown) {
    await this.permitted(user,kitchenId,true);
    return supplierStatus(this.prisma,kitchenId,id,status);
  }
  async minimums(user:AuthUser,kitchenId:string){
    await this.permitted(user,kitchenId);
    return listStockMinimums(this.prisma,kitchenId);
  }
  async setMinimum(user:AuthUser,kitchenId:string,ingredientId:string,body:any){
    await this.permitted(user,kitchenId,true);
    return saveStockMinimum(this.prisma,kitchenId,ingredientId,body,user.sub);
  }
  async lots(user:AuthUser,kitchenId:string) {
    await this.permitted(user,kitchenId);
    return listInventoryLots(this.prisma,kitchenId);
  }
  async receipt(user:AuthUser,kitchenId:string,input:any) {
    // The old one-line endpoint cannot record purchase documents and inspection
    // atomically. Do not allow it to bypass the evidence-backed purchase receipt.
    await this.permitted(user,kitchenId,true);
    throw new BadRequestException('Hãy dùng Phiếu nhập nhiều dòng có kiểm nhận, hình ảnh và chứng từ. Không được nhập lô trực tiếp.');
  }
  async issue(user:AuthUser,kitchenId:string,lotId:string,input:any){
    await this.permitted(user,kitchenId,true);
    if(!uuid(lotId)) throw new BadRequestException('Mã lô không hợp lệ.');
    const reason=str(input?.note,'Lý do xuất kho',500);
    const voucherNumber=str(warehouseCodeOrGenerate(input?.voucherNumber,'issue'),'Số phiếu xuất',60);
    const inspection=validateStockInspection({...input?.inspection,documentNumber:input?.inspection?.documentNumber||voucherNumber},'ISSUE');
    const evidences=validateStockEvidence(input?.evidences,'ISSUE');
    if(inspection.documentNumber && inspection.documentNumber!==voucherNumber)
      throw new BadRequestException('Số phiếu xuất phải trùng số chứng từ trong biên bản kiểm xuất.');
    const schoolId=input?.schoolId;
    const serviceDate=input?.serviceDate;
    const mealType=input?.mealType;
    if(!uuid(schoolId) || typeof serviceDate!=='string' || !/^\d{4}-\d{2}-\d{2}$/.test(serviceDate) || !['BREAKFAST','LUNCH','DINNER','SNACK'].includes(mealType))
      throw new BadRequestException('Cần xác định trường, ngày và bữa sử dụng lô.');
    const day=new Date(serviceDate+'T00:00:00.000Z');
    const dayEnd=new Date(serviceDate+'T23:59:59.999Z');
    if(Number.isNaN(day.valueOf())||day.toISOString().slice(0,10)!==serviceDate)throw new BadRequestException('Ngày bữa không hợp lệ.');
    const kitchen=await this.prisma.kitchen.findUnique({where:{id:kitchenId},select:{schoolId:true}});
    const assigned=kitchen?.schoolId===schoolId || !!(await this.prisma.kitchenSchoolAssignment.findFirst({
      where:{kitchenId,schoolId,isActive:true,startsAt:{lte:dayEnd},OR:[{endsAt:null},{endsAt:{gte:day}}]},
      select:{id:true},
    }));
    if(!assigned)throw new ForbiddenException('Trường không thuộc bếp phục vụ tại ngày được chọn.');
    let issuedForPlan:{revisionId:string;dishVersionIds:string[];ingredientId:string}|null=null;
    if(input?.mealPlanRevisionId!==undefined && input?.mealPlanRevisionId!==''){
      if(!uuid(input.mealPlanRevisionId))throw new BadRequestException('Mã phiên bản thực đơn không hợp lệ.');
      const revision=await this.prisma.mealPlanRevision.findFirst({
        where:{id:input.mealPlanRevisionId,status:'APPROVED',
          mealPlan:{kitchenId,schoolId,serviceDate:day,mealType}},
        select:{id:true,items:{where:{isDefault:true},select:{
          dishVersionId:true,dishVersion:{select:{ingredients:{select:{ingredientId:true}}}},
        }}},
      });
      if(!revision)throw new ForbiddenException('Phiếu xuất phải gắn với đúng phiên bản thực đơn đã duyệt của trường, ngày và bữa.');
      const latestApproved=await this.prisma.mealPlanRevision.findFirst({
        where:{mealPlan:{kitchenId,schoolId,serviceDate:day,mealType},status:'APPROVED'},
        orderBy:{revisionNo:'desc'},select:{id:true},
      });
      if(latestApproved?.id!==revision.id)
        throw new ConflictException('Có phiên bản thực đơn được duyệt mới hơn. Hãy làm mới dự trù trước khi xuất kho.');
      const selected=revision.items.filter(item=>item.dishVersion.ingredients.some(line=>line.ingredientId===input.ingredientId));
      if(!uuid(input.ingredientId)||!selected.length)
        throw new BadRequestException('Nguyên liệu không nằm trong các món mặc định của thực đơn đã duyệt.');
      issuedForPlan={revisionId:revision.id,ingredientId:input.ingredientId,dishVersionIds:selected.map(item=>item.dishVersionId)};
    }
    try{return await this.prisma.$transaction(async tx=>{
      const supervision=await tx.supervisionMeal.findFirst({
        where:{schoolId,serviceDate:day,mealType},
        select:{checks:true},
      });
      const checks=supervision?.checks;
      const receipt=checks && typeof checks==='object' && !Array.isArray(checks)
        ? (checks as Record<string,any>).ingredient_receipt : null;
      if(receipt?.inventoryPosted===true)
        throw new ConflictException('Nguyên liệu của bữa này đã được ghi giảm tại Kiểm thực bước 1. Không được xuất kho thủ công thêm lần nữa.');
      const lot=await tx.inventoryLot.findFirst({where:{id:lotId,kitchenId},select:{id:true,ingredientId:true,remainingQty:true,status:true,expiryDate:true,unit:true}});
      if(!lot) throw new NotFoundException('Không tìm thấy lô thuộc bếp.');
      if(issuedForPlan && lot.ingredientId!==issuedForPlan.ingredientId)
        throw new BadRequestException('Lô xuất không trùng nguyên liệu dự trù trong thực đơn đã duyệt.');
      if(lot.status!=='AVAILABLE' || (lot.expiryDate && lot.expiryDate.getTime()<Date.now()-86400000) || (lot.expiryDate && lot.expiryDate.getTime()<day.getTime())) throw new ConflictException('Lô đã hết hạn tại ngày sử dụng hoặc không đủ điều kiện xuất.');
      const entered=canonicalQuantity(input?.quantity,input?.unit,lot.unit);
      const quantity=entered.quantity;
      const current=Number(lot.remainingQty);
      if(current<quantity) throw new ConflictException('Không đủ số lượng tồn.');
      const changed=await tx.inventoryLot.updateMany({where:{id:lotId,kitchenId,status:'AVAILABLE',remainingQty:{gte:quantity}},data:{remainingQty:{decrement:quantity},...(current===quantity?{status:'DEPLETED' as const}:{})}});
      if(changed.count!==1) throw new ConflictException('Tồn kho đã thay đổi; vui lòng tải lại.');
      const voucher=await tx.stockVoucher.create({data:{
        kitchenId,number:voucherNumber,kind:'ISSUE',lotId,schoolId,serviceDate:day,mealType,
        quantity,unit:lot.unit,inspection:{...inspection,...(issuedForPlan?{approvedPlan:issuedForPlan}: {})},postedById:user.sub,
      }});
      await tx.stockVoucherEvidence.createMany({data:evidences.map(file=>({
        voucherId:voucher.id,category:file.category,filename:file.filename,mimeType:file.mimeType,
        size:file.size,sha256:file.sha256,data:Uint8Array.from(file.data),uploadedById:user.sub,
      }))});
      await tx.traceEvent.create({data:{lotId,eventType:'ISSUED',actorId:user.sub,description:reason,metadata:{
        kind:'ISSUE',voucherId:voucher.id,voucherNumber,quantity,unit:lot.unit,
        enteredQuantity:entered.enteredQuantity,enteredUnit:entered.enteredUnit,schoolId,serviceDate,mealType,
        beforeQty:current,afterQty:Math.round((current-quantity)*1000)/1000,
        ...(issuedForPlan?{approvedPlan:issuedForPlan}:{}),
      }}});
      return {lotId,quantity,remainingQty:current-quantity,voucherId:voucher.id};
    });
    }catch(error){
      if(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002')
        throw new ConflictException('Số phiếu xuất đã tồn tại. Không được ghi trừ kho lần hai.');
      throw error;
    }
  }
  async returnIssue(user:AuthUser,kitchenId:string,sourceVoucherId:string,input:any){
    await this.permitted(user,kitchenId,true);
    if(!uuid(sourceVoucherId))throw new BadRequestException('Phiếu xuất gốc không hợp lệ.');
    const number=str(warehouseCodeOrGenerate(input?.voucherNumber,'return'),'Số phiếu nhập hoàn',60);
    const reason=str(input?.reason,'Lý do nhập hoàn',500);
    if(reason.length<10)throw new BadRequestException('Lý do nhập hoàn tối thiểu 10 ký tự.');
    if(input?.unusedAndSafe!==true)
      throw new BadRequestException('Chỉ nhập hoàn nguyên liệu chưa chế biến và còn đủ điều kiện bảo quản, sử dụng.');
    const inspection=validateStockInspection({...input?.inspection,documentNumber:input?.inspection?.documentNumber||number},'RETURN');
    if(inspection.documentNumber && inspection.documentNumber!==number)
      throw new BadRequestException('Số chứng từ nhập hoàn không khớp mã phiếu.');
    const evidences=validateStockEvidence(input?.evidences,'RETURN');
    try{return await this.prisma.$transaction(async tx=>{
      const source=await tx.stockVoucher.findFirst({
        where:{id:sourceVoucherId,kitchenId,kind:'ISSUE',status:'POSTED'},
        select:{id:true,lotId:true,schoolId:true,serviceDate:true,mealType:true,quantity:true,unit:true},
      });
      if(!source || !source.lotId || !source.quantity || !source.unit)
        throw new NotFoundException('Không thấy phiếu xuất gốc thuộc bếp.');
      const lot=await tx.inventoryLot.findFirst({
        where:{id:source.lotId,kitchenId},select:{id:true,remainingQty:true,quantity:true,status:true,expiryDate:true,unit:true},
      });
      if(!lot || !['AVAILABLE','DEPLETED'].includes(lot.status) ||
        (lot.expiryDate && lot.expiryDate.getTime()<Date.now()-86400000))
        throw new ConflictException('Lô đang cách ly/hết hạn hoặc không thể hoàn về tồn khả dụng.');
      const entered=canonicalQuantity(input?.quantity,input?.unit,lot.unit);
      const quantity=entered.quantity;
      const previous=await tx.stockVoucher.aggregate({
        where:{sourceVoucherId,kind:'RETURN',status:'POSTED'},_sum:{quantity:true},
      });
      const outstanding=Number(source.quantity)-Number(previous._sum.quantity??0);
      if(quantity>outstanding+0.00000001)
        throw new ConflictException('Lượng hoàn vượt phần nguyên liệu còn có thể hoàn của phiếu xuất.');
      if(Number(lot.remainingQty)+quantity>Number(lot.quantity)+0.00000001)
        throw new ConflictException('Nhập hoàn vượt số lượng gốc của lô.');
      const voucher=await tx.stockVoucher.create({data:{
        kitchenId,number,kind:'RETURN',sourceVoucherId,
        lotId:lot.id,schoolId:source.schoolId,serviceDate:source.serviceDate,mealType:source.mealType,
        quantity,unit:lot.unit,inspection:{...inspection,reason,unusedAndSafe:true},
        postedById:user.sub,
      }});
      await tx.stockVoucherEvidence.createMany({data:evidences.map(file=>({
        voucherId:voucher.id,category:file.category,filename:file.filename,
        mimeType:file.mimeType,size:file.size,sha256:file.sha256,
        data:Uint8Array.from(file.data),uploadedById:user.sub,
      }))});
      const changed=await tx.inventoryLot.updateMany({
        where:{id:lot.id,kitchenId,status:lot.status,remainingQty:lot.remainingQty},
        data:{remainingQty:{increment:quantity},status:'AVAILABLE'},
      });
      if(changed.count!==1)throw new ConflictException('Tồn lô thay đổi trong khi hoàn; vui lòng kiểm tra lại.');
      await tx.traceEvent.create({data:{
        lotId:lot.id,eventType:'RETURNED',actorId:user.sub,description:reason,
        metadata:{kind:'RETURN',voucherId:voucher.id,voucherNumber:number,sourceVoucherId,quantity,unit:lot.unit,
          beforeQty:Number(lot.remainingQty),afterQty:Math.round((Number(lot.remainingQty)+quantity)*1000)/1000,
          schoolId:source.schoolId,serviceDate:source.serviceDate?.toISOString().slice(0,10),mealType:source.mealType},
      }});
      return {voucherId:voucher.id,sourceVoucherId,lotId:lot.id,quantity,remainingQty:Number(lot.remainingQty)+quantity};
    },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
    }catch(error){
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')
        throw new ConflictException('Mã phiếu nhập hoàn đã tồn tại.');
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2034')
        throw new ConflictException('Tồn kho hoặc lượng hoàn vừa thay đổi. Vui lòng tải lại.');
      throw error;
    }
  }
  /** Phiếu xử lý nguyên liệu quá hạn: tạo nháp không trừ tồn, hoàn tất mới ghi sổ. */
  async disposalList(user:AuthUser,kitchenId:string){
    await this.permitted(user,kitchenId);
    const rows=await this.prisma.inventoryDisposal.findMany({
      where:{kitchenId},include:{lot:{select:{lotCode:true,ingredient:{select:{name:true}}}},attachments:{select:{id:true,name:true,mimeType:true,size:true,createdAt:true},orderBy:{createdAt:'asc'}}},
      orderBy:{createdAt:'desc'},take:300,
    });
    return rows.map(row=>({...row,quantity:Number(row.quantity)}));
  }
  async createDisposal(user:AuthUser,kitchenId:string,lotId:string,body:any){
    await this.permitted(user,kitchenId,true);
    return createDisposalTransaction(this.prisma,kitchenId,lotId,body,user.sub);
  }
  /** Chứng từ được lưu trong DB để có thể truy xuất cùng phiếu xử lý. */
  async addDisposalEvidence(user:AuthUser,kitchenId:string,disposalId:string,body:any){
    await this.permitted(user,kitchenId,true);
    if(!uuid(disposalId)) throw new BadRequestException('Mã phiếu xử lý không hợp lệ.');
    const disposal=await this.prisma.inventoryDisposal.findFirst({where:{id:disposalId,kitchenId},select:{id:true,status:true}});
    if(!disposal) throw new NotFoundException('Không tìm thấy phiếu xử lý.');
    if(disposal.status!=='DRAFT') throw new ConflictException('Không thể bổ sung chứng từ vào phiếu đã hoàn tất.');
    const count=await this.prisma.inventoryDisposalAttachment.count({where:{disposalId}});
    if(count>=8) throw new BadRequestException('Mỗi phiếu tối đa 8 tệp.');
    const evidence=parseDisposalEvidence(body);
    // Prisma Bytes expects Uint8Array backed by ArrayBuffer, not Buffer<ArrayBufferLike>.
    const bytes=new Uint8Array(evidence.data.length);
    bytes.set(evidence.data);
    return this.prisma.inventoryDisposalAttachment.create({
      data:{disposalId,name:evidence.name,mimeType:evidence.mimeType,size:bytes.length,data:bytes,uploadedById:user.sub},
      select:{id:true,name:true,mimeType:true,size:true,createdAt:true},
    });
  }
  async getDisposalEvidence(user:AuthUser,kitchenId:string,disposalId:string,fileId:string){
    await this.permitted(user,kitchenId);
    if(!uuid(disposalId)||!uuid(fileId))throw new BadRequestException('Mã chứng từ không hợp lệ.');
    const row=await this.prisma.inventoryDisposalAttachment.findFirst({
      where:{id:fileId,disposalId,disposal:{kitchenId}},
    });
    if(!row)throw new NotFoundException('Không tìm thấy chứng từ của phiếu.');
    return {name:row.name,mimeType:row.mimeType,base64:Buffer.from(row.data).toString('base64')};
  }
  async removeDisposalEvidence(user:AuthUser,kitchenId:string,disposalId:string,fileId:string){
    await this.permitted(user,kitchenId,true);
    if(!uuid(disposalId)||!uuid(fileId))throw new BadRequestException('Mã chứng từ không hợp lệ.');
    const document=await this.prisma.inventoryDisposal.findFirst({where:{id:disposalId,kitchenId},select:{status:true}});
    if(!document)throw new NotFoundException('Không tìm thấy phiếu xử lý.');
    if(document.status!=='DRAFT')throw new ConflictException('Không được xóa chứng từ của phiếu đã hoàn tất.');
    const file=await this.prisma.inventoryDisposalAttachment.findFirst({where:{id:fileId,disposalId},select:{id:true}});
    if(!file)throw new NotFoundException('Không tìm thấy tệp.');
    await this.prisma.inventoryDisposalAttachment.delete({where:{id:file.id}});
    return {success:true};
  }
  async completeDisposal(user:AuthUser,kitchenId:string,disposalId:string){
    await this.permitted(user,kitchenId,true);
    return completeDisposalTransaction(this.prisma,kitchenId,disposalId,user.sub);
  }

  async lotStatus(user:AuthUser,kitchenId:string,lotId:string,body:any){
    await this.permitted(user,kitchenId,true);
    if(!uuid(lotId))throw new BadRequestException('Mã lô không hợp lệ.');
    const status=body?.status;
    if(!['AVAILABLE','QUARANTINED'].includes(status))throw new BadRequestException('Trạng thái lô không hợp lệ.');
    const reason=str(body?.note,'Lý do thay đổi trạng thái',500);
    return this.prisma.$transaction(async tx=>{
      const lot=await tx.inventoryLot.findFirst({where:{id:lotId,kitchenId}});
      if(!lot)throw new NotFoundException('Không tìm thấy lô thuộc bếp.');
      if(lot.status===status)throw new ConflictException('Lô đã ở trạng thái này.');
      if(status==='AVAILABLE' && (lot.remainingQty.lte(0)||lot.expiryDate&&lot.expiryDate.getTime()<Date.now()-86400000))
        throw new ConflictException('Không thể mở cách ly lô hết hạn hoặc đã hết tồn.');
      if(lot.status!=='AVAILABLE'&&lot.status!=='QUARANTINED')
        throw new ConflictException('Không thể thay đổi trạng thái của lô này.');
      const changed=await tx.inventoryLot.updateMany({where:{id:lotId,kitchenId,status:lot.status},data:{status}});
      if(changed.count!==1)throw new ConflictException('Trạng thái lô đã thay đổi, vui lòng tải lại.');
      await tx.traceEvent.create({data:{lotId,eventType:status==='QUARANTINED'?'REJECTED':'INSPECTED',actorId:user.sub,description:reason,metadata:{status,previousStatus:lot.status}}});
      return {lotId,status};
    });
  }
  async moveLot(user:AuthUser,kitchenId:string,lotId:string,body:any){
    await this.permitted(user,kitchenId,true);
    if(!uuid(lotId))throw new BadRequestException('Mã lô không hợp lệ.');
    const location=str(body?.location,'Vị trí kho mới',120);
    const reason=str(body?.note,'Lý do chuyển vị trí',500);
    return this.prisma.$transaction(async tx=>{
      const lot=await tx.inventoryLot.findFirst({where:{id:lotId,kitchenId},select:{id:true,storageLocation:true,status:true}});
      if(!lot)throw new NotFoundException('Không tìm thấy lô thuộc bếp.');
      if(lot.storageLocation===location)throw new ConflictException('Lô đã ở vị trí này.');
      if(lot.status==='DEPLETED')throw new ConflictException('Lô đã hết hàng, không thể chuyển.');
      const changed=await tx.inventoryLot.updateMany({where:{id:lotId,kitchenId,storageLocation:lot.storageLocation},data:{storageLocation:location}});
      if(changed.count!==1)throw new ConflictException('Vị trí vừa thay đổi. Hãy tải lại.');
      await tx.traceEvent.create({data:{lotId,eventType:'STORED',actorId:user.sub,location,description:reason,metadata:{oldLocation:lot.storageLocation,newLocation:location}}});
      return {lotId,location};
    });
  }
  async movements(user:AuthUser,kitchenId:string){
    await this.permitted(user,kitchenId);
    const rows=await this.prisma.traceEvent.findMany({
      where:{lot:{kitchenId}},
      include:{lot:{select:{lotCode:true,unit:true,ingredient:{select:{name:true}}}}},
      orderBy:{occurredAt:'desc'},take:200,
    });
    const actorIds=[...new Set(rows.map(row=>row.actorId).filter((id):id is string=>!!id))];
    const actors=await this.prisma.user.findMany({
      where:{id:{in:actorIds}},select:{id:true,fullName:true},
    });
    const byId=new Map(actors.map(actor=>[actor.id,actor.fullName]));
    // Resolve context for legacy supervision movements without rewriting historical rows.
    // A meal plan can serve multiple age groups: these are NOT individual classroom allocations.
    const intakeRows=rows.filter(row=>{
      const metadata=row.metadata;
      return metadata!==null && typeof metadata==='object' && !Array.isArray(metadata)
        && (metadata as Record<string,unknown>).kind==='SUPERVISION_INTAKE';
    });
    const schoolIds=[...new Set(intakeRows.map(row=>(row.metadata as Record<string,unknown>).schoolId).filter((id):id is string=>typeof id==='string'))];
    const schools=schoolIds.length?await this.prisma.school.findMany({
      where:{id:{in:schoolIds}},select:{id:true,name:true},
    }):[];
    const schoolById=new Map(schools.map(school=>[school.id,school.name]));
    const plans=schoolIds.length?await this.prisma.mealPlan.findMany({
      where:{schoolId:{in:schoolIds},kitchenId},
      select:{schoolId:true,serviceDate:true,mealType:true,
        revisions:{where:{status:'APPROVED'},orderBy:{revisionNo:'desc'},take:1,
          select:{ageGroups:{select:{ageGroup:{select:{name:true}}}}},
        },
      },
    }):[];
    const groupByMeal=new Map(plans.map(plan=>[
      plan.schoolId+'|'+plan.serviceDate.toISOString().slice(0,10)+'|'+plan.mealType,
      plan.revisions[0]?.ageGroups.map(row=>row.ageGroup.name)??[],
    ] as const));
    return rows.map(row=>{
      const raw=row.metadata;
      const metadata=raw!==null&&typeof raw==='object'&&!Array.isArray(raw)?raw as Record<string,unknown>:null;
      const schoolId=typeof metadata?.schoolId==='string'?metadata.schoolId:'';
      const serviceDate=typeof metadata?.serviceDate==='string'?metadata.serviceDate.slice(0,10):'';
      const mealType=typeof metadata?.mealType==='string'?metadata.mealType:'';
      const mealKey=schoolId+'|'+serviceDate+'|'+mealType;
      return {...row,actorName:row.actorId
        ? byId.get(row.actorId)??'Tài khoản không còn tồn tại':'Hệ thống',
        ...(metadata?.kind==='SUPERVISION_INTAKE'?{
          mealContext:{
            schoolName:schoolById.get(schoolId)??null,
            // Historical group context comes from the current approved menu revision,
            // not proof of per-class material consumption.
            ageGroupNames:groupByMeal.get(mealKey)??[],
          },
        }:{}),
      };
    });
  }
}
