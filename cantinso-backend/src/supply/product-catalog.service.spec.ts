import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import type { SupplyService } from './supply.service';
import { ProductCatalogService } from './product-catalog.service';

const kitchenId='11111111-1111-4111-8111-111111111111';
const anotherKitchen='22222222-2222-4222-8222-222222222222';
const ingredientId='33333333-3333-4333-8333-333333333333';
const otherIngredient='44444444-4444-4444-8444-444444444444';
const productId='55555555-5555-4555-8555-555555555555';
const user={sub:'66666666-6666-4666-8666-666666666666',role:'CENTRAL_KITCHEN',
  kitchenId,schoolId:null,wardId:null,email:'kitchen@example.test'} as AuthUser;
const input={code:'SKU-GAO-5KG',name:'Gạo tẻ túi 5 kg',ingredientId,
  brand:'Nhãn hàng test',specification:'Túi 5 kg',barcode:'0123456789',
  packagingQuantity:5,packagingUnit:'kg'};

function fixture(options:{used?:number;missing?:boolean}={}){
  const calls:{method:string;value:any}[]=[];
  const supplierScope={permitted:async (actor:AuthUser,id:string,write=false)=>{
    calls.push({method:'permitted',value:{id,write}});
    if(actor.kitchenId!==id)throw new Error('Không thuộc bếp này.');
  }} as unknown as SupplyService;
  const prisma={
    ingredient:{findUnique:async({where}:any)=>{calls.push({method:'ingredient.findUnique',value:where});return {id:where.id}}},
    inventoryLot:{count:async({where}:any)=>{calls.push({method:'lot.count',value:where});return options.used??0}},
    product:{
      findMany:async (args:any)=>{calls.push({method:'product.findMany',value:args});return []},
      findFirst:async (args:any)=>{calls.push({method:'product.findFirst',value:args});
        return options.missing?null:{id:productId,ingredientId}},
      create:async (args:any)=>{calls.push({method:'product.create',value:args});return {id:productId,...args.data}},
      update:async (args:any)=>{calls.push({method:'product.update',value:args});return {id:productId,...args.data}},
    },
  } as unknown as PrismaService;
  return {service:new ProductCatalogService(prisma,supplierScope),calls};
}

test('products are listed strictly in the kitchen scope',async()=>{
  const {service,calls}=fixture();
  await service.list(user,kitchenId);
  assert.deepEqual(calls.find(x=>x.method==='product.findMany')?.value.where,{kitchenId});
});

test('new SKU references the shared ingredient catalog and retains product packaging',async()=>{
  const {service,calls}=fixture();
  const result=await service.save(user,kitchenId,input);
  assert.equal(result.code,input.code);
  assert.equal(calls.find(x=>x.method==='product.create')?.value.data.kitchenId,kitchenId);
  assert.equal(calls.find(x=>x.method==='product.create')?.value.data.ingredientId,ingredientId);
  assert.equal(calls.find(x=>x.method==='product.create')?.value.data.packagingQuantity,5);
});

test('new product receives a server-generated SKU when operator does not supply code',async()=>{
  const {service}=fixture();
  const saved=await service.save(user,kitchenId,{...input,code:''});
  assert.match(saved.code,/^SP-\d{8}-[A-F0-9]{32}$/);
});

test('reject invalid product payload before accessing the catalog',async()=>{
  const {service,calls}=fixture();
  await assert.rejects(()=>service.save(user,kitchenId,{...input,ingredientId:'bad'}),/Mã nguyên liệu/);
  await assert.rejects(()=>service.save(user,kitchenId,{...input,packagingQuantity:0}),/Quy cách đóng gói/);
  await assert.rejects(()=>service.save(user,kitchenId,{...input,packagingUnit:''}),/cả số lượng và đơn vị/);
  assert.equal(calls.some(x=>x.method==='product.create'),false);
});

test('do not change ingredient identity once product has inventory lots',async()=>{
  const {service,calls}=fixture({used:2});
  await assert.rejects(()=>service.save(user,kitchenId,{...input,ingredientId:otherIngredient},productId),/đã có lô kho/);
  assert.equal(calls.some(x=>x.method==='product.update'),false);
});

test('operators cannot access products of another kitchen',async()=>{
  const {service,calls}=fixture();
  await assert.rejects(()=>service.save(user,anotherKitchen,input),/Không thuộc bếp này/);
  await assert.rejects(()=>service.list(user,anotherKitchen),/Không thuộc bếp này/);
  assert.equal(calls.some(x=>x.method.startsWith('product.')),false);
});

test('product status cannot be changed for missing or foreign products',async()=>{
  const {service,calls}=fixture({missing:true});
  await assert.rejects(()=>service.setStatus(user,kitchenId,productId,false),/Không tìm thấy sản phẩm/);
  assert.equal(calls.some(x=>x.method==='product.update'),false);
});

test('product status requires a boolean and UUID',async()=>{
  const {service}=fixture();
  await assert.rejects(()=>service.setStatus(user,kitchenId,productId,'false'),/không hợp lệ/);
  await assert.rejects(()=>service.setStatus(user,kitchenId,'bad',true),/không hợp lệ/);
});
