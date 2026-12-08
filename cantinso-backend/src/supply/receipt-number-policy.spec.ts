import assert from 'node:assert/strict';
import { test } from 'node:test';
import { formatReceiptNumber } from './receipt-number-policy';

test('display sequential kitchen receipt numbers with zero padding',()=>{
  assert.equal(formatReceiptNumber(1),'NK-000001');
  assert.equal(formatReceiptNumber(2),'NK-000002');
  assert.equal(formatReceiptNumber(999999),'NK-999999');
  assert.equal(formatReceiptNumber(1000000),'NK-1000000');
});

test('reject invalid receipt number sequences',()=>{
  for(const value of [0,-1,1.5,NaN,Infinity,2147483648])
    assert.throws(()=>formatReceiptNumber(value),/không hợp lệ/);
});
