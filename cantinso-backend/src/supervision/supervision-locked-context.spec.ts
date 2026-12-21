import assert from 'node:assert/strict';
import {test} from 'node:test';
import type {PrismaService} from '../prisma/prisma.service';
import type {AuthUser} from '../common/current-user.decorator';
import type {NotificationsService} from '../notifications/notifications.service';
import {SupervisionService} from './supervision.service';

const schoolId='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const kitchenId='bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ingredientId='cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const date='2026-12-21';
const user={
 sub:'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
 role:'CENTRAL_KITCHEN',kitchenId,schoolId:null,wardId:null,email:'kitchen@example.test',
} as AuthUser;

test('supervision context shows 2 frozen servings instead of legacy 0 planned and no-default warning',async()=>{
 const db={
  school:{findUnique:async()=>({id:schoolId,wardId:'ward',address:null})},
  kitchenSchoolAssignment:{findFirst:async()=>({kitchenId})},
  kitchen:{findFirst:async()=>null,findUnique:async()=>({id:kitchenId,name:'Bếp',type:'CENTRAL',address:null})},
  kitchenLegalDocument:{findMany:async()=>[]},
  mealPlan:{findUnique:async()=>({
   id:'plan',servingLock:{snapshot:{
    totalSelected:2,
    items:[{revisionItemId:'dish-a',servings:1},{revisionItemId:'dish-b',servings:1},
      {revisionItemId:'dish-c',servings:0}],
    ingredients:[{ingredientId,name:'Gạo',unitCode:'g',quantity:20}],
   }},
   revisions:[{
    status:'APPROVED',
    ageGroups:[{ageGroupId:'age',plannedServings:0}],
    items:[
     {id:'dish-a',isDefault:false,dishVersion:{dish:{name:'Món A'},ingredients:[]}},
     {id:'dish-b',isDefault:false,dishVersion:{dish:{name:'Món B'},ingredients:[]}},
     {id:'dish-c',isDefault:false,dishVersion:{dish:{name:'Món C'},ingredients:[]}},
    ],
   }],
  })},
  ingredient:{findMany:async()=>[{id:ingredientId,name:'Gạo',unit:'kg'}]},
  inventoryLot:{findMany:async(args:{include?:unknown})=>args.include?[]:[
   {ingredientId,remainingQty:1,expiryDate:null},
  ]},
 };
 const service=new SupervisionService(db as unknown as PrismaService,{} as NotificationsService);
 const context=await service.context(user,schoolId,date,'BREAKFAST');
 assert.equal(context.menu?.servings,2);
 assert.equal(context.menu?.locked,true);
 assert.deepEqual(context.menu?.dishes.map(item=>item.name),['Món A','Món B']);
 assert.equal(context.menu?.offeredDishes.length,3);
 assert.equal(context.ingredientDemand?.servings,2);
 assert.equal(context.ingredientDemand?.items[0]?.required,0.02);
 assert.ok(!context.ingredientDemand?.warnings.some(w=>w.includes('món mặc định')));
});
