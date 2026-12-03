import { useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, ArrowDownToLine, BarChart3, CalendarDays, ShieldCheck, MessageSquare, Truck, RefreshCw } from 'lucide-react';
import { getStoredUser } from './lib/authApi';
import { getWardReportInsights, type WardReportInsights } from './lib/usersApi';
import './WardReportCharts.css';

type Tab='overview'|'operations'|'safety'|'feedback';
const tabs: {id:Tab;label:string;icon:typeof BarChart3}[]=[
 {id:'overview',label:'Tổng quan',icon:BarChart3},
 {id:'operations',label:'Vận hành',icon:Truck},
 {id:'safety',label:'An toàn thực phẩm',icon:ShieldCheck},
 {id:'feedback',label:'Phản ánh',icon:MessageSquare},
];
const number=(v:number)=>v.toLocaleString('vi-VN');
const dateLabel=(value:string)=>value.slice(8,10)+'/'+value.slice(5,7);
const isoDate=(d:Date)=>d.toISOString().slice(0,10);
function startOfRange(to:string,length:number){
 const date=new Date(to+'T00:00:00.000Z');
 date.setUTCDate(date.getUTCDate()-(length-1));
 return isoDate(date);
}
function escapeCell(value:string|number){
 const content=String(value);
 const safe=/^\s*[=+@-]/.test(content)&&! /^-?\d+(\.\d+)?$/.test(content)?"'"+content:content;
 return '"'+safe.replace(/"/g,'""')+'"';
}
function exportPeriod(data:WardReportInsights){
 const rows:(string|number)[][]=[
  ['BÁO CÁO THỐNG KÊ UBND – DỮ LIỆU API'],
  ['Từ ngày',data.from,'Đến ngày',data.to],
  [],
  ['Ngày','Bữa đã duyệt','Sẵn sàng phục vụ','Đang triển khai','Chưa có mốc','Suất dự kiến','Phản ánh','Phản ánh hiện đã phản hồi'],
  ...data.days.map(row=>[row.date,row.approvedMeals,row.ready,row.progress,row.notRecorded,row.plannedServings,row.feedbackTotal,row.feedbackReplied]),
  [],
  ['Trường','Suất dự kiến','Bữa đã duyệt','Bữa sẵn sàng','Phản ánh'],
  ...data.schools.map(row=>[row.schoolName,row.plannedServings,row.approvedMeals,row.readyMeals,row.feedbackTotal]),
  [],
  ['Chỉ tiêu hồ sơ','Đã xác nhận','Đã báo cáo (chưa xác nhận)','Chưa ghi nhận'],
  ...data.checks.map(row=>[row.label,row.confirmed,row.reported,row.notRecorded]),
  [],
  ['Ghi chú',data.notes.checks],
 ];
 const blob=new Blob(['\uFEFF'+rows.map(row=>row.map(escapeCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
 const url=URL.createObjectURL(blob);
 const a=document.createElement('a');a.href=url;a.download='Thong-ke-UBND-'+data.from+'-'+data.to+'.csv';a.click();
 window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
function EmptyChart({message='Chưa có dữ liệu trong khoảng thời gian và bộ lọc đã chọn.'}:{message?:string}){
 return <div className="ward-chart-empty"><AlertCircle size={22}/><p>{message}</p></div>;
}
function ChartLegend({items}:{items:{label:string;kind:string}[]}){
 return <div className="ward-chart-legend">{items.map(item=><span key={item.kind}><i className={'ward-chart-dot is-'+item.kind}/>{item.label}</span>)}</div>;
}
function DailyBars({data}:{data:WardReportInsights}){
 const activeDays=data.days.filter(row=>row.approvedMeals>0);
 const totalMeals=activeDays.reduce((sum,row)=>sum+row.approvedMeals,0);
 const totals=activeDays.reduce((result,row)=>({
  ready:result.ready+row.ready,
  progress:result.progress+row.progress,
  notRecorded:result.notRecorded+row.notRecorded,
 }),{ready:0,progress:0,notRecorded:0});
 return <div className="ward-chart-card ward-chart-card--timeline">
  <div className="ward-chart-card-heading"><div><h4>Tiến độ phục vụ theo ngày có bữa ăn</h4>
   <p>Chỉ hiển thị ngày có thực đơn đã được BGH duyệt, tránh các cột trống không có giá trị so sánh.</p></div></div>
  {!activeDays.length?<EmptyChart message="Không có bữa ăn được duyệt trong kỳ này."/>:<>
   <div className="ward-chart-timeline-summary">
    <div><strong>{number(totalMeals)}</strong><span>Bữa đã duyệt</span></div>
    <div><strong>{number(activeDays.length)}</strong><span>Ngày có bữa</span></div>
    <div><strong>{number(totals.ready)}</strong><span>Sẵn sàng</span></div>
   </div>
   <ChartLegend items={[{label:'Sẵn sàng',kind:'ready'},{label:'Đang triển khai',kind:'progress'},{label:'Chưa ghi nhận mốc',kind:'pending'}]}/>
   <div className="ward-chart-timeline">
    {activeDays.map(row=><div key={row.date} className="ward-chart-timeline-row">
     <div className="ward-chart-timeline-date"><strong>{dateLabel(row.date)}</strong>
      <small>{number(row.approvedMeals)} bữa được duyệt</small></div>
     <div className="ward-chart-timeline-track" role="img"
      aria-label={dateLabel(row.date)+': '+row.ready+' sẵn sàng, '+row.progress+' đang triển khai, '+row.notRecorded+' chưa ghi nhận mốc'}>
      {row.ready>0&&<span className="is-ready" style={{width:row.ready/row.approvedMeals*100+'%'}}/>}
      {row.progress>0&&<span className="is-progress" style={{width:row.progress/row.approvedMeals*100+'%'}}/>}
      {row.notRecorded>0&&<span className="is-pending" style={{width:row.notRecorded/row.approvedMeals*100+'%'}}/>}
     </div>
     <span className="ward-chart-timeline-total">{number(row.ready)}/{number(row.approvedMeals)} sẵn sàng</span>
    </div>)}
   </div>
   <p className="ward-chart-timeline-note">{activeDays.length} / {data.days.length} ngày trong kỳ có thực đơn được duyệt. Ngày không có thực đơn được duyệt không được coi là bữa ăn chậm hoặc vi phạm.</p>
  </>}
 </div>;
}
function SchoolBars({data}:{data:WardReportInsights}){
 const schools=[...data.schools].sort((a,b)=>b.plannedServings-a.plannedServings);
 const max=Math.max(1,...schools.map(row=>row.plannedServings));
 return <div className="ward-chart-card">
  <div className="ward-chart-card-heading"><div><h4>Suất dự kiến theo trường</h4><p>Tổng suất theo phiên bản thực đơn đã duyệt trong kỳ.</p></div></div>
  {!schools.some(row=>row.approvedMeals>0)?<EmptyChart message="Chưa có thực đơn được duyệt trong kỳ này."/>:
   <div className="ward-chart-school-list">{schools.map(row=><div className="ward-chart-school" key={row.schoolId}>
    <div><strong title={row.schoolName}>{row.schoolName}</strong><span>{number(row.plannedServings)} suất</span></div>
    <div className="ward-chart-meter"><span style={{width:(row.plannedServings/max*100)+'%'}}/></div>
   </div>)}</div>}
 </div>;
}
function MilestoneBars({data}:{data:WardReportInsights}){
 return <div className="ward-chart-card">
  <div className="ward-chart-card-heading"><div><h4>Các mốc vận hành đã xác nhận</h4><p>Bếp tại trường không có mốc Xuất bếp và Đến trường.</p></div></div>
  {!data.stages.some(row=>row.eligible>0)?<EmptyChart/>:<div className="ward-chart-stages">
   {data.stages.map(stage=><div className="ward-chart-stage" key={stage.key}>
    <div><strong>{stage.label}</strong><span>{stage.confirmed}/{stage.eligible} bữa phù hợp</span></div>
    <div className="ward-chart-meter"><span style={{width:stage.eligible?stage.confirmed/stage.eligible*100+'%':'0%'}}/></div>
   </div>)}
  </div>}
 </div>;
}
function SafetyBars({data}:{data:WardReportInsights}){
 const totals=data.checks.reduce((n,item)=>n+item.confirmed+item.reported+item.notRecorded,0);
 return <div className="ward-chart-card">
  <div className="ward-chart-card-heading"><div><h4>Ghi nhận kiểm thực và lưu mẫu</h4><p>Đối chiếu hồ sơ của các bữa có thực đơn được duyệt.</p></div></div>
  <ChartLegend items={[{label:'Đã xác nhận',kind:'ready'},{label:'Đã báo cáo, chưa xác nhận',kind:'progress'},{label:'Chưa ghi nhận',kind:'pending'}]}/>
  {!totals?<EmptyChart message="Chưa có bữa được duyệt để đối chiếu hồ sơ kiểm thực."/>:
  <div className="ward-chart-checks">{data.checks.map(check=>{
   const total=check.confirmed+check.reported+check.notRecorded;
   return <div className="ward-chart-check" key={check.key}>
    <strong>{check.label}</strong>
    <div className="ward-chart-check-track" aria-label={check.label+': '+check.confirmed+' xác nhận, '+check.reported+' đã báo cáo, '+check.notRecorded+' chưa ghi nhận'}>
     {total>0&&<><span className="is-ready" style={{width:check.confirmed/total*100+'%'}}/>
      <span className="is-progress" style={{width:check.reported/total*100+'%'}}/>
      <span className="is-pending" style={{width:check.notRecorded/total*100+'%'}}/></>}
    </div>
    <span>{number(check.confirmed)} / {number(total)}</span>
   </div>;
  })}</div>}
  <p className="ward-chart-warning"><AlertCircle size={15}/> Đây là trạng thái ghi nhận hồ sơ, không phải đánh giá an toàn thực phẩm hoặc kết luận kiểm tra.</p>
 </div>;
}
function FeedbackBars({data}:{data:WardReportInsights}){
 const max=Math.max(1,...data.days.map(row=>row.feedbackTotal));
 return <div className="ward-chart-card">
  <div className="ward-chart-card-heading"><div><h4>Phản ánh phụ huynh theo ngày gửi</h4><p>Phân loại theo trạng thái phản hồi hiện tại của BGH.</p></div></div>
  <ChartLegend items={[{label:'Đã phản hồi',kind:'ready'},{label:'Chờ phản hồi',kind:'pending'}]}/>
  {data.feedback.total===0?<EmptyChart message="Chưa có phản ánh phụ huynh trong kỳ này."/>:
  <div className="ward-chart-scroll"><div className="ward-chart-daily" style={{minWidth:Math.max(430,data.days.length*46)}}>
   {data.days.map(row=><div className="ward-chart-day" key={row.date}>
    <span className="ward-chart-day-value">{row.feedbackTotal||''}</span>
    <div className="ward-chart-day-column" aria-label={dateLabel(row.date)+': '+row.feedbackReplied+' đã phản hồi, '+(row.feedbackTotal-row.feedbackReplied)+' chờ phản hồi'}>
     <div className="is-ready" style={{height:row.feedbackReplied/max*100+'%'}}/>
     <div className="is-pending" style={{height:(row.feedbackTotal-row.feedbackReplied)/max*100+'%'}}/>
    </div><small>{dateLabel(row.date)}</small>
   </div>)}
  </div></div>}
 </div>;
}
export default function WardReportCharts({to,schools}:{to:string;schools:{id:string;name:string}[]}){
 const user=getStoredUser();
 const [tab,setTab]=useState<Tab>('overview');
 const [period,setPeriod]=useState('7');
 const [schoolId,setSchoolId]=useState('');
 const [mealType,setMealType]=useState('');
 const from=useMemo(()=>startOfRange(to,Number(period)),[to,period]);
 const stats=useQuery({
  queryKey:['ward-report-insights',user?.id,from,to,schoolId,mealType],
  queryFn:()=>getWardReportInsights({from,to,schoolId,mealType}),
  enabled:user?.role==='UBND_ADMIN',staleTime:30000,refetchInterval:60000,
 });
 const data=stats.data;
 const totals=useMemo(()=>({
  approved:data?.days.reduce((n,row)=>n+row.approvedMeals,0)??0,
  servings:data?.days.reduce((n,row)=>n+row.plannedServings,0)??0,
  ready:data?.days.reduce((n,row)=>n+row.ready,0)??0,
 }),[data]);
 return <section className="card ward-charts">
  <header className="ward-charts-header"><div><span className="section-kicker">PHÂN TÍCH DỮ LIỆU THEO PHƯỜNG</span>
   <h2>Biểu đồ giám sát bữa ăn học đường</h2>
   <p>Thống kê theo ngày, trường và bữa ăn, sử dụng dữ liệu API trong phạm vi UBND quản lý.</p>
  </div><button type="button" className="outline" onClick={()=>void stats.refetch()} disabled={stats.isFetching}>
   <RefreshCw size={16}/> {stats.isFetching?'Đang cập nhật':'Làm mới biểu đồ'}
  </button></header>
  <div className="ward-chart-filters">
   <label><CalendarDays size={15}/> Thời gian
    <select value={period} onChange={e=>setPeriod(e.target.value)}>
     <option value="1">Trong ngày</option><option value="7">7 ngày</option><option value="30">30 ngày</option>
    </select>
   </label>
   <label>Trường học
    <select value={schoolId} onChange={e=>setSchoolId(e.target.value)}>
     <option value="">Tất cả trường</option>{schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}
    </select>
   </label>
   <label>Bữa ăn
    <select value={mealType} onChange={e=>setMealType(e.target.value)}>
     <option value="">Tất cả bữa</option><option value="BREAKFAST">Bữa sáng</option>
     <option value="LUNCH">Bữa trưa</option><option value="SNACK">Bữa xế</option>
    </select>
   </label>
   <div className="ward-chart-range">{dateLabel(from)} – {dateLabel(to)} / {to.slice(0,4)}</div>
  </div>
  <div role="tablist" aria-label="Nhóm biểu đồ báo cáo UBND" className="ward-chart-tabs">
   {tabs.map(item=><button key={item.id} type="button" role="tab" aria-selected={tab===item.id}
    className={tab===item.id?'active':''} onClick={()=>setTab(item.id)}>
    <item.icon size={16}/>{item.label}
   </button>)}
  </div>
  {stats.isError&&<div className="ward-chart-error" role="alert"><AlertCircle size={18}/>
   <span>{stats.error instanceof Error?stats.error.message:'Không tải được dữ liệu biểu đồ.'}</span>
   <button type="button" className="outline" onClick={()=>void stats.refetch()}>Thử lại</button>
  </div>}
  {stats.isPending&&<div className="ward-chart-empty"><RefreshCw size={22}/><p>Đang tổng hợp dữ liệu theo kỳ từ API...</p></div>}
  {data&&!stats.isError&&<>
   <div className="ward-chart-metrics">
    <div><span>Bữa được duyệt</span><strong>{number(totals.approved)}</strong></div>
    <div><span>Suất dự kiến</span><strong>{number(totals.servings)}</strong></div>
    <div><span>Sẵn sàng phục vụ</span><strong>{number(totals.ready)}</strong></div>
    <div><span>Phản ánh trong kỳ</span><strong>{number(data.feedback.total)}</strong></div>
   </div>
   <div className="ward-chart-content" role="tabpanel">
    {tab==='overview'&&<><DailyBars data={data}/><SchoolBars data={data}/></>}
    {tab==='operations'&&<><DailyBars data={data}/><MilestoneBars data={data}/></>}
    {tab==='safety'&&<><SafetyBars data={data}/><div className="ward-chart-card"><h4>Hồ sơ pháp lý và dinh dưỡng</h4>
     <EmptyChart message="Chưa tổng hợp được dữ liệu xác minh pháp lý và kết quả dinh dưỡng theo tiêu chí chung. Không tự suy diễn trạng thái đạt chuẩn."/></div></>}
    {tab==='feedback'&&<><FeedbackBars data={data}/><div className="ward-chart-card">
      <h4>Tình trạng phản hồi</h4>
      <div className="ward-chart-feedback-summary"><div><strong>{number(data.feedback.replied)}</strong><span>Đã được BGH phản hồi</span></div>
       <div><strong>{number(data.feedback.received)}</strong><span>Đang chờ phản hồi</span></div></div>
      <p className="ward-chart-warning">Đã phản hồi không đồng nghĩa phản ánh đã được giải quyết.</p>
    </div></>}
   </div>
   <div className="ward-chart-footer"><p><AlertCircle size={15}/> Các biểu đồ dựa trên dữ liệu đã ghi nhận; trường hợp không có thông tin được ghi là chưa có dữ liệu, không mặc định là vi phạm.</p>
    <button type="button" className="outline" onClick={()=>exportPeriod(data)}><ArrowDownToLine size={15}/> Xuất CSV theo kỳ</button>
   </div>
  </>}
 </section>;
}
