import readyServingDemo from "./assets/ready-service-demo.jpg";
import breakfastDemo from "./assets/dishes/porridge.svg";
import snackDemo from "./assets/dishes/fruit.svg";
import { lazy, Suspense, useEffect, useRef, useState } from "react";
import type { ReactNode } from "react";
import {
  BrowserRouter,
  Navigate,
  NavLink,
  useLocation,
  useNavigate,
} from "react-router-dom";
import {
  QueryClient,
  QueryClientProvider,
  useQuery,
  useQueryClient,
} from "@tanstack/react-query";
import {
  Activity,
  AlertCircle,
  Apple,
  ArrowRight,
  Bell,
  BookOpen,
  Building2,
  CalendarDays,
  CheckCheck,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  ClipboardCheck,
  Clock3,
  Coffee,
  CookingPot,
  FileCheck2,
  FileSearch,
  Heart,
  House,
  Leaf,
  LogIn,
  Menu,
  PanelLeftClose,
  PanelLeftOpen,
  MessageCircle,
  MessageSquareText,
  Moon,
  QrCode,
  School as SchoolIcon,
  Search,
  ShieldCheck,
  Scale,
  Sprout,
  Sun,
  Users,
  Utensils,
  Warehouse,
  X,
} from "lucide-react";
import type { LucideIcon } from "lucide-react";
import { demoData, demo, demoMealViewer, schools as demoSchools } from "./lib/data";
import type { DayData, PublicInspection, School } from "./lib/data";
import { centralKitchenRouteAccess, useUI } from "./lib/store";
import { getManagedSchools, getMySchoolOverview, getMyAssignedSchool } from "./lib/usersApi";
import { getStoredUser, getMyChildren } from "./lib/authApi";
import { listMyFeedback } from "./lib/parentFeedbackApi";
import { getParentOverviewDay } from "./lib/parentOverviewApi";
import { getSupplyKitchens } from "./lib/supplyApi";
import { fetchMyKitchenContext } from "./lib/myKitchenApi";
import type { ViewRole } from "./lib/store";
import "./App.css";
import AuthGate, { HeaderAccountMenu } from "./AuthGate";
import { NotificationBell, NotificationsPanel } from "./NotificationsCenter";
import MiniCalculator from "./MiniCalculator";
import UserManagement from "./UserManagement";
import MobileNavigation from "./MobileNavigation";
import Select from "./components/ui/Select";
import ActivityClock from "./components/ActivityClock";
import SchoolAggregateReport from "./SchoolAggregateReport";
import CountUp from "./components/react-bits/CountUp";
import SpotlightCard from "./components/react-bits/SpotlightCard";
import ClickSpark from "./components/react-bits/ClickSpark";
import { MealJourneyPanel, MealJourneyProgress } from "./MealJourney";
import KitchenLegalDocuments from "./KitchenLegalDocuments";
import SupervisionStatusPanel from "./SupervisionStatusPanel";
import PublicInspectionWorkspace from "./PublicInspectionWorkspace";
import SupervisionMealApproval from "./SupervisionMealApproval";
import SupervisionJourneyActions from "./SupervisionJourneyActions";
import SupervisionDateNotice, {todayInVietnam} from "./SupervisionDateNotice";
import { isServerSupervisionScope, readServerSupervision, readSupervisionContext } from "./lib/supervisionApi";
import { SUPERVISION_JOURNEY_EVENT, stagesForSchool, stageNames } from "./lib/supervisionJourney";
import type { SupervisionMealType } from "./lib/supervisionStatus";
import { compactDateLabel, weekDates, weekdayLabel } from "./lib/dates";
import { calculateTransportMinutes } from "./lib/transportMetrics";
import IngredientTraceDialog from "./IngredientTraceDialog";
import type { IngredientPortion } from "./lib/data";
import { BOARDING_MENU_STORAGE_KEY, PARENT_MEAL_CHOICES_KEY, PARENT_MEAL_CHOICES_EVENT } from "./lib/boardingMenu";
import type { BoardingMealType } from "./lib/boardingMenu";
import { portionQrDemo } from "./lib/portionQr";
import "./components/react-bits/integration.css";

const AdminPanel = lazy(() => import("./Admin"));
const CanteenGallery = lazy(() => import("./CanteenGallery"));
const PortionTracePage = lazy(() => import("./PortionTracePage"));
const RealDishQrTracePage = lazy(() => import("./RealDishQrTracePage"));
const BoardingMenuManager = lazy(() => import("./BoardingMenuManager"));
const RealBoardingMenuManager = lazy(() => import("./RealBoardingMenuManager"));
const ParentWeeklyMenu = lazy(() => import("./ParentWeeklyMenu"));
const ParentSupervisionContent = lazy(() => import("./ParentSupervisionContent"));
const KitchenDishCatalog = lazy(() => import("./KitchenDishCatalog"));
const FeedbackForm = lazy(() => import("./FeedbackForm"));
const CentralKitchenManagementPanel = lazy(() => import("./CentralKitchenManagement"));
const KitchenManagementPanel = lazy(() => import("./KitchenManagement"));
const SchoolDashboard = lazy(() => import("./SchoolDashboard"));
const CentralKitchenRoleDashboard = lazy(() => import("./CentralKitchenRoleDashboard"));
const SchoolReceiverWorkspace = lazy(() => import("./SchoolReceiverWorkspace"));
const WardApprovedDishes = lazy(() => import("./WardApprovedDishes"));
const WardSchoolManagement = lazy(() => import("./WardSchoolManagement"));
const UserGuidePage = lazy(() => import("./UserGuidePage"));
const roleLabels: Record<ViewRole, string> = {
  parent: "Phụ huynh",
  school_board: "Ban Giám hiệu",
  central_kitchen: "Bếp trung tâm",
  school_receiver: "Tiếp nhận tại trường",
  meal_service_staff: "Nhân viên ra món",
  school_kitchen: "Bếp tại trường",
  culture_social_office: "Ủy ban phường · Phòng VH–XH",
};
const roleHomeHeadings: Record<Exclude<ViewRole, "parent">, string> = {
  school_board: "Chăm chút bữa ăn, mỗi ngày.",
  central_kitchen: "Từ căn bếp, gửi trọn an tâm.",
  school_receiver: "Tiếp nhận đúng chuyến, đúng trường.",
  meal_service_staff: "Sẵn sàng phục vụ, đúng từng mốc.",
  school_kitchen: "Từ căn bếp, gửi trọn an tâm.",
  culture_social_office: "Một góc nhìn, toàn địa bàn.",
};
const adminNavigation = [
  { path: "/", label: "Tổng quan điều hành", icon: House },
  { path: "/thuc-don", label: "Thực đơn & bữa ăn", icon: Utensils },
  { path: "/giam-sat", label: "Giám sát & an toàn", icon: ShieldCheck },
  {
    path: "/ho-so-phap-ly",
    label: "Hồ sơ pháp lý & điều kiện bếp",
    icon: FileCheck2,
  },
  { path: "/ma-qr-suat-an", label: "QR từng món ăn", icon: QrCode },
  { path: "/quan-ly-kho", label: "Quản lý kho", icon: Warehouse },
  { path: "/nha-cung-cap", label: "Nhà cung cấp", icon: Building2 },
  { path: "/quan-ly-hoc-sinh", label: "Quản lý học sinh", icon: Users },
  { path: "/quan-ly-tai-khoan", label: "Quản lý tài khoản", icon: ShieldCheck },
  { path: "/phan-anh", label: "Phản ánh & góp ý", icon: MessageSquareText },
  { path: "/bao-cao", label: "Báo cáo tổng hợp", icon: CalendarDays },
];
const client = new QueryClient({
  defaultOptions: { queries: { retry: 1, staleTime: 30_000 } },
});
const navigation: { path: string; label: string; icon: LucideIcon }[] = [
  { path: "/", label: "Tổng quan", icon: House },
  { path: "/bua-an", label: "Bữa ăn học đường", icon: Utensils },
  { path: "/giam-sat", label: "Giám sát & an toàn", icon: ShieldCheck },
  {
    path: "/ho-so-phap-ly",
    label: "Hồ sơ pháp lý & điều kiện bếp",
    icon: FileCheck2,
  },
  { path: "/phan-anh", label: "Phản ánh & góp ý", icon: MessageSquareText },
];
const dateLabel = (date: string) =>
  new Date(`${date}T12:00:00`).toLocaleDateString("vi-VN", {
    weekday: "long",
    day: "2-digit",
    month: "long",
    year: "numeric",
  });
// Pick the relevant serving period when the page first opens (Vietnam school timezone).
// User selections remain in React state and are not reset automatically while viewing.
const initialMealForVietnamTime = (): BoardingMealType => {
  const hour = Number(new Intl.DateTimeFormat('en-GB', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', hourCycle: 'h23',
  }).format(new Date()))
  if (hour < 11) return 'BREAKFAST'
  if (hour < 14) return 'LUNCH'
  if (hour < 19) return 'SNACK'
  return 'BREAKFAST'
}
const parentMealOptions: {
  value: BoardingMealType;
  label: string;
  pill: string;
  icon: LucideIcon;
}[] = [
  { value: "BREAKFAST", label: "Ăn sáng", pill: "Bữa sáng", icon: Coffee },
  { value: "LUNCH", label: "Ăn trưa", pill: "Bữa trưa", icon: Utensils },
  { value: "SNACK", label: "Ăn xế", pill: "Bữa xế", icon: Apple },
];
function Badge({
  children,
  amber = false,
}: {
  children: ReactNode;
  amber?: boolean;
}) {
  return (
    <span className={`badge ${amber ? "amber" : ""}`}>
      {amber ? <Clock3 size={12} /> : <CheckCheck size={13} />} {children}
    </span>
  );
}
function Dialog({
  title,
  children,
  close,
}: {
  title: string;
  children: ReactNode;
  close: () => void;
}) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const el = ref.current;
    el?.showModal();
    return () => el?.close();
  }, []);
  return (
    <dialog
      aria-label={title}
      ref={ref}
      onCancel={close}
      onClick={(e) => {
        if (e.target === e.currentTarget) close();
      }}
    >
      <div className="dialog-head">
        <h2>{title}</h2>
        <button className="icon-button" aria-label="Đóng" onClick={close}>
          <X />
        </button>
      </div>
      {children}
    </dialog>
  );
}
function useReducedMotionPreference() {
  const [reduced, setReduced] = useState(
    () =>
      typeof window !== "undefined" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches,
  );
  useEffect(() => {
    const query = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setReduced(query.matches);
    query.addEventListener("change", update);
    return () => query.removeEventListener("change", update);
  }, []);
  return reduced;
}
type MealDayModal = "date" | "photo" | "meal";
/** Chi tiết bữa trưa trong ngày; dùng chung cho phụ huynh (bản công khai) và Phòng VH–XH (chỉ xem, cùng dữ liệu công khai). */
/** Bảng định lượng dùng đúng dữ liệu thực đơn của BGH (không tạo bộ dữ liệu DEMO riêng). */
function MealPortionSummary({ data }: { data: DayData }) {
  const [activeIngredient, setActiveIngredient] =
    useState<{ ingredient: IngredientPortion; dishName: string } | null>(null);
  const number = (value: number) =>
    value.toLocaleString("vi-VN", { maximumFractionDigits: 2 });
  const quantity = (amount: number, unit: "g" | "ml") => {
    if (amount >= 1000)
      return `${number(amount / 1000)} ${unit === "g" ? "kg" : "lít"}`;
    return `${number(amount)} ${unit}`;
  };

  return (
    <section
      className="meal-portion-panel"
      aria-label="Định lượng nguyên liệu theo thực đơn hôm nay"
    >
      <div className="meal-portion-heading">
        <div className="meal-portion-heading-text">
          <span className="meal-portion-symbol">
            <Scale size={17} />
          </span>
          <div>
            <span className="section-kicker">ĐỊNH LƯỢNG KHẨU PHẦN</span>
            <h3>Nguyên liệu cho bữa ăn hôm nay</h3>
          </div>
        </div>
        
      </div>
      {data.dishDetails.length === 0 ? (
        <p className="meal-portion-empty">
          Chưa có thực đơn để hiển thị định lượng.
        </p>
      ) : (
        <div className="meal-portion-dishes">
          {data.dishDetails.map((dish, index) => {
            const servings = dish.expectedServings ?? data.servings;
            return (
              <article
                className="meal-portion-dish"
                key={`${index}-${dish.name}`}
              >
                <div className="meal-portion-dish-head">
                  <strong>{dish.name}</strong>
                  <div className="meal-portion-metrics">
                    <span>
                      {dish.servingWeightGrams == null
                        ? "Chưa có khối lượng món"
                        : `${number(dish.servingWeightGrams)} g/suất`}
                    </span>
                    <span>{number(servings)} suất dự kiến</span>
                  </div>
                </div>
                {dish.ingredients.length ? (
                  <div className="meal-portion-table-wrap">
                    <table className="meal-portion-table">
                      <thead>
                        <tr>
                          <th scope="col">Nguyên liệu</th>
                          <th scope="col">1 suất</th>
                          <th scope="col">Tổng dự kiến</th>
                        </tr>
                      </thead>
                      <tbody>
                        {dish.ingredients.map((ingredient, itemIndex) => (
                          <tr key={`${ingredient.name}-${itemIndex}`}>
                            <th scope="row">
                              <button
                                type="button"
                                className="meal-portion-ingredient-button"
                                onClick={() => setActiveIngredient({ ingredient, dishName: dish.name })}
                                title={`Xem nguồn gốc ${ingredient.name}`}
                              >
                                <FileSearch size={14} />
                                {ingredient.name}
                                <ChevronRight size={13} />
                              </button>
                            </th>
                            <td>
                              {quantity(ingredient.amount, ingredient.unit)}
                            </td>
                            <td>
                              {quantity(
                                ingredient.amount * servings,
                                ingredient.unit,
                              )}
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                ) : (
                  <p className="meal-portion-empty">
                    Chưa có định lượng nguyên liệu cho món này.
                  </p>
                )}
              </article>
            );
          })}
        </div>
      )}
      {activeIngredient && (
        <IngredientTraceDialog
          dishName={activeIngredient.dishName}
          record={{
            name: activeIngredient.ingredient.name,
            inventoryItemId: activeIngredient.ingredient.inventoryItemId,
            amountPerServing: activeIngredient.ingredient.amount,
            unit: activeIngredient.ingredient.unit,
            supplier: activeIngredient.ingredient.supplier ?? "",
            lotCode: activeIngredient.ingredient.lotCode ?? "",
            origin: activeIngredient.ingredient.origin ?? "",
          }}
          onClose={() => setActiveIngredient(null)}
        />
      )}
      <p className="meal-portion-disclaimer">
        Số liệu theo kế hoạch, chưa xác minh. Tổng lượng = định lượng mỗi suất ×
        số suất dự kiến của từng món; khối lượng món sau chế biến có thể khác
        tổng nguyên liệu đầu vào.
      </p>
    </section>
  );
}

function MealDayDetail({
  school,
  date,
  data,
  mealType,
  weekView,
  journeyPath,
  onOpen,
  onNavigate,
  onMealTypeChange,
}: {
  school: School;
  date: string;
  data: DayData;
  mealType: BoardingMealType;
  weekView: boolean;
  journeyPath: string;
  onOpen: (modal: MealDayModal) => void;
  onNavigate: (path: string) => void;
  onMealTypeChange: (mealType: BoardingMealType) => void;
}) {
  const mealOption =
    parentMealOptions.find((option) => option.value === mealType) ??
    parentMealOptions[1]!;
  const readyEvent = data.events.find((event) => event.status === "READY");
  const readyPhoto = readyEvent?.confirmed ? readyEvent.photos[0] : undefined;
  const realParent = getStoredUser()?.role === "PARENT";
  useEffect(() => {
    if (!demo || isServerSupervisionScope({schoolId:school.id,serviceDate:date,mealType}) || school.mode !== "CENTRAL_KITCHEN" || !data.dishes.length) return;
    try {
      portionQrDemo.seedPublishedDemo({
        scope: portionQrDemo.scopeForSchool({
          schoolId: school.id,
          serviceDate: date,
          mealType,
        }),
        schoolName: school.name,
        kitchenName: data.kitchen,
        dishNames: data.dishes,
      });
    } catch {
      // Card giữ empty state nếu trình duyệt không cho phép lưu dữ liệu DEMO.
    }
  }, [school, date, data, mealType]);
  return (
    <div className="content-grid" id="selected-day-detail">
      <section className="card meal-card">
        <div className="card-header">
          <div>
            <div className="section-kicker">CHĂM CHÚT TỪNG BỮA ĂN</div>
            <h2>
              {weekView
                ? `Chi tiết ${weekdayLabel(date)}, ${compactDateLabel(date)}`
                : "Thực đơn hôm nay"}{" "}
              <span className="meal-pill">{mealOption.pill}</span>
            </h2>
          </div>
          <button
            className="text-button"
            onClick={() => (weekView ? onOpen("date") : onNavigate("/bua-an"))}
          >
            {weekView ? "Chọn ngày" : "Xem thực đơn tuần"}{" "}
            <ChevronRight size={15} />
          </button>
        </div>
        <div
          className="meal-session-switch"
          role="group"
          aria-label="Chọn bữa ăn trong ngày"
        >
          {parentMealOptions.map((option) => {
            const Icon = option.icon;
            const selected = option.value === mealType;
            return (
              <button
                type="button"
                key={option.value}
                className={selected ? "selected" : ""}
                aria-pressed={selected}
                onClick={() => onMealTypeChange(option.value)}
              >
                <Icon size={17} />
                <span>{option.label}</span>
                <small>{selected ? "Đang xem" : "Xem thực đơn"}</small>
              </button>
            );
          })}
        </div>
        <button
          className="meal-photo"
          aria-label={
            readyPhoto
              ? "Xem ảnh thực tế khi sẵn sàng phục vụ"
              : realParent ? "Chưa có ảnh thực tế được xác nhận" : "Xem ảnh minh họa bữa ăn"
          }
          onClick={() => { if (!realParent || readyPhoto) onOpen("photo"); }}
          disabled={realParent && !readyPhoto}
        >
          {realParent && !readyPhoto ? (
            <span className="meal-photo-real-empty">
              <Utensils size={34} aria-hidden="true"/>
              <strong>Chưa có ảnh bữa ăn được xác nhận</strong>
            </span>
          ) : (
            <img
              src={readyPhoto ?? data.photo}
              onError={event => {
                if (!realParent) event.currentTarget.src = readyServingDemo;
              }}
              alt={readyPhoto ? "Ảnh mốc Sẵn sàng phục vụ đã công khai" : "Ảnh minh họa bữa ăn"}
            />
          )}
          <span className={`photo-demo ${readyPhoto ? "actual" : ""}`}>
            <span />
            {readyPhoto
              ? `Ảnh thực tế khi sẵn sàng · ${readyEvent?.time}`
              : realParent ? "Chưa có ảnh thực tế được xác nhận" : "Ảnh minh họa · Chưa có ảnh xác minh"}
          </span>
          <span className="photo-tag">
            <Utensils size={13} />{" "}
            {readyPhoto ? "Sẵn sàng phục vụ" : `${mealOption.pill} dự kiến`}
          </span>
        </button>
        <div className="meal-body">
          <div className="meal-summary">
            <div>
              <span className="muted small-text">{realParent ? "THỰC ĐƠN ĐÃ DUYỆT" : "THỰC ĐƠN DỰ KIẾN"}</span>
              <h3>
                {data.dishDetails.length
                  ? "Ngon miệng, trọn yêu thương"
                  : "Thực đơn chưa cập nhật"}
              </h3>
            </div>
            <Badge amber>
              {realParent
                ? readyEvent?.confirmed ? "Đã xác nhận" : data.dishDetails.length ? "Đã duyệt" : "Chưa cập nhật"
                : mealType === "LUNCH" ? readyEvent?.confirmed ? "Đã xác nhận" : "Đã báo cáo" : "Kế hoạch"}
            </Badge>
          </div>
          <div className="dish-list" aria-label="Danh sách món ăn trong thực đơn">
            {data.dishDetails.length === 0 && (
              <p className="empty-menu-note">
                {realParent ? "Chưa có thực đơn được duyệt" : "Ban Giám hiệu chưa lên thực đơn"} cho {mealOption.pill.toLocaleLowerCase("vi-VN")} ngày này.
              </p>
            )}
            {data.dishDetails.map((dish, i) => (
              <div className="dish-list-item" key={`${dish.name}-${i}`}>
                <span className={`dish-dot dish-${i % 5}`} aria-hidden="true" />
                <span className="dish-list-copy">
                  <strong>{dish.name}</strong>
                  <small>{dish.servingWeightGrams !== null
                    ? `${dish.servingWeightGrams.toLocaleString("vi-VN")} g/suất`
                    : "Chưa cập nhật định lượng"}</small>
                </span>
              </div>
            ))}
          </div>
          <div className="meal-meta">
            <span>
              <Clock3 size={15} />
              Số suất dự kiến{" "}
              <strong>{realParent && !data.dishes.length ? "—" : data.servings.toLocaleString("vi-VN")}</strong>
            </span>
            <span>
              <CookingPot size={15} />
              {school.mode === "CENTRAL_KITCHEN"
                ? "Bếp trung tâm"
                : "Nấu tại trường"}
            </span>
          </div>
          <div className="meal-footer">
            <span>
              <ShieldCheck size={16} />
              Định lượng & dinh dưỡng ước tính
            </span>
            <button className="text-button" onClick={() => onOpen("meal")}>
              Xem thành phần <ArrowRight size={15} />
            </button>
          </div>
          <MealPortionSummary data={data} />
        </div>
      </section>
      <section className="card journey-card">
        <div className="card-header">
          <div>
            <div className="section-kicker">MINH BẠCH TỪ BẾP ĐẾN TRƯỜNG</div>
            <h2>Hành trình {mealOption.pill.toLocaleLowerCase("vi-VN")}</h2>
          </div>
          <span className="round-icon">
            <Activity size={19} />
          </span>
        </div>
        <MealJourneyProgress
          data={data}
          mealType={mealType}
          mode={school.mode}
          schoolId={school.id}
          serviceDate={date}
          onReadyPhotoClick={() => {
            onOpen("photo");
          }}
        />
        <button className="wide-link" onClick={() => onNavigate(journeyPath)}>
          Xem toàn bộ nhật ký <ArrowRight size={16} />
        </button>
      </section>
    </div>
  );
}
function PublicInspectionCard({
  inspection,
  mealType,
}: {
  inspection: PublicInspection | null;
  mealType: SupervisionMealType;
}) {
  const mealLabel = mealType === "BREAKFAST" ? "bữa sáng" : mealType === "LUNCH" ? "bữa trưa" : "bữa xế";
  const shortDate = (value: string) =>
    new Date(`${value}T12:00:00`).toLocaleDateString("vi-VN", {
      day: "2-digit",
      month: "2-digit",
      year: "numeric",
    });
  if (!inspection)
    return (
      <section className="card detail-section public-inspection-card">
        <div className="card-header">
          <div>
            <div className="section-kicker">KẾT QUẢ CÓ THẨM QUYỀN</div>
            <h2>Kiểm tra công khai · {mealLabel}</h2>
          </div>
          <ShieldCheck />
        </div>
        <div className="empty-state">
          <FileCheck2 size={38} />
          <h3>Chưa có kết quả kiểm tra công khai riêng cho {mealLabel}</h3>
          <p>
            Nhật ký vận hành do đơn vị báo cáo không thay thế kết quả kiểm tra
            của cơ quan có thẩm quyền.
          </p>
        </div>
        <div className="privacy">
          <CircleHelp size={20} />
          <p>
            Không dùng biên bản của bữa ăn khác để xác nhận cho {mealLabel}. Hồ sơ
            kiểm thực ba bước và lưu mẫu phải gắn với đúng bữa ăn.
          </p>
        </div>
      </section>
    );
  return (
    <section
      className="card detail-section public-inspection-card"
      aria-label="Hồ sơ kiểm tra công khai"
    >
      <div className="card-header">
        <div>
          <div className="section-kicker">KẾT QUẢ CÓ THẨM QUYỀN</div>
          <h2>Kiểm tra công khai · {mealLabel}</h2>
        </div>
        <ShieldCheck />
      </div>
      <article className="inspection-record">
        <div className="inspection-record-top">
          
          <span className="inspection-published">
            <CheckCircle2 size={14} />
            Đã chốt · Đã công khai
          </span>
        </div>
        <h3>{inspection.title}</h3>
        <span className={`inspection-outcome ${inspection.outcome}`}>
          {inspection.outcome === "follow_up_required" ? (
            <AlertCircle size={13} />
          ) : (
            <CheckCircle2 size={13} />
          )}{" "}
          {inspection.outcome === "follow_up_required"
            ? "Đang theo dõi khắc phục"
            : "Không có nội dung cần theo dõi thêm"}
        </span>
        <p className="inspection-summary">{inspection.summary}</p>
        <div className="inspection-facts">
          <div>
            <CalendarDays size={17} />
            <span>
              <small>Ngày kiểm tra</small>
              <strong>{shortDate(inspection.inspectedAt)}</strong>
            </span>
          </div>
          <div>
            <ClipboardCheck size={17} />
            <span>
              <small>Nội dung cần theo dõi</small>
              <strong>
                {inspection.findingCount
                  .toLocaleString("vi-VN")
                  .padStart(2, "0")}{" "}
                nội dung
              </strong>
            </span>
          </div>
        </div>
        <div className="inspection-authority">
          <ShieldCheck size={19} />
          <span>
            <small>Đơn vị thực hiện</small>
            <strong>{inspection.authority}</strong>
          </span>
        </div>
        <div className="inspection-scope">
          <small>Phạm vi công khai</small>
          <p>{inspection.scope}</p>
        </div>
        <footer className="inspection-record-footer">
          <span>{inspection.recordNumber}</span>
          <span>
            Công khai{" "}
            {new Date(inspection.publishedAt).toLocaleString("vi-VN", {
              hour: "2-digit",
              minute: "2-digit",
              day: "2-digit",
              month: "2-digit",
              year: "numeric",
            })}
          </span>
        </footer>
      </article>
      <div className="privacy">
        <CircleHelp size={20} />
        <p>
          Thông tin tham khảo, không phải biên bản kiểm tra chính thức. Kết quả chỉ phản
          ánh phạm vi và thời điểm kiểm tra được nêu, không tự động chứng minh
          an toàn cho từng suất ăn.
        </p>
      </div>
    </section>
  );
}
/** Cùng một bản giám sát công khai cho đúng năm vai trò, không tách dữ liệu theo role. */
function SupervisionMealContent({
  school,
  date,
  data,
  mealType,
  role,
}: {
  school: School;
  date: string;
  data: DayData;
  role: ViewRole;
  mealType: SupervisionMealType;
}) {
  useEffect(() => {
    if (!demo || school.mode !== "CENTRAL_KITCHEN" || !data.dishes.length) return;
    try {
      const scope = portionQrDemo.scopeForSchool({
        schoolId: school.id,
        serviceDate: date,
        mealType,
      });
      portionQrDemo.seedPublishedDemo({
        scope,
        schoolName: school.name,
        kitchenName: data.kitchen,
        dishNames: data.dishes,
      });
    } catch {
      // Empty state vẫn được giữ nếu trình duyệt không cho phép lưu DEMO.
    }
  }, [school, date, data, mealType]);
  const [photoPreview, setPhotoPreview] = useState<{
    url: string;
    title: string;
    description: string;
  } | null>(null);
  const scope = {schoolId:school.id,serviceDate:date,mealType};
  const serverMode = isServerSupervisionScope(scope);
  const contextQuery = useQuery({queryKey:['supervision-context',school.id,date,mealType],queryFn:()=>readSupervisionContext(scope),enabled:serverMode});
  const serverQuery = useQuery({queryKey:['supervision-server',school.id,date,mealType],queryFn:()=>readServerSupervision(scope),enabled:serverMode});
  const effectiveSchool:School = serverMode ? {...school,mode:contextQuery.data?.kitchen?.type === 'CENTRAL' ? 'CENTRAL_KITCHEN' : 'ON_SITE'} : school;
  const realEvents = Object.entries(serverQuery.data?.stages ?? {}).map(([status,item])=>({
    status,label:stageNames[status as keyof typeof stageNames] ?? status,time:item.time??'',actor:item.actorRole==='SCHOOL_ADMIN'?'BGH':'Bếp',confirmed:!!item.confirmed,
    photos:item.photos??[],hasReportedPhotos:(item.photos?.length??0)>0,
  }));
  // Thời gian thực từ giờ xuất bếp và giờ tiếp nhận của đúng trường/ngày/bữa.
  // Không lấy thời điểm Ra món hay Sẵn sàng phục vụ để tính vận chuyển.
  const transportDurationMinutes = serverMode && effectiveSchool.mode === 'CENTRAL_KITCHEN'
    ? calculateTransportMinutes(
        date,
        serverQuery.data?.stages.DISPATCHED?.dispatch?.dispatchTime,
        serverQuery.data?.stages.ARRIVED?.arrival?.arrivalTime,
        serverQuery.data?.stages.DISPATCHED?.confirmed,
        serverQuery.data?.stages.ARRIVED?.confirmed,
      )
    : null;
  const effectiveData:DayData = serverMode ? {
    ...data,servings:contextQuery.data?.menu?.servings??0,
    dishes:(contextQuery.data?.menu?.offeredDishes??contextQuery.data?.menu?.dishes)?.map(item=>item.name)??[],
    dishDetails:[],events:realEvents,kitchen:contextQuery.data?.kitchen?.name??'Chưa phân công bếp',
    photo:'',publicInspection:null,suppliers:0,transportDistanceKm:contextQuery.data?.transportDistanceKm??null,transportDurationMinutes,mealUseByAt:null,
  } : data;
  const visibleStages = stagesForSchool(effectiveSchool.mode, role);
  const visibleEvents = effectiveData.events.filter(event => visibleStages.some(stage => stage === event.status));
  const readyEvent = effectiveData.events.find((event) => event.status === "READY");
  const publishedPhoto = readyEvent?.confirmed ? readyEvent.photos[0] : undefined;
  const placeholderPhoto = mealType === "BREAKFAST" ? breakfastDemo : mealType === "SNACK" ? snackDemo : readyServingDemo;
  const mealLabel = mealType === "BREAKFAST" ? "bữa sáng" : mealType === "LUNCH" ? "bữa trưa" : "bữa xế";
  return (
    <>
      {serverMode && (contextQuery.isLoading || serverQuery.isLoading) && <p className="muted" role="status">Đang tải thực đơn, kho và nhật ký từ hệ thống…</p>}
      {serverMode && (contextQuery.isError || serverQuery.isError) && <p className="error" role="alert">Không đọc được dữ liệu giám sát từ máy chủ. Vui lòng thử lại.</p>}
      <section className="supervision-meal-overview" aria-label={`Tổng quan giám sát ${mealLabel}`}>
        <div><small>{serverMode&&contextQuery.data?.menu?.locked?'Suất đã chốt':'Suất dự kiến'} · {mealLabel}</small><strong>{effectiveData.servings.toLocaleString("vi-VN")}</strong></div>
        <div><small>Món trong thực đơn</small><strong>{effectiveData.dishes.length.toLocaleString("vi-VN")}</strong></div>
        <div><small>Mốc vận hành xác nhận</small><strong>{visibleEvents.filter(event => event.confirmed).length}/{visibleEvents.length}</strong></div>
        <div><small>Hồ sơ kiểm tra công khai</small><strong>{effectiveData.publicInspection ? "Có hồ sơ tham khảo" : "Chưa có hồ sơ theo bữa"}</strong></div>
      </section>
      <SupervisionStatusPanel school={effectiveSchool} date={date} mealType={mealType} role={role} />
      <SupervisionJourneyActions school={effectiveSchool} date={date} mealType={mealType} data={effectiveData} role={role} />
      <SupervisionMealApproval school={effectiveSchool} date={date} mealType={mealType} role={role} />
      <div className="content-grid">
        <MealJourneyPanel
          school={effectiveSchool}
          serviceDate={date}
          mealType={mealType}
          data={effectiveData}
          role={role}
          onReadyPhotoClick={() =>
            setPhotoPreview({
              url: publishedPhoto ?? placeholderPhoto,
              title: `Ảnh bước Sẵn sàng phục vụ · ${mealLabel}`,
              description: publishedPhoto
                ? "Ảnh đã được ghi nhận và công khai."
                : "Ảnh minh họa; chưa có ảnh thực tế được duyệt công khai.",
            })
          }
        />
        {serverMode ? <PublicInspectionWorkspace scope={scope} /> : <PublicInspectionCard inspection={effectiveData.publicInspection} mealType={mealType} />}
      </div>
      {photoPreview && (
        <Dialog title={photoPreview.title} close={() => setPhotoPreview(null)}>
          <img
            className="full-photo"
            src={photoPreview.url}
            alt={photoPreview.title}
          />
          <p className="demo-note">{photoPreview.description}</p>
        </Dialog>
      )}
    </>
  );
}
/** Empty authenticated day: server-backed supervision loads the actual meal and events.
 * This placeholder deliberately has no demo dishes, photos or stage history. */
function emptyRealSupervisionDay(serviceDate: string, mealType: SupervisionMealType): DayData {
  return {serviceDate,mealType,servings:0,suppliers:0,dishes:[],dishDetails:[],events:[],kitchen:'',
    photo:'',updatedAt:'',transportDistanceKm:null,transportDurationMinutes:null,publicInspection:null,mealUseByAt:null};
}
/** Phạm vi dữ liệu luôn là (trường, ngày, bữa), không phụ thuộc vai trò. */
function SupervisionSection({
  school, date, data, dailyMenu, dailyMenuLoading, dailyMenuError, mealType, role, onMealTypeChange, loading, error, onRetry,
}: {
  school: School;
  date: string;
  data?: DayData;
  dailyMenu?: readonly DayData[];
  dailyMenuLoading?: boolean;
  dailyMenuError?: boolean;
  role: ViewRole;
  mealType: SupervisionMealType;
  onMealTypeChange: (value: SupervisionMealType) => void;
  loading?: boolean;
  error?: boolean;
  onRetry?: () => void;
}) {
  const mealLabel = mealType === "BREAKFAST" ? "bữa sáng" : mealType === "LUNCH" ? "bữa trưa" : "bữa xế";
  return (
    <div className="supervision-stack">
      <section className="supervision-meal-context" aria-labelledby="supervision-meal-title">
        <div>
          <span className="section-kicker">GIÁM SÁT AN TOÀN THEO TỪNG BỮA</span>
          <h2 id="supervision-meal-title">Giám sát & an toàn · {mealLabel}</h2>
          <p><strong>Ngày phục vụ: {new Date(date+'T12:00:00').toLocaleDateString('vi-VN')}</strong> · Nhật ký, ảnh đã duyệt, QR món ăn và hồ sơ kiểm tra riêng cho mỗi bữa.</p>
        </div>
        <div className="supervision-meal-selector">
          <span className="supervision-meal-selector-label">CHỌN BỮA TRONG NGÀY</span>
          <div className="supervision-meal-switch" role="group" aria-label="Chọn bữa cần giám sát">
            {parentMealOptions.map(option => {
              const Icon = option.icon;
              const meal = dailyMenu?.find(item => item.mealType === option.value);
              const dishNames = meal?.dishes.join(", ");
              const summary = dailyMenuError
                ? "Chưa tải được thực đơn"
                : isServerSupervisionScope({schoolId:school.id,serviceDate:date,mealType:option.value})
                  ? getStoredUser()?.role === 'PARENT' ? 'Xem dữ liệu giám sát công khai' : "Xem thực đơn được duyệt"
                  : dailyMenuLoading || !dailyMenu
                    ? "Đang tải thực đơn…"
                    : dishNames || "Chưa cập nhật món";
              return (
                <button
                  type="button"
                  key={option.value}
                  className={mealType === option.value ? "selected" : ""}
                  aria-pressed={mealType === option.value}
                  aria-label={`Chọn giám sát ${option.pill.toLocaleLowerCase("vi-VN")}`}
                  onClick={() => onMealTypeChange(option.value)}
                >
                  <span className="supervision-meal-switch-title"><Icon size={18}/><strong>{option.pill}</strong></span>
                  <small title={summary}>{summary}</small>
                  {mealType === option.value && <span className="supervision-meal-selected-indicator">Đang giám sát</span>}
                </button>
              );
            })}
          </div>
        </div>
      </section>
      <SupervisionDateNotice date={date} serverMode={isServerSupervisionScope({schoolId:school.id,serviceDate:date,mealType})}/>
      {getStoredUser()?.role === 'PARENT' ? (
        <Suspense fallback={<div className="loading-grid" role="status" aria-label="Đang tải giám sát công khai"><div className="skeleton"/></div>}>
          <ParentSupervisionContent school={school} date={date} mealType={mealType}/>
        </Suspense>
      ) : error ? (
        <div className="error-panel" role="alert"><strong>Chưa tải được giám sát {mealLabel}</strong><p>Không sử dụng dữ liệu của bữa khác để thay thế.</p><button type="button" className="outline" onClick={onRetry}>Thử lại</button></div>
      ) : loading || !data ? (
        <div className="loading-grid" role="status" aria-label={`Đang tải giám sát ${mealLabel}`}><div className="skeleton"/><div className="skeleton"/></div>
      ) : data.mealType !== mealType || data.serviceDate !== date ? (
        <div className="loading-grid" role="status" aria-label={`Đang đồng bộ dữ liệu ${mealLabel}`}><div className="skeleton"/></div>
      ) : (
        <SupervisionMealContent key={`${school.id}-${date}-${mealType}`} school={school} date={date} data={data} mealType={mealType} role={role}/>
      )}
    </div>
  );
}
function Login({ close }: { close: () => void }) {
  const setRole = useUI((s) => s.setRole);
  const navigate = useNavigate();
  const cache = useQueryClient();
  // Chỉ ba vai trò hiển thị được phép đăng nhập/chuyển không gian trong DEMO.
  const options: {
    role: ViewRole;
    name: string;
    description: string;
    icon: LucideIcon;
  }[] = [
    {
      role: "parent",
      name: "Phụ huynh",
      description: "Theo dõi thực đơn và giám sát bữa ăn công khai",
      icon: Users,
    },
    {
      role: "school_board",
      name: "Ban Giám hiệu",
      description: "Lập thực đơn, giám sát và theo dõi nhà trường",
      icon: SchoolIcon,
    },
    {
      role: "culture_social_office",
      name: "Ủy ban phường · Phòng VH–XH",
      description:
        "Giám sát liên thông trường, bếp, nhà cung cấp và hồ sơ toàn địa bàn · Chỉ đọc",
      icon: ShieldCheck,
    },
    {
      role: "central_kitchen",
      name: "Bếp trung tâm",
      description: "Theo dõi thực đơn, tiến trình chế biến và giám sát chung",
      icon: CookingPot,
    },
    {
      role: "school_kitchen",
      name: "Bếp tại trường",
      description: "Xem thực đơn và nhật ký giám sát theo trường",
      icon: Utensils,
    },
  ];
  return (
    <Dialog title="Khám phá không gian làm việc" close={close}>
      <p className="muted">
        Chọn một trong năm vai trò để trải nghiệm giao diện. Đây là bản frontend
        minh họa, không xác thực tài khoản thật.
      </p>
      <div className="role-options">
        {options.map((item) => (
          <button
            key={item.role}
            aria-label={
              item.role === "culture_social_office"
                ? "Phòng Văn hóa – Xã hội"
                : item.name
            }
            onClick={() => {
              void cache.invalidateQueries();
              // Mặc định mở đúng trường mà bếp được phân công, để lịch và
              // danh sách món đã duyệt không rỗng khi chuyển không gian DEMO.
              const currentSchool = useUI.getState().schoolId;
              if (item.role === "central_kitchen") {
                useUI.getState().setSchool("an-phu");
              } else if (item.role === "school_kitchen" && !demoSchools.some(
                candidate => candidate.id === currentSchool && candidate.mode === "ON_SITE"
              )) {
                useUI.getState().setSchool("binh-an");
              }
              setRole(item.role);
              navigate("/");
              close();
            }}
          >
            <span>
              <item.icon size={23} />
            </span>
            <div>
              <strong>{item.name}</strong>
              <small>{item.description}</small>
            </div>
            <ChevronRight size={18} />
          </button>
        ))}
      </div>

    </Dialog>
  );
}
function Shell() {
  const { schoolId, date, role, kitchenRole, setSchool, setDate } = useUI();
  const location = useLocation();
  const navigate = useNavigate();
  const reducedMotion = useReducedMotionPreference();
  const [drawer, setDrawer] = useState(false);
  const [sidebarPinned, setSidebarPinned] = useState(() => {
    try { return localStorage.getItem("cantinso-sidebar-pinned") === "true"; }
    catch { return false; }
  });
  useEffect(() => {
    try { localStorage.setItem("cantinso-sidebar-pinned", String(sidebarPinned)); }
    catch { /* Storage may be unavailable in private browsing. */ }
  }, [sidebarPinned]);
  useEffect(() => {
    const toggleShortcut = (event: KeyboardEvent) => {
      if (event.ctrlKey && event.shiftKey && !event.altKey && event.code === "KeyS") {
        event.preventDefault();
        setSidebarPinned(value => !value);
      }
    };
    window.addEventListener("keydown", toggleShortcut);
    return () => window.removeEventListener("keydown", toggleShortcut);
  }, []);
  const [modal, setModal] = useState<string | null>(null);
  const [dark, setDark] = useState(() => {
    try {
      const saved = localStorage.getItem("cantinso-theme");
      return saved === "dark" ? true : saved === "light" ? false :
        window.matchMedia("(prefers-color-scheme: dark)").matches;
    } catch { return false; }
  });
  const [search, setSearch] = useState("");
  const [parentMealType, setParentMealType] =
    useState<BoardingMealType>(initialMealForVietnamTime);
  const [supervisionMealType, setSupervisionMealType] =
    useState<SupervisionMealType>(initialMealForVietnamTime);
  const pendingDetailScroll = useRef(false);
  const queryClient = useQueryClient();
  useEffect(() => {
    const refresh = () => {
      void queryClient.invalidateQueries({ queryKey: ["day"] });
      void queryClient.invalidateQueries({ queryKey: ["week"] });
      void queryClient.invalidateQueries({ queryKey: ["parent-meal-day"] });
      void queryClient.invalidateQueries({ queryKey: ["supervision-meal-day"] });
      void queryClient.invalidateQueries({ queryKey: ["supervision-daily-menu"] });
    };
    const onStorage = (event: StorageEvent) => {
      if (
        !event.key ||
        event.key === BOARDING_MENU_STORAGE_KEY ||
        event.key === PARENT_MEAL_CHOICES_KEY ||
        event.key === "demo-boarding-menu-v2" ||
        event.key === "demo-boarding-menu-v1" ||
        event.key === "demo-admin-meals"
      )
        refresh();
    };
    window.addEventListener("storage", onStorage);
    window.addEventListener("demo-boarding-menu-updated", refresh);
    window.addEventListener(PARENT_MEAL_CHOICES_EVENT, refresh);
    window.addEventListener(SUPERVISION_JOURNEY_EVENT, refresh);
    return () => {
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("demo-boarding-menu-updated", refresh);
      window.removeEventListener(PARENT_MEAL_CHOICES_EVENT, refresh);
      window.removeEventListener(SUPERVISION_JOURNEY_EVENT, refresh);
    };
  }, [queryClient]);
  const week = weekDates(date);
  const isWardWorkspace = role === "culture_social_office";
  const storedUser = getStoredUser();
  const isAuthenticatedWorkspace = !!storedUser;
  // The bundled demo starts on 17/10/2026; real accounts must not inherit that historical date.
  useEffect(() => {
    if (isAuthenticatedWorkspace && date === "2026-10-17") {
      setDate(todayInVietnam());
    }
  }, [isAuthenticatedWorkspace, date, setDate]);
  const isRealParent = storedUser?.role === "PARENT";
  const isSuperAdminAccount = storedUser?.role === "SUPER_ADMIN";
  const isRealSchoolAdmin = storedUser?.role === "SCHOOL_ADMIN";
  const schoolWarehouseQuery=useQuery({queryKey:["school-owned-warehouse"],queryFn:getSupplyKitchens,enabled:isRealSchoolAdmin});
  const schoolHasOwnKitchen=!!schoolWarehouseQuery.data?.some(k=>k.type==="SCHOOL");
  const isRealCentralKitchen = storedUser?.role === "CENTRAL_KITCHEN" && !!storedUser?.kitchenId;
  const isRealOnSiteKitchen = storedUser?.role === "SCHOOL_KITCHEN" && !!storedUser?.kitchenId;
  const isRealKitchenAccount = (storedUser?.role === "CENTRAL_KITCHEN" || storedUser?.role === "SCHOOL_KITCHEN") && !!storedUser?.kitchenId;
  const realKitchenQuery = useQuery({ queryKey: ["my-kitchen-context"], queryFn: fetchMyKitchenContext, enabled: isRealKitchenAccount });
  // SCHOOL_KITCHEN without kitchenId is school-side meal receiving staff, not a kitchen operator.
  const isSchoolKitchenReceiver = storedUser?.role === "SCHOOL_KITCHEN" && !storedUser.kitchenId;
  const schoolQuery = useQuery({
    queryKey: ["schools", isWardWorkspace ? "ward-scoped" : isRealSchoolAdmin ? "school-account" : isSchoolKitchenReceiver ? "receiver-account" : isRealOnSiteKitchen ? "on-site-kitchen-account" : isRealParent ? "parent-linked-schools" : "demo", isRealSchoolAdmin ? date : isRealParent ? storedUser?.id : ""],
    queryFn: async (): Promise<School[]> => {
      if (isRealParent) {
        const children = await getMyChildren();
        const scoped = new Map<string,School>();
        for (const child of children) scoped.set(child.school.id,{
          id:child.school.id,name:child.school.name,
          address:child.school.address??'Chưa cập nhật địa chỉ',
          mode:child.school.mode,
        });
        return [...scoped.values()];
      }
      if (isWardWorkspace) {
        // UBND_ADMIN chỉ nhận danh sách trường thuộc wardId của tài khoản.
        const rows = await getManagedSchools();
        return rows.map((item) => ({
          id: item.id,
          name: item.name,
          address: item.address ?? item.ward?.name ?? "Chưa cập nhật địa chỉ",
          mode: "ON_SITE",
        }));
      }
      if (isSchoolKitchenReceiver || isRealOnSiteKitchen) {
        // Tài khoản bếp tại trường chỉ xem trường được gán trong JWT, không dùng trường mẫu.
        const assigned = await getMyAssignedSchool();
        return [{id: assigned.id,name: assigned.name,address: assigned.address ?? assigned.ward?.name ?? "Chưa cập nhật địa chỉ",mode: isRealOnSiteKitchen ? "ON_SITE" : "CENTRAL_KITCHEN"}];
      }
      if (isRealSchoolAdmin) {
        // BGH không dùng danh sách trường mẫu; backend tự giới hạn theo schoolId của JWT.
        const overview = await getMySchoolOverview(date);
        return [{
          id: overview.school.id,
          name: overview.school.name,
          address: overview.school.ward?.name ?? "Chưa xác định phường",
          mode: "ON_SITE",
        }];
      }
      return demoData.schools();
    },
  });
  const centralKitchenSchools: School[] = (realKitchenQuery.data?.kitchen.schools ?? []).map((item) => ({
    id: item.school.id,
    name: item.school.name,
    address: "Trường được phân công phục vụ",
    mode: "CENTRAL_KITCHEN",
  }));
  const availableSchools = isRealParent || isWardWorkspace || isRealSchoolAdmin || isSchoolKitchenReceiver || isRealOnSiteKitchen
    ? (schoolQuery.data ?? [])
    : isRealCentralKitchen
      ? centralKitchenSchools
      : (schoolQuery.data ?? demoSchools);
  useEffect(() => {
    if (isRealCentralKitchen) {
      if (realKitchenQuery.isSuccess && !centralKitchenSchools.some((item) => item.id === schoolId) && centralKitchenSchools[0]) {
        setSchool(centralKitchenSchools[0].id);
      }
      return;
    }
    if ((!isRealParent && !isWardWorkspace && !isRealSchoolAdmin && !isSchoolKitchenReceiver && !isRealOnSiteKitchen) || !schoolQuery.data) return;
    if (!schoolQuery.data.some((item) => item.id === schoolId)) {
      if (schoolQuery.data[0]) setSchool(schoolQuery.data[0].id);
    }
  }, [isRealParent, isWardWorkspace, isRealSchoolAdmin, isSchoolKitchenReceiver, isRealOnSiteKitchen, isRealCentralKitchen, schoolQuery.data, realKitchenQuery.isSuccess, centralKitchenSchools, schoolId, setSchool]);
  const school =
    availableSchools.find((s) => s.id === schoolId) ??
    availableSchools[0] ??
    (isRealParent || isWardWorkspace || isRealSchoolAdmin || isSchoolKitchenReceiver || isRealOnSiteKitchen
      ? { id: "", name: schoolQuery.isError ? "Không tải được trường của tài khoản" : isRealParent && schoolQuery.isSuccess && !schoolQuery.data?.length ? "Chưa có học sinh được liên kết" : "Đang tải trường được gán…", address: "", mode: "ON_SITE" as const }
      : isRealCentralKitchen
        ? { id: "", name: realKitchenQuery.isError ? "Không tải được trường được phân công" : "Chưa có trường được phân công", address: "", mode: "CENTRAL_KITCHEN" as const }
        : demoSchools[0]!);
  // Bản công khai của phụ huynh là nguồn đọc chuẩn cho cả năm vai trò, bao gồm quy tắc chỉ hiện ảnh đã duyệt.
  const query = useQuery({
    queryKey: ["day", school.id, date, role === "parent" ? (isRealParent ? storedUser?.id : "parent") : role === "culture_social_office" ? "supervisor" : "shared", isRealParent ? location.pathname : ""],
    queryFn: () => isRealParent
      ? (["/", "/bua-an"].includes(location.pathname)
          ? getParentOverviewDay(school.id, date, 'LUNCH')
          : Promise.resolve(emptyRealSupervisionDay(date, 'LUNCH')))
      : demoData.day(school, date,
        role === "parent" || role === "culture_social_office" ? demoMealViewer(role, school) : undefined),
    enabled: !!school.id && !!schoolQuery.data && !isRealSchoolAdmin && !isSchoolKitchenReceiver,
    refetchInterval: isRealParent && ["/", "/bua-an"].includes(location.pathname) ? 20000 : false,
  });
  const parentMealQuery = useQuery({
    queryKey: ["parent-meal-day", school.id, date, parentMealType],
    queryFn: () => isRealParent
      ? getParentOverviewDay(school.id, date, parentMealType)
      : demoData.day(school, date, demoMealViewer("parent", school), parentMealType),
    enabled:
      role === "parent" &&
      ["/", "/bua-an"].includes(location.pathname) &&
      parentMealType !== "LUNCH" &&
      !!schoolQuery.data && !!school.id,
    refetchInterval: isRealParent ? 20000 : false,
  });
  const supervisionMealQuery = useQuery({
    queryKey: ["supervision-meal-day", school.id, date, supervisionMealType],
    queryFn: () => demoData.day(school, date, undefined, supervisionMealType),
    enabled:
      location.pathname === "/giam-sat" &&
      !!schoolQuery.data && !isRealParent && !isSchoolKitchenReceiver && !isRealOnSiteKitchen && !isRealCentralKitchen,
  });
  const supervisionDailyMenuQuery = useQuery({
    queryKey: ["supervision-daily-menu", school.id, date],
    queryFn: () => Promise.all(parentMealOptions.map(option =>
      demoData.day(school, date, demoMealViewer("parent", school), option.value))),
    enabled: location.pathname === "/giam-sat" && !!schoolQuery.data && !isRealParent && !isSchoolKitchenReceiver && !isRealOnSiteKitchen && !isRealCentralKitchen,
  });
  /** Vai trò tác nghiệp và phụ huynh dùng chung cấu trúc bảng; chế độ công khai chỉ đọc dữ liệu được phép hiển thị. */
  const sharedAdminArea =
    role !== "parent" &&
    ["/thuc-don", "/giam-sat", "/ho-so-phap-ly"].includes(location.pathname);
  const weeklyQuery = useQuery({
    queryKey: ["week", school.id, week[0]],
    queryFn: async () =>
      Promise.all(
        week.map(async (item) => ({
          date: item,
          data: await demoData.day(school, item, demoMealViewer("parent", school)),
        })),
      ),
    enabled:
      role === "parent" && !isRealParent &&
      location.pathname === "/bua-an" &&
      !!schoolQuery.data,
  });
  const feedback = useQuery({
    queryKey: isRealParent ? ["parent-feedback", storedUser?.id] : ["feedback"],
    queryFn: () => isRealParent ? listMyFeedback() : demoData.feedback(),
    enabled: location.pathname === "/phan-anh",
    refetchInterval: isRealParent ? 15000 : false,
  });
  const data = query.data;
  const supervisionData = supervisionMealQuery.data;
  const parentMealData =
    parentMealType === "LUNCH" ? data : parentMealQuery.data;
  const selectedDayData = isRealParent ? parentMealData : data;
  const parentReadyEvent = parentMealData?.events.find(event => event.status === "READY");
  const parentReadyPhoto = parentReadyEvent?.confirmed ? parentReadyEvent.photos[0] : undefined;
  const isWardAdminAccount = getStoredUser()?.role === "UBND_ADMIN";
  const adminNav = adminNavigation.filter((item) => {
    if (isRealSchoolAdmin && !schoolHasOwnKitchen && (item.path === "/quan-ly-kho" || item.path === "/nha-cung-cap")) return false;
    if (item.path === "/quan-ly-hoc-sinh" && role !== "school_board") return false;
    if (item.path === "/quan-ly-tai-khoan" && role !== "school_board") return false;
    if (role !== "central_kitchen") return true;
    const policyPath =
      item.path === "/ho-so-phap-ly" ? "/ho-so" : item.path;
    return centralKitchenRouteAccess[kitchenRole].includes(policyPath);
  });
  // SUPER_ADMIN manages accounts and units only; kitchen/meal operations stay with the assigned roles.
  const nav = isSuperAdminAccount
    ? [{ path: "/quan-ly-tai-khoan", label: "Tài khoản & đơn vị", icon: Users }]
    : role === "parent"
      ? navigation
      : role === "culture_social_office"
        ? [...adminNav, ...(role === "culture_social_office" ? [{ path: "/mon-da-duyet", label: "Món ăn trường đã duyệt", icon: ShieldCheck }, ...(isWardAdminAccount ? [{ path: "/quan-ly-truong", label: "Quản lý trường học", icon: SchoolIcon }, { path: "/quan-ly-bep-trung-tam", label: "Quản lý bếp trung tâm", icon: CookingPot }] : [])] : [])]
        : role === "school_board" && getStoredUser()?.role === "SCHOOL_ADMIN"
          ? [...adminNav, { path: "/quan-ly-bep", label: "Quản lý bếp", icon: CookingPot }]
        : role === "school_kitchen"
          ? [...adminNav.slice(0, 2), { path: "/tao-mon", label: "Tạo món & dinh dưỡng", icon: CookingPot }, ...adminNav.slice(2)]
          : role === "central_kitchen" && centralKitchenRouteAccess[kitchenRole].includes("/tao-mon")
            ? [...adminNav.slice(0, 2), { path: "/tao-mon", label: "Tạo món & dinh dưỡng", icon: CookingPot }, ...adminNav.slice(2)]
            : adminNav;
  const guideNav = [...nav, { path: "/huong-dan", label: "Hướng dẫn sử dụng", icon: BookOpen }];
  const superAdminAllowedPath = location.pathname === "/quan-ly-tai-khoan" || location.pathname === "/huong-dan";
  const current =
    guideNav.find((item) => item.path === location.pathname) ?? guideNav[0]!;
  const displayRole = isSuperAdminAccount ? "Quản trị hệ thống" : roleLabels[role];
  const homeHeading =
    role === "parent"
      ? "Bữa ăn của con, an tâm của bạn."
      : roleHomeHeadings[role];
  // Điều hướng trực tiếp tới trang đã gỡ (hoặc trang ngoài phạm vi) không được mở lại bằng URL cũ.

  useEffect(() => {
    document.documentElement.dataset.theme = dark ? "dark" : "light";
    try { localStorage.setItem("cantinso-theme", dark ? "dark" : "light"); } catch { /* Browser storage may be unavailable. */ }
  }, [dark]);
  useEffect(() => {
    window.scrollTo(0, 0);
  }, [location.pathname, role]);
  useEffect(() => {
    if (!query.isLoading && data && pendingDetailScroll.current) {
      pendingDetailScroll.current = false;
      requestAnimationFrame(() =>
        document
          .getElementById("selected-day-detail")
          ?.scrollIntoView({
            behavior: reducedMotion ? "auto" : "smooth",
            block: "start",
          }),
      );
    }
  }, [data, query.isLoading, reducedMotion]);
  // Public QR links remain accessible even when a privileged account
  // is cached in this browser; the page itself exposes only published data.
  const publicDishPath = /^\/truy-xuat-mon\/([0-9a-f-]{36})\/([0-9a-f-]{36})$/i.exec(location.pathname);
  if (publicDishPath) return (
    <Suspense fallback={<div className="loading-grid" role="status">Đang tải truy xuất món ăn…</div>}>
      <RealDishQrTracePage itemId={publicDishPath[1]} ageGroupId={publicDishPath[2]} />
    </Suspense>
  );
  // Block operations by direct URL as well as hiding them from SUPER_ADMIN navigation.
  if (isSuperAdminAccount && !superAdminAllowedPath && !location.pathname.startsWith("/truy-xuat-suat/"))
    return <Navigate to="/quan-ly-tai-khoan" replace />;
  const portionToken = location.pathname.startsWith("/truy-xuat-suat/")
    ? decodeURIComponent(location.pathname.slice("/truy-xuat-suat/".length))
    : null;
  if (portionToken)
    return (
      <Suspense
        fallback={
          <div
            className="loading-grid"
            role="status"
            aria-label="Đang mở trang truy xuất"
          >
            <div className="skeleton" />
          </div>
        }
      >
        {/^[A-Za-z0-9_-]{32}$/.test(portionToken) ? <RealDishQrTracePage token={portionToken} /> : <PortionTracePage token={portionToken} />}
      </Suspense>
    );
  // Không cho mở màn hình đã bị loại bỏ bằng URL nhập trực tiếp.
  if (location.pathname === "/ho-so")
    return <Navigate to="/ho-so-phap-ly" replace />;
  if (!guideNav.some((item) => item.path === location.pathname))
    return <Navigate to="/" replace />;

  const openFeedback = (kind = "MEAL_QUALITY_REPORT") => setModal(kind);
  const selectWeeklyDay = (selectedDate: string) => {
    pendingDetailScroll.current = true;
    setDate(selectedDate);
  };
  return (
    <div className={`app-shell${sidebarPinned ? " app-shell--sidebar-pinned" : ""}`}>
      <a className="skip-link" href="#main">
        Đến nội dung chính
      </a>
      {drawer && (
        <div className="sidebar-backdrop" onClick={() => setDrawer(false)} />
      )}
      <aside className={`sidebar ${drawer ? "open" : ""}${sidebarPinned ? " sidebar--pinned" : ""}`}>
        <NavLink to="/" className="brand" onClick={() => setDrawer(false)}>
          <span className="brand-symbol">
            <Sprout size={26} />
          </span>
          <span>
            Bữa ăn học đường<small>AN TÂM TỪ MỖI BỮA ĂN</small>
          </span>
        </NavLink>
          <button
            type="button"
            className="icon-button sidebar-toggle"
            aria-label={sidebarPinned ? "Thu gọn sidebar" : "Mở rộng sidebar"}
            aria-pressed={sidebarPinned}
            title={sidebarPinned ? "Thu gọn sidebar (Ctrl+Shift+S)" : "Mở rộng sidebar (Ctrl+Shift+S)"}
            onClick={() => setSidebarPinned(value => !value)}
          >
            {sidebarPinned ? <PanelLeftClose size={19}/> : <PanelLeftOpen size={19}/>}
          </button>
        <div className="workspace">
          <span className="workspace-icon">
            <Users size={19} />
          </span>
          <div>
            {role === "parent" ? "Không gian phụ huynh" : displayRole}
            <small>
              {role === "parent"
                ? "Đồng hành cùng nhà trường"
                : isRealSchoolAdmin ? "Quản lý trường được phân công" : isAuthenticatedWorkspace ? "Không gian quản lý" : "Không gian làm việc"}
            </small>
          </div>
          <span className="small-dot" />
        </div>
        <p className="nav-label">KHÁM PHÁ</p>
        <nav>
          {guideNav.map((item) => (
            <NavLink
              end={item.path === "/"}
              to={item.path}
              key={item.path}
              aria-label={item.label}
              title={item.label}
              onClick={() => setDrawer(false)}
            >
              <item.icon size={19} />
              {item.label === "Hồ sơ pháp lý & điều kiện bếp"
                ? <span className="sidebar-legal-label"><span>Hồ sơ pháp lý &</span><span>điều kiện bếp</span></span>
                : <span>{item.label}</span>}
              {item.path === "/phan-anh" && <span className="nav-dot" />}
            </NavLink>
          ))}
        </nav>
        <div className="sidebar-bottom">
          <div className="trust-note">
            <span>
              <ShieldCheck size={23} />
            </span>
            <strong>
              Minh bạch mỗi ngày.
              <br />
              An tâm mỗi bữa ăn.
            </strong>
            <p>
              Kết nối gia đình, nhà trường
              <br />
              và những bữa ăn của con.
            </p>
            <button onClick={() => setModal("about")}>
              Tìm hiểu hệ thống <ArrowRight size={14} />
            </button>
          </div>
          {!isAuthenticatedWorkspace && (
            <button className="profile" onClick={() => setModal("login")}>
              <span className="avatar">PH</span>
              <span>{displayRole}<small>Chuyển không gian</small></span>
              <LogIn size={17} />
            </button>
          )}
        </div>
      </aside>
      <div className="main-wrap">
        <header className="topbar">
          <div className="breadcrumb">
            <button
              className="icon-button mobile-menu"
              aria-label="Mở menu"
              onClick={() => setDrawer(true)}
            >
              <Menu />
            </button>
            <span>
              {role === "parent" ? "Không gian phụ huynh" : displayRole}
            </span>
            <ChevronRight size={13} />
            <strong>{current.label}</strong>
          </div>
          <div className="mobile-app-brand">
            <span>
              <Sprout size={21} />
            </span>
            <div>
              Bữa ăn học đường
              <small>
                {role === "parent" ? "An tâm từ mỗi bữa ăn" : displayRole}
              </small>
            </div>
          </div>
          <div className="top-actions">
            
            <button
              aria-label="Tìm kiếm"
              className="icon-button"
              onClick={() => setModal("search")}
            >
              <Search size={19} />
            </button>
            <button
              className="icon-button"
              aria-label={dark ? "Bật giao diện sáng" : "Bật giao diện tối"}
              onClick={() => setDark(!dark)}
            >
              {dark ? <Sun size={19} /> : <Moon size={19} />}
            </button>
            <MiniCalculator />
            {isAuthenticatedWorkspace
              ? <NotificationBell onOpen={() => setModal("notifications")} />
              : <button className="icon-button notification-button" aria-label="Thông báo" onClick={() => setModal("notifications")}><Bell size={19}/></button>}
            <span className="top-divider" />
            {storedUser
              ? <HeaderAccountMenu roleLabel={displayRole}/>
              : <button type="button" className="avatar small" aria-label="Chuyển không gian làm việc" onClick={() => setModal("login")}>PH</button>}
          </div>
        </header>
        <main id="main">
          <div className="mobile-greeting">
            <div>
              <span>
                {location.pathname === "/"
                  ? role === "parent"
                    ? "ĐỒNG HÀNH CÙNG CON"
                    : displayRole.toUpperCase()
                  : "BỮA ĂN HỌC ĐƯỜNG"}
              </span>
              <h2>
                {location.pathname === "/"
                  ? role === "parent"
                    ? "Hôm nay con ăn gì?"
                    : homeHeading
                  : current.label}
              </h2>
            </div>
            <button
              className="mobile-date-button"
              aria-label="Chọn ngày theo dõi"
              onClick={() => setModal("date")}
            >
              <CalendarDays size={18} />
              <span>
                {new Date(date + "T12:00:00").toLocaleDateString("vi-VN", {
                  day: "2-digit",
                  month: "2-digit",
                })}
              </span>
              <ChevronDown size={12} />
            </button>
          </div>
          <div className="page-heading">
            <div>
              <div className="eyebrow">
                <span /> GẮN KẾT YÊU THƯƠNG, TRỌN VẸN AN TÂM
              </div>
              <h1>{location.pathname === "/" ? homeHeading : current.label}</h1>
              <p>
                {location.pathname === "/huong-dan"
                  ? "Tra cứu hướng dẫn từng bước theo chức năng và quyền sử dụng của tài khoản."
                  : role !== "parent"
                  ? (isWardAdminAccount && location.pathname === "/phan-anh" ? "Theo dõi phản ánh và phản hồi của Ban Giám hiệu từ dữ liệu thực tế của các trường thuộc phường." : isWardAdminAccount && location.pathname === "/bao-cao" ? "Theo dõi thực đơn, suất ăn và tiến trình phục vụ từ dữ liệu thực tế của các trường thuộc phường." : isRealSchoolAdmin || isSchoolKitchenReceiver ? "Theo dõi dữ liệu bữa ăn và tiếp nhận thực tế của trường được gán." : "Theo dõi, phối hợp và quản lý hoạt động bữa ăn trong không gian minh họa.")
                  : location.pathname === "/"
                    ? "Cùng nhà trường chăm chút từng bữa ăn, đồng hành cùng con khôn lớn."
                    : "Thông tin minh bạch, cập nhật từ nhà trường và đơn vị phụ trách."}
              </p>
            </div>
            {location.pathname !== "/huong-dan" && (
            <button
              className="outline date-display"
              onClick={() => setModal("date")}
            >
              <CalendarDays size={16} />
              {new Date(`${date}T12:00:00`).toLocaleDateString("vi-VN", {
                day: "2-digit",
                month: "2-digit",
                year: "numeric",
              })}
              <ChevronDown size={14} />
            </button>
            )}
          </div>
          {location.pathname === "/huong-dan" ? (
            <Suspense fallback={<div className="loading-grid" role="status"><div className="skeleton" /></div>}>
              <UserGuidePage role={role} availablePaths={nav.map(item=>item.path)} />
            </Suspense>
          ) : (<>
          <SpotlightCard
            className={`school-hero${isRealKitchenAccount ? " kitchen-school-hero" : ""}`}
            spotlightColor="#e4bc70"
            intensity={0.3}
            spotlightSize={300}
            borderGlow={0.35}
            proximity={0}
            flare={false}
            theme="dark"
          >
            <div className="hero-content">
              <span className="hero-eyebrow">
                <SchoolIcon size={15} />{" "}
                {role === "parent" ? "NGÔI TRƯỜNG CỦA CON" : role === "culture_social_office" ? "TRƯỜNG ĐANG THEO DÕI" : isRealKitchenAccount ? "PHẠM VI BẾP ĐƯỢC PHÂN CÔNG" : "PHẠM VI NHÀ TRƯỜNG"}
              </span>
              {isRealSchoolAdmin || isSchoolKitchenReceiver ? (
                <div className="school-picker school-picker-locked">
                  <strong>{school.name}</strong>
                  <span><ShieldCheck size={14} /> Trường được phân công</span>
                </div>
              ) : isRealKitchenAccount ? (
                <div className="kitchen-school-context">
                  <div className="kitchen-school-identity">
                    <span className="kitchen-school-caption">BẾP ĐANG ĐĂNG NHẬP</span>
                    <strong className="kitchen-school-name">{realKitchenQuery.data?.kitchen.name ?? (realKitchenQuery.isLoading ? "Đang tải thông tin bếp…" : "Không tải được thông tin bếp")}</strong>
                    <span className="kitchen-school-verified"><ShieldCheck size={15} /> Bếp theo tài khoản đăng nhập</span>
                  </div>
                  {isRealCentralKitchen && (
                    <div className="kitchen-school-assignment">
                      <span className="kitchen-school-caption">TRƯỜNG ĐANG PHỤC VỤ</span>
                      {centralKitchenSchools.length > 0 ? (
                        <>
                          <Select
                            label="Chọn trường đang phục vụ"
                            className="kitchen-school-select"
                            variant="hero"
                            value={school.id}
                            onValueChange={setSchool}
                            options={centralKitchenSchools.map((item) => ({
                              value: item.id,
                              label: item.name,
                              description: "Trường thuộc phân công của bếp trung tâm",
                            }))}
                            searchable={centralKitchenSchools.length > 5}
                          />
                          <span className="kitchen-school-hint">{centralKitchenSchools.length} trường được phân công · Nhấn để chuyển trường</span>
                        </>
                      ) : (
                        <p className="kitchen-school-empty" role="status">
                          {realKitchenQuery.isLoading ? "Đang tải danh sách trường phục vụ…" : realKitchenQuery.isError ? "Không tải được danh sách trường. Vui lòng thử lại." : "Bếp chưa có trường đang được phân công phục vụ."}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              ) : (
                <div className="school-picker">
                  <Select
                    label="Chọn trường"
                    variant="hero"
                    value={school.id}
                    onValueChange={setSchool}
                    options={availableSchools.map((s) => ({
                      value: s.id,
                      label: s.name,
                      description: s.address,
                    }))}
                  />
                </div>
              )}
              <p className="hero-address">{isRealKitchenAccount ? (realKitchenQuery.data?.kitchen.address ?? "Đơn vị bếp được phân công") : school.address}</p>
              <div className="hero-bottom">
                <span>
                  <span className="live-dot" />
                  {isRealSchoolAdmin || isRealKitchenAccount || isSchoolKitchenReceiver ? "Dữ liệu hệ thống" : demo ? null : "Thông tin công khai"}
                </span>
                <span className="hero-separator" />
                <span>
                  <ActivityClock />
                </span>
              </div>
            </div>
            <div className="hero-art" aria-hidden="true">
              <div className="orbit orbit-one" />
              <div className="orbit orbit-two" />
              <div className="plate">
                <div className="plate-inner">
                  <Sprout size={59} strokeWidth={1.25} />
                </div>
              </div>
              <Utensils className="hero-utensils" size={80} strokeWidth={1} />
              <Leaf className="leaf-one" size={42} strokeWidth={1} />
              <Leaf className="leaf-two" size={24} strokeWidth={1} />
              <span className="hero-caption">
                Nuôi dưỡng hôm nay
                <br />
                <strong>Vững bước ngày mai.</strong>
              </span>
            </div>
          </SpotlightCard>
          {role === "culture_social_office" && !isWardAdminAccount && (
            <div className="ward-readonly-banner" role="status">
              <ShieldCheck size={20} />
              <div>
                <strong>Giám sát toàn địa bàn · Chỉ đọc</strong>
                <p>
                  Phòng VH–XH được xem dữ liệu đồng bộ từ trường, bếp và nhà
                  cung cấp trong phạm vi phường; không được tạo, sửa, xóa,
                  xác nhận hoặc phát hành dữ liệu tác nghiệp.
                </p>
              </div>
            </div>
          )}
          {role !== "parent" ? (
            <>
              {!["/duyet-mon", "/giam-sat", "/ho-so-phap-ly", "/tao-mon", "/quan-ly-tai-khoan", "/quan-ly-bep-trung-tam", "/quan-ly-truong", "/quan-ly-bep", "/mon-da-duyet"].includes(location.pathname) && !(isSchoolKitchenReceiver && location.pathname === "/thuc-don") &&
                !(role === "culture_social_office" && location.pathname === "/thuc-don") && (
                <Suspense
                  fallback={
                    <div className="loading-grid">
                      <div className="skeleton" />
                    </div>
                  }
                >
                  {isRealSchoolAdmin && location.pathname === "/bao-cao" ? (
                    <SchoolAggregateReport />
                  ) : isRealCentralKitchen && location.pathname === "/" ? (
                    <CentralKitchenRoleDashboard role={kitchenRole} date={date} />
                  ) : isRealSchoolAdmin && location.pathname === "/" ? (
                    <SchoolDashboard date={date} />
                  ) : isSchoolKitchenReceiver && location.pathname === "/" ? (
                    <SchoolReceiverWorkspace schoolId={school.id} schoolName={school.name} date={date} view="overview" />
                  ) : (
                    isSuperAdminAccount ? <Navigate to="/quan-ly-tai-khoan" replace /> : <AdminPanel school={school} />
                  )}
                </Suspense>
              )}
              {location.pathname === "/duyet-mon" && <Navigate to="/thuc-don" replace />}
              {location.pathname === "/quan-ly-tai-khoan" && (role === "school_board" || isSuperAdminAccount) && <UserManagement />}
              {location.pathname === "/quan-ly-bep" && role === "school_board" && getStoredUser()?.role === "SCHOOL_ADMIN" && (
                <Suspense fallback={<div className="loading-grid"><div className="skeleton" /></div>}>
                  <KitchenManagementPanel />
                </Suspense>
              )}
              {location.pathname === "/quan-ly-truong" && isWardAdminAccount && (
                <Suspense fallback={<div className="loading-grid"><div className="skeleton" /></div>}>
                  <WardSchoolManagement />
                </Suspense>
              )}
              {location.pathname === "/quan-ly-bep-trung-tam" && isWardAdminAccount && (
                <Suspense fallback={<div className="loading-grid"><div className="skeleton" /></div>}>
                  <CentralKitchenManagementPanel />
                </Suspense>
              )}
              {location.pathname === "/mon-da-duyet" && role === "culture_social_office" && (
                <Suspense fallback={<div className="loading-grid"><div className="skeleton" /></div>}>
                  <WardApprovedDishes />
                </Suspense>
              )}
              {sharedAdminArea && (
                <div className="section-toolbar shared-admin-toolbar">
                  <div className="segmented">
                    {[
                      { path: "/thuc-don", label: "Bữa ăn", icon: Utensils },
                      {
                        path: "/giam-sat",
                        label: "Giám sát",
                        icon: ShieldCheck,
                      },
                      {
                        path: "/ho-so-phap-ly",
                        label: "Hồ sơ pháp lý",
                        icon: FileCheck2,
                      },
                    ].map((t) => (
                      <NavLink
                        to={t.path}
                        key={t.path}
                        className={({ isActive }) =>
                          isActive ? "selected" : ""
                        }
                      >
                        <t.icon size={16} />
                        {t.label}
                      </NavLink>
                    ))}
                  </div>

                </div>
              )}
              {role === "culture_social_office" && location.pathname === "/thuc-don" && (
                <Suspense fallback={<div className="loading-grid"><div className="skeleton" /></div>}>
                  <BoardingMenuManager
                    key={`ward-calendar-${school.id}-${week[0]}`}
                    school={school}
                    selectedDate={date}
                    managementScope="ALL"
                    readOnly
                  />
                </Suspense>
              )}
              {sharedAdminArea && (schoolQuery.isError || (!isSchoolKitchenReceiver && query.isError)) ? (
                <div className="error-panel" role="alert">
                  <strong>Chưa tải được thông tin</strong>
                  <p>{(schoolQuery.error ?? query.error)?.message}</p>
                  <button
                    className="outline"
                    onClick={() => {
                      void schoolQuery.refetch();
                      void query.refetch();
                    }}
                  >
                    Thử lại
                  </button>
                </div>
              ) : (
                <>
                 {isSchoolKitchenReceiver && location.pathname === "/thuc-don" && (
                    <Suspense fallback={<div className="loading-grid"><div className="skeleton"/></div>}>
                      <RealBoardingMenuManager selectedDate={date} readOnly />
                    </Suspense>
                  )}
                  {location.pathname === "/giam-sat" && (
                    <SupervisionSection
                      school={school}
                      date={date}
                      data={(isRealParent || isSchoolKitchenReceiver || isRealOnSiteKitchen || isRealCentralKitchen) ? emptyRealSupervisionDay(date,supervisionMealType) : supervisionData}
                      dailyMenu={supervisionDailyMenuQuery.data}
                      dailyMenuLoading={(isRealParent || isSchoolKitchenReceiver || isRealOnSiteKitchen || isRealCentralKitchen) ? false : supervisionDailyMenuQuery.isLoading}
                      dailyMenuError={(isRealParent || isSchoolKitchenReceiver || isRealOnSiteKitchen || isRealCentralKitchen) ? false : supervisionDailyMenuQuery.isError}
                      mealType={supervisionMealType}
                      role={role}
                      onMealTypeChange={setSupervisionMealType}
                      loading={(isSchoolKitchenReceiver || isRealOnSiteKitchen || isRealCentralKitchen) ? !school.id : supervisionMealQuery.isLoading}
                      error={(isSchoolKitchenReceiver || isRealOnSiteKitchen || isRealCentralKitchen) ? false : supervisionMealQuery.isError}
                      onRetry={() => { if (isSchoolKitchenReceiver || isRealOnSiteKitchen) void schoolQuery.refetch(); else if (isRealCentralKitchen) void realKitchenQuery.refetch(); else void supervisionMealQuery.refetch(); }}
                    />
                  )}
                  {location.pathname === "/ho-so-phap-ly" && (
                    <KitchenLegalDocuments school={school} role={role} />
                  )}
                  {location.pathname === "/tao-mon" && (role === "central_kitchen" || role === "school_kitchen") && (
                    <Suspense fallback={<div className="loading-grid"><div className="skeleton"/></div>}>
                      <KitchenDishCatalog school={school} role={role}/>
                    </Suspense>
                  )}
                </>
              )}
            </>
          ) : schoolQuery.isError || query.isError ? (
            <div className="error-panel" role="alert">
              <strong>Chưa tải được thông tin</strong>
              <p>{(schoolQuery.error ?? query.error)?.message}</p>
              <button
                className="outline"
                onClick={() => {
                  void schoolQuery.refetch();
                  void query.refetch();
                }}
              >
                Thử lại
              </button>
            </div>
          ) : (
            <>
              <ClickSpark
                className="rb-stats-sparks"
                sparkColor={["#5479df", "#d89a30"]}
                sparkSize={5}
                sparkRadius={18}
                sparkCount={6}
                duration={300}
                sparkWidth={1.4}
                disabled={!!reducedMotion}
              >
                <div className="stats-grid">
                  {[
                    {
                      icon: Utensils,
                      value: selectedDayData?.dishes.length ? selectedDayData.servings : (isRealParent && selectedDayData ? "—" : selectedDayData?.servings),
                      label: "Suất ăn hôm nay",
                      note: "Theo kế hoạch nhà trường",
                      color: "green",
                      path: "/bua-an",
                    },
                    {
                      icon: CookingPot,
                      value: selectedDayData?.dishes.length,
                      label: "Món trong thực đơn",
                      note: "Cập nhật bởi Ban Giám hiệu",
                      color: "blue",
                      path: "/bua-an",
                    },
                    {
                      icon: FileCheck2,
                      value: selectedDayData
                        ? `${selectedDayData.events.filter((e) => e.confirmed).length}/${school.mode === "CENTRAL_KITCHEN" ? 4 : 2}`
                        : undefined,
                      label: "Mốc đã xác nhận",
                      note: "Theo nhật ký công khai",
                      color: "orange",
                      path: "/giam-sat",
                    },
                  ].map((s) => (
                    <button
                      className="stat"
                      key={s.label}
                      onClick={() => navigate(s.path)}
                    >
                      <span className={`stat-icon ${s.color}`}>
                        <s.icon size={23} />
                      </span>
                      <div>
                        <span className="stat-label">{s.label}</span>
                        <div className="stat-value">
                          {typeof s.value === "number" ? (
                            <CountUp
                              to={s.value}
                              duration={0.65}
                              trigger="load"
                            />
                          ) : (
                            (s.value ?? (
                              <span className="skeleton stat-skeleton" />
                            ))
                          )}
                          <span className="stat-note">{s.note}</span>
                        </div>
                      </div>
                      <ArrowRight size={16} className="stat-arrow" />
                    </button>
                  ))}
                </div>
              </ClickSpark>
              <div className="section-toolbar">
                <div className="segmented">
                  {[
                    { path: "/bua-an", label: "Bữa ăn", icon: Utensils },
                    { path: "/giam-sat", label: "Giám sát", icon: ShieldCheck },
                    {
                      path: "/ho-so-phap-ly",
                      label: "Hồ sơ pháp lý",
                      icon: FileCheck2,
                    },
                  ].map((t) => (
                    <NavLink
                      to={t.path}
                      key={t.path}
                      className={({ isActive }) =>
                        isActive ||
                        (location.pathname === "/" && t.path === "/bua-an")
                          ? "selected"
                          : ""
                      }
                    >
                      <t.icon size={16} />
                      {t.label}
                    </NavLink>
                  ))}
                </div>
                
              </div>
              {query.isLoading || !data ? (
                <div
                  className="loading-grid"
                  role="status"
                  aria-label="Đang tải dữ liệu"
                >
                  <div className="skeleton" />
                  <div className="skeleton" />
                </div>
              ) : (
                <div className="route-content" key={location.pathname}>
                  {(location.pathname === "/" ||
                    location.pathname === "/bua-an") && (
                    <>
                      {location.pathname === "/bua-an" && (
                        <>
                          {isRealParent ? (
                            <Suspense fallback={<div className="loading-grid" role="status" aria-label="Đang tải thực đơn học sinh"><div className="skeleton"/></div>}>
                              <ParentWeeklyMenu schoolId={school.id} selectedDate={date} onSelectDate={selectWeeklyDay}/>
                            </Suspense>
                          ) : weeklyQuery.isError ? (
                            <div className="error-panel" role="alert">
                              <strong>Chưa tải được thực đơn tuần</strong>
                              <p>Vui lòng kiểm tra kết nối và thử lại.</p>
                              <button
                                className="outline"
                                onClick={() => {
                                  void weeklyQuery.refetch();
                                }}
                              >
                                Thử lại
                              </button>
                            </div>
                          ) : weeklyQuery.isLoading ? (
                            <div
                              className="loading-grid"
                              role="status"
                              aria-label="Đang tải thực đơn tuần"
                            >
                              <div className="skeleton" />
                            </div>
                          ) : (
                            <Suspense
                              fallback={
                                <div
                                  className="loading-grid"
                                  role="status"
                                  aria-label="Đang tải thực đơn tuần"
                                >
                                  <div className="skeleton" />
                                </div>
                              }
                            >
                              <BoardingMenuManager
                                key={`public-${school.id}-${week[0]}`}
                                school={school}
                                selectedDate={date}
                                managementScope="ALL"
                                readOnly
                                publicView
                                publicEntries={weeklyQuery.data ?? []}
                                onSelectDate={selectWeeklyDay}
                              />
                            </Suspense>
                          )}
                        </>
                      )}
                      {parentMealType !== "LUNCH" && parentMealQuery.isError ? (
                        <div className="error-panel" role="alert">
                          <strong>Không tải được dữ liệu bữa đã chọn</strong>
                          <p>Không dùng thực đơn hoặc nhật ký bữa trưa để thay thế.</p>
                          <button className="outline" type="button" onClick={() => { void parentMealQuery.refetch(); }}>Thử lại</button>
                        </div>
                      ) : parentMealType !== "LUNCH" && (parentMealQuery.isLoading || !parentMealQuery.data) ? (
                        <div className="loading-grid" role="status" aria-label="Đang tải thực đơn của bữa đã chọn"><div className="skeleton"/></div>
                      ) : (
                      <MealDayDetail
                        school={school}
                        date={date}
                        data={parentMealData ?? data}
                        mealType={parentMealType}
                        weekView={location.pathname === "/bua-an"}
                        journeyPath="/giam-sat"
                        onOpen={setModal}
                        onNavigate={(path) => {
                          if (path === "/giam-sat") setSupervisionMealType(parentMealType);
                          void navigate(path);
                        }}
                        onMealTypeChange={setParentMealType}
                      />
                      )}
                      <div className="bottom-grid">
                        <button
                          className="trace-callout"
                          onClick={() => {
                            setSupervisionMealType(parentMealType);
                            navigate("/giam-sat");
                          }}
                        >
                          <span className="qr-tile">
                            <ShieldCheck size={34} />
                          </span>
                          <span>
                            <span className="section-kicker">
                              MINH BẠCH MỖI NGÀY
                            </span>
                            <strong>Giám sát hành trình bữa ăn.</strong>
                            <small>
                              Nhật ký vận hành, kiểm tra và hồ sơ an toàn thực
                              phẩm.
                            </small>
                          </span>
                          <ArrowRight size={21} />
                        </button>
                        <div className="feedback-callout">
                          <span className="heart-icon">
                            <Heart size={24} />
                          </span>
                          <div>
                            <h3>Lắng nghe để tốt hơn mỗi ngày</h3>
                            <p>Ý kiến của bạn giúp bữa ăn của con tốt hơn.</p>
                            <div>
                              <button
                                onClick={() => openFeedback("MENU_SUGGESTION")}
                              >
                                Góp ý thực đơn <ArrowRight size={13} />
                              </button>
                              <button onClick={() => openFeedback()}>
                                Phản ánh chất lượng <ArrowRight size={13} />
                              </button>
                            </div>
                          </div>
                        </div>
                      </div>
                    </>
                  )}
                  {location.pathname === "/giam-sat" && (
                    <SupervisionSection
                      school={school}
                      date={date}
                      data={supervisionData}
                      dailyMenu={supervisionDailyMenuQuery.data}
                      dailyMenuLoading={supervisionDailyMenuQuery.isLoading}
                      dailyMenuError={supervisionDailyMenuQuery.isError}
                      mealType={supervisionMealType}
                      role={role}
                      onMealTypeChange={setSupervisionMealType}
                      loading={supervisionMealQuery.isLoading}
                      error={supervisionMealQuery.isError}
                      onRetry={() => { void supervisionMealQuery.refetch(); }}
                    />
                  )}
                  {location.pathname === "/ho-so-phap-ly" && (
                    <KitchenLegalDocuments school={school} role={role} />
                  )}
                  {location.pathname === "/phan-anh" && (
                    <section className="card detail-section">
                      <div className="card-header">
                        <div>
                          <div className="section-kicker">
                            GIA ĐÌNH VÀ NHÀ TRƯỜNG
                          </div>
                          <h2>Ý kiến của bạn</h2>
                        </div>
                        <button
                          className="primary"
                          onClick={() => openFeedback()}
                        >
                          <MessageCircle size={17} />
                          Gửi ý kiến
                        </button>
                      </div>
                      {feedback.isError ? (
                        <div className="error-panel">
                          <p>
                            Đăng nhập để xem hồ sơ riêng tư hoặc thử lại kết
                            nối.
                          </p>
                          <button
                            className="outline"
                            onClick={() => setModal("login")}
                          >
                            Đăng nhập
                          </button>
                        </div>
                      ) : feedback.isLoading ? (
                        <div className="skeleton feedback-skeleton" />
                      ) : !feedback.data?.length ? (
                        <div className="empty-state">
                          <MessageSquareText size={40} />
                          <h3>Mỗi ý kiến đều được trân trọng</h3>
                          <p>
                            Bạn chưa gửi ý kiến nào. Hãy chia sẻ để cùng chăm
                            chút bữa ăn của con.
                          </p>
                          <button
                            className="outline"
                            onClick={() => openFeedback("MENU_SUGGESTION")}
                          >
                            Góp ý thực đơn
                          </button>
                        </div>
                      ) : (
                        feedback.data.map((f) => (
                          <article className="feedback-record" key={f.id}>
                            <div>
                              <strong>
                                {f.kind === "MENU_SUGGESTION"
                                  ? "Góp ý thực đơn"
                                  : "Phản ánh chất lượng"}
                              </strong>
                              <Badge amber>
                                {'reply' in f && typeof f.reply==='string' && f.reply ? 'Đã phản hồi' : 'Đã tiếp nhận'}
                              </Badge>
                            </div>
                            <p>{f.content}</p>
                            {f.attachments.length > 0 && (
                              <div
                                className="feedback-record-photos"
                                aria-label={`${f.attachments.length} ảnh đính kèm`}
                              >
                                {f.attachments.map((photo, index) => (
                                  <img
                                    key={photo.id}
                                    src={photo.dataUrl}
                                    alt={`Ảnh đính kèm ${index + 1}: ${photo.name}`}
                                  />
                                ))}
                              </div>
                            )}
                            <small>
                              {f.id} ·{" "}
                              {new Date(f.createdAt).toLocaleString("vi-VN")}
                            </small>
                            {(('reply' in f && typeof f.reply==='string') ? f.reply : demoData.reply(f.id)) && (
                              <blockquote className="parent-reply">
                                <strong>Phản hồi từ nhà trường</strong>
                                <p>{('reply' in f && typeof f.reply==='string') ? f.reply : demoData.reply(f.id)}</p>
                              </blockquote>
                            )}
                          </article>
                        ))
                      )}
                    </section>
                  )}
                </div>
              )}
            </>
          )}
          {location.pathname === "/" && (
            <Suspense fallback={null}>
              <CanteenGallery />
            </Suspense>
          )}
          </>)}
          <footer className="page-footer">
            <span>
              <Sprout size={15} /> Vì những bữa ăn trọn vẹn của con.
            </span>
            <span>
              "Bữa ăn học đường"
              <i />{" "}
              <button onClick={() => setModal("privacy")}>
                Quyền riêng tư
              </button>
              <i />
              <button onClick={() => navigate("/huong-dan")}>Hướng dẫn sử dụng</button>
            </span>
          </footer>
        </main>
      </div>
      <MobileNavigation
        role={role}
        account={() => setModal("login")}
        more={() => setDrawer(true)}
        accountOpen={modal === "login"}
      />
      {(modal === "MEAL_QUALITY_REPORT" || modal === "MENU_SUGGESTION") && (
        <Suspense fallback={null}>
          <FeedbackForm
            school={school}
            kind={modal}
            close={() => setModal(null)}
          />
        </Suspense>
      )}
      {modal === "login" && <Login close={() => setModal(null)} />}
      {modal === "date" && (
        <Dialog title="Chọn ngày theo dõi" close={() => setModal(null)}>
          <label>
            Ngày phục vụ
            <input
              type="date"
              value={date}
              onChange={(e) => {
                if (e.target.value) setDate(e.target.value);
              }}
            />
          </label>
          <p className="muted">{dateLabel(date)}</p>
          <button className="outline full" type="button" onClick={() => setDate(todayInVietnam())}>Chọn hôm nay</button>
          <button className="primary full" onClick={() => setModal(null)}>
            Xem bữa ăn
          </button>
        </Dialog>
      )}
      {modal === "search" && (
        <Dialog title="Tìm kiếm trong CanTinSo" close={() => setModal(null)}>
          <label>
            Tìm trường học hoặc chức năng
            <input
              autoFocus
              value={search}
              placeholder="Nhập tên trường hoặc chức năng…"
              onChange={(e) => setSearch(e.target.value)}
            />
          </label>
          <div className="search-results" role="region" aria-label="Kết quả tìm kiếm">
            <p className="top-search-section-title">Chức năng được phép truy cập</p>
            {nav.filter(item => item.label.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"))).map(item => (
              <button type="button" key={item.path} onClick={() => { navigate(item.path); setModal(null); setSearch(""); }}>
                <item.icon size={20}/>
                <span>{item.label}<small>Đi tới chức năng</small></span>
                <ChevronRight size={16}/>
              </button>
            ))}
            <p className="top-search-section-title">Trường học trong phạm vi quản lý</p>
            {availableSchools.filter(item => (item.name + " " + item.address).toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"))).map(item => (
              <button type="button" key={item.id} onClick={() => { setSchool(item.id); setModal(null); setSearch(""); }}>
                <SchoolIcon size={20}/>
                <span>{item.name}<small>{item.address}</small></span>
                <ChevronRight size={16}/>
              </button>
            ))}
            {!nav.some(item=>item.label.toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"))) &&
              !availableSchools.some(item=>(item.name+" "+item.address).toLocaleLowerCase("vi").includes(search.trim().toLocaleLowerCase("vi"))) &&
              <p className="muted" role="status">Không tìm thấy kết quả thuộc phạm vi truy cập của bạn.</p>}
          </div>
        </Dialog>
      )}
      {modal === "photo" && (
        <Dialog
          title={
            parentReadyPhoto
              ? "Ảnh đã công khai ở bước Sẵn sàng phục vụ"
              : `Ảnh minh họa ${
                  parentMealOptions
                    .find((option) => option.value === parentMealType)
                    ?.pill.toLocaleLowerCase("vi-VN") ?? "bữa ăn"
                }`
          }
          close={() => setModal(null)}
        >
          <img
            className="full-photo"
            src={
              parentReadyPhoto ??
              parentMealData?.photo ??
              (parentMealType === "BREAKFAST" ? breakfastDemo : data?.photo) ??
              readyServingDemo
            }
            onError={(event) => {
              event.currentTarget.src = readyServingDemo;
            }}
            alt={
              parentReadyPhoto
                ? "Ảnh mốc Sẵn sàng phục vụ đã công khai"
                : "Ảnh minh họa bữa ăn"
            }
          />
          <p className="demo-note">
            {parentReadyPhoto
              ? `Ảnh được ghi nhận lúc ${parentReadyEvent?.time} và đã được xác nhận trong nhật ký. Xác nhận quy trình không phải kết luận an toàn thực phẩm.`
              : "Ảnh minh họa theo món trong kế hoạch; không phải ảnh báo cáo thực tế hoặc bằng chứng xác nhận."}
          </p>
        </Dialog>
      )}
      {modal === "meal" && parentMealData && (
        <Dialog
          title={`Thành phần ${
            parentMealOptions
              .find((option) => option.value === parentMealType)
              ?.pill.toLocaleLowerCase("vi-VN") ?? "bữa ăn"
          }`}
          close={() => setModal(null)}
        >
          <p className="meal-detail-context">
            {school.name} · {dateLabel(date)}
          </p>
          <div className="nutrition-intro">
            <div>
              <strong>Định lượng tham khảo</strong>
              <span>Theo 1 suất ăn</span>
            </div>
            <Badge amber>Chưa xác minh</Badge>
          </div>
          <div className="dish-detail-list">
            {parentMealData.dishDetails.map((dish, i) => (
              <article className="dish-detail" key={dish.name}>
                <div className="dish-detail-heading">
                  <span className={`dish-number dish-${i}`}>
                    {String(i + 1).padStart(2, "0")}
                  </span>
                  <div>
                    <h3>{dish.name}</h3>
                    <p>
                      {dish.servingWeightGrams !== null
                        ? `Khối lượng ${dish.servingWeightGrams} g / suất`
                        : "Chưa có định lượng"}
                    </p>
                  </div>
                </div>
                {dish.ingredients.length > 0 ? (
                  <div
                    className="ingredient-chips"
                    aria-label={`Thành phần món ${dish.name}`}
                  >
                    {dish.ingredients.map((ingredient) => (
                      <span key={`${dish.name}-${ingredient.name}`}>
                        <strong>{ingredient.name}</strong>
                        {ingredient.amount} {ingredient.unit}
                      </span>
                    ))}
                  </div>
                ) : (
                  <p className="dish-unverified">
                    Chưa có thành phần được cung cấp.
                  </p>
                )}
                {dish.nutrition && (
                  <div className="nutrition-grid">
                    <span>
                      <small>Năng lượng</small>
                      <strong>{dish.nutrition.energyKcal} kcal</strong>
                    </span>
                    <span>
                      <small>Chất đạm</small>
                      <strong>{dish.nutrition.proteinGrams} g</strong>
                    </span>
                    <span>
                      <small>Tinh bột</small>
                      <strong>{dish.nutrition.carbohydrateGrams} g</strong>
                    </span>
                    <span>
                      <small>Chất béo</small>
                      <strong>{dish.nutrition.fatGrams} g</strong>
                    </span>
                  </div>
                )}
                <p className="estimate-label">
                  Số liệu ước tính · Chưa được chuyên gia xác nhận
                </p>
              </article>
            ))}
          </div>
          <div className="detail-row">
            <span>Số suất dự kiến</span>
            <strong>{parentMealData.servings}</strong>
          </div>
          <div className="detail-row">
            <span>Đơn vị chuẩn bị</span>
            <strong>{parentMealData.kitchen}</strong>
          </div>
          <p className="demo-note">
            {demo
              ? "Định lượng và dinh dưỡng chỉ mang tính tham khảo, không thay thế tư vấn chuyên môn."
              : "Định lượng do đơn vị báo cáo; chỉ hiển thị “đã xác nhận” khi có nguồn xác nhận phù hợp."}
          </p>
          <button
            className="primary full"
            onClick={() => openFeedback("MENU_SUGGESTION")}
          >
            Góp ý thực đơn
          </button>
        </Dialog>
      )}
      {modal &&
        ["about", "help", "privacy", "notifications"].includes(modal) && (
          <Dialog
            title={
              {
                about: "An tâm từ mỗi bữa ăn",
                help: "Trung tâm hỗ trợ",
                privacy: "Quyền riêng tư",
                notifications: "Thông báo của bạn",
              }[modal]!
            }
            close={() => setModal(null)}
          >
            {modal === "notifications" ? (
              isAuthenticatedWorkspace
                ? <NotificationsPanel onClose={() => setModal(null)} />
                : <div className="empty-state"><Bell size={35}/><h3>Chưa có thông báo</h3></div>
            ) : modal === "privacy" ? (
              <div className="prose">
                <p>
                  Thông tin bữa ăn công khai không bao gồm dữ liệu cá nhân của
                  học sinh hoặc phụ huynh.
                </p>
                <p>
                  Trong chế độ chưa kết nối hệ thống, ý kiến được lưu cục bộ trên trình duyệt. Chỉ
                  nhập nội dung minh họa. Bản frontend không cung cấp xác thực
                  hoặc bảo vệ dữ liệu như hệ thống thật.
                </p>
              </div>
            ) : modal === "help" ? (
              <div className="prose">
                <h3>Cần hỗ trợ về bữa ăn?</h3>
                <p>
                  Gửi ý kiến trong mục Phản ánh & góp ý để nhà trường tiếp nhận.
                  Trường hợp khẩn cấp, liên hệ ngay nhà trường và cơ quan có
                  thẩm quyền tại địa phương.
                </p>
                <button className="primary" onClick={() => openFeedback()}>
                  Gửi ý kiến
                </button>
              </div>
            ) : (
              <div className="prose">
                <Sprout size={40} />
                <p>
                  Bữa ăn học đường kết nối gia đình, nhà trường và đơn vị cung
                  cấp qua thông tin thực đơn và nhật ký giám sát bữa ăn.
                </p>
                <p>
                  Xác nhận quy trình không phải kết luận về mức độ an toàn thực
                  phẩm.
                </p>
                <p className="demo-note">
                  Phiên bản phát triển · Chưa nghiệm thu vận hành chính thức.
                </p>
              </div>
            )}
          </Dialog>
        )}
    </div>
  );
}
export default function App() {
  return (
    <QueryClientProvider client={client}>
      <BrowserRouter>
        <AuthGate><Shell /></AuthGate>
      </BrowserRouter>
    </QueryClientProvider>
  );
}
