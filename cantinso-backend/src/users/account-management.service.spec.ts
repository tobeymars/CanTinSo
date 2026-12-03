import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import * as bcrypt from 'bcrypt';
import type { AuthUser } from '../common/current-user.decorator';
import type { PrismaService } from '../prisma/prisma.service';
import { AccountManagementService } from './account-management.service';
import type { CreateUserDto } from './dto/create-user.dto';

const SCHOOL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER_SCHOOL = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const WARD = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const USER_ID = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const KITCHEN_ID = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const bgh: AuthUser = {
  sub: 'ffffffff-ffff-4fff-8fff-ffffffffffff', email: 'bgh@example.test',
  role: UserRole.SCHOOL_ADMIN, schoolId: SCHOOL, wardId: null, kitchenId: null,
};
const ward: AuthUser = { ...bgh, role: UserRole.UBND_ADMIN, schoolId: null, wardId: WARD };
const root: AuthUser = { ...bgh, role: UserRole.SUPER_ADMIN, schoolId: null };
const sut = (db: object) => new AccountManagementService(db as PrismaService);
const newUser = (role: UserRole = UserRole.SCHOOL_STAFF): CreateUserDto => ({
  email: 'staff@example.test', password: 'test-only-pass',
  fullName: 'Nhân viên', role, schoolId: SCHOOL,
});

test('only BGH and system administrators may list accounts', async () => {
  const subject = sut({});
  await assert.rejects(() => subject.list(ward), ForbiddenException);
  await assert.rejects(() => subject.create(ward, newUser()), ForbiddenException);
});

test('BGH account listing is limited to its authenticated school', async () => {
  let where: unknown;
  const subject = sut({ user: { findMany: async (args: {where: unknown}) => {
    where = args.where; return [];
  } } });
  await subject.list(bgh);
  assert.deepEqual(where, { schoolId: SCHOOL });
  await subject.list(root);
  assert.deepEqual(where, {});
});

test('BGH cannot create another BGH, parent or other organization roles', async () => {
  const subject = sut({});
  for (const role of [UserRole.SCHOOL_ADMIN, UserRole.PARENT, UserRole.UBND_ADMIN, UserRole.CENTRAL_KITCHEN]) {
    await assert.rejects(() => subject.create(bgh, newUser(role)), ForbiddenException);
  }
});

test('BGH cannot assign accounts to wards or create without an assigned school', async () => {
  const subject = sut({});
  await assert.rejects(() => subject.create(bgh, { ...newUser(), wardId: WARD }), ForbiddenException);
  await assert.rejects(() => subject.create({ ...bgh, schoolId: null }, newUser()), ForbiddenException);
});

test('system admin must assign school-scoped roles to a school', async () => {
  const subject = sut({});
  await assert.rejects(() => subject.create(root, { ...newUser(), schoolId: undefined }), ConflictException);
  await assert.rejects(() => subject.create(root, { ...newUser(UserRole.UBND_ADMIN), wardId: undefined, schoolId: undefined }), ConflictException);
});

test('creating a school staff account retains bcrypt hashing and school scope', async () => {
  let saved: unknown;
  const transactionClient = {
    user: { create: async (args: {data: {passwordHash: string}}) => {
      saved = args.data; return { id: USER_ID, email: 'staff@example.test' };
    } },
  };
  const subject = sut({
    user: { findUnique: async () => null },
    $transaction: async (fn: (tx: typeof transactionClient) => Promise<unknown>) => fn(transactionClient),
  });
  const input = newUser();
  input.email = ' STAFF@EXAMPLE.TEST ';
  assert.equal((await subject.create(bgh, input)).id, USER_ID);
  const value = saved as { email: string; passwordHash: string; schoolId: string; wardId: string | null };
  assert.equal(value.email, 'staff@example.test');
  assert.equal(value.schoolId, SCHOOL);
  assert.equal(value.wardId, null);
  assert.equal(value.passwordHash.startsWith('$2'), true);
  assert.equal(await bcrypt.compare('test-only-pass', value.passwordHash), true);
});

test('BGH cannot update accounts outside its school or privileged roles', async () => {
  const subject = sut({ user: { findUnique: async () => ({
    id: USER_ID, schoolId: OTHER_SCHOOL, role: UserRole.SCHOOL_STAFF, kitchen: null,
  }) } });
  await assert.rejects(() => subject.update(bgh, USER_ID, { fullName: 'Tên mới' }), ForbiddenException);
  const privileged = sut({ user: { findUnique: async () => ({
    id: USER_ID, schoolId: SCHOOL, role: UserRole.SCHOOL_ADMIN, kitchen: null,
  }) } });
  await assert.rejects(() => privileged.update(bgh, USER_ID, { fullName: 'Tên mới' }), ForbiddenException);
});

test('UBND may update only central kitchen accounts within its own ward', async () => {
  const outsideWard = sut({ user: { findUnique: async () => ({
    id: USER_ID, role: UserRole.CENTRAL_KITCHEN, kitchenId: KITCHEN_ID,
    kitchen: { wardId: OTHER_SCHOOL },
  }) } });
  await assert.rejects(() => outsideWard.update(ward, USER_ID, { fullName: 'Đổi tên' }), ForbiddenException);
  const ownWard = sut({ user: { findUnique: async () => ({
    id: USER_ID, role: UserRole.CENTRAL_KITCHEN, kitchenId: KITCHEN_ID,
    kitchen: { wardId: WARD },
  }) } });
  await assert.rejects(() => ownWard.update(ward, USER_ID, { role: UserRole.SCHOOL_STAFF }), ForbiddenException);
});

test('BGH cannot move account to another school', async () => {
  const subject = sut({ user: { findUnique: async () => ({
    id: USER_ID, role: UserRole.SCHOOL_STAFF, schoolId: SCHOOL, kitchen: null,
  }) } });
  await assert.rejects(() => subject.update(bgh, USER_ID, { schoolId: OTHER_SCHOOL }), ForbiddenException);
});

test('account updates normalize email and prevent duplicated emails', async () => {
  let saved: unknown;
  let lookupCount = 0;
  const subject = sut({ user: {
    findUnique: async () => {
      lookupCount++;
      if (lookupCount === 1) return { id: USER_ID, role: UserRole.SCHOOL_STAFF, schoolId: SCHOOL, kitchen: null };
      return null;
    },
    update: async (args: {data: unknown}) => { saved = args.data; return { id: USER_ID }; },
  } });
  const input = { email: ' New@Example.Test ', fullName: '  Nhân viên   ' };
  await subject.update(bgh, USER_ID, input);
  assert.equal((saved as {email: string}).email, 'new@example.test');
  assert.equal((saved as {fullName: string}).fullName, 'Nhân viên');
  const duplicate = sut({ user: {
    findUnique: async (args: {where: {email?: string}}) => args.where.email
      ? { id: OTHER_SCHOOL } : { id: USER_ID, role: UserRole.SCHOOL_STAFF, schoolId: SCHOOL, kitchen: null },
  } });
  await assert.rejects(() => duplicate.update(bgh, USER_ID, { email: 'used@example.test' }), ConflictException);
});

test('password reset checks authorization and persists only a bcrypt hash', async () => {
  let saved: unknown;
  const subject = sut({ user: {
    findUnique: async () => ({ id: USER_ID, role: UserRole.SCHOOL_STAFF, schoolId: SCHOOL, kitchen: null }),
    update: async (args: {where: unknown; data: unknown}) => { saved = args; return {}; },
  } });
  const result = await subject.resetPassword(bgh, USER_ID, 'reset-only-pass');
  assert.deepEqual(result, { success: true, message: 'Đã đặt lại mật khẩu.' });
  const update = saved as {where: {id: string}; data: {passwordHash: string}};
  assert.deepEqual(update.where, { id: USER_ID });
  assert.equal(await bcrypt.compare('reset-only-pass', update.data.passwordHash), true);
  assert.equal('password' in update.data, false);
});

test('password reset refuses missing account and unauthorized actor', async () => {
  const missing = sut({ user: { findUnique: async () => null } });
  await assert.rejects(() => missing.resetPassword(bgh, USER_ID, 'reset-only-pass'), NotFoundException);
  let wrote = false;
  const denied = sut({ user: {
    findUnique: async () => ({ id: USER_ID, role: UserRole.SCHOOL_STAFF, schoolId: OTHER_SCHOOL, kitchen: null }),
    update: async () => { wrote = true; },
  } });
  await assert.rejects(() => denied.resetPassword(bgh, USER_ID, 'reset-only-pass'), ForbiddenException);
  assert.equal(wrote, false);
});
