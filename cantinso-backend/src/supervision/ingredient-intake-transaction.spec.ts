import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import type { NotificationsService } from '../notifications/notifications.service';
import { vietnamServiceDate } from './supervision-date-policy';
import { SupervisionService } from './supervision.service';

const schoolId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const kitchenId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const lotId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const actorId='dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ingredientId='eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const actor={sub:actorId,email:'kitchen@example.test',role:'CENTRAL_KITCHEN',
  kitchenId,schoolId:null,wardId:null} as AuthUser;
const day=vietnamServiceDate();

function fixture(options:{stock?:number;expired?:boolean;legacyVoucher?:boolean;status?:'AVAILABLE'|'QUARANTINED';needed?:number}={}){
  let balance=new Prisma.Decimal(options.stock??5);
  let recordedChecks: Record<string,unknown>={};
  const events:{name:string;data:any}[]=[];
  const lot=()=>({id:lotId,kitchenId,ingredientId,lotCode:'LO-01',status:options.status??'AVAILABLE',
    unit:'kg',remainingQty:balance,
    expiryDate:options.expired?new Date('2020-01-01T00:00:00Z'):new Date('2035-01-01T00:00:00Z'),
    receivedAt:new Date('2020-01-01T00:00:00Z'),
    ingredient:{name:'Thịt gà'},supplier:{name:'NCC',contactName:null,phone:'0900000000'}});
  const tx={
    supervisionMeal:{
      upsert:async()=>({id:'meal-1'}),
      findUniqueOrThrow:async()=>({id:'meal-1',checks:recordedChecks,stages:{},approvals:[]}),
      update:async({data}:any)=>{recordedChecks=data.checks;return {id:'meal-1'}},
    },
    stockVoucher:{findFirst:async()=>options.legacyVoucher?{id:'voucher-1'}:null},
    school:{findUnique:async()=>({name:'Trường thực hành'})},
    mealPlan:{findUnique:async()=>({
      servingLock:{snapshot:{totalSelected:100,
        items:[{revisionItemId:'rev-item',servings:100}],
        ingredients:[{ingredientId,name:'Thịt gà',unitCode:'kg',quantity:options.needed??2}]}},
      revisions:[{
        ageGroups:[{ageGroupId:'group-1',ageGroup:{name:'Lớp 1–2'}}],
        items:[{id:'rev-item',dishVersion:{dish:{name:'Cơm gà'},ingredients:[{
          ingredientId,quantity:new Prisma.Decimal((options.needed??2)/100),unitCode:'kg',
          ingredient:{name:'Thịt gà',unit:'kg'},
        }]}}],
      }],
    })},
    inventoryLot:{
      findMany:async()=>[lot()],
      findFirst:async()=>lot(),
      updateMany:async({where,data}:any)=>{
        events.push({name:'lot.updateMany',data:{where,data}});
        if(balance.lt(where.remainingQty.gte))return {count:0};
        balance=balance.minus(data.remainingQty.decrement);
        return {count:1};
      },
    },
    traceEvent:{create:async({data}:any)=>{events.push({name:'traceEvent.create',data});return {id:'trace-1'}}},
    supervisionEvent:{create:async({data}:any)=>{events.push({name:'supervisionEvent.create',data});return {id:'event-1'}}},
  };
  const prisma={
    school:{findUnique:async()=>({id:schoolId,wardId:'test-ward'})},
    kitchenSchoolAssignment:{findFirst:async()=>({kitchenId})},
    kitchen:{findFirst:async()=>null},
    $transaction:async(fn:(transaction:typeof tx)=>Promise<unknown>)=>fn(tx),
  } as unknown as PrismaService;
  return {service:new SupervisionService(prisma,{} as NotificationsService),
    events,balance:()=>Number(balance)};
}
const input=(quantity:number)=>({
  action:'check_report',itemId:'ingredient_receipt',note:'Kiểm tra đủ chứng từ và cảm quan.',
  evidenceRef:'KT-001',
  ingredientReceipts:[{itemId:lotId,quantity,unit:'kg',
    documentsStatus:'pass',sensoryStatus:'pass',
    storageCondition:'Bảo quản đạt quy định',handling:'Không có bất thường'}],
});
const report=(service:SupervisionService,qty:number)=>service.act(actor,schoolId,day,'LUNCH',input(qty));

test('step-one intake validates ingredients without debiting warehouse stock',async()=>{
  const {service,events,balance}=fixture();
  await report(service,2);
  assert.equal(balance(),5);
  assert.deepEqual(events.map(e=>e.name),['supervisionEvent.create']);
  await assert.rejects(()=>report(service,2),/Hồ sơ đã được lưu|Mục đã báo cáo/);
  assert.equal(balance(),5);
  assert.equal(events.filter(e=>e.name==='lot.updateMany').length,0);
});

test('insufficient recipe ingredients block intake until warehouse stock is replenished',async()=>{
  const missingFromSelection=fixture({needed:3});
  await assert.rejects(()=>report(missingFromSelection.service,2),/Chưa chọn đủ/);
  const insufficientWarehouse=fixture({needed:6});
  await assert.rejects(()=>report(insufficientWarehouse.service,5),/nhập kho bổ sung/);
  assert.equal(missingFromSelection.balance(),5);
  assert.equal(insufficientWarehouse.balance(),5);
});

test('step-1 intake refuses overdraw, expired, quarantined and legacy-issued lots',async()=>{
  for(const [options,error] of [
    [{stock:1},/vượt tồn khả dụng/],
    [{expired:true},/hết hạn/],
    [{status:'QUARANTINED'},/không còn đủ điều kiện/],
    [{legacyVoucher:true},/đã có phiếu xuất kho/],
  ] as const){
    const {service,events}=fixture(options);
    await assert.rejects(()=>report(service,2),error);
    assert.equal(events.some(e=>e.name==='lot.updateMany'),false);
    assert.equal(events.some(e=>e.name==='traceEvent.create'),false);
  }
});

test('failed inspection is recorded without debiting stock',async()=>{
  const {service,events,balance}=fixture();
  const request=input(2);request.ingredientReceipts[0].sensoryStatus='fail';
  await service.act(actor,schoolId,day,'LUNCH',request);
  assert.equal(balance(),5);
  assert.equal(events.some(e=>e.name==='traceEvent.create'),false);
});
