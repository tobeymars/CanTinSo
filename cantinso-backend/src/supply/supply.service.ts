import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';
import { Prisma } from '@prisma/client';
import { canonicalQuantity } from './quantity-units';
import { validateStockEvidence, validateStockInspection } from './stock-voucher-policy';
import { uuid, str } from './supply-input-policy';

const dateValue = (value: unknown) => {
  if (value === null || value === undefined || value === '') return null;
  if (typeof value !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(value)) throw new BadRequestException('Ngày hết hạn phải đúng YYYY-MM-DD.');
  const result = new Date(value+'T00:00:00.000Z');
  if (Number.isNaN(result.valueOf()) || result.toISOString().slice(0,10)!==value) throw new BadRequestException('Ngày hết hạn không hợp lệ.');
  return result;
};
@Injectable()
export class SupplyService {
  constructor(private readonly prisma:PrismaService) {}
  private isOperator(user:AuthUser) {return ['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(user.role);}
  async permitted(user:AuthUser, kitchenId:string, write=false) {
    if (!uuid(kitchenId)) throw new BadRequestException('Mã bếp không hợp lệ.');
    const kitchen=await this.prisma.kitchen.findUnique({where:{id:kitchenId},select:{id:true,name:true,type:true,schoolId:true,wardId:true,isActive:true}});
    if (!kitchen || !kitchen.isActive) throw new NotFoundException('Không tìm thấy bếp hoạt động.');
    if (write && !this.isOperator(user)) throw new ForbiddenException('Chỉ tài khoản bếp được ghi nhận kho.');
    if (this.isOperator(user)) {
      if (!user.kitchenId || user.kitchenId!==kitchenId) throw new ForbiddenException('Không thuộc bếp này.');
    } else if (user.role==='SCHOOL_ADMIN') {
      // School administrators may view ONLY the inventory of an on-site kitchen
      // owned by their school. A central kitchen's service assignment grants
      // meal supervision rights, never access to its raw inventory or suppliers.
      if (!user.schoolId || kitchen.type!=='SCHOOL' || kitchen.schoolId!==user.schoolId)
        throw new ForbiddenException('BGH chỉ được xem kho của bếp tại chính trường mình, không được truy cập kho bếp trung tâm.');
    } else if(user.role==='UBND_ADMIN') {
      if (!user.wardId || kitchen.wardId!==user.wardId) throw new ForbiddenException('Không thuộc địa bàn quản lý.');
    } else throw new ForbiddenException();
    return kitchen;
  }
  async kitchens(user:AuthUser) {
    if (this.isOperator(user)) {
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
    return this.prisma.ingredient.findMany({select:{id:true,code:true,name:true,unit:true,category:true},orderBy:{name:'asc'},take:1000});
  }
  async suppliers(user:AuthUser,kitchenId:string) {
    await this.permitted(user,kitchenId);
    return this.prisma.supplier.findMany({where:{kitchenId},orderBy:{name:'asc'},select:{id:true,code:true,name:true,taxCode:true,contactName:true,phone:true,email:true,address:true,note:true,status:true,createdAt:true}});
  }
  async saveSupplier(user:AuthUser,kitchenId:string,input:any,id?:string) {
    await this.permitted(user,kitchenId,true);
    const code=str(input?.code,'Mã nhà cung cấp',50);
    const name=str(input?.name,'Tên nhà cung cấp');
    const data={code,name,taxCode:str(input?.taxCode,'Mã số thuế',60,false)||null,contactName:str(input?.contactName,'Người liên hệ',150,false)||null,phone:str(input?.phone,'Điện thoại',40,false)||null,email:str(input?.email,'Email',150,false)||null,address:str(input?.address,'Địa chỉ',300,false)||null,note:str(input?.note,'Ghi chú',500,false)||null};
    if (id) {
      if (!uuid(id)) throw new BadRequestException('Mã nhà cung cấp không hợp lệ.');
      const exists=await this.prisma.supplier.findFirst({where:{id,kitchenId}});
      if (!exists) throw new NotFoundException('Không tìm thấy nhà cung cấp thuộc bếp.');
      try{return await this.prisma.supplier.update({where:{id},data});}
      catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002') throw new ConflictException('Mã nhà cung cấp đã tồn tại.');throw error;}
    }
    try{return await this.prisma.supplier.create({data:{...data,kitchenId}});}
    catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002') throw new ConflictException('Mã nhà cung cấp đã tồn tại.');throw error;}
  }
  async importSuppliers(user:AuthUser,kitchenId:string,input:unknown){
    await this.permitted(user,kitchenId,true);
    if(!Array.isArray(input)||input.length<1||input.length>100)throw new BadRequestException('Danh sách cần từ 1 đến 100 nhà cung cấp.');
    const rows=input.map(item=>{
      if(!item||typeof item!=='object')throw new BadRequestException('Dòng nhà cung cấp không hợp lệ.');
      const row=item as Record<string,unknown>;
      return {
        kitchenId,
        code:str(row.code,'Mã nhà cung cấp',50),
        name:str(row.name,'Tên nhà cung cấp',200),
        contactName:str(row.contactName??row.contact,'Người liên hệ',150,false)||null,
        taxCode:str(row.taxCode,'Mã số thuế',60,false)||null,
        phone:str(row.phone,'Điện thoại',40,false)||null,
        email:str(row.email,'Email',150,false)||null,
        address:str(row.address,'Địa chỉ',300,false)||null,
        note:str(row.note,'Ghi chú',500,false)||null,
      };
    });
    if(new Set(rows.map(row=>row.code)).size!==rows.length)throw new BadRequestException('Danh sách có mã nhà cung cấp trùng nhau.');
    try{
      const result=await this.prisma.supplier.createMany({data:rows});
      return {imported:result.count,financialDataImported:false};
    }catch(error){
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')
        throw new ConflictException('Có mã nhà cung cấp đã tồn tại trong bếp. Hãy kiểm tra trước khi nhập.');
      throw error;
    }
  }
  async supplierStatus(user:AuthUser,kitchenId:string,id:string,status:unknown) {
    await this.permitted(user,kitchenId,true);
    if(!uuid(id) || !['ACTIVE','INACTIVE'].includes(String(status)))throw new BadRequestException('Nhà cung cấp hoặc trạng thái không hợp lệ.');
    const exists=await this.prisma.supplier.findFirst({where:{id,kitchenId}});
    if(!exists)throw new NotFoundException('Nhà cung cấp không thuộc bếp.');
    return this.prisma.supplier.update({where:{id},data:{status:status as 'ACTIVE'|'INACTIVE'}});
  }
  async minimums(user:AuthUser,kitchenId:string){
    await this.permitted(user,kitchenId);
    return this.prisma.kitchenStockMinimum.findMany({
      where:{kitchenId},
      select:{ingredientId:true,minimumQty:true,ingredient:{select:{name:true,unit:true}}},
      orderBy:{ingredient:{name:'asc'}},
    });
  }
  async setMinimum(user:AuthUser,kitchenId:string,ingredientId:string,body:any){
    await this.permitted(user,kitchenId,true);
    if(!uuid(ingredientId))throw new BadRequestException('Nguyên liệu không hợp lệ.');
    const item=await this.prisma.ingredient.findUnique({where:{id:ingredientId},select:{id:true,unit:true}});
    if(!item)throw new NotFoundException('Không tìm thấy nguyên liệu.');
    const value=canonicalQuantity(body?.minimumQty,body?.unit,item.unit,{allowZero:true}).quantity;
    return this.prisma.kitchenStockMinimum.upsert({
      where:{kitchenId_ingredientId:{kitchenId,ingredientId}},
      create:{kitchenId,ingredientId,minimumQty:value,updatedById:user.sub},
      update:{minimumQty:value,updatedById:user.sub},
    });
  }
  async lots(user:AuthUser,kitchenId:string) {
    await this.permitted(user,kitchenId);
    const lots=await this.prisma.inventoryLot.findMany({where:{kitchenId},include:{ingredient:{select:{id:true,name:true,unit:true}},supplier:{select:{id:true,name:true,contactName:true,phone:true}}},orderBy:{receivedAt:'desc'},take:500});
    return lots.map(l=>({...l,quantity:Number(l.quantity),remainingQty:Number(l.remainingQty)}));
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
    const voucherNumber=str(input?.voucherNumber,'Số phiếu xuất',60);
    const inspection=validateStockInspection(input?.inspection,'ISSUE');
    const evidences=validateStockEvidence(input?.evidences,'ISSUE');
    if(inspection.documentNumber!==voucherNumber)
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
    const number=str(input?.voucherNumber,'Số phiếu nhập hoàn',60);
    const reason=str(input?.reason,'Lý do nhập hoàn',500);
    if(reason.length<10)throw new BadRequestException('Lý do nhập hoàn tối thiểu 10 ký tự.');
    if(input?.unusedAndSafe!==true)
      throw new BadRequestException('Chỉ nhập hoàn nguyên liệu chưa chế biến và còn đủ điều kiện bảo quản, sử dụng.');
    const inspection=validateStockInspection(input?.inspection,'RETURN');
    if(inspection.documentNumber!==number)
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
        metadata:{kind:'RETURN',voucherId:voucher.id,sourceVoucherId,quantity,unit:lot.unit,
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
    if(!uuid(lotId))throw new BadRequestException('Mã lô không hợp lệ.');
    const number=str(body?.number,'Số phiếu xử lý',60);
    const reason=str(body?.reason,'Lý do xử lý',600);
    const method=str(body?.method,'Phương án xử lý',400);
    const evidenceReference=str(body?.evidenceReference,'Số biên bản/chứng từ chứng minh',240);
    const handlerName=str(body?.handlerName,'Người phụ trách xử lý',120);
    if(reason.length<10||method.length<8||evidenceReference.length<3||handlerName.length<2)
      throw new BadRequestException('Cần ghi rõ lý do, phương án xử lý, tham chiếu chứng từ và người phụ trách.');
    const quantity=Number(body?.quantity);
    if(typeof body?.quantity!=='number'||!Number.isFinite(quantity)||quantity<=0||quantity>1000000||
      Math.round(quantity*1000)!==quantity*1000)
      throw new BadRequestException('Số lượng xử lý phải lớn hơn 0 và tối đa 3 chữ số thập phân.');
    return this.prisma.$transaction(async tx=>{
      const lot=await tx.inventoryLot.findFirst({where:{id:lotId,kitchenId},
        select:{id:true,unit:true,remainingQty:true,expiryDate:true,status:true}});
      if(!lot)throw new NotFoundException('Không thấy lô thuộc bếp.');
      const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'})
        .formatToParts(new Date());
      const datePart=(name:string)=>parts.find(part=>part.type===name)?.value??'';
      const today=[datePart('year'),datePart('month'),datePart('day')].join('-');
      if(!lot.expiryDate||lot.expiryDate.toISOString().slice(0,10)>=today)
        throw new ConflictException('Quy trình này chỉ dành cho lô đã quá hạn. Lô còn hạn cần xử lý theo nghiệp vụ khác.');
      if(lot.status!=='QUARANTINED'&&lot.status!=='EXPIRED')
        throw new ConflictException('Phải cách ly lô hết hạn trước khi lập phiếu xử lý.');
      if(Number(lot.remainingQty)<quantity)
        throw new ConflictException('Số lượng xử lý vượt tồn thực tế.');
      const pending=await tx.inventoryDisposal.aggregate({where:{lotId,status:'DRAFT'},_sum:{quantity:true}});
      if(Number(pending._sum.quantity??0)+quantity>Number(lot.remainingQty))
        throw new ConflictException('Tổng số lượng các phiếu xử lý nháp vượt tồn lô.');
      return tx.inventoryDisposal.create({data:{
        kitchenId,lotId,number,quantity:new Prisma.Decimal(quantity),unit:lot.unit,
        reason,method,evidenceReference,handlerName,createdById:user.sub,status:'DRAFT',
      }});
    });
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
    const mime=body?.mimeType;
    const name=body?.name;
    const encoded=body?.base64;
    if(typeof name!=='string'||!name.trim()||name.length>255||
      !['application/pdf','image/jpeg','image/png','image/webp'].includes(mime)||
      typeof encoded!=='string'||encoded.length>Math.ceil(8*1024*1024*4/3)+8||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
      throw new BadRequestException('Chỉ nhận PDF/JPG/PNG/WEBP, tối đa 8 MB mỗi tệp.');
    const bytes=Buffer.from(encoded,'base64');
    if(!bytes.length||bytes.length>8*1024*1024) throw new BadRequestException('Tệp phải có dung lượng từ 1 byte đến 8 MB.');
    const valid=(mime==='application/pdf'&&bytes.subarray(0,5).toString()==='%PDF-')||
      (mime==='image/png'&&bytes.subarray(0,8).equals(Buffer.from([137,80,78,71,13,10,26,10])))||
      (mime==='image/jpeg'&&bytes[0]===255&&bytes[1]===216&&bytes[2]===255)||
      (mime==='image/webp'&&bytes.subarray(0,4).toString()==='RIFF'&&bytes.subarray(8,12).toString()==='WEBP');
    if(!valid)throw new BadRequestException('Nội dung tệp không khớp định dạng khai báo.');
    return this.prisma.inventoryDisposalAttachment.create({
      data:{disposalId,name:name.trim(),mimeType:mime,size:bytes.length,data:bytes,uploadedById:user.sub},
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
    if(!uuid(disposalId))throw new BadRequestException('Mã phiếu xử lý không hợp lệ.');
    return this.prisma.$transaction(async tx=>{
      const document=await tx.inventoryDisposal.findFirst({where:{id:disposalId,kitchenId,status:'DRAFT'}});
      if(!document)throw new ConflictException('Phiếu không tồn tại, đã hoàn tất hoặc không thuộc bếp.');
      const attachmentCount=await tx.inventoryDisposalAttachment.count({where:{disposalId}});
      if(!attachmentCount) throw new ConflictException('Phải tải lên ít nhất một biên bản hoặc chứng từ trước khi hoàn tất xử lý.');
      const lot=await tx.inventoryLot.findFirst({where:{id:document.lotId,kitchenId},
        select:{id:true,status:true,remainingQty:true,expiryDate:true}});
      if(!lot || !['QUARANTINED','EXPIRED'].includes(lot.status))
        throw new ConflictException('Lô không còn ở trạng thái cách ly.');
      if(Number(lot.remainingQty)<Number(document.quantity))
        throw new ConflictException('Không đủ tồn để hoàn tất xử lý.');
      const changed=await tx.inventoryLot.updateMany({
        where:{id:lot.id,kitchenId,status:lot.status,remainingQty:{gte:document.quantity}},
        data:{remainingQty:{decrement:document.quantity},
          ...(Number(lot.remainingQty)===Number(document.quantity)?{status:'DEPLETED' as const}:{})},
      });
      if(changed.count!==1)throw new ConflictException('Tồn lô vừa thay đổi. Vui lòng tải lại.');
      const posted=await tx.inventoryDisposal.updateMany({
        where:{id:disposalId,kitchenId,status:'DRAFT'},
        data:{status:'COMPLETED',completedAt:new Date(),completedById:user.sub},
      });
      if(posted.count!==1)throw new ConflictException('Phiếu đã được xử lý ở phiên khác.');
      await tx.traceEvent.create({data:{
        lotId:lot.id,eventType:'REJECTED',actorId:user.sub,
        description:'Đã xử lý nguyên liệu quá hạn theo phiếu '+document.number,
        metadata:{action:'EXPIRED_LOT_DISPOSAL',disposalId:document.id,
          number:document.number,quantity:Number(document.quantity),unit:document.unit,
          reason:document.reason,method:document.method,
          evidenceReference:document.evidenceReference,handlerName:document.handlerName},
      }});
      return {id:document.id,lotId:lot.id,quantity:Number(document.quantity),
        remainingQty:Number(lot.remainingQty)-Number(document.quantity),status:'COMPLETED'};
    });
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
    return this.prisma.traceEvent.findMany({where:{lot:{kitchenId}},include:{lot:{select:{lotCode:true,ingredient:{select:{name:true}}}}},orderBy:{occurredAt:'desc'},take:200});
  }
}
