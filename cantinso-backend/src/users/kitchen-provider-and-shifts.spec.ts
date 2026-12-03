import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthUser } from '../common/current-user.decorator';
import type { PrismaService } from '../prisma/prisma.service';
import { SchoolKitchenProviderService } from './school-kitchen-provider.service';
import { KitchenShiftTasksService } from './kitchen-shift-tasks.service';

const SCHOOL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const KITCHEN = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const actor: AuthUser = {
  sub: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
  email: 'bgh@example.test', role: UserRole.SCHOOL_ADMIN,
  schoolId: SCHOOL, kitchenId: null, wardId: null,
};
const provider = (db: object) => new SchoolKitchenProviderService(db as PrismaService);
const shifts = (db: object) => new KitchenShiftTasksService(db as PrismaService);

test('school cannot resolve a provider without school scope', async () => {
  await assert.rejects(() => provider({}).getMyKitchen({ ...actor, schoolId: null }), ForbiddenException);
  await assert.rejects(() => provider({}).getMyKitchen({ ...actor, role: UserRole.PARENT }), ForbiddenException);
});

test('assigned central kitchen takes precedence over an on-site kitchen', async () => {
  let queriedOnsite = false;
  let scope: unknown;
  const assignedAt = new Date('2026-11-01T00:00:00.000Z');
  const record = { id: 'assignment', startsAt: assignedAt, kitchen: { id: KITCHEN, type: 'CENTRAL' } };
  const sut = provider({
    kitchenSchoolAssignment: { findFirst: async (args: {where: unknown}) => {
      scope = args.where; return record;
    } },
    kitchen: { findFirst: async () => { queriedOnsite = true; return null; } },
  });
  const result = await sut.getMyKitchen(actor);
  assert.equal(result?.providerType, 'CENTRAL');
  assert.equal(result?.assignmentId, 'assignment');
  assert.deepEqual(scope, {
    schoolId: SCHOOL, isActive: true, endsAt: null,
    kitchen: { is: { type: 'CENTRAL', isActive: true } },
  });
  assert.equal(queriedOnsite, false);
});

test('school receives its own on-site provider when no central kitchen is assigned', async () => {
  let where: unknown;
  const sut = provider({
    kitchenSchoolAssignment: { findFirst: async () => null },
    kitchen: { findFirst: async (args: {where: unknown}) => {
      where = args.where; return { id: KITCHEN, type: 'SCHOOL' };
    } },
  });
  const result = await sut.getMyKitchen(actor);
  assert.equal(result?.providerType, 'SCHOOL');
  assert.equal(result?.assignmentId, null);
  assert.deepEqual(where, { schoolId: SCHOOL, type: 'SCHOOL', isActive: true });
});

test('school returns null when no provider has been assigned or activated', async () => {
  const sut = provider({
    kitchenSchoolAssignment: { findFirst: async () => null },
    kitchen: { findFirst: async () => null },
  });
  assert.equal(await sut.getMyKitchen(actor), null);
});

test('central kitchen actor resolves only their own active kitchen', async () => {
  let where: unknown;
  const sut = provider({ kitchen: { findFirst: async (args: {where: unknown}) => {
    where = args.where; return { id: KITCHEN, type: 'CENTRAL' };
  } } });
  const central = { ...actor, role: UserRole.CENTRAL_KITCHEN, schoolId: null, kitchenId: KITCHEN };
  const result = await sut.getMyKitchen(central);
  assert.equal(result?.providerType, 'CENTRAL');
  assert.deepEqual(where, { id: KITCHEN, type: 'CENTRAL', isActive: true });
  await assert.rejects(() => provider({ kitchen: { findFirst: async () => null } }).getMyKitchen(central), NotFoundException);
});

test('checklist read is restricted to authenticated central kitchen and service date', async () => {
  let query: unknown;
  const sut = shifts({ kitchenShiftTask: { findMany: async (args: {where: unknown}) => {
    query = args.where; return [{ taskId: 'cook-main', completed: false }];
  } } });
  const central = { ...actor, role: UserRole.CENTRAL_KITCHEN, schoolId: null, kitchenId: KITCHEN };
  const result = await sut.readKitchenShiftTasks(central, '2026-12-03', 'cook');
  assert.equal(result.length, 1);
  assert.deepEqual(query, {
    kitchenId: KITCHEN, serviceDate: new Date('2026-12-03T00:00:00.000Z'), role: 'cook',
  });
  await assert.rejects(() => sut.readKitchenShiftTasks(actor, '2026-12-03', 'cook'), ForbiddenException);
});

test('checklist write uses authenticated actor and rejects invalid values', async () => {
  let input: unknown;
  const sut = shifts({ kitchenShiftTask: { upsert: async (args: unknown) => {
    input = args; return { taskId: 'cook-main', completed: true };
  } } });
  const central = { ...actor, role: UserRole.CENTRAL_KITCHEN, schoolId: null, kitchenId: KITCHEN };
  await assert.rejects(() => sut.updateKitchenShiftTask(central, '2026-12-03', 'cook', 'cook-main', {completed: 'yes'}), BadRequestException);
  const result = await sut.updateKitchenShiftTask(central, '2026-12-03', 'cook', 'cook-main', {completed: true});
  assert.equal(result.completed, true);
  const args = input as {create: {kitchenId: string; updatedById: string}; update: {updatedById: string}};
  assert.equal(args.create.kitchenId, KITCHEN);
  assert.equal(args.create.updatedById, central.sub);
  assert.equal(args.update.updatedById, central.sub);
});
