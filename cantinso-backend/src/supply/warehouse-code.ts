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
  // Use the local Vietnamese accounting day, including just after midnight.
  const parts=new Intl.DateTimeFormat('en-US',{timeZone:'Asia/Ho_Chi_Minh',
    year:'numeric',month:'2-digit',day:'2-digit'}).formatToParts(now);
  const datePart=(type:string)=>parts.find(part=>part.type===type)?.value??'';
  const date=datePart('year')+datePart('month')+datePart('day');
  return `${PREFIX[kind]}-${date}-${id.replaceAll('-','').toUpperCase()}`;
}

/** Input is optional on create. On update the persisted code is immutable. */
export function warehouseCodeOrGenerate(value:unknown,kind:AutoCodeKind):string {
  return typeof value==='string'&&value.trim()?value.trim():newWarehouseCode(kind);
}
