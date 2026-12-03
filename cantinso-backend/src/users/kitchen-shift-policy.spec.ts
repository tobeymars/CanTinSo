import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, ForbiddenException } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import type { AuthUser } from '../common/current-user.decorator';
import { kitchenTaskScope } from './kitchen-shift-policy';

const central: AuthUser = {
  sub: 'user-1',
  email: 'kitchen@example.test',
  role: UserRole.CENTRAL_KITCHEN,
  kitchenId: 'kitchen-from-jwt',
  schoolId: null,
  wardId: null,
};

test('central kitchen scope derives kitchen ID from authenticated user', () => {
  const result = kitchenTaskScope(central, '2026-11-25', 'manager', 'manager-menu');
  assert.equal(result.kitchenId, 'kitchen-from-jwt');
  assert.equal(result.serviceDate.toISOString(), '2026-11-25T00:00:00.000Z');
  assert.equal(result.role, 'manager');
  assert.equal(result.taskId, 'manager-menu');
});

test('read a complete checklist role without a task ID', () => {
  const result = kitchenTaskScope(central, '2028-02-29', 'sanitation');
  assert.equal(result.taskId, undefined);
});

test('reject actors outside central kitchen scope', () => {
  assert.throws(
    () => kitchenTaskScope({ ...central, role: UserRole.SCHOOL_KITCHEN }, '2026-11-25', 'manager'),
    ForbiddenException,
  );
  assert.throws(
    () => kitchenTaskScope({ ...central, kitchenId: null }, '2026-11-25', 'manager'),
    ForbiddenException,
  );
});

test('reject malformed or impossible calendar dates', () => {
  for (const date of ['2026-02-29', '2026-13-01', '2026-11-31', '25/11/2026', '2026-1-01', 'invalid']) {
    assert.throws(() => kitchenTaskScope(central, date, 'manager'), BadRequestException);
  }
});

test('reject unknown shift roles and invalid tasks', () => {
  assert.throws(() => kitchenTaskScope(central, '2026-11-25', 'unknown'), BadRequestException);
  assert.throws(
    () => kitchenTaskScope(central, '2026-11-25', '__proto__'),
    BadRequestException,
  );
  assert.throws(
    () => kitchenTaskScope(central, '2026-11-25', 'manager', 'cook-main'),
    BadRequestException,
  );
});

test('all existing kitchen shift task groups remain accepted', () => {
  const groups: Record<string,string[]> = {
    manager:['manager-staff','manager-menu','manager-dispatch'],
    head_chef:['chef-menu','chef-prep','chef-batch'],
    prep:['prep-rice','prep-vegetable','prep-meat'],
    cook:['cook-main','cook-soup','cook-handover'],
    packing:['pack-label','pack-count','pack-handover'],
    dispatcher:['dispatch-vehicle','dispatch-portion','dispatch-event'],
    sanitation:['clean-start','clean-mid','clean-end'],
  };
  for (const [role, tasks] of Object.entries(groups)) {
    for (const task of tasks) {
      assert.equal(kitchenTaskScope(central, '2026-11-25', role, task).taskId, task);
    }
  }
});
