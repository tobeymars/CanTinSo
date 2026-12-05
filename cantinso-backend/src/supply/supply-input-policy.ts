import { BadRequestException } from '@nestjs/common';

/** Pure input validation for supply identifiers and user-entered text. */
export const uuid = (value: unknown): value is string => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value);
export const str = (value: unknown, label: string, max = 200, required = true) => {
  const v = typeof value === 'string' ? value.trim() : '';
  if (v.length > max || (required && !v)) throw new BadRequestException(label + ' không hợp lệ.');
  return v;
};
