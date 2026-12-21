import { useState } from "react";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Building2, CheckCircle2, Plus, RefreshCw, School, Search, MapPin, UsersRound } from "lucide-react";
import { createManagedSchool, getManagedSchools } from "./lib/usersApi";
import "./WardSchoolManagement.css";

const generateSchoolCode=()=> 'TR-'+crypto.randomUUID().replace(/-/g,'').slice(0,12).toUpperCase();
const emptyForm = { name: "", address: "", contactName: "", phone: "" };

export default function WardSchoolManagement() {
  const cache = useQueryClient();
  const [form, setForm] = useState(emptyForm);
  const [schoolCode,setSchoolCode] = useState(generateSchoolCode);
  const [notice, setNotice] = useState("");
  const [search, setSearch] = useState("");
  const schools = useQuery({
    queryKey: ["schools", "ward-scoped"],
    queryFn: getManagedSchools,
  });
  const create = useMutation({
    mutationFn: createManagedSchool,
    onSuccess: async (school) => {
      await cache.invalidateQueries({ queryKey: ["schools", "ward-scoped"] });
      setForm(emptyForm);
      setSchoolCode(generateSchoolCode());
      setNotice(`Đã thêm trường ${school.name} vào địa bàn phường.`);
    },
  });
  const filteredSchools = (schools.data ?? []).filter(school =>
    [school.name, school.code, school.address, school.contactName]
      .some(value => (value ?? "").toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi")))
  );
  const clearForm = () => { setForm(emptyForm); setSchoolCode(generateSchoolCode()); create.reset(); };
  const update = (key: keyof typeof emptyForm, value: string) =>
    setForm((current) => ({ ...current, [key]: value }));

  return (
    <section className="ward-schools">
      <header className="ward-schools-head">
        <div className="ward-schools-heading-icon"><Building2 size={22} /></div>
        <div className="ward-schools-head-copy">
          <span className="ward-schools-eyebrow">QUẢN LÝ ĐỊA BÀN</span>
          <h2>Quản lý trường học</h2>
          <p>Danh sách và hồ sơ trường thuộc phường đang đăng nhập.</p>
        </div>
        <span className="ward-schools-head-tag"><CheckCircle2 size={14}/> Theo phạm vi phường</span>
      </header>

      {notice && <div className="ward-schools-notice" role="status"><CheckCircle2 size={17} />{notice}</div>}
      {create.isError && <div className="ward-schools-error" role="alert">{create.error.message}</div>}

      <form className="ward-school-form" onSubmit={(event) => {
          event.preventDefault();
          create.mutate({
            name: form.name.trim(),
            code: schoolCode,
            ...(form.address.trim() ? { address: form.address.trim() } : {}),
            ...(form.contactName.trim() ? { contactName: form.contactName.trim() } : {}),
            ...(form.phone.trim() ? { phone: form.phone.trim() } : {}),
          });
        }}>
          <div className="ward-school-form-title">
            <span className="ward-school-form-mark"><School size={19}/></span>
            <div>
              <span className="ward-school-form-kicker">THIẾT LẬP HỒ SƠ</span>
              <strong>Thêm trường học mới</strong>
              <small>Phường quản lý được tự động lấy từ tài khoản UBND. Các trường có dấu * là bắt buộc.</small>
            </div>
          </div>
          <div className="ward-school-form-body">
            <div className="ward-school-form-section-label"><Building2 size={16}/> Thông tin trường</div>
            <div className="ward-school-form-grid">
              <label className="wide">Tên trường <span>*</span>
                <input required minLength={2} maxLength={200} autoComplete="organization"
                  value={form.name} onChange={(e) => update("name", e.target.value)} placeholder="Ví dụ: Trường Tiểu học Nguyễn Đình Chiểu" />
              </label>
              <label>Mã trường
                <input className="ward-school-generated-code" readOnly value={schoolCode}
                  aria-label="Mã trường tự động" title="Mã được tạo sẵn và không cần nhập thủ công" />
              </label>
              <label>Địa chỉ
                <input maxLength={500} autoComplete="street-address" value={form.address} onChange={(e) => update("address", e.target.value)} placeholder="Số nhà, đường, khu phố..." />
              </label>
            </div>
            <div className="ward-school-form-section-label ward-school-contact-heading"><UsersRound size={16}/> Thông tin liên hệ</div>
            <div className="ward-school-form-grid">
              <label>Người liên hệ
                <input maxLength={200} autoComplete="name" value={form.contactName} onChange={(e) => update("contactName", e.target.value)} placeholder="Họ và tên người liên hệ" />
              </label>
              <label>Số điện thoại
                <input maxLength={30} type="tel" autoComplete="tel" value={form.phone} onChange={(e) => update("phone", e.target.value)} placeholder="Số điện thoại liên hệ" />
              </label>
            </div>
          </div>
          <div className="ward-school-form-actions">
            <p><MapPin size={15}/> Trường mới sẽ thuộc phường của tài khoản đang đăng nhập.</p>
            <div>
              <button type="button" className="ward-school-cancel" disabled={create.isPending} onClick={clearForm}>Xóa nội dung</button>
              <button type="submit" className="ward-schools-add" disabled={create.isPending || !form.name.trim()}>
                {create.isPending ? <RefreshCw className="spin" size={16}/> : <Plus size={16}/>}
                {create.isPending ? "Đang lưu..." : "Lưu trường mới"}
              </button>
            </div>
          </div>
      </form>

      <section className="ward-schools-list" aria-label="Danh sách các trường thuộc phường">
        <div className="ward-schools-list-head">
          <div className="ward-schools-list-title">
            <span className="ward-schools-list-icon"><School size={18}/></span>
            <div><h3>Danh sách trường thuộc phường</h3>
              <p>{schools.isLoading ? "Đang đồng bộ trường học..." : `${schools.data?.length ?? 0} trường trong phạm vi quản lý`}</p>
            </div>
          </div>
          <label className="ward-schools-search">
            <Search size={17}/>
            <input value={search} type="search" onChange={event=>setSearch(event.target.value)}
              placeholder="Tìm tên, mã trường, địa chỉ..." aria-label="Tìm trường học"/>
          </label>
        </div>
      {schools.isLoading ? <div className="ward-schools-loading"><RefreshCw className="spin" size={18} /> Đang tải danh sách trường...</div>
        : schools.isError ? <div className="ward-schools-error" role="alert">{schools.error.message}</div>
        : filteredSchools.length ? (
          <div className="ward-schools-table-wrap ward-schools-continuous" tabIndex={0} role="region" aria-label="Danh sách trường thuộc phường"><table className="ward-schools-table">
            <thead><tr><th>Trường học</th><th>Mã trường</th><th>Địa chỉ</th><th>Người liên hệ</th><th>Điện thoại</th></tr></thead>
            <tbody>{filteredSchools.map((school) => <tr key={school.id}>
              <td><strong>{school.name}</strong><small>{school.ward?.name ?? "Phường đang quản lý"}</small></td>
              <td>{school.code || "—"}</td><td>{school.address || "—"}</td><td>{school.contactName || "—"}</td><td>{school.phone || "—"}</td>
            </tr>)}</tbody>
          </table></div>
        ) : <div className="ward-schools-empty"><School size={30} /><strong>{search.trim() ? "Không có kết quả phù hợp" : "Chưa có trường học"}</strong><p>{search.trim() ? "Thử tìm bằng tên trường, mã trường hoặc địa chỉ khác." : "Thêm trường đầu tiên để bắt đầu quản lý dữ liệu của địa bàn."}</p></div>}
      </section>
      <footer className="ward-schools-foot"><CheckCircle2 size={15} /> Mỗi trường được tự động gắn với phường của tài khoản đang đăng nhập. UBND phường khác không thể quản lý trường này.</footer>
    </section>
  );
}
