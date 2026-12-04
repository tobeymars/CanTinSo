import { BadRequestException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { AuthUser } from '../common/current-user.decorator';
import { PrismaService } from '../prisma/prisma.service';
import { SupplyService } from './supply.service';
import { createHash } from 'node:crypto';
import { Prisma } from '@prisma/client';

@Injectable()
export class StockVoucherService {
  constructor(private readonly prisma:PrismaService,private readonly supply:SupplyService){}
  private async scope(user:AuthUser,kitchenId:string){
    const kitchen=await this.supply.permitted(user,kitchenId);
    const receivingSchool=user.role==='SCHOOL_ADMIN'&&kitchen.type==='CENTRAL';
    return {where:{kitchenId,...(receivingSchool?{kind:{in:['ISSUE','RETURN']},schoolId:user.schoolId}: {})},
      receivingSchool};
  }
  async list(user:AuthUser,kitchenId:string){
    const {where}=await this.scope(user,kitchenId);
    const rows=await this.prisma.stockVoucher.findMany({where,
      include:{evidences:{select:{id:true,category:true,filename:true,mimeType:true,size:true,sha256:true,createdAt:true}},
        receipt:{select:{id:true,number:true,supplier:{select:{name:true}},lines:{
          include:{lot:{select:{lotCode:true,ingredient:{select:{name:true,unit:true}}}}}}}}},
      orderBy:{postedAt:'desc'},take:200});
    const users=await this.prisma.user.findMany({where:{id:{in:[...new Set(rows.map(row=>row.postedById))]}},select:{id:true,fullName:true}});
    const names=new Map(users.map(user=>[user.id,user.fullName]));
    const schoolIds=[...new Set(rows.flatMap(row=>row.schoolId?[row.schoolId]:[]))];
    const lotIds=[...new Set(rows.flatMap(row=>row.lotId?[row.lotId]:[]))];
    const [schools,lots]=await Promise.all([
      this.prisma.school.findMany({where:{id:{in:schoolIds}},select:{id:true,name:true}}),
      this.prisma.inventoryLot.findMany({where:{id:{in:lotIds},kitchenId},select:{
        id:true,lotCode:true,ingredientId:true,ingredient:{select:{id:true,name:true,unit:true}},
      }}),
    ]);
    const schoolById=new Map(schools.map(s=>[s.id,s]));
    const lotById=new Map(lots.map(l=>[l.id,l]));
    return rows.map(row=>({...row,postedByName:names.get(row.postedById)??'Không xác định',
      school:row.schoolId?schoolById.get(row.schoolId)??null:null,
      lot:row.lotId?lotById.get(row.lotId)??null:null,
      quantity:row.quantity===null?null:Number(row.quantity)}));
  }
  /** Complete, bounded operational report instead of the UI's latest-200 voucher list. */
  async report(user:AuthUser,kitchenId:string,from:string,to:string){
    if(user.role!=='CENTRAL_KITCHEN'||user.kitchenId!==kitchenId)
      throw new ForbiddenException('Chỉ tài khoản bếp trung tâm được xem báo cáo bếp của mình.');
    if(!/^\d{4}-\d{2}-\d{2}$/.test(from??'')||!/^\d{4}-\d{2}-\d{2}$/.test(to??''))
      throw new BadRequestException('Khoảng ngày báo cáo không hợp lệ.');
    const start=new Date(from+'T00:00:00.000Z');
    const end=new Date(to+'T00:00:00.000Z');
    const days=(end.getTime()-start.getTime())/86400000;
    if(!Number.isFinite(days)||days<0||days>92)
      throw new BadRequestException('Báo cáo phiếu kho hỗ trợ tối đa 93 ngày. Hãy chia nhỏ khoảng báo cáo.');
    const {where}=await this.scope(user,kitchenId);
    const filter:Prisma.StockVoucherWhereInput={...where,status:'POSTED',kind:{in:['ISSUE','RETURN']},serviceDate:{gte:start,lte:end}};
    const count=await this.prisma.stockVoucher.count({where:filter});
    if(count>10000)throw new BadRequestException('Khoảng báo cáo có trên 10.000 phiếu. Hãy chia nhỏ ngày để tránh thiếu dữ liệu.');
    const rows=await this.prisma.stockVoucher.findMany({where:filter,
      select:{
        id:true,number:true,kind:true,status:true,schoolId:true,serviceDate:true,mealType:true,quantity:true,unit:true,lotId:true,
      },orderBy:{postedAt:'desc'}});
    const lotIds=[...new Set(rows.flatMap(row=>row.lotId?[row.lotId]:[]))];
    const lots=await this.prisma.inventoryLot.findMany({where:{id:{in:lotIds},kitchenId},
      select:{id:true,lotCode:true,ingredientId:true,ingredient:{select:{id:true,name:true,unit:true}}}});
    const lotById=new Map(lots.map(l=>[l.id,l]));
    return rows.map(row=>({...row,lot:row.lotId?lotById.get(row.lotId)??null:null,
      quantity:row.quantity===null?null:Number(row.quantity)}));
  }
  async evidence(user:AuthUser,kitchenId:string,voucherId:string,evidenceId:string){
    const {where}=await this.scope(user,kitchenId);
    const voucher=await this.prisma.stockVoucher.findFirst({where:{...where,id:voucherId},select:{id:true}});
    if(!voucher)throw new NotFoundException('Không tìm thấy phiếu kho trong phạm vi được phép.');
    const item=await this.prisma.stockVoucherEvidence.findFirst({
      where:{id:evidenceId,voucherId},
      select:{id:true,filename:true,mimeType:true,sha256:true,data:true},
    });
    if(!item)throw new NotFoundException('Không tìm thấy minh chứng thuộc phiếu.');
    const actual=createHash('sha256').update(item.data).digest('hex');
    if(actual!==item.sha256)throw new ForbiddenException('Tệp minh chứng có dấu hiệu không toàn vẹn.');
    return {filename:item.filename,mimeType:item.mimeType,sha256:item.sha256,base64:Buffer.from(item.data).toString('base64')};
  }
}
