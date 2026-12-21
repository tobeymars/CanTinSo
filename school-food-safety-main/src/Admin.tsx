import { useState, useRef, useEffect } from 'react'
import type { ReactNode } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Activity, AlertCircle, ArrowDownToLine, ArrowRight, Check, Clock3, Eye, FileCheck2, Leaf, School as SchoolIcon, Search, ShieldCheck, Truck, Upload, Users, Utensils, X } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { demoData, schools } from './lib/data'
import { centralKitchenRoleLabels, centralKitchenRouteAccess, useUI } from './lib/store'
import type { ViewRole } from './lib/store'
import type { School } from './lib/data'
import './Admin.css'
import Select from './components/ui/Select'
import CountUp from './components/react-bits/CountUp'
import SupplierManagement from './SupplierManagement'
import RealSupplyWorkspace from './RealSupplyWorkspace'
import WarehouseManagement from './WarehouseManagement'
import PortionQrPanel from './PortionQrPanel'
import RealDishQrPanel from './RealDishQrPanel'
import { getStoredUser } from './lib/authApi'
import { listMealPlansForStatus } from './lib/mealPlanApi'
import type { MealPlanRow } from './lib/mealPlanApi'
import type { Status } from '../packages/domain/policy'
import BoardingMenuManager from './BoardingMenuManager'
import { boardingMenuRepository, gradeForSchool } from './lib/boardingMenu'
import CentralKitchenRoleDashboard from './CentralKitchenRoleDashboard'
import KitchenAggregateReport from './KitchenAggregateReport'
import WardAggregateReport from './WardAggregateReport'
import SchoolAggregateReport from './SchoolAggregateReport'
import StudentManagement from './StudentManagement'
import SchoolFeedbackInbox from './SchoolFeedbackInbox'
import WardFeedbackInbox from './WardFeedbackInbox'
import KitchenFeedbackInbox from './KitchenFeedbackInbox'

type LocalEvent={status:Status;time:string;photos:string[];confirmed:boolean;note:string;actualServings?:number;actorRole?:ViewRole;actorLabel?:string}
type LocalMeal={schoolId:string;date:string;mealType?:'BREAKFAST'|'LUNCH'|'SNACK';status:Status;events:LocalEvent[];servings:number;actualServings?:number;dishes:string[];portions?:Record<string,number>}
type LocalDocument={id:string;name:string;subject:string;expires:string;filename:string;status:'Chưa xác minh'|'Hết hiệu lực'}
const plannedDishes=(schoolId:string,date:string):string[]=>{try{return boardingMenuRepository.load().filter(dish=>dish.status==='APPROVED'&&dish.schoolId===schoolId&&dish.gradeLevel===gradeForSchool(schoolId)&&dish.serviceDate===date&&dish.mealType==='LUNCH').sort((a,b)=>a.priority-b.priority).map(dish=>dish.name)}catch{return[]}}
const initialMeals:LocalMeal[]=schools.map((s,i)=>({schoolId:s.id,date:'2026-10-17',status:'PREPARING',events:[],servings:[485,216,360][i]!,dishes:plannedDishes(s.id,'2026-10-17')}))
/** Bữa chưa được lưu dùng cùng thực đơn mặc định với chế độ xem phụ huynh để lịch tuần và chi tiết ngày không lệch nhau. */
const fallbackMeal=(schoolId:string,date:string):LocalMeal=>({...((initialMeals.find(m=>m.schoolId===schoolId))??{schoolId,date,status:'PREPARING' as Status,events:[],servings:0,dishes:[]}),schoolId,date,events:[],status:'PREPARING',dishes:plannedDishes(schoolId,date)})
function read<T>(key:string,initial:T):T{try{return JSON.parse(localStorage.getItem(key)??'null') as T??initial}catch{return initial}}
const readMeals=()=>read<LocalMeal[]>('demo-admin-meals',initialMeals).map(meal=>({...meal,events:meal.events.map(event=>event.status==='READY'?event:{...event,photos:[]})}))
const statusNames:Record<Status,string>={PREPARING:'Đang chuẩn bị',DISPATCHED:'Đã xuất bếp',ARRIVED:'Đã đến trường',PLATED:'Đã ra món',READY:'Sẵn sàng phục vụ'}
const roleNames:Record<ViewRole,string>={parent:'Phụ huynh',school_board:'Ban Giám hiệu',central_kitchen:'Bếp trung tâm',school_receiver:'Nhân viên tiếp nhận tại trường',meal_service_staff:'Nhân viên ra món',school_kitchen:'Bếp nấu tại trường',culture_social_office:'Phòng VH–XH'}
const progressActionLabel=(role:ViewRole)=>role==='culture_social_office'?'Xem giám sát & an toàn':'Mở giám sát & an toàn'
/** Trang Thực đơn & bữa ăn dùng giao diện Bữa ăn của phụ huynh cho mọi vai trò tác nghiệp; banner nêu rõ phạm vi quyền của từng vai trò. */
const menuBoundaries:Record<Exclude<ViewRole,'parent'>,{title:string;text:string}>={
 school_board:{title:'BGH thẩm định, duyệt thực đơn',text:'Bếp lập thực đơn theo tuổi, chọn món mặc định và món lựa chọn, sau đó gửi duyệt. BGH xem phân tích AI dựa trên Quyết định 3958/QĐ-BYT, duyệt hoặc trả lại để điều chỉnh; không trực tiếp sửa công thức.'},
 central_kitchen:{title:'Bếp trung tâm lập thực đơn',text:'Bếp trung tâm tạo món, đưa món mặc định và các lựa chọn vào lịch theo nhóm tuổi, gửi Ban Giám hiệu duyệt; chỉ thực đơn đã duyệt mới công khai.'},
 school_receiver:{title:'Chế độ xem của nhân viên tiếp nhận',text:'Nhân viên tiếp nhận đối chiếu trường nhận, thực đơn và số suất; chỉ cập nhật mốc Đến trường sau khi bếp trung tâm đã xuất bếp.'},
 meal_service_staff:{title:'Chế độ xem của nhân viên ra món',text:'Nhân viên ra món đối chiếu thực đơn đã chốt và cập nhật lần lượt Ra món, Sẵn sàng phục vụ; không chỉnh sửa thực đơn.'},
 school_kitchen:{title:'Bếp tại trường lập thực đơn',text:'Bếp tại trường tạo món, lên thực đơn theo nhóm tuổi, gửi Ban Giám hiệu duyệt; chỉ thực đơn đã duyệt mới công khai.'},
 culture_social_office:{title:'Giám sát thực đơn đã duyệt · Chỉ đọc',text:'Phòng VH–XH tra cứu thực đơn do Bếp công bố, xem phân tích dinh dưỡng và tài liệu Bộ Y tế; không tạo, chỉnh sửa hoặc phê duyệt thực đơn.'},
}
type SharedAreaBoundary={title:string;text:string;action?:{label:string;path:string}}
const traceBoundaries:Record<Exclude<ViewRole,'parent'>,SharedAreaBoundary>={
 school_board:{title:'Đối chiếu nguồn gốc theo trường',text:'BGH xem cùng chuỗi truy xuất đã được phép công khai cho phụ huynh. Phiếu kho và chứng từ nội bộ được quản lý riêng, không xuất hiện trong màn hình này.',action:{label:'Xem quản lý kho',path:'/quan-ly-kho'}},
 central_kitchen:{title:'Nguồn gốc trong phạm vi bếp được giao',text:'Bếp trung tâm đối chiếu nguyên liệu và lô của các trường được phân công. Màn hình dùng chung chỉ hiển thị trường công khai; phiếu nhập/xuất vẫn thuộc khu vực tác nghiệp.',action:{label:'Mở quản lý kho',path:'/quan-ly-kho'}},
 school_receiver:{title:'Đối chiếu lô khi tiếp nhận',text:'Nhân viên tiếp nhận xem thông tin lô được phép công khai để đối chiếu chuyến giao; không sửa nguồn gốc hoặc mở chứng từ nội bộ.'},
 meal_service_staff:{title:'Đối chiếu nguyên liệu trước khi ra món',text:'Nhân viên ra món xem chuỗi truy xuất của bữa đang phục vụ; không sửa lô, nhà cung cấp hoặc chứng từ.'},
 school_kitchen:{title:'Nguồn gốc của bếp tại trường',text:'Bếp xem chuỗi truy xuất của trường đang chọn và ghi nhận phiếu kho tại khu vực tác nghiệp. Chứng từ nhạy cảm không được đưa sang màn hình dùng chung.',action:{label:'Mở quản lý kho',path:'/quan-ly-kho'}},
 culture_social_office:{title:'Giám sát nguồn gốc · Chỉ đọc',text:'Phòng VH–XH đối chiếu thông tin công khai theo từng trường trong địa bàn; không sửa lô, nhà cung cấp hoặc chứng từ từ màn hình này.'},
}
const supervisionBoundaries:Record<Exclude<ViewRole,'parent'>,SharedAreaBoundary>={
 school_board:{title:'Giám sát và xác nhận tách biệt',text:'Màn hình này đồng bộ với bản công khai cho phụ huynh; riêng ảnh mốc Sẵn sàng phục vụ chờ xác nhận vẫn hiển thị nội bộ để BGH đối chiếu. BGH xác nhận mốc tại Giám sát & an toàn; kết quả kiểm tra chính thức vẫn tách khỏi nhật ký tự báo cáo.'},
 central_kitchen:{title:'Theo dõi mốc thuộc đơn vị chuẩn bị',text:'Bếp trung tâm xem chuỗi mốc của trường được phân công, kể cả ảnh Sẵn sàng phục vụ chờ BGH xác nhận, và ghi nhận mốc xuất bếp tại Giám sát & an toàn. Bếp không có quyền xác nhận thay BGH.'},
 school_receiver:{title:'Theo dõi mốc tiếp nhận tại trường',text:'Tài khoản này chỉ cập nhật Đến trường cho đúng trường nhận sau mốc Xuất bếp; không ghi thay mốc ra món hoặc xác nhận của BGH.'},
 meal_service_staff:{title:'Theo dõi mốc ra món và phục vụ',text:'Tài khoản này cập nhật Ra món và Sẵn sàng phục vụ theo đúng thứ tự; chỉ mốc Sẵn sàng phục vụ cần ảnh thực tế và vẫn chờ BGH xác nhận.'},
 school_kitchen:{title:'Theo dõi mốc tại bếp trường',text:'Bếp tại trường ghi nhận ra món và sẵn sàng theo đúng thứ tự; ảnh thực tế chỉ được yêu cầu ở mốc Sẵn sàng phục vụ. Bếp không có quyền xác nhận thay BGH.'},
 culture_social_office:{title:'Giám sát liên trường · Chỉ đọc',text:'Phòng VH–XH xem nhật ký vận hành (kể cả ảnh Sẵn sàng phục vụ chờ BGH xác nhận), hồ sơ bếp và kết quả kiểm tra theo từng trường; không xác nhận thay BGH hoặc sửa dữ liệu tác nghiệp.'},
}
const syncState=(meal:LocalMeal)=>meal.events.some(event=>event.status==='PLATED'||event.status==='READY')
 ? {label:'Đã đối chiếu',tone:'synced'}
 : meal.dishes.length
  ? {label:'Chờ bữa ăn thực tế',tone:'pending'}
  : {label:'Thiếu thực đơn',tone:'missing'}
const menuMeals=[{type:'BREAKFAST',label:'Sáng'},{type:'LUNCH',label:'Trưa'},{type:'SNACK',label:'Xế'}] as const
function planState(plan:MealPlanRow|undefined):{label:string;tone:string}{
 if(!plan)return {label:'Chưa có thực đơn',tone:'missing'}
 const current=[...plan.revisions].sort((a,b)=>b.revisionNo-a.revisionNo)[0]
 if(!current)return {label:'Chưa có thực đơn',tone:'missing'}
 switch(current.status){
  case 'APPROVED':return {label:'Đã công bố',tone:'synced'}
  case 'SUBMITTED':return {label:'Chờ xử lý (lịch cũ)',tone:'pending'}
  case 'RETURNED':case 'REJECTED':return {label:'Cần chỉnh sửa',tone:'missing'}
  case 'DRAFT':return {label:'Bản nháp',tone:'pending'}
  case 'SUPERSEDED':return {label:'Đã thay thế',tone:'pending'}
  default:return {label:'Chưa có thực đơn',tone:'missing'}
 }
}
function AdminModal({children,close}:{children:ReactNode;close:()=>void}){const ref=useRef<HTMLDialogElement>(null);useEffect(()=>{ref.current?.showModal()},[]);return <dialog aria-label="Thông tin minh họa" className="admin-modal" ref={ref} onCancel={close} onClick={e=>{if(e.target===e.currentTarget)close()}}>{children}</dialog>}
export default function AdminPanel({school}:{school:School}){
 const {role,date,kitchenRole}=useUI();const cache=useQueryClient();const requestedPath=useLocation().pathname;const deniedKitchenPath=role==='central_kitchen'&&!centralKitchenRouteAccess[kitchenRole].includes(requestedPath);const path=deniedKitchenPath?'/_forbidden':requestedPath
 const [meals,setMeals]=useState(readMeals);const [documents,setDocuments]=useState(()=>read<LocalDocument[]>('demo-documents',[]));const [search,setSearch]=useState('');const [status,setStatus]=useState('all');const [dialog,setDialog]=useState<string|null>(null);const [notice,setNotice]=useState('');const [error,setError]=useState('');const [pendingFile,setPendingFile]=useState('')
 const [replies,setReplies]=useState(()=>read<Record<string,string>>('demo-replies',{}));const feedback=useQuery({queryKey:['feedback'],queryFn:demoData.feedback})
 const selected=meals.find(m=>m.schoolId===school.id&&m.date===date&&(m.mealType??'LUNCH')==='LUNCH')??fallbackMeal(school.id,date)
 const saveMeal=(updated:LocalMeal)=>{const next=[...meals.filter(m=>m.schoolId!==updated.schoolId||m.date!==updated.date||(m.mealType??'LUNCH')!==(updated.mealType??'LUNCH')),updated];try{localStorage.setItem('demo-admin-meals',JSON.stringify(next));setMeals(next);void cache.invalidateQueries({queryKey:['day']});void cache.invalidateQueries({queryKey:['week']});void cache.invalidateQueries({queryKey:['supervision-meal-day']});return true}catch{setError('Bộ nhớ trình duyệt đã đầy. Hãy giảm dung lượng ảnh và thử lại.');return false}}
 const scoped=role==='school_board'||role==='school_kitchen'||role==='school_receiver'||role==='meal_service_staff'?[selected]:schools.filter(s=>role!=='central_kitchen'||s.mode==='CENTRAL_KITCHEN').map(s=>meals.find(m=>m.schoolId===s.id&&m.date===date&&(m.mealType??'LUNCH')==='LUNCH')??fallbackMeal(s.id,date))
 const filtered=scoped.filter(m=>schools.find(s=>s.id===m.schoolId)?.name.toLowerCase().includes(search.toLowerCase())&&(status==='all'||m.status===status))
 const canEditMenu=role==='central_kitchen'||role==='school_kitchen'
 const menuManagementScope=role==='central_kitchen'?'CENTRAL_KITCHEN':role==='school_kitchen'?'ON_SITE':'ALL'
 const signedInUser=getStoredUser()
 const realMenuAccount=!!signedInUser&&['CENTRAL_KITCHEN','SCHOOL_KITCHEN','SCHOOL_ADMIN','UBND_ADMIN'].includes(signedInUser.role)
 const menuStateQuery=useQuery({
  queryKey:['meal-plan-status-banner',signedInUser?.id,school.id,date],
  queryFn:listMealPlansForStatus,
  enabled:path==='/thuc-don'&&realMenuAccount&&!!school.id,
  refetchInterval:15000,
  staleTime:3000,
 })
 const menuStates=menuMeals.map(meal=>{
  const plan=menuStateQuery.data?.find(p=>p.schoolId===school.id&&p.serviceDate.slice(0,10)===date&&p.mealType===meal.type)
  const state=planState(plan)
  return {...meal,statusLabel:state.label,tone:state.tone}
 })
 const menuBoundary=role==='parent'?null:menuBoundaries[role]
 const sharedBoundary=role==='parent'?null:path==='/nguon-goc'?traceBoundaries[role]:path==='/giam-sat'?supervisionBoundaries[role]:null
 const exportReport=()=>{const rows=[['BẢN THAM KHẢO — DỮ LIỆU CHƯA XÁC MINH'],['Trường','Ngày','Số suất dự kiến','Trạng thái bữa ăn','Đối chiếu thực đơn'],...filtered.map(m=>[schools.find(s=>s.id===m.schoolId)!.name,m.date,String(m.servings),statusNames[m.status]!,syncState(m).label])];const csv='\uFEFF'+rows.map(row=>row.map(value=>'"'+value.replaceAll('"','""')+'"').join(',')).join('\r\n');const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));const link=document.createElement('a');link.href=url;link.download=`bao-cao-DEMO-${date}.csv`;link.click();setTimeout(()=>URL.revokeObjectURL(url),1000);setNotice('Đã xuất báo cáo CSV minh họa theo bộ lọc hiện tại.')}
 const overview=role!=='central_kitchen'&&!deniedKitchenPath&&!['/thuc-don','/nguon-goc','/giam-sat','/ho-so','/ma-qr-suat-an','/phan-anh','/bao-cao','/quan-ly-kho','/nha-cung-cap','/quan-ly-hoc-sinh'].includes(path)
 return <div className="admin-area">{!(path==='/thuc-don'&&role==='school_board')&&<div className="admin-context"><span><span className="live-dot"/>KHÔNG GIAN {(role==='central_kitchen'?centralKitchenRoleLabels[kitchenRole]:roleNames[role]).toUpperCase()}</span></div>}{notice&&<div className="local-toast" role="status"><Check size={16}/>{notice}<button aria-label="Đóng thông báo" onClick={()=>setNotice('')}><X size={15}/></button></div>}
 {deniedKitchenPath&&<section className="card management-access-denied"><AlertCircle/><h2>Không có quyền truy cập</h2><p>Vai trò {centralKitchenRoleLabels[kitchenRole]} không được phân công sử dụng khu vực này.</p></section>}
 {requestedPath==='/'&&role==='central_kitchen'&&<CentralKitchenRoleDashboard key={`${kitchenRole}-${date}`} role={kitchenRole} date={date}/>}
 {path==='/bao-cao'&&role==='school_board'&&getStoredUser()?.role==='SCHOOL_ADMIN'&&<SchoolAggregateReport/>}
 {path==='/bao-cao'&&role==='central_kitchen'&&getStoredUser()?.role==='CENTRAL_KITCHEN'&&<KitchenAggregateReport/>}
 {path==='/bao-cao'&&role==='culture_social_office'&&getStoredUser()?.role==='UBND_ADMIN'&&<WardAggregateReport/>}
 {path==='/'&&role==='culture_social_office'&&getStoredUser()?.role==='UBND_ADMIN'&&<WardAggregateReport overview/>}
 {path==='/quan-ly-hoc-sinh'&&role==='school_board'&&<StudentManagement/>}
 {path==='/quan-ly-hoc-sinh'&&role!=='school_board'&&<section className="card management-access-denied"><AlertCircle/><h2>Không có quyền truy cập</h2><p>Chức năng quản lý học sinh chỉ dành cho Ban Giám hiệu.</p></section>}
 {((overview&&!(path==='/'&&role==='culture_social_office'&&getStoredUser()?.role==='UBND_ADMIN'))||(path==='/bao-cao'&&!(role==='school_board'&&getStoredUser()?.role==='SCHOOL_ADMIN')&&!(role==='central_kitchen'&&getStoredUser()?.role==='CENTRAL_KITCHEN')&&!(role==='culture_social_office'&&getStoredUser()?.role==='UBND_ADMIN')))&&<><div className="admin-stats">{[{icon:SchoolIcon,value:scoped.length,label:'Trường trong chế độ xem'},{icon:Utensils,value:scoped.reduce((n,m)=>n+(Number.isFinite(m.servings)?m.servings:0),0),label:'Suất ăn dự kiến'},{icon:Clock3,value:scoped.filter(m=>m.status!=='READY').length,label:'Bữa ăn đang triển khai'},{icon:Users,value:feedback.data?.length??0,label:'Ý kiến đã lưu trên máy'}].map(k=><div className="card admin-stat" key={k.label}><k.icon size={21}/><strong><CountUp to={k.value} duration={0.65}/></strong><span>{k.label}</span></div>)}</div><section className="card"><div className="card-header"><div><div className="section-kicker">{role==='culture_social_office'?'GIÁM SÁT BỮA ĂN THEO TỪNG TRƯỜNG':'ĐỒNG HÀNH CÙNG CÁC NHÀ TRƯỜNG'}</div><h2>{role==='school_board'?'Hoạt động trường hôm nay':role==='culture_social_office'?'Thực đơn & bữa ăn toàn địa bàn':'Tổng quan cung cấp suất ăn'}</h2>{role==='culture_social_office'&&<p className="muted">Đối chiếu thực đơn do trường lập với tiến trình bữa ăn được báo cáo; Phòng VH–XH chỉ theo dõi, không cập nhật định lượng.</p>}</div><div className="admin-overview-actions">{overview&&<Link className={role==='culture_social_office'?'outline':'primary'} to="/giam-sat"><Activity size={16}/>{progressActionLabel(role)}</Link>}<button className="outline" onClick={exportReport}><ArrowDownToLine size={16}/>Xuất CSV</button></div></div><div className="table-filters"><label className="table-search"><Search size={16}/><input aria-label="Tìm trường trong danh sách" placeholder="Tìm trường học…" value={search} onChange={e=>setSearch(e.target.value)}/></label><Select label="Lọc trạng thái suất ăn" value={status} onValueChange={setStatus} options={[{value:'all',label:'Tất cả trạng thái'},...Object.entries(statusNames).map(([value,label])=>({value,label}))]}/></div><div className="table-scroll"><table><thead><tr><th>Trường học</th><th>Hình thức</th><th>Số suất</th><th>Trạng thái bữa ăn</th><th>Đối chiếu thực đơn</th><th>Chi tiết</th></tr></thead><tbody>{filtered.map(m=>{const synchronization=syncState(m);return <tr key={m.schoolId}><td><strong>{schools.find(s=>s.id===m.schoolId)!.name}</strong><small>{date}</small></td><td>{schools.find(s=>s.id===m.schoolId)!.mode==='ON_SITE'?'Nấu tại trường':'Bếp trung tâm'}</td><td>{m.servings}</td><td><span className="admin-status">{statusNames[m.status]}</span></td><td><span className={`sync-status ${synchronization.tone}`}>{synchronization.label}</span></td><td><button className="icon-button" aria-label={`Xem ${schools.find(s=>s.id===m.schoolId)!.name}`} onClick={()=>{useUI.getState().setSchool(m.schoolId);setDialog('overview-detail')}}><ArrowRight size={17}/></button></td></tr>})}</tbody></table>{!filtered.length&&<div className="empty-state"><Search/><h3>Không có kết quả phù hợp</h3><p>Thử thay đổi từ khóa hoặc bộ lọc trạng thái.</p></div>}</div><div className="table-note"><AlertCircle size={15}/>{role==='culture_social_office'?'Dữ liệu được tổng hợp từ thực đơn và nhật ký bữa ăn của từng trường trong phạm vi địa bàn. Trạng thái đối chiếu không phải kết luận an toàn thực phẩm.':'Các chỉ số tính từ dữ liệu tham khảo đang có trên trình duyệt.'}</div></section><div className="admin-info-grid"><section className="card admin-note"><FileCheck2 size={25}/><h3>Hồ sơ rõ ràng, thông tin minh bạch</h3><p>Giấy tờ được ghi nhận riêng với trạng thái xác minh. Bản frontend không đánh giá giá trị pháp lý của hồ sơ.</p></section><section className="card admin-note"><Truck size={25}/><h3>Đúng tiến trình từng bữa ăn</h3><p>Luồng nấu tại trường và bếp trung tâm được tách riêng. Chỉ mốc Sẵn sàng phục vụ cần ảnh thực tế; mọi mốc đều lưu người báo cáo và thời gian.</p></section></div></>}
 {path==='/thuc-don'&&menuBoundary&&<div className="monitoring-boundary standalone"><Eye size={19}/><div><strong>{menuBoundary.title}</strong><p>{menuBoundary.text}</p></div><div className="boundary-actions">{realMenuAccount
  ? menuStateQuery.isPending
    ? <span className="sync-status pending">Đang tải trạng thái…</span>
    : menuStateQuery.isError
      ? <span className="sync-status missing">Không tải được trạng thái</span>
      : menuStates.map(meal=><span key={meal.type} className={`sync-status ${meal.tone}`} title={`${meal.label} ngày ${new Date(date+'T12:00:00').toLocaleDateString('vi-VN')}: ${meal.statusLabel}`}>{meal.label}: {meal.statusLabel}</span>)
  : <span className={`sync-status ${syncState(selected).tone}`}>{syncState(selected).label}</span>}</div></div>}
 {path==='/thuc-don'&&menuBoundary&&<BoardingMenuManager key={`${school.id}-${date}-${role}`} school={school} selectedDate={date} managementScope={menuManagementScope} readOnly={role==='school_board' && getStoredUser()?.role==='SCHOOL_ADMIN' ? false : !canEditMenu} publicView={role==='culture_social_office'} onSelectDate={realMenuAccount ? value=>useUI.getState().setDate(value) : role==='culture_social_office' ? value=>useUI.getState().setDate(value) : undefined}/>}
 {sharedBoundary&&<div className="monitoring-boundary standalone shared-area-boundary">{path==='/nguon-goc'?<Leaf size={19}/>:<ShieldCheck size={19}/>}<div><strong>{sharedBoundary.title}</strong><p>{sharedBoundary.text}</p></div>{sharedBoundary.action&&<Link className="outline" to={sharedBoundary.action.path}>{sharedBoundary.action.label}<ArrowRight size={15}/></Link>}</div>}
 {path==='/ho-so'&&<section className="card"><div className="card-header"><div><div className="section-kicker">THÔNG TIN VÀ ĐIỀU KIỆN CƠ SỞ</div><h2>Hồ sơ & giấy tờ</h2></div>{role!=='culture_social_office'&&<button className="primary" onClick={()=>{setError('');setPendingFile('');setDialog('document')}}><Upload size={16}/>Thêm giấy tờ</button>}</div>{!documents.length?<div className="empty-state"><FileCheck2 size={40}/><h3>Chưa có hồ sơ được thêm</h3><p>Thêm thông tin giấy tờ để xem trải nghiệm quản lý. File chỉ được đọc tên trên thiết bị, không tải lên máy chủ.</p></div>:<div className="source-list">{documents.map(d=><button key={d.id} onClick={()=>setDialog(`doc-${d.id}`)}><FileCheck2 size={24}/><div><strong>{d.name}</strong><p>{d.subject} · {d.filename}</p></div><span className="admin-status">{d.status}</span></button>)}</div>}<div className="table-note">Hồ sơ thêm vào không tự động trở thành hồ sơ được xác minh.</div></section>}
 {path==='/phan-anh'&&(getStoredUser()?.role==='SCHOOL_ADMIN'
    ? <SchoolFeedbackInbox/>
    : getStoredUser()?.role==='UBND_ADMIN'
      ? <WardFeedbackInbox/>
    : ['CENTRAL_KITCHEN','SCHOOL_KITCHEN'].includes(getStoredUser()?.role??'')
      ? <KitchenFeedbackInbox/>
    : <section className="card"><div className="card-header"><div><div className="section-kicker">LẮNG NGHE ĐỂ TỐT HƠN</div><h2>{role==='central_kitchen'||role==='school_kitchen'?'Phản ánh liên quan · Chỉ xem':'Hộp tiếp nhận ý kiến'}</h2></div></div>{!(feedback.data?.filter(f=>role!=='school_board'||f.schoolId===school.id).length)?<div className="empty-state"><Users size={38}/><h3>Chưa có ý kiến trong chế độ xem</h3><p>Gửi thử ý kiến từ không gian phụ huynh để khám phá luồng tiếp nhận trên cùng trình duyệt.</p></div>:feedback.data?.filter(f=>role==='culture_social_office'||role==='school_board'&&f.schoolId===school.id||role==='school_kitchen'&&f.schoolId===school.id||role==='central_kitchen'&&schools.find(s=>s.id===f.schoolId)?.mode==='CENTRAL_KITCHEN').map(f=><article className="feedback-record" key={f.id}><div><strong>{f.kind==='MENU_SUGGESTION'?'Góp ý thực đơn':'Phản ánh chất lượng'}</strong><span className="admin-status">{replies[f.id]?'Đã ghi nhận phản hồi':'Đã tiếp nhận'}</span></div><p>{f.content}</p>{f.attachments.length>0&&<div className="feedback-record-photos" aria-label={`${f.attachments.length} ảnh đính kèm`}>{f.attachments.map((photo,index)=><img key={photo.id} src={photo.dataUrl} alt={`Ảnh đính kèm ${index+1}: ${photo.name}`}/>)}</div>}<small>{f.id} · {schools.find(s=>s.id===f.schoolId)?.name}</small>{replies[f.id]&&<blockquote>{replies[f.id]}</blockquote>}{role==='school_board'&&<form className="reply-form" onSubmit={e=>{e.preventDefault();const text=String(new FormData(e.currentTarget).get('reply')??'').trim();if(!text)return;const next={...replies,[f.id]:text};localStorage.setItem('demo-replies',JSON.stringify(next));setReplies(next);setNotice('Đã lưu phản hồi trên trình duyệt; chưa gửi thông báo.')}}><label>Phản hồi<textarea name="reply" required minLength={5} maxLength={3000} placeholder="Nhập phản hồi cho ý kiến…"/></label><button className="outline">Lưu phản hồi</button></form>}</article>)}{(role==='central_kitchen'||role==='school_kitchen')&&<div className="table-note"><AlertCircle size={16}/>Tài khoản bếp chỉ xem ý kiến liên quan, không có thao tác trả lời hoặc xử lý.</div>}</section>
  )}

 {path==='/quan-ly-kho'&&(getStoredUser()?<RealSupplyWorkspace mode="warehouse" role={role}/>:<WarehouseManagement role={role} school={school}/>)}
 {path==='/nha-cung-cap'&&(getStoredUser()?<RealSupplyWorkspace mode="suppliers" role={role}/>:<SupplierManagement role={role}/>)}
 {path==='/ma-qr-suat-an'&&(getStoredUser() ? <RealDishQrPanel/> : <PortionQrPanel role={role} school={school} date={date}/>)}
 {dialog&&<AdminModal close={()=>setDialog(null)}><div className="dialog-head"><h2>{dialog==='menu'?'Chỉnh sửa bản nháp':dialog==='document'?'Thêm thông tin giấy tờ':dialog.startsWith('doc-')?'Chi tiết giấy tờ':'Chi tiết bữa ăn'}</h2><button autoFocus className="icon-button" aria-label="Đóng" onClick={()=>setDialog(null)}><X/></button></div>
 {dialog==='overview-detail'&&<><p>{school.name} · {new Date(date+'T12:00:00').toLocaleDateString('vi-VN')}</p><div className="detail-row"><span>Trạng thái bữa ăn</span><strong>{statusNames[selected.status]}</strong></div><div className="detail-row"><span>Đối chiếu thực đơn</span><strong>{syncState(selected).label}</strong></div><div className="detail-row"><span>Số suất dự kiến</span><strong>{selected.servings.toLocaleString('vi-VN')}</strong></div><div className="detail-row"><span>Mốc đã ghi nhận</span><strong>{selected.events.length}</strong></div><div className="monitoring-menu-list"><span>Thực đơn đã đồng bộ</span><ul>{selected.dishes.map(dish=><li key={dish}>{dish}</li>)}</ul></div><p className="demo-note">Chế độ Phòng VH–XH chỉ xem dữ liệu thuộc địa bàn. Dữ liệu minh họa không phải kết quả chính thức hoặc kết luận an toàn thực phẩm.</p></>}
 {dialog==='menu'&&canEditMenu&&<form onSubmit={e=>{e.preventDefault();if(!canEditMenu){setError('Tài khoản hiện tại không có quyền chỉnh sửa thực đơn.');return}const form=new FormData(e.currentTarget);const dishes=String(form.get('dishes')).split('\n').map(d=>d.trim()).filter(Boolean);if(saveMeal({...selected,dishes,servings:Number(form.get('servings'))})){setDialog(null);setNotice('Đã lưu bản nháp thực đơn trên thiết bị.')}}}><label>Danh sách món (mỗi dòng một món)<textarea name="dishes" defaultValue={selected.dishes.join('\n')} required maxLength={2000}/></label><label>Số suất dự kiến<input name="servings" type="number" defaultValue={selected.servings} min={1} max={100000} required/></label><p className="demo-note">Chỉnh sửa bản nháp minh họa trên thiết bị.</p><button className="primary full">Lưu bản nháp</button></form>}
 {dialog==='document'&&<form onSubmit={e=>{e.preventDefault();const form=new FormData(e.currentTarget);const expires=String(form.get('expires'));const next=[...documents,{id:crypto.randomUUID(),name:String(form.get('name')),subject:role==='central_kitchen'?'Bếp trung tâm An Tâm':school.name,expires,filename:pendingFile,status:(expires&&expires<new Date().toLocaleDateString('sv-SE')?'Hết hiệu lực':'Chưa xác minh') as LocalDocument['status']}];localStorage.setItem('demo-documents',JSON.stringify(next));setDocuments(next);setDialog(null);setNotice('Đã lưu thông tin giấy tờ trên thiết bị; file chưa tải lên.')}}><label>Loại/tên giấy tờ<input name="name" required maxLength={200} placeholder="Tên giấy tờ phù hợp cơ sở"/></label><label>Ngày hết hiệu lực (nếu có)<input name="expires" type="date"/></label><label>Chọn file minh họa<input type="file" accept="application/pdf,image/jpeg,image/png" required onChange={e=>{const f=e.target.files?.[0];if(f&&f.size>10*1024*1024){e.target.value='';setError('Dung lượng tối đa 10 MB.');setPendingFile('')}else{setPendingFile(f?.name??'');setError('')}}}/></label>{error&&<p className="error">{error}</p>}<p className="demo-note">Chỉ lưu tên file và thông tin khai báo. Chưa tải hoặc xác minh tài liệu.</p><button className="primary full" disabled={!pendingFile}>Lưu thông tin</button></form>}
 {dialog.startsWith('doc-')&&(()=>{const d=documents.find(d=>d.id===dialog.slice(4));return d&&<><h3>{d.name}</h3><div className="detail-row"><span>Đơn vị</span><strong>{d.subject}</strong></div><div className="detail-row"><span>File minh họa</span><strong>{d.filename}</strong></div><div className="detail-row"><span>Ngày hết hiệu lực</span><strong>{d.expires||'Chưa cung cấp'}</strong></div><span className="admin-status">{d.status}</span><p className="demo-note">Tài liệu chưa được tải lên hoặc xác minh. Không thể mở file từ thông tin minh họa này.</p></>})()}
 </AdminModal>}
 </div>
}
