import { BadRequestException } from '@nestjs/common';

/** Validates a disposal receipt's evidence payload without persistence or authorization. */
export type DisposalEvidence = {
  name: string;
  mimeType: 'application/pdf' | 'image/jpeg' | 'image/png' | 'image/webp';
  data: Buffer;
};

const MAX_FILE_BYTES = 8 * 1024 * 1024;
const acceptedTypes = ['application/pdf', 'image/jpeg', 'image/png', 'image/webp'] as const;

export function parseDisposalEvidence(body: unknown): DisposalEvidence {
  const input = body && typeof body === 'object' && !Array.isArray(body)
    ? body as Record<string, unknown> : {};
  const mime = input.mimeType;
  const name = input.name;
  const encoded = input.base64;
  if (typeof name !== 'string' || !name.trim() || name.length > 255 ||
    !acceptedTypes.includes(mime as DisposalEvidence['mimeType']) ||
    typeof encoded !== 'string' || encoded.length > Math.ceil(MAX_FILE_BYTES * 4 / 3) + 8 ||
    !/^[A-Za-z0-9+/]+={0,2}$/.test(encoded))
    throw new BadRequestException('Chỉ nhận PDF/JPG/PNG/WEBP, tối đa 8 MB mỗi tệp.');

  const bytes = Buffer.from(encoded, 'base64');
  if (!bytes.length || bytes.length > MAX_FILE_BYTES)
    throw new BadRequestException('Tệp phải có dung lượng từ 1 byte đến 8 MB.');

  const valid = (mime === 'application/pdf' && bytes.subarray(0, 5).toString() === '%PDF-') ||
    (mime === 'image/png' && bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))) ||
    (mime === 'image/jpeg' && bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) ||
    (mime === 'image/webp' && bytes.subarray(0, 4).toString() === 'RIFF' && bytes.subarray(8, 12).toString() === 'WEBP');

  if (!valid) throw new BadRequestException('Nội dung tệp không khớp định dạng khai báo.');
  return { name: name.trim(), mimeType: mime as DisposalEvidence['mimeType'], data: bytes };
}
