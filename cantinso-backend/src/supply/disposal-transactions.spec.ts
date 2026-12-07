import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Prisma } from '@prisma/client';
import type { PrismaService } from '../prisma/prisma.service';
import type { AuthUser } from '../common/current-user.decorator';
import { SupplyService } from './supply.service';
import { createDisposalTransaction, completeDisposalTransaction } from './disposal-transactions';

const kitchenId = '11111111-1111-4111-8111-111111111111';
const lotId = '22222222-2222-4222-8222-222222222222';
const disposalId = '33333333-3333-4333-8333-333333333333';
const actorId = '44444444-4444-4444-8444-444444444444';
const operator = { sub: actorId, email: 'bep@example.test', role: 'CENTRAL_KITCHEN',
  kitchenId, schoolId: null, wardId: null } as AuthUser;

const draftInput = {
  number: 'PXL-001', quantity: 4, reason: 'Nguyên liệu quá hạn sử dụng',
  method: 'Tiêu hủy theo quy trình của bếp', evidenceReference: 'BB-001', handlerName: 'Nhân viên bếp',
};

function fakeDb(options: {
  lotStatus?: 'QUARANTINED' | 'EXPIRED' | 'AVAILABLE';
  lotRemaining?: number; pending?: number; attachmentCount?: number;
  documentExists?: boolean; lotExists?: boolean;
  updateCount?: number; postCount?: number;
} = {}) {
  const calls: Array<{ name: string; args: any }> = [];
  const capture = async (name: string, args: any, value: any) => {
    calls.push({ name, args });
    return value;
  };
  const lot = {
    id: lotId, status: options.lotStatus ?? 'QUARANTINED',
    unit: 'kg', remainingQty: new Prisma.Decimal(options.lotRemaining ?? 10),
    expiryDate: new Date('2020-01-01T00:00:00.000Z'),
  };
  const document = options.documentExists === false ? null : {
    id: disposalId, lotId, number: draftInput.number, quantity: new Prisma.Decimal(4),
    unit: 'kg', reason: draftInput.reason, method: draftInput.method,
    evidenceReference: draftInput.evidenceReference, handlerName: draftInput.handlerName,
  };
  const transaction = {
    inventoryLot: {
      findFirst: (args: any) => capture('lot.findFirst', args, options.lotExists === false ? null : lot),
      updateMany: (args: any) => capture('lot.updateMany', args, { count: options.updateCount ?? 1 }),
    },
    inventoryDisposal: {
      findFirst: (args: any) => capture('disposal.findFirst', args, document),
      aggregate: (args: any) => capture('disposal.aggregate', args,
        { _sum: { quantity: new Prisma.Decimal(options.pending ?? 0) } }),
      create: (args: any) => capture('disposal.create', args, { id: disposalId, ...args.data }),
      updateMany: (args: any) => capture('disposal.updateMany', args, { count: options.postCount ?? 1 }),
    },
    inventoryDisposalAttachment: {
      count: (args: any) => capture('evidence.count', args, options.attachmentCount ?? 1),
    },
    traceEvent: {
      create: (args: any) => capture('trace.create', args, { id: 'trace', ...args.data }),
    },
  };
  const db = {
    $transaction: async (fn: (tx: typeof transaction) => Promise<unknown>) => fn(transaction),
    kitchen: {
      findUnique: async ({ where }: any) => {
        calls.push({ name: 'kitchen.findUnique', args: where });
        return { id: where.id, name: 'Test kitchen', type: 'CENTRAL', schoolId: null, wardId: null, isActive: true };
      },
    },
  };
  return { prisma: db as unknown as PrismaService, calls };
}

test('draft disposal remains within one transaction and does not decrement stock', async () => {
  const { prisma, calls } = fakeDb();
  const result = await createDisposalTransaction(prisma, kitchenId, lotId, draftInput, actorId);
  assert.equal(result.status, 'DRAFT');
  const create = calls.find(c => c.name === 'disposal.create')!;
  assert.equal(create.args.data.kitchenId, kitchenId);
  assert.equal(create.args.data.createdById, actorId);
  assert.equal(Number(create.args.data.quantity), 4);
  assert.deepEqual(calls.find(c => c.name === 'lot.findFirst')?.args.where, { id: lotId, kitchenId });
  assert.equal(calls.some(c => c.name === 'lot.updateMany'), false);
});

test('draft creation rejects expired-lot policy violations without creating a disposal', async () => {
  for (const [options, error] of [
    [{ lotStatus: 'AVAILABLE' }, /Phải cách ly/],
    [{ lotRemaining: 3 }, /vượt tồn/],
    [{ pending: 8 }, /phiếu xử lý nháp vượt tồn/],
    [{ lotExists: false }, /Không thấy lô/],
  ] as const) {
    const { prisma, calls } = fakeDb(options);
    await assert.rejects(() => createDisposalTransaction(prisma, kitchenId, lotId, draftInput, actorId), error);
    assert.equal(calls.some(c => c.name === 'disposal.create'), false);
  }
  const { prisma } = fakeDb();
  await assert.rejects(() => createDisposalTransaction(prisma, kitchenId, 'not-uuid', draftInput, actorId), /Mã lô không hợp lệ/);
});

test('completion decrements stock once, posts disposal and creates trace atomically', async () => {
  const { prisma, calls } = fakeDb();
  const result = await completeDisposalTransaction(prisma, kitchenId, disposalId, actorId);
  assert.deepEqual(result, { id: disposalId, lotId, quantity: 4, remainingQty: 6, status: 'COMPLETED' });
  assert.deepEqual(calls.filter(c => /lot.updateMany|disposal.updateMany|trace.create/.test(c.name)).map(c => c.name),
    ['lot.updateMany', 'disposal.updateMany', 'trace.create']);
  const stock = calls.find(c => c.name === 'lot.updateMany')!.args;
  assert.equal(Number(stock.data.remainingQty.decrement), 4);
  assert.equal(stock.where.kitchenId, kitchenId);
  assert.equal(stock.where.status, 'QUARANTINED');
  const trace = calls.find(c => c.name === 'trace.create')!.args.data;
  assert.equal(trace.actorId, actorId);
  assert.equal(trace.metadata.disposalId, disposalId);
  assert.equal(trace.metadata.action, 'EXPIRED_LOT_DISPOSAL');
  assert.equal(trace.metadata.beforeQty,10);
  assert.equal(trace.metadata.afterQty,6);
});

test('full disposal sets lot to DEPLETED and keeps the trace record', async () => {
  const { prisma, calls } = fakeDb({ lotRemaining: 4 });
  const result = await completeDisposalTransaction(prisma, kitchenId, disposalId, actorId);
  assert.equal(result.remainingQty, 0);
  const stock = calls.find(c => c.name === 'lot.updateMany')!.args;
  assert.equal(stock.data.status, 'DEPLETED');
  assert.equal(calls.filter(c => c.name === 'trace.create').length, 1);
});

test('completion requires evidence and valid inventory, without stock modification on early failure', async () => {
  for (const [options, error] of [
    [{ attachmentCount: 0 }, /Phải tải lên ít nhất một biên bản/],
    [{ documentExists: false }, /Phiếu không tồn tại/],
    [{ lotStatus: 'AVAILABLE' }, /trạng thái cách ly/],
    [{ lotRemaining: 3 }, /Không đủ tồn/],
  ] as const) {
    const { prisma, calls } = fakeDb(options);
    await assert.rejects(() => completeDisposalTransaction(prisma, kitchenId, disposalId, actorId), error);
    assert.equal(calls.some(c => c.name === 'lot.updateMany'), false);
    assert.equal(calls.some(c => c.name === 'trace.create'), false);
  }
});

test('concurrent update or already-posted voucher conflict never emits a trace event', async () => {
  for (const options of [{ updateCount: 0 }, { postCount: 0 }]) {
    const { prisma, calls } = fakeDb(options);
    await assert.rejects(() => completeDisposalTransaction(prisma, kitchenId, disposalId, actorId), /Vui lòng tải lại|phiên khác/);
    assert.equal(calls.some(c => c.name === 'trace.create'), false);
  }
});

test('SupplyService denies cross-kitchen disposal write before transaction', async () => {
  const { prisma, calls } = fakeDb();
  const service = new SupplyService(prisma);
  await assert.rejects(() => service.createDisposal(operator, '55555555-5555-4555-8555-555555555555', lotId, draftInput),
    /Không thuộc bếp này/);
  await assert.rejects(() => service.completeDisposal(operator, '55555555-5555-4555-8555-555555555555', disposalId),
    /Không thuộc bếp này/);
  assert.equal(calls.some(c => c.name !== 'kitchen.findUnique'), false);
});
