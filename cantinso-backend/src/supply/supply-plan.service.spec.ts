import assert from 'node:assert/strict';
import { test } from 'node:test';
import { SupplyPlanService } from './supply-plan.service';
import type { PrismaService } from '../prisma/prisma.service';
import type { SupplyService } from './supply.service';
import type { AuthUser } from '../common/current-user.decorator';

const kitchenId='aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
const schoolId='bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
const revisionId='cccccccc-cccc-4ccc-cccc-cccccccccccc';
const ingredientId='dddddddd-dddd-4ddd-dddd-dddddddddddd';
const lotId='eeeeeeee-eeee-4eee-eeee-eeeeeeeeeeee';
const now=new Date('2026-12-21T00:00:00.000Z');
const user={sub:'ffffffff-ffff-4fff-ffff-ffffffffffff',role:'CENTRAL_KITCHEN',kitchenId} as AuthUser;
const snapshot={totalSelected:80,excludedSelections:0,
 items:[{revisionItemId:'item-1',dishVersionId:'dish-version-1',name:'Cháo thịt',servings:80},
        {revisionItemId:'item-2',dishVersionId:'dish-version-2',name:'Phở bò',servings:0}],
 ingredients:[{ingredientId,name:'Thịt heo',unitCode:'g',quantity:4000}],
};
const locked={id:revisionId,revisionNo:3,
 mealPlan:{schoolId,school:{name:'Trường kiểm thử'},serviceDate:now,mealType:'BREAKFAST',
   servingLock:{lockedAt:new Date('2026-12-19T13:00:00.000Z'),snapshot}},
};
function setup(revision:unknown=locked,options?:{vouchers?:Array<{kind:string;lotId:string;quantity:number}>;intakes?:Array<{lotId:string;metadata:unknown}>}){
 const db={
  mealPlan:{findMany:async()=>[]},
  mealPlanRevision:{findFirst:async()=>revision},
  ingredient:{findMany:async()=>[{id:ingredientId,name:'Thịt heo',unit:'kg'}]},
  dishVersion:{findMany:async()=>[{id:'dish-version-1',ingredients:[{ingredientId,unitCode:'g',quantity:50}]}]},
  inventoryLot:{findMany:async()=>[{id:lotId,ingredientId,remainingQty:4,expiryDate:null,lotCode:'L-001'}]},
  stockVoucher:{findMany:async()=>options?.vouchers??[
   {kind:'ISSUE',lotId,quantity:1.5},
   {kind:'RETURN',lotId,quantity:0.5},
  ]},
  traceEvent:{findMany:async()=>options?.intakes??[]},
 };
 return new SupplyPlanService(db as unknown as PrismaService,
   {permitted:async()=>({id:kitchenId})} as unknown as SupplyService);
}
test('locked parent-selected servings become exact ingredient forecast and subtract actual net issues',async()=>{
 const result=await setup().detail(user,kitchenId,revisionId);
 assert.equal(result.locked,true);
 assert.equal(result.totalServings,80);
 assert.equal(result.dishes[0].name,'Cháo thịt');
 assert.equal(result.items.length,1);
 assert.equal(result.items[0].plannedQuantity,4);
 assert.equal(result.items[0].issueQuantity,1);
 assert.equal(result.items[0].stockAvailable,4);
 assert.equal(result.items[0].shortage,0);
 assert.equal(result.revisionNo,3);
});
test('unlocked published menu has no fabricated demand from old manual serving counts or default dish',async()=>{
 const revision=structuredClone(locked);
 (revision.mealPlan as {servingLock:unknown}).servingLock=null;
 const result=await setup(revision).detail(user,kitchenId,revisionId);
 assert.equal(result.locked,false);
 assert.equal(result.totalServings,null);
 assert.deepEqual(result.items,[]);
 assert.ok(result.warnings.some(w=>w.includes('chưa đến thời điểm')));
});
test('missing published revision is rejected',async()=>{
 await assert.rejects(()=>setup(null).detail(user,kitchenId,revisionId),/Không tìm thấy thực đơn/);
});
test('unknown unit conversion warns and does not invent demand',async()=>{
 const revision=structuredClone(locked);
 revision.mealPlan.servingLock.snapshot.ingredients[0].unitCode='hộp';
 const result=await setup(revision).detail(user,kitchenId,revisionId);
 assert.equal(result.items.length,0);
 assert.ok(result.warnings.some(w=>w.includes('Không quy đổi')));
 assert.ok(result.warnings.some(w=>w.includes('hao hụt')));
});
test('a zero-selected menu item does not create extra ingredient demand',async()=>{
 const result=await setup().detail(user,kitchenId,revisionId);
 assert.equal(result.totalServings,80);
 assert.equal(result.items[0].plannedQuantity,4);
 assert.equal(result.dishes.length,2);
 assert.equal(result.dishes[1].servings,0);
});
test('step-one stock usage counts toward fulfilled need when no issue voucher',async()=>{
 const result=await setup(locked,{vouchers:[],intakes:[
  {lotId,metadata:{kind:'SUPERVISION_INTAKE',quantity:1,serviceDate:'2026-12-21'}},
 ]}).detail(user,kitchenId,revisionId);
 assert.equal(result.items[0].issueQuantity,1);
});
test('posted voucher supersedes matching step-one trace to prevent double counting',async()=>{
 const result=await setup(locked,{vouchers:[{kind:'ISSUE',lotId,quantity:1}],intakes:[
  {lotId,metadata:{kind:'SUPERVISION_INTAKE',quantity:1,serviceDate:'2026-12-21'}},
 ]}).detail(user,kitchenId,revisionId);
 assert.equal(result.items[0].issueQuantity,1);
});

test('weekly kitchen plan sums two schools but counts shared stock only once',async()=>{
  const a={id:'plan-1',schoolId:'school-a',serviceDate:new Date('2026-12-21T00:00:00.000Z'),mealType:'BREAKFAST',
    school:{name:'Trường A'},servingLock:{lockedAt:now,snapshot:{totalSelected:40,
      ingredients:[{ingredientId,unitCode:'g',quantity:2000}]}}};
  const b={id:'plan-2',schoolId:'school-b',serviceDate:new Date('2026-12-22T00:00:00.000Z'),mealType:'BREAKFAST',
    school:{name:'Trường B'},servingLock:{lockedAt:now,snapshot:{totalSelected:60,
      ingredients:[{ingredientId,unitCode:'kg',quantity:3}]}}};
  const db={
    mealPlan:{findMany:async()=>[a,b]},
    ingredient:{findMany:async()=>[{id:ingredientId,name:'Thịt heo',unit:'kg'}]},
    inventoryLot:{findMany:async({where}:{where:{id?:{in:string[]}}})=>where.id
      ?[{id:lotId,ingredientId}]:[{id:lotId,ingredientId,remainingQty:4,expiryDate:null}]},
    stockVoucher:{findMany:async()=>[]},
  };
  const service=new SupplyPlanService(db as unknown as PrismaService,
    {permitted:async()=>({id:kitchenId})} as unknown as SupplyService);
  const result=await service.week(user,kitchenId,'2026-12-21');
  assert.equal(result.lockedMeals,2);
  assert.equal(result.totalServings,100);
  assert.equal(result.schools,2);
  assert.equal(result.items[0].plannedQuantity,5);
  assert.equal(result.items[0].stockAvailable,4);
  assert.equal(result.items[0].shortage,1);
});
test('weekly plan ignores published meals without a serving lock',async()=>{
  const a={id:'plan-1',schoolId:'school-a',serviceDate:new Date('2026-12-21T00:00:00.000Z'),
    mealType:'BREAKFAST',school:{name:'Trường A'},servingLock:null};
  const db={
    mealPlan:{findMany:async()=>[a]},
    ingredient:{findMany:async()=>[]},
    inventoryLot:{findMany:async()=>[]},
    stockVoucher:{findMany:async()=>[]},
  };
  const service=new SupplyPlanService(db as unknown as PrismaService,
    {permitted:async()=>({id:kitchenId})} as unknown as SupplyService);
  const result=await service.week(user,kitchenId,'2026-12-21');
  assert.equal(result.totalServings,0);
  assert.equal(result.lockedMeals,0);
  assert.deepEqual(result.items,[]);
  assert.ok(result.warnings.some(w=>w.includes('chưa có bản chốt')));
});
