import {useEffect,useMemo,useState} from 'react';
import {useQueryClient} from '@tanstack/react-query';
import {CalendarDays,ChevronLeft,ChevronRight,RefreshCw,Send,ShieldCheck,Utensils,Coffee,Cookie,CheckCircle2,Clock3,ClipboardList,Search,X,Plus,GripVertical,History} from 'lucide-react';
import {getStoredUser} from './lib/authApi';
import {createAndSubmitMealPlan,loadMealPlanWorkspace,loadMealPlanHistory,getMealServingDemand,manuallyLockMealServings} from './lib/mealPlanApi';
import type {MealAgeGroup,MealPlanRow,ApprovedDishOption,MealPlanRevisionHistory,MealServingDemand} from './lib/mealPlanApi';
import './RealBoardingMenuManager.css';
import MealDishQrHover from './MealDishQrHover';
type Props={selectedDate:string;onSelectDate?:(date:string)=>void;readOnly?:boolean};
type Meal='BREAKFAST'|'LUNCH'|'SNACK';
const meals:Array<{id:Meal;label:string;hint:string;icon:typeof Coffee}>=[
 {id:'BREAKFAST',label:'Ăn sáng',hint:'Bữa sáng',icon:Coffee},
 {id:'LUNCH',label:'Ăn trưa',hint:'Bữa chính',icon:Utensils},
 {id:'SNACK',label:'Ăn xế',hint:'Bữa phụ',icon:Cookie}
];
const weekdays=['Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7','Chủ nhật'];
const iso=(d:Date)=>d.toLocaleDateString('sv-SE');
const add=(s:string,n:number)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()+n);return iso(d)};
const monday=(s:string)=>{const d=new Date(s+'T12:00:00');d.setDate(d.getDate()-((d.getDay()+6)%7));return iso(d)};
const fmt=(s:string,year=false)=>new Date(s+'T12:00:00').toLocaleDateString('vi-VN',{day:'2-digit',month:'2-digit',...(year?{year:'numeric'}:{})});
const dateOf=(s:string)=>s.slice(0,10);
// Same Saturday 20:00 ICT cutoff as the backend (13:00 UTC).
const weeklyClose=(serviceDate:string)=>{
 const date=new Date(serviceDate+'T00:00:00.000Z');
 date.setUTCDate(date.getUTCDate()-((date.getUTCDay()+6)%7)-2);
 date.setUTCHours(13,0,0,0);
 return date.getTime();
};
// Keep menu filters independent from the week/date. Update storage synchronously
// on the user's actual selection: changing a week can unmount this component
// before a React effect has flushed its pending writes.
type MenuFilters={schoolId:string;ageId:string};
const filterKey=(userId:string)=>'cantinso:weekly-menu-filters:'+userId;
const filterCache=new Map<string,MenuFilters>();
const readFilters=(userId?:string):MenuFilters=>{
 if(!userId||typeof window==='undefined')return {schoolId:'',ageId:''};
 const cached=filterCache.get(userId);
 if(cached)return cached;
 try{
  const raw=sessionStorage.getItem(filterKey(userId)) ??
    localStorage.getItem(filterKey(userId));
  const value=JSON.parse(raw||'null');
  const filters={
    schoolId:typeof value?.schoolId==='string'?value.schoolId:'',
    ageId:typeof value?.ageId==='string'?value.ageId:'',
  };
  if(raw)filterCache.set(userId,filters);
  return filters;
 }catch{return {schoolId:'',ageId:''}}
};
const writeFilters=(userId:string|undefined,filters:MenuFilters)=>{
 if(!userId||typeof window==='undefined')return;
 filterCache.set(userId,filters);
 try{sessionStorage.setItem(filterKey(userId),JSON.stringify(filters))}
 catch{/* Keep the in-memory value when storage is disabled. */}
};
export default function RealBoardingMenuManager({selectedDate,onSelectDate}:Props){
 const queryClient=useQueryClient();
 const user=getStoredUser(),isReceiver=user?.role==='SCHOOL_KITCHEN'&&!user.kitchenId,isKitchen=(user?.role==='CENTRAL_KITCHEN'||user?.role==='SCHOOL_KITCHEN')&&!isReceiver,isWardAdmin=user?.role==='UBND_ADMIN';
 const [loading,setLoading]=useState(true),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
 const [demand,setDemand]=useState<MealServingDemand|null>(null),[demandOpen,setDemandOpen]=useState(false),[demandBusy,setDemandBusy]=useState(false),[demandError,setDemandError]=useState('');
 const [demandTab,setDemandTab]=useState<'dishes'|'ingredients'>('dishes'),[demandSearch,setDemandSearch]=useState(''),[showUnusedDishes,setShowUnusedDishes]=useState(true);
 const [historyPlan,setHistoryPlan]=useState<{id:string;date:string;meal:string;school:string}|null>(null),[historyRows,setHistoryRows]=useState<MealPlanRevisionHistory[]>([]),[historyLoading,setHistoryLoading]=useState(false),[historyError,setHistoryError]=useState('');
 const [groups,setGroups]=useState<MealAgeGroup[]>([]),[plans,setPlans]=useState<MealPlanRow[]>([]),[schools,setSchools]=useState<Array<{id:string;name:string}>>([]),[dishes,setDishes]=useState<ApprovedDishOption[]>([]);
 const [schoolId,setSchoolId]=useState(()=>readFilters(user?.id).schoolId||user?.schoolId||''),
  [ageId,setAgeId]=useState(()=>readFilters(user?.id).ageId),
  [week,setWeek]=useState(add(monday(selectedDate),7)),[chosen,setChosen]=useState<Record<string,string[]>>({}),[picker,setPicker]=useState<string|null>(null),[dishQuery,setDishQuery]=useState('');
 const chooseSchool=(nextSchool:string)=>{
  writeFilters(user?.id,{schoolId:nextSchool,ageId});
  setSchoolId(nextSchool);setChosen({});
 };
 const chooseAge=(nextAge:string)=>{
  writeFilters(user?.id,{schoolId,ageId:nextAge});
  setAgeId(nextAge);setChosen({});
 };
 const refresh=async(silent=false)=>{if(!silent){setLoading(true);setError('')}try{const d=await loadMealPlanWorkspace();setGroups(d.ageGroups);setPlans(d.plans);setSchools(d.schools);setDishes(d.dishes);
  // Changing the displayed week must not reset these filters. Fall back only
  // when the previously selected school/age is no longer in the allowed list.
  setSchoolId(prev=>d.schools.some(row=>row.id===prev)?prev:
    (d.schools.find(row=>row.id===user?.schoolId)?.id??d.schools[0]?.id??''));
  setAgeId(prev=>d.ageGroups.some(row=>row.id===prev)?prev:(d.ageGroups[0]?.id??''))}catch(e){setError(e instanceof Error?e.message:'Không tải được dữ liệu thực đơn.')}finally{if(!silent)setLoading(false)}};
 useEffect(()=>{void refresh()},[]);
 useEffect(()=>{const timer=setInterval(()=>void refresh(true),60_000);return ()=>clearInterval(timer)},[schoolId,ageId]);
 useEffect(()=>{
   const onBusinessUpdate=()=>{void refresh(true)};
   window.addEventListener('cantinso:business-updated',onBusinessUpdate);
   return ()=>window.removeEventListener('cantinso:business-updated',onBusinessUpdate);
 },[schoolId,ageId]);
 const days=useMemo(()=>Array.from({length:7},(_,i)=>add(week,i)),[week]);
 // A day/meal can have several age-specific revisions. Select the newest revision
 // for the chosen age group rather than blindly taking the plan's newest revision.
 const revisionForAge=(p:MealPlanRow)=>p.revisions.find(r=>r.ageGroups.some(row=>row.ageGroup.id===ageId));
 const visible=plans.filter(p=>(!schoolId||p.schoolId===schoolId)&&dateOf(p.serviceDate)>=days[0]!&&dateOf(p.serviceDate)<=days[6]&&!!revisionForAge(p));
 const schoolDishes=dishes.filter(d=>d.schoolId===schoolId),available=schoolDishes.filter(d=>!!d.ageBand&&d.ageBand===groups.find(g=>g.id===ageId)?.code),pickerDishes=available.filter(d=>!dishQuery.trim()||d.name.toLocaleLowerCase('vi').includes(dishQuery.trim().toLocaleLowerCase('vi'))),find=(date:string,meal:Meal)=>visible.find(p=>dateOf(p.serviceDate)===date&&p.mealType===meal);
 const submit=async(date:string,meal:Meal)=>{
  const key=date+':'+meal;setBusy(true);setError('');setNotice('');
  try{
    const ids=chosen[key]??[];
    if(!schoolId||!ageId||ids.length<4||ids.length>5)throw new Error('Chọn trường, nhóm lớp và đủ 4–5 món cho mỗi bữa.');
    await createAndSubmitMealPlan({schoolId,serviceDate:date,mealType:meal,ageGroupId:ageId,dishVersionIds:ids});
    setNotice('Đã công bố thực đơn ngày '+fmt(date)+' để phụ huynh lựa chọn.');
    await refresh();await queryClient.invalidateQueries({queryKey:['meal-plan-status-banner']});
  }catch(e){setError(e instanceof Error?e.message:'Không thể công bố thực đơn.')}finally{setBusy(false)}
 };
 const openDemand=async(p:MealPlanRow)=>{
  setDemandOpen(true);setDemandBusy(true);setDemand(null);setDemandError('');setDemandTab('dishes');setDemandSearch('');setShowUnusedDishes(true);
  try{setDemand(await getMealServingDemand(p.id))}
  catch(e){setDemandError(e instanceof Error?e.message:'Không tải được số suất đăng ký.')}
  finally{setDemandBusy(false)}
 };
 const confirmDemand=async()=>{
  if(!demand || demand.locked || demandBusy)return;
  const warning='BẾP CHỐT SỚM SỐ SUẤT\n\n'
    +'Số suất đang chọn: '+demand.totalSelected+' suất.\n'
    +'Hệ thống sẽ khóa đăng ký ngay cho bữa này. Phụ huynh không thể chọn hoặc đổi món sau khi Bếp chốt.\n'
    +'Nếu không chốt, hệ thống vẫn tự chốt lúc 20:00 thứ Bảy trước tuần phục vụ.\n\n'
    +'Bạn xác nhận chốt ngay?';
  if(!window.confirm(warning))return;
  setDemandBusy(true);setDemandError('');
  try{
    await manuallyLockMealServings(demand.mealPlanId);
    setDemand(await getMealServingDemand(demand.mealPlanId));
    setNotice('Bếp đã chốt số suất thủ công. Dự trù nguyên liệu đã sẵn sàng; chưa trừ tồn kho.');
    await refresh(true);
  }catch(e){
    setDemandError(e instanceof Error?e.message:'Không thể chốt số suất.');
    try{setDemand(await getMealServingDemand(demand.mealPlanId))}catch{/* Preserve original error. */}
  }finally{setDemandBusy(false)}
 };
 const openHistory=async(p:MealPlanRow)=>{setHistoryPlan({id:p.id,date:dateOf(p.serviceDate),meal:p.mealType,school:p.school?.name??''});setHistoryRows([]);setHistoryError('');setHistoryLoading(true);try{const result=await loadMealPlanHistory(p.id);setHistoryRows(result.revisions)}catch(e){setHistoryError(e instanceof Error?e.message:'Không tải được lịch sử phiên bản.')}finally{setHistoryLoading(false)}};
 const shift=(n:number)=>{const v=add(week,n*7);setWeek(v);onSelectDate?.(v)};
 const today=iso(new Date()),approvedCount=available.length,submittedCount=visible.filter(p=>revisionForAge(p)?.status==='SUBMITTED').length,approvedPlans=visible.filter(p=>revisionForAge(p)?.status==='APPROVED').length;
 const firstNextWeek=add(monday(today),7);
 return <section className="real-menu">
  <header className="real-menu-head"><div><span className="real-eyebrow"><CalendarDays size={14}/> KHÔNG GIAN ĐIỀU PHỐI BỮA ĂN</span><h2>Thực đơn & bữa ăn</h2><p>{isReceiver?'Theo dõi thực đơn do Bếp công bố cho trường được phân công.':isKitchen?'Lập thực đơn tuần kế tiếp với 4–5 món cho mỗi bữa. Phụ huynh chọn trước 20:00 thứ Bảy; hệ thống tự động chốt số suất cả tuần, Bếp có thể chốt sớm hoặc để hệ thống tự chốt.':isWardAdmin?'Theo dõi thực đơn đã công bố của các trường thuộc phường.':'Theo dõi thực đơn do Bếp công bố, không cần phê duyệt từng món.'}</p></div><button onClick={()=>void refresh()} disabled={loading}><RefreshCw size={15}/> Làm mới dữ liệu</button></header>
  <div className="real-summary">
   <div className="real-summary-intro"><span className="real-summary-icon"><ClipboardList size={20}/></span><div><strong>{isKitchen?'Lập lịch tuần kế tiếp':isReceiver?'Thực đơn đã công bố của trường':'Tình hình thực đơn trong tuần'}</strong><small>{isReceiver?'Chỉ xem thực đơn của trường mình.':isKitchen?'Công bố trước 20:00 thứ Bảy; hệ thống tự chốt lúc 20:00 thứ Bảy; Bếp cũng có thể chủ động chốt sớm.':isWardAdmin?'Chỉ hiển thị thực đơn đã công bố.':'Dữ liệu đồng bộ từ lịch thực đơn Bếp.'}</small></div></div>
   <div className="real-stat"><strong>{isKitchen?approvedCount:visible.length}</strong><span>{isKitchen?'Món trong thư viện':'Lịch bữa ăn'}</span></div>
   <div className="real-stat"><strong>{submittedCount}</strong><span>Lịch cũ chờ xử lý</span></div>
   <div className="real-stat"><strong>{approvedPlans}</strong><span>Đã công bố</span></div>
  </div>
  {error&&<div className="real-error" role="alert">{error}</div>}{notice&&<div className="real-notice" role="status"><CheckCircle2 size={16}/>{notice}</div>}
  <div className="real-toolbar">
   <div className="real-filters">{(isKitchen||isWardAdmin)&&<label>{isWardAdmin?'Trường trong phường':'Trường phục vụ'}<select value={schoolId} onChange={e=>chooseSchool(e.target.value)}>{schools.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>}<label>Nhóm tuổi<select value={ageId} onChange={e=>chooseAge(e.target.value)}>{groups.map(g=><option key={g.id} value={g.id}>{g.name}</option>)}</select></label></div>
   <div className="real-week"><button onClick={()=>shift(-1)} aria-label="Tuần trước"><ChevronLeft/></button><strong><CalendarDays size={17}/>{fmt(week)} – {fmt(days[6]!,true)}</strong><button onClick={()=>shift(1)} aria-label="Tuần sau"><ChevronRight/></button><button className="real-today" onClick={()=>{const v=firstNextWeek;setWeek(v);onSelectDate?.(v)}}>Tuần kế tiếp</button></div>
  </div>
  {!loading&&isKitchen&&<div className="real-approved"><ShieldCheck/><div><strong>Thư viện món ăn của Bếp</strong><small>{approvedCount} phiên bản món trong thư viện Bếp · {available.length} món phù hợp nhóm tuổi đang chọn</small></div>{!approvedCount&&<p>Chưa có món phù hợp nhóm lớp. Hãy tạo công thức món trong thư viện Bếp.</p>}</div>}
  {loading?<div className="real-empty"><RefreshCw size={20}/>Đang đồng bộ dữ liệu thực đơn…</div>:<div className="real-table-wrap"><table className="real-table"><thead><tr><th className="real-corner">Bữa ăn</th>{days.map((d,i)=><th key={d} className={'real-day real-day-'+i+(d===today?' is-today':'')}><span>{weekdays[i]}</span><strong>{fmt(d)}</strong><small>{d===today?'Hôm nay':i===6?'Cuối tuần':i<((new Date(today+'T12:00:00').getDay()+6)%7)?'Lịch trong tuần':'Kế hoạch'}</small></th>)}</tr></thead><tbody>{meals.map(m=>{const Icon=m.icon;return <tr key={m.id}><th className={'real-meal real-meal-'+m.id}><span className="real-meal-icon"><Icon size={20}/></span><strong>{m.label}</strong><small>{m.hint}</small></th>{days.map(date=>{const p=find(date,m.id),r=p?revisionForAge(p):undefined,key=date+':'+m.id,pending=r?.status==='SUBMITTED';return <td key={key}>{p&&r?<article className="real-card real-card--published"><div className="real-card-top"><b className={'real-status '+(r.status==='APPROVED'?'ok':pending?'wait':r.status==='RETURNED'?'back':'')}>{r.status==='APPROVED'?<><CheckCircle2 size={12}/> Đã công bố</>:pending?<><Clock3 size={12}/> Chờ duyệt</>:r.status==='RETURNED'?'Cần điều chỉnh':'Bản nháp'}</b><div className="real-card-tools"><small>PHIÊN BẢN {r.revisionNo}</small><button type="button" className="real-history-trigger" onClick={()=>void openHistory(p)} title="Xem lịch sử các phiên bản"><History size={13}/> Lịch sử</button></div></div><div className={'real-serving-summary '+(p.servingLock?'is-final':'is-pending')}>
  {p.servingLock
    ? <><CheckCircle2 size={15}/><strong>{(p.servingLock.snapshot.items??[]).filter(item=>r.items.some(menuItem=>menuItem.id===item.revisionItemId)).reduce((sum,item)=>sum+item.servings,0).toLocaleString('vi-VN')}</strong><span>suất đã chốt</span></>
    : <><Clock3 size={15}/><span>Đang nhận đăng ký</span><small>{r.items.reduce((sum,item)=>sum+(item._count?.parentChoices??0),0).toLocaleString('vi-VN')} lượt chọn tạm tính</small></>}
  </div><div className="real-dish-list">{r.items.map((it,i)=><MealDishQrHover key={it.id??i} itemId={r.status==='APPROVED'?it.id:''} ageGroupId={ageId} dishName={it.dishVersion.dish.name}><div className="real-dish" tabIndex={0} aria-label={`Xem chi tiết món ${it.dishVersion.dish.name}`}><span className="real-dish-icon"><Utensils size={15}/></span><span className="real-dish-summary"><strong>{it.dishVersion.dish.name}</strong><small>{p.servingLock ? 'Đã chốt: '+(p.servingLock.snapshot.items?.find(item=>item.revisionItemId===it.id)?.servings??0)+' suất' : 'Đã đăng ký: '+(it._count?.parentChoices??0)+' lượt (tạm tính)'} · v{it.dishVersion.versionNo}</small></span><div className="real-dish-card-content"><strong className="real-dish-preview-title">{it.dishVersion.dish.name}</strong><div className="real-dish-preview-meta"><span>Phiên bản v{it.dishVersion.versionNo}</span><span>{'Món để phụ huynh chọn'}</span>{typeof it.dishVersion.recipeSnapshot?.portionWeightGrams==='number'&&<span>{Number(it.dishVersion.recipeSnapshot.portionWeightGrams).toLocaleString('vi-VN')} g/suất</span>}</div><div className="real-dish-preview-heading">Thành phần công thức</div>{it.dishVersion.ingredients?.length?<ul>{it.dishVersion.ingredients.map((ingredient,index)=><li key={index}><span>{ingredient.ingredient.name}</span><b>{Number(ingredient.quantity).toLocaleString('vi-VN')} {ingredient.unitCode}</b></li>)}</ul>:<small className="real-dish-preview-empty">Chưa có thông tin nguyên liệu trong dữ liệu món.</small>}</div></div></MealDishQrHover>)}</div>{isKitchen && r.status==='APPROVED' && <button type="button" className="real-open-picker real-demand-trigger" onClick={()=>void openDemand(p)}><ClipboardList size={14}/> Xem đăng ký / Chốt số suất</button>}{r.status==='RETURNED'&&r.decisionNote&&<small className="real-decision-note">Ý kiến BGH: {r.decisionNote}</small>}</article>:isKitchen&&date>=firstNextWeek&&Date.now()<weeklyClose(date)?<article className="real-editor real-editor--refined">
  <div className="real-editor-heading">
    <span className="real-editor-icon"><Utensils size={16}/></span>
    <div><strong>Lập thực đơn</strong><small>{fmt(date)} · {m.label}</small></div>
    <b className="real-status">Chưa lập</b>
  </div>
  <div className="real-pick-heading"><strong>Món trong bữa</strong><small>{(chosen[key]??[]).length}/5 món · tối thiểu 4</small></div>
  {(chosen[key]??[]).length>0?
    <div className="real-selected-dishes" onDragOver={e=>e.preventDefault()} onDrop={e=>{e.preventDefault();const id=e.dataTransfer.getData('text/plain');if(id&&available.some(d=>d.versionId===id)&&(chosen[key]??[]).length<5)setChosen(x=>({...x,[key]:(x[key]??[]).includes(id)?x[key]??[]:[...(x[key]??[]),id]}))}}>
      {(chosen[key]??[]).map((id,index)=>{const d=available.find(item=>item.versionId===id);return d?<div className="real-selected-dish" key={id}>
        <span className="real-selected-number">{index+1}</span>
        <span><strong title={d.name}>{d.name}</strong><small>Phiên bản {d.versionNo}</small></span>
        <button type="button" aria-label={'Bỏ '+d.name} onClick={()=>setChosen(x=>({...x,[key]:(x[key]??[]).filter(v=>v!==id)}))}><X size={14}/></button>
      </div>:null})}
    </div>
    :<div className="real-editor-empty"><Utensils size={16}/><span>Chưa chọn món ăn</span></div>}
  <button type="button" className="real-open-picker" onClick={()=>{setPicker(key);setDishQuery('')}}><Plus size={15}/> {(chosen[key]??[]).length?'Thêm món':'Chọn món ăn'}</button>
  <button className="real-send" disabled={busy||available.length<4||(chosen[key]??[]).length<4||(chosen[key]??[]).length>5} onClick={()=>void submit(date,m.id)}><Send size={14}/> Công bố thực đơn</button>
</article>:<div className="real-none"><span className="real-none-icon"><CalendarDays size={19}/></span><strong>{isKitchen&&date>=firstNextWeek&&Date.now()>=weeklyClose(date)?'Đã hết hạn công bố':'Chưa có thực đơn'}</strong><small>{isKitchen&&date>=firstNextWeek&&Date.now()>=weeklyClose(date)?'Thực đơn tuần này đã khóa lúc 20:00 thứ Bảy trước đó.':'Chưa nhận được lịch bữa ăn cho ngày này'}</small></div>}</td>})}</tr>})}</tbody></table></div>}
  {demandOpen&&<div className="real-history-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget&&!demandBusy)setDemandOpen(false)}}>
    <section className="real-history-modal real-demand-modal" role="dialog" aria-modal="true" aria-label="Danh sách đăng ký và chốt số suất">
      <header><div><span><ClipboardList size={15}/> ĐĂNG KÝ MÓN ĂN</span><h3>Danh sách đăng ký</h3>
        <p>{demand?fmt(demand.date,true)+' · '+(meals.find(m=>m.id===demand.mealType)?.label??demand.mealType):'Đang tải dữ liệu'}</p></div>
        <button type="button" aria-label="Đóng" disabled={demandBusy} onClick={()=>setDemandOpen(false)}><X/></button>
      </header>
      {demandBusy&&!demand?<div className="real-history-empty">Đang tổng hợp lượt chọn từ phụ huynh…</div>:null}
      {demandError&&<div className="real-error real-demand-error" role="alert">{demandError}</div>}
      {demand&&<div className="real-demand-body">
        <div className="real-demand-overview">
          <div className="real-demand-primary-stat"><small>{demand.locked?'SỐ SUẤT ĐÃ CHỐT':'TỔNG SUẤT ĐÃ ĐĂNG KÝ'}</small>
            <strong>{(demand.locked?demand.lock?.snapshot.totalSelected??demand.totalSelected:demand.totalSelected).toLocaleString('vi-VN')} <span>suất</span></strong>
            <span className={'real-demand-state'+(demand.locked?' is-locked':'')}>{demand.locked?'Đã chốt':'Đang cập nhật'}</span>
          </div>
          <div className="real-demand-metrics">
            <div><small>Món có người chọn</small><strong>{(demand.locked?demand.lock?.snapshot.items??[]:demand.items).filter(item=>item.servings>0).length}</strong></div>
            <div><small>Tổng lựa chọn</small><strong>{(demand.locked?demand.lock?.snapshot.items??[]:demand.items).length}</strong></div>
          </div>
        </div>
        <div className="real-demand-deadline"><Clock3 size={16}/><span>Hệ thống tự chốt: <strong>{new Date(demand.deadline).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit',year:'numeric'})}</strong></span></div>
        {demand.locked&&demand.lock&&<div className="real-demand-locked-time"><CheckCircle2 size={15}/> {demand.lock.lockedById?'Bếp đã chốt lúc':'Hệ thống tự động chốt lúc'} {new Date(demand.lock.lockedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'})}</div>}
        {demand.excludedSelections>0&&<div className="real-error" role="alert">{demand.excludedSelections} lượt chọn không hợp lệ đã được loại khỏi tổng số suất. Kiểm tra các lượt chọn trước khi chốt sớm.</div>}
        {!demand.locked&&demand.totalSelected===0&&<div className="real-demand-empty-note">Chưa có lượt chọn hợp lệ. Hệ thống không tự tạo suất dự phòng.</div>}
        <div className="real-demand-tabs" role="tablist" aria-label="Chi tiết đăng ký">
          <button type="button" role="tab" aria-selected={demandTab==='dishes'} className={demandTab==='dishes'?'is-active':''} onClick={()=>{setDemandTab('dishes');setDemandSearch('')}}>Món ăn <span>{(demand.locked?demand.lock?.snapshot.items??[]:demand.items).length}</span></button>
          <button type="button" role="tab" aria-selected={demandTab==='ingredients'} className={demandTab==='ingredients'?'is-active':''} onClick={()=>{setDemandTab('ingredients');setDemandSearch('')}}>Nguyên liệu <span>{(demand.locked?demand.lock?.snapshot.ingredients??[]:demand.ingredients).filter(line=>line.quantity>0).length}</span></button>
        </div>
        <div className="real-demand-panel" role="tabpanel">
          <div className="real-demand-panel-toolbar">
            <label className="real-demand-search"><Search size={16}/><input value={demandSearch} onChange={e=>setDemandSearch(e.target.value)} placeholder={demandTab==='dishes'?'Tìm tên món ăn...':'Tìm nguyên liệu...'} aria-label={demandTab==='dishes'?'Tìm món ăn':'Tìm nguyên liệu'}/></label>
            {demandTab==='dishes'&&<label className="real-demand-checkbox"><input type="checkbox" checked={showUnusedDishes} onChange={e=>setShowUnusedDishes(e.target.checked)}/> Hiện món 0 suất</label>}
          </div>
          {demandTab==='dishes'?<div className="real-demand-table-scroll">
            <table className="real-demand-table"><thead><tr><th>Món ăn đã công bố</th><th className="real-demand-num">Đăng ký</th><th className="real-demand-share">Tỷ lệ</th></tr></thead>
              <tbody>{(demand.locked?demand.lock?.snapshot.items??[]:demand.items)
                .filter(item=>(showUnusedDishes||item.servings>0)&&item.name.toLocaleLowerCase('vi-VN').includes(demandSearch.toLocaleLowerCase('vi-VN').trim()))
                .map((item,i)=><tr key={item.revisionItemId}><td><span className="real-demand-dish-name"><span className="real-demand-index">{i+1}</span>{item.name}</span></td>
                  <td className="real-demand-num"><strong className={item.servings===0?'is-zero':''}>{item.servings.toLocaleString('vi-VN')} suất</strong></td>
                  <td className="real-demand-share"><div className="real-demand-progress"><span style={{width:`${(demand.locked?demand.lock?.snapshot.totalSelected??demand.totalSelected:demand.totalSelected)>0?Math.min(100,item.servings/(demand.locked?demand.lock?.snapshot.totalSelected??demand.totalSelected:demand.totalSelected)*100):0}%`}}/></div></td></tr>)}
              </tbody>
            </table>
          </div>:<div className="real-demand-table-scroll">
            <table className="real-demand-table"><thead><tr><th>Nguyên liệu cần chuẩn bị</th><th className="real-demand-num">Số lượng</th></tr></thead>
              <tbody>{(demand.locked?demand.lock?.snapshot.ingredients??[]:demand.ingredients)
                .filter(line=>line.quantity>0&&line.name.toLocaleLowerCase('vi-VN').includes(demandSearch.toLocaleLowerCase('vi-VN').trim()))
                .sort((a,b)=>a.name.localeCompare(b.name,'vi'))
                .map(line=><tr key={line.ingredientId+line.unitCode}><td>{line.name}</td><td className="real-demand-num"><strong>{line.quantity.toLocaleString('vi-VN',{maximumFractionDigits:2})} {line.unitCode}</strong></td></tr>)}
              </tbody>
            </table>
          </div>}
          {demandTab==='ingredients'&&<p className="real-demand-footnote">Dự trù theo công thức và lượt chọn. Chưa trừ kho, chưa cộng hao hụt hoặc suất dự phòng.</p>}
          {demandTab==='dishes'&&<p className="real-demand-footnote">Mỗi học sinh chỉ được đăng ký một món cho một bữa ăn.</p>}
        </div>
      </div>}
      <footer><span>{demand?.locked?(demand.lock?.lockedById?'Đã chốt thủ công trước đây':'Hệ thống đã tự động chốt'):demand?.canLock?'Đến hạn tự chốt · đang đồng bộ':'Bếp có thể chốt sớm · Tự chốt 20:00 thứ Bảy'}</span>
        <div className="real-demand-footer-actions">
          {demand&&!demand.locked&&<button type="button" className="real-demand-confirm" disabled={demandBusy||new Date(demand.date+'T00:00:00+07:00').getTime()<=Date.now()} onClick={()=>void confirmDemand()}><CheckCircle2 size={16}/> Chốt số suất ngay</button>}
          <button type="button" className="real-demand-close" onClick={()=>setDemandOpen(false)} disabled={demandBusy}>Đóng</button>
        </div>
      </footer>
    </section>
  </div>}
  {historyPlan&&<div className="real-history-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setHistoryPlan(null)}}><section className="real-history-modal" role="dialog" aria-modal="true" aria-label="Lịch sử phiên bản thực đơn">
   <header><div><span><History size={15}/> THEO DÕI THAY ĐỔI</span><h3>Lịch sử phiên bản</h3><p>{historyPlan.school?historyPlan.school+' · ':''}{fmt(historyPlan.date,true)} · {({BREAKFAST:'Ăn sáng',LUNCH:'Ăn trưa',DINNER:'Ăn tối',SNACK:'Ăn xế'} as Record<string,string>)[historyPlan.meal]??historyPlan.meal}</p></div><button type="button" aria-label="Đóng lịch sử" onClick={()=>setHistoryPlan(null)}><X/></button></header>
   {historyLoading?<div className="real-history-empty"><RefreshCw size={18}/>Đang tải lịch sử…</div>:historyError?<div className="real-history-empty">{historyError}</div>:<div className="real-history-list">{historyRows.length?historyRows.map(row=><article className="real-history-item" key={row.id}>
    <div className="real-history-item-head"><strong>Phiên bản {row.revisionNo}</strong><b className={'real-status '+(row.status==='APPROVED'?'ok':row.status==='SUBMITTED'?'wait':row.status==='RETURNED'?'back':'')}>{row.status==='APPROVED'?'Đã công bố':row.status==='SUBMITTED'?'Chờ duyệt':row.status==='RETURNED'?'Cần điều chỉnh':'Bản nháp'}</b></div>
    <div className="real-history-meta"><span>Tạo lúc: {new Date(row.createdAt).toLocaleString('vi-VN')}</span><span>Người lập: {row.proposedBy?.fullName??'Không rõ'}</span>{row.decidedAt&&<span>Đã xử lý: {new Date(row.decidedAt).toLocaleString('vi-VN')} · {row.decidedBy?.fullName??'Ban Giám hiệu'}</span>}</div>
    <div className="real-history-dishes"><strong>Nội dung phiên bản ({row.items.length} món)</strong><ul>{row.items.map((item,index)=><li key={index}>{item.dishVersion.dish.name}<small> · v{item.dishVersion.versionNo}</small></li>)}</ul>{row.ageGroups.map(g=><small key={g.ageGroup.id}>{g.ageGroup.name}{g.plannedServings>0?' · '+g.plannedServings.toLocaleString('vi-VN')+' suất (lịch cũ)':''}</small>)}</div>
    {row.decisionNote&&<p className="real-history-note">Ý kiến duyệt: {row.decisionNote}</p>}{row.events?.length>0&&<div className="real-history-events"><strong>Diễn biến xử lý</strong>{row.events.map((event,index)=><div key={index}><span>{event.eventType==='SUBMITTED'?'Gửi duyệt (lịch cũ)':event.eventType==='APPROVED'?'Đã công bố':event.eventType==='RETURNED'?'Trả lại':'Cập nhật'}</span><small>{new Date(event.occurredAt).toLocaleString('vi-VN')} · {event.actor?.fullName??event.actor?.role??'Hệ thống'}{event.note?' · '+event.note:''}</small></div>)}</div>}
   </article>):<div className="real-history-empty">Chưa có dữ liệu lịch sử phiên bản.</div>}</div>}
   <footer><span>{historyRows.length} phiên bản được lưu</span><button type="button" onClick={()=>setHistoryPlan(null)}>Đóng</button></footer></section></div>}
  {picker&&<div className="real-picker-backdrop" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setPicker(null)}}><section className="real-picker" role="dialog" aria-modal="true" aria-label="Thư viện món của Bếp"><header><div><span><ShieldCheck size={15}/> THƯ VIỆN MÓN ĂN CỦA BẾP</span><h3>Chọn món cho thực đơn</h3><p>Đang lọc theo nhóm tuổi: <strong>{groups.find(g=>g.id===ageId)?.name??'Chưa chọn nhóm tuổi'}</strong>. Chỉ hiển thị món của Bếp phù hợp nhóm lớp.</p></div><button type="button" aria-label="Đóng thư viện" onClick={()=>setPicker(null)}><X/></button></header><label className="real-picker-search"><Search size={17}/><input autoFocus value={dishQuery} onChange={e=>setDishQuery(e.target.value)} placeholder="Tìm tên món ăn trong nhóm tuổi đang chọn..."/></label><div className="real-picker-list">{pickerDishes.length?pickerDishes.map(d=>{const isSelected=(chosen[picker]??[]).includes(d.versionId);return <article key={d.versionId} className={isSelected?'is-selected':''} draggable={!isSelected} onDragStart={e=>{e.dataTransfer.setData('text/plain',d.versionId);e.dataTransfer.effectAllowed='copy'}}><span className="real-picker-grip"><GripVertical size={17}/></span><div><strong>{d.name}</strong><small>Phiên bản v{d.versionNo} · {d.portionWeightGrams ? `${d.portionWeightGrams.toLocaleString('vi-VN')} g/suất · ` : ''}{groups.find(g=>g.code===d.ageBand)?.name??groups.find(g=>g.id===ageId)?.name??'Đúng nhóm tuổi đang lọc'} · Món của Bếp</small></div>{isSelected?<b><CheckCircle2 size={16}/> Đã thêm</b>:<button type="button" disabled={(chosen[picker]??[]).length>=5} onClick={()=>setChosen(x=>({...x,[picker]:[...(x[picker]??[]),d.versionId]}))}><Plus size={15}/> Thêm</button>}</article>}):<div className="real-picker-empty">Không tìm thấy món phù hợp nhóm lớp.</div>}</div><footer><span>{(chosen[picker]??[]).length} món đã chọn</span><button type="button" onClick={()=>setPicker(null)}>Hoàn tất</button></footer></section></div>}
  <footer><ShieldCheck size={14}/> Dữ liệu thực tế từ hệ thống · {isWardAdmin?'Phạm vi dữ liệu: các trường thuộc phường được phân công · Chế độ chỉ xem':'Thực đơn do Bếp công bố để phụ huynh lựa chọn'} · Lịch tuần hiển thị từ Thứ 2 đến Chủ nhật.</footer>
 </section>;
}
