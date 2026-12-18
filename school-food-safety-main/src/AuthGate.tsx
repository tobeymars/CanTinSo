import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { useLocation } from "react-router-dom";
import LoginPage from "./LoginPage";
import ParentActivationPage from "./ParentActivationPage";
import "./AuthGate.css";
import { useUI, type ActiveViewRole } from "./lib/store";
import { clearSession, getAccessToken, validateSession, changeOwnPassword, type AuthUser } from "./lib/authApi";

const workspaceByBackendRole: Partial<Record<string, ActiveViewRole>> = {
  PARENT: "parent",
  SCHOOL_ADMIN: "school_board",
  SUPER_ADMIN: "school_board",
  UBND_ADMIN: "culture_social_office",
  CENTRAL_KITCHEN: "central_kitchen",
  SCHOOL_KITCHEN: "school_kitchen",
};

function applyWorkspace(user: AuthUser, setRole: (role: ActiveViewRole) => void): boolean {
  const workspace = workspaceByBackendRole[user.role];
  if (!workspace) return false;
  setRole(workspace);
  return true;
}

type SessionContextValue = { user: AuthUser; signOut: () => void };
const SessionContext = createContext<SessionContextValue | null>(null);

/** Header account dropdown uses the same authenticated sign-out as the sidebar. */
export function HeaderAccountMenu({roleLabel}:{roleLabel:string}){
  const session=useContext(SessionContext);
  const [open,setOpen]=useState(false);
  const [changingPassword,setChangingPassword]=useState(false);
  const [currentPassword,setCurrentPassword]=useState('');
  const [newPassword,setNewPassword]=useState('');
  const [confirmPassword,setConfirmPassword]=useState('');
  const [error,setError]=useState('');
  const [notice,setNotice]=useState('');
  const [saving,setSaving]=useState(false);
  const root=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    if(!open)return;
    const dismiss=(event:PointerEvent)=>{
      if(root.current&&!root.current.contains(event.target as Node))setOpen(false);
    };
    const onKey=(event:KeyboardEvent)=>{
      if(event.key==='Escape'){setOpen(false);setChangingPassword(false);}
    };
    document.addEventListener('pointerdown',dismiss);
    document.addEventListener('keydown',onKey);
    return ()=>{document.removeEventListener('pointerdown',dismiss);document.removeEventListener('keydown',onKey);};
  },[open]);
  if(!session)return null;
  const {user,signOut}=session;
  const initials=(user.fullName||user.email).trim().slice(0,2).toLocaleUpperCase('vi');
  const submit=async(event:React.FormEvent)=>{
    event.preventDefault();
    setError('');setNotice('');
    if(newPassword!==confirmPassword){setError('Mật khẩu xác nhận không khớp.');return;}
    setSaving(true);
    try{
      await changeOwnPassword(currentPassword,newPassword);
      setCurrentPassword('');setNewPassword('');setConfirmPassword('');
      setChangingPassword(false);setNotice('Đổi mật khẩu thành công.');
    }catch(e){setError(e instanceof Error?e.message:'Không thể đổi mật khẩu.');}
    finally{setSaving(false);}
  };
  return <div className="header-account" ref={root}>
    <button type="button" className="avatar small header-account-trigger" aria-label="Mở menu tài khoản"
      aria-haspopup="true" aria-expanded={open} onClick={()=>{setOpen(value=>!value);setError('');}}>
      {initials}
    </button>
    {open&&<div className="header-account-menu" role="group" aria-label="Tài khoản của tôi">
      <div className="header-account-identity">
        <span className="header-account-avatar" aria-hidden="true">{initials}</span>
        <div><strong>{user.fullName||user.email}</strong><small>{user.email}</small><span>{roleLabel}</span></div>
      </div>
      {user.role==='PARENT'&&<>
        <button type="button" className="header-account-action" onClick={()=>{setChangingPassword(value=>!value);setError('');setNotice('');}}>
          Đổi mật khẩu
        </button>
        {changingPassword&&<form className="header-account-password" onSubmit={event=>void submit(event)}>
          <label>Mật khẩu hiện tại<input type="password" required autoComplete="current-password" value={currentPassword} onChange={event=>setCurrentPassword(event.target.value)}/></label>
          <label>Mật khẩu mới<input type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={newPassword} onChange={event=>setNewPassword(event.target.value)}/></label>
          <label>Nhập lại mật khẩu mới<input type="password" required minLength={8} maxLength={100} autoComplete="new-password" value={confirmPassword} onChange={event=>setConfirmPassword(event.target.value)}/></label>
          {error&&<p role="alert">{error}</p>}
          <button type="submit" disabled={saving}>{saving?'Đang lưu…':'Lưu mật khẩu'}</button>
        </form>}
      </>}
      {notice&&<p className="header-account-notice" role="status">{notice}</p>}
      <button type="button" className="header-account-action header-account-signout" onClick={()=>{setOpen(false);signOut();}}>
        Đăng xuất
      </button>
    </div>}
  </div>;
}

/** Authenticated account actions rendered inside the main sidebar, not floating over pages. */
export function AuthSessionProfile() {
  const session = useContext(SessionContext);
  const [changingPassword,setChangingPassword]=useState(false);
  const [oldPassword,setOldPassword]=useState('');
  const [newPassword,setNewPassword]=useState('');
  const [repeatPassword,setRepeatPassword]=useState('');
  const [passwordBusy,setPasswordBusy]=useState(false);
  const [passwordError,setPasswordError]=useState('');
  const [passwordNotice,setPasswordNotice]=useState('');
  const submitPassword=async(e:React.FormEvent)=>{
    e.preventDefault();setPasswordError('');setPasswordNotice('');
    if(newPassword!==repeatPassword){setPasswordError('Mật khẩu xác nhận không khớp.');return}
    setPasswordBusy(true);
    try{
      await changeOwnPassword(oldPassword,newPassword);
      setOldPassword('');setNewPassword('');setRepeatPassword('');
      setChangingPassword(false);setPasswordNotice('Đã thay đổi mật khẩu thành công.');
    }catch(e){setPasswordError(e instanceof Error?e.message:'Không thể đổi mật khẩu.')}
    finally{setPasswordBusy(false)}
  };
  if (!session) return null;
  const {user,signOut} = session;
  return <div className="auth-sidebar-profile" aria-label="Tài khoản đang đăng nhập">
    <span className="auth-sidebar-avatar" aria-hidden="true">{(user.fullName || user.email).trim().slice(0,1).toLocaleUpperCase('vi')}</span>
    <span className="auth-sidebar-user" title={user.fullName || user.email}>
      <strong>{user.fullName || user.email}</strong>
      <small>Tài khoản hệ thống</small>
    </span>
    {user.role==='PARENT'&&<>
      <button type="button" className="auth-sidebar-logout auth-sidebar-change-password" onClick={()=>setChangingPassword(true)}>Đổi mật khẩu</button>
      {passwordNotice&&<small role="status">{passwordNotice}</small>}
      {changingPassword&&<div className="auth-change-password-backdrop" onMouseDown={e=>{if(e.target===e.currentTarget)setChangingPassword(false)}}>
        <form className="auth-change-password-dialog" onSubmit={e=>void submitPassword(e)}>
          <h3>Đổi mật khẩu</h3>
          <label>Mật khẩu hiện tại<input required type="password" autoComplete="current-password" value={oldPassword} onChange={e=>setOldPassword(e.target.value)}/></label>
          <label>Mật khẩu mới<input required type="password" minLength={8} maxLength={100} autoComplete="new-password" value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label>
          <label>Nhập lại mật khẩu mới<input required type="password" minLength={8} maxLength={100} autoComplete="new-password" value={repeatPassword} onChange={e=>setRepeatPassword(e.target.value)}/></label>
          {passwordError&&<p role="alert">{passwordError}</p>}
          <div><button type="button" onClick={()=>setChangingPassword(false)}>Hủy</button><button type="submit" disabled={passwordBusy}>{passwordBusy?'Đang lưu…':'Lưu mật khẩu'}</button></div>
        </form>
      </div>}
    </>}
    <button type="button" className="auth-sidebar-logout" onClick={signOut} title="Đăng xuất khỏi tài khoản">Đăng xuất</button>
  </div>;
}

export default function AuthGate({ children }: { children: ReactNode }) {
  const location = useLocation();
  const [user, setUser] = useState<AuthUser | null>(null);
  const [checking, setChecking] = useState(true);
  const [sessionError, setSessionError] = useState('');
  const [validationAttempt, setValidationAttempt] = useState(0);
  const isPublicTrace = (location.pathname.startsWith("/truy-xuat-suat/") || location.pathname.startsWith("/truy-xuat-mon/"));
  const isParentActivation = location.pathname === "/kich-hoat-phu-huynh";
  const setRole = useUI(state => state.setRole);
  const hasWorkspace = !!user && !!workspaceByBackendRole[user.role];

  useEffect(() => {
    let active = true;
    if (isPublicTrace || isParentActivation) {
      setChecking(false);
      return;
    }
    if (!getAccessToken()) {
      setUser(null);
      setSessionError('');
      setChecking(false);
      return;
    }
    setChecking(true);
    setSessionError('');
    validateSession()
      .then(value => {
        if (!active) return;
        setUser(value);
        applyWorkspace(value, setRole);
      })
      .catch(error => {
        if (!active) return;
        if (!getAccessToken()) {
          // Invalid/expired token: the auth endpoint returned 401/403.
          setUser(null);
          return;
        }
        // Network/server failure: preserve the token and offer retry rather
        // than clearing a valid login or displaying a misleading login screen.
        setSessionError(error instanceof Error ? error.message : 'Không thể kết nối máy chủ.');
      })
      .finally(() => { if (active) setChecking(false); });
    return () => { active = false; };
    // Only transitions to/from public routes or an explicit retry revalidate.
    // Internal navigation must never unmount the authenticated workspace.
  }, [isPublicTrace, isParentActivation, setRole, validationAttempt]);

  if (isParentActivation) return <ParentActivationPage />;
  if (isPublicTrace) return <>{children}</>;

  if (checking || sessionError) {
    return <main className="auth-session-screen" aria-busy={checking}>
      <section className="auth-session-card" role={sessionError ? 'alert' : 'status'}>
        <span className="auth-session-brand">CanTinSo</span>
        <span className="auth-session-symbol" aria-hidden="true">✦</span>
        <h1>{sessionError ? 'Chưa thể kết nối hệ thống' : 'Đang mở không gian làm việc'}</h1>
        <p>{sessionError
          ? 'Phiên đăng nhập của bạn vẫn được giữ. Kiểm tra kết nối rồi thử lại.'
          : 'Đang xác nhận tài khoản để truy cập dữ liệu an toàn.'}</p>
        {checking ? <div className="auth-session-progress" aria-hidden="true"><span /></div>
          : <div className="auth-session-actions">
              <button type="button" onClick={() => setValidationAttempt(value => value + 1)}>Thử lại</button>
              <button type="button" className="auth-session-signout" onClick={() => { clearSession(); setUser(null); setSessionError(''); }}>Đăng xuất</button>
            </div>}
      </section>
    </main>;
  }
  if (!user) return <LoginPage onSuccess={value => { setUser(value); applyWorkspace(value, setRole); }} />;
  if (!hasWorkspace) {
    return (
      <main className="login-loading" role="alert">
        <p>Tài khoản đã đăng nhập nhưng chưa được cấp không gian làm việc.</p>
        <p>Vai trò hiện tại: <strong>{user.role}</strong></p>
        <button type="button" onClick={() => { clearSession(); setUser(null); }}>Đăng xuất</button>
      </main>
    );
  }
  return (
    <SessionContext.Provider value={{ user, signOut: () => { clearSession(); setUser(null); } }}>
      {children}
    </SessionContext.Provider>
  );
}
