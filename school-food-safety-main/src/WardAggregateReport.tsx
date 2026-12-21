import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Link } from 'react-router-dom';
import { Activity, AlertCircle, ArrowDownToLine, ArrowRight, Clock3, RefreshCw, School, Search, Users, Utensils, X } from 'lucide-react';
import { useUI } from './lib/store';
import { getStoredUser } from './lib/authApi';
import { getWardDailyReport, type WardReportRow } from './lib/usersApi';
import './WardAggregateReport.css';
import WardReportCharts from './WardReportCharts';

const statusLabels:Record<string,string>={
  NO_APPROVED_MENU:'Chưa có thực đơn duyệt',
  NOT_RECORDED:'Chưa ghi nhận mốc',
  DISPATCHED:'Đã xuất bếp',
  ARRIVED:'Đã đến trường',
  PLATED:'Đã ra món',
  READY:'Sẵn sàng phục vụ',
};
const mealLabels:Record<string,string>={
  BREAKFAST:'Bữa sáng',LUNCH:'Bữa trưa',SNACK:'Bữa xế',DINNER:'Bữa tối',
};
const fmt=(n:number)=>n.toLocaleString('vi-VN');
function csvCell(value:string|number):string{
  // A leading apostrophe prevents spreadsheet formula execution from API-provided text.
  const s=String(value);
  const safe=/^[\s]*[=+@\-]/.test(s) && !/^-?\d+(\.\d+)?$/.test(s)?"'"+s:s;
  return '"'+safe.replace(/"/g,'""')+'"';
}
function downloadCsv(rows:Array<Array<string|number>>,date:string){
  const blob=new Blob(['\uFEFF'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'});
  const url=URL.createObjectURL(blob),link=document.createElement('a');
  link.href=url;link.download='Bao-cao-tong-hop-UBND-'+date+'.csv';link.click();
  window.setTimeout(()=>URL.revokeObjectURL(url),30000);
}
export default function WardAggregateReport({overview=false}:{overview?:boolean}){
  const {date}=useUI();
  const user=getStoredUser();
  const qc=useQueryClient();
  const [search,setSearch]=useState('');
  const [status,setStatus]=useState('all');
  const [page,setPage]=useState(1);
  const [pageSize,setPageSize]=useState(10);
  const [detail,setDetail]=useState<WardReportRow|null>(null);
  const [notice,setNotice]=useState('');
  const enabled=user?.role==='UBND_ADMIN';
  const report=useQuery({
    queryKey:['ward-daily-report',user?.id,date],
    queryFn:()=>getWardDailyReport(date),
    enabled,
    staleTime:30000,
    refetchInterval:60000,
  });
  const rows=useMemo(()=>report.data?.rows??[],[report.data?.rows]);
  const filtered=useMemo(()=>rows.filter(row=>
    (row.schoolName+' '+(mealLabels[row.mealType??'']??'')).toLocaleLowerCase('vi')
      .includes(search.trim().toLocaleLowerCase('vi')) &&
    (status==='all'||row.status===status)
  ),[rows,search,status]);
  // Both dashboard and detailed ward report use the same filtered, read-only API data.
  const pageCount=Math.max(1,Math.ceil(filtered.length/pageSize));
  const currentPage=Math.min(page,pageCount);
  const visibleRows=filtered.slice((currentPage-1)*pageSize,currentPage*pageSize);
  useEffect(()=>{setPage(1);setDetail(null);},[date]);
  const exportReport=()=>{
    if(!report.data||report.isError)return;
    downloadCsv([
      ['BÁO CÁO TỔNG HỢP UBND – DỮ LIỆU API'],
      ['Ngày báo cáo',new Date(date+'T12:00:00').toLocaleDateString('vi-VN')],
      ['Trường thuộc phường',report.data.schoolsCount],
      ['Suất đăng ký',report.data.registeredServings],
      ['Suất đã chốt',report.data.lockedServings],
      ['Suất thực tế',report.data.actualServings],
      ['Bữa ăn đang triển khai',report.data.mealsInProgress],
      ['Phản ánh trong ngày',report.data.feedbackCount],
      [],
      ['Trường học','Hình thức','Bữa ăn','Suất đăng ký','Suất đã chốt','Suất thực tế','Trạng thái bữa ăn','Đối chiếu thực đơn','Phiên bản'],
      ...filtered.map(row=>[
        row.schoolName,
        row.mode==='ON_SITE'?'Nấu tại trường':row.mode==='CENTRAL_KITCHEN'?'Bếp trung tâm':'Chưa xác định',
        mealLabels[row.mealType??'']??'Chưa có bữa được duyệt',
        row.registeredServings??'Chưa đăng ký',
        row.lockedServings??'Chưa chốt',
        row.actualServings??'Chưa ghi nhận',
        statusLabels[row.status]??'Chưa xác định',
        row.menuStatus==='APPROVED'?'Đã duyệt':'Chưa có thực đơn được duyệt',
        row.revisionNo??'',
      ]),
      [],
      ['Ghi chú','Suất đăng ký từ lựa chọn phụ huynh; suất đã chốt từ bản khóa; suất thực tế từ Ra món đã xác nhận. Chưa có dữ liệu không tương đương 0 suất.']
    ],date);
    setNotice('Đã xuất báo cáo CSV theo ngày và bộ lọc đang xem từ dữ liệu API.');
  };
  if(!enabled)return <section className="card ward-report"><p role="alert">Chỉ tài khoản UBND được truy cập báo cáo địa bàn.</p></section>;
  return <div className="ward-report">
    <div className="admin-stats ward-report-stats" aria-label="Chỉ số điều hành UBND">
      {[
        {icon:School,label:'Trường trong chế độ xem',value:report.data?.schoolsCount},
        {icon:Utensils,label:'Suất đã chốt',value:report.data?.lockedServings},
        {icon:Clock3,label:'Bữa ăn đang triển khai',value:report.data?.mealsInProgress},
        {icon:Users,label:'Phản ánh trong ngày',value:report.data?.feedbackCount},
      ].map(item=><div className="card admin-stat" key={item.label}>
        <item.icon size={21}/>
        <strong>{report.isPending?'…':report.isError?'—':fmt(item.value??0)}</strong>
        <span>{item.label}</span>
      </div>)}
    </div>
    {!overview&&<WardReportCharts to={date} schools={Array.from(
      new Map(rows.map(item=>[item.schoolId,{id:item.schoolId,name:item.schoolName}])).values()
    )}/>}
    <section className="card ward-report-panel">
      <div className="card-header ward-report-panel-head">
        <div>
          <div className="section-kicker">GIÁM SÁT BỮA ĂN THEO TỪNG TRƯỜNG</div>
          <h2>{overview?'Thực đơn & bữa ăn toàn địa bàn':'Báo cáo thực đơn & bữa ăn toàn địa bàn'}</h2>
          <p className="muted">Số liệu thực tế từ API theo ngày đang chọn, chỉ gồm các trường thuộc phường quản lý. UBND theo dõi và đối chiếu, không thêm, sửa hoặc xóa dữ liệu.</p>
        </div>
        <div className="ward-report-actions">
          {overview&&<Link className="outline ward-report-navigation-link" to="/giam-sat"><Activity size={16}/> Xem giám sát & an toàn</Link>}
          {overview&&<Link className="outline ward-report-navigation-link" to="/bao-cao">Báo cáo tổng hợp <ArrowRight size={15}/></Link>}
          <button className="outline" type="button" onClick={()=>void qc.invalidateQueries({queryKey:['ward-daily-report',user?.id,date]})} disabled={report.isFetching}><RefreshCw size={15}/> {report.isFetching?'Đang tải…':'Làm mới'}</button>
          <button className="outline" type="button" onClick={exportReport} disabled={report.isPending||report.isError}><ArrowDownToLine size={16}/> Xuất CSV</button>
        </div>
      </div>
      {notice&&<p className="ward-report-notice" role="status">{notice}</p>}
      {report.isError&&<div className="ward-report-error" role="alert">
        <AlertCircle size={18}/><div><strong>Không tải được báo cáo</strong><p>{report.error instanceof Error?report.error.message:'Không kết nối được với API.'}</p></div>
        <button className="outline" type="button" onClick={()=>void report.refetch()}>Thử lại</button>
      </div>}
      <div className="table-filters ward-report-filters">
        <label className="table-search"><Search size={16}/><input type="search" aria-label="Tìm trường trong danh sách"
          value={search} onChange={event=>{setSearch(event.target.value);setPage(1);}} placeholder="Tìm trường học…"/></label>
        <select aria-label="Lọc trạng thái suất ăn" value={status} onChange={event=>{setStatus(event.target.value);setPage(1);}}>
          <option value="all">Tất cả trạng thái</option>
          {Object.entries(statusLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}
        </select>
      </div>
      <div className="table-scroll"><table>
        <thead><tr><th>Trường học</th><th>Hình thức</th><th>Đăng ký</th><th>Đã chốt</th><th>Thực tế</th><th>Trạng thái bữa ăn</th><th>Đối chiếu thực đơn</th><th>Chi tiết</th></tr></thead>
        <tbody>{!report.isError&&!report.isPending&&visibleRows.map(row=><tr key={row.id}>
          <td><strong>{row.schoolName}</strong><small>{new Date(date+'T12:00:00').toLocaleDateString('vi-VN')} · {mealLabels[row.mealType??'']??'Chưa có bữa duyệt'}</small></td>
          <td>{row.mode==='ON_SITE'?'Nấu tại trường':row.mode==='CENTRAL_KITCHEN'?'Bếp trung tâm':'Chưa xác định'}</td>
          <td>{row.registeredServings===null?'—':fmt(row.registeredServings)}</td>
          <td>{row.lockedServings===null?'Chưa chốt':fmt(row.lockedServings)}</td>
          <td>{row.actualServings===null?'Chưa ghi nhận':fmt(row.actualServings)}</td>
          <td><span className="admin-status">{statusLabels[row.status]??'Chưa xác định'}</span></td>
          <td><span className={'sync-status '+(row.menuStatus==='APPROVED'?'synced':'missing')}>{row.menuStatus==='APPROVED'?'Đã duyệt':'Chưa có thực đơn duyệt'}</span></td>
          <td><button type="button" className="icon-button" aria-label={'Xem chi tiết '+row.schoolName} onClick={()=>setDetail(row)}><ArrowRight size={17}/></button></td>
        </tr>)}</tbody>
      </table>
      {report.isPending&&<div className="empty-state">Đang tải dữ liệu báo cáo…</div>}
      {!report.isPending&&!report.isError&&!filtered.length&&<div className="empty-state"><Search size={25}/><h3>Không có kết quả phù hợp</h3><p>Thử thay đổi từ khóa hoặc bộ lọc trạng thái.</p></div>}
      </div>
      {!report.isPending&&!report.isError&&filtered.length>0&&<nav className="ward-report-pagination" aria-label="Phân trang danh sách trường và bữa ăn">
        <span className="ward-report-pagination__summary">Hiển thị <strong>{(currentPage-1)*pageSize+1}–{Math.min(currentPage*pageSize,filtered.length)}</strong> / <strong>{filtered.length}</strong> dòng</span>
        <div className="ward-report-pagination__right">
          <label htmlFor="ward-report-page-size">Số dòng/trang
            <select id="ward-report-page-size" value={pageSize} onChange={event=>{setPageSize(Number(event.target.value));setPage(1);}}>
              <option value={10}>10</option>
              <option value={20}>20</option>
              <option value={50}>50</option>
            </select>
          </label>
          <div className="ward-report-pagination__controls">
            <button type="button" className="outline" disabled={currentPage===1} onClick={()=>setPage(p=>Math.max(1,p-1))}>Trước</button>
            <span aria-live="polite">Trang <strong>{currentPage}</strong> / {pageCount}</span>
            <button type="button" className="outline" disabled={currentPage===pageCount} onClick={()=>setPage(p=>Math.min(pageCount,p+1))}>Sau</button>
          </div>
        </div>
      </nav>}
      <div className="table-note"><AlertCircle size={15}/> Báo cáo dựa trên dữ liệu API của phường đang đăng nhập. Số suất là kế hoạch đã duyệt; mốc vận hành là bản ghi nghiệp vụ, không phải kết luận an toàn thực phẩm.</div>
    </section>
    <div className="admin-info-grid ward-report-notes">
      <section className="card admin-note"><h3>Hồ sơ rõ ràng, thông tin minh bạch</h3><p>Tài liệu và hồ sơ an toàn thực phẩm được quản lý riêng, không tự suy diễn trạng thái xác minh từ báo cáo.</p></section>
      <section className="card admin-note"><h3>Đúng tiến trình từng bữa ăn</h3><p>Bữa ăn từ bếp trung tâm và bếp tại trường có các mốc vận hành khác nhau. Chỉ những mốc đã ghi nhận mới được tổng hợp.</p></section>
    </div>
    {detail&&<div className="ward-report-modal-backdrop" role="presentation" onMouseDown={event=>{if(event.currentTarget===event.target)setDetail(null)}}>
      <section role="dialog" aria-modal="true" aria-labelledby="ward-report-detail-title" aria-describedby="ward-report-detail-subtitle" className="ward-report-modal ward-report-modal--enhanced">
        <header>
          <div className="ward-report-modal__identity">
            <span className="ward-report-modal__eyebrow"><School size={14}/> BÁO CÁO BỮA ĂN · CHỈ ĐỌC</span>
            <h2 id="ward-report-detail-title">{detail.schoolName}</h2>
            <p id="ward-report-detail-subtitle"><Clock3 size={14}/> Ngày {new Date(date+'T12:00:00').toLocaleDateString('vi-VN')} <span aria-hidden="true">·</span> {mealLabels[detail.mealType??'']??'Chưa có bữa được duyệt'}</p>
          </div>
          <button type="button" aria-label="Đóng chi tiết" onClick={()=>setDetail(null)}><X size={18}/></button>
        </header>
        <div className="ward-report-modal__body">
          <div className="ward-report-modal__context">
            <span><Utensils size={15}/>{detail.mode==='ON_SITE'?'Nấu tại trường':detail.mode==='CENTRAL_KITCHEN'?'Bếp trung tâm':'Chưa xác định hình thức'}</span>
            <span className={detail.menuStatus==='APPROVED'?'ward-report-modal__pill ward-report-modal__pill--success':'ward-report-modal__pill ward-report-modal__pill--neutral'}>
              {detail.menuStatus==='APPROVED'?'Thực đơn đã duyệt':'Chưa có thực đơn duyệt'}
            </span>
            {detail.revisionNo!==null&&<span className="ward-report-modal__pill ward-report-modal__pill--neutral">Phiên bản {detail.revisionNo}</span>}
          </div>
          <h3 className="ward-report-modal__section-title">Đối chiếu số suất ăn</h3>
          <div className="ward-report-modal__servings">
            <article className="ward-report-modal__stat">
              <span>Suất đăng ký</span>
              <strong>{detail.registeredServings===null?'—':fmt(detail.registeredServings)}</strong>
              <small>Phụ huynh lựa chọn</small>
            </article>
            <article className="ward-report-modal__stat ward-report-modal__stat--accent">
              <span>Suất đã chốt</span>
              <strong>{detail.lockedServings===null?'—':fmt(detail.lockedServings)}</strong>
              <small>{detail.lockedServings===null?'Chưa chốt số suất':'Bếp chuẩn bị theo chốt'}</small>
            </article>
            <article className="ward-report-modal__stat">
              <span>Suất thực tế</span>
              <strong>{detail.actualServings===null?'—':fmt(detail.actualServings)}</strong>
              <small>{detail.actualServings===null?'Chưa ghi nhận Ra món':'Ra món đã xác nhận'}</small>
            </article>
          </div>
          <div className="ward-report-modal__difference">
            <div><strong>Chênh lệch thực tế so với đã chốt</strong><span>Suất thực tế − Suất đã chốt</span></div>
            <b className={detail.actualServings!==null&&detail.lockedServings!==null&&detail.actualServings!==detail.lockedServings?'ward-report-modal__difference-value is-different':'ward-report-modal__difference-value'}>
              {detail.actualServings!==null&&detail.lockedServings!==null?(detail.actualServings-detail.lockedServings>0?'+':'')+fmt(detail.actualServings-detail.lockedServings)+' suất':'Chưa đủ dữ liệu'}
            </b>
          </div>
          <h3 className="ward-report-modal__section-title">Tiến trình thực hiện</h3>
          <div className="ward-report-modal__progress">
            <span className={detail.status==='READY'?'ward-report-modal__progress-icon is-ready':'ward-report-modal__progress-icon'}><Activity size={18}/></span>
            <div><strong>{statusLabels[detail.status]??'Chưa xác định'}</strong>
              <small>{detail.status==='NOT_RECORDED'?'Chưa có mốc giám sát được xác nhận cho bữa ăn này.':'Trạng thái tổng hợp từ mốc giám sát đã ghi nhận.'}</small>
            </div>
          </div>
          <p className="ward-report-modal__disclaimer"><AlertCircle size={15}/> Suất thực tế chỉ được ghi nhận khi mốc Ra món được xác nhận. Chưa có dữ liệu không đồng nghĩa với 0 suất.</p>
        </div>
        <footer><button type="button" className="outline" onClick={()=>setDetail(null)}>Đóng</button></footer>
      </section>
    </div>}
  </div>;
}
