import { test } from 'node:test';
import { strict as assert } from 'node:assert';
import { requireSafeMealForStage, requireRemediationEvidence } from './food-safety-incident-policy';

const pass={status:'confirmed',inspection:{isPass:true}};
const failure={status:'reported',inspection:{isPass:false},needsAttention:true};
test('failed processing inspection blocks dispatch and serving',()=>{
  for(const stage of ['DISPATCHED','PLATED','READY'])
    assert.throws(()=>requireSafeMealForStage(stage,{processing:failure}),/bước 2/);
});
test('a reopened failed check cannot bypass the serving hold',()=>{
  assert.throws(()=>requireSafeMealForStage('READY',{before_serving:{...failure,status:'revision_requested'}}),/bước 3/);
});
test('step three check is mandatory before ready, but not before portioning',()=>{
  assert.doesNotThrow(()=>requireSafeMealForStage('PLATED',{processing:pass}));
  assert.throws(()=>requireSafeMealForStage('READY',{processing:pass}),/bước 3/);
  assert.doesNotThrow(()=>requireSafeMealForStage('READY',{processing:pass,before_serving:pass}));
});
test('failed before-serving check blocks further portioning and readiness',()=>{
  for(const stage of ['PLATED','READY'])
    assert.throws(()=>requireSafeMealForStage(stage,{before_serving:failure}),/bước 3/);
});
test('step one failed receipt blocks dispatch and serving',()=>{
  assert.throws(()=>requireSafeMealForStage('DISPATCHED',{ingredient_receipt:{status:'reported',ingredientPass:false}}),/bước 1/);
});
test('a passed revision requires meaningful remediation note and actions',()=>{
  const revised={dishes:[{disposition:'Đã thay dụng cụ, vệ sinh và kiểm tra lại đạt'}]};
  assert.throws(()=>requireRemediationEvidence(failure,revised,'đạt'),/10 ký tự/);
  assert.throws(()=>requireRemediationEvidence(failure,{dishes:[{disposition:'Không có'}]},'Đã kiểm tra lại đầy đủ'),/biện pháp khắc phục/);
  assert.doesNotThrow(()=>requireRemediationEvidence(failure,revised,'Đã xử lý và kiểm tra lại'));
});
