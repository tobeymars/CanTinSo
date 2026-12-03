import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, ConflictException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthUser } from '../common/current-user.decorator';
import type { PrismaService } from '../prisma/prisma.service';
import { CentralKitchenManagementService } from './central-kitchen-management.service';
import type { CreateCentralKitchenDto } from './dto/create-central-kitchen.dto';

const WARD = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const SCHOOL = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const SCHOOL2 = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const KITCHEN = 'dddddddd-dddd-4ddd-8ddd-dddddddddddd';
const ASSIGNMENT = 'eeeeeeee-eeee-4eee-8eee-eeeeeeeeeeee';
const wardActor: AuthUser = {
  sub: 'ffffffff-ffff-4fff-8fff-ffffffffffff',
  email: 'ubnd@example.test', role: UserRole.UBND_ADMIN,
  wardId: WARD, schoolId: null, kitchenId: null,
};
const adminActor: AuthUser = { ...wardActor, role: UserRole.SUPER_ADMIN, wardId: null };
const bghActor: AuthUser = { ...wardActor, role: UserRole.SCHOOL_ADMIN, schoolId: SCHOOL };
const service = (db: object) => new CentralKitchenManagementService(db as PrismaService);

const newKitchen = (): CreateCentralKitchenDto => ({
  code: 'BT-01', name: 'Bếp trung tâm', contactName: 'Người phụ trách',
  adminEmail: 'admin@kitchen.test', adminFullName: 'Quản trị bếp',
  password: 'not-a-real-secret', schoolIds: [SCHOOL],
});

test('only UBND and system admin may manage central kitchens', async () => {
  const sut = service({});
  await assert.rejects(() => sut.listCentralKitchens(bghActor), ForbiddenException);
  await assert.rejects(() => sut.assignCentralKitchenSchools(bghActor, KITCHEN, [SCHOOL]), ForbiddenException);
  await assert.rejects(() => sut.unassignCentralKitchenSchool(bghActor, KITCHEN, SCHOOL), ForbiddenException);
  await assert.rejects(() => sut.createCentralKitchen(bghActor, newKitchen()), ForbiddenException);
  const noWard = { ...wardActor, wardId: null };
  await assert.rejects(() => sut.listCentralKitchens(noWard), ForbiddenException);
  await assert.rejects(() => sut.assignCentralKitchenSchools(noWard, KITCHEN, [SCHOOL]), ForbiddenException);
  await assert.rejects(() => sut.createCentralKitchen(noWard, newKitchen()), ForbiddenException);
});

test('UBND sees only central kitchens in its ward; system admin can see all', async () => {
  const filters: unknown[] = [];
  const sut = service({ kitchen: { findMany: async (args: {where: unknown}) => {
    filters.push(args.where); return [];
  } } });
  await sut.listCentralKitchens(wardActor);
  await sut.listCentralKitchens(adminActor);
  assert.deepEqual(filters, [
    { type: 'CENTRAL', wardId: WARD },
    { type: 'CENTRAL' },
  ]);
});

test('assignment rejects duplicate, malformed and empty school lists', async () => {
  const sut = service({});
  await assert.rejects(() => sut.assignCentralKitchenSchools(wardActor, KITCHEN, []), BadRequestException);
  await assert.rejects(() => sut.assignCentralKitchenSchools(wardActor, KITCHEN, [SCHOOL, SCHOOL]), BadRequestException);
  await assert.rejects(() => sut.assignCentralKitchenSchools(wardActor, KITCHEN, ['invalid']), BadRequestException);
});

test('assignment refuses cross-ward kitchen before changing any records', async () => {
  let wrote = false;
  const tx = {
    kitchen: { findUnique: async () => ({ id: KITCHEN, type: 'CENTRAL', isActive: true, wardId: SCHOOL2 }) },
    kitchenSchoolAssignment: { createMany: async () => { wrote = true; } },
  };
  const sut = service({ $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx) });
  await assert.rejects(() => sut.assignCentralKitchenSchools(wardActor, KITCHEN, [SCHOOL]), ForbiddenException);
  assert.equal(wrote, false);
});

test('assignment refuses a school with an active kitchen assignment', async () => {
  let wrote = false;
  const tx = {
    kitchen: {
      findUnique: async () => ({ id: KITCHEN, type: 'CENTRAL', isActive: true, wardId: WARD }),
    },
    school: { findMany: async () => [{ id: SCHOOL, name: 'Trường A' }] },
    kitchenSchoolAssignment: {
      findMany: async () => [{ school: { name: 'Trường A' }, kitchen: { name: 'Bếp khác' } }],
      createMany: async () => { wrote = true; },
    },
  };
  const sut = service({ $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx) });
  await assert.rejects(() => sut.assignCentralKitchenSchools(wardActor, KITCHEN, [SCHOOL]), ConflictException);
  assert.equal(wrote, false);
});

test('valid assignment creates only records for the authorized kitchen and schools', async () => {
  let created: unknown;
  const tx = {
    kitchen: {
      findUnique: async () => ({ id: KITCHEN, type: 'CENTRAL', isActive: true, wardId: WARD }),
      findFirst: async () => null,
    },
    school: { findMany: async () => [{ id: SCHOOL, name: 'Trường A' }] },
    kitchenSchoolAssignment: {
      findMany: async () => [],
      createMany: async (args: unknown) => { created = args; },
    },
  };
  const sut = service({ $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx) });
  assert.deepEqual(await sut.assignCentralKitchenSchools(wardActor, KITCHEN, [SCHOOL]), {
    success: true, assigned: 1,
  });
  assert.deepEqual(created, { data: [{ kitchenId: KITCHEN, schoolId: SCHOOL, isActive: true }] });
});

test('unassignment rejects school from a different ward', async () => {
  let mutated = false;
  const tx = {
    kitchen: { findUnique: async () => ({ id: KITCHEN, name: 'Bếp A', type: 'CENTRAL', wardId: WARD }) },
    school: { findUnique: async () => ({ id: SCHOOL, name: 'Trường A', wardId: SCHOOL2 }) },
    kitchenSchoolAssignment: { updateMany: async () => { mutated = true; } },
  };
  const sut = service({ $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx) });
  await assert.rejects(() => sut.unassignCentralKitchenSchool(wardActor, KITCHEN, SCHOOL), ForbiddenException);
  assert.equal(mutated, false);
});

test('unassignment retains history by ending matching active assignments', async () => {
  let updateArgs: unknown;
  const tx = {
    kitchen: { findUnique: async () => ({ id: KITCHEN, name: 'Bếp A', type: 'CENTRAL', wardId: WARD }) },
    school: { findUnique: async () => ({ id: SCHOOL, name: 'Trường A', wardId: WARD }) },
    kitchenSchoolAssignment: {
      findMany: async () => [{ id: ASSIGNMENT }],
      updateMany: async (args: unknown) => { updateArgs = args; return { count: 1 }; },
    },
  };
  const sut = service({ $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx) });
  const result = await sut.unassignCentralKitchenSchool(wardActor, KITCHEN, SCHOOL);
  assert.equal(result.success, true);
  assert.equal(result.ended, 1);
  assert.equal(result.schoolName, 'Trường A');
  assert.equal(result.kitchenName, 'Bếp A');
  assert.deepEqual((updateArgs as { where: unknown }).where, {
    id: { in: [ASSIGNMENT] }, kitchenId: KITCHEN, schoolId: SCHOOL, isActive: true, endsAt: null,
  });
  assert.equal((updateArgs as {data: {isActive: boolean}}).data.isActive, false);
  assert.equal(result.endedAt instanceof Date, true);
});

test('unassignment fails if a concurrent update changed the assignment', async () => {
  const tx = {
    kitchen: { findUnique: async () => ({ id: KITCHEN, name: 'Bếp A', type: 'CENTRAL', wardId: WARD }) },
    school: { findUnique: async () => ({ id: SCHOOL, name: 'Trường A', wardId: WARD }) },
    kitchenSchoolAssignment: {
      findMany: async () => [{ id: ASSIGNMENT }],
      updateMany: async () => ({ count: 0 }),
    },
  };
  const sut = service({ $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx) });
  await assert.rejects(() => sut.unassignCentralKitchenSchool(wardActor, KITCHEN, SCHOOL), ConflictException);
});

test('new kitchen rejects duplicate code and duplicate admin email', async () => {
  const input = newKitchen();
  const duplicateEmail = service({ user: { findUnique: async () => ({ id: 'existing' }) } });
  await assert.rejects(() => duplicateEmail.createCentralKitchen(wardActor, input), ConflictException);
  const duplicateCode = service({
    user: { findUnique: async () => null },
    kitchen: { findUnique: async () => ({ id: 'existing' }) },
  });
  await assert.rejects(() => duplicateCode.createCentralKitchen(wardActor, input), ConflictException);
});

test('new kitchen checks school ward and assigned kitchens before creating a kitchen', async () => {
  let created = false;
  const tx = {
    school: { findMany: async () => [{ id: SCHOOL, name: 'Trường A', wardId: SCHOOL2 }] },
    kitchenSchoolAssignment: { findMany: async () => [] },
    kitchen: {
      findMany: async () => [],
      create: async () => { created = true; },
    },
  };
  const sut = service({
    user: { findUnique: async () => null },
    kitchen: { findUnique: async () => null },
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  });
  await assert.rejects(() => sut.createCentralKitchen(wardActor, newKitchen()), ForbiddenException);
  assert.equal(created, false);
});

test('new kitchen rejects duplicate school IDs before querying persistence', async () => {
  const sut = service({});
  await assert.rejects(() => sut.createCentralKitchen(wardActor, {
    ...newKitchen(), schoolIds: [SCHOOL, SCHOOL],
  }), ConflictException);
});
