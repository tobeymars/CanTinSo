import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { Prisma, UserRole } from '@prisma/client';
import type { AuthUser } from '../common/current-user.decorator';
import type { PrismaService } from '../prisma/prisma.service';
import { DishNutritionService } from './dish-nutrition.service';
import { DishVersionService } from './dish-version.service';
import type { CreateDishVersionDto } from './dto/create-dish-version.dto';

const DISH = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KITCHEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const INGREDIENT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const VERSION = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const kitchenActor: AuthUser = {
  sub: 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee', role: UserRole.CENTRAL_KITCHEN,
  email: 'chef@example.test', kitchenId: KITCHEN, schoolId: null, wardId: null,
};
const reference = {
  code: 'MOH-3958-QD-BYT-2025-APPENDIX-7-V1', title:'Phụ lục 7',
  documentNo:'3958/QD-BYT', appendix:'7', sourceUrl:'https://example.test',
  effectiveAt: new Date('2025-01-01T00:00:00Z'),
};
type TestNutritionProfile = Omit<ReturnType<typeof profile>, 'calciumMg' | 'zincMg'> & {
  calciumMg: Prisma.Decimal | null;
  zincMg: Prisma.Decimal | null;
};
function catalog(nutritionProfiles: TestNutritionProfile[] = [profile()]) {
  return [{id: INGREDIENT, code:'G-01', name:'Gạo', unit:'g', nutritionProfiles}];
}
function profile() {
  return {
    sourceRowNo:1, sourceCategory:'Ngũ cốc', edibleRatePercent:new Prisma.Decimal(100),
    energyKcal:new Prisma.Decimal(350), proteinG:new Prisma.Decimal(7),
    fatG:new Prisma.Decimal(1), carbohydrateG:new Prisma.Decimal(78),
    fiberG:new Prisma.Decimal(1), calciumMg:new Prisma.Decimal(10),
    ironMg:new Prisma.Decimal(2), zincMg:new Prisma.Decimal(1),
    vitaminARaeMcg:new Prisma.Decimal(0), nutritionReference:reference,
  };
}
function newVersion(): CreateDishVersionDto {
  return {
    recipeSnapshot:{ name:'Cháo gạo', group:'3-4' },
    ingredients:[{ingredientId:INGREDIENT, quantity:100, unitCode:'g', preparationNote:'Rửa sạch'}],
  };
}
const nutrientSut=(db:object)=>new DishNutritionService(db as PrismaService);
const versionSut=(db:object)=>new DishVersionService(db as PrismaService);

test('preview disallows actors without a kitchen scope', async () => {
  const sut=nutrientSut({});
  for(const role of [UserRole.SCHOOL_ADMIN, UserRole.PARENT]){
    await assert.rejects(()=>sut.previewNutrition({...kitchenActor,role}, {ingredients:[]}), ForbiddenException);
  }
});

test('nutrition preview rejects duplicate canonical ingredient IDs', async () => {
  const sut=nutrientSut({});
  const input={ingredientId:INGREDIENT,ingredientName:'Gạo',quantity:100,unitCode:'g'};
  await assert.rejects(()=>sut.previewNutrition(kitchenActor,{ingredients:[input,input]}),BadRequestException);
});

test('nutrition preview verifies every ingredient exists before calculating', async () => {
  const sut=nutrientSut({ingredient:{findMany:async()=>[]}});
  await assert.rejects(()=>sut.previewNutrition(kitchenActor,{
    ingredients:[{ingredientId:INGREDIENT,ingredientName:'Gạo',quantity:100,unitCode:'g'}],
  }),BadRequestException);
});

test('nutrition preview returns derived values without persisting anything', async () => {
  let where: unknown;
  const sut=nutrientSut({ingredient:{
    findMany:async(args:{where:unknown})=>{where=args.where;return catalog();},
  }});
  const res=await sut.previewNutrition(kitchenActor,{
    ingredients:[{ingredientId:INGREDIENT,ingredientName:'Gạo',quantity:100,unitCode:'g'}],
  });
  assert.deepEqual(where,{id:{in:[INGREDIENT]}});
  assert.equal((res.totals as Record<string,number>).energyKcal,350);
  assert.equal(res.ingredients[0].ingredientName,'Gạo');
  assert.equal(res.coverage.complete,true);
});

test('reconstructing historical nutrition does not update the saved version', async () => {
  let writes=0;
  const sut=nutrientSut({
    dishVersion:{
      findUnique:async()=>({ingredients:[{ingredientId:INGREDIENT,quantity:new Prisma.Decimal(100),unitCode:'g'}]}),
      update:async()=>{writes++;},
    },
    ingredient:{findMany:async()=>catalog()},
  });
  const res=await sut.reconstructNutritionForVersion(VERSION);
  assert.equal(res?.reconstructed,true);
  assert.equal((res?.totals as Record<string,number>).energyKcal,350);
  assert.match(res?.reconstructionNotice||'',/không phải dữ liệu dinh dưỡng đã lưu/);
  assert.equal(writes,0);
});

test('missing historical version or ingredients returns null', async () => {
  assert.equal(await nutrientSut({dishVersion:{findUnique:async()=>null}})
    .reconstructNutritionForVersion(VERSION),null);
  assert.equal(await nutrientSut({dishVersion:{findUnique:async()=>({ingredients:[]})}})
    .reconstructNutritionForVersion(VERSION),null);
});

test('creating a recipe version requires the authenticated kitchen scope', async () => {
  const sut=versionSut({});
  await assert.rejects(()=>sut.createVersion({...kitchenActor,kitchenId:null},DISH,newVersion()),ForbiddenException);
  await assert.rejects(()=>sut.createVersion({...kitchenActor,role:UserRole.SCHOOL_ADMIN},DISH,newVersion()),ForbiddenException);
});

test('version creation must find an unarchived dish belonging to the kitchen', async () => {
  let where: unknown;
  const sut=versionSut({dish:{findFirst:async(args:{where:unknown})=>{where=args.where;return null;}}});
  await assert.rejects(()=>sut.createVersion(kitchenActor,DISH,newVersion()),NotFoundException);
  assert.deepEqual(where,{id:DISH,kitchenId:KITCHEN,status:{not:'ARCHIVED'}});
});

test('version creation rejects duplicate ingredients before persistence', async () => {
  const sut=versionSut({dish:{findFirst:async()=>({id:DISH})}});
  const dto=newVersion();
  dto.ingredients.push({...dto.ingredients[0]});
  await assert.rejects(()=>sut.createVersion(kitchenActor,DISH,dto),BadRequestException);
});

test('version creation refuses missing Annex 7 profiles and unsupported units', async () => {
  const db={
    dish:{findFirst:async()=>({id:DISH})},
    ingredient:{findMany:async()=>catalog([])},
  };
  await assert.rejects(()=>versionSut(db).createVersion(kitchenActor,DISH,newVersion()),/Phụ lục 7/);
  const invalid=versionSut({
    dish:{findFirst:async()=>({id:DISH})},
    ingredient:{findMany:async()=>catalog()},
  });
  const dto=newVersion();dto.ingredients[0].unitCode='hộp';
  await assert.rejects(()=>invalid.createVersion(kitchenActor,DISH,dto),/Chưa đủ dữ liệu năng lượng/);
});

test('micronutrients absent from Annex 7 remain flagged but allow saving a valid recipe version', async () => {
  let stored: unknown;
  const oilProfile = {...profile(), calciumMg: null, zincMg: null};
  const client = {
    dishVersion: {
      findFirst: async () => null,
      create: async (args: unknown) => { stored = args; return {id: VERSION}; },
      findUnique: async () => ({id: VERSION, versionNo: 1}),
    },
    dishIngredient: { createMany: async () => ({count: 1}) },
  };
  const sut = versionSut({
    dish: {findFirst: async () => ({id: DISH})},
    ingredient: {findMany: async () => catalog([oilProfile])},
    $transaction: async (fn: (tx: typeof client) => Promise<unknown>) => fn(client),
  });
  const result = await sut.createVersion(kitchenActor, DISH, newVersion());
  assert.equal(result?.versionNo, 1);
  const nutritionSnapshot = (stored as {data:{nutritionSnapshot: {
    coverage:{recipeReady:boolean; complete:boolean}; warnings:string[]
  }}}).data.nutritionSnapshot;
  assert.equal(nutritionSnapshot.coverage.recipeReady, true);
  assert.equal(nutritionSnapshot.coverage.complete, false);
  assert.equal(nutritionSnapshot.warnings.some(w => w.includes('calciumMg')), true);
  assert.equal(nutritionSnapshot.warnings.some(w => w.includes('zincMg')), true);
});

test('valid recipe version is written in a single transaction with immutable snapshots', async () => {
  let versionCreate: unknown, ingredientCreate: unknown, transactionCount=0;
  const client={
    dishVersion:{
      findFirst:async()=>({versionNo:3}),
      create:async(args:unknown)=>{versionCreate=args;return{id:VERSION};},
      findUnique:async()=>({id:VERSION,versionNo:4}),
    },
    dishIngredient:{createMany:async(args:unknown)=>{ingredientCreate=args;}},
  };
  const sut=versionSut({
    dish:{findFirst:async()=>({id:DISH})},
    ingredient:{findMany:async()=>catalog()},
    $transaction:async(fn:(tx:typeof client)=>Promise<unknown>)=>{transactionCount++;return fn(client);},
  });
  const result=await sut.createVersion(kitchenActor,DISH,newVersion());
  assert.equal(result?.versionNo,4);
  assert.equal(transactionCount,1);
  const record=(versionCreate as {data:{versionNo:number;dishId:string;createdById:string;nutritionSnapshot:Record<string,unknown>}}).data;
  assert.equal(record.versionNo,4);
  assert.equal(record.dishId,DISH);
  assert.equal(record.createdById,kitchenActor.sub);
  assert.equal((record.nutritionSnapshot.totals as Record<string,number>).energyKcal,350);
  const lines=(ingredientCreate as {data:Array<{dishVersionId:string;quantity:Prisma.Decimal;unitCode:string;preparationNote:string}>}).data;
  assert.equal(lines[0].dishVersionId,VERSION);
  assert.equal(lines[0].quantity.toString(),'100');
  assert.equal(lines[0].unitCode,'g');
  assert.equal(lines[0].preparationNote,'Rửa sạch');
});
