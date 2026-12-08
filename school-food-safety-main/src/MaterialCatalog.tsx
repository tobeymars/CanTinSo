import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupplyIngredient } from './lib/supplyApi'
import { createSupplyMaterial } from './lib/supplyApi'

const groups=['Gia vị','Dầu ăn','Nước chấm','Phụ liệu thực phẩm','Nguyên liệu thực phẩm','Khác'] as const
const units=['kg','g','lít','ml','tấn','tạ','yến','hg','dag','dl','cl','mg']
const normalize=(v:string)=>v.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLocaleLowerCase('vi')
export default function MaterialCatalog({kitchenId,items,canEdit,onCreated}:{
 kitchenId:string;items:SupplyIngredient[];canEdit:boolean;onCreated:()=>Promise<unknown>
}){
 const [search,setSearch]=useState('')
 const [category,setCategory]=useState('')
 const [adding,setAdding]=useState(false)
 const [saving,setSaving]=useState(false)
 const [error,setError]=useState('')
 const [notice,setNotice]=useState('')
 const [form,setForm]=useState({code:'',name:'',unit:'kg',category:'Gia vị'})
 const [page,setPage]=useState(1)
 const filtered=useMemo(()=>items.filter(item=>(!category||item.category===category)&&
  normalize(item.code+' '+item.name+' '+(item.category??'')).includes(normalize(search.trim()))),[items,search,category])
 const pageSize=20,pages=Math.max(1,Math.ceil(filtered.length/pageSize))
 async function save(event:FormEvent){
  event.preventDefault()
  if(saving)return
  setSaving(true);setError('');setNotice('')
  try{
   await createSupplyMaterial(kitchenId,form)
   await onCreated()
   setNotice('Đã thêm nguyên vật liệu vào danh mục. Có thể chọn ngay khi tạo phiếu nhập kho.')
   setForm({code:'',name:'',unit:'kg',category:'Gia vị'});setAdding(false)
  }catch(e){setError(e instanceof Error?e.message:'Không lưu được nguyên vật liệu.')}
  finally{setSaving(false)}
 }
 return <section className="card supply-panel material-catalog">
  <header className="supply-section-heading">
   <div><h3>Danh mục nguyên vật liệu</h3><p className="muted">Tạo mặt hàng một lần, sau đó chọn lại trong phiếu nhập kho. Danh mục không tự cộng tồn; tồn kho chỉ tăng khi ghi nhận phiếu nhập.</p></div>
   {canEdit&&<button className="primary" type="button" onClick={()=>{setAdding(x=>!x);setError('')}}>{adding?'Đóng biểu mẫu':'+ Thêm nguyên vật liệu'}</button>}
  </header>
  {notice&&<p role="status" className="material-catalog__success">{notice}</p>}
  {adding&&canEdit&&<form className="material-catalog__form" onSubmit={save}>
   <label>Mã nguyên vật liệu *<input required maxLength={40} value={form.code} placeholder="VD: GV-DAUAN" onChange={e=>setForm(f=>({...f,code:e.target.value.toUpperCase().replace(/[^A-Z0-9_-]/g,'')}))}/></label>
   <label>Tên nguyên vật liệu *<input required minLength={2} maxLength={160} value={form.name} placeholder="VD: Dầu ăn thực vật" onChange={e=>setForm(f=>({...f,name:e.target.value}))}/></label>
   <label>Nhóm *<select value={form.category} onChange={e=>setForm(f=>({...f,category:e.target.value}))}>{groups.map(group=><option key={group}>{group}</option>)}</select></label>
   <label>Đơn vị kho *<select value={form.unit} onChange={e=>setForm(f=>({...f,unit:e.target.value}))}>{units.map(unit=><option key={unit}>{unit}</option>)}</select></label>
   <button className="primary" type="submit" disabled={saving}>{saving?'Đang lưu...':'Lưu vào danh mục'}</button>
   {error&&<p className="material-catalog__error" role="alert">{error}</p>}
  </form>}
  <div className="material-catalog__filters">
   <label>Tìm nguyên vật liệu<input value={search} placeholder="Nhập mã hoặc tên..." onChange={e=>{setSearch(e.target.value);setPage(1)}}/></label>
   <label>Lọc nhóm<select value={category} onChange={e=>{setCategory(e.target.value);setPage(1)}}><option value="">Tất cả nhóm</option>{groups.map(group=><option key={group}>{group}</option>)}</select></label>
   <span>{filtered.length} mặt hàng</span>
  </div>
  <div className="material-catalog__scroll"><table className="supply-table">
   <thead><tr><th>Mã</th><th>Tên nguyên vật liệu</th><th>Nhóm</th><th>Đơn vị kho</th></tr></thead>
   <tbody>{filtered.slice((Math.min(page,pages)-1)*pageSize,Math.min(page,pages)*pageSize).map(item=><tr key={item.id}>
    <td>{item.code}</td><td>{item.name}</td><td>{item.category||'Chưa phân nhóm'}</td><td>{item.unit}</td>
   </tr>)}
   {filtered.length===0&&<tr><td colSpan={4}>Chưa có mặt hàng phù hợp. Chọn “Thêm nguyên vật liệu” để tạo mới.</td></tr>}
   </tbody>
  </table></div>
  <footer className="material-catalog__pagination"><button type="button" className="outline" disabled={page<=1} onClick={()=>setPage(v=>v-1)}>Trước</button><span>Trang {Math.min(page,pages)}/{pages}</span><button type="button" className="outline" disabled={page>=pages} onClick={()=>setPage(v=>v+1)}>Sau</button></footer>
 </section>
}
