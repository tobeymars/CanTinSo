import assert from 'node:assert/strict';
import { test } from 'node:test';
import { BadRequestException, ForbiddenException, NotFoundException } from '@nestjs/common';
import { DishApprovalEventType, DishApprovalStatus, UserRole } from '@prisma/client';
import type { AuthUser } from '../common/current-user.decorator';
import type { PrismaService } from '../prisma/prisma.service';
import type { NotificationsService } from '../notifications/notifications.service';
import { DishApprovalService } from './dish-approval.service';

const SCHOOL = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const WARD = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
const ID = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const bgh: AuthUser = {
  sub: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd',
  email: 'bgh@example.test', role: UserRole.SCHOOL_ADMIN,
  schoolId: SCHOOL, wardId: null, kitchenId: null,
};
const ubnd: AuthUser = { ...bgh, role: UserRole.UBND_ADMIN, schoolId: null, wardId: WARD };
const service = (db: object, notifications: object = {}) =>
  new DishApprovalService(db as PrismaService, notifications as NotificationsService);

test('only the BGH of a school can access pending dish approvals', async () => {
  const sut = service({});
  for (const actor of [{ ...bgh, schoolId: null }, ubnd]) {
    await assert.rejects(() => sut.pendingApprovals(actor), ForbiddenException);
    await assert.rejects(() => sut.decideApproval(actor, ID, 'APPROVED'), ForbiddenException);
  }
});

test('pending approvals are filtered by the authenticated school and pending status', async () => {
  let query: unknown;
  const sut = service({dishApproval: {findMany: async (args: unknown) => {query = args; return [];}}});
  await sut.pendingApprovals(bgh);
  const result = query as {where: {schoolId: string; status: DishApprovalStatus}};
  assert.equal(result.where.schoolId, SCHOOL);
  assert.equal(result.where.status, DishApprovalStatus.PENDING);
});

test('ward view allows only approved dishes from schools within the ward', async () => {
  let query: unknown;
  const sut = service({dishApproval: {findMany: async (args: unknown) => {query = args; return [];}}});
  await sut.listWardApproved(ubnd);
  assert.deepEqual((query as {where: unknown}).where, {
    status: DishApprovalStatus.APPROVED, school: { wardId: WARD },
  });
  await assert.rejects(() => sut.listWardApproved(bgh), ForbiddenException);
  await assert.rejects(() => sut.listWardApproved({...ubnd, wardId: null}), ForbiddenException);
});

test('returning a dish requires a non-empty reason before database access', async () => {
  const sut = service({});
  await assert.rejects(() => sut.decideApproval(bgh, ID, 'RETURNED'), BadRequestException);
  await assert.rejects(() => sut.decideApproval(bgh, ID, 'RETURNED', '  '), BadRequestException);
});

test('approval decision rejects requests outside school and already decided requests', async () => {
  const missing = service({dishApproval: {findFirst: async () => null}});
  await assert.rejects(() => missing.decideApproval(bgh, ID, 'APPROVED'), NotFoundException);
  const decided = service({dishApproval: {findFirst: async () => ({id: ID, status: DishApprovalStatus.APPROVED})}});
  await assert.rejects(() => decided.decideApproval(bgh, ID, 'RETURNED', 'Cần điều chỉnh'), BadRequestException);
});

test('approval is atomically claimed, audited, and notifies the correct school', async () => {
  let claimed: unknown, event: unknown, sent: unknown;
  const approval = {id: ID, schoolId: SCHOOL, dishVersion: {dish: {name: 'Cháo thịt'}}};
  const tx = {
    dishApproval: {
      updateMany: async (args: unknown) => {claimed = args; return {count: 1};},
      findUniqueOrThrow: async () => approval,
    },
    dishApprovalEvent: {create: async (args: unknown) => {event = args;}},
  };
  const sut = service({
    dishApproval: {findFirst: async () => ({id: ID, status: DishApprovalStatus.PENDING})},
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  }, {forSchool: async (...args: unknown[]) => {sent = args;}});
  const result = await sut.decideApproval(bgh, ID, 'APPROVED');
  assert.equal(result, approval);
  assert.deepEqual((claimed as {where: unknown}).where, {id: ID, schoolId: SCHOOL, status: DishApprovalStatus.PENDING});
  assert.equal((claimed as {data: {status: string}}).data.status, DishApprovalStatus.APPROVED);
  assert.equal((event as {data: {eventType: string; actorId: string}}).data.eventType, DishApprovalEventType.APPROVED);
  assert.equal((event as {data: {actorId: string}}).data.actorId, bgh.sub);
  assert.equal((sent as unknown[])[1], SCHOOL);
});

test('returned decision retains reason in history and notification', async () => {
  let claimed: unknown, event: unknown, sent: unknown;
  const approval = {id: ID, schoolId: SCHOOL, dishVersion: {dish: {name: 'Cháo thịt'}}};
  const tx = {
    dishApproval: {
      updateMany: async (args: unknown) => {claimed = args; return {count: 1};},
      findUniqueOrThrow: async () => approval,
    },
    dishApprovalEvent: {create: async (args: unknown) => {event = args;}},
  };
  const sut = service({
    dishApproval: {findFirst: async () => ({id: ID, status: DishApprovalStatus.PENDING})},
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  }, {forSchool: async (...args: unknown[]) => {sent = args;}});
  await sut.decideApproval(bgh, ID, 'RETURNED', '  Sai định lượng  ');
  assert.equal((claimed as {data: {decisionNote: string; status: string}}).data.decisionNote, 'Sai định lượng');
  assert.equal((claimed as {data: {status: string}}).data.status, DishApprovalStatus.RETURNED);
  assert.equal((event as {data: {eventType: string; note: string}}).data.eventType, DishApprovalEventType.RETURNED);
  assert.equal((event as {data: {note: string}}).data.note, 'Sai định lượng');
  assert.equal((sent as unknown[])[2], 'DISH_RETURNED');
});

test('concurrent decision cannot be committed or trigger a notification', async () => {
  let notified = false;
  const tx = {
    dishApproval: {updateMany: async () => ({count: 0})},
  };
  const sut = service({
    dishApproval: {findFirst: async () => ({id: ID, status: DishApprovalStatus.PENDING})},
    $transaction: async (fn: (client: typeof tx) => Promise<unknown>) => fn(tx),
  }, {forSchool: async () => {notified = true;}});
  await assert.rejects(() => sut.decideApproval(bgh, ID, 'APPROVED'), BadRequestException);
  assert.equal(notified, false);
});
