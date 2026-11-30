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
  {open&&<div className="um-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setOpen(false)}}>
   <form className="um-modal parent-accounts-dialog" onSubmit={e=>void submit(e)}>
    <div className="um-modal-head"><div><span className="um-modal-kicker">XÁC MINH QUAN HỆ GIÁM HỘ</span><h3>Thêm phụ huynh</h3>
     <p>Nếu email đã có tài khoản phụ huynh, hệ thống sẽ liên kết học sinh, không tạo trùng tài khoản.</p></div>
     <button type="button" onClick={()=>setOpen(false)} aria-label="Đóng"><X size={20}/></button></div>
    <label>Họ và tên phụ huynh<input required minLength={2} maxLength={120} value={fullName} onChange={e=>setFullName(e.target.value)}/></label>
    <label>Email đăng nhập<input required type="email" maxLength={254} value={email} onChange={e=>setEmail(e.target.value)}/></label>
    <label>Tìm học sinh<input value={studentSearch} onChange={e=>setStudentSearch(e.target.value)} placeholder="Tên, mã học sinh hoặc lớp…"/></label>
    <div className="parent-accounts-students" role="group" aria-label="Chọn học sinh được liên kết">
     {available.map(student=><label key={student.id} className="parent-student-option">
      <input type="checkbox" checked={studentIds.includes(student.id)} disabled={!studentIds.includes(student.id)&&studentIds.length>=20}
       onChange={e=>setStudentIds(prev=>e.target.checked?[...prev,student.id]:prev.filter(id=>id!==student.id))}/>
      <span><strong>{student.name}</strong><small>{student.code} · {student.classroom?.name??'Chưa xếp lớp'}</small></span>
     </label>)}
     {!available.length&&<p className="parent-accounts-empty">Không có học sinh phù hợp.</p>}
    </div>
    <p className="parent-accounts-tip"><CheckCircle2 size={15}/> Đã chọn {studentIds.length} học sinh. BGH phải xác minh quan hệ giám hộ trước khi lưu.</p>
    {error&&<p className="um-error" role="alert">{error}</p>}
    <div className="um-modal-actions"><button type="button" className="um-secondary" onClick={()=>setOpen(false)}>Hủy</button><button type="submit" className="um-primary" disabled={saving||!studentIds.length}>{saving?'Đang lưu…':'Tạo / liên kết tài khoản'}</button></div>
   </form>
  </div>}
 </section>;
}
