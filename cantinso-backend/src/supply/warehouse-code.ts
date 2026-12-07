import { randomUUID } from 'node:crypto';

/**
 * Generate unique operational identifiers on the server, never from browser time/state.
 * UUID suffix prevents collisions even when two operators submit at the same instant.
 * External invoice numbers, supplier lot labels and tax codes are not generated here.
 */
export type AutoCodeKind='supplier'|'product'|'receipt'|'lot'|'issue'|'return'|'disposal'|'payment';
const PREFIX:Record<AutoCodeKind,string>={
  supplier:'NCC',product:'SP',receipt:'NK',lot:'LO',issue:'XK',
  return:'NH',disposal:'XL',payment:'PC',
};
export function newWarehouseCode(kind:AutoCodeKind,now:Date=new Date(),id:string=randomUUID()):string {
  if(Number.isNaN(now.getTime())||!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(id))
    throw new Error('Tham số sinh mã không hợp lệ.');
  const date=now.toISOString().slice(0,10).replaceAll('-','');
  return `${PREFIX[kind]}-${date}-${id.replaceAll('-','').toUpperCase()}`;
}

/** Input is optional on create. On update the persisted code is immutable. */
export function warehouseCodeOrGenerate(value:unknown,kind:AutoCodeKind):string {
  return typeof value==='string'&&value.trim()?value.trim():newWarehouseCode(kind);
}
