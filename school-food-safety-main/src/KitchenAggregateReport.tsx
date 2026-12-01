import { useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowDownToLine, CalendarDays, RefreshCw, FileBarChart2, AlertTriangle } from 'lucide-react';
import { fetchMyKitchenContext } from './lib/myKitchenApi';
import { listMealPlansForStatus, type MealPlanRow } from './lib/mealPlanApi';
import { getReportStockVouchers, getSupplyLots, getSupplyFinance, type ReportStockVoucher } from './lib/supplyApi';
import { getStoredUser } from './lib/authApi';
import './KitchenAggregateReport.css';

const day=(value?:string|null)=>value?.slice(0,10)??'';
const fmt=(n:number)=>n.toLocaleString('vi-VN');
const money=(n:number)=>n.toLocaleString('vi-VN',{maximumFractionDigits:0})+' đ';
const meal=(value:string)=>({BREAKFAST:'Bữa sáng',LUNCH:'Bữa trưa',SNACK:'Bữa xế',DINNER:'Bữa tối'} as Record<string,string>)[value]??value;
const csvCell=(value:string|number)=>'"'+String(value).replace(/"/g,'""')+'"';
const currentRevision=(p:MealPlanRow)=>[...p.revisions].sort((a,b)=>b.revisionNo-a.revisionNo)[0];
const counts=(p:MealPlanRow)=>currentRevision(p)?.ageGroups.reduce((sum,g)=>sum+g.plannedServings,0)??0;

export default function KitchenAggregateReport(){
  const user=getStoredUser();
  const kitchenId=user?.role==='CENTRAL_KITCHEN'?user.kitchenId:null;
  const qc=useQueryClient();
  const [from,setFrom]=useState(()=>new Date(Date.now()-6*86400000).toLocaleDateString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}));
  const [to,setTo]=useState(()=>new Date().toLocaleDateString('sv-SE',{timeZone:'Asia/Ho_Chi_Minh'}));
  const [schoolId,setSchoolId]=useState('');
  const [mealType,setMealType]=useState('');
  const [status,setStatus]=useState('');
  const [notice,setNotice]=useState('');
  const context=useQuery({queryKey:['report-kitchen',kitchenId],queryFn:fetchMyKitchenContext,enabled:!!kitchenId});
  const plansQuery=useQuery({queryKey:['report-plans',kitchenId],queryFn:listMealPlansForStatus,enabled:!!kitchenId});
  const vouchersQuery=useQuery({queryKey:['report-vouchers',kitchenId,from,to],queryFn:()=>getReportStockVouchers(kitchenId!,from,to),enabled:!!kitchenId&&from<=to});
  const lotsQuery=useQuery({queryKey:['report-lots',kitchenId],queryFn:()=>getSupplyLots(kitchenId!),enabled:!!kitchenId});
  const financeQuery=useQuery({queryKey:['report-finance',kitchenId],queryFn:()=>getSupplyFinance(kitchenId!),enabled:!!kitchenId});
  const schoolRows=context.data?.kitchen.schools??[];
  const allowedIds=new Set(schoolRows.map(s=>s.school.id));
  const valid=from<=to && from!=='' && to!=='' && (Date.parse(to)-Date.parse(from))<=92*86400000;
  const plans=useMemo(()=> (plansQuery.data??[]).filter(p=>
    allowedIds.has(p.schoolId) && day(p.serviceDate)>=from && day(p.serviceDate)<=to &&
    (!schoolId||p.schoolId===schoolId)&&(!mealType||p.mealType===mealType)&&
    (!status||currentRevision(p)?.status===status)
  ).sort((a,b)=>b.serviceDate.localeCompare(a.serviceDate)),[plansQuery.data,context.data,from,to,schoolId,mealType,status]);
  // When filtering by approval state, only count vouchers associated with those matching meal plans.
  const visiblePlanKeys=new Set(plans.map(p=>p.schoolId+'|'+day(p.serviceDate)+'|'+p.mealType));
  // Inventory issue reporting is scoped by school, service date and meal, not by voucher posting day.
  const issued=useMemo(()=>(vouchersQuery.data??[]).filter(v=>v.kind==='ISSUE'&&v.status==='POSTED' &&
    !!v.schoolId&&allowedIds.has(v.schoolId)&&day(v.serviceDate)>=from&&day(v.serviceDate)<=to&&
    (!schoolId||v.schoolId===schoolId)&&(!mealType||v.mealType===mealType)&&
    (!status||visiblePlanKeys.has(v.schoolId+'|'+day(v.serviceDate)+'|'+v.mealType))
  ),[vouchersQuery.data,context.data,from,to,schoolId,mealType,status,plans]);
  const returned=useMemo(()=>(vouchersQuery.data??[]).filter(v=>v.kind==='RETURN'&&v.status==='POSTED'&&
    !!v.schoolId&&allowedIds.has(v.schoolId)&&day(v.serviceDate)>=from&&day(v.serviceDate)<=to&&
    (!schoolId||v.schoolId===schoolId)&&(!mealType||v.mealType===mealType)&&
    (!status||visiblePlanKeys.has(v.schoolId+'|'+day(v.serviceDate)+'|'+v.mealType))
  ),[vouchersQuery.data,context.data,from,to,schoolId,mealType,status,plans]);
  const issueTotals=useMemo(()=>{
    const result=new Map<string,{issued:number;returned:number;unit:string;ingredient:string}>();
    for(const [type,items] of [['issued',issued],['returned',returned]] as const){
      for(const voucher of items){
        const ingredient=voucher.lot?.ingredient;
        if(!ingredient||voucher.quantity==null)continue;
        const key=ingredient.id+'|'+(voucher.unit??'');
        const row=result.get(key)??{issued:0,returned:0,unit:voucher.unit??'',ingredient:ingredient.name};
        row[type]+=voucher.quantity;
        result.set(key,row);
      }
    }
    return [...result.values()].sort((a,b)=>a.ingredient.localeCompare(b.ingredient,'vi'));
  },[issued,returned]);
  const approved=plans.filter(p=>currentRevision(p)?.status==='APPROVED');
  const plannedServings=approved.reduce((sum,p)=>sum+counts(p),0);
  const byPlan=new Map<string,ReportStockVoucher[]>();
  for(const v of issued){const key=v.schoolId+'|'+day(v.serviceDate)+'|'+v.mealType;byPlan.set(key,[...(byPlan.get(key)??[]),v]);}
  const rows=plans.map(p=>({plan:p,rev:currentRevision(p),issueCount:(byPlan.get(p.schoolId+'|'+day(p.serviceDate)+'|'+p.mealType)??[]).length}));
  const loading=context.isPending||plansQuery.isPending||(valid&&vouchersQuery.isPending);
  const error=context.isError||plansQuery.isError||(valid&&vouchersQuery.isError);
  const partial=lotsQuery.isError||financeQuery.isError;
  const exportCsv=()=>{
    if(error||loading||!valid)return;
    const metadata=[
      ['BÁO CÁO TỔNG HỢP BẾP TRUNG TÂM'],['Bếp',context.data?.kitchen.name??''],
      ['Từ ngày',from,'Đến ngày',to],['Trường',schoolRows.find(x=>x.school.id===schoolId)?.school.name??'Tất cả trường được phân công'],
      ['Bữa ăn',mealType?meal(mealType):'Tất cả'],['Trạng thái thực đơn',status||'Tất cả'],
      [],['Ngày phục vụ','Trường','Bữa ăn','Phiên bản','Trạng thái duyệt','Suất dự kiến (đã duyệt)','Số phiếu xuất kho'],
      ...rows.map(({plan,rev,issueCount})=>[day(plan.serviceDate),plan.school?.name??schoolRows.find(x=>x.school.id===plan.schoolId)?.school.name??'',meal(plan.mealType),rev?.revisionNo??'',rev?.status??'',rev?.status==='APPROVED'?counts(plan):'',issueCount]),
      [],['Nguyên liệu','Đã xuất','Nhập hoàn','Xuất ròng','Đơn vị'],
      ...issueTotals.map(row=>[row.ingredient,row.issued,row.returned,row.issued-row.returned,row.unit]),
      [],['Ghi chú','Xuất ròng dựa trên phiếu xuất và nhập hoàn đã ghi sổ, tính theo ngày phục vụ; không chứng minh món đã sử dụng lô cụ thể.'],
      ['Ghi chú','Giá trị tài chính của bếp được hiển thị riêng, không cộng chung vào báo cáo lọc theo từng trường.']
    ];
    const content='\uFEFF'+metadata.map(r=>r.map(csvCell).join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8;'}));
    const anchor=document.createElement('a');anchor.href=url;anchor.download='bao-cao-bep-trung-tam-'+from+'_'+to+'.csv';anchor.click();URL.revokeObjectURL(url);
    setNotice('Đã xuất CSV từ dữ liệu API trong phạm vi được phân quyền.');
  };
  const refresh=()=>void Promise.all([
    qc.invalidateQueries({queryKey:['report-kitchen',kitchenId]}),
    qc.invalidateQueries({queryKey:['report-plans',kitchenId]}),
    qc.invalidateQueries({queryKey:['report-vouchers',kitchenId]}),
    qc.invalidateQueries({queryKey:['report-lots',kitchenId]}),
    qc.invalidateQueries({queryKey:['report-finance',kitchenId]})
  ]);
  if(!kitchenId)return <section className="card kitchen-report"><p role="alert">Tài khoản không có quyền xem báo cáo bếp trung tâm.</p></section>;
  return <section className="kitchen-report">
    <header className="card kitchen-report-head">
      <div><span className="section-kicker">BÁO CÁO VẬN HÀNH · DỮ LIỆU API</span><h2><FileBarChart2 size={23}/> Báo cáo tổng hợp bếp trung tâm</h2>
      <p>{context.data?.kitchen.name??'Bếp được phân công'} · Tổng hợp theo trường, ngày phục vụ, bữa ăn và hồ sơ kho</p></div>
      <div className="kitchen-report-actions"><button type="button" className="outline" onClick={refresh}><RefreshCw size={15}/> Làm mới</button>
      <button type="button" className="primary" onClick={exportCsv} disabled={loading||error||!valid}><ArrowDownToLine size={15}/> Xuất CSV</button></div>
    </header>
    <div className="card kitchen-report-filters">
      <label>Từ ngày<input type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
      <label>Đến ngày<input type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
      <label>Trường<select value={schoolId} onChange={e=>setSchoolId(e.target.value)}><option value="">Tất cả trường phân công</option>{schoolRows.map(s=><option key={s.school.id} value={s.school.id}>{s.school.name}</option>)}</select></label>
      <label>Bữa<select value={mealType} onChange={e=>setMealType(e.target.value)}><option value="">Tất cả bữa</option>{['BREAKFAST','LUNCH','SNACK','DINNER'].map(v=><option key={v} value={v}>{meal(v)}</option>)}</select></label>
      <label>Trạng thái duyệt<select value={status} onChange={e=>setStatus(e.target.value)}><option value="">Tất cả</option>{['APPROVED','SUBMITTED','DRAFT','RETURNED'].map(v=><option key={v} value={v}>{v==='APPROVED'?'Đã duyệt':v==='SUBMITTED'?'Chờ duyệt':v==='DRAFT'?'Bản nháp':'Trả lại'}</option>)}</select></label>
    </div>
    {!valid&&<p className="kitchen-report-error" role="alert">Khoảng ngày không hợp lệ. Vui lòng chọn tối đa 93 ngày và bảo đảm ngày bắt đầu không sau ngày kết thúc.</p>}
    {error&&<p className="kitchen-report-error" role="alert">Không tải được dữ liệu thực đơn, phiếu kho hoặc phạm vi phân công. Báo cáo không được xuất khi dữ liệu chưa đầy đủ.</p>}
    {partial&&<p className="kitchen-report-error" role="alert">Một số dữ liệu kho hoặc tài chính chưa tải được; các bảng liên quan sẽ không hiển thị số liệu giả.</p>}
    {notice&&<p className="kitchen-report-notice" role="status">{notice}</p>}
    <div className="kitchen-report-kpis">
      <article className="card"><span>Thực đơn đã duyệt</span><strong>{loading?'…':error?'—':fmt(approved.length)}</strong><small>Trong bộ lọc</small></article>
      <article className="card"><span>Suất dự kiến được duyệt</span><strong>{loading?'…':error?'—':fmt(plannedServings)}</strong><small>Không phải suất phục vụ thực tế</small></article>
      <article className="card"><span>Phiếu xuất kho</span><strong>{loading?'…':error?'—':fmt(issued.length)}</strong><small>Ngày phục vụ trong khoảng chọn</small></article>
      <article className="card"><span>Bữa chưa ghi nhận xuất kho</span><strong>{loading?'…':error?'—':fmt(approved.filter(p=>!(byPlan.get(p.schoolId+'|'+day(p.serviceDate)+'|'+p.mealType)?.length)).length)}</strong><small>Chỉ đối chiếu theo trường / ngày / bữa</small></article>
    </div>
    <div className="card kitchen-report-section">
      <h3><CalendarDays size={18}/> Báo cáo thực đơn và xuất kho</h3>
      <div className="kitchen-report-table-wrap"><table><thead><tr><th>Ngày phục vụ</th><th>Trường</th><th>Bữa</th><th>Phiên bản</th><th>Trạng thái</th><th>Suất duyệt</th><th>Phiếu xuất</th></tr></thead>
        <tbody>{!loading&&!error&&valid&&rows.map(({plan,rev,issueCount})=><tr key={plan.id}>
          <td>{new Date(day(plan.serviceDate)+'T12:00:00').toLocaleDateString('vi-VN')}</td>
          <td>{plan.school?.name??schoolRows.find(s=>s.school.id===plan.schoolId)?.school.name??'—'}</td>
          <td>{meal(plan.mealType)}</td><td>{rev?.revisionNo??'—'}</td>
          <td>{rev?.status==='APPROVED'?'Đã duyệt':rev?.status==='SUBMITTED'?'Chờ duyệt':rev?.status==='RETURNED'?'Trả lại':rev?.status??'Chưa ghi nhận'}</td>
          <td>{rev?.status==='APPROVED'?fmt(counts(plan)):'—'}</td><td>{vouchersQuery.isError?'—':issueCount}</td></tr>)}
        {!loading&&!error&&valid&&!rows.length&&<tr><td colSpan={7}>Không có dữ liệu trong khoảng lọc.</td></tr>}
        {loading&&<tr><td colSpan={7}>Đang tải dữ liệu…</td></tr>}</tbody></table></div>
    </div>
    <div className="kitchen-report-grid">
      <section className="card kitchen-report-section"><h3>Xuất kho theo nguyên liệu</h3>
        <p className="kitchen-report-description">Chỉ cộng trong cùng nguyên liệu và đơn vị ghi nhận, không quy đổi tùy ý.</p>
        <div className="kitchen-report-table-wrap"><table><thead><tr><th>Nguyên liệu</th><th>Xuất</th><th>Nhập hoàn</th><th>Ròng</th></tr></thead>
        <tbody>{!loading&&!error&&issueTotals.map((row,i)=><tr key={row.ingredient+'-'+row.unit+'-'+i}><td>{row.ingredient} <small>({row.unit})</small></td><td>{fmt(row.issued)}</td><td>{fmt(row.returned)}</td><td>{fmt(row.issued-row.returned)}</td></tr>)}
          {!loading&&!error&&!issueTotals.length&&<tr><td colSpan={4}>Chưa có phiếu xuất hoặc nhập hoàn phù hợp.</td></tr>}</tbody></table></div>
      </section>
      <section className="card kitchen-report-section"><h3><AlertTriangle size={18}/> Tình trạng kho & tài chính</h3>
        <dl className="kitchen-report-facts">
          <div><dt>Lô đang cách ly</dt><dd>{lotsQuery.isPending?'…':lotsQuery.isError?'—':fmt((lotsQuery.data??[]).filter(l=>l.status==='QUARANTINED').length)}</dd></div>
          <div><dt>Lô đã hết hạn</dt><dd>{lotsQuery.isPending?'…':lotsQuery.isError?'—':fmt((lotsQuery.data??[]).filter(l=>l.status==='EXPIRED').length)}</dd></div>
          <div><dt>Giá trị nhập mua</dt><dd>{financeQuery.isPending?'…':financeQuery.isError?'—':money(financeQuery.data?.totals.totalPurchase??0)}</dd></div>
          <div><dt>Công nợ nhà cung cấp</dt><dd>{financeQuery.isPending?'…':financeQuery.isError?'—':money(financeQuery.data?.totals.debt??0)}</dd></div>
        </dl>
        <p className="kitchen-report-description">Chỉ số kho và tài chính là tổng hiện tại của bếp, không áp dụng bộ lọc ngày / trường / bữa phía trên.</p>
      </section>
    </div>
    <p className="kitchen-report-footnote">Báo cáo dựa trên dữ liệu API, chỉ gồm trường được bếp phân công. Phiếu xuất kho không chứng minh đã giao hàng hoặc sử dụng nguyên liệu trong món cụ thể. Số liệu suất ăn là kế hoạch đã duyệt.</p>
  </section>;
}
