import { useEffect, useMemo, useState } from 'react';
import { useQuery } from '@tanstack/react-query';
import { AlertCircle, CalendarDays, ChevronLeft, ChevronRight, GraduationCap, Utensils } from 'lucide-react';
import { getMyChildren } from './lib/authApi';
import { getParentWeeklyMenu } from './lib/mealPlanApi';
import { addDays, mondayOfWeek, weekFromMonday } from './lib/boardingMenu';
import { compactDateLabel, weekdayLabel } from './lib/dates';
import './ParentWeeklyMenu.css';

const mealLabels:Record<string,string>={BREAKFAST:'Bữa sáng',LUNCH:'Bữa trưa',SNACK:'Bữa xế',DINNER:'Bữa tối'};
const order=['BREAKFAST','LUNCH','SNACK','DINNER'];

type Props={ schoolId:string; selectedDate:string; onSelectDate:(date:string)=>void };
export default function ParentWeeklyMenu({schoolId,selectedDate,onSelectDate}:Props){
 const monday=mondayOfWeek(selectedDate);
 const childrenQuery=useQuery({queryKey:['parent-verified-children'],queryFn:getMyChildren,staleTime:30000});
 const children=useMemo(()=>childrenQuery.data?.filter(child=>child.schoolId===schoolId)??[],[childrenQuery.data,schoolId]);
 const [studentId,setStudentId]=useState('');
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
 const changeWeek=(delta:number)=>onSelectDate(addDays(selectedDate,delta*7));
 return <section className="parent-weekly-menu" aria-labelledby="parent-week-title">
  <header className="parent-weekly-head">
   <div><span className="parent-weekly-kicker"><CalendarDays size={15}/> THỰC ĐƠN ĐÃ ĐƯỢC DUYỆT</span>
    <h2 id="parent-week-title">Thực đơn tuần của con</h2>
    <p>{compactDateLabel(days[0]!)} – {compactDateLabel(days[6]!)}</p></div>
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
    {menuQuery.isLoading?<div className="parent-weekly-state" role="status">Đang tải thực đơn đã duyệt…</div>:
     menuQuery.isError?<div className="parent-weekly-state error"><AlertCircle size={18}/> Không tải được thực đơn tuần của học sinh. <button onClick={()=>void menuQuery.refetch()}>Thử lại</button></div>:
     menuQuery.data?.requiresGrade?<div className="parent-weekly-state error"><AlertCircle size={18}/> Học sinh chưa được gán lớp hoặc khối lớp hợp lệ. BGH cần cập nhật thông tin lớp trước khi xem thực đơn.</div>:
     <div className="parent-weekly-timetable-scroll" role="region" tabIndex={0} aria-label="Thời khóa biểu thực đơn trong tuần, cuộn ngang để xem đủ 7 ngày">
      <div className="parent-weekly-timetable" role="table" aria-label="Thực đơn tuần của học sinh theo từng bữa">
       <div className="parent-weekly-timetable-corner" role="columnheader">Bữa ăn</div>
       {days.map((date,i)=><button type="button" role="columnheader" key={date}
        className={'parent-weekly-timetable-day'+(date===selectedDate?' is-active':'')}
        onClick={()=>onSelectDate(date)} title={'Xem ngày '+compactDateLabel(date)}>
        <span>{i===6?'Chủ nhật':weekdayLabel(date)}</span><strong>{date.slice(8,10)}/{date.slice(5,7)}</strong>
       </button>)}
       {order.filter(type=>type!=='DINNER').map(type=><div className="parent-weekly-timetable-row" role="row" key={type}>
        <div className="parent-weekly-timetable-meal-title" role="rowheader"><Utensils size={17}/><strong>{mealLabels[type]}</strong></div>
        {days.map(date=>{
          const item=byDate.get(date)?.find(meal=>meal.mealType===type);
          return <div className={'parent-weekly-timetable-cell'+(date===selectedDate?' is-active':'')} role="cell" key={date}>
           {item?.dishes.length
            ? <ul>{item.dishes.map(dish=><li key={dish.id}>{dish.name}</li>)}</ul>
            : <span className="parent-weekly-timetable-no-menu">Chưa có thực đơn được duyệt</span>}
          </div>;
        })}
       </div>)}
      </div>
     </div>}
    <p className="parent-weekly-footer">Thực đơn chỉ hiển thị cho nhóm lớp của học sinh được BGH xác minh. Không thể chuyển sang nhóm lớp khác.</p>
   </>}
 </section>;
}
