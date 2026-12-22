import { BadRequestException, ConflictException, ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import { Prisma, MealType } from '@prisma/client';
import { randomUUID } from 'crypto';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from '../common/current-user.decorator';
import { validateSupervisionWriteDate, vietnamServiceDate } from './supervision-date-policy';
import { validateFoodSafetyForm } from './food-safety-forms';
import { requireSafeMealForStage, requireRemediationEvidence } from './food-safety-incident-policy';
import { verifySamplesBeforeDispatch } from './dispatch-sample-policy';
import { canonicalQuantity } from '../supply/quantity-units';
import { lockedMealDemand } from './locked-serving-demand';
import { validateDispatchStageReport } from './dispatch-stage-form';
import { validateArrivalReceipt, arrivalAllowsService } from './arrival-receipt';
import { validateServingStageReport } from './serving-stage-form';
import { canKitchenRecordStage, stageOrderFor } from './stage-responsibility';
import { estimatedDrivingDistanceKm } from './transport-route';
import { NotificationsService } from '../notifications/notifications.service';

const checkIds = ['ingredient_receipt', 'processing', 'before_serving', 'food_sample'];
const stages = stageOrderFor('CENTRAL');
const asObject = (v: unknown): Record<string, any> => v && typeof v === 'object' && !Array.isArray(v) ? v as Record<string, any> : {};
const asArray = (v: unknown): any[] => Array.isArray(v) ? v : [];
const canonical = (value: unknown): string => JSON.stringify(value, (_key, entry:unknown) =>
  entry && typeof entry === 'object' && !Array.isArray(entry)
    ? Object.fromEntries(Object.entries(entry).sort(([a],[b])=>a.localeCompare(b)))
    : entry);

@Injectable()
export class SupervisionService {
  constructor(private readonly prisma: PrismaService,private readonly notifications:NotificationsService) {}
  private async scope(user: AuthUser, schoolId: string, date: string, mealType: string) {
    if (!/^[0-9a-f-]{36}$/i.test(schoolId) || !/^\d{4}-\d{2}-\d{2}$/.test(date) || !['BREAKFAST','LUNCH','SNACK'].includes(mealType))
      throw new BadRequestException('Trường, ngày hoặc bữa không hợp lệ.');
    const serviceDate = new Date(date + 'T00:00:00.000Z');
    const serviceDayEnd = new Date(date + 'T23:59:59.999Z');
    if (Number.isNaN(serviceDate.valueOf()) || serviceDate.toISOString().slice(0,10) !== date) throw new BadRequestException('Ngày không hợp lệ.');
    const school = await this.prisma.school.findUnique({ where: { id: schoolId }, select: { id:true, wardId:true } });
    if (!school) throw new NotFoundException('Không tìm thấy trường.');
    if (user.role === 'SCHOOL_ADMIN' && user.schoolId !== schoolId) throw new ForbiddenException('Không thuộc trường được quản lý.');
    if (user.role === 'UBND_ADMIN' && (!user.wardId || school.wardId !== user.wardId)) throw new ForbiddenException('Không thuộc địa bàn được quản lý.');
    const assignment = await this.prisma.kitchenSchoolAssignment.findFirst({where:{schoolId,isActive:true,startsAt:{lte:serviceDayEnd},OR:[{endsAt:null},{endsAt:{gte:serviceDate}}]},select:{kitchenId:true}});
    const onSite = await this.prisma.kitchen.findFirst({where:{schoolId,isActive:true},select:{id:true}});
    const kitchenId = assignment?.kitchenId ?? onSite?.id;
    if (!kitchenId) throw new BadRequestException('Trường chưa có bếp phục vụ tại ngày này.');
    if (['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(user.role) && user.kitchenId !== kitchenId) {
      const receiving = user.role === 'SCHOOL_KITCHEN' && user.schoolId === schoolId;
      if (!receiving) throw new ForbiddenException('Không thuộc bếp hoặc trường được phân công.');
    }
    if (!['CENTRAL_KITCHEN','SCHOOL_KITCHEN','SCHOOL_ADMIN','UBND_ADMIN'].includes(user.role)) throw new ForbiddenException();
    return { schoolId, kitchenId, serviceDate, mealType };
  }
  /** Only published, student-school-scoped data. Never return the raw operation JSON,
   * check evidence, internal notes, actor IDs, supplier records or pending photos. */
  async parentPublic(user: AuthUser, schoolId: string, date: string, mealType: string) {
    if(user.role!=='PARENT')throw new ForbiddenException('Chỉ phụ huynh được xem bản giám sát công khai.');
    if(!/^[0-9a-f-]{36}$/i.test(schoolId)||!/^\d{4}-\d{2}-\d{2}$/.test(date)
       ||!['BREAKFAST','LUNCH','SNACK'].includes(mealType))
      throw new BadRequestException('Trường, ngày hoặc bữa không hợp lệ.');
    const serviceDate=new Date(date+'T00:00:00.000Z');
    if(Number.isNaN(serviceDate.getTime())||serviceDate.toISOString().slice(0,10)!==date)
      throw new BadRequestException('Ngày không hợp lệ.');
    const allowed=await this.prisma.studentGuardianLink.findMany({
      where:{guardianId:user.sub,student:{schoolId,status:'ACTIVE'}},
      select:{student:{select:{classroom:{select:{grade:true,name:true}}}}},
    });
    if(!allowed.length)throw new ForbiddenException('Tài khoản không có học sinh đang học tại trường này.');
    const codes=new Set<string>();
    for(const link of allowed){
      const classroom=link.student.classroom;
      const name=classroom?.name?.trim()??'';
      const match=/^(?:lớp\s*)?(1[0-2]|[1-9])(?=[A-Za-zÀ-ỹ0-9.\s-]|$)/iu.exec(name);
      const grade=classroom?.grade??(match?Number(match[1]):null);
      const code=grade===1||grade===2?'GRADES_1_2':grade===3||grade===4?'GRADES_3_4':
        grade===5?'GRADES_5':grade===6?'AGES_10_11':
        grade!==null&&grade>=7&&grade<=9?'GRADES_6_9':
        grade!==null&&grade>=10&&grade<=12?'GRADES_10_12':null;
      if(code)codes.add(code);
    }
    const ageGroups=await this.prisma.mealPlanAgeGroup.findMany({
      where:{code:{in:[...codes]}},select:{id:true},
    });
    const permittedGroups=new Set(ageGroups.map(g=>g.id));
    const next=new Date(serviceDate);next.setUTCDate(next.getUTCDate()+1);
    const [plan,meal,inspection,assignment,onsite,school]=await Promise.all([
      this.prisma.mealPlan.findFirst({
        where:{schoolId,serviceDate,mealType:mealType as MealType,revisions:{some:{status:'APPROVED'}}},
        select:{id:true,servingLock:{select:{snapshot:true}},revisions:{where:{status:'APPROVED'},orderBy:{revisionNo:'desc'},take:1,
          select:{id:true,ageGroups:{select:{ageGroupId:true,plannedServings:true}},
            items:{select:{portions:{select:{ageGroupId:true}},
              dishVersion:{select:{dish:{select:{name:true}}}}}}}}},
      }),
      this.prisma.supervisionMeal.findFirst({where:{schoolId,serviceDate,mealType},select:{checks:true,stages:true}}),
      this.prisma.publicInspectionRecord.findMany({
        where:{schoolId,serviceDate,mealType,status:'PUBLISHED'},
        orderBy:{publishedAt:'desc'},
        select:{id:true,title:true,recordNumber:true,authority:true,inspectedAt:true,publishedAt:true,
          scope:true,summary:true,findingCount:true,outcome:true},
      }),
      this.prisma.kitchenSchoolAssignment.findFirst({
        where:{schoolId,isActive:true,startsAt:{lt:next},OR:[{endsAt:null},{endsAt:{gte:serviceDate}}]},
        orderBy:{startsAt:'desc'},select:{kitchen:{select:{name:true,type:true,address:true}}},
      }),
      this.prisma.kitchen.findFirst({where:{schoolId,isActive:true},select:{name:true,type:true,address:true}}),
      this.prisma.school.findUnique({where:{id:schoolId},select:{address:true}}),
    ]);
    const kitchen=assignment?.kitchen??onsite;
    const revision=plan?.revisions[0];
    const eligibleAgeGroups=revision?.ageGroups.filter(g=>permittedGroups.has(g.ageGroupId))??[];
    const eligibleDishes=eligibleAgeGroups.length?revision?.items.filter(item=>
      item.portions.length===0 || item.portions.some(p=>permittedGroups.has(p.ageGroupId)))??[]:[];
    // Only return QR codes for the linked children's age groups, and never for
    // a previous or revoked revision.
    const latest=plan?await this.prisma.mealPlanRevision.findFirst({
      where:{mealPlanId:plan.id},orderBy:{revisionNo:'desc'},
      select:{id:true,status:true},
    }):null;
    const qrRows=plan&&revision&&latest?.id===revision.id&&latest.status==='APPROVED'
      &&permittedGroups.size?await this.prisma.dishQr.findMany({
        where:{mealPlanId:plan.id,revisionId:revision.id,revokedAt:null,
          ageGroupId:{in:[...permittedGroups]}},
        take:50,orderBy:{issuedAt:'asc'},
        select:{publicToken:true,ageGroup:{select:{name:true}},
          revisionItem:{select:{dishVersion:{select:{dish:{select:{name:true}}}}}}},
      }):[];
    const sourceStages=asObject(meal?.stages);
    // The legacy overall approval snapshot is no longer issued by the current
    // supervision workflow. The producing kitchen confirms READY directly.
    // Publish only the current confirmed READY photo, never reopened records.
    const readyStage=asObject(sourceStages.READY);
    const readyPhotoPublic=readyStage.confirmed===true
      && readyStage.revisionRequested!==true && readyStage.needsAttention!==true;
    const stageIds=kitchen?.type==='CENTRAL'?['DISPATCHED','ARRIVED','PLATED','READY']:['PLATED','READY'];
    const publicStages=stageIds.map(id=>{
      const raw=asObject(sourceStages[id]);
      const confirmed=raw.confirmed===true;
      return {status:id,confirmed,
        time:confirmed&&typeof raw.time==='string'?raw.time:null,
        photos:readyPhotoPublic&&confirmed&&id==='READY'?
          asArray(raw.photos).filter((p):p is string=>typeof p==='string'&&p.startsWith('data:image/')).slice(0,3):[],
      };
    });
    const sourceChecks=asObject(meal?.checks);
    const checkStatuses=checkIds.map(id=>{
      const raw=sourceChecks[id]?.status;
      const status=raw==='confirmed'||raw==='CONFIRMED'?'confirmed':
        raw==='reported'?'needs_attention':raw==='revision_requested'?'revision_requested':'not_reported';
      return {id,status,confirmed:status==='confirmed'};
    });
    const confirmedDispatch=asObject(sourceStages.DISPATCHED);
    const confirmedArrival=asObject(sourceStages.ARRIVED);
    const minutes=(value:unknown):number|null=>{
      if(typeof value!=='string'||!/^\d{2}:\d{2}$/.test(value))return null;
      const [h,m]=value.split(':').map(Number);
      return h<=23&&m<=59?h*60+m:null;
    };
    const depart=confirmedDispatch.confirmed===true?minutes(asObject(confirmedDispatch.dispatch).dispatchTime):null;
    const arrive=confirmedArrival.confirmed===true?minutes(asObject(confirmedArrival.arrival).arrivalTime):null;
    const transportDurationMinutes=kitchen?.type==='CENTRAL'&&depart!==null&&arrive!==null&&arrive>=depart
      ? arrive-depart:null;
    const transportDistanceKm=kitchen?.type==='CENTRAL'
      ? await estimatedDrivingDistanceKm(kitchen.address,school?.address):null;
    return {
      schoolId,serviceDate:date,mealType,kitchenName:kitchen?.name??null,
      transportDurationMinutes,transportDistanceKm,
      kitchenMode:kitchen?.type==='CENTRAL'?'CENTRAL_KITCHEN':'ON_SITE',
      menu:eligibleAgeGroups.length?{servings:lockedMealDemand(plan?.servingLock).servings,
        dishes:eligibleDishes.map(row=>row.dishVersion.dish.name)}:null,
      qrs:qrRows.map(row=>({token:row.publicToken,dishName:row.revisionItem.dishVersion.dish.name,
        ageGroup:row.ageGroup.name})),
      stages:publicStages,checks:checkStatuses,
      inspections:inspection.map(item=>({...item,inspectedAt:item.inspectedAt.toISOString().slice(0,10),
        publishedAt:item.publishedAt?.toISOString()??null})),
    };
  }

  async context(user: AuthUser, schoolId: string, date: string, mealType: string) {
    const scope = await this.scope(user, schoolId, date, mealType);
    const [plan, lots, kitchen, legalDocuments, school] = await Promise.all([
      this.prisma.mealPlan.findUnique({
        where: {schoolId_serviceDate_mealType: {schoolId:scope.schoolId,serviceDate:scope.serviceDate,mealType:scope.mealType as 'BREAKFAST'|'LUNCH'|'SNACK'}},
        include: {
          servingLock: { select: { snapshot: true } },
          revisions: {
            where: { status: 'APPROVED' },
            orderBy: { revisionNo: 'desc' },
            take: 1,
            include: {
              ageGroups: { select: { ageGroupId:true,plannedServings: true } },
              items: {
                select: {
                  id:true,isDefault:true,portions:{select:{ageGroupId:true,portionFactor:true}},
                  dishVersion: {
                    select: {dish:{select:{name:true}},ingredients:{select:{
                      ingredientId:true,quantity:true,unitCode:true,ingredient:{select:{name:true,unit:true}},
                    }}},
                  },
                },
              },
            },
          },
        },
      }),
      this.prisma.inventoryLot.findMany({
        where:{kitchenId:scope.kitchenId,
          // Raw warehouse contents belong to the producing kitchen only.
          ...(user.kitchenId===scope.kitchenId && ['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(user.role)
            ? {status:'AVAILABLE' as const,remainingQty:{gt:0}} : {id:{in:[] as string[]}}),
          receivedAt:{lte:new Date(date+'T23:59:59.999Z')}},
        include:{ingredient:{select:{name:true}},supplier:{select:{name:true,contactName:true,phone:true}}},
        orderBy:{expiryDate:'asc'},
        take:500,
      }),
      this.prisma.kitchen.findUnique({where:{id:scope.kitchenId},select:{id:true,name:true,type:true,address:true}}),
      this.prisma.kitchenLegalDocument.findMany({where:{kitchenId:scope.kitchenId},select:{id:true,title:true,status:true,expiresAt:true},orderBy:{updatedAt:'desc'}}),
      this.prisma.school.findUnique({where:{id:scope.schoolId},select:{address:true}}),
    ]);
    const transportDistanceKm = kitchen?.type === 'CENTRAL'
      ? await estimatedDrivingDistanceKm(kitchen.address,school?.address)
      : null;
    const today=vietnamServiceDate();
    const canViewKitchenStock=user.kitchenId===scope.kitchenId &&
      ['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(user.role);
    // Compare all approved meal portions with all eligible warehouse stock, not
    // just the 500 lots displayed by the intake picker.
    const revision=plan?.revisions[0];
    const frozen=lockedMealDemand(plan?.servingLock);
    const requirements=new Map<string,{ingredientId:string;name:string;unit:string;required:number;available:number;shortage:number}>();
    const demandWarnings:string[]=[];
    let invalidDemand=false;
    if(!frozen.locked){
      invalidDemand=true;
      demandWarnings.push('Bữa ăn chưa được chốt số suất. Cần chốt số suất trước khi kiểm nhận nguyên liệu.');
    }else if(frozen.servings===0){
      invalidDemand=true;
      demandWarnings.push('Đã chốt 0 suất. Không có nhu cầu nguyên liệu cho bữa này.');
    }
    if(frozen.servings>0 && !frozen.ingredients.length){
      invalidDemand=true;
      demandWarnings.push('Bản chốt chưa có nguyên liệu dự trù. Cần kiểm tra công thức của các món đã chọn.');
    }
    // The frozen snapshot is the source of truth: alternatives without a
    // parent selection contribute 0, and we never require a default dish.
    const ingredientIds=[...new Set(frozen.ingredients.map(row=>row.ingredientId))];
    const ingredientCatalog=ingredientIds.length?await this.prisma.ingredient.findMany({
      where:{id:{in:ingredientIds}},
      select:{id:true,name:true,unit:true},
    }):[];
    const catalog=new Map(ingredientCatalog.map(row=>[row.id,row]));
    for(const ingredient of frozen.ingredients){
      if(ingredient.quantity<=0)continue;
      const entry=catalog.get(ingredient.ingredientId);
      if(!entry){
        invalidDemand=true;
        demandWarnings.push('Không tìm thấy nguyên liệu '+ingredient.name+' trong danh mục kho.');
        continue;
      }
      try{
        const quantity=canonicalQuantity(ingredient.quantity,ingredient.unitCode,entry.unit).quantity;
        const previous=requirements.get(ingredient.ingredientId);
        requirements.set(ingredient.ingredientId,{
          ingredientId:ingredient.ingredientId,name:entry.name,unit:entry.unit,
          required:(previous?.required??0)+quantity,available:0,shortage:0,
        });
      }catch{
        invalidDemand=true;
        demandWarnings.push('Không quy đổi được đơn vị '+ingredient.unitCode+' của '+entry.name+'.');
      }
    }
    if(requirements.size && canViewKitchenStock){
      const eligible=await this.prisma.inventoryLot.findMany({
        where:{kitchenId:scope.kitchenId,ingredientId:{in:[...requirements.keys()]},
          status:'AVAILABLE',remainingQty:{gt:0},receivedAt:{lte:new Date(date+'T23:59:59.999Z')}},
        select:{ingredientId:true,remainingQty:true,expiryDate:true},
      });
      for(const lot of eligible){
        if(lot.expiryDate&&(lot.expiryDate.toISOString().slice(0,10)<date||lot.expiryDate.toISOString().slice(0,10)<today))continue;
        const row=requirements.get(lot.ingredientId);
        if(row)row.available+=Number(lot.remainingQty);
      }
    }
    const ingredientDemand=[...requirements.values()].map(row=>{
      const required=Math.ceil((row.required-0.000000001)*1000)/1000;
      const available=Math.round(row.available*1000)/1000;
      return {...row,required,available,shortage:Math.max(0,Math.round((required-available)*1000)/1000)};
    }).sort((a,b)=>b.shortage-a.shortage||a.name.localeCompare(b.name,'vi'));
    return {
      schoolId:scope.schoolId,serviceDate:date,mealType,kitchen,transportDistanceKm,
      ingredientDemand:canViewKitchenStock?{
        servings:frozen.servings,
        items:ingredientDemand,warnings:demandWarnings,
        ready:!!revision&&!invalidDemand&&ingredientDemand.length>0&&
          ingredientDemand.every(row=>row.shortage===0)
      }:null,
      legalDocuments:legalDocuments.map(doc=>({...doc,expiresAt:doc.expiresAt?.toISOString().slice(0,10)??null})),
      menu:plan?.revisions[0] ? {id:plan.id,servings:frozen.servings,locked:frozen.locked,status:plan.revisions[0].status,
        dishes:plan.revisions[0]?.items
          .filter(item=>frozen.items.some(row=>row.revisionItemId===item.id&&row.servings>0))
          .map(item=>({
            id:item.id,name:item.dishVersion.dish.name,
            servings:frozen.items.find(row=>row.revisionItemId===item.id)?.servings??0,
            // Recipe-version ingredients, not a kitchen-measured actual or the
            // aggregated stock demand across multiple dishes and age groups.
            recipeIngredients:item.dishVersion.ingredients
              .filter(line=>Number(line.quantity)>0)
              .map(line=>({
                name:line.ingredient.name,
                quantity:Number(line.quantity),
                unit:line.unitCode,
              })),
          }))??[],
        offeredDishes:plan.revisions[0]?.items.map(item=>({id:item.id,name:item.dishVersion.dish.name}))??[]} : null,
      lots:lots.filter(lot=>!lot.expiryDate || (lot.expiryDate.toISOString().slice(0,10)>=date && lot.expiryDate.toISOString().slice(0,10)>=today)).map(lot=>({
        itemId:lot.id,ingredientId:lot.ingredientId,ingredientName:lot.ingredient.name,lotCode:lot.lotCode,
        supplierName:lot.supplier.name,supplierContact:lot.supplier.contactName || lot.supplier.phone || '',
        expiresAt:lot.expiryDate?.toISOString().slice(0,10) ?? null,
        quantityAvailable:Number(lot.remainingQty),unit:lot.unit,status:lot.status,
        receivedAt:lot.receivedAt.toISOString(),
      })),
    };
  }
  private key(s: Awaited<ReturnType<SupervisionService['scope']>>) { return {schoolId_serviceDate_mealType:{schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType}}; }
  async read(user: AuthUser, schoolId: string, date: string, mealType: string) {
    const s = await this.scope(user,schoolId,date,mealType);
    const record = await this.prisma.supervisionMeal.findUnique({where:this.key(s),include:{events:{orderBy:{createdAt:'asc'}}}});
    const checks=asObject(record?.checks), stages=asObject(record?.stages), approvals=asArray(record?.approvals);
    const snapshot=canonical({checks,journey:stages});
    const latest=approvals.at(-1);
    // Resolve the people shown in immutable audit history without exposing user secrets.
    const actorIds=new Set<string>();
    const addActor=(id:unknown)=>{
      if(typeof id==='string' && /^[0-9a-f-]{36}$/i.test(id))actorIds.add(id);
    };
    for(const event of record?.events??[])addActor(event.actorId);
    for(const item of Object.values(checks)){
      addActor(item?.recordedBy);
      for(const line of asArray(item?.history))addActor(line?.actorId);
    }
    for(const item of Object.values(stages)){
      addActor(item?.actorId);
      addActor(item?.confirmedBy);
      for(const line of asArray(item?.history))addActor(line?.actorId);
    }
    const people=actorIds.size?await this.prisma.user.findMany({
      where:{id:{in:[...actorIds]}},select:{id:true,fullName:true},
    }):[];
    const actors=Object.fromEntries(people.map(person=>[person.id,person.fullName]));
    return {checks,stages,approvals,approvalCurrent:!!latest && latest.snapshot===snapshot,
      actors,events:record?.events??[]};
  }
  async act(user: AuthUser, schoolId: string, date: string, mealType: string, body: any) {
    const s = await this.scope(user,schoolId,date,mealType);
    if (!body || typeof body !== 'object') throw new BadRequestException('Dữ liệu không hợp lệ.');
    const {action,itemId} = body;
    const note = typeof body.note === 'string' ? body.note.trim() : '';
    if (note.length < 5 || note.length > 1000) throw new BadRequestException('Ghi chú phải có từ 5 đến 1000 ký tự.');
    if (!['check_report','check_confirm','check_revision','check_reopen','stage_report','stage_confirm','stage_arrival_confirm','stage_arrival_resolve','stage_reopen','meal_confirm','sample_dispose','sample_hold'].includes(action)) throw new BadRequestException('Thao tác không hợp lệ.');
    if (action.startsWith('check_') && !checkIds.includes(itemId)) throw new BadRequestException('Mục kiểm thực không hợp lệ.');
    if (action.startsWith('stage_') && !stages.includes(itemId)) throw new BadRequestException('Mốc vận hành không hợp lệ.');
    // Kiểm thực, xuất bếp, ra món và phục vụ là trách nhiệm của bếp thực hiện.
    // BGH xem hồ sơ trường của mình, không phê duyệt hồ sơ tác nghiệp của bếp.
    if (['check_confirm','check_revision','stage_confirm','meal_confirm'].includes(action))
      throw new ForbiddenException('BGH không duyệt nghiệp vụ vận hành của bếp. Bếp tự ghi nhận; hồ sơ và lịch sử được lưu để BGH giám sát.');
    if (['stage_arrival_confirm','stage_arrival_resolve'].includes(action) &&
        (user.role !== 'CENTRAL_KITCHEN' || user.kitchenId !== s.kitchenId))
      throw new ForbiddenException('Chỉ bếp trung tâm trực tiếp phục vụ trường được xác nhận mốc Đến trường.');
    if (['check_reopen','stage_reopen'].includes(action) &&
      !['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(user.role))
      throw new ForbiddenException('Chỉ đơn vị đã ghi nhận được mở điều chỉnh nghiệp vụ của mình.');
    if ((action === 'check_report' || action === 'stage_report') && !['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(user.role)) throw new ForbiddenException('Chỉ bếp được báo cáo.');
    // A centrally supplied school receives FINISHED MEALS, not raw ingredients.
    // Food-safety checks belong to the producing kitchen only.
    if (action === 'check_report' && user.kitchenId !== s.kitchenId)
      throw new ForbiddenException('Kiểm thực nguyên liệu, chế biến và lưu mẫu thuộc bếp trực tiếp sản xuất. Nhà trường chỉ tiếp nhận món ăn thành phẩm.');
    if (action === 'stage_report' && itemId === 'DISPATCHED' && user.kitchenId !== s.kitchenId)
      throw new ForbiddenException('Chỉ bếp chế biến được ghi nhận xuất món thành phẩm khỏi bếp.');
    const sampleLifecycle=['sample_dispose','sample_hold'].includes(action);
    const lateReason = sampleLifecycle ? '' : validateSupervisionWriteDate(date,body);
    try {
      const result=await this.prisma.$transaction(async tx => {
      await tx.supervisionMeal.upsert({where:this.key(s),create:{...s,checks:{},stages:{},approvals:[]},update:{}});
      const current = await tx.supervisionMeal.findUniqueOrThrow({where:this.key(s)});
      const checks = asObject(current.checks), journey = asObject(current.stages), approvals = asArray(current.approvals);
      const eventId = randomUUID();
      const entry = {id:eventId,actorId:user.sub,actorRole:user.role,at:new Date().toISOString(),note,...(lateReason?{lateReason}:{})};
      // Hồ sơ xác nhận tổng thể từ phiên bản cũ vẫn được giữ trong lịch sử.
      // Không khóa nghiệp vụ bếp dựa trên lần phê duyệt BGH trước đây.
      if(sampleLifecycle){
        const inspection=checks['food_sample']?.inspection;
        if(!inspection || !Array.isArray(inspection.dishes) || inspection.dishes.length===0)throw new ConflictException('Chưa có hồ sơ lấy mẫu đã ghi nhận.');
        if(action==='sample_dispose' && (!['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(user.role) || user.kitchenId !== s.kitchenId))
          throw new ForbiddenException('Chỉ nhân viên thuộc bếp lưu mẫu mới được ghi nhận hủy mẫu.');
        if(action==='sample_hold'){
          const holds=await tx.supervisionEvent.findMany({where:{mealId:current.id,action:{in:['sample_hold','sample_dispose']}}});
          if(holds.some(row=>row.action==='sample_hold'))throw new ConflictException('Đã có yêu cầu giữ mẫu; không được tự hủy.');
          if(holds.some(row=>row.action==='sample_dispose'))throw new ConflictException('Một phần mẫu đã bị hủy; không thể ghi nhận giữ mẫu toàn bộ hồi tố. Cần lập biên bản riêng.');
          await tx.supervisionEvent.create({data:{id:eventId,mealId:current.id,actorId:user.sub,actorRole:user.role,action,itemId:'food_sample',payload:{note}}});
          return {success:true,id:eventId};
        }
        const dishId=typeof body.dishId==='string'?body.dishId:'';
        const sample=inspection.dishes.find((line:any)=>line.dishId===dishId);
        if(!sample)throw new BadRequestException('Món lấy mẫu không thuộc hồ sơ này.');
        if(body.noHoldConfirmed!==true)throw new BadRequestException('Phải xác nhận không có nghi ngờ ngộ độc hoặc yêu cầu giữ mẫu trước khi hủy.');
        const disposedBy=typeof body.disposedBy==='string'?body.disposedBy.trim():'';
        if(disposedBy.length<2||disposedBy.length>200)throw new BadRequestException('Cần ghi rõ người thực hiện hủy mẫu.');
        const taken=new Date(sample.takenAt+':00+07:00').getTime();
        const now=Date.now();
        if(!Number.isFinite(taken)||now-taken<24*60*60*1000)
          throw new ConflictException('Mẫu chưa đủ 24 giờ kể từ khi lấy; không được hủy.');
        const prior=await tx.supervisionEvent.findMany({where:{mealId:current.id,action:{in:['sample_dispose','sample_hold']}}});
        if(prior.some(row=>row.action==='sample_hold'))throw new ConflictException('Đang có yêu cầu giữ mẫu; không được hủy.');
        if(prior.some(row=>row.action==='sample_dispose' && asObject(row.payload).dishId===dishId))
          throw new ConflictException('Mẫu món này đã ghi nhận hủy.');
        await tx.supervisionEvent.create({data:{id:eventId,mealId:current.id,actorId:user.sub,actorRole:user.role,
          action:'sample_dispose',itemId:dishId,payload:{dishId,dishName:sample.dishName,disposedBy,disposedAt:new Date().toISOString(),
            note,noHoldConfirmed:true}}});
        return {success:true,id:eventId};
      }
      if (action === 'check_report') {
        if (checks[itemId] && !['revision_requested'].includes(checks[itemId].status)) throw new ConflictException('Mục đã báo cáo.');
        // Internal CanTinSo inspection reference. Do not claim it is an external
        // laboratory sample number or an officially issued certificate.
        // Older clients may omit it; the server then allocates one from the
        // already-unique event UUID, with no extra counter or DB migration.
        const kindTag:Record<string,string>={
          ingredient_receipt:'KT1',processing:'KT2',before_serving:'KT3',food_sample:'LM',
        };
        const generatedRef='CTS-'+(kindTag[itemId]??'GS')+'-'+s.serviceDate.toISOString().slice(0,10).replaceAll('-','')
          +'-'+eventId.replaceAll('-','').slice(0,12).toUpperCase();
        const evidenceReference=typeof body.evidenceRef==='string'&&body.evidenceRef.trim()
          ? body.evidenceRef.trim():generatedRef;
        if(evidenceReference.length>180)
          throw new BadRequestException('Mã hồ sơ vượt độ dài cho phép.');
        if (itemId === 'ingredient_receipt') {
          if (!Array.isArray(body.ingredientReceipts) || body.ingredientReceipts.length === 0 || body.ingredientReceipts.length > 100)
            throw new BadRequestException('Cần chọn nguyên liệu tiếp nhận từ kho.');
          const ids = body.ingredientReceipts.map((line:any) => line?.itemId);
          if (ids.some((id:any) => typeof id !== 'string') || new Set(ids).size !== ids.length)
            throw new BadRequestException('Lô nguyên liệu không hợp lệ hoặc bị trùng.');
          const lots = await tx.inventoryLot.findMany({
            where:{kitchenId:s.kitchenId,id:{in:ids}},
            include:{ingredient:{select:{name:true}},supplier:{select:{name:true,contactName:true,phone:true}}},
          });
          if (lots.length !== ids.length) throw new BadRequestException('Lô nguyên liệu không thuộc bếp phục vụ trường đang giám sát.');
          const previousReceipt=checks[itemId];
          if(previousReceipt?.inventoryPosted)
            throw new ConflictException('Nguyên liệu đã ghi giảm tồn ở hồ sơ trước. Không được trừ kho lần hai; cần lập chứng từ điều chỉnh riêng.');
          if(previousReceipt?.status==='revision_requested' && previousReceipt.inventoryWorkflow!=='VOUCHER_AT_DISPATCH')
            throw new ConflictException('Hồ sơ đã xuất tồn theo quy trình cũ; cần đối chiếu và điều chỉnh bằng chứng từ riêng.');
          const normalized = body.ingredientReceipts.map((line:any)=>{
            const lot=lots.find(item=>item.id===line.itemId)!;
            const displayQuantity=Number(line.quantity);
            const displayUnit=typeof line.unit==='string'&&line.unit.trim()?line.unit.trim():lot.unit;
            const unitKey=(unit:string)=>unit.toLowerCase();
            const factor=(unit:string):number|null=>{
              const key=unitKey(unit);
              if(key==='mg')return 0.001;
              if(key==='g'||key==='ml')return 1;
              if(key==='kg'||key==='l'||key==='lít'||key==='lit')return 1000;
              return null;
            };
            const group=(unit:string)=>['mg','g','kg'].includes(unitKey(unit))?'mass':['ml','l','lít','lit'].includes(unitKey(unit))?'volume':null;
            const sameUnit=unitKey(displayUnit)===unitKey(lot.unit);
            if(!sameUnit && (!group(displayUnit)||group(displayUnit)!==group(lot.unit)))
              throw new BadRequestException('Đơn vị thực nhận không tương thích với lô nguyên liệu.');
            const quantity= sameUnit ? displayQuantity : displayQuantity*(factor(displayUnit)!/factor(lot.unit)!);
            const normalizedQuantity=Math.round(quantity*1000)/1000;
            if (!Number.isFinite(displayQuantity)||displayQuantity<=0||!Number.isFinite(quantity)||normalizedQuantity<=0||
                Math.abs(quantity-normalizedQuantity)>0.0000001||normalizedQuantity>Number(lot.remainingQty)+0.0000001)
              throw new BadRequestException('Số lượng nguyên liệu không hợp lệ hoặc vượt tồn khả dụng; chỉ lưu tối đa ba chữ số thập phân theo đơn vị kho.');
            const today=vietnamServiceDate();
            if(lot.status!=='AVAILABLE'||Number(lot.remainingQty)<=0)
              throw new ConflictException('Lô không còn đủ điều kiện sử dụng trong kho.');
            if(lot.expiryDate && (lot.expiryDate.toISOString().slice(0,10)<date || lot.expiryDate.toISOString().slice(0,10)<today))
              throw new ConflictException('Lô hết hạn tại ngày bữa ăn hoặc ngày thực hiện, không được đưa vào chế biến.');
            if (lot.receivedAt > new Date(date+'T23:59:59.999Z'))
              throw new BadRequestException('Lô chưa được tiếp nhận tại ngày bữa ăn.');
            const documentsStatus=line.documentsStatus;
            const sensoryStatus=line.sensoryStatus;
            const storageCondition=typeof line.storageCondition==='string'?line.storageCondition.trim():'';
            const handling=typeof line.handling==='string'?line.handling.trim():'';
            if(!['pass','fail'].includes(documentsStatus)||!['pass','fail'].includes(sensoryStatus))
              throw new BadRequestException('Phải ghi Đạt/Không đạt cho chứng từ và cảm quan từng lô nguyên liệu.');
            if(!storageCondition||storageCondition.length>500||!handling||handling.length>1000)
              throw new BadRequestException('Cần ghi điều kiện bảo quản và biện pháp xử lý/ghi chú từng lô.');
            return {itemId:lot.id,ingredientName:lot.ingredient.name,lotCode:lot.lotCode,
              supplierName:lot.supplier.name,supplierContact:lot.supplier.contactName || lot.supplier.phone || '',
              expiresAt:lot.expiryDate?.toISOString().slice(0,10) ?? '',
              quantity:normalizedQuantity,unit:lot.unit,displayQuantity,displayUnit,
              documentsStatus,sensoryStatus,storageCondition,handling};
          });
          body.ingredientReceipts=normalized;
        }
        let inspection: ReturnType<typeof validateFoodSafetyForm> | undefined;
        if(['processing','before_serving','food_sample'].includes(itemId)){
          const plan=await tx.mealPlan.findUnique({
            where:{schoolId_serviceDate_mealType:{schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType as 'BREAKFAST'|'LUNCH'|'SNACK'}},
            include:{servingLock:{select:{snapshot:true}},revisions:{where:{status:'APPROVED'},orderBy:{revisionNo:'desc'},take:1,
              include:{items:{include:{dishVersion:{include:{dish:true}}}},ageGroups:{select:{plannedServings:true}}}}}
          });
          const dishes=plan?.revisions[0]?.items.filter(item=>lockedMealDemand(plan?.servingLock).items.some(selected=>selected.revisionItemId===item.id&&selected.servings>0)).map(item=>({id:item.id,name:item.dishVersion.dish.name}))??[];
          const plannedServings=lockedMealDemand(plan?.servingLock).servings;
          inspection=validateFoodSafetyForm(itemId as 'processing'|'before_serving'|'food_sample',body.inspection,dishes,date,plannedServings);
          if(itemId==='food_sample' && inspection.notApplicable!==true){
            const cooking=asObject(checks.processing?.inspection);
            if(!Array.isArray(cooking.dishes))
              throw new ConflictException('Cần ghi kiểm thực bước 2 và thời điểm chế biến xong trước khi lấy mẫu.');
            for(const line of inspection.dishes){
              const cooked=cooking.dishes.find((item:any)=>item.dishId===line.dishId);
              const takenAt=typeof line.takenAt==='string'?Date.parse(line.takenAt+':00+07:00'):NaN;
              const cookedAt=typeof cooked?.cookedAt==='string'?Date.parse(cooked.cookedAt+':00+07:00'):NaN;
              if(!Number.isFinite(takenAt)||!Number.isFinite(cookedAt)||takenAt<cookedAt)
                throw new BadRequestException('Thời điểm lấy mẫu phải sau khi chế biến xong món '+line.dishName+'.');
            }
          }
          if(itemId==='food_sample' && journey.DISPATCHED){
            const dispatchedAt=Date.parse(journey.DISPATCHED.at);
            const sampleLines: {takenAt?:string}[] = inspection.dishes;
            if(inspection.notApplicable!==true && sampleLines.some(line=>typeof line.takenAt==='string' && Date.parse(line.takenAt+':00+07:00')>dispatchedAt))
              throw new BadRequestException('Không thể ghi nhận mẫu lấy sau khi đã xuất bếp. Cần rà soát hồ sơ vận hành.');
          }
          if(itemId==='food_sample' && checks.before_serving?.inspection?.dishes){
            for(const sample of inspection.dishes){
              const served=checks.before_serving.inspection.dishes.find((line:any)=>line.dishId===sample.dishId);
              if(typeof served?.servedAt==='string' && typeof sample.takenAt==='string' && sample.takenAt>served.servedAt)
                throw new BadRequestException('Mẫu '+sample.dishName+' phải được lấy trước thời điểm bắt đầu ăn.');
            }
          }
          if(itemId==='before_serving' && checks.food_sample?.inspection?.dishes){
            for(const served of inspection.dishes){
              const sample=checks.food_sample.inspection.dishes.find((line:any)=>line.dishId===served.dishId);
              if(typeof sample?.takenAt==='string' && typeof served.servedAt==='string' && sample.takenAt>served.servedAt)
                throw new BadRequestException('Đã ghi lấy mẫu '+served.dishName+' sau giờ bắt đầu ăn. Cần rà soát lại hồ sơ.');
            }
          }
        }
        const ingredientPass=itemId==='ingredient_receipt' && Array.isArray(body.ingredientReceipts)
          ? body.ingredientReceipts.every((line:any)=>line.documentsStatus==='pass' && line.sensoryStatus==='pass')
          : undefined;
        // Stage 1 validates the approved per-serving recipe and available warehouse inventory.
        // No stock movement is posted until the ISSUE voucher is created at dispatch.
        let intakeContext:{schoolName:string|null;ageGroupNames:string[]}={schoolName:null,ageGroupNames:[]};
        if(itemId==='ingredient_receipt' && ingredientPass===true){
          const oldIssue=await tx.stockVoucher.findFirst({where:{
            kitchenId:s.kitchenId,schoolId:s.schoolId,serviceDate:s.serviceDate,
            mealType:s.mealType,kind:'ISSUE',
          },select:{id:true}});
          if(oldIssue)throw new ConflictException('Bữa này đã có phiếu xuất kho. Hãy đối chiếu chứng từ, không kiểm nhận lại để trừ tồn hai lần.');
          const [school,plan]=await Promise.all([
            tx.school.findUnique({where:{id:s.schoolId},select:{name:true}}),
            tx.mealPlan.findUnique({
              where:{schoolId_serviceDate_mealType:{schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType as MealType}},
              select:{
                servingLock:{select:{snapshot:true}},
                revisions:{
                  where:{status:'APPROVED'},
                  orderBy:{revisionNo:'desc'},take:1,
                  select:{
                    ageGroups:{select:{ageGroupId:true,ageGroup:{select:{name:true}}}},
                    items:{select:{
                      id:true,
                      dishVersion:{select:{
                        dish:{select:{name:true}},
                        ingredients:{select:{
                          ingredientId:true,quantity:true,unitCode:true,
                          ingredient:{select:{name:true,unit:true}},
                        }},
                      }},
                    }},
                  },
                },
              },
            }),
          ]);
          const revision=plan?.revisions[0];
          const locked=lockedMealDemand(plan?.servingLock);
          if(!revision || !revision.items.length || !locked.locked || locked.servings<=0)
            throw new ConflictException('Bữa ăn chưa chốt số suất hợp lệ. Bếp cần chốt số suất phụ huynh đã chọn trước khi tiếp nhận nguyên liệu.');
          intakeContext={schoolName:school?.name??null,ageGroupNames:revision.ageGroups.map(g=>g.ageGroup.name)};
          const required=new Map<string,{name:string;unit:string;quantity:number}>();
          // Only the selected dishes in the immutable lock contribute to
          // requirements. No default dish and no plannedServings fallback.
          const counts=new Map(locked.items.map(row=>[row.revisionItemId,row.servings]));
          for(const item of revision.items.filter(row=>(counts.get(row.id)??0)>0)){
            const portions=counts.get(item.id)??0;
            if(!item.dishVersion.ingredients.length)
              throw new ConflictException('Món '+item.dishVersion.dish.name+' chưa có công thức định lượng. Hãy hoàn thiện công thức trước khi kiểm nhận.');
            for(const ingredient of item.dishVersion.ingredients){
              let quantity:number;
              try{quantity=canonicalQuantity(Number(ingredient.quantity)*portions,ingredient.unitCode,ingredient.ingredient.unit).quantity;}
              catch{throw new ConflictException('Không quy đổi được định lượng '+ingredient.ingredient.name+'. Hãy kiểm tra đơn vị trong công thức.');}
              if(!Number.isFinite(quantity)||quantity<=0)
                throw new ConflictException('Định lượng '+ingredient.ingredient.name+' trong công thức không hợp lệ.');
              const row=required.get(ingredient.ingredientId);
              required.set(ingredient.ingredientId,{name:ingredient.ingredient.name,unit:ingredient.ingredient.unit,quantity:(row?.quantity??0)+quantity});
            }
          }
          if(!required.size)
            throw new ConflictException('Bản chốt không có nguyên liệu hợp lệ để đối chiếu. Cần kiểm tra công thức món đã được chọn.');
          const ingredientIds=[...required.keys()];
          const eligibleLots=await tx.inventoryLot.findMany({
            where:{kitchenId:s.kitchenId,ingredientId:{in:ingredientIds},status:'AVAILABLE',remainingQty:{gt:0},
              receivedAt:{lte:new Date(date+'T23:59:59.999Z')}},
            select:{ingredientId:true,remainingQty:true,expiryDate:true},
          });
          const today=vietnamServiceDate();
          const normalized=body.ingredientReceipts as Array<{itemId:string;quantity:number}>;
          const selectedLots=await tx.inventoryLot.findMany({
            where:{id:{in:normalized.map(l=>l.itemId)},kitchenId:s.kitchenId},
            select:{id:true,ingredientId:true},
          });
          const selectedIngredientByLot=new Map(selectedLots.map(l=>[l.id,l.ingredientId]));
          for(const [ingredientId,requirement] of required){
            const needed=Math.ceil((requirement.quantity-0.000000001)*1000)/1000;
            const available=eligibleLots.filter(l=>l.ingredientId===ingredientId&&
              (!l.expiryDate||(l.expiryDate.toISOString().slice(0,10)>=date&&l.expiryDate.toISOString().slice(0,10)>=today)))
              .reduce((sum,l)=>sum+Number(l.remainingQty),0);
            const chosen=normalized.filter(l=>selectedIngredientByLot.get(l.itemId)===ingredientId)
              .reduce((sum,l)=>sum+l.quantity,0);
            if(available+0.000001<needed)
              throw new ConflictException('Kho không đủ '+requirement.name+': cần '+needed+' '+requirement.unit+
                ', còn '+Math.round(available*1000)/1000+' '+requirement.unit+
                '. Vui lòng nhập kho bổ sung trước khi kiểm nhận nguyên liệu.');
            if(chosen+0.000001<needed)
              throw new BadRequestException('Chưa chọn đủ '+requirement.name+' cho số suất ăn đã duyệt: cần '+needed+
                ' '+requirement.unit+', đã chọn '+Math.round(chosen*1000)/1000+' '+requirement.unit+
                '. Hãy chọn thêm lô hoặc nhập kho nếu không đủ.');
          }
        }
        const inventoryReceiptFlags=itemId==='ingredient_receipt'
          ? {inventoryWorkflow:'VOUCHER_AT_DISPATCH',inventoryPosted:false,...intakeContext}
          : {};
        const evidence={evidenceRef:evidenceReference,ingredientReceipts:body.ingredientReceipts??[],...(inspection?{inspection}:{}),...(ingredientPass!==undefined?{ingredientPass}:{}),...inventoryReceiptFlags};
        if (checks[itemId] && checks[itemId].status !== 'revision_requested')
          throw new ConflictException('Hồ sơ đã được lưu. Hãy mở điều chỉnh và ghi lý do trước khi cập nhật.');
        if(checks[itemId]?.status==='revision_requested' && !((ingredientPass===false)||(inspection?.isPass===false))) {
          requireRemediationEvidence(checks[itemId],inspection,note);
        }
        const hasIssue=ingredientPass===false || inspection?.isPass===false;
        const status=hasIssue?'reported':'confirmed';
        checks[itemId] = {status,recordedAt:entry.at,recordedBy:user.sub,recordedByRole:user.role,
          needsAttention:hasIssue,...evidence,
          history:[...(checks[itemId]?.history??[]),{...entry,action:'report',status,...evidence,needsAttention:hasIssue}]};
      } else if (action === 'check_reopen') {
        if (user.kitchenId !== s.kitchenId)
          throw new ForbiddenException('Chỉ nhân viên của bếp phụ trách được sửa kiểm thực.');
        if (!['confirmed','reported'].includes(checks[itemId]?.status))
          throw new ConflictException('Chỉ được mở điều chỉnh hồ sơ kiểm thực đã lưu.');
        if (note.length<10) throw new BadRequestException('Cần ghi lý do điều chỉnh tối thiểu 10 ký tự.');
        if(itemId==='ingredient_receipt' && checks[itemId]?.inventoryPosted===true)
          throw new ConflictException('Hồ sơ đã ghi giảm tồn. Muốn sửa nguyên liệu/số lượng phải lập phiếu điều chỉnh kho riêng; không được trừ lại.');
        checks[itemId]={...checks[itemId],status:'revision_requested',history:[...(checks[itemId].history??[]),{...entry,action:'reopen',status:'revision_requested'}]};
      } else if (action === 'check_confirm' || action === 'check_revision') {
        if (checks[itemId]?.status !== 'reported') throw new ConflictException('Mục chưa chờ xác nhận.');
        if(action==='check_confirm' && checks[itemId]?.ingredientPass===false)
          throw new ConflictException('Lô nguyên liệu có kết quả Không đạt. BGH phải yêu cầu bổ sung/xử lý trước khi xác nhận.');
        if(action==='check_confirm' && checks[itemId]?.ingredientPass===undefined && itemId==='ingredient_receipt')
          throw new ConflictException('Báo cáo bước 1 theo mẫu cũ chưa có đánh giá cảm quan/chứng từ. Cần yêu cầu bổ sung.');
        if(action==='check_confirm' && checks[itemId]?.inspection?.isPass===false)
          throw new ConflictException('Kết quả kiểm tra có nội dung Không đạt. BGH phải yêu cầu bổ sung/xử lý, không được xác nhận đạt.');
        if(action==='check_confirm' && ['processing','before_serving','food_sample'].includes(itemId) && !checks[itemId]?.inspection)
          throw new ConflictException('Báo cáo theo mẫu cũ thiếu thông tin kiểm thực. BGH cần yêu cầu bổ sung trước khi xác nhận.');
        const status = action === 'check_confirm' ? 'confirmed' : 'revision_requested';
        checks[itemId] = {...checks[itemId],status,history:[...checks[itemId].history,{...entry,action:action==='check_confirm'?'confirm':'request_revision',status}]};
      } else if (action === 'stage_report') {
        requireSafeMealForStage(itemId,checks);
        const previousStage=journey[itemId];
        if (previousStage && !previousStage.revisionRequested) throw new ConflictException('Mốc đã lưu. Hãy mở điều chỉnh và nêu lý do trước khi báo cáo lại.');
        const kitchenKind=(await tx.kitchen.findUnique({where:{id:s.kitchenId},select:{type:true}}))?.type;
        const required = stageOrderFor(kitchenKind === 'CENTRAL' ? 'CENTRAL' : 'SCHOOL');
        if (!required.includes(itemId) || (!previousStage && required.find(x=>!journey[x])!==itemId)) throw new ConflictException('Cần báo cáo mốc theo thứ tự.');
        if (itemId === 'ARRIVED') throw new ForbiddenException('Mốc Đến trường được bếp trung tâm xác nhận qua phiếu giao nhận riêng, không sử dụng thao tác báo cáo mốc thông thường.');
        if (!canKitchenRecordStage(user.role,user.kitchenId,s.kitchenId,
          kitchenKind==='CENTRAL'?'CENTRAL':'SCHOOL',itemId))
          throw new ForbiddenException('Chỉ bếp trực tiếp chế biến được ghi nhận Ra món, Sẵn sàng phục vụ và Xuất bếp.');
        let dispatchReport;
        let voucherNumbers:string[]=[];
        if (itemId === 'DISPATCHED') {
          const plan=await tx.mealPlan.findUnique({
            where:{schoolId_serviceDate_mealType:{schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType as 'BREAKFAST'|'LUNCH'|'SNACK'}},
            include:{servingLock:{select:{snapshot:true}},revisions:{where:{status:'APPROVED'},orderBy:{revisionNo:'desc'},take:1,
              include:{items:{include:{dishVersion:{include:{dish:true}}}},ageGroups:{select:{plannedServings:true}}}}},
          });
          const revision=plan?.revisions[0];
          dispatchReport=validateDispatchStageReport(body,
            revision?.items.filter(row=>lockedMealDemand(plan?.servingLock).items.some(selected=>selected.revisionItemId===row.id&&selected.servings>0)).map(row=>({id:row.id,name:row.dishVersion.dish.name}))??[],
            lockedMealDemand(plan?.servingLock).servings,true);
          if(dispatchReport.hasIssue)
            throw new ConflictException('Phiếu xuất bếp có chênh lệch/bất thường. Cần xử lý và kiểm tra lại trước khi xuất thực tế.');
          const [hh,mm]=dispatchReport.dispatchTime.split(':').map(Number);
          const dispatchAt=new Date(s.serviceDate);
          dispatchAt.setUTCHours(hh-7,mm,0,0);
          verifySamplesBeforeDispatch(checks.food_sample,checks.processing,dispatchAt);
          const intake=asObject(checks.ingredient_receipt);
          if(intake.status!=='confirmed'||intake.ingredientPass!==true)
            throw new ConflictException('Kiểm thực bước 1 chưa đạt. Bếp phải ghi nhận nguyên liệu đạt trước khi xuất bếp.');
          // Dispatch and the stock ISSUE voucher are one atomic posting operation.
          // Existing RECEIPT_DEDUCT records were already debited: preserve that legacy path.
          const legacyDebit=intake.inventoryWorkflow==='RECEIPT_DEDUCT'&&intake.inventoryPosted===true;
          const newDebit=intake.inventoryWorkflow==='VOUCHER_AT_DISPATCH'&&intake.inventoryPosted===false;
          if(!legacyDebit&&!newDebit)
            throw new ConflictException('Hồ sơ kiểm thực bước 1 không thuộc quy trình xuất kho hợp lệ. Cần đối chiếu lịch sử kho trước khi xuất bếp.');
          const lines=asArray(intake.ingredientReceipts);
          if(!lines.length)throw new ConflictException('Không tìm thấy nguyên liệu đã ghi nhận ở Kiểm thực bước 1.');
          const reportHistory=asArray(intake.history);
          const checkEventId=String(reportHistory.filter((r:any)=>r.action==='report').at(-1)?.id??'');
          if(!/^[0-9a-f-]{36}$/i.test(checkEventId))
            throw new ConflictException('Hồ sơ kiểm thực chưa có mã tham chiếu để tạo phiếu kho.');
          const prefix='KTXB-'+checkEventId.slice(0,18)+'-';
          const existing=await tx.stockVoucher.findMany({where:{kitchenId:s.kitchenId,
            kind:'ISSUE',schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType}});
          if(existing.length){
            if(newDebit)throw new ConflictException('Đã có phiếu xuất kho cho bữa ăn này trong khi kiểm thực chưa ghi xuất. Cần đối chiếu chứng từ để tránh ghi giảm tồn hai lần.');
            if(existing.length!==lines.length || existing.some(row=>
              !lines.some((line:any,index:number)=>row.number===prefix+(index+1)&&
                row.lotId===line.itemId&&Number(row.quantity)===Number(line.quantity))))
              throw new ConflictException('Phiếu xuất kho cho bữa ăn đã tồn tại hoặc không khớp Kiểm thực bước 1. Không thể ghi giảm tồn hai lần.');
            voucherNumbers=existing.map(row=>row.number);
          }else{
            const schoolName=typeof intake.schoolName==='string'?intake.schoolName:null;
            const ageGroupNames=Array.isArray(intake.ageGroupNames)?intake.ageGroupNames.filter((name:unknown)=>typeof name==='string'):[];
            const mealName=({BREAKFAST:'bữa sáng',LUNCH:'bữa trưa',DINNER:'bữa tối',SNACK:'bữa phụ'} as Record<string,string>)[mealType]??'bữa ăn';
            for(const [index,line] of lines.entries()){
              const number=prefix+(index+1);
              if(newDebit){
                const lot=await tx.inventoryLot.findFirst({where:{id:line.itemId,kitchenId:s.kitchenId},
                  select:{remainingQty:true,status:true,expiryDate:true}});
                const quantity=Number(line.quantity);
                if(!lot||lot.status!=='AVAILABLE'||!Number.isFinite(quantity)||quantity<=0||
                    Number(lot.remainingQty)+0.0000001<quantity||
                    (lot.expiryDate&&(lot.expiryDate.toISOString().slice(0,10)<date || lot.expiryDate.toISOString().slice(0,10)<vietnamServiceDate())))
                  throw new ConflictException('Tồn nguyên liệu đã thay đổi hoặc lô không còn đủ điều kiện. Hãy nhập kho bổ sung, kiểm tra lại trước khi xuất bếp.');
                const changed=await tx.inventoryLot.updateMany({
                  where:{id:line.itemId,kitchenId:s.kitchenId,status:'AVAILABLE',remainingQty:{gte:quantity}},
                  data:{remainingQty:{decrement:quantity},...(Number(lot.remainingQty)===quantity?{status:'DEPLETED' as const}:{})},
                });
                if(changed.count!==1)
                  throw new ConflictException('Tồn kho không đủ khi lập phiếu xuất; giao dịch đã được hủy. Vui lòng kiểm tra và nhập kho bổ sung.');
                const posted=await tx.stockVoucher.create({data:{
                  kitchenId:s.kitchenId,number,kind:'ISSUE',lotId:line.itemId,
                  schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType,
                  quantity:new Prisma.Decimal(quantity),unit:line.unit,postedById:user.sub,
                  inspection:{origin:'SUPERVISION_INTAKE',source:'KIEM_THUC_BUOC_1',checkEventId,
                    supervisionMealId:current.id,dispatchEventId:eventId,evidenceRef:intake.evidenceRef,
                    documentsStatus:line.documentsStatus,sensoryStatus:line.sensoryStatus,
                    stockDeductedAtStep1:false},
                }});
                await tx.traceEvent.create({data:{
                  lotId:line.itemId,eventType:'ISSUED',actorId:user.sub,
                  description:'Ghi nhận nguyên liệu sử dụng cho '+mealName+' ngày '+date.slice(8,10)+'/'+date.slice(5,7)+'/'+date.slice(0,4),
                  metadata:{kind:'SUPERVISION_INTAKE',action:'DISPATCH_STOCK_VOUCHER_POSTED',
                    voucherId:posted.id,voucherNumber:number,checkEventId,supervisionMealId:current.id,
                    dispatchEventId:eventId,schoolId:s.schoolId,schoolName,ageGroupNames,
                    serviceDate:date,mealType,quantity,unit:line.unit,
                    beforeQty:Number(lot.remainingQty),afterQty:Math.round((Number(lot.remainingQty)-quantity)*1000)/1000,
                    stockDeductedAtStep1:false},
                }});
                voucherNumbers.push(number);
              }else{
                const posted=await tx.stockVoucher.create({data:{
                  kitchenId:s.kitchenId,number,kind:'ISSUE',lotId:line.itemId,
                  schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType,
                  quantity:new Prisma.Decimal(line.quantity),unit:line.unit,postedById:user.sub,
                  inspection:{origin:'SUPERVISION_INTAKE',source:'KIEM_THUC_BUOC_1',checkEventId,
                    supervisionMealId:current.id,dispatchEventId:eventId,evidenceRef:intake.evidenceRef,
                    documentsStatus:line.documentsStatus,sensoryStatus:line.sensoryStatus,stockDeductedAtStep1:true},
                }});
                await tx.traceEvent.create({data:{
                  lotId:line.itemId,eventType:'INSPECTED',actorId:user.sub,
                  description:'Tạo chứng từ xuất kho cho nguyên liệu đã trừ tồn tại Kiểm thực bước 1: '+number,
                  metadata:{action:'AUTO_STOCK_VOUCHER_CREATED',kind:'DOCUMENT_ONLY',
                    voucherId:posted.id,voucherNumber:number,checkEventId,
                    supervisionMealId:current.id,dispatchEventId:eventId,
                    schoolId:s.schoolId,serviceDate:date,mealType,
                    quantity:Number(line.quantity),unit:line.unit,stockDelta:0,stockDeductedAtStep1:true},
                }});
                voucherNumbers.push(number);
              }
            }
          }
          if(newDebit){checks.ingredient_receipt.inventoryPosted=true;checks.ingredient_receipt.inventoryPostedAt=entry.at;}

        }
        // For centrally delivered meals the school confirms arrival first;
        // the producing kitchen then records portioning and readiness.
        // School users never get producer permissions from schoolId alone.
        if (kitchenKind === 'CENTRAL' && ['PLATED','READY'].includes(itemId) &&
          (!journey.ARRIVED?.confirmed || !arrivalAllowsService(journey.ARRIVED.arrival) ||
            journey.ARRIVED.revisionRequested))
          throw new ConflictException('Bếp phải xác nhận món đến trường đạt trước khi ghi Ra món hoặc Sẵn sàng phục vụ.');
        let servingReport;
        if (itemId==='PLATED' || itemId==='READY') {
          const plan=await tx.mealPlan.findUnique({
            where:{schoolId_serviceDate_mealType:{schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType as 'BREAKFAST'|'LUNCH'|'SNACK'}},
            include:{servingLock:{select:{snapshot:true}},revisions:{where:{status:'APPROVED'},orderBy:{revisionNo:'desc'},take:1,
              include:{items:{include:{dishVersion:{include:{dish:true}}}},ageGroups:{select:{plannedServings:true}}}}},
          });
          const revision=plan?.revisions[0];
          servingReport=validateServingStageReport(body,itemId,
            revision?.items.filter(row=>lockedMealDemand(plan?.servingLock).items.some(selected=>selected.revisionItemId===row.id&&selected.servings>0)).map(row=>({id:row.id,name:row.dishVersion.dish.name}))??[],
            lockedMealDemand(plan?.servingLock).servings,date,true);
          // Validate against the approved plan AND the actual accepted handover.
          if (itemId==='PLATED' && kitchenKind==='CENTRAL') {
            const accepted=journey.ARRIVED.arrival;
            if(servingReport.actualServings>accepted.receivedServings)
              throw new BadRequestException('Số suất ra món không thể vượt số suất trường đã tiếp nhận.');
            if(servingReport.portionStartAt && accepted.arrivalTime &&
              servingReport.portionStartAt<accepted.arrivalTime)
              throw new BadRequestException('Giờ bắt đầu ra món không được trước giờ món ăn đến trường.');
          }
          if(itemId==='READY') {
            if(!journey.PLATED?.confirmed || journey.PLATED?.revisionRequested)
              throw new ConflictException('Bếp phải ghi nhận Ra món đạt và hoàn tất điều chỉnh trước khi Sẵn sàng phục vụ.');
            const platedTime=journey.PLATED?.serving?.occurredAt;
            if(typeof platedTime==='string' && body.occurredAt < platedTime)
              throw new ConflictException('Giờ Sẵn sàng phục vụ không được trước giờ Ra món.');
          }
        }
        if (itemId === 'READY' && (typeof body.photo !== 'string' || !/^data:image\/(jpeg|png|webp);base64,/.test(body.photo) || body.photo.length>1100000)) throw new BadRequestException('Cần ảnh thực tế hợp lệ tối đa 750 KB.');
        const needsAttention=(itemId==='PLATED' && servingReport?.hasIssue===true) || (itemId==='DISPATCHED' && dispatchReport?.hasIssue===true);
        journey[itemId] = {...entry,status:itemId,time:itemId==='DISPATCHED' ? dispatchReport!.dispatchTime : new Date().toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Ho_Chi_Minh'}),
          confirmed:!needsAttention,confirmedAt:!needsAttention?entry.at:undefined,confirmedBy:!needsAttention?user.sub:undefined,
          confirmedByRole:!needsAttention?user.role:undefined,needsAttention,
          photos:['READY','DISPATCHED'].includes(itemId)?[body.photo]:[],...(servingReport?{serving:servingReport}:{}),...(dispatchReport?{dispatch:dispatchReport,...(voucherNumbers.length?{stockVoucherNumbers:voucherNumbers,stockVoucherCreated:true}:{stockVoucherCreated:false})}:{}),
          history:[...(previousStage?.history??[]),...(previousStage?[{...previousStage,history:undefined}]:[])]};
      } else if (action === 'stage_arrival_confirm' || action === 'stage_arrival_resolve') {
        // The assigned producing central kitchen records arrival of finished meals.
        // This is not a raw-ingredient receipt; school administration has read-only oversight.
        if (itemId !== 'ARRIVED') throw new BadRequestException('Chỉ hỗ trợ xác nhận mốc Đến trường.');
        const kitchen = await tx.kitchen.findUnique({where:{id:s.kitchenId},select:{type:true}});
        if (kitchen?.type !== 'CENTRAL') throw new ConflictException('Bếp tại trường không có mốc Đến trường.');
        if (!journey.DISPATCHED?.confirmed || journey.DISPATCHED.revisionRequested) throw new ConflictException('Bếp trung tâm phải hoàn tất xuất món thành phẩm trước khi trường tiếp nhận.');
        const previous = journey.ARRIVED;
        if (action === 'stage_arrival_confirm' && previous) throw new ConflictException('Mốc Đến trường đã có hồ sơ. Vui lòng sử dụng chức năng Kiểm tra lại phiếu giao nhận khi có bất thường.');
        if (action === 'stage_arrival_resolve' && (!previous?.confirmed || arrivalAllowsService(previous.arrival)))
          throw new ConflictException('Chỉ được lập phiếu xử lý lại khi kết quả tiếp nhận trước đó chưa được chấp nhận.');
        const plan = await tx.mealPlan.findUnique({
          where:{schoolId_serviceDate_mealType:{schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType as 'BREAKFAST'|'LUNCH'|'SNACK'}},
          include: {
            servingLock: { select: { snapshot: true } },
            revisions: {
              where: { status: 'APPROVED' },
              orderBy: { revisionNo: 'desc' },
              take: 1,
              include: {
                items: { include: { dishVersion: { include: { dish: true } } } },
                ageGroups: { select: { plannedServings: true } },
              },
            },
          },
        });
        const revision = plan?.revisions[0];
        const dishes = revision?.items.filter(row=>lockedMealDemand(plan?.servingLock).items.some(selected=>selected.revisionItemId===row.id&&selected.servings>0)).map(row=>({id:row.id,name:row.dishVersion.dish.name}))??[];
        const plannedServings=lockedMealDemand(plan?.servingLock).servings;
        const arrival = validateArrivalReceipt(body,dishes,plannedServings,date,journey.DISPATCHED.at);
        journey.ARRIVED = {...entry,status:'ARRIVED',
          time:new Date().toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit',timeZone:'Asia/Ho_Chi_Minh'}),
          confirmed:true,confirmedAt:entry.at,confirmedBy:user.sub,confirmationNote:note,
          note,photos:arrival.photo?[arrival.photo]:[],arrival,
          history:previous?[...(previous.history??[]),{...previous,history:undefined}]:[]};
      } else if (action === 'stage_reopen') {
        if (itemId==='ARRIVED') throw new ForbiddenException('Phiếu Đến trường do bếp trung tâm xác nhận, sử dụng chức năng Kiểm tra lại phiếu giao nhận.');
        const kitchenKind=(await tx.kitchen.findUnique({where:{id:s.kitchenId},select:{type:true}}))?.type;
        if (!canKitchenRecordStage(user.role,user.kitchenId,s.kitchenId,
          kitchenKind==='CENTRAL'?'CENTRAL':'SCHOOL',itemId))
          throw new ForbiddenException('Chỉ bếp trực tiếp chế biến được mở điều chỉnh mốc của mình.');
        if (!journey[itemId] || journey[itemId].revisionRequested)
          throw new ConflictException('Mốc chưa có hồ sơ hoặc đang chờ cập nhật sau điều chỉnh.');
        if (note.length<10) throw new BadRequestException('Cần ghi lý do điều chỉnh tối thiểu 10 ký tự.');
        journey[itemId] = {...journey[itemId],confirmed:false,revisionRequested:true,
          reopenedAt:entry.at,reopenedBy:user.sub,reopenReason:note,
          history:[...(journey[itemId].history??[]),{...entry,action:'reopen'}]};
      } else if (action === 'stage_confirm') {
        if (!journey[itemId] || journey[itemId].confirmed || journey[itemId].revisionRequested) throw new ConflictException('Mốc chưa được bếp báo cáo bổ sung để xác nhận.');
        let arrival;
        if(itemId==='PLATED' && journey[itemId]?.serving?.hasIssue)
          throw new ConflictException('Phiếu Ra món còn sai lệch hoặc bất thường. BGH yêu cầu xử lý và báo cáo bổ sung, chưa được xác nhận.');
        if(itemId==='READY' && (!journey.PLATED?.confirmed || journey.PLATED?.revisionRequested))
          throw new ConflictException('Ra món chưa được BGH xác nhận.');
        if(itemId==='READY' && !journey[itemId]?.serving)
          throw new ConflictException('Thiếu phiếu sẵn sàng phục vụ. Yêu cầu báo cáo bổ sung.');
        if(itemId==='PLATED' && !journey[itemId]?.serving)
          throw new ConflictException('Thiếu phiếu ra món. Yêu cầu báo cáo bổ sung.');
        if(itemId==='ARRIVED'){
          const plan=await tx.mealPlan.findUnique({
            where:{schoolId_serviceDate_mealType:{schoolId:s.schoolId,serviceDate:s.serviceDate,mealType:s.mealType as 'BREAKFAST'|'LUNCH'|'SNACK'}},
            include: {
            servingLock: { select: { snapshot: true } },
            revisions: {
              where: { status: 'APPROVED' },
              orderBy: { revisionNo: 'desc' },
              take: 1,
              include: {
                items: { include: { dishVersion: { include: { dish: true } } } },
                ageGroups: { select: { plannedServings: true } },
              },
            },
          },
          });
          const revision=plan?.revisions[0];
          arrival=validateArrivalReceipt(body,revision?.items.filter(row=>lockedMealDemand(plan?.servingLock).items.some(selected=>selected.revisionItemId===row.id&&selected.servings>0)).map(row=>({id:row.id,name:row.dishVersion.dish.name}))??[],
            lockedMealDemand(plan?.servingLock).servings,date,journey.DISPATCHED?.at??entry.at);
        }
        journey[itemId] = {...journey[itemId],confirmed:true,confirmedAt:entry.at,confirmedBy:user.sub,confirmationNote:note,...(arrival?{arrival,photos:arrival.photo?[arrival.photo]:[]}: {})};
      } else {
        const kitchen = await tx.kitchen.findUnique({where:{id:s.kitchenId},select:{type:true}});
        const required = stageOrderFor(kitchen?.type==='CENTRAL'?'CENTRAL':'SCHOOL');
        if (checkIds.some(id=>checks[id]?.status!=='confirmed') || required.some(id=>!journey[id]?.confirmed)) throw new ConflictException('Chưa đủ điều kiện xác nhận tổng thể.');
        if (kitchen?.type==='CENTRAL' && !arrivalAllowsService(journey.ARRIVED?.arrival))
          throw new ConflictException('Phiếu giao nhận có vấn đề chưa xử lý, không được duyệt hoàn tất bữa ăn.');
        const snapshot = canonical({checks,journey});
        if (approvals.at(-1)?.snapshot===snapshot) throw new ConflictException('Đã xác nhận tổng thể.');
        approvals.push({...entry,snapshot});
      }
      const updated = await tx.supervisionMeal.update({where:this.key(s),data:{checks:checks as Prisma.InputJsonValue,stages:journey as Prisma.InputJsonValue,approvals:approvals as Prisma.InputJsonValue}});
      await tx.supervisionEvent.create({data:{id:eventId,mealId:updated.id,actorId:user.sub,actorRole:user.role,action,itemId:typeof itemId==='string'?itemId:'meal',payload:{note,...((['stage_arrival_confirm','stage_arrival_resolve'].includes(action) || (action==='stage_confirm' && itemId==='ARRIVED'))?{receivedServings:body.receivedServings,result:body.result,arrivalTime:body.arrivalTime,deliveryPerson:body.deliveryPerson,receiptChecked:true}:{}),...(action==='stage_report' && ['PLATED','READY'].includes(itemId)?{actualServings:journey[itemId]?.serving?.actualServings,occurredAt:journey[itemId]?.serving?.occurredAt}:{}),...(lateReason?{lateReason}:{})}}});
      return {success:true,id:eventId};
      },{isolationLevel:Prisma.TransactionIsolationLevel.Serializable});
      if(action==='stage_report'&&itemId==='DISPATCHED'){
        await this.notifications.forSchool('dispatch:'+result.id,s.schoolId,'DISPATCHED',
          'Suất ăn đã xuất bếp','Bếp đã ghi nhận xuất suất ăn đến trường. Vui lòng theo dõi giao nhận.',
          '/giam-sat',user.sub,'SCHOOL_ADMIN');
      }
      if(['stage_arrival_confirm','stage_arrival_resolve'].includes(action)){
        await this.notifications.forSchool('arrival:'+result.id,s.schoolId,'ARRIVED',
          'Suất ăn đã đến trường','Bếp đã xác nhận mốc Đến trường.',
          '/giam-sat',user.sub,'SCHOOL_ADMIN');
      }
      return result;
    } catch(error) {
      if(error instanceof Prisma.PrismaClientKnownRequestError && ['P2034','P2002'].includes(error.code))
        throw new ConflictException('Hồ sơ vừa được cập nhật bởi tài khoản khác. Vui lòng tải lại trang để thao tác trên dữ liệu mới nhất.');
      throw error;
    }
  }
}
