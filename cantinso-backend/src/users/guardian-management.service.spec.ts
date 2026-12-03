import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthUser } from '../common/current-user.decorator';
import type { PrismaService } from '../prisma/prisma.service';
import { GuardianManagementService } from './guardian-management.service';

const SCHOOL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const OTHER = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const STUDENT = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const guardianActor: AuthUser = {
  sub: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  role: UserRole.SCHOOL_ADMIN,
  schoolId: SCHOOL, wardId: null, kitchenId: null,
  email: 'bgh@example.test',
};
const sut = (db: object) => new GuardianManagementService(db as PrismaService);

test('only BGH with a bound school may manage guardian links', async () => {
  const subject = sut({});
  for (const actor of [
    { ...guardianActor, role: UserRole.UBND_ADMIN },
    { ...guardianActor, schoolId: null },
  ]) {
    await assert.rejects(() => subject.eligibleGuardianStudents(actor), ForbiddenException);
    await assert.rejects(() => subject.parentRoster(actor), ForbiddenException);
    await assert.rejects(() => subject.unlinkGuardian(actor, 'link'), ForbiddenException);
  }
});

test('eligible students are filtered by active status and authenticated school', async () => {
  let where: unknown;
  const subject = sut({ student: { findMany: async (args: {where: unknown}) => {
    where = args.where;
    return [{ id: STUDENT, name: 'A' }];
  } } });
  const result = await subject.eligibleGuardianStudents(guardianActor);
  assert.deepEqual(where, { schoolId: SCHOOL, status: 'ACTIVE' });
  assert.equal(result.length, 1);
});

test('guardian roster query uses the authenticated school, not client scope', async () => {
  let where: unknown;
  const subject = sut({ studentGuardianLink: { findMany: async (args: {where: unknown}) => {
    where = args.where; return [];
  } } });
  await subject.parentRoster(guardianActor);
  assert.deepEqual(where, { student: { schoolId: SCHOOL } });
});

test('registration rejects invalid student lists before writing to database', async () => {
  const subject = sut({});
  const base = { email: 'parent@example.test', fullName: 'Phụ huynh', studentIds: [STUDENT] };
  await assert.rejects(() => subject.registerGuardian(guardianActor, { ...base, studentIds: [] }), /1–20/);
  await assert.rejects(() => subject.registerGuardian(guardianActor, { ...base, studentIds: [STUDENT, STUDENT] }), /trùng/);
  await assert.rejects(() => subject.registerGuardian(guardianActor, { ...base, email: 'invalid' }), /email/);
});

test('registration rejects students outside school even when IDs are well formed', async () => {
  const subject = sut({ student: { findMany: async () => [] } });
  await assert.rejects(() => subject.registerGuardian(guardianActor, {
    email: 'parent@example.test', fullName: 'Phụ huynh', studentIds: [STUDENT],
  }), ForbiddenException);
});

test('registration cannot bind an email already assigned to another role', async () => {
  const subject = sut({
    student: { findMany: async () => [{ id: STUDENT }] },
    user: { findUnique: async () => ({ role: UserRole.SCHOOL_STAFF }) },
  });
  await assert.rejects(() => subject.registerGuardian(guardianActor, {
    email: 'staff@example.test', fullName: 'Phụ huynh', studentIds: [STUDENT],
  }), ConflictException);
});

test('existing active guardian is linked transactionally without issuing a token', async () => {
  let linked: unknown;
  const existing = { id: OTHER, role: UserRole.PARENT, fullName: 'Phụ huynh', isActive: true };
  const transactionClient = { studentGuardianLink: { createMany: async (args: unknown) => { linked = args; } } };
  const subject = sut({
    student: { findMany: async () => [{ id: STUDENT }] },
    user: { findUnique: async () => existing },
    $transaction: async (fn: (client: typeof transactionClient) => Promise<unknown>) => fn(transactionClient),
  });
  const result = await subject.registerGuardian(guardianActor, {
    email: 'Parent@Example.Test', fullName: 'Phụ huynh', studentIds: [STUDENT],
  });
  assert.equal(result.activationToken, null);
  assert.equal(result.linked, 1);
  assert.deepEqual(linked, {
    data: [{ studentId: STUDENT, guardianId: OTHER, verifiedById: guardianActor.sub }],
    skipDuplicates: true,
  });
});

test('unlink checks school ownership before deleting', async () => {
  let deleted = false;
  const subject = sut({ studentGuardianLink: {
    findFirst: async () => null,
    delete: async () => { deleted = true; },
  } });
  await assert.rejects(() => subject.unlinkGuardian(guardianActor, OTHER), NotFoundException);
  assert.equal(deleted, false);
});

test('unlink removes a verified link belonging to the authenticated school only', async () => {
  let where: unknown;
  let deleted: unknown;
  const subject = sut({ studentGuardianLink: {
    findFirst: async (args: {where: unknown}) => { where = args.where; return { id: OTHER }; },
    delete: async (args: unknown) => { deleted = args; },
  } });
  assert.deepEqual(await subject.unlinkGuardian(guardianActor, OTHER), { success: true });
  assert.deepEqual(where, { id: OTHER, student: { schoolId: SCHOOL } });
  assert.deepEqual(deleted, { where: { id: OTHER } });
});
