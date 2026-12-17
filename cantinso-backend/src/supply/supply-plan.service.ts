import { BadRequestException, Injectable } from '@nestjs/common';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';
import { SupplyService } from './supply.service';
import { canonicalQuantity } from './quantity-units';

const round3=(value:number)=>Math.ceil((value-0.000000001)*1000)/1000;
type IssueLine={ingredientId:string;name:string;unit:string;plannedQuantity:number;stockAvailable:number;shortage:number;dishes:Array<{dishVersionId:string;name:string;quantity:number}>;issueQuantity:number};
@Injectable()
export class SupplyPlanService {
  constructor(private readonly prisma:PrismaService,private readonly supply:SupplyService){}
  async list(user:AuthUser,kitchenId:string){
    await this.supply.permitted(user,kitchenId,true);
    const plans=await this.prisma.mealPlan.findMany({
      where:{kitchenId,revisions:{some:{status:'APPROVED'}}},
      orderBy:[{serviceDate:'desc'},{mealType:'asc'}],take:100,
      select:{id:true,schoolId:true,serviceDate:true,mealType:true,
        servingLock:{select:{lockedAt:true,snapshot:true}},
        school:{select:{name:true}},
        revisions:{where:{status:'APPROVED'},orderBy:{revisionNo:'desc'},take:1,select:{
          id:true,revisionNo:true,decidedAt:true,
        }},
      },
    });
    return plans.filter(p=>p.revisions.length).map(p=>({
      id:p.id,schoolId:p.schoolId,schoolName:p.school.name,serviceDate:p.serviceDate.toISOString().slice(0,10),
      mealType:p.mealType,revisionId:p.revisions[0].id,revisionNo:p.revisions[0].revisionNo,
      approvedAt:p.revisions[0].decidedAt,
      locked:!!p.servingLock,
      lockedAt:p.servingLock?.lockedAt??null,
      totalServings:p.servingLock && typeof p.servingLock.snapshot==='object' && p.servingLock.snapshot!==null
        && !Array.isArray(p.servingLock.snapshot) && typeof p.servingLock.snapshot.totalSelected==='number'
        ? p.servingLock.snapshot.totalSelected : null,
    }));
  }
  async detail(user:AuthUser,kitchenId:string,revisionId:string){
    await this.supply.permitted(user,kitchenId,true);
    if(!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(revisionId))
      throw new BadRequestException('Mã phiên bản thực đơn không hợp lệ.');
    const revision=await this.prisma.mealPlanRevision.findFirst({
      where:{id:revisionId,status:'APPROVED',mealPlan:{kitchenId}},
      select:{id:true,revisionNo:true,mealPlan:{select:{
        schoolId:true,school:{select:{name:true}},serviceDate:true,mealType:true,
        servingLock:{select:{lockedAt:true,snapshot:true}},
      }}},
    });
    if(!revision)throw new BadRequestException('Không tìm thấy thực đơn đã công bố thuộc phạm vi Bếp.');
    const warnings:string[]=[];
    const rows=new Map<string,IssueLine>();
    const lock=revision.mealPlan.servingLock;
    // The frozen system snapshot is the only source of final serving quantities.
    // Never fall back to legacy plannedServings or isDefault menu flags.
    const snapshot=lock?.snapshot && typeof lock.snapshot==='object' && !Array.isArray(lock.snapshot)
      ? lock.snapshot as Record<string,unknown> : null;
    const finalServings=typeof snapshot?.totalSelected==='number' ? snapshot.totalSelected : null;
    const rawIngredients=Array.isArray(snapshot?.ingredients)?snapshot.ingredients:[];
    const rawItems=Array.isArray(snapshot?.items)?snapshot.items:[];
    const frozenDishes=rawItems.flatMap((item):Array<{dishVersionId:string;name:string;servings:number}>=>{
      if(!item||typeof item!=='object'||Array.isArray(item))return [];
      const row=item as Record<string,unknown>;
      return typeof row.dishVersionId==='string'&&typeof row.name==='string'&&typeof row.servings==='number'
        ? [{dishVersionId:row.dishVersionId,name:row.name,servings:row.servings}]:[];
    });
    if(!lock){
      warnings.push('Thực đơn chưa đến thời điểm tự động chốt 20:00 thứ Bảy. Số suất và nhu cầu nguyên liệu chưa phải số liệu chính thức.');
    }else{
      const ids=rawIngredients.flatMap((item):string[]=>{
        if(!item||typeof item!=='object'||Array.isArray(item))return [];
        const id=(item as Record<string,unknown>).ingredientId;
        return typeof id==='string'?[id]:[];
      });
      const materials=await this.prisma.ingredient.findMany({
        where:{id:{in:ids}},
        select:{id:true,name:true,unit:true},
      });
      const materialById=new Map(materials.map(m=>[m.id,m]));
      for(const ingredient of rawIngredients){
        if(!ingredient||typeof ingredient!=='object'||Array.isArray(ingredient))continue;
        const entry=ingredient as Record<string,unknown>;
        if(typeof entry.ingredientId!=='string'||typeof entry.unitCode!=='string'
          ||typeof entry.quantity!=='number'||!Number.isFinite(entry.quantity)||entry.quantity<=0)continue;
        const material=materialById.get(entry.ingredientId);
        if(!material){
          warnings.push('Không xác định được nguyên liệu '+String(entry.ingredientId)+' trong danh mục kho.');continue;
        }
        let converted:number;
        try{
          converted=canonicalQuantity(entry.quantity,entry.unitCode,material.unit).quantity;
        }catch{
          warnings.push('Không quy đổi được '+material.name+' ('+entry.unitCode+') sang '+material.unit+' của kho.');continue;
        }
        const row=rows.get(material.id)??{
          ingredientId:material.id,name:material.name,unit:material.unit,
          plannedQuantity:0,stockAvailable:0,shortage:0,dishes:[],issueQuantity:0,
        };
        row.plannedQuantity+=converted;
        rows.set(material.id,row);
      }
      if(finalServings===0)warnings.push('Không có lượt chọn hợp lệ tại thời điểm chốt. Không tự tạo suất ăn.');
      const omitted=Number(snapshot?.excludedSelections??0);
      if(Number.isFinite(omitted)&&omitted>0)
        warnings.push(omitted+' lượt chọn không hợp lệ đã loại khỏi bản chốt; cần đối soát với nhà trường.');
    }
    const lots=await this.prisma.inventoryLot.findMany({
      where:{kitchenId,ingredientId:{in:[...rows.keys()]},status:'AVAILABLE',remainingQty:{gt:0}},
      select:{ingredientId:true,remainingQty:true,expiryDate:true,lotCode:true},
    });
    const today=new Date().toISOString().slice(0,10);
    const serviceDay=revision.mealPlan.serviceDate.toISOString().slice(0,10);
    const validLots=lots.filter(l=>!l.expiryDate || (l.expiryDate.toISOString().slice(0,10)>=today &&
      l.expiryDate.toISOString().slice(0,10)>=serviceDay));
    const issues=await this.prisma.stockVoucher.findMany({
      where:{kitchenId,kind:{in:['ISSUE','RETURN']},schoolId:revision.mealPlan.schoolId,
        serviceDate:revision.mealPlan.serviceDate,mealType:revision.mealPlan.mealType},
      select:{kind:true,lotId:true,quantity:true},
    });
    // Legacy step-one intakes already debited stock before dispatch. New intakes
    // do not create ISSUED events until the dispatch voucher posts the debit.
    // Only count old intake events without an associated ISSUE voucher.
    const intakes=await this.prisma.traceEvent.findMany({where:{
      eventType:'ISSUED',lot:{kitchenId},
      AND:[
        {metadata:{path:['kind'],equals:'SUPERVISION_INTAKE'}},
        {metadata:{path:['schoolId'],equals:revision.mealPlan.schoolId}},
        {metadata:{path:['serviceDate'],equals:serviceDay}},
        {metadata:{path:['mealType'],equals:revision.mealPlan.mealType}},
      ],
    },select:{lotId:true,metadata:true}});
    const lotIds=[...new Set([
      ...issues.map(i=>i.lotId).filter((id):id is string=>!!id),
      ...intakes.map(event=>event.lotId),
    ])];
    const lotIngredient=await this.prisma.inventoryLot.findMany({
      where:{kitchenId,id:{in:lotIds}},
      select:{id:true,ingredientId:true},
    });
    const ingredientByLot=new Map(lotIngredient.map(l=>[l.id,l.ingredientId]));
    for(const issue of issues){
      const ingredientId=issue.lotId?ingredientByLot.get(issue.lotId):undefined;
      const row=ingredientId?rows.get(ingredientId):undefined;
      if(row)row.issueQuantity+=(issue.kind==='ISSUE'?1:-1)*Number(issue.quantity??0);
    }
    const postedLots=new Set(issues.filter(i=>i.kind==='ISSUE'&&i.lotId).map(i=>i.lotId));
    for(const intake of intakes){
      if(postedLots.has(intake.lotId))continue;
      const ingredientId=ingredientByLot.get(intake.lotId);
      const row=ingredientId?rows.get(ingredientId):undefined;
      const metadata=intake.metadata;
      const quantity=metadata&&typeof metadata==='object'&&!Array.isArray(metadata)
        ? Number((metadata as Record<string,unknown>).quantity) : 0;
      if(row&&Number.isFinite(quantity)&&quantity>0)row.issueQuantity+=quantity;
    }
    for(const row of rows.values()){
      row.plannedQuantity=round3(row.plannedQuantity);
      row.issueQuantity=Math.round(row.issueQuantity*1000)/1000;
      row.stockAvailable=Math.round(validLots.filter(l=>l.ingredientId===row.ingredientId)
        .reduce((sum,l)=>sum+Number(l.remainingQty),0)*1000)/1000;
      row.shortage=Math.max(0,Math.round((row.plannedQuantity-row.issueQuantity-row.stockAvailable)*1000)/1000);
    }
    warnings.push('Dự trù theo công thức và lượt chọn đã chốt; chưa cộng hao hụt hoặc suất dự phòng. Cần cân thực tế, kiểm tra lô và xác nhận phiếu xuất trước khi trừ tồn.');
    return {revisionId:revision.id,revisionNo:revision.revisionNo,schoolId:revision.mealPlan.schoolId,
      schoolName:revision.mealPlan.school.name,serviceDate:serviceDay,mealType:revision.mealPlan.mealType,
      locked:!!lock,lockedAt:lock?.lockedAt??null,totalServings:finalServings,
      dishes:frozenDishes,ageGroups:[],
      items:[...rows.values()].sort((a,b)=>a.name.localeCompare(b.name,'vi')),warnings};
  }
}
