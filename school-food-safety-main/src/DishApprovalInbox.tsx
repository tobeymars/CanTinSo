import { useCallback, useEffect, useMemo, useState } from 'react'
import {
 AlertTriangle, CheckCircle2, ChevronLeft, ChevronRight, ClipboardCheck,
 Clock3, FileText, RefreshCw, Search, UtensilsCrossed, X, XCircle,
 Building2, CalendarDays, Scale, Layers3,
} from 'lucide-react'
import { getAccessToken, getStoredUser } from './lib/authApi'
import './DishApprovalInbox.css'

const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || 'http://localhost:3000/api/v1'
type Approval = {
 id:string;status:string;submittedAt:string;decidedAt?:string|null
 dishVersion:{
  versionNo:number;recipeSnapshot:Record<string,unknown>
  ingredients:Array<{quantity:string|number;unitCode:string;ingredient:{name:string;code:string}}>
  dish:{id:string;code:string;name:string;kitchen:{name:string}}
 }
}
async function api<T>(path:string,init?:RequestInit):Promise<T>{
 const token=getAccessToken()
 if(!token)throw new Error('Vui lòng đăng nhập bằng tài khoản Ban Giám hiệu.')
 const response=await fetch(`${API_BASE_URL}${path}`,{
  ...init,headers:{Authorization:`Bearer ${token}`,...(init?.body?{'Content-Type':'application/json'}:{})},
 })
 if(!response.ok){
  const body=await response.json().catch(()=>null)
  throw new Error(Array.isArray(body?.message)?body.message.join(', '):body?.message||'Không thể xử lý yêu cầu.')
 }
 return response.json() as Promise<T>
}
const mealName=(value:unknown)=>{
 const code=String(value??'')
 return ({BREAKFAST:'Bữa sáng',LUNCH:'Bữa trưa',SNACK:'Bữa xế',DINNER:'Bữa tối'} as Record<string,string>)[code]||code||'Chưa khai báo'
}
const display=(value:unknown,suffix='')=>value===null||value===undefined||value===''?'Chưa khai báo':String(value)+suffix
const dishName=(item:Approval)=>String(item.dishVersion.recipeSnapshot?.name??item.dishVersion.dish.name)
const dateTime=(date:string)=>new Date(date).toLocaleString('vi-VN',{day:'2-digit',month:'2-digit',year:'numeric',hour:'2-digit',minute:'2-digit'})
export default function DishApprovalInbox(){
 const [items,setItems]=useState<Approval[]>([])
 const [approvedItems,setApprovedItems]=useState<Approval[]>([])
 const [activeTab,setActiveTab]=useState<'pending'|'approved'>('pending')
 const [loading,setLoading]=useState(true)
 const [busy,setBusy]=useState<string|null>(null)
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const [query,setQuery]=useState('')
 const [kitchen,setKitchen]=useState('')
 const [page,setPage]=useState(1)
 const [selected,setSelected]=useState<string|null>(null)
 const [returnMode,setReturnMode]=useState(false)
 const [reason,setReason]=useState('')
 const load=useCallback(async(silent=false)=>{
  if(!silent){setLoading(true);setError('')}
  try{
   const [pending,approved]=await Promise.all([
    api<Approval[]>('/dishes/pending-approvals'),
    api<Approval[]>('/dishes/approved-for-school'),
   ])
   setItems(pending);setApprovedItems(approved)
  }
  catch(err){setError(err instanceof Error?err.message:'Không tải được danh sách món chờ duyệt.')}
  finally{if(!silent)setLoading(false)}
 },[])
 useEffect(()=>{
  if(getStoredUser()?.role==='SCHOOL_ADMIN')void load()
  else{setLoading(false);setError('Chức năng này chỉ dành cho tài khoản Ban Giám hiệu.')}
 },[load])
 useEffect(()=>{
  const refresh=()=>{if(getStoredUser()?.role==='SCHOOL_ADMIN')void load(true)}
  window.addEventListener('cantinso:business-updated',refresh)
  return()=>window.removeEventListener('cantinso:business-updated',refresh)
 },[load])
 useEffect(()=>{
  const closeOnEscape=(event:KeyboardEvent)=>{if(event.key==='Escape'&&!busy)setSelected(null)}
  window.addEventListener('keydown',closeOnEscape)
  return()=>window.removeEventListener('keydown',closeOnEscape)
 },[busy])
 const currentItems=activeTab==='pending'?items:approvedItems
 const kitchens=useMemo(()=>[...new Set(currentItems.map(item=>item.dishVersion.dish.kitchen.name))].sort((a,b)=>a.localeCompare(b,'vi')),[currentItems])
 const filtered=useMemo(()=>currentItems.filter(item=>{
  const match=(dishName(item)+' '+item.dishVersion.dish.code+' '+item.dishVersion.dish.kitchen.name)
   .toLocaleLowerCase('vi').includes(query.trim().toLocaleLowerCase('vi'))
  return match&&(!kitchen||item.dishVersion.dish.kitchen.name===kitchen)
 }),[currentItems,query,kitchen])
 const pageSize=6
 const pageCount=Math.max(1,Math.ceil(filtered.length/pageSize))
 const currentPage=Math.min(page,pageCount)
 const visible=filtered.slice((currentPage-1)*pageSize,currentPage*pageSize)
 const current=[...items,...approvedItems].find(item=>item.id===selected)
 const open=(item:Approval)=>{setSelected(item.id);setReturnMode(false);setReason('');setError('')}
 const decide=async(item:Approval,decision:'approve'|'return')=>{
  const trimmed=reason.trim()
  if(decision==='return'&&trimmed.length<8){setError('Vui lòng ghi rõ lý do trả lại (ít nhất 8 ký tự).');return}
  if(!window.confirm(decision==='approve'
   ?`Xác nhận duyệt phiên bản ${item.dishVersion.versionNo} của món “${dishName(item)}”?`
   :`Xác nhận trả món “${dishName(item)}” về bếp để chỉnh sửa?`))return
  setBusy(item.id);setError('')
  try{
   await api(`/dishes/approvals/${item.id}/${decision}`,{
    method:'POST',body:JSON.stringify(decision==='return'?{reason:trimmed}:{})
   })
   setItems(previous=>previous.filter(row=>row.id!==item.id))
   void load(true)
   setSelected(null);setReturnMode(false);setReason('')
   setNotice(decision==='approve'?`Đã duyệt món “${dishName(item)}”.`:`Đã trả món “${dishName(item)}” về bếp.`)
  }catch(err){setError(err instanceof Error?err.message:'Không thể cập nhật quyết định duyệt.')}
  finally{setBusy(null)}
 }
 return <section className="dish-approval-page">
  <header className="dish-approval-heading">
   <div className="dish-approval-heading-icon"><ClipboardCheck size={24}/></div>
   <div className="dish-approval-heading-text">
    <span className="dish-label">BAN GIÁM HIỆU · KIỂM SOÁT CÔNG THỨC</span>
    <h2>Duyệt món từ bếp</h2>
    <p>Duyệt công thức bếp gửi và tra cứu lại các món đã phê duyệt.</p>
   </div>
   <button type="button" className="dish-secondary" onClick={()=>void load()} disabled={loading||!!busy}>
    <RefreshCw size={16}/> Làm mới
   </button>
  </header>

  <nav className="dish-approval-tabs" role="tablist" aria-label="Trạng thái phê duyệt món ăn">
   <button type="button" role="tab" aria-selected={activeTab==='pending'} className={activeTab==='pending'?'active':''} onClick={()=>{setActiveTab('pending');setPage(1);setKitchen('');setSelected(null)}}><Clock3 size={16}/> Chờ duyệt <span>{items.length}</span></button>
   <button type="button" role="tab" aria-selected={activeTab==='approved'} className={activeTab==='approved'?'active':''} onClick={()=>{setActiveTab('approved');setPage(1);setKitchen('');setSelected(null)}}><CheckCircle2 size={16}/> Đã duyệt <span>{approvedItems.length}</span></button>
  </nav>
  <div className="dish-approval-stats">
   <div><span className="dish-approval-stat-icon"><Clock3 size={20}/></span><div><strong>{loading?'—':currentItems.length}</strong><small>{activeTab==='pending'?'Món đang chờ duyệt':'Lượt phê duyệt'}</small></div></div>
   <div><span className="dish-approval-stat-icon"><Building2 size={20}/></span><div><strong>{loading?'—':kitchens.length}</strong><small>Bếp có món gửi đến</small></div></div>
   <div><span className="dish-approval-stat-icon"><Layers3 size={20}/></span><div><strong>{loading?'—':filtered.length}</strong><small>Kết quả theo bộ lọc</small></div></div>
  </div>
  {notice&&<div className="dish-approval-notice success" role="status"><CheckCircle2 size={17}/>{notice}<button type="button" onClick={()=>setNotice('')} aria-label="Đóng thông báo"><X size={15}/></button></div>}
  {error&&!selected&&<div className="dish-approval-notice error" role="alert"><AlertTriangle size={17}/>{error}<button type="button" onClick={()=>setError('')} aria-label="Đóng lỗi"><X size={15}/></button></div>}
  <div className="dish-approval-workspace">
   <div className="dish-approval-list-heading">
    <div><h3>{activeTab==='pending'?'Danh sách chờ phê duyệt':'Danh sách món đã duyệt'}</h3><p>{activeTab==='pending'?'Chọn món để xem đầy đủ công thức và đưa ra quyết định.':'Xem lại phiên bản công thức, bếp gửi và thông tin phê duyệt (chỉ xem).'}</p></div>
    <span>{filtered.length} món</span>
   </div>
   <div className="dish-approval-filters">
    <label className="dish-approval-search"><span>Tìm món ăn</span><div><Search size={17}/><input type="search" value={query}
     onChange={event=>{setQuery(event.target.value);setPage(1)}} placeholder="Tên món, mã món, tên bếp..."/></div></label>
    <label className="dish-approval-kitchen-filter"><span>Bếp gửi món</span><select value={kitchen}
     onChange={event=>{setKitchen(event.target.value);setPage(1)}}>
     <option value="">Tất cả bếp</option>{kitchens.map(name=><option key={name} value={name}>{name}</option>)}
    </select></label>
   </div>
   {loading?<div className="dish-approval-empty" role="status">Đang tải các món chờ duyệt…</div>
   :!filtered.length?<div className="dish-approval-empty"><ClipboardCheck size={30}/>
    <h3>{currentItems.length?'Không tìm thấy món phù hợp':activeTab==='pending'?'Không có món chờ duyệt':'Chưa có món nào được duyệt'}</h3>
    <p>{currentItems.length?'Thử thay đổi từ khóa hoặc bộ lọc bếp.':activeTab==='pending'?'Khi bếp gửi công thức đến trường, món sẽ xuất hiện tại đây.':'Món được BGH phê duyệt sẽ lưu trong danh sách này.'}</p>
   </div>:<>
    <div className="dish-approval-list">{visible.map(item=>{
     const snapshot=item.dishVersion.recipeSnapshot??{}
     return <article className="dish-approval-card" key={item.id}>
      <div className="dish-approval-card-head">
       <div className="dish-approval-card-icon"><UtensilsCrossed size={21}/></div>
       <div className="dish-approval-card-summary">
        <span className="dish-approval-pending">{activeTab==='pending'?<><Clock3 size={13}/> Chờ BGH duyệt</>:<><CheckCircle2 size={13}/> Đã duyệt</>}</span>
        <h4>{dishName(item)}</h4>
        <span className="dish-approval-code">{item.dishVersion.dish.code} · Phiên bản {item.dishVersion.versionNo}</span>
       </div>
      </div>
      <div className="dish-approval-card-metadata">
       <span><Building2 size={15}/>{item.dishVersion.dish.kitchen.name}</span>
       <span><CalendarDays size={15}/>{dateTime(activeTab==='approved'&&item.decidedAt?item.decidedAt:item.submittedAt)}</span>
      </div>
      <div className="dish-approval-card-facts">
       <div><small>Bữa ăn</small><strong>{mealName(snapshot.mealType)}</strong></div>
       <div><small>Nhóm lớp</small><strong>{display(snapshot.ageBand)}</strong></div>
       <div><small>Nguyên liệu</small><strong>{item.dishVersion.ingredients.length} thành phần</strong></div>
      </div>
      <button className="dish-approval-open" type="button" onClick={()=>open(item)}>
       <FileText size={16}/> {activeTab==='pending'?'Xem công thức & duyệt':'Xem công thức đã duyệt'} <span>→</span>
      </button>
     </article>
    })}</div>
    <nav className="dish-approval-pagination" aria-label="Phân trang món chờ duyệt">
     <span>Hiển thị {(currentPage-1)*pageSize+1}–{Math.min(currentPage*pageSize,filtered.length)} / {filtered.length} món</span>
     <div><button type="button" disabled={currentPage===1} onClick={()=>setPage(value=>Math.max(1,value-1))} aria-label="Trang trước"><ChevronLeft size={18}/></button>
      <strong>Trang {currentPage}/{pageCount}</strong>
      <button type="button" disabled={currentPage===pageCount} onClick={()=>setPage(value=>Math.min(pageCount,value+1))} aria-label="Trang sau"><ChevronRight size={18}/></button></div>
    </nav>
   </>}
  </div>
  {current&&<div className="dish-approval-overlay" role="presentation" onMouseDown={event=>{if(event.target===event.currentTarget&&!busy)setSelected(null)}}>
   <section className="dish-approval-dialog" role="dialog" aria-modal="true" aria-labelledby="dish-approval-dialog-title">
    <header className="dish-approval-dialog-header">
     <div><span className="dish-label">HỒ SƠ PHÊ DUYỆT CÔNG THỨC</span><h3 id="dish-approval-dialog-title">{dishName(current)}</h3>
      <p>{current.dishVersion.dish.kitchen.name} · Phiên bản {current.dishVersion.versionNo} · {current.status==='APPROVED'&&current.decidedAt?'Duyệt lúc '+dateTime(current.decidedAt):'Gửi lúc '+dateTime(current.submittedAt)}</p></div>
     <button type="button" onClick={()=>setSelected(null)} disabled={!!busy} aria-label="Đóng"><X size={20}/></button>
    </header>
    <div className="dish-approval-dialog-body">
     <div className="dish-approval-dialog-facts">
      <div><small>Bữa ăn</small><strong>{mealName(current.dishVersion.recipeSnapshot?.mealType)}</strong></div>
      <div><small>Nhóm lớp</small><strong>{display(current.dishVersion.recipeSnapshot?.ageBand)}</strong></div>
      <div><small>Định lượng</small><strong>{display(current.dishVersion.recipeSnapshot?.portionWeightGrams,' g/suất')}</strong></div>
      <div><small>Số suất dự kiến</small><strong>{display(current.dishVersion.recipeSnapshot?.expectedQuantity)}</strong></div>
     </div>
     {Boolean(current.dishVersion.recipeSnapshot?.description)&&<section className="dish-approval-description"><h4>Mô tả món ăn</h4><p>{String(current.dishVersion.recipeSnapshot.description)}</p></section>}
     <section className="dish-approval-ingredient-section"><div><h4>Thành phần công thức</h4><span>{current.dishVersion.ingredients.length} nguyên liệu</span></div>
      <div className="dish-approval-ingredient-table-wrap"><table><thead><tr><th>Nguyên liệu</th><th>Mã</th><th>Định lượng</th></tr></thead>
       <tbody>{current.dishVersion.ingredients.map((row,index)=><tr key={row.ingredient.code+'-'+index}>
        <td>{row.ingredient.name}</td><td>{row.ingredient.code}</td><td><strong>{Number(row.quantity).toLocaleString('vi-VN')} {row.unitCode}</strong></td>
       </tr>)}</tbody></table></div>
     </section>
     <p className="dish-approval-disclaimer"><Scale size={16}/> Phê duyệt công thức không đồng nghĩa đã kiểm tra lô nguyên liệu hoặc xác nhận an toàn thực phẩm của bữa ăn thực tế.</p>
     {current.status==='APPROVED'&&<p className="dish-approval-approved-note"><CheckCircle2 size={16}/> Phiên bản này đã được phê duyệt. Hồ sơ chỉ được xem, không thay đổi quyết định tại đây.</p>}
     {current.status==='PENDING'&&returnMode&&<label className="dish-approval-reason">Nội dung yêu cầu bếp chỉnh sửa <span>*</span>
      <textarea rows={3} maxLength={2000} value={reason} onChange={event=>setReason(event.target.value)}
       placeholder="Nêu cụ thể thành phần, định lượng hoặc thông tin cần điều chỉnh (ít nhất 8 ký tự)…"/>
      <small>{reason.trim().length}/2.000 ký tự</small>
     </label>}
     {error&&<div className="dish-approval-notice error" role="alert"><AlertTriangle size={17}/>{error}</div>}
    </div>
    <footer className="dish-approval-actions">
     <button type="button" className="dish-secondary" disabled={!!busy} onClick={()=>{setSelected(null);setError('')}}>Đóng</button>
     {current.status==='PENDING'&&(returnMode?<button type="button" className="dish-return-button" disabled={!!busy||reason.trim().length<8}
      onClick={()=>void decide(current,'return')}><XCircle size={16}/> {busy?'Đang xử lý…':'Xác nhận trả về bếp'}</button>
     :<button type="button" className="dish-return-button" disabled={!!busy} onClick={()=>{setReturnMode(true);setError('')}}><XCircle size={16}/> Yêu cầu chỉnh sửa</button>)}
     {!returnMode&&current.status==='PENDING'&&<button type="button" className="dish-approve-button" disabled={!!busy}
      onClick={()=>void decide(current,'approve')}><CheckCircle2 size={17}/> {busy?'Đang xử lý…':'Duyệt công thức'}</button>}
    </footer>
   </section>
  </div>}
 </section>
}
