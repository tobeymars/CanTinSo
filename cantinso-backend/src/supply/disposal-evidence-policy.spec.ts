import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { BadRequestException } from '@nestjs/common';
import { parseDisposalEvidence } from './disposal-evidence-policy';

function payload(name: string, mimeType: string, bytes: Buffer) {
  return { name, mimeType, base64: bytes.toString('base64') };
}

test('accepts actual PDF, JPEG, PNG and WEBP signatures', () => {
  const files = [
    ['application/pdf', Buffer.from('%PDF-1.7\n')],
    ['image/jpeg', Buffer.from([255, 216, 255, 224, 0, 1])],
    ['image/png', Buffer.from([137, 80, 78, 71, 13, 10, 26, 10, 0])],
    ['image/webp', Buffer.from('RIFF1234WEBP')],
  ] as const;
  for (const [mime, bytes] of files) {
    const result = parseDisposalEvidence(payload('  bien-ban  ', mime, bytes));
    assert.equal(result.name, 'bien-ban');
    assert.equal(result.mimeType, mime);
    assert.deepEqual(result.data, bytes);
  }
});

test('rejects a declared type that does not match file content', () => {
  assert.throws(() => parseDisposalEvidence(payload('fake.pdf', 'application/pdf', Buffer.from('plain text'))),
    (error: unknown) => error instanceof BadRequestException &&
      error.message === 'Nội dung tệp không khớp định dạng khai báo.');
});

test('rejects malformed metadata, empty data, bad encoding and oversize files', () => {
  const valid = payload('proof.pdf', 'application/pdf', Buffer.from('%PDF-1.7'));
  for (const input of [
    null, [], { ...valid, name: '' }, { ...valid, name: 'x'.repeat(256) },
    { ...valid, mimeType: 'text/html' }, { ...valid, base64: '!?' },
    { ...valid, base64: 'x'.repeat(Math.ceil(8 * 1024 * 1024 * 4 / 3) + 9) },
  ]) assert.throws(() => parseDisposalEvidence(input), BadRequestException);
  assert.throws(() => parseDisposalEvidence({ ...valid, base64: '' }),
    (error: unknown) => error instanceof BadRequestException &&
      error.message === 'Tệp phải có dung lượng từ 1 byte đến 8 MB.');
  assert.throws(() => parseDisposalEvidence(payload('large.pdf', 'application/pdf', Buffer.alloc(8 * 1024 * 1024 + 1))),
    BadRequestException);
});
