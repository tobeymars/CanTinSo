import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CalendarDays, ChevronLeft, ChevronRight, GraduationCap, Utensils, Coffee, Cookie, CheckCircle2 } from 'lucide-react';
import { getMyChildren } from './lib/authApi';
import { getParentWeeklyMenu, chooseStudentMeal } from './lib/mealPlanApi';
import MealDishQrHover from './MealDishQrHover';
import { addDays, mondayOfWeek, weekFromMonday } from './lib/boardingMenu';
import { compactDateLabel } from './lib/dates';
import './ParentWeeklyMenu.css';

const mealLabels:Record<string,string>={BREAKFAST:'Bữa sáng',LUNCH:'Bữa trưa',SNACK:'Bữa xế',DINNER:'Bữa tối'};
const order=['BREAKFAST','LUNCH','SNACK'];
const mealIcons={BREAKFAST:Coffee,LUNCH:Utensils,SNACK:Cookie} as const;
const dayLabels=['Thứ 2','Thứ 3','Thứ 4','Thứ 5','Thứ 6','Thứ 7','Chủ nhật'];

type Props={ schoolId:string; selectedDate:string; onSelectDate:(date:string)=>void };
export default function ParentWeeklyMenu({schoolId,selectedDate,onSelectDate}:Props){
 const [monday,setMonday]=useState(() => mondayOfWeek(addDays(selectedDate,7)));
 const childrenQuery=useQuery({queryKey:['parent-verified-children'],queryFn:getMyChildren,staleTime:30000});
 const children=useMemo(()=>childrenQuery.data?.filter(child=>child.schoolId===schoolId)??[],[childrenQuery.data,schoolId]);
 const [studentId,setStudentId]=useState('');
 const [savingItem,setSavingItem]=useState<string | null>(null);
 const [choiceError,setChoiceError]=useState('');
 const [choiceNotice,setChoiceNotice]=useState('');
 const selected=children.find(child=>child.id===studentId)??children[0]??null;
 useEffect(()=>{
  if(selected?.id!==studentId)setStudentId(selected?.id??'');
 },[selected?.id,studentId]);
 const menuQuery=useQuery({
  queryKey:['parent-weekly-menu',selected?.id,monday],
  queryFn:()=>getParentWeeklyMenu(selected!.id,monday),
  enabled:!!selected?.id,
  staleTime:10000,
  refetchInterval:30000,
 });
 const days=weekFromMonday(monday);
 const entries=menuQuery.data?.days??[];
 const byDate=useMemo(()=>{
  const result=new Map<string,typeof entries>();
  for(const item of entries)result.set(item.date,[...(result.get(item.date)??[]),item]);
  return result;
 },[entries]);
 const changeWeek=(delta:number)=>setMonday(value=>addDays(value,delta*7));
 const choose = async(mealPlanId:string,itemId:string) => {
  if (!selected) return;
  setSavingItem(itemId);setChoiceError('');setChoiceNotice('');
  try {
   await chooseStudentMeal(selected.id,mealPlanId,itemId);
   await menuQuery.refetch();
   setChoiceNotice('Đã lưu lựa chọn món ăn cho '+selected.name+'.');
  } catch (error) {
   setChoiceError(error instanceof Error ? error.message : 'Không thể lưu lựa chọn món ăn.');
  } finally { setSavingItem(null); }
 };
 return <section className="parent-weekly-menu" aria-labelledby="parent-week-title">
  <header className="parent-weekly-head">
   <div><span className="parent-weekly-kicker"><CalendarDays size={15}/> THỰC ĐƠN TUẦN ĐỂ PHỤ HUYNH CHỌN</span>
    <h2 id="parent-week-title">Thực đơn tuần của con</h2>
    <p>{compactDateLabel(days[0]!)} – {compactDateLabel(days[6]!)} · Lên trước một tuần</p></div>
   <div className="parent-weekly-navigation">
    <button type="button" aria-label="Tuần trước" onClick={()=>changeWeek(-1)}><ChevronLeft size={18}/></button>
    <span>Chọn tuần</span>
    <button type="button" aria-label="Tuần sau" onClick={()=>changeWeek(1)}><ChevronRight size={18}/></button>
   </div>
  </header>
  {childrenQuery.isLoading?<p className="parent-weekly-state" role="status">Đang tải học sinh được liên kết…</p>:
   childrenQuery.isError?<div className="parent-weekly-state error"><AlertCircle size={18}/> Không tải được danh sách học sinh. <button onClick={()=>void childrenQuery.refetch()}>Thử lại</button></div>:
   !children.length?<div className="parent-weekly-state"><GraduationCap size={21}/> Chưa có học sinh được xác minh tại trường này. Vui lòng liên hệ BGH.</div>:
   <>
    <div className="parent-weekly-student-bar">
     <label htmlFor="parent-week-student">Học sinh đang xem
      <select id="parent-week-student" value={selected?.id??''} onChange={e=>setStudentId(e.target.value)}>
       {children.map(child=><option key={child.id} value={child.id}>{child.name} · {child.classroom?.name??'Chưa xếp lớp'}</option>)}
      </select>
     </label>
     <div className="parent-weekly-group"><GraduationCap size={16}/>
      {menuQuery.data?.ageGroup?.name??'Chưa xác định nhóm lớp'}
     </div>
    </div>
    {choiceError && <p role="alert" className="parent-weekly-state error">{choiceError}</p>}
    {choiceNotice && <p role="status" className="parent-weekly-state">{choiceNotice}</p>}
    {menuQuery.isLoading?<div className="parent-weekly-state" role="status">Đang tải thực đơn Bếp đã công bố…</div>:
     menuQuery.isError?<div className="parent-weekly-state error"><AlertCircle size={18}/> Không tải được thực đơn tuần của học sinh. <button onClick={()=>void menuQuery.refetch()}>Thử lại</button></div>:
     menuQuery.data?.requiresGrade?<div className="parent-weekly-state error"><AlertCircle size={18}/> Học sinh chưa được gán lớp hoặc khối lớp hợp lệ. BGH cần cập nhật thông tin lớp trước khi xem thực đơn.</div>:
     <div className="parent-weekly-timetable-scroll" role="region" tabIndex={0} aria-label="Thời khóa biểu thực đơn trong tuần, cuộn ngang để xem đủ 7 ngày">
      <div className="parent-weekly-timetable" role="table" aria-label="Thực đơn tuần của học sinh theo từng bữa">
       <div className="parent-weekly-timetable-corner" role="columnheader">Bữa ăn</div>
       {days.map((date,i)=><button type="button" role="columnheader" key={date}
        className={'parent-weekly-timetable-day parent-weekly-day-color-'+i+(date===selectedDate?' is-active':'')}
        onClick={()=>onSelectDate(date)} title={'Xem ngày '+compactDateLabel(date)}>
        <span className="parent-weekly-day-topline" aria-hidden="true"/>
        <span className="parent-weekly-day-label">{dayLabels[i]}</span>
        <strong className="parent-weekly-day-date">{date.slice(8,10)}-{date.slice(5,7)}</strong>
        <small>{i===6?'Cuối tuần':'Kế hoạch'}</small>
       </button>)}
       {order.map(type=>{
        const Icon=mealIcons[type as keyof typeof mealIcons];
        return <div className="parent-weekly-timetable-row" role="row" key={type}>
        <div className="parent-weekly-timetable-meal-title" role="rowheader">
         <span className={'parent-weekly-meal-icon parent-weekly-meal-icon-'+type.toLowerCase()}><Icon size={20}/></span>
         <strong>{mealLabels[type]}</strong>
         <small>{type==='BREAKFAST'?'Bữa sáng':type==='LUNCH'?'Bữa chính':'Bữa phụ'}</small>
        </div>
        {days.map(date=>{
          const item=byDate.get(date)?.find(meal=>meal.mealType===type);
          return <div className={'parent-weekly-timetable-cell'+(date===selectedDate?' is-active':'')} role="cell" key={date}>
           {item?.dishes.length
            ? <div className="parent-weekly-dish-stack"><small className="parent-weekly-deadline">Hạn chọn: {new Date(item.choiceDeadline).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh',hour:'2-digit',minute:'2-digit',day:'2-digit',month:'2-digit'})}{item.choiceClosed?' · Đã khóa':''}</small>{item.dishes.map((dish,index)=><MealDishQrHover key={dish.id} itemId={item.selectedItemId===dish.id?dish.id:''} ageGroupId={menuQuery.data?.ageGroup?.id??''} dishName={dish.name}><div className={'parent-weekly-dish-card'+(item.selectedItemId===dish.id?' is-chosen':'')}>
                <span className="parent-weekly-dish-number">{index+1}</span>
                <span className="parent-weekly-dish-info"><strong>{dish.name}</strong><small>{item.selectedItemId===dish.id?'Đã chọn cho con':item.choiceClosed?'Đã hết hạn chọn':'Món có thể chọn'}</small></span>
                {item.selectedItemId===dish.id
                 ? <CheckCircle2 size={15} className="parent-weekly-dish-check" aria-label="Đã chọn"/>
                 : !item.choiceClosed && <button type="button" className="parent-weekly-choice-button"
                   disabled={savingItem!==null} onClick={()=>void choose(item.mealPlanId,dish.id)}>
                   {savingItem===dish.id?'Đang lưu':'Chọn'}
                  </button>}
              </div></MealDishQrHover>)}</div>
            : <div className="parent-weekly-empty-meal"><span className="parent-weekly-empty-icon"><CalendarDays size={19}/></span><strong>Chưa có thực đơn</strong><small>{date===days[6]?'Cuối tuần':'Chưa nhận được lịch bữa ăn cho ngày này'}</small></div>}
          </div>;
        })}
       </div>})}
      </div>
     </div>}
    <p className="parent-weekly-footer">Phụ huynh chọn một món cho mỗi bữa của con trước <strong>20:00 thứ Bảy của tuần trước</strong> (giờ Việt Nam). CanTinSo tự động khóa đăng ký và chốt toàn bộ số suất tuần kế tiếp; không cần Bếp xác nhận thủ công.</p>
   </>}
 </section>;
}
