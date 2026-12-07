import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import { SupplyService } from './supply.service';
import { listSuppliers, saveSupplier, importSuppliers, supplierStatus } from './supplier-registry';

const kitchenId='11111111-1111-4111-8111-111111111111';
const otherKitchen='22222222-2222-4222-8222-222222222222';
const supplierId='33333333-3333-4333-8333-333333333333';
const operator={sub:'44444444-4444-4444-8444-444444444444',email:'bep@example.com',role:'CENTRAL_KITCHEN',kitchenId,schoolId:null,wardId:null} as AuthUser;

function mock() {
  const calls:{name:string;arg:any}[]=[];
  const supplier={
    findMany:async(arg:any)=>{calls.push({name:'findMany',arg});return []},
    findFirst:async(arg:any)=>{calls.push({name:'findFirst',arg});return {id:supplierId}},
    update:async(arg:any)=>{calls.push({name:'update',arg});return {id:supplierId,...arg.data}},
    create:async(arg:any)=>{calls.push({name:'create',arg});return {id:supplierId,...arg.data}},
    createMany:async(arg:any)=>{calls.push({name:'createMany',arg});return {count:arg.data.length}},
  };
  const prisma={supplier,kitchen:{findUnique:async({where}:any)=>
    ({id:where.id,name:'Bếp test',type:'CENTRAL',schoolId:null,wardId:null,isActive:true})}};
  return {prisma:prisma as unknown as PrismaService,calls};
}

test('supplier list always filters by authorized kitchen ID',async()=>{
  const {prisma,calls}=mock();
  await listSuppliers(prisma,kitchenId);
  assert.deepEqual(calls[0].arg.where,{kitchenId});
});

test('supplier create/update keep validation and kitchen scoping',async()=>{
  const {prisma,calls}=mock();
  await saveSupplier(prisma,kitchenId,{code:' NCC01 ',name:' Nhà cung cấp '});
  assert.equal(calls.find(c=>c.name==='create')?.arg.data.kitchenId,kitchenId);
  assert.equal(calls.find(c=>c.name==='create')?.arg.data.code,'NCC01');
  await saveSupplier(prisma,kitchenId,{code:'NCC01',name:'Nhà cung cấp'},supplierId);
  assert.deepEqual(calls.find(c=>c.name==='findFirst')?.arg.where,{id:supplierId,kitchenId});
  const generated=await saveSupplier(prisma,kitchenId,{name:'NCC'});
  assert.match(generated.code,/^NCC-\d{8}-[A-F0-9]{32}$/);
});

test('bulk supplier import enforces kitchen scope and duplicate constraints',async()=>{
  const {prisma,calls}=mock();
  const result=await importSuppliers(prisma,kitchenId,[{code:'N01',name:'Nhà cung cấp 1'}]);
  assert.deepEqual(result,{imported:1,financialDataImported:false});
  assert.equal(calls.find(c=>c.name==='createMany')?.arg.data[0].kitchenId,kitchenId);
  await assert.rejects(()=>importSuppliers(prisma,kitchenId,[{code:'N01',name:'A'},{code:'N01',name:'B'}]),/trùng nhau/);
  await assert.rejects(()=>importSuppliers(prisma,kitchenId,[]),/1 đến 100/);
});

test('supplier status update checks kitchen ownership and accepted values',async()=>{
  const {prisma,calls}=mock();
  await supplierStatus(prisma,kitchenId,supplierId,'INACTIVE');
  assert.deepEqual(calls.find(c=>c.name==='findFirst')?.arg.where,{id:supplierId,kitchenId});
  assert.equal(calls.find(c=>c.name==='update')?.arg.data.status,'INACTIVE');
  await assert.rejects(()=>supplierStatus(prisma,kitchenId,supplierId,'DELETED'),/trạng thái không hợp lệ/);
});

test('public SupplyService methods deny cross-kitchen access before registry writes',async()=>{
  const {prisma,calls}=mock();
  const service=new SupplyService(prisma);
  await assert.rejects(()=>service.saveSupplier(operator,otherKitchen,{code:'N01',name:'Nhà cung cấp'}),/Không thuộc bếp này/);
  await assert.rejects(()=>service.importSuppliers(operator,otherKitchen,[{code:'N01',name:'Nhà cung cấp'}]),/Không thuộc bếp này/);
  await assert.rejects(()=>service.supplierStatus(operator,otherKitchen,supplierId,'ACTIVE'),/Không thuộc bếp này/);
  await assert.rejects(()=>service.suppliers(operator,otherKitchen),/Không thuộc bếp này/);
  assert.equal(calls.length,0,'Unauthorized calls cannot touch supplier data');
});

test('bulk supplier import generates codes when JSON omits identifiers',async()=>{
  const {prisma,calls}=mock();
  await importSuppliers(prisma,kitchenId,[{name:'Nhà cung cấp A'},{name:'Nhà cung cấp B'}]);
  const codes=calls.find(c=>c.name==='createMany')!.arg.data.map((row:any)=>row.code);
  assert.equal(new Set(codes).size,2);
  assert.ok(codes.every((code:string)=>/^NCC-\d{8}-[A-F0-9]{32}$/.test(code)));
});
