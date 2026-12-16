import {useEffect,useMemo,useState} from 'react';
import {CheckCircle2,Copy,Link2,Plus,RefreshCw,Search,Trash2,Users,X} from 'lucide-react';
import {getGuardianLinks,getGuardianStudents,registerGuardian,unlinkGuardian} from './lib/usersApi';
import type {GuardianLink,GuardianStudent} from './lib/usersApi';
import './ParentAccountManagement.css';

export default function ParentAccountManagement(){
 const [links,setLinks]=useState<GuardianLink[]>([]);
 const [students,setStudents]=useState<GuardianStudent[]>([]);
 const [loading,setLoading]=useState(true),[saving,setSaving]=useState(false);
 const [error,setError]=useState(''),[message,setMessage]=useState('');
 const [open,setOpen]=useState(false),[email,setEmail]=useState(''),[fullName,setFullName]=useState(''),[studentIds,setStudentIds]=useState<string[]>([]);
 const [studentSearch,setStudentSearch]=useState(''),[search,setSearch]=useState('');
 const [activationLink,setActivationLink]=useState('');
 const refresh=async()=>{
  setLoading(true);setError('');
  try{const [rows,eligible]=await Promise.all([getGuardianLinks(),getGuardianStudents()]);setLinks(rows);setStudents(eligible)}
  catch(e){setError(e instanceof Error?e.message:'Không tải được tài khoản phụ huynh.')}
  finally{setLoading(false)}
 };
 useEffect(()=>{void refresh()},[]);
 const people=useMemo(()=>{
  const unique=new Map<string,{guardian:GuardianLink['guardian'];children:GuardianLink[]}>();
  for(const link of links){
   const previous=unique.get(link.guardianId);
   if(previous)previous.children.push(link);
   else unique.set(link.guardianId,{guardian:link.guardian,children:[link]});
  }
  return [...unique.values()].filter(item=>(item.guardian.fullName+' '+item.guardian.email+' '+item.children.map(x=>x.student.name+' '+x.student.code).join(' ')).toLocaleLowerCase('vi').includes(search.toLocaleLowerCase('vi')));
 },[links,search]);
 const available=students.filter(s=>(s.code+' '+s.name+' '+(s.classroom?.name??'')).toLocaleLowerCase('vi').includes(studentSearch.toLocaleLowerCase('vi')));
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();setError('');setMessage('');
  if(!studentIds.length){setError('Hãy chọn ít nhất một học sinh.');return}
  if(!window.confirm('Xác nhận nhà trường đã kiểm tra quan hệ giám hộ với các học sinh được chọn?'))return;
  setSaving(true);
  setActivationLink('');
  try{
   const response=await registerGuardian({email,fullName,studentIds});
   if(response.activationToken){
    setActivationLink(window.location.origin+'/kich-hoat-phu-huynh?token='+encodeURIComponent(response.activationToken));
   }
   setOpen(false);setEmail('');setFullName('');setStudentIds([]);setStudentSearch('');
   setMessage(response.message);await refresh();
  }catch(e){setError(e instanceof Error?e.message:'Không thể lưu liên kết phụ huynh.')}
  finally{setSaving(false)}
 };
 const remove=async(link:GuardianLink)=>{
  if(!window.confirm('Gỡ quyền theo dõi học sinh '+link.student.name+' khỏi tài khoản '+link.guardian.email+'?'))return;
  setError('');setSaving(true);
  try{await unlinkGuardian(link.id);await refresh();setMessage('Đã gỡ liên kết học sinh khỏi tài khoản phụ huynh.')}
  catch(e){setError(e instanceof Error?e.message:'Không thể gỡ liên kết.')}
  finally{setSaving(false)}
 };
 return <section className="parent-accounts" aria-label="Quản lý tài khoản phụ huynh">
  <header className="parent-accounts-header">
   <div><span className="um-eyebrow"><Users size={15}/> QUẢN LÝ PHỤ HUYNH</span><h2>Tài khoản phụ huynh học sinh</h2>
    <p>Tạo hoặc liên kết tài khoản với học sinh đang học tại trường. Một phụ huynh có thể có nhiều con.</p></div>
   <div className="parent-accounts-actions"><button type="button" className="um-secondary" onClick={()=>void refresh()} disabled={loading}><RefreshCw size={16}/> Làm mới</button>
   <button type="button" className="um-primary" onClick={()=>{setOpen(true);setError('');setActivationLink('')}}><Plus size={17}/> Thêm phụ huynh</button></div>
  </header>
  {message&&<p className="parent-accounts-message" role="status">{message}</p>}
  {error&&<p className="um-error" role="alert">{error}</p>}
  {activationLink&&<div className="parent-accounts-activation" role="status">
   <strong><Link2 size={17}/> Liên kết kích hoạt (hiển thị một lần)</strong>
   <p>Gửi riêng cho phụ huynh đã xác minh. Liên kết hết hạn sau 48 giờ. Chưa có chức năng tự gửi email.</p>
   <div className="parent-accounts-activation-row"><input aria-label="Liên kết kích hoạt" value={activationLink} readOnly/>
    <button type="button" className="um-secondary" onClick={()=>{void navigator.clipboard.writeText(activationLink).catch(()=>setError('Không thể sao chép tự động. Hãy chọn và sao chép liên kết trong ô.'))}}><Copy size={15}/> Sao chép</button>
   </div><button className="parent-accounts-dismiss" type="button" onClick={()=>setActivationLink('')}>Ẩn liên kết</button>
  </div>}
  <label className="parent-accounts-search"><Search size={17}/><input aria-label="Tìm tài khoản phụ huynh" value={search} onChange={e=>setSearch(e.target.value)} placeholder="Tìm phụ huynh, email hoặc mã học sinh…"/></label>
  {loading?<p className="parent-accounts-empty">Đang tải dữ liệu liên kết…</p>:!people.length?<p className="parent-accounts-empty">Chưa có tài khoản phụ huynh phù hợp.</p>:<div className="parent-accounts-list">
   {people.map(({guardian,children})=><article key={guardian.id} className="parent-account-row">
    <div className="parent-account-person"><span className="parent-account-avatar">{guardian.fullName.slice(0,1).toLocaleUpperCase('vi')}</span>
      <div><strong>{guardian.fullName}</strong><small>{guardian.email}</small></div>
      <span className={'parent-account-state '+(guardian.isActive?'active':'')}>{guardian.isActive?'Đã kích hoạt':'Chưa kích hoạt'}</span>
    </div>
    <div className="parent-account-children">{children.map(link=><div key={link.id}>
     <div><strong>{link.student.name}</strong><small>{link.student.code} · {link.student.classroom?.name??'Chưa xếp lớp'}</small></div>
     <button type="button" title="Gỡ liên kết" aria-label={'Gỡ liên kết '+link.student.name} disabled={saving} onClick={()=>void remove(link)}><Trash2 size={16}/></button>
    </div>)}</div>
   </article>)}
  </div>}
  {open&&<div className="parent-guardian-overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!saving)setOpen(false)}}>
   <form className="parent-guardian-modal" role="dialog" aria-modal="true" aria-labelledby="parent-guardian-title" onSubmit={e=>void submit(e)}>
    <header className="parent-guardian-modal-head">
     <div className="parent-guardian-modal-symbol"><Users size={22}/></div>
     <div className="parent-guardian-modal-heading">
      <span className="parent-guardian-modal-kicker">TÀI KHOẢN PHỤ HUYNH</span>
      <h3 id="parent-guardian-title">Thêm phụ huynh học sinh</h3>
      <p>Tạo mới hoặc liên kết tài khoản đã có với học sinh của trường.</p>
     </div>
     <button type="button" className="parent-guardian-close" onClick={()=>setOpen(false)} disabled={saving} aria-label="Đóng cửa sổ"><X size={19}/></button>
    </header>
    <div className="parent-guardian-modal-body">
     <div className="parent-guardian-section-heading"><span className="parent-guardian-step">01</span><strong>Thông tin phụ huynh</strong></div>
     <div className="parent-guardian-input-grid">
      <label className="parent-guardian-field">
       <span>Họ và tên phụ huynh <i>*</i></span>
       <input required minLength={2} maxLength={120} autoComplete="name" value={fullName} placeholder="Nhập họ và tên" onChange={e=>setFullName(e.target.value)}/>
      </label>
      <label className="parent-guardian-field">
       <span>Email đăng nhập <i>*</i></span>
       <input required type="email" maxLength={254} autoComplete="email" value={email} placeholder="vidu@email.com" onChange={e=>setEmail(e.target.value)}/>
      </label>
     </div>
     <div className="parent-guardian-section-heading parent-guardian-students-heading">
      <span className="parent-guardian-step">02</span>
      <strong>Chọn học sinh liên kết</strong>
      <span className="parent-guardian-selection-count">{studentIds.length} đã chọn</span>
     </div>
     <div className="parent-guardian-search">
      <Search size={18} aria-hidden="true" className="parent-guardian-search-icon"/>
      <input type="search" value={studentSearch} onChange={e=>setStudentSearch(e.target.value)} placeholder="Tìm theo tên, mã học sinh hoặc lớp…" aria-label="Tìm học sinh"/>
      {studentSearch&&<button type="button" onClick={()=>setStudentSearch('')} aria-label="Xóa nội dung tìm kiếm"><X size={16}/></button>}
     </div>
     <div className="parent-guardian-list" role="group" aria-label="Danh sách học sinh được liên kết">
      {available.map(student=>{
       const checked=studentIds.includes(student.id);
       return <label key={student.id} className={'parent-guardian-student'+(checked?' is-selected':'')}>
        <input type="checkbox" checked={checked} disabled={!checked&&studentIds.length>=20}
         onChange={e=>setStudentIds(prev=>e.target.checked?[...prev,student.id]:prev.filter(id=>id!==student.id))}/>
        <span className="parent-guardian-student-avatar">{student.name.trim().charAt(0).toLocaleUpperCase('vi')}</span>
        <span className="parent-guardian-student-info">
         <strong>{student.name}</strong><small>Mã: {student.code} <span aria-hidden="true">·</span> {student.classroom?.name??'Chưa xếp lớp'}</small>
        </span>
        {checked&&<CheckCircle2 className="parent-guardian-student-check" size={17}/>}
       </label>;
      })}
      {!available.length&&<div className="parent-guardian-list-empty">Không tìm thấy học sinh phù hợp.</div>}
     </div>
     <p className="parent-guardian-note"><CheckCircle2 size={16}/> Nhà trường cần xác minh quan hệ giám hộ trước khi cấp quyền truy cập cho phụ huynh.</p>
     {error&&<p className="parent-guardian-error" role="alert">{error}</p>}
    </div>
    <footer className="parent-guardian-modal-footer">
     <span>{studentIds.length>0?`Đã chọn ${studentIds.length} học sinh`:'Vui lòng chọn ít nhất 1 học sinh'}</span>
     <div className="parent-guardian-modal-buttons">
      <button type="button" className="parent-guardian-cancel" onClick={()=>setOpen(false)} disabled={saving}>Hủy</button>
      <button type="submit" className="parent-guardian-submit" disabled={saving||!studentIds.length}>{saving?'Đang lưu…':'Tạo / liên kết tài khoản'}</button>
     </div>
    </footer>
   </form>
  </div>}
 </section>;
}
