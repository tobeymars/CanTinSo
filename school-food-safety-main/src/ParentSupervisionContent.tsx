import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, ClipboardCheck, Clock3, FileCheck2, ShieldCheck, X } from 'lucide-react';
import type { School, DayData } from './lib/data';
import type { SupervisionMealType } from './lib/supervisionStatus';
import { getParentPublicSupervision } from './lib/parentSupervisionApi';
import { MealJourneyPanel } from './MealJourney';
import './ParentSupervisionContent.css';

const checks=[
 {id:'ingredient_receipt',title:'Kiểm thực nguyên liệu'},
 {id:'processing',title:'Kiểm tra quá trình chế biến'},
 {id:'before_serving',title:'Kiểm tra trước khi ăn'},
 {id:'food_sample',title:'Lưu mẫu thức ăn'},
];
const stages=[
 {id:'DISPATCHED',title:'Xuất bếp'},
 {id:'ARRIVED',title:'Đến trường'},
 {id:'PLATED',title:'Ra món'},
 {id:'READY',title:'Sẵn sàng phục vụ'},
];
const mealNames={BREAKFAST:'bữa sáng',LUNCH:'bữa trưa',SNACK:'bữa xế'} as const;
type Props={school:School;date:string;mealType:SupervisionMealType};

export default function ParentSupervisionContent({school,date,mealType}:Props){
 const qc=useQueryClient();
 const [preview,setPreview]=useState<string|null>(null);
 const query=useQuery({
  queryKey:['parent-public-supervision',school.id,date,mealType],
  queryFn:()=>getParentPublicSupervision(school.id,date,mealType),
  enabled:!!school.id,
  staleTime:5000,refetchInterval:20000,
 });
 useEffect(()=>{
  const refresh=()=>{void qc.invalidateQueries({queryKey:['parent-public-supervision',school.id]})};
  window.addEventListener('cantinso:business-updated',refresh);
  return ()=>window.removeEventListener('cantinso:business-updated',refresh);
 },[school.id,qc]);
 const record=query.data;
 if(query.isPending)return <div className="loading-grid" role="status" aria-label="Đang tải giám sát công khai"><div className="skeleton"/><div className="skeleton"/></div>;
 if(query.isError)return <div className="error-panel" role="alert"><strong>Chưa tải được giám sát {mealNames[mealType]}</strong><p>{query.error instanceof Error?query.error.message:'Vui lòng thử lại.'} Không hiển thị dữ liệu DEMO thay thế.</p><button type="button" className="outline" onClick={()=>void query.refetch()}>Thử lại</button></div>;
 if(!record)return null;
 const orderedStages=stages.filter(step=>record.kitchenMode==='CENTRAL_KITCHEN'||['PLATED','READY'].includes(step.id));
 const stageEvents:DayData['events']=orderedStages.map(stage=>{
  const row=record.stages.find(item=>item.status===stage.id);
  return {status:stage.id,label:stage.title,time:row?.confirmed?(row.time??''): '',
   actor:row?.confirmed?'Đơn vị phụ trách đã xác nhận':'Chưa có người ghi nhận',
   confirmed:!!row?.confirmed,photos:row?.confirmed?row.photos:[],hasReportedPhotos:!!row?.confirmed&&row.photos.length>0};
 });
 const readyPhoto=stageEvents.find(event=>event.status==='READY'&&event.confirmed)?.photos[0];
 const viewSchool={...school,mode:record.kitchenMode};
 const data:DayData={serviceDate:date,mealType,servings:record.menu?.servings??0,suppliers:0,
  dishes:record.menu?.dishes??[],dishDetails:[],events:stageEvents,
  kitchen:record.kitchenName??'Chưa có thông tin bếp',photo:'',updatedAt:'',
  transportDistanceKm:record.transportDistanceKm??null,transportDurationMinutes:record.transportDurationMinutes??null,mealUseByAt:null,publicInspection:null};
 const verifiedCount=stageEvents.filter(event=>event.confirmed).length;
 const checkCount=record.checks.filter(check=>check.confirmed).length;
 return <div className="parent-public-supervision">
  <section className="supervision-meal-overview" aria-label="Tổng quan giám sát công khai">
   <div><small>Suất dự kiến · {mealNames[mealType]}</small><strong>{record.menu?record.menu.servings.toLocaleString('vi-VN'):'—'}</strong></div>
   <div><small>Món trong thực đơn</small><strong>{record.menu?record.menu.dishes.length:'—'}</strong></div>
   <div><small>Mốc vận hành xác nhận</small><strong>{verifiedCount}/{stageEvents.length}</strong></div>
   <div><small>Hồ sơ kiểm tra công khai</small><strong>{record.inspections.length?'Có hồ sơ tham khảo':'Chưa có hồ sơ theo bữa'}</strong></div>
  </section>
  <section className="card supervision-checklist" aria-label="Trạng thái kiểm thực và lưu mẫu">
   <header className="card-header supervision-checklist-header"><div>
    <div className="section-kicker">KIỂM THỰC VÀ LƯU MẪU THEO BỮA</div>
    <h2>Trạng thái giám sát · {mealNames[mealType]}</h2>
    <p className="muted">Thông tin đã được đơn vị vận hành xác nhận. Phụ huynh chỉ xem, không thực hiện kiểm thực hoặc phê duyệt.</p>
   </div></header>
   <div className="parent-supervision-checks">{checks.map(check=>{
    const status=record.checks.find(row=>row.id===check.id)?.status??'not_reported';
    const confirmed=status==='confirmed';
    return <article key={check.id} className={'parent-supervision-check'+(status==='needs_attention'?' needs-attention':'')}>
     {confirmed?<CheckCircle2 size={20}/>:status==='needs_attention'?<AlertCircle size={20}/>:<Clock3 size={20}/>}
     <span><strong>{check.title}</strong><small>{confirmed?'Bếp đã ghi nhận đạt':
       status==='needs_attention'?'Có vấn đề cần xử lý':
       status==='revision_requested'?'Đang điều chỉnh hồ sơ':'Chưa có kết quả xác nhận để công khai'}</small></span>
    </article>;
   })}</div>
  </section>
  <section className="card supervision-journey-actions" aria-label="Các mốc vận hành">
   <header className="card-header supervision-checklist-header"><div>
    <div className="section-kicker">CÁC MỐC VẬN HÀNH</div><h2>Trạng thái từ bếp đến phục vụ · {mealNames[mealType]}</h2>
    <p className="muted">Thứ tự ghi nhận theo bữa ăn. Chỉ công khai các mốc đã được xác nhận.</p>
   </div></header>
   <div className="parent-supervision-checks">{orderedStages.map(step=>{
    const row=record.stages.find(event=>event.status===step.id);
    return <article key={step.id} className="parent-supervision-check">
     {row?.confirmed?<CheckCircle2 size={20}/>:<Clock3 size={20}/>}
     <span><strong>{step.title}</strong><small>{row?.confirmed?(row.time||'Đã xác nhận'):'Chưa có mốc được xác nhận'}</small></span>
    </article>;
   })}</div>
  </section>
  <section className="card supervision-meal-approval" aria-label="Tổng hợp giám sát theo bữa">
   <header className="card-header supervision-checklist-header"><div>
    <div className="section-kicker">TỔNG HỢP HỒ SƠ THEO BỮA</div>
    <h2><ShieldCheck size={20}/> Tiến độ giám sát & an toàn · {mealNames[mealType]}</h2>
    <p className="muted">Kết quả ghi nhận vận hành không thay thế kết luận an toàn thực phẩm của cơ quan có thẩm quyền.</p>
   </div></header>
   <div className="parent-supervision-summary"><span><ClipboardCheck size={17}/> Kiểm thực: {checkCount}/{checks.length}</span><span><CheckCircle2 size={17}/> Mốc vận hành: {verifiedCount}/{stageEvents.length}</span></div>
  </section>
  <div className="content-grid">
   <MealJourneyPanel school={viewSchool} serviceDate={date} mealType={mealType} data={data} role="parent"
    publicQrs={record.qrs??[]} onReadyPhotoClick={()=>{if(readyPhoto)setPreview(readyPhoto)}}/>
   <section className="card detail-section public-inspection-card" aria-label="Kết quả kiểm tra công khai">
    <header className="card-header"><div><div className="section-kicker">KẾT QUẢ CÓ THẨM QUYỀN</div><h2>Kiểm tra công khai · {mealNames[mealType]}</h2></div><ShieldCheck/></header>
    {!record.inspections.length?<div className="empty-state"><FileCheck2 size={38}/>
     <h3>Chưa có kết quả kiểm tra công khai riêng cho {mealNames[mealType]}</h3>
     <p>Nhật ký vận hành không thay thế kết quả kiểm tra của cơ quan có thẩm quyền.</p>
    </div>:<div className="parent-supervision-inspections">{record.inspections.map(item=><article key={item.id} className="inspection-record">
      <div className="inspection-record-top"><span className="inspection-published"><CheckCircle2 size={14}/> Đã công khai</span></div>
      <h3>{item.title}</h3>
      <span className={'inspection-outcome '+item.outcome}>{item.outcome==='follow_up_required'?<AlertCircle size={14}/>:<CheckCircle2 size={14}/>}
       {item.outcome==='follow_up_required'?'Có nội dung cần theo dõi':'Không có nội dung cần theo dõi thêm'}
      </span>
      <p className="inspection-summary">{item.summary}</p>
      <div className="inspection-facts"><div><ClipboardCheck size={17}/><span><small>Số nội dung cần theo dõi</small><strong>{item.findingCount}</strong></span></div>
       <div><Clock3 size={17}/><span><small>Ngày kiểm tra</small><strong>{new Date(item.inspectedAt+'T12:00:00').toLocaleDateString('vi-VN')}</strong></span></div></div>
      <div className="inspection-authority"><ShieldCheck size={19}/><span><small>Đơn vị thực hiện</small><strong>{item.authority}</strong></span></div>
      <div className="inspection-scope"><small>Phạm vi công khai</small><p>{item.scope}</p></div>
      <footer className="inspection-record-footer"><span>{item.recordNumber}</span><span>Công khai: {item.publishedAt?new Date(item.publishedAt).toLocaleString('vi-VN'):'—'}</span></footer>
     </article>)}</div>}
    <div className="privacy"><ShieldCheck size={20}/><p>Hồ sơ chỉ áp dụng cho trường, ngày và bữa ăn ghi trên biên bản; không tự động xác nhận an toàn cho các bữa khác.</p></div>
   </section>
  </div>
  {preview&&<div className="parent-supervision-photo-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setPreview(null)}}>
    <div role="dialog" aria-modal="true" aria-label="Ảnh Sẵn sàng phục vụ đã xác nhận" className="parent-supervision-photo-dialog">
      <button type="button" onClick={()=>setPreview(null)} aria-label="Đóng ảnh"><X size={20}/></button>
      <h3>Ảnh Sẵn sàng phục vụ · {mealNames[mealType]}</h3>
      <img src={preview} alt="Ảnh thực tế đã xác nhận của bữa ăn" />
    </div>
   </div>}
 </div>;
}
