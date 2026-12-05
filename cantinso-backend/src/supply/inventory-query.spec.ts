import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import { listInventoryLots, listStockMinimums, saveStockMinimum } from './inventory-query';
import { SupplyService } from './supply.service';

const kitchenId='11111111-1111-4111-8111-111111111111';
const otherKitchen='22222222-2222-4222-8222-222222222222';
const ingredientId='33333333-3333-4333-8333-333333333333';
const operator={sub:'44444444-4444-4444-8444-444444444444',email:'cook@example.test',role:'CENTRAL_KITCHEN',kitchenId,schoolId:null,wardId:null} as AuthUser;

function mock(){
  const calls:{action:string;args:any}[]=[];
  const record=(action:string,args:any,result:any)=>{calls.push({action,args});return Promise.resolve(result)};
  const prisma={
    kitchen:{findUnique:({where}:any)=>record('kitchen.findUnique',{where},{id:where.id,name:'Test',type:'CENTRAL',schoolId:null,wardId:null,isActive:true})},
    kitchenStockMinimum:{
      findMany:(args:any)=>record('minimum.findMany',args,[]),
      upsert:(args:any)=>record('minimum.upsert',args,args.create),
    },
    ingredient:{findUnique:(args:any)=>record('ingredient.findUnique',args,{id:ingredientId,unit:'g'})},
    inventoryLot:{findMany:(args:any)=>record('lot.findMany',args,[{id:'test-lot',quantity:'12.500',remainingQty:'7.250',ingredient:{name:'Gạo'},supplier:{name:'Đơn vị A'}}])},
  };
  return {prisma:prisma as unknown as PrismaService,calls};
}

test('inventory lots only read one kitchen and normalize Prisma decimal quantities',async()=>{
  const {prisma,calls}=mock();
  const result=await listInventoryLots(prisma,kitchenId);
  assert.deepEqual(result.map(item=>[item.quantity,item.remainingQty]),[[12.5,7.25]]);
  const query=calls.find(c=>c.action==='lot.findMany')!.args;
  assert.deepEqual(query.where,{kitchenId});
  assert.equal(query.take,500);
  assert.equal(query.orderBy.receivedAt,'desc');
});

test('stock minimums are scoped and ordered by ingredient',async()=>{
  const {prisma,calls}=mock();
  await listStockMinimums(prisma,kitchenId);
  const query=calls.find(c=>c.action==='minimum.findMany')!.args;
  assert.deepEqual(query.where,{kitchenId});
  assert.equal(query.orderBy.ingredient.name,'asc');
});

test('minimum-stock save keeps quantity conversion, actor and compound kitchen key',async()=>{
  const {prisma,calls}=mock();
  const saved=await saveStockMinimum(prisma,kitchenId,ingredientId,{minimumQty:2,unit:'kg'},operator.sub);
  assert.equal(saved.minimumQty,2000);
  const query=calls.find(c=>c.action==='minimum.upsert')!.args;
  assert.deepEqual(query.where,{kitchenId_ingredientId:{kitchenId,ingredientId}});
  assert.equal(query.create.updatedById,operator.sub);
  assert.equal(query.update.minimumQty,2000);
  await assert.rejects(()=>saveStockMinimum(prisma,kitchenId,'not-uuid',{minimumQty:1,unit:'kg'},operator.sub),/Nguyên liệu không hợp lệ/);
});

test('public stock operations block cross-kitchen access before reading or writing inventory',async()=>{
  const {prisma,calls}=mock();
  const service=new SupplyService(prisma);
  await assert.rejects(()=>service.lots(operator,otherKitchen),/Không thuộc bếp này/);
  await assert.rejects(()=>service.minimums(operator,otherKitchen),/Không thuộc bếp này/);
  await assert.rejects(()=>service.setMinimum(operator,otherKitchen,ingredientId,{minimumQty:1,unit:'kg'}),/Không thuộc bếp này/);
  assert.equal(calls.some(c=>c.action==='lot.findMany'||c.action==='minimum.findMany'||c.action==='minimum.upsert'),false);
});
