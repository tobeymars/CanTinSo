import { useEffect, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Clock3, FileImage, Inbox, MessageSquareText, RefreshCw, Search, X } from 'lucide-react';
import { getStoredUser } from './lib/authApi';
import { getWardFeedbackDetail, listWardFeedback, downloadKitchenExplanationDocument, type WardFeedbackFilters } from './lib/parentFeedbackApi';
import './WardFeedbackInbox.css';

const kindLabel=(kind:string)=>kind==='MENU_SUGGESTION'?'Góp ý thực đơn':'Phản ánh chất lượng bữa ăn';
const formatTime=(time:string)=>new Date(time).toLocaleString('vi-VN',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'});
const initialFilters:WardFeedbackFilters={page:1,pageSize:10,schoolId:'',kind:'',status:'',q:'',from:'',to:''};

export default function WardFeedbackInbox(){
 const user=getStoredUser();
 const enabled=user?.role==='UBND_ADMIN';
 const queryClient=useQueryClient();
 const [filters,setFilters]=useState<WardFeedbackFilters>(initialFilters);
 const [keyword,setKeyword]=useState('');
 const [selected,setSelected]=useState<string|null>(null);
 const [showPhotos,setShowPhotos]=useState(false);
 const [imageZoom,setImageZoom]=useState<string|null>(null);
 const report=useQuery({
  queryKey:['ward-parent-feedback',user?.id,filters],
  queryFn:()=>listWardFeedback(filters),
  enabled,
  staleTime:15000,refetchInterval:30000,
 });
 const detail=useQuery({
  queryKey:['ward-parent-feedback-detail',user?.id,selected],
  queryFn:()=>getWardFeedbackDetail(selected!),
  enabled:enabled&&!!selected,
  staleTime:15000,
 });
 const setFilter=<K extends keyof WardFeedbackFilters>(key:K,value:WardFeedbackFilters[K])=>{
  setFilters(previous=>({...previous,[key]:value,page:1}));
 };
 useEffect(()=>{
  const timer=window.setTimeout(()=>setFilters(current=>
   current.q===keyword.trim()?current:{...current,q:keyword.trim(),page:1}
  ),300);
  return ()=>window.clearTimeout(timer);
 },[keyword]);
 useEffect(()=>{
  const onKeyDown=(event:KeyboardEvent)=>{
   if(event.key==='Escape'){
    if(imageZoom)setImageZoom(null);
    else if(selected){setSelected(null);setShowPhotos(false);}
   }
  };
  window.addEventListener('keydown',onKeyDown);
  return ()=>window.removeEventListener('keydown',onKeyDown);
 },[selected,imageZoom]);
 const closeDetail=()=>{setSelected(null);setShowPhotos(false);setImageZoom(null);};
 if(!enabled)return <section className="card ward-feedback"><p role="alert">Chỉ tài khoản UBND mới được xem phản ánh thuộc phường quản lý.</p></section>;
 const rows=report.data?.items??[];
 const page=report.data?.page??filters.page;
 const pages=report.data?.pages??1;
 const count=report.data?.total??0;
 const start=count===0?0:(page-1)*filters.pageSize+1;
 const end=Math.min(page*filters.pageSize,count);
 return <section className="card ward-feedback">
  <header className="ward-feedback-header">
   <div className="ward-feedback-heading">
    <span className="ward-feedback-icon"><MessageSquareText size={22}/></span>
    <div><span className="section-kicker">THEO DÕI Ý KIẾN TRÊN ĐỊA BÀN</span>
     <h2>Hộp tiếp nhận phản ánh & góp ý</h2>
     <p>Ý kiến phụ huynh gửi tới các trường thuộc phường. UBND theo dõi tiến độ, BGH chịu trách nhiệm phản hồi.</p>
    </div>
   </div>
   <button type="button" className="outline ward-feedback-refresh" disabled={report.isFetching}
     onClick={()=>void queryClient.invalidateQueries({queryKey:['ward-parent-feedback',user?.id]})}>
     <RefreshCw size={16}/>{report.isFetching?'Đang tải…':'Làm mới'}
   </button>
  </header>
  <div className="ward-feedback-stats" aria-label="Thống kê phản ánh theo bộ lọc">
   <div><Inbox size={20}/><span>Tổng phản ánh</span><strong>{report.isPending||report.isError?'—':count.toLocaleString('vi-VN')}</strong></div>
   <div><Clock3 size={20}/><span>Chờ BGH phản hồi</span><strong>{report.isPending||report.isError?'—':(report.data?.received??0).toLocaleString('vi-VN')}</strong></div>
   <div><CheckCircle2 size={20}/><span>BGH đã phản hồi</span><strong>{report.isPending||report.isError?'—':(report.data?.replied??0).toLocaleString('vi-VN')}</strong></div>
  </div>
  <div className="ward-feedback-filters">
   <label className="ward-feedback-search">Tìm phản ánh
    <div><Search size={17}/><input value={keyword} onChange={e=>setKeyword(e.target.value)} maxLength={120} type="search" placeholder="Nội dung, tên trường..." /></div>
   </label>
   <label>Trường học
    <select value={filters.schoolId} onChange={e=>setFilter('schoolId',e.target.value)}>
     <option value="">Tất cả trường</option>
     {(report.data?.schools??[]).map(school=><option key={school.id} value={school.id}>{school.name}</option>)}
    </select>
   </label>
   <label>Loại ý kiến
    <select value={filters.kind} onChange={e=>setFilter('kind',e.target.value)}>
     <option value="">Tất cả loại</option><option value="MENU_SUGGESTION">Góp ý thực đơn</option>
     <option value="MEAL_QUALITY_REPORT">Phản ánh chất lượng</option>
    </select>
   </label>
   <label>Trạng thái
    <select value={filters.status} onChange={e=>setFilter('status',e.target.value)}>
     <option value="">Tất cả trạng thái</option><option value="RECEIVED">Chờ phản hồi</option>
     <option value="REPLIED">Đã phản hồi</option>
    </select>
   </label>
   <label>Từ ngày
    <input type="date" max={filters.to||undefined} value={filters.from} onChange={e=>setFilter('from',e.target.value)}/>
   </label>
   <label>Đến ngày
    <input type="date" min={filters.from||undefined} value={filters.to} onChange={e=>setFilter('to',e.target.value)}/>
   </label>
  </div>
  <div className="ward-feedback-table-wrap">
   <table className="ward-feedback-table">
    <thead><tr><th>Ngày gửi</th><th>Trường học</th><th>Loại ý kiến</th><th>Nội dung</th><th>Trạng thái</th><th>Chi tiết</th></tr></thead>
    <tbody>{!report.isPending&&!report.isError&&rows.map(item=><tr key={item.id}>
     <td className="ward-feedback-nowrap">{formatTime(item.createdAt)}</td>
     <td><strong>{item.schoolName}</strong></td>
     <td>{kindLabel(item.kind)}</td>
     <td><div className="ward-feedback-excerpt">{item.content}</div>
      {item.attachmentCount>0&&<small className="ward-feedback-attachments"><FileImage size={13}/>{item.attachmentCount} ảnh</small>}
     </td>
     <td><span className={'ward-feedback-status '+(item.status==='REPLIED'?'is-replied':'is-pending')}>
       {item.status==='REPLIED'?'Đã phản hồi':'Chờ phản hồi'}</span></td>
     <td><button type="button" className="outline ward-feedback-view" onClick={()=>{setSelected(item.id);setShowPhotos(false)}}>Xem</button></td>
    </tr>)}</tbody>
   </table>
   {report.isPending&&<div className="ward-feedback-state"><RefreshCw className="spin" size={25}/><strong>Đang tải phản ánh từ hệ thống...</strong></div>}
   {report.isError&&<div className="ward-feedback-state" role="alert"><AlertCircle size={28}/>
    <strong>Không tải được phản ánh</strong>
    <p>{report.error instanceof Error?report.error.message:'Không thể kết nối với API.'}</p>
    <button type="button" className="outline" onClick={()=>void report.refetch()}>Thử lại</button>
   </div>}
   {!report.isPending&&!report.isError&&rows.length===0&&<div className="ward-feedback-state">
    <Inbox size={31}/><strong>Chưa có phản ánh phù hợp</strong>
    <p>Ý kiến do phụ huynh gửi tới các trường thuộc phường sẽ xuất hiện tại đây. Có thể điều chỉnh bộ lọc để kiểm tra lịch sử.</p>
   </div>}
  </div>
  {!report.isPending&&!report.isError&&<nav className="ward-feedback-pagination" aria-label="Phân trang phản ánh">
   <span>Hiển thị <strong>{start}–{end}</strong> / <strong>{count}</strong> phản ánh</span>
   <div><label htmlFor="ward-feedback-page-size">Số dòng/trang</label>
    <select id="ward-feedback-page-size" value={filters.pageSize} onChange={e=>setFilter('pageSize',Number(e.target.value))}>
     <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
    </select>
    <button type="button" className="outline" disabled={page<=1} onClick={()=>setFilters(f=>({...f,page:Math.max(1,page-1)}))}>Trước</button>
    <span className="ward-feedback-page">Trang {page}/{pages}</span>
    <button type="button" className="outline" disabled={page>=pages} onClick={()=>setFilters(f=>({...f,page:Math.min(pages,page+1)}))}>Sau</button>
   </div>
  </nav>}
  <p className="ward-feedback-footnote"><AlertCircle size={15}/> UBND chỉ xem dữ liệu trong phạm vi phường. Nội dung và hình ảnh do phụ huynh gửi; trạng thái “Đã phản hồi” không đồng nghĩa phản ánh đã được giải quyết hoặc kết luận chất lượng bữa ăn.</p>
  {selected&&<div className="ward-feedback-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)closeDetail()}}>
   <section className="ward-feedback-dialog" role="dialog" aria-modal="true" aria-labelledby="ward-feedback-dialog-title">
    <header><div><span className="section-kicker">HỒ SƠ PHẢN ÁNH · CHỈ XEM</span>
     <h3 id="ward-feedback-dialog-title">Chi tiết phản ánh & góp ý</h3>
     <p>UBND theo dõi nội dung và phản hồi của nhà trường, không chỉnh sửa dữ liệu.</p>
    </div><button type="button" aria-label="Đóng chi tiết" onClick={closeDetail}><X size={19}/></button></header>
    <div className="ward-feedback-dialog-body">
     {detail.isPending&&<div className="ward-feedback-state"><RefreshCw className="spin" size={24}/> Đang tải chi tiết...</div>}
     {detail.isError&&<div className="ward-feedback-state" role="alert"><AlertCircle size={25}/>
      <p>{detail.error instanceof Error?detail.error.message:'Không tải được chi tiết phản ánh.'}</p>
      <button type="button" className="outline" onClick={()=>void detail.refetch()}>Thử lại</button>
     </div>}
     {detail.data&&<>
      <dl className="ward-feedback-facts">
       <div><dt>Trường tiếp nhận</dt><dd>{detail.data.schoolName}</dd></div>
       <div><dt>Thời gian gửi</dt><dd>{formatTime(detail.data.createdAt)}</dd></div>
       <div><dt>Loại ý kiến</dt><dd>{kindLabel(detail.data.kind)}</dd></div>
       <div><dt>Trạng thái</dt><dd>{detail.data.status==='REPLIED'?'BGH đã phản hồi':'Chờ BGH phản hồi'}</dd></div>
      </dl>
      <section className="ward-feedback-detail-section"><h4>Nội dung phụ huynh gửi</h4><p className="ward-feedback-message">{detail.data.content}</p></section>
      <section className="ward-feedback-detail-section"><h4>Hình ảnh đính kèm ({detail.data.attachments.length})</h4>
       {detail.data.attachments.length>0?<><button type="button" className="outline" onClick={()=>setShowPhotos(v=>!v)}>
        {showPhotos?'Ẩn ảnh':'Xem ảnh đính kèm'}
       </button>{showPhotos&&<div className="ward-feedback-photo-grid">{detail.data.attachments.map(file=>
        <button type="button" key={file.id} onClick={()=>setImageZoom(file.dataUrl)} aria-label={'Phóng to '+file.name}>
         <img src={file.dataUrl} alt={'Ảnh minh chứng: '+file.name}/>
         <span>{file.name}</span>
        </button>)}</div>}</>:<p className="ward-feedback-muted">Không có ảnh đính kèm.</p>}
      </section>
      <section className="ward-feedback-detail-section">
       <h4>Giải trình nghiệp vụ của bếp</h4>
       {detail.data.kitchenExplanations?.length?detail.data.kitchenExplanations.map(note=>
        <div className="ward-feedback-kitchen-explanation" key={note.id}>
         <strong>{note.kitchen.name}</strong>
         <small>{note.author.fullName} · {formatTime(note.createdAt)}</small>
         {note.fileName&&<button type="button" className="outline" onClick={()=>void downloadKitchenExplanationDocument(note.id,note.fileName!).catch(error=>window.alert(error instanceof Error?error.message:'Không thể tải văn bản.'))}>Tải văn bản Word: {note.fileName}</button>}
         {note.content&&<p>{note.content}</p>}
        </div>):<p className="ward-feedback-muted">Chưa có giải trình từ bếp.</p>}
       <p className="ward-feedback-muted">Đây là thông tin giải trình, không phải kết luận an toàn thực phẩm.</p>
      </section>
      <section className="ward-feedback-detail-section"><h4>Phản hồi từ Ban Giám hiệu</h4>
       {detail.data.reply?<><p className="ward-feedback-reply">{detail.data.reply}</p>
        <small>Thời điểm phản hồi: {detail.data.repliedAt?formatTime(detail.data.repliedAt):'Chưa ghi nhận'}</small></>:
        <p className="ward-feedback-muted">Nhà trường chưa gửi phản hồi.</p>}
      </section>
     </>}
    </div>
    <footer><button type="button" className="outline" onClick={closeDetail}>Đóng</button></footer>
   </section>
  </div>}
  {imageZoom&&<div className="ward-feedback-photo-overlay" role="presentation" onClick={()=>setImageZoom(null)}>
   <button type="button" aria-label="Đóng ảnh" onClick={()=>setImageZoom(null)}><X size={22}/></button>
   <img src={imageZoom} alt="Ảnh phản ánh phóng to"/>
  </div>}
 </section>;
}
