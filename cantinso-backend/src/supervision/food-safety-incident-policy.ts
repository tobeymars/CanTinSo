import { ConflictException } from '@nestjs/common';

type Check = {status?:unknown;ingredientPass?:unknown;inspection?:{isPass?:unknown};needsAttention?:unknown};
const asCheck=(value:unknown):Check=>value && typeof value==='object' && !Array.isArray(value)?value as Check:{};

/**
 * Stop forwarding unsafe meals. The UI is not an authorization boundary:
 * enforce the check against persisted inspection records in the API transaction.
 * A reopened failed form stays blocked until a new compliant check is recorded.
 */
export function requireSafeMealForStage(stage:string,checks:Record<string,unknown>):void {
  if(!['DISPATCHED','PLATED','READY'].includes(stage))return;
  for(const id of ['ingredient_receipt','processing','before_serving'] as const){
    // Before-serving inspection is performed after portioning, so it is
    // mandatory only for READY, not at dispatch/portioning.
    if(id==='before_serving' && stage==='DISPATCHED')continue;
    const check=asCheck(checks[id]);
    const fails=check.ingredientPass===false || check.inspection?.isPass===false ||
      (check.status==='revision_requested' && check.needsAttention===true);
    if(fails || (check.status==='revision_requested' && stage==='READY')){
      throw new ConflictException('Kiểm thực '+(id==='ingredient_receipt'?'bước 1':id==='processing'?'bước 2':'bước 3')+
        ' chưa đạt hoặc đang điều chỉnh. Phải khắc phục và kiểm tra lại trước khi tiếp tục phục vụ.');
    }
  }
  if(stage==='READY'){
    const before=asCheck(checks.before_serving);
    if(before.status!=='confirmed' || before.inspection?.isPass!==true)
      throw new ConflictException('Kiểm thực bước 3 phải được ghi nhận Đạt trước khi Sẵn sàng phục vụ.');
  }
}

/** A previously failed item cannot be silently changed to PASS in its revision. */
export function requireRemediationEvidence(previous:unknown,next:unknown,note:string):void {
  const before=asCheck(previous);
  if(before.inspection?.isPass!==false && before.ingredientPass!==false)return;
  if(note.trim().length<10)
    throw new ConflictException('Cần ghi rõ lý do và biện pháp khắc phục (ít nhất 10 ký tự) khi kiểm tra lại hồ sơ Không đạt.');
  const inspection=next && typeof next==='object'?next as {dishes?:unknown}:null;
  const lines=Array.isArray(inspection?.dishes)?inspection.dishes:[];
  if(before.inspection?.isPass===false){
    if(!lines.length || lines.some(line=>{
      const record=line && typeof line==='object'?line as Record<string,unknown>:{};
      const disposition=typeof record.disposition==='string'?record.disposition.trim():'';
      return disposition.length<10 || /^(không có|khong co|none|n\/a)$/i.test(disposition);
    }))throw new ConflictException('Phải ghi biện pháp khắc phục cụ thể cho từng món khi kiểm tra lại hồ sơ Không đạt.');
  }
}
