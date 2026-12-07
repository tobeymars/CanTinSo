import { BadRequestException, ConflictException, NotFoundException } from '@nestjs/common';
import { Prisma } from '@prisma/client';
import { PrismaService } from '../prisma/prisma.service';
import { uuid, str } from './supply-input-policy';
import { warehouseCodeOrGenerate } from './warehouse-code';

/** Supplier persistence operations. Call only after the caller authorizes kitchen scope. */
  export async function listSuppliers(prisma:PrismaService,kitchenId:string) {
    return prisma.supplier.findMany({where:{kitchenId},orderBy:{name:'asc'},select:{id:true,code:true,name:true,taxCode:true,contactName:true,phone:true,email:true,address:true,note:true,status:true,createdAt:true}});
  }
  export async function saveSupplier(prisma:PrismaService,kitchenId:string,input:any,id?:string) {
    const code=str(id?input?.code:warehouseCodeOrGenerate(input?.code,'supplier'),'Mã nhà cung cấp',80);
    const name=str(input?.name,'Tên nhà cung cấp');
    const data={code,name,taxCode:str(input?.taxCode,'Mã số thuế',60,false)||null,contactName:str(input?.contactName,'Người liên hệ',150,false)||null,phone:str(input?.phone,'Điện thoại',40,false)||null,email:str(input?.email,'Email',150,false)||null,address:str(input?.address,'Địa chỉ',300,false)||null,note:str(input?.note,'Ghi chú',500,false)||null};
    if (id) {
      if (!uuid(id)) throw new BadRequestException('Mã nhà cung cấp không hợp lệ.');
      const exists=await prisma.supplier.findFirst({where:{id,kitchenId}});
      if (!exists) throw new NotFoundException('Không tìm thấy nhà cung cấp thuộc bếp.');
      try{return await prisma.supplier.update({where:{id},data});}
      catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002') throw new ConflictException('Mã nhà cung cấp đã tồn tại.');throw error;}
    }
    try{return await prisma.supplier.create({data:{...data,kitchenId}});}
    catch(error){if(error instanceof Prisma.PrismaClientKnownRequestError && error.code==='P2002') throw new ConflictException('Mã nhà cung cấp đã tồn tại.');throw error;}
  }
  export async function importSuppliers(prisma:PrismaService,kitchenId:string,input:unknown){
    if(!Array.isArray(input)||input.length<1||input.length>100)throw new BadRequestException('Danh sách cần từ 1 đến 100 nhà cung cấp.');
    const rows=input.map(item=>{
      if(!item||typeof item!=='object')throw new BadRequestException('Dòng nhà cung cấp không hợp lệ.');
      const row=item as Record<string,unknown>;
      return {
        kitchenId,
        code:str(warehouseCodeOrGenerate(row.code,'supplier'),'Mã nhà cung cấp',80),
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
      const result=await prisma.supplier.createMany({data:rows});
      return {imported:result.count,financialDataImported:false};
    }catch(error){
      if(error instanceof Prisma.PrismaClientKnownRequestError&&error.code==='P2002')
        throw new ConflictException('Có mã nhà cung cấp đã tồn tại trong bếp. Hãy kiểm tra trước khi nhập.');
      throw error;
    }
  }
  export async function supplierStatus(prisma:PrismaService,kitchenId:string,id:string,status:unknown) {
    if(!uuid(id) || !['ACTIVE','INACTIVE'].includes(String(status)))throw new BadRequestException('Nhà cung cấp hoặc trạng thái không hợp lệ.');
    const exists=await prisma.supplier.findFirst({where:{id,kitchenId}});
    if(!exists)throw new NotFoundException('Nhà cung cấp không thuộc bếp.');
    return prisma.supplier.update({where:{id},data:{status:status as 'ACTIVE'|'INACTIVE'}});
  }
