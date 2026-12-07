import assert from 'node:assert/strict';
import { test } from 'node:test';
import { newWarehouseCode,warehouseCodeOrGenerate } from './warehouse-code';

test('each warehouse document and catalog code has the correct prefix and a unique suffix',()=>{
  const kinds=['supplier','product','receipt','lot','issue','return','disposal','payment'] as const;
  const codes=kinds.map(kind=>newWarehouseCode(kind,new Date('2026-12-07T04:00:00.000Z')));
  assert.equal(codes.length,new Set(codes).size);
  for(const [index,code] of codes.entries()){
    assert.match(code,/^[A-Z]{2,3}-20261207-[A-F0-9]{32}$/);
    assert.notEqual(code,kinds[index]);
  }
});

test('generated code uses Vietnam date just after midnight',()=>{
  const code=newWarehouseCode('receipt',new Date('2026-12-06T18:30:00.000Z'),
    '11111111-2222-4333-8444-555555555555');
  assert.equal(code,'NK-20261207-11111111222243338444555555555555');
});

test('concurrent calls do not share the same identifier',()=>{
  const codes=Array.from({length:1500},()=>newWarehouseCode('receipt'));
  assert.equal(new Set(codes).size,codes.length);
});

test('input overrides are retained for existing supplier lot references',()=>{
  assert.equal(warehouseCodeOrGenerate('EXTERNAL-LOT-24','lot'),'EXTERNAL-LOT-24');
  assert.match(warehouseCodeOrGenerate('','lot'),/^LO-\d{8}-[A-F0-9]{32}$/);
  assert.match(warehouseCodeOrGenerate(undefined,'receipt'),/^NK-\d{8}-[A-F0-9]{32}$/);
});

test('reject invalid generator input to avoid malformed codes',()=>{
  assert.throws(()=>newWarehouseCode('receipt',new Date('invalid')));
  assert.throws(()=>newWarehouseCode('receipt',new Date(),'invalid'));
});
