import { useQuery, useQueryClient } from "@tanstack/react-query";
import {
  AlertCircle, Building2, CalendarDays, CheckCircle2, ChefHat, ClipboardCheck,
  ClipboardList, Clock3, MapPin, Phone, RefreshCw, School, Users, Utensils,
} from "lucide-react";
import { getMyKitchen, getMySchoolOverview } from "./lib/usersApi";
import "./SchoolDashboard.css";

type Props = { date: string };

const mealLabels: Record<string, string> = {
  BREAKFAST: "Bữa sáng",
  LUNCH: "Bữa trưa",
  SNACK: "Bữa xế",
  DINNER: "Bữa tối",
};
const statusLabels: Record<string,string> = {
  APPROVED:"Đã duyệt",
  SUBMITTED:"Chờ BGH duyệt",
  DRAFT:"Bản nháp",
  REJECTED:"Yêu cầu điều chỉnh",
  READY:"Sẵn sàng",
  IN_PROGRESS:"Đang triển khai",
  NOT_RECORDED:"Chưa ghi nhận",
};
const number=(value:number)=>value.toLocaleString("vi-VN");

export default function SchoolDashboard({ date }: Props) {
  const queryClient=useQueryClient();
  const overview=useQuery({
    queryKey:["my-school-overview",date],
    queryFn:()=>getMySchoolOverview(date),
    staleTime:15000,
  });
  const kitchen=useQuery({
    queryKey:["my-school-kitchen"],
    queryFn:getMyKitchen,
    staleTime:30000,
  });
  const refresh=()=>void Promise.all([
    queryClient.invalidateQueries({queryKey:["my-school-overview",date]}),
    queryClient.invalidateQueries({queryKey:["my-school-kitchen"]}),
  ]);
  const formattedDate=new Date(date+"T12:00:00").toLocaleDateString("vi-VN",{
    weekday:"long",day:"2-digit",month:"2-digit",year:"numeric",
  });
  if(overview.isPending)return <div className="school-real-dashboard" role="status" aria-label="Đang tải tổng quan Ban Giám hiệu">
    <div className="school-dashboard-loading"/><div className="school-dashboard-loading school-dashboard-loading--cards"/>
    <div className="school-dashboard-loading school-dashboard-loading--table"/>
  </div>;
  if(overview.isError||!overview.data)return <section className="card school-dashboard-error" role="alert">
    <AlertCircle size={22}/>
    <div><strong>Không tải được dữ liệu điều hành</strong><p>{overview.error instanceof Error?overview.error.message:"Vui lòng kiểm tra kết nối máy chủ và tải lại."}</p></div>
    <button type="button" className="outline" onClick={refresh}><RefreshCw size={16}/> Thử lại</button>
  </section>;

  const {school,counts,mealPlans}=overview.data;
  const statistics=[
    {icon:Users,label:"Học sinh trong hệ thống",value:counts.students,caption:"Hồ sơ học sinh",tone:"blue"},
    {icon:Utensils,label:"Suất ăn đã lập kế hoạch",value:counts.plannedServings,caption:"Trong ngày được chọn",tone:"blue"},
    {icon:CalendarDays,label:"Kế hoạch bữa ăn",value:counts.mealPlans,caption:"Trong ngày được chọn",tone:"neutral"},
    {icon:Clock3,label:"Bữa đang triển khai",value:counts.mealsInProgress,caption:"Theo trạng thái ghi nhận",tone:"amber"},
    {icon:ClipboardCheck,label:"Bản ghi kiểm thực",value:counts.foodSafetyChecks,caption:"Dữ liệu giám sát",tone:"neutral"},
    {icon:Building2,label:"Nhà cung cấp ghi nhận",value:counts.suppliers,caption:"Theo dữ liệu trường",tone:"neutral"},
  ];
  return <div className="school-real-dashboard">
    <section className="school-dashboard-intro">
      <div className="school-dashboard-intro-icon"><School size={26}/></div>
      <div className="school-dashboard-intro-text">
        <span className="school-dashboard-eyebrow">KHÔNG GIAN BAN GIÁM HIỆU · DỮ LIỆU THỰC TẾ</span>
        <h2>Tổng quan điều hành</h2>
        <p>Giám sát hoạt động bữa ăn học đường tại <strong>{school.name}</strong>.</p>
        <div className="school-dashboard-intro-meta">
          <span><CalendarDays size={15}/>{formattedDate}</span>
          {school.ward?.name&&<span><MapPin size={15}/>{school.ward.name}</span>}
        </div>
      </div>
      <button type="button" className="school-dashboard-refresh" onClick={refresh}
        disabled={overview.isFetching||kitchen.isFetching}>
        <RefreshCw size={16} className={overview.isFetching||kitchen.isFetching?"school-dashboard-spinning":""}/>
        {overview.isFetching||kitchen.isFetching?"Đang cập nhật":"Làm mới"}
      </button>
    </section>

    <section className="school-dashboard-kpis" aria-label="Chỉ số điều hành của trường">
      {statistics.map(item=><article className={"school-dashboard-stat school-dashboard-stat--"+item.tone} key={item.label}>
        <div className="school-dashboard-stat-top"><span className="school-dashboard-stat-icon"><item.icon size={20}/></span></div>
        <strong>{number(item.value)}</strong>
        <span className="school-dashboard-stat-label">{item.label}</span>
        <small>{item.caption}</small>
      </article>)}
    </section>

    <div className="school-dashboard-content">
      <section className="card school-dashboard-panel school-dashboard-meals">
        <header className="school-dashboard-panel-header">
          <span className="school-dashboard-panel-icon"><Utensils size={20}/></span>
          <div><span className="section-kicker">ĐIỀU HÀNH THEO NGÀY</span>
            <h3>Kế hoạch bữa ăn</h3>
            <p>Thực đơn và số suất đã được hệ thống ghi nhận cho ngày đang chọn.</p>
          </div>
          <span className="school-dashboard-count">{mealPlans.length} bữa</span>
        </header>
        {mealPlans.length?<div className="school-dashboard-table-wrap">
          <table className="school-dashboard-table">
            <thead><tr><th>Bữa ăn</th><th>Số suất dự kiến</th><th>Trạng thái</th></tr></thead>
            <tbody>{mealPlans.map(plan=><tr key={plan.id}>
              <td><span className="school-dashboard-meal-icon"><Utensils size={15}/></span><strong>{mealLabels[plan.mealType]??plan.mealType}</strong></td>
              <td><strong className="school-dashboard-servings">{number(plan.servings)}</strong> <small>suất</small></td>
              <td><span className={"school-dashboard-plan-status status-"+plan.status.toLowerCase().replace(/[^a-z0-9-]/g,"")}>
                {plan.status==="APPROVED"?<CheckCircle2 size={14}/>:<Clock3 size={14}/>}
                {statusLabels[plan.status]??plan.status}
              </span></td>
            </tr>)}</tbody>
          </table>
        </div>:<div className="school-dashboard-empty">
          <ClipboardList size={30}/><strong>Chưa có kế hoạch bữa ăn trong ngày</strong>
          <p>Khi nhà trường lập thực đơn, thông tin sẽ xuất hiện tại đây. Không dùng dữ liệu minh họa thay thế.</p>
        </div>}
      </section>

      <section className="card school-dashboard-panel school-dashboard-kitchen">
        <header className="school-dashboard-panel-header">
          <span className="school-dashboard-panel-icon"><ChefHat size={20}/></span>
          <div><span className="section-kicker">ĐƠN VỊ PHỤC VỤ</span>
            <h3>Bếp phục vụ trường</h3>
            <p>Thông tin bếp được liên kết với trường trong hệ thống.</p>
          </div>
        </header>
        {kitchen.isPending?<div className="school-dashboard-kitchen-loading">Đang tải thông tin bếp…</div>
        :kitchen.isError?<div className="school-dashboard-kitchen-error" role="alert">
          <AlertCircle size={18}/><span>Không tải được thông tin bếp: {kitchen.error instanceof Error?kitchen.error.message:"Lỗi kết nối"}</span>
        </div>:kitchen.data?<div className="school-dashboard-kitchen-body">
          <div className="school-dashboard-kitchen-identity">
            <span className="school-dashboard-kitchen-identity-icon"><ChefHat size={22}/></span>
            <div><strong>{kitchen.data.kitchen.name}</strong><span>{kitchen.data.providerType==="CENTRAL"?"Bếp trung tâm":"Bếp tại trường"}</span></div>
            <span className="school-dashboard-kitchen-linked"><CheckCircle2 size={14}/> Đã liên kết</span>
          </div>
          <dl className="school-dashboard-kitchen-facts">
            <div><dt>Địa chỉ</dt><dd>{kitchen.data.kitchen.address||"Chưa cập nhật"}</dd></div>
            <div><dt>Người phụ trách</dt><dd>{kitchen.data.kitchen.contactName||"Chưa cập nhật"}</dd></div>
            <div><dt>Số điện thoại</dt><dd>{kitchen.data.kitchen.phone?
              <a href={"tel:"+kitchen.data.kitchen.phone}><Phone size={14}/>{kitchen.data.kitchen.phone}</a>:"Chưa cập nhật"}</dd></div>
            <div><dt>Phường quản lý</dt><dd>{kitchen.data.kitchen.ward?.name||"Theo hồ sơ trường"}</dd></div>
          </dl>
        </div>:<div className="school-dashboard-empty">
          <ChefHat size={30}/><strong>Chưa có bếp được ghi nhận</strong>
          <p>Kiểm tra việc liên kết bếp tại trường hoặc phân công bếp trung tâm.</p>
        </div>}
      </section>
    </div>
    <p className="school-dashboard-footnote"><AlertCircle size={15}/> Chỉ số được tổng hợp từ API theo phạm vi trường đang đăng nhập. Trường hợp thiếu dữ liệu sẽ hiển thị rõ, không tự suy luận kết quả an toàn thực phẩm.</p>
  </div>;
}
