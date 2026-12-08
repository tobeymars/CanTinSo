import {useState} from 'react';
import {CheckCircle2,KeyRound,ShieldCheck} from 'lucide-react';
import './ParentActivationPage.css';
const BASE=import.meta.env.VITE_API_BASE_URL||'http://localhost:3000/api/v1';
export default function ParentActivationPage(){
 const token=new URLSearchParams(window.location.search).get('token')??'';
 const [password,setPassword]=useState(''),[confirm,setConfirm]=useState('');
 const [error,setError]=useState(''),[busy,setBusy]=useState(false),[done,setDone]=useState(false);
 const submit=async(e:React.FormEvent)=>{
  e.preventDefault();setError('');
  if(!/^[a-f0-9]{64}$/.test(token)){setError('Liên kết kích hoạt không hợp lệ.');return}
  if(password.length<8||password.length>100){setError('Mật khẩu phải dài từ 8 đến 100 ký tự.');return}
  if(password!==confirm){setError('Hai lần nhập mật khẩu chưa trùng khớp.');return}
  setBusy(true);
  try{
   const result=await fetch(BASE+'/auth/activate-parent',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({token,password}),
   });
   if(!result.ok){const body=await result.json().catch(()=>null);throw Error(Array.isArray(body?.message)?body.message.join(', '):body?.message||'Không thể kích hoạt tài khoản.')}
   window.history.replaceState(null,'',window.location.pathname);
   setPassword('');setConfirm('');setDone(true);
  }catch(e){setError(e instanceof Error?e.message:'Không thể kích hoạt tài khoản.')}
  finally{setBusy(false)}
 };
 return <main className="parent-activation-page"><section className="parent-activation-card">
  <div className="parent-activation-symbol"><ShieldCheck size={28}/></div>
  {done?<><CheckCircle2 className="parent-activation-success" size={32}/><h1>Kích hoạt thành công</h1><p>Tài khoản phụ huynh đã sẵn sàng. Bạn có thể đăng nhập và xem học sinh đã liên kết.</p>
   <a className="parent-activation-primary" href="/">Đến trang đăng nhập</a></>:
   <><span className="parent-activation-kicker">CANTINSO · PHỤ HUYNH HỌC SINH</span><h1>Thiết lập mật khẩu</h1>
    <p>Tài khoản do nhà trường xác minh và cấp quyền. Mật khẩu chỉ do bạn thiết lập.</p>
    <form onSubmit={e=>void submit(e)}>
     <label>Mật khẩu mới<input type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)}/></label>
     <label>Nhập lại mật khẩu<input type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={confirm} onChange={e=>setConfirm(e.target.value)}/></label>
     {error&&<p className="parent-activation-error" role="alert">{error}</p>}
     <button className="parent-activation-primary" type="submit" disabled={busy||!token}>{busy?'Đang kích hoạt…':'Kích hoạt tài khoản'}</button>
    </form>
    <div className="parent-activation-safety"><KeyRound size={17}/> Liên kết chỉ sử dụng một lần và có hiệu lực trong 48 giờ kể từ khi được cấp.</div>
   </>}
 </section></main>;
}
