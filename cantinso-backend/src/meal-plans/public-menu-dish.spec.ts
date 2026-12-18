import assert from 'node:assert/strict';
import test from 'node:test';
import type { PrismaService } from '../prisma/prisma.service';
import type { DishesService } from '../dishes/dishes.service';
import { DishQrService } from './dish-qr.service';

const itemId = '11111111-1111-4111-8111-111111111111';
const ageGroupId = '22222222-2222-4222-8222-222222222222';
const base = {
  id: itemId, revisionId:'33333333-3333-4333-8333-333333333333',
  portions: [{ageGroupId,portionFactor:1.2}],
  revision: {
    status: 'APPROVED', mealPlanId:'44444444-4444-4444-8444-444444444444',
    createdAt: new Date('2026-12-16T00:00:00Z'), decidedAt:new Date('2026-12-17T00:00:00Z'),
    mealPlan: {
      id:'44444444-4444-4444-8444-444444444444',
      serviceDate:new Date('2026-12-21T00:00:00Z'),mealType:'BREAKFAST',
      school:{name:'Trường A'},kitchen:{name:'Bếp A'},
    },
    ageGroups:[{ageGroup:{name:'Lớp 1–2',code:'GRADES_1_2'}}],
  },
  dishVersion:{
    id:'55555555-5555-4555-8555-555555555555',
    recipeSnapshot:{portionWeightGrams:350},
    nutritionSnapshot:{totals:{energyKcal:150}},
    dish:{name:'Cháo thịt'},
    ingredients:[{quantity:30,unitCode:'g',ingredient:{name:'Thịt',unit:'g'}}],
  },
};
const service = (item: unknown, currentId: string | null = base.revisionId) => new DishQrService({
  mealPlanRevisionItem:{findUnique:async()=>item},
  mealPlanRevision:{findFirst:async()=>currentId?{id:currentId}:null},
  supervisionMeal:{findUnique:async()=>null},
  publicInspectionRecord:{findMany:async()=>[]},
} as unknown as PrismaService, {} as DishesService);

test('published menu QR reveals age-specific recipe but no student or guardian identity',async()=>{
  const data = await service(base).publicMenuDish(itemId,ageGroupId);
  assert.equal(data.state,'ACTIVE');
  assert.equal(data.dishName,'Cháo thịt');
  assert.equal(Number(data.portionFactor),1.2);
  assert.equal(data.ingredients[0]?.name,'Thịt');
  assert.equal(Number(data.ingredients[0]?.quantity),30);
  assert.deepEqual(data.ingredients[0]?.origins,[]);
  assert.ok(!('studentId' in data) && !('guardianId' in data));
  assert.equal(data.safety.checks.length,4);
  assert.deepEqual(data.safety.inspections,[]);
});
test('unpublished and mismatched age-group menu items cannot be publicly inspected',async()=>{
  await assert.rejects(service({...base,revision:{...base.revision,status:'DRAFT'}})
    .publicMenuDish(itemId,ageGroupId),/chưa được công bố/);
  await assert.rejects(service({...base,revision:{...base.revision,ageGroups:[]}})
    .publicMenuDish(itemId,ageGroupId),/chưa được công bố/);
});
test('obsolete revision and invalid identifiers are rejected',async()=>{
  await assert.rejects(service(base,'66666666-6666-4666-8666-666666666666')
    .publicMenuDish(itemId,ageGroupId),/không còn/);
  await assert.rejects(service(base).publicMenuDish('not-a-uuid',ageGroupId),/không hợp lệ/);
});
