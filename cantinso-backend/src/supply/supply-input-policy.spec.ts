import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { str, uuid } from './supply-input-policy';

test('supply UUID policy accepts valid identifiers and rejects invalid input', () => {
  assert.equal(uuid('16285d62-674c-4d27-901c-93a4e4632f06'), true);
  assert.equal(uuid('16285D62-674C-4D27-901C-93A4E4632F06'), true);
  assert.equal(uuid('not-a-uuid'), false);
  assert.equal(uuid(null), false);
  assert.equal(uuid(123), false);
});

test('supply text policy trims input and keeps the original length constraints', () => {
  assert.equal(str('  NCC001  ', 'Mã nhà cung cấp', 50), 'NCC001');
  assert.equal(str('', 'Ghi chú', 200, false), '');
  assert.throws(() => str('   ', 'Mã nhà cung cấp'), (error: unknown) =>
    error instanceof BadRequestException && error.message === 'Mã nhà cung cấp không hợp lệ.');
  assert.throws(() => str('abcd', 'Tên', 3), (error: unknown) =>
    error instanceof BadRequestException && error.message === 'Tên không hợp lệ.');
  assert.throws(() => str(99, 'Tên'), BadRequestException);
});
