import assert from 'node:assert/strict';
import test from 'node:test';
import { PrismaService } from '../prisma/prisma.service';
import { NotificationsService } from '../notifications/notifications.service';
import { MealPlansService } from './meal-plans.service';

test('system locks due meals and stores a frozen summary without kitchen actor or inventory debit', async () => {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const serviceDate = new Date(today + 'T00:00:00.000Z');
  serviceDate.setUTCDate(serviceDate.getUTCDate() + 1);
  const writes: Array<Record<string, unknown>> = [];
  const planId = 'aaaaaaaa-aaaa-4aaa-aaaa-aaaaaaaaaaaa';
  const kitchenId = 'bbbbbbbb-bbbb-4bbb-bbbb-bbbbbbbbbbbb';
  const prisma = {
    mealPlan: {
      findMany: async () => [{ id: planId, kitchenId, serviceDate }],
    },
    mealServingLock: {
      create: async ({ data }: { data: Record<string, unknown> }) => {
        writes.push(data);
        return { id: 'created' };
      },
    },
  };
  const service = new MealPlansService(
    prisma as unknown as PrismaService,
    {} as NotificationsService,
  );
  // Test the scheduled writer independent of real DB/network and recipe fixtures.
  (service as unknown as { demandForKitchen: (...args: unknown[]) => Promise<unknown> }).demandForKitchen =
    async () => ({
      locked: false, date: serviceDate.toISOString().slice(0, 10),
      mealType: 'BREAKFAST', totalSelected: 2, excludedSelections: 0,
      deadline: '2026-12-12T13:00:00.000Z',
      items: [{ revisionItemId: 'i1', name: 'Cháo', servings: 2 }],
      ingredients: [{ ingredientId: 'ing1', name: 'Gạo', unitCode: 'g', quantity: 100 }],
      note: 'Dự trù không trừ kho',
    });
  await (service as unknown as { autoLockDuePlans: () => Promise<void> }).autoLockDuePlans();
  assert.equal(writes.length, 1);
  assert.equal(writes[0]?.mealPlanId, planId);
  assert.equal(Object.hasOwn(writes[0]!, 'lockedById'), false);
  const snapshot = writes[0]?.snapshot as Record<string, unknown>;
  assert.equal(snapshot.totalSelected, 2);
  assert.equal(snapshot.automaticallyLocked, true);
  assert.equal((snapshot.ingredients as Array<{ quantity: number }>)[0]?.quantity, 100);
});

test('parallel worker unique conflict does not crash weekly sweep', async () => {
  const today = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'Asia/Ho_Chi_Minh', year: 'numeric', month: '2-digit', day: '2-digit',
  }).format(new Date());
  const serviceDate = new Date(today + 'T00:00:00.000Z');
  serviceDate.setUTCDate(serviceDate.getUTCDate() + 1);
  const prisma = {
    mealPlan: { findMany: async () => [{ id: 'p', kitchenId: 'k', serviceDate }] },
    mealServingLock: { create: async () => { throw { code: 'P2002' }; } },
  };
  const service = new MealPlansService(prisma as unknown as PrismaService, {} as NotificationsService);
  (service as unknown as { demandForKitchen: (...args: unknown[]) => Promise<unknown> }).demandForKitchen =
    async () => ({
      locked: false, date: serviceDate.toISOString().slice(0, 10),
      mealType: 'BREAKFAST', totalSelected: 0, excludedSelections: 0,
      deadline: '2026-12-12T13:00:00.000Z', items: [], ingredients: [], note: '',
    });
  await assert.doesNotReject(
    (service as unknown as { autoLockDuePlans: () => Promise<void> }).autoLockDuePlans(),
  );
});
