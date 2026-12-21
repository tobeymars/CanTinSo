import { useMemo, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { AlertCircle, ArrowDownToLine, CalendarDays, CheckCircle2, Clock3, RefreshCw, Search, School, Utensils } from 'lucide-react'
import { useUI } from './lib/store'
import { getStoredUser } from './lib/authApi'
import { getSchoolDailyReport } from './lib/usersApi'
import './SchoolAggregateReport.css'

const meals:Record<string,string>={BREAKFAST:'Bữa sáng',LUNCH:'Bữa trưa',SNACK:'Bữa xế',DINNER:'Bữa tối'}
const statuses:Record<string,string>={NOT_RECORDED:'Chưa ghi nhận',DISPATCHED:'Đã xuất bếp',ARRIVED:'Đã đến trường',PLATED:'Đã ra món',READY:'Sẵn sàng phục vụ'}
const menuStatuses:Record<string,string>={APPROVED:'Đã duyệt',DRAFT:'Bản nháp',SUBMITTED:'Chờ duyệt',RETURNED:'Cần chỉnh sửa',REJECTED:'Không được duyệt',NO_MENU:'Chưa có thực đơn',SUPERSEDED:'Đã thay thế'}
const number=(value:number)=>value.toLocaleString('vi-VN')
const safeCsv=(value:unknown)=>{
  const text=String(value??'')
  const guarded=/^[\s]*[=+@\-\t\r]/.test(text)?"'"+text:text
  return '"'+guarded.replaceAll('"','""')+'"'
}
export default function SchoolAggregateReport(){
  const {date}=useUI()
  const userId=getStoredUser()?.id
  const cache=useQueryClient()
  const [keyword,setKeyword]=useState('')
  const [status,setStatus]=useState('all')
  const report=useQuery({queryKey:['school-daily-report',userId,date],queryFn:()=>getSchoolDailyReport(date),enabled:!!userId,staleTime:10000,refetchInterval:60000})
  const rows=report.data?.rows??[]
  const filtered=useMemo(()=>rows.filter(row=>
    (status==='all'||row.status===status)&&
    (meals[row.mealType]??row.mealType).toLocaleLowerCase('vi').includes(keyword.trim().toLocaleLowerCase('vi'))
  ),[rows,status,keyword])
  const exportCsv=()=>{
    if(!report.data)return
    const content='\uFEFF'+[
      ['BÁO CÁO BỮA ĂN — '+report.data.schoolName],
      ['Ngày phục vụ',date],
      ['Số suất đã chốt',report.data.plannedServings],
      ['Phản ánh trong ngày',report.data.feedbackCount],
      [],
      ['Trường','Ngày','Bữa ăn','Trạng thái thực đơn','Phiên bản','Số suất đã chốt','Trạng thái vận hành'],
      ...filtered.map(row=>[row.schoolName,date,meals[row.mealType]??row.mealType,menuStatuses[row.menuStatus]??row.menuStatus,row.revisionNo??'',row.plannedServings??'Chưa chốt',statuses[row.status]??row.status]),
    ].map(line=>line.map(safeCsv).join(',')).join('\r\n')
    const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}))
    const a=document.createElement('a');a.href=url;a.download='CanTinSo-bao-cao-truong-'+date+'.csv';a.click()
    window.setTimeout(()=>URL.revokeObjectURL(url),1000)
  }
  return <section className="school-report">
    <header className="school-report__heading">
      <div><span className="school-report__eyebrow">BÁO CÁO DỮ LIỆU NHÀ TRƯỜNG</span>
        <h2>Báo cáo tổng hợp</h2>
        <p>{report.data?.schoolName??'Trường được phân công'} · Ngày phục vụ {date.split('-').reverse().join('/')}</p>
      </div>
      <div className="school-report__actions">
        <button type="button" disabled={report.isFetching} onClick={()=>void cache.invalidateQueries({queryKey:['school-daily-report',userId,date]})}>
          <RefreshCw size={16}/>{report.isFetching?'Đang tải…':'Làm mới'}
        </button>
        <button type="button" disabled={!report.data||report.isFetching} onClick={exportCsv}>
          <ArrowDownToLine size={16}/>Xuất CSV
        </button>
      </div>
    </header>
    {report.isError&&<div className="school-report__alert" role="alert"><AlertCircle size={18}/>
      <span>Không tải được báo cáo từ máy chủ: {report.error instanceof Error?report.error.message:'Vui lòng thử lại.'}</span>
      <button type="button" onClick={()=>void report.refetch()}>Thử lại</button>
    </div>}
    <div className="school-report__stats">
      {[
        {icon:School,label:'Trường đang xem',value:report.data?1:null},
        {icon:Utensils,label:'Số suất đã chốt',value:report.data?.plannedServings},
        {icon:Clock3,label:'Bữa ăn đang triển khai',value:report.data?.mealsInProgress},
        {icon:CheckCircle2,label:'Phản ánh trong ngày',value:report.data?.feedbackCount},
      ].map(item=><article key={item.label}>
        <item.icon size={20}/><strong>{report.isPending?'…':report.isError?'—':number(item.value??0)}</strong><span>{item.label}</span>
      </article>)}
    </div>
    <div className="school-report__panel">
      <div className="school-report__panel-heading">
        <div><h3>Hoạt động bữa ăn theo ngày</h3><p>Thực đơn, số suất đã chốt và tiến trình ghi nhận từ PostgreSQL.</p></div>
        <span>{report.data?number(rows.length)+' bữa ăn':'Đang đồng bộ'}</span>
      </div>
      <div className="school-report__filters">
        <label><Search size={17}/><input value={keyword} onChange={event=>setKeyword(event.target.value)} placeholder="Tìm bữa ăn..." aria-label="Tìm bữa ăn"/></label>
        <select value={status} onChange={event=>setStatus(event.target.value)} aria-label="Lọc trạng thái bữa ăn">
          <option value="all">Tất cả trạng thái</option>
          {Object.entries(statuses).map(([value,label])=><option value={value} key={value}>{label}</option>)}
        </select>
      </div>
      <div className="school-report__table-wrap">
        <table><thead><tr><th>Bữa ăn</th><th>Thực đơn</th><th>Số suất đã chốt</th><th>Tiến trình</th><th>Ngày phục vụ</th></tr></thead>
        <tbody>{filtered.map(row=><tr key={row.id}>
          <td><strong>{meals[row.mealType]??row.mealType}</strong></td>
          <td>{menuStatuses[row.menuStatus]??row.menuStatus}{row.revisionNo!==null&&<small>Phiên bản {row.revisionNo}</small>}</td>
          <td>{row.servingLocked&&row.plannedServings!==null?number(row.plannedServings)+' suất':'Chưa chốt'}</td>
          <td><span className={row.status==='READY'?'is-ready':'is-pending'}>{statuses[row.status]??row.status}</span></td>
          <td><CalendarDays size={14}/>{date.split('-').reverse().join('/')}</td>
        </tr>)}</tbody></table>
        {!report.isPending&&!report.isError&&!filtered.length&&<div className="school-report__empty">
          {rows.length?'Không có bữa ăn phù hợp bộ lọc.':'Chưa có thực đơn nào được lập cho ngày đã chọn.'}
        </div>}
        {report.isPending&&<div className="school-report__empty">Đang tải dữ liệu thực tế…</div>}
      </div>
      <footer>Chỉ tính số suất theo bản chốt của hệ thống; chưa chốt không được quy đổi thành số suất dự kiến.</footer>
    </div>
  </section>
}
