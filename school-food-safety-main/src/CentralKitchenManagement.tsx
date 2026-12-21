import { useEffect, useMemo, useState } from "react";
import { getStoredUser } from "./lib/authApi";
import { Factory, KeyRound, Plus, RefreshCw, Search, ShieldCheck, UserRound, UserRoundX, X, Building2, CheckCircle2, LockKeyhole } from "lucide-react";
import {
  createCentralKitchen,
  assignCentralKitchenSchools,
  unassignCentralKitchenSchool,
  getCentralKitchens,
  getManagedSchools,
  resetManagedUserPassword,
  updateManagedUser,
  type CentralKitchen,
  type ManagedSchool,
} from "./lib/usersApi";

type FormState = {
  code: string; name: string; address: string; contactName: string; phone: string;
  capacity: string; adminFullName: string; adminEmail: string; password: string; schoolIds: string[];
};
/** Preview the next kitchen code from the codes visible to this account.
 * The backend still enforces uniqueness, including across concurrent creations. */
const nextKitchenCode = (kitchens: CentralKitchen[]): string => {
  const used = new Set(kitchens.map(item => item.code.trim().toUpperCase()));
  const numeric = kitchens.map(item => /^MB[_-](\\d+)$/i.exec(item.code.trim()))
    .filter((match): match is RegExpExecArray => match !== null)
    .map(match => Number(match[1]))
    .filter(n => Number.isSafeInteger(n) && n >= 0);
  let next = Math.max(0, ...numeric) + 1;
  while (used.has(`MB_${String(next).padStart(3, "0")}`)) next++;
  return `MB_${String(next).padStart(3, "0")}`;
};
const emptyForm = (): FormState => ({
  code: "", name: "", address: "", contactName: "", phone: "", capacity: "",
  adminFullName: "", adminEmail: "", password: "", schoolIds: [],
});

export default function CentralKitchenManagement() {
  const isWardAdmin = getStoredUser()?.role === "UBND_ADMIN";
  const [kitchens, setKitchens] = useState<CentralKitchen[]>([]);
  const [schools, setSchools] = useState<ManagedSchool[]>([]);
  const [assignmentSearch, setAssignmentSearch] = useState("");
  const [form, setForm] = useState<FormState>(emptyForm);
  const [showForm, setShowForm] = useState(false);
  const [loading, setLoading] = useState(true);
  const [busy, setBusy] = useState(false);
  const [keyword, setKeyword] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");
  const [passwordUser, setPasswordUser] = useState<{id:string;email:string} | null>(null);
  const [newPassword, setNewPassword] = useState("");
  const [assigningKitchen, setAssigningKitchen] = useState<CentralKitchen | null>(null);
  const [extraSchoolIds, setExtraSchoolIds] = useState<string[]>([]);
  const [pendingUnassign, setPendingUnassign] = useState<{id:string;name:string}|null>(null);
  const [schoolKeyword, setSchoolKeyword] = useState("");

  async function load() {
    setLoading(true); setError("");
    try {
      const [kitchenRows, schoolRows] = await Promise.all([getCentralKitchens(), getManagedSchools()]);
      setKitchens(kitchenRows); setSchools(schoolRows);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không tải được danh sách bếp trung tâm.");
    } finally { setLoading(false); }
  }
  useEffect(() => { void load(); }, []);

  const assignedSchoolIds = useMemo(() => new Set(kitchens.flatMap(k => k.schools.map(item => item.school.id))), [kitchens]);

  const formSchoolRows = useMemo(() => schools.filter(item =>
    `${item.name} ${item.ward?.name ?? ""}`.toLocaleLowerCase("vi")
      .includes(schoolKeyword.trim().toLocaleLowerCase("vi"))
  ), [schools, schoolKeyword]);
  const availableSchoolCount = schools.filter(item => !assignedSchoolIds.has(item.id)).length;
  const selectableSchools = formSchoolRows.filter(item => !assignedSchoolIds.has(item.id) || form.schoolIds.includes(item.id));
  const occupiedSchools = formSchoolRows.filter(item => assignedSchoolIds.has(item.id) && !form.schoolIds.includes(item.id));

  const filtered = useMemo(() => kitchens.filter(k =>
    `${k.code} ${k.name} ${k.contactName}`.toLocaleLowerCase("vi").includes(keyword.toLocaleLowerCase("vi"))
  ), [kitchens, keyword]);

  function toggleSchool(id: string) {
    setForm(current => ({
      ...current,
      schoolIds: current.schoolIds.includes(id)
        ? current.schoolIds.filter(item => item !== id)
        : [...current.schoolIds, id],
    }));
  }

  async function submit(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); setBusy(true); setError(""); setNotice("");
    try {
      await createCentralKitchen({
        code: form.code.trim(), name: form.name.trim(), address: form.address.trim() || undefined,
        contactName: form.contactName.trim(), phone: form.phone.trim() || undefined,
        capacity: form.capacity ? Number(form.capacity) : undefined,
        adminFullName: form.adminFullName.trim(), adminEmail: form.adminEmail.trim(),
        password: form.password, schoolIds: form.schoolIds,
      });
      setShowForm(false); setForm(emptyForm());
      setNotice("Đã tạo hồ sơ bếp trung tâm, tài khoản quản trị và phân công trường.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Không thể tạo bếp trung tâm."); }
    finally { setBusy(false); }
  }

  async function submitAssignments(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!assigningKitchen || !extraSchoolIds.length) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await assignCentralKitchenSchools(assigningKitchen.id, extraSchoolIds);
      setAssigningKitchen(null); setExtraSchoolIds([]);
      setNotice("Đã bổ sung trường phục vụ cho bếp trung tâm hiện tại.");
      await load();
    } catch(e) {
      setError(e instanceof Error ? e.message : "Không phân công được trường.");
    } finally { setBusy(false); }
  }

  async function confirmUnassign() {
    if (!assigningKitchen || !pendingUnassign || busy) return;
    setBusy(true); setError(""); setNotice("");
    try {
      await unassignCentralKitchenSchool(assigningKitchen.id, pendingUnassign.id);
      setAssigningKitchen(current => current ? {
        ...current,
        schools: current.schools.filter(row=>row.school.id!==pendingUnassign.id),
      } : null);
      setNotice(`Đã kết thúc phân công trường "${pendingUnassign.name}" cho bếp "${assigningKitchen.name}". Lịch sử phân công được giữ lại.`);
      setPendingUnassign(null);
      await load();
    } catch (e) {
      setError(e instanceof Error ? e.message : "Không hủy được phân công trường.");
    } finally { setBusy(false); }
  }

  async function toggleUser(user: {id:string;email:string;isActive:boolean}) {
    setBusy(true); setError(""); setNotice("");
    try {
      await updateManagedUser(user.id, { isActive: !user.isActive });
      setNotice(user.isActive ? "Đã khóa tài khoản quản trị bếp." : "Đã mở khóa tài khoản quản trị bếp.");
      await load();
    } catch (e) { setError(e instanceof Error ? e.message : "Không thể cập nhật tài khoản."); }
    finally { setBusy(false); }
  }

  async function resetPassword(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault(); if (!passwordUser) return;
    setBusy(true); setError("");
    try {
      await resetManagedUserPassword(passwordUser.id, newPassword);
      setNotice(`Đã đặt lại mật khẩu cho ${passwordUser.email}.`);
      setPasswordUser(null); setNewPassword("");
    } catch (e) { setError(e instanceof Error ? e.message : "Không thể đặt lại mật khẩu."); }
    finally { setBusy(false); }
  }

  return <section className="user-management central-kitchen-management">
    <div className="um-intro"><div>
      <span className="um-eyebrow"><Factory size={15}/> QUẢN TRỊ ĐƠN VỊ BẾP</span>
      <h2>Quản lý bếp trung tâm</h2>
      <p>{isWardAdmin ? "Quản lý bếp trung tâm và phân công trường trong phường của bạn." : "Quản trị nền tảng: tạo hồ sơ bếp, tài khoản quản trị và phân công trường cùng phường."}</p>
    </div><button className="um-primary" onClick={() => {setForm({...emptyForm(),code:nextKitchenCode(kitchens)});setSchoolKeyword("");setError("");setShowForm(true);}}><Plus size={17}/> Tạo bếp trung tâm</button></div>
    <div className="um-stats">
      <div><Factory/><span><strong>{kitchens.length}</strong><small>Tổng bếp trung tâm</small></span></div>
      <div><UserRound/><span><strong>{kitchens.filter(k=>k.isActive).length}</strong><small>Đang hoạt động</small></span></div>
      <div><ShieldCheck/><span><strong>{kitchens.reduce((n,k)=>n+k.schools.length,0)}</strong><small>Lượt phân công trường</small></span></div>
    </div>
    {notice && <div className="um-notice" role="status">{notice}<button onClick={()=>setNotice("")}>×</button></div>}
    {error && !showForm && <div className="um-error" role="alert">{error}</div>}
    <div className="um-toolbar"><label><Search size={17}/><input value={keyword} onChange={e=>setKeyword(e.target.value)} placeholder="Tìm theo mã bếp, tên bếp..."/></label><button className="um-secondary" onClick={()=>void load()} disabled={loading}><RefreshCw size={15}/> Làm mới</button></div>
    {loading ? <div className="um-empty">Đang tải danh sách bếp trung tâm...</div> : filtered.length===0 ? <div className="um-empty">Chưa có bếp trung tâm nào.</div> : <div className="um-table-wrap um-kitchens-continuous" tabIndex={0} role="region" aria-label="Danh sách bếp trung tâm"><table className="um-table">
      <thead><tr><th>Bếp trung tâm</th><th>Trường được phục vụ</th><th>Tài khoản quản trị</th><th>Trạng thái</th></tr></thead>
      <tbody>{filtered.map(k=><tr key={k.id}>
        <td><strong>{k.name}</strong><small>{k.code} · {k.contactName}{k.phone ? ` · ${k.phone}` : ""}</small></td>
        <td><strong>{k.schools.length} trường</strong><small>{k.schools.map(x=>x.school.name).join(", ")}</small><button type="button" className="um-secondary" style={{marginTop:8,display:"inline-flex",alignItems:"center",gap:6}} disabled={busy||!k.isActive} onClick={()=>{setAssigningKitchen(k);setExtraSchoolIds([]);setPendingUnassign(null);setError("");}}><Plus size={14}/> Quản lý phân công</button></td>
        <td>{k.users.map(u=><div key={u.id} className="um-central-user"><strong>{u.fullName}</strong><small>{u.email} · {u.isActive ? "Đang hoạt động" : "Đã khóa"}</small><div className="um-actions">
          <button title="Đặt lại mật khẩu" onClick={()=>{setPasswordUser({id:u.id,email:u.email});setNewPassword("");}}><KeyRound size={15}/></button>
          <button title={u.isActive ? "Khóa tài khoản" : "Mở khóa tài khoản"} disabled={busy} onClick={()=>void toggleUser(u)}>{u.isActive?<UserRoundX size={15}/>:<UserRound size={15}/>}</button>
        </div></div>)}</td>
        <td><span className={`um-status ${k.isActive?"active":"inactive"}`}>{k.isActive?"Đang hoạt động":"Đã khóa"}</span></td>
      </tr>)}</tbody>
    </table></div>}
    <p className="um-footnote">Mỗi trường chỉ được có một đơn vị cung cấp suất ăn chính đang hiệu lực. Bếp trung tâm chỉ được phục vụ trường cùng phường.</p>

    {showForm && <div className="um-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy)setShowForm(false);}}>
      <form className="um-modal um-central-modal um-central-create" onSubmit={submit} aria-labelledby="um-central-create-title">
        <div className="um-modal-head um-central-create-head">
          <div>
            <span className="um-modal-kicker"><Factory size={14}/> THIẾT LẬP ĐƠN VỊ PHỤC VỤ</span>
            <h3 id="um-central-create-title">Tạo bếp trung tâm</h3>
            <p>Đăng ký thông tin bếp, chọn trường phục vụ và tạo tài khoản quản trị trong một lần.</p>
          </div>
          <button type="button" aria-label="Đóng" disabled={busy} onClick={()=>setShowForm(false)}><X size={19}/></button>
        </div>

        <div className="um-central-create-body">
          <section className="um-central-section" aria-labelledby="um-central-info-label">
            <div className="um-central-section-heading">
              <span className="um-central-section-icon"><Factory size={19}/></span>
              <div><h4 id="um-central-info-label">Thông tin bếp trung tâm</h4><p>Những trường đánh dấu * là bắt buộc.</p></div>
            </div>
            <div className="um-central-form-grid">
              <label>Mã bếp <span className="um-central-auto-code-label">Tự động</span><input required readOnly aria-readonly="true" aria-label="Mã bếp được tạo tự động" value={form.code}/><small>Hệ thống tự cấp mã mới khi mở biểu mẫu.</small></label>
              <label>Tên bếp <span aria-hidden="true">*</span><input required minLength={2} maxLength={160} placeholder="Nhập tên bếp trung tâm" value={form.name} onChange={e=>setForm({...form,name:e.target.value})}/></label>
              <label>Người phụ trách <span aria-hidden="true">*</span><input required placeholder="Họ và tên người phụ trách" value={form.contactName} onChange={e=>setForm({...form,contactName:e.target.value})}/></label>
              <label>Số điện thoại<input type="tel" autoComplete="tel" placeholder="Số liên hệ" value={form.phone} onChange={e=>setForm({...form,phone:e.target.value})}/></label>
              <label>Địa chỉ<input placeholder="Địa chỉ bếp" value={form.address} onChange={e=>setForm({...form,address:e.target.value})}/></label>
              <label>Năng lực (suất/ngày)<input type="number" min="1" step="1" placeholder="VD: 1200" value={form.capacity} onChange={e=>setForm({...form,capacity:e.target.value})}/></label>
            </div>
          </section>

          <section className="um-central-section" aria-labelledby="um-central-schools-label">
            <div className="um-central-section-heading">
              <span className="um-central-section-icon"><Building2 size={19}/></span>
              <div><h4 id="um-central-schools-label">Trường được bếp phục vụ</h4><p>Chọn các trường cùng phường chưa được phân công cho bếp khác.</p></div>
              <span className="um-central-selection-counter">{form.schoolIds.length} đã chọn</span>
            </div>
            <div className="um-central-school-tools">
              <div className="um-central-school-search">
                <Search size={17} aria-hidden="true"/>
                <input type="search" value={schoolKeyword} placeholder="Tìm tên trường hoặc phường…" aria-label="Tìm trường phục vụ" onChange={e=>setSchoolKeyword(e.target.value)}/>
              </div>
              <span className="um-central-school-availability">{availableSchoolCount} trường khả dụng</span>
            </div>
            <div className="um-central-school-list" role="group" aria-labelledby="um-central-schools-label">
              {selectableSchools.map(s=>{
                const checked=form.schoolIds.includes(s.id);
                return <label key={s.id} className={checked?"is-checked":""}>
                  <input type="checkbox" checked={checked} disabled={busy} onChange={()=>toggleSchool(s.id)}/>
                  <span className="um-central-school-name"><strong>{s.name}</strong><small>{s.ward?.name??"Chưa cập nhật phường"}</small></span>
                  <span className="um-central-school-status">{checked?<><CheckCircle2 size={14}/> Đã chọn</>:"Chọn trường"}</span>
                </label>;
              })}
              {!selectableSchools.length&&<p className="um-central-school-empty">{schoolKeyword.trim()?"Không có trường khả dụng phù hợp từ khóa.":"Chưa có trường nào đủ điều kiện phân công."}</p>}
            </div>
            {occupiedSchools.length>0&&<details className="um-central-occupied-schools">
              <summary><span>{occupiedSchools.length} trường đã được phân công cho bếp khác</span><span>Xem danh sách</span></summary>
              <div className="um-central-occupied-list">
                {occupiedSchools.map(s=><div key={s.id} className="um-central-occupied-row">
                  <span><strong>{s.name}</strong><small>{s.ward?.name??"Chưa cập nhật phường"}</small></span>
                  <span>Không thể chọn</span>
                </div>)}
              </div>
            </details>}
          </section>

          <section className="um-central-section" aria-labelledby="um-central-account-label">
            <div className="um-central-section-heading">
              <span className="um-central-section-icon"><LockKeyhole size={19}/></span>
              <div><h4 id="um-central-account-label">Tài khoản quản trị bếp</h4><p>Tài khoản dùng để đăng nhập và quản lý hoạt động của bếp vừa tạo.</p></div>
            </div>
            <div className="um-central-form-grid">
              <label>Họ và tên <span aria-hidden="true">*</span><input required autoComplete="name" placeholder="Họ tên quản trị viên" value={form.adminFullName} onChange={e=>setForm({...form,adminFullName:e.target.value})}/></label>
              <label>Email đăng nhập <span aria-hidden="true">*</span><input required type="email" autoComplete="off" placeholder="email@example.com" value={form.adminEmail} onChange={e=>setForm({...form,adminEmail:e.target.value})}/></label>
              <label className="um-central-wide">Mật khẩu ban đầu <span aria-hidden="true">*</span><input required type="password" autoComplete="new-password" minLength={8} maxLength={100} placeholder="Tối thiểu 8 ký tự" value={form.password} onChange={e=>setForm({...form,password:e.target.value})}/><small>Tạo mật khẩu riêng cho quản trị viên và cung cấp qua kênh bảo mật.</small></label>
            </div>
          </section>
          {error && <div className="um-error um-central-create-error" role="alert">{error}</div>}
        </div>

        <div className="um-modal-actions um-central-create-footer">
          <span>{form.schoolIds.length===0?"Cần chọn ít nhất một trường phục vụ.":`Sẽ phân công ${form.schoolIds.length} trường cho bếp mới.`}</span>
          <div><button type="button" className="um-secondary" disabled={busy} onClick={()=>setShowForm(false)}>Hủy</button>
          <button type="submit" className="um-primary" disabled={busy||!form.schoolIds.length}>{busy?"Đang tạo…":"Tạo bếp và tài khoản"}</button></div>
        </div>
      </form>
    </div>}
    {assigningKitchen && <div className="um-modal-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!busy){setAssigningKitchen(null);setPendingUnassign(null);}}}>
      <div className="um-modal um-central-modal um-assignment-modal" role="dialog" aria-modal="true" aria-labelledby="um-assign-title">
        <div className="um-modal-head">
          <div><h3 id="um-assign-title">Quản lý phân công trường</h3><p>Bếp trung tâm: <strong>{assigningKitchen.name}</strong></p></div>
          <button type="button" disabled={busy} onClick={()=>{setAssigningKitchen(null);setPendingUnassign(null);}} aria-label="Đóng">×</button>
        </div>
        <div className="um-assignment-body">
          <section className="um-assignment-section">
            <h4>Trường đang được phục vụ ({assigningKitchen.schools.length})</h4>
            <p className="muted">Chỉ hủy phân công của trường được chọn. Hồ sơ bếp và lịch sử phục vụ không bị xóa.</p>
            <div className="um-assigned-schools">
              {assigningKitchen.schools.map(item=><div key={item.school.id} className="um-assigned-school">
                <span><strong>{item.school.name}</strong><small>Đang được bếp này phục vụ</small></span>
                <button type="button" className="um-unassign-button" disabled={busy}
                  onClick={()=>{setPendingUnassign({id:item.school.id,name:item.school.name});setError("");}}>Hủy phân công</button>
              </div>)}
              {!assigningKitchen.schools.length&&<p className="muted">Bếp chưa được phân công trường nào.</p>}
            </div>
          </section>
          {pendingUnassign&&<section className="um-unassign-confirm" role="group" aria-label="Xác nhận kết thúc phân công">
            <strong>Xác nhận hủy phân công?</strong>
            <p>Trường <b>{pendingUnassign.name}</b> sẽ không còn được phân công cho <b>{assigningKitchen.name}</b> kể từ thời điểm xác nhận. Các bản ghi lịch sử vẫn được giữ nguyên.</p>
            <div><button type="button" className="um-secondary" disabled={busy} onClick={()=>setPendingUnassign(null)}>Không hủy</button>
              <button type="button" className="um-unassign-danger" disabled={busy} onClick={()=>void confirmUnassign()}>{busy?"Đang xử lý…":"Xác nhận hủy phân công"}</button></div>
          </section>}
          <form onSubmit={submitAssignments} className="um-assignment-section um-assignment-add">
            <div className="um-assignment-add-heading">
              <div>
                <h4>Phân công thêm trường</h4>
                <p className="muted">Chọn trường chưa có bếp phục vụ. Trường đã phân công sẽ không thể tích chọn.</p>
              </div>
              <span className="um-assignment-selection-count">{extraSchoolIds.length} đã chọn</span>
            </div>
            {(()=>{
              const available = schools.filter(school=>!assignedSchoolIds.has(school.id));
              const matchingAvailable = available.filter(school=>school.name.toLocaleLowerCase("vi").includes(assignmentSearch.trim().toLocaleLowerCase("vi")) || (school.ward?.name??"").toLocaleLowerCase("vi").includes(assignmentSearch.trim().toLocaleLowerCase("vi")));
              const unavailable = schools.filter(school=>assignedSchoolIds.has(school.id));
              return <>
                <label className="um-assignment-search"><Search size={17} aria-hidden="true"/><input type="search" value={assignmentSearch} onChange={event=>setAssignmentSearch(event.target.value)} placeholder="Tìm trường theo tên hoặc phường..." aria-label="Tìm trường có thể phân công"/></label>
                <div className="um-assignment-available" role="group" aria-label="Các trường có thể phân công">
                  {matchingAvailable.map(school=>{
                    const checked=extraSchoolIds.includes(school.id);
                    return <label key={school.id} className={`um-assignment-choice${checked?' is-selected':''}`}>
                      <input type="checkbox" checked={checked} disabled={busy||!!pendingUnassign}
                        onChange={()=>setExtraSchoolIds(previous=>previous.includes(school.id)?previous.filter(id=>id!==school.id):[...previous,school.id])}/>
                      <span className="um-assignment-choice-text">
                        <strong>{school.name}</strong>
                        <small>{school.ward?.name??'Trong phạm vi quản lý'}</small>
                      </span>
                      <span className="um-assignment-choice-status">{checked?"Đã chọn":"Chưa chọn"}</span>
                    </label>;
                  })}
                  {!matchingAvailable.length&&<p className="um-assignment-empty">{available.length?"Không tìm thấy trường phù hợp.":"Hiện không có trường nào đủ điều kiện phân công thêm."}</p>}
                </div>
                {unavailable.length>0&&<div className="um-assignment-unavailable">
                  <h5>Trường đã được phân công ({unavailable.length})</h5>
                  <p>Những trường này không thể chọn thêm cho bếp khác. Nếu cần chuyển bếp, hãy hủy phân công cũ trước.</p>
                  <div>{unavailable.map(school=>{
                    const current=assigningKitchen.schools.some(item=>item.school.id===school.id);
                    return <div className="um-assignment-unavailable-row" key={school.id}>
                      <span>{school.name}</span>
                      <small>{current?'Đang phục vụ tại bếp này':'Đã phân công bếp khác'}</small>
                    </div>;
                  })}</div>
                </div>}
              </>;
            })()}
            {error&&<div className="um-error" role="alert">{error}</div>}
            <div className="um-modal-actions"><button type="button" className="um-secondary" disabled={busy} onClick={()=>{setAssigningKitchen(null);setPendingUnassign(null);}}>Đóng</button>
              <button type="submit" className="um-primary" disabled={busy||extraSchoolIds.length===0||!!pendingUnassign}>{busy?"Đang lưu...":`Phân công thêm ${extraSchoolIds.length} trường`}</button></div>
          </form>
        </div>
      </div>
    </div>}
    {passwordUser && <div className="um-modal-backdrop"><form className="um-modal" onSubmit={resetPassword}>
      <div className="um-modal-head"><h3>Đặt lại mật khẩu quản trị bếp</h3><button type="button" onClick={()=>setPasswordUser(null)}>×</button></div>
      <p>Tài khoản: <strong>{passwordUser.email}</strong></p>
      <label>Mật khẩu mới<input required type="password" minLength={8} maxLength={100} value={newPassword} onChange={e=>setNewPassword(e.target.value)}/></label>
      {error && <div className="um-error" role="alert">{error}</div>}
      <div className="um-modal-actions"><button type="button" className="um-secondary" onClick={()=>setPasswordUser(null)}>Hủy</button><button className="um-primary" disabled={busy}>Lưu mật khẩu</button></div>
    </form></div>}
  </section>;
}
