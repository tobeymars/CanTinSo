import {useEffect,useState} from 'react';
import {useQuery,useQueryClient} from '@tanstack/react-query';
import {Check,FileText,Users} from 'lucide-react';
import {listSchoolFeedback,replySchoolFeedback,downloadKitchenExplanationDocument} from './lib/parentFeedbackApi';
import './SchoolFeedbackInbox.css';

export default function SchoolFeedbackInbox(){
 const qc=useQueryClient();
 const {data=[],isLoading,isError,error,refetch}=useQuery({
  queryKey:['school-parent-feedback'],
  queryFn:listSchoolFeedback,refetchInterval:15000,staleTime:5000,
 });
 const [sending,setSending]=useState<string|null>(null);
 const [notice,setNotice]=useState('');
 const [submitError,setSubmitError]=useState('');
 useEffect(()=>{
  const refresh=()=>{void qc.invalidateQueries({queryKey:['school-parent-feedback']})};
  window.addEventListener('cantinso:business-updated',refresh);
  return ()=>window.removeEventListener('cantinso:business-updated',refresh);
 },[qc]);
 const send=async(e:React.FormEvent<HTMLFormElement>,id:string)=>{
  e.preventDefault();
  const element=e.currentTarget;
  const body=String(new FormData(element).get('reply')??'').trim();
  if(body.length<5||body.length>3000){setSubmitError('Nội dung phản hồi từ 5 đến 3.000 ký tự.');return}
  setSending(id);setSubmitError('');setNotice('');
  try{await replySchoolFeedback(id,body);element.reset();setNotice('Đã gửi phản hồi đến phụ huynh.');await qc.invalidateQueries({queryKey:['school-parent-feedback']})}
  catch(e){setSubmitError(e instanceof Error?e.message:'Không thể gửi phản hồi.')}
  finally{setSending(null)}
 };
 return <section className="card school-feedback-inbox">
  <div className="card-header"><div><div className="section-kicker">LẮNG NGHE ĐỂ TỐT HƠN</div>
   <h2>Hộp tiếp nhận ý kiến</h2></div></div>
  {notice&&<p role="status" className="school-feedback-notice"><Check size={16}/>{notice}</p>}
  {submitError&&<p role="alert" className="school-feedback-error">{submitError}</p>}
  {isLoading?<div className="skeleton feedback-skeleton"/>:
   isError?<div className="error-panel"><p>{error instanceof Error?error.message:'Không tải được ý kiến.'}</p><button className="outline" onClick={()=>void refetch()}>Thử lại</button></div>:
   !data.length?<div className="empty-state"><Users size={38}/><h3>Chưa có ý kiến trong chế độ xem</h3><p>Ý kiến phụ huynh gửi cho trường sẽ xuất hiện tại đây.</p></div>:
   data.map(item=><article className="feedback-record" key={item.id}>
    <div><strong>{item.kind==='MENU_SUGGESTION'?'Góp ý thực đơn':'Phản ánh chất lượng'}</strong>
     <span className="admin-status">{item.reply?'Đã phản hồi':'Đã tiếp nhận'}</span></div>
    <p>{item.content}</p>
    {item.attachments.length>0&&<div className="feedback-record-photos" aria-label={item.attachments.length+' ảnh đính kèm'}>
      {item.attachments.map((photo,index)=><img key={photo.id} src={photo.dataUrl} alt={'Ảnh đính kèm '+(index+1)+': '+photo.name}/>)}
    </div>}
    <small>{item.id} · {new Date(item.createdAt).toLocaleString('vi-VN')}</small>
    {!!item.kitchenExplanations?.length&&<div className="school-feedback-kitchen-explanations">
     <strong>Giải trình nghiệp vụ từ bếp</strong>
     {item.kitchenExplanations.map(note=><div key={note.id}>
      <small>{note.kitchen.name} · {note.author.fullName} · {new Date(note.createdAt).toLocaleString('vi-VN')}</small>
      {note.fileName&&<button type="button" className="outline school-feedback-doc" onClick={()=>void downloadKitchenExplanationDocument(note.id,note.fileName!).catch(error=>setSubmitError(error instanceof Error?error.message:'Không thể tải văn bản.'))}>
       <FileText size={16}/> Tải văn bản: {note.fileName}
      </button>}
      {note.content&&<p>{note.content}</p>}
     </div>)}
     <small>Chỉ BGH gửi phản hồi chính thức cho phụ huynh. Giải trình này không tự thay đổi trạng thái phản ánh.</small>
    </div>}
    {item.reply&&<blockquote>{item.reply}</blockquote>}
    {!item.reply&&<form className="reply-form" onSubmit={e=>void send(e,item.id)}>
      <label>Phản hồi<textarea name="reply" required minLength={5} maxLength={3000} placeholder="Nhập phản hồi cho ý kiến…"/></label>
      <button type="submit" className="outline" disabled={sending!==null}>{sending===item.id?'Đang gửi…':'Lưu phản hồi'}</button>
    </form>}
   </article>)}
 </section>;
}
