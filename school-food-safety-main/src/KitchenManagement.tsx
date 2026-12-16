import { useCallback, useEffect, useState } from "react";
import {
  AlertCircle, BadgeCheck, Building2, CalendarDays, ChefHat, Clock3,
  CookingPot, Hash, MapPin, Phone, RefreshCw, ShieldCheck, Users,
} from "lucide-react";
import { getMyKitchen, type MyKitchen } from "./lib/usersApi";
import { getStoredUser } from "./lib/authApi";
import "./KitchenManagement.css";

export default function KitchenManagement() {
  const [data, setData] = useState<MyKitchen | null>(null);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState("");
  const role = getStoredUser()?.role;
  const load = useCallback(async (initial: boolean) => {
    if (role !== "SCHOOL_ADMIN") return;
    if (initial) setLoading(true); else setRefreshing(true);
    setError("");
    try {
      setData(await getMyKitchen());
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : "Không tải được thông tin bếp.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, [role]);

  useEffect(() => {
    if (role === "SCHOOL_ADMIN") void load(true);
    else setLoading(false);
  }, [role, load]);

  if (role !== "SCHOOL_ADMIN") {
    return <div className="bgh-kitchen-management">
      <section className="card bkm-feedback" role="alert">
        <AlertCircle size={22}/>
        <div><strong>Không có quyền truy cập</strong><p>Chức năng quản lý bếp chỉ dành cho Ban Giám hiệu.</p></div>
      </section>
    </div>;
  }

  const isCentral = data?.providerType === "CENTRAL";
  const display = (value: string | null | undefined) => value?.trim() || "Chưa cập nhật";
  const facts = data ? [
    {icon:Hash, label:"Mã bếp",value:display(data.kitchen.code)},
    {icon:MapPin,label:"Phường quản lý",value:display(data.kitchen.ward?.name) === "Chưa cập nhật" ? "Theo hồ sơ trường" : data.kitchen.ward!.name},
    {icon:Users,label:"Người liên hệ",value:display(data.kitchen.contactName)},
    {icon:Phone,label:"Điện thoại",value:display(data.kitchen.phone)},
    {icon:Building2,label:"Địa chỉ bếp",value:display(data.kitchen.address)},
    {icon:CookingPot,label:"Công suất thiết kế",value:data.kitchen.capacity !== null ? data.kitchen.capacity.toLocaleString("vi-VN") + " suất/ngày" : "Chưa cập nhật"},
    ...(isCentral && data.startsAt ? [{icon:CalendarDays,label:"Bắt đầu phân công",value:new Date(data.startsAt).toLocaleDateString("vi-VN")}] : []),
  ] : [];

  return <div className="bgh-kitchen-management">
    <header className="bkm-page-head">
      <div className="bkm-page-head-icon"><ChefHat size={23}/></div>
      <div className="bkm-page-head-copy">
        <span className="section-kicker">TỔ CHỨC BẾP PHỤC VỤ NHÀ TRƯỜNG</span>
        <h2>Quản lý bếp</h2>
        <p>Theo dõi đơn vị đang cung cấp bữa ăn và thông tin phân công theo dữ liệu hệ thống.</p>
      </div>
      <button type="button" className="bkm-refresh" onClick={() => void load(false)} disabled={loading || refreshing}>
        <RefreshCw size={16} className={refreshing ? "bkm-spin" : ""}/>
        {refreshing ? "Đang cập nhật" : "Làm mới"}
      </button>
    </header>

    {loading && <div className="bkm-loading" role="status">
      <div className="bkm-loading-heading"/><div className="bkm-loading-facts"/>
    </div>}
    {error && <section className="card bkm-feedback" role="alert">
      <AlertCircle size={22}/><div><strong>Không tải được thông tin bếp</strong><p>{error}</p></div>
      <button className="bkm-refresh" type="button" onClick={() => void load(false)}>Thử lại</button>
    </section>}
    {!loading && !error && !data && <section className="card bkm-empty">
      <div className="bkm-empty-icon"><CookingPot size={30}/></div>
      <h3>Chưa có bếp phục vụ được ghi nhận</h3>
      <p>Trường chưa có bếp trung tâm đang được phân công hoặc chưa có bếp tại trường hoạt động. Kiểm tra hồ sơ bếp và hình thức cung cấp suất ăn.</p>
    </section>}

    {!loading && !error && data && <>
      <section className="card bkm-provider">
        <div className="bkm-provider-banner">
          <div className="bkm-provider-icon"><CookingPot size={25}/></div>
          <div className="bkm-provider-title">
            <span className="bkm-eyebrow">BẾP ĐANG PHỤC VỤ NHÀ TRƯỜNG</span>
            <h3>{data.kitchen.name}</h3>
            <p>{isCentral ? "Bếp trung tâm · UBND phường phân công" : "Bếp nấu tại trường · Trường trực tiếp quản lý"}</p>
          </div>
          <div className="bkm-provider-badges">
            <span className="bkm-status"><BadgeCheck size={15}/> Đang hoạt động</span>
            <span className="bkm-type">{isCentral ? "Bếp trung tâm" : "Bếp tại trường"}</span>
          </div>
        </div>

        <div className="bkm-information-head">
          <div><h4>Thông tin đơn vị bếp</h4><p>Dữ liệu hồ sơ bếp được liên kết với trường đang đăng nhập.</p></div>
          <span><ShieldCheck size={15}/> Chỉ xem</span>
        </div>
        <dl className="bkm-facts">
          {facts.map(({icon:Icon,label,value}) => <div className="bkm-fact" key={label}>
            <span className="bkm-fact-icon"><Icon size={17}/></span>
            <div><dt>{label}</dt><dd>{value}</dd></div>
          </div>)}
        </dl>
      </section>

      <section className="bkm-policy" aria-label="Phạm vi quản lý bếp">
        <span className="bkm-policy-icon">{isCentral ? <ShieldCheck size={20}/> : <Clock3 size={20}/>}</span>
        <div>
          <strong>{isCentral ? "Phân công thuộc thẩm quyền UBND phường" : "Bếp tại trường thuộc phạm vi quản lý của nhà trường"}</strong>
          <p>{isCentral
            ? "Ban Giám hiệu được xem thông tin bếp đang phục vụ trường. Việc thay đổi hoặc kết thúc phân công bếp trung tâm do UBND phường thực hiện."
            : "Thông tin bếp tại trường được hiển thị theo hồ sơ hiện có. Các thao tác quản lý thực hiện theo phân quyền của nhà trường."}</p>
        </div>
      </section>
    </>}
  </div>;
}
