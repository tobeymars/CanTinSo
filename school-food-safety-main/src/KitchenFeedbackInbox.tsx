import { useEffect, useState } from 'react';
import { useQuery,useQueryClient } from '@tanstack/react-query';
import { AlertCircle, CheckCircle2, Clock3, FileText, UploadCloud, MessageSquareText, RefreshCw, Search, X } from 'lucide-react';
import { getStoredUser } from './lib/authApi';
import { getKitchenFeedback,listKitchenFeedback,submitKitchenExplanation,downloadKitchenExplanationDocument,type KitchenFeedbackFilters } from './lib/parentFeedbackApi';
import './WardFeedbackInbox.css';
import './KitchenFeedbackInbox.css';

const initial:KitchenFeedbackFilters={page:1,pageSize:10,schoolId:'',kind:'',status:'',q:'',from:'',to:''};
const kindName=(kind:string)=>kind==='MENU_SUGGESTION'?'Góp ý thực đơn':'Phản ánh chất lượng bữa ăn';
const formatTime=(value:string)=>new Date(value).toLocaleString('vi-VN',{hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'});

export default function KitchenFeedbackInbox(){
 const user=getStoredUser();
 const qc=useQueryClient();
 const [filters,setFilters]=useState<KitchenFeedbackFilters>(initial);
 const [search,setSearch]=useState('');
 const [selected,setSelected]=useState<string|null>(null);
 const [explanation,setExplanation]=useState('');
 const [wordFile,setWordFile]=useState<File|null>(null);
 const [downloading,setDownloading]=useState<string|null>(null);
 const [saving,setSaving]=useState(false);
 const [notice,setNotice]=useState('');
 const [submitError,setSubmitError]=useState('');
 const allowed=user?.role==='CENTRAL_KITCHEN'||user?.role==='SCHOOL_KITCHEN';
 const list=useQuery({
  queryKey:['kitchen-feedback',user?.id,filters],
  queryFn:()=>listKitchenFeedback(filters),
  enabled:allowed,staleTime:15000,refetchInterval:30000,
 });
 const detail=useQuery({
  queryKey:['kitchen-feedback-detail',user?.id,selected],
  queryFn:()=>getKitchenFeedback(selected!),
  enabled:allowed&&!!selected,staleTime:15000,
 });
 const setFilter=<K extends keyof KitchenFeedbackFilters>(key:K,value:KitchenFeedbackFilters[K])=>
  setFilters(previous=>({...previous,[key]:value,page:1}));
 useEffect(()=>{
  const timer=window.setTimeout(()=>setFilters(previous=>
   previous.q===search.trim()?previous:{...previous,q:search.trim(),page:1}
  ),300);
  return ()=>window.clearTimeout(timer);
 },[search]);
 useEffect(()=>{
  const onKeyDown=(event:KeyboardEvent)=>{if(event.key==='Escape')setSelected(null)};
  window.addEventListener('keydown',onKeyDown);
  return ()=>window.removeEventListener('keydown',onKeyDown);
 },[]);
 const close=()=>{setSelected(null);setExplanation('');setWordFile(null);setNotice('');setSubmitError('')};
 const onFileChange=(event:React.ChangeEvent<HTMLInputElement>)=>{
  const file=event.target.files?.[0]??null;
  setSubmitError('');
  if(file&&(!file.name.toLowerCase().endsWith('.docx')||file.size<1||file.size>3*1024*1024)){
   setWordFile(null);
   setSubmitError('Chỉ nhận tài liệu Word .docx tối đa 3 MB.');
   event.target.value='';
   return;
  }
  setWordFile(file);
 };
 const download=async(id:string,fileName:string)=>{
  setDownloading(id);setSubmitError('');
  try{await downloadKitchenExplanationDocument(id,fileName)}
  catch(error){setSubmitError(error instanceof Error?error.message:'Không tải được tệp.')}
  finally{setDownloading(null)}
 };
 const submit=async(event:React.FormEvent<HTMLFormElement>)=>{
  event.preventDefault();
  if(!selected||saving)return;
  if(!wordFile){setSubmitError('Vui lòng chọn tệp Word .docx.');return}
  if(wordFile.size>3*1024*1024||!wordFile.name.toLowerCase().endsWith('.docx')){
   setSubmitError('Tệp Word phải là .docx và không vượt quá 3 MB.');return;
  }
  if(!window.confirm('Gửi văn bản giải trình đến BGH? Sau khi gửi không thể chỉnh sửa tài liệu.'))return;
  setSaving(true);setSubmitError('');setNotice('');
  try{
   const bytes=new Uint8Array(await wordFile.arrayBuffer());
   if(bytes[0]!==0x50||bytes[1]!==0x4b||bytes[2]!==0x03||bytes[3]!==0x04)
    throw new Error('Tệp đính kèm không phải tài liệu Word .docx hợp lệ.');
   let binary='';
   for(let offset=0;offset<bytes.length;offset+=8192)
    binary+=String.fromCharCode(...bytes.subarray(offset,offset+8192));
   const fileBase64=btoa(binary);
   await submitKitchenExplanation(selected,{fileName:wordFile.name,fileBase64,note:explanation.trim()});
   setExplanation('');setWordFile(null);
   setNotice('Đã lưu văn bản giải trình và thông báo cho Ban Giám hiệu.');
   await Promise.all([
    qc.invalidateQueries({queryKey:['kitchen-feedback',user?.id]}),
    qc.invalidateQueries({queryKey:['kitchen-feedback-detail',user?.id,selected]}),
   ]);
  }catch(error){setSubmitError(error instanceof Error?error.message:'Không thể gửi văn bản giải trình.')}
  finally{setSaving(false)}
 };
 if(!allowed)return <section className="card" role="alert">Tài khoản không có quyền xem phản ánh thuộc bếp.</section>;
 const total=list.data?.total??0;
 const page=list.data?.page??filters.page;
 const pages=list.data?.pages??1;
 const rows=list.data?.items??[];
 return <section className="card ward-feedback kitchen-feedback">
  <header className="ward-feedback-header">
   <div className="ward-feedback-heading"><span className="ward-feedback-icon"><MessageSquareText size={22}/></span>
    <div><span className="section-kicker">PHẢN ÁNH LIÊN QUAN ĐẾN BẾP</span>
     <h2>Phản ánh & góp ý</h2>
     <p>Chỉ xem ý kiến của các trường bếp đang phục vụ. Bếp có thể giải trình nghiệp vụ; Ban Giám hiệu phản hồi chính thức cho phụ huynh.</p>
    </div>
   </div>
   <button type="button" className="outline ward-feedback-refresh" disabled={list.isFetching}
    onClick={()=>void qc.invalidateQueries({queryKey:['kitchen-feedback',user?.id]})}><RefreshCw size={16}/> Làm mới</button>
  </header>
  {list.data&&<p className="kitchen-feedback-scope">Đơn vị: <strong>{list.data.kitchen.name}</strong> · {list.data.schools.length} trường trong phạm vi đang phục vụ</p>}
  <div className="ward-feedback-stats">
   <div><MessageSquareText size={20}/><span>Tổng phản ánh</span><strong>{list.isPending||list.isError?'—':total}</strong></div>
   <div><Clock3 size={20}/><span>Chờ BGH phản hồi</span><strong>{list.isPending||list.isError?'—':list.data?.received??0}</strong></div>
   <div><CheckCircle2 size={20}/><span>BGH đã phản hồi</span><strong>{list.isPending||list.isError?'—':list.data?.replied??0}</strong></div>
  </div>
  <div className="ward-feedback-filters">
   <label className="ward-feedback-search">Tìm phản ánh
    <div><Search size={17}/><input type="search" value={search} maxLength={120}
     onChange={event=>setSearch(event.target.value)} placeholder="Nội dung, tên trường..."/></div>
   </label>
   <label>Trường học<select value={filters.schoolId} onChange={event=>setFilter('schoolId',event.target.value)}>
    <option value="">Tất cả trường</option>
    {(list.data?.schools??[]).map(school=><option key={school.id} value={school.id}>{school.name}</option>)}
   </select></label>
   <label>Loại ý kiến<select value={filters.kind} onChange={event=>setFilter('kind',event.target.value)}>
    <option value="">Tất cả loại</option><option value="MENU_SUGGESTION">Góp ý thực đơn</option>
    <option value="MEAL_QUALITY_REPORT">Phản ánh chất lượng</option>
   </select></label>
   <label>Trạng thái<select value={filters.status} onChange={event=>setFilter('status',event.target.value)}>
    <option value="">Tất cả trạng thái</option><option value="RECEIVED">Chờ phản hồi</option>
    <option value="REPLIED">BGH đã phản hồi</option>
   </select></label>
   <label>Từ ngày<input type="date" value={filters.from} max={filters.to||undefined}
    onChange={event=>setFilter('from',event.target.value)}/></label>
   <label>Đến ngày<input type="date" value={filters.to} min={filters.from||undefined}
    onChange={event=>setFilter('to',event.target.value)}/></label>
  </div>
  <div className="ward-feedback-table-wrap">
   <table className="ward-feedback-table">
    <thead><tr><th>Ngày gửi</th><th>Trường học</th><th>Loại ý kiến</th><th>Nội dung</th><th>Phản hồi BGH</th><th>Giải trình bếp</th><th>Thao tác</th></tr></thead>
    <tbody>{!list.isError&&!list.isPending&&rows.map(item=><tr key={item.id}>
     <td className="ward-feedback-nowrap">{formatTime(item.createdAt)}</td>
     <td><strong>{item.schoolName}</strong></td><td>{kindName(item.kind)}</td>
     <td><div className="ward-feedback-excerpt">{item.content}</div></td>
     <td><span className={'ward-feedback-status '+(item.status==='REPLIED'?'is-replied':'is-pending')}>
      {item.status==='REPLIED'?'Đã phản hồi':'Chờ phản hồi'}</span></td>
     <td><span className={'ward-feedback-status '+(item.explained?'is-replied':'is-pending')}>
      {item.explained?'Đã giải trình':'Chưa giải trình'}</span></td>
     <td><button type="button" className="outline ward-feedback-view" onClick={()=>{setSelected(item.id);setNotice('');setSubmitError('');setExplanation('');setWordFile(null)}}>Xem</button></td>
    </tr>)}</tbody>
   </table>
   {list.isPending&&<div className="ward-feedback-state">Đang tải phản ánh từ hệ thống…</div>}
   {list.isError&&<div className="ward-feedback-state" role="alert"><AlertCircle size={25}/>
    <strong>Không tải được danh sách</strong>
    <p>{list.error instanceof Error?list.error.message:'Kiểm tra kết nối API.'}</p>
    <button type="button" className="outline" onClick={()=>void list.refetch()}>Thử lại</button></div>}
   {!list.isError&&!list.isPending&&!rows.length&&<div className="ward-feedback-state">
    <MessageSquareText size={29}/><strong>Chưa có phản ánh phù hợp</strong>
    <p>Chỉ những phản ánh của trường bếp đang phục vụ mới xuất hiện trong danh sách này.</p></div>}
  </div>
  {!list.isPending&&!list.isError&&<nav className="ward-feedback-pagination" aria-label="Phân trang phản ánh">
   <span>Hiển thị <strong>{total===0?0:(page-1)*filters.pageSize+1}–{Math.min(page*filters.pageSize,total)}</strong> / <strong>{total}</strong> phản ánh</span>
   <div><label htmlFor="kitchen-feedback-page-size">Số dòng/trang</label>
    <select id="kitchen-feedback-page-size" value={filters.pageSize} onChange={event=>setFilter('pageSize',Number(event.target.value))}>
     <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option></select>
    <button type="button" className="outline" disabled={page<=1}
     onClick={()=>setFilters(value=>({...value,page:page-1}))}>Trước</button>
    <span className="ward-feedback-page">Trang {page}/{pages}</span>
    <button type="button" className="outline" disabled={page>=pages}
     onClick={()=>setFilters(value=>({...value,page:page+1}))}>Sau</button>
   </div>
  </nav>}
  <p className="ward-feedback-footnote"><AlertCircle size={15}/> Bếp không được sửa nội dung phụ huynh, thay đổi trạng thái hay gửi phản hồi trực tiếp. Giải trình lưu vào hồ sơ để BGH xem xét.</p>
  {selected&&<div className="ward-feedback-backdrop" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget)close()}}>
   <section className="ward-feedback-dialog" role="dialog" aria-modal="true" aria-labelledby="kitchen-feedback-dialog-title">
    <header><div><span className="section-kicker">HỒ SƠ PHẢN ÁNH LIÊN QUAN ĐẾN BẾP</span>
     <h3 id="kitchen-feedback-dialog-title">Chi tiết phản ánh</h3>
     <p>Giải trình của bếp là bản ghi nội bộ; BGH vẫn là đơn vị phản hồi phụ huynh.</p></div>
     <button type="button" aria-label="Đóng" onClick={close}><X size={19}/></button>
    </header>
    <div className="ward-feedback-dialog-body">
     {detail.isPending&&<div className="ward-feedback-state">Đang tải chi tiết…</div>}
     {detail.isError&&<div className="ward-feedback-state" role="alert"><AlertCircle size={22}/>
      <p>{detail.error instanceof Error?detail.error.message:'Không thể tải nội dung.'}</p>
      <button type="button" className="outline" onClick={()=>void detail.refetch()}>Thử lại</button></div>}
     {detail.data&&<>
      <dl className="ward-feedback-facts">
       <div><dt>Trường tiếp nhận</dt><dd>{detail.data.schoolName}</dd></div>
       <div><dt>Thời gian gửi</dt><dd>{formatTime(detail.data.createdAt)}</dd></div>
       <div><dt>Loại ý kiến</dt><dd>{kindName(detail.data.kind)}</dd></div>
       <div><dt>Trạng thái</dt><dd>{detail.data.status==='REPLIED'?'BGH đã phản hồi':'BGH chưa phản hồi'}</dd></div>
      </dl>
      <section className="ward-feedback-detail-section"><h4>Nội dung phản ánh</h4>
       <p className="ward-feedback-message">{detail.data.content}</p></section>
      <section className="ward-feedback-detail-section"><h4>Phản hồi chính thức của BGH</h4>
       <p className="ward-feedback-message">{detail.data.reply||'Chưa có phản hồi của Ban Giám hiệu.'}</p></section>
      <section className="ward-feedback-detail-section"><h4>Giải trình nghiệp vụ của bếp</h4>
       {detail.data.explanation?<div className="kitchen-feedback-word-saved">
        {detail.data.explanation.fileName&&<div className="kitchen-feedback-word-file">
         <FileText size={23}/>
         <div><strong>{detail.data.explanation.fileName}</strong>
          <small>Tài liệu Word · {Math.round((detail.data.explanation.fileSize??0)/1024)} KB</small></div>
         <button type="button" className="outline" disabled={downloading!==null}
          onClick={()=>void download(detail.data.explanation!.id,detail.data.explanation!.fileName!)}>
          {downloading===detail.data.explanation.id?'Đang tải…':'Tải văn bản'}</button>
        </div>}
        {detail.data.explanation.content&&<p className="ward-feedback-reply">{detail.data.explanation.content}</p>}
        <small>{detail.data.explanation.author.fullName} · {formatTime(detail.data.explanation.createdAt)} · Đã lưu, không thể sửa</small>
       </div>:
        <form className="kitchen-feedback-explain-form" onSubmit={event=>void submit(event)}>
         <label htmlFor="kitchen-feedback-word">Văn bản giải trình Word <span aria-hidden="true">*</span></label>
         <label className="kitchen-feedback-upload" htmlFor="kitchen-feedback-word">
          <UploadCloud size={25}/>
          <strong>{wordFile?wordFile.name:'Chọn file Word giải trình'}</strong>
          <small>{wordFile?`${(wordFile.size/1024).toFixed(0)} KB · Nhấn để đổi file`:'Chỉ nhận tệp .docx, dung lượng tối đa 3 MB'}</small>
          <input id="kitchen-feedback-word" type="file" accept=".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document"
           onChange={onFileChange} required/>
         </label>
         <label htmlFor="kitchen-feedback-explain-content">Ghi chú bổ sung (không bắt buộc)</label>
         <textarea id="kitchen-feedback-explain-content" maxLength={500} rows={2}
          value={explanation} onChange={event=>setExplanation(event.target.value)}
          placeholder="Ví dụ: Văn bản giải trình gửi kèm báo cáo kiểm tra và hướng xử lý..."/>
         <div><span>{explanation.trim().length}/500 ký tự</span>
          <button type="submit" disabled={saving||!wordFile} className="outline">
           {saving?'Đang gửi…':'Gửi văn bản cho BGH'}</button></div>
        </form>}
       {submitError&&<p className="kitchen-feedback-error" role="alert">{submitError}</p>}
       {notice&&<p className="kitchen-feedback-notice" role="status">{notice}</p>}
      </section>
     </>}
    </div>
    <footer><button type="button" className="outline" onClick={close}>Đóng</button></footer>
   </section>
  </div>}
 </section>;
}
