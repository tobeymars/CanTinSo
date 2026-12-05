import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { AuthUser } from '../common/current-user.decorator';
import { assertWarehouseAccess, isWarehouseOperator } from './warehouse-access-policy';

const kitchenId='11111111-1111-4111-8111-111111111111';
const schoolId='22222222-2222-4222-8222-222222222222';
const wardId='33333333-3333-4333-8333-333333333333';
const anotherId='44444444-4444-4444-8444-444444444444';
const base: AuthUser={sub:anotherId,email:'test@example.org',role:'SCHOOL_ADMIN',schoolId,wardId,kitchenId:null};
const onsite={id:kitchenId,type:'SCHOOL',schoolId,wardId};
const central={id:kitchenId,type:'CENTRAL',schoolId:null,wardId};

test('BGH can read only its own school on-site warehouse',()=>{
  assert.doesNotThrow(()=>assertWarehouseAccess(base,onsite));
  assert.throws(()=>assertWarehouseAccess(base,onsite,true),/Chỉ tài khoản bếp/);
  assert.throws(()=>assertWarehouseAccess(base,central),/BGH chỉ được xem kho/);
  assert.throws(()=>assertWarehouseAccess(base,{...onsite,schoolId:anotherId}),/BGH chỉ được xem kho/);
  assert.throws(()=>assertWarehouseAccess({...base,schoolId:null},onsite),/BGH chỉ được xem kho/);
});

test('central and school kitchen operators may write only to their own kitchen',()=>{
  for(const role of ['CENTRAL_KITCHEN','SCHOOL_KITCHEN']){
    const actor={...base,role,kitchenId};
    assert.equal(isWarehouseOperator(actor),true);
    assert.doesNotThrow(()=>assertWarehouseAccess(actor,central,true));
    assert.throws(()=>assertWarehouseAccess({...actor,kitchenId:anotherId},central,true),/Không thuộc bếp này/);
    assert.throws(()=>assertWarehouseAccess({...actor,kitchenId:null},central),/Không thuộc bếp này/);
  }
});

test('UBND can read kitchens in its assigned ward but never write stock',()=>{
  const admin={...base,role:'UBND_ADMIN',schoolId:null};
  assert.doesNotThrow(()=>assertWarehouseAccess(admin,central));
  assert.throws(()=>assertWarehouseAccess(admin,central,true),/Chỉ tài khoản bếp/);
  assert.throws(()=>assertWarehouseAccess({...admin,wardId:null},central),/Không thuộc địa bàn quản lý/);
  assert.throws(()=>assertWarehouseAccess(admin,{...central,wardId:anotherId}),/Không thuộc địa bàn quản lý/);
});

test('unrelated roles are denied even when IDs match',()=>{
  const actor={...base,role:'PARENT',kitchenId};
  assert.equal(isWarehouseOperator(actor),false);
  assert.throws(()=>assertWarehouseAccess(actor,onsite),/Forbidden/);
  assert.throws(()=>assertWarehouseAccess(actor,onsite,true),/Chỉ tài khoản bếp/);
});
