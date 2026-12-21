import { useMemo, useRef, useState } from 'react'
import type { FormEvent } from 'react'
import type { SupplyIngredient } from './lib/supplyApi'
import { createSupplyMaterial,saveSupplyMaterialPrice } from './lib/supplyApi'
import { formatMoneyInput,parseMoneyInput } from './lib/moneyInput'
import { convertReceiptQuantity,preferredReceiptUnit,receiptUnitOptions } from './lib/supervisionUnits'

const groups=['Gia vị','Dầu ăn','Nước chấm','Phụ liệu thực phẩm','Nguyên liệu thực phẩm','Khác'] as const
const units=['kg','g','lít','ml','tấn','tạ','yến','hg','dag','dl','cl','mg']
const createMaterialCode=()=> 'NVL-'+crypto.randomUUID().replace(/-/g,'').slice(0,16).toUpperCase()
const priceUnits=(unit:string)=>receiptUnitOptions(unit)
const defaultPriceUnit=(unit:string)=>preferredReceiptUnit(unit)
const displayPrice=(price:string|undefined|null,unit:string)=>{
 if(!price)return ''
 const preferred=defaultPriceUnit(unit)
 const quantity=convertReceiptQuantity(1,preferred,unit)
 return quantity===null?'':String(Number((Number(price)*quantity).toFixed(6)))
}
const canonicalPrice=(price:string,fromUnit:string,stockUnit:string)=>{
 if(!price)return ''
 const factor=convertReceiptQuantity(1,stockUnit,fromUnit)
 if(factor===null)throw new Error('Đơn vị tính giá không tương thích với đơn vị kho.')
 const amount=Number(price)*factor
 if(!Number.isFinite(amount)||amount<=0||amount>999999999999)throw new Error('Đơn giá không hợp lệ.')
 const rounded=Number(amount.toFixed(6))
 if(rounded<=0)throw new Error('Giá quy đổi quá nhỏ để lưu. Vui lòng chọn đơn vị tính giá nhỏ hơn hoặc tăng độ chính xác.')
 return String(rounded)
}
const pricePreview=(price:string,fromUnit:string,stockUnit:string)=>{
 if(!price)return ''
 try{return formatMoneyInput(canonicalPrice(price,fromUnit,stockUnit))}
 catch{return 'Không thể quy đổi'}
}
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
 const [form,setForm]=useState({code:'',name:'',unit:'kg',category:'Gia vị',unitPrice:'',priceUnit:'kg'})
 const [materialCode,setMaterialCode]=useState(createMaterialCode)
 const [editingPrice,setEditingPrice]=useState<string|null>(null)
 const [priceDraft,setPriceDraft]=useState('')
 const [priceUnit,setPriceUnit]=useState('kg')
 const [visibleCount,setVisibleCount]=useState(60)
 const scrollRef=useRef<HTMLDivElement>(null)
 const resetScroll=()=>{setVisibleCount(60);if(scrollRef.current)scrollRef.current.scrollTop=0}
 const loadMoreOnScroll=()=>{
  const list=scrollRef.current
  if(!list||list.scrollTop+list.clientHeight<list.scrollHeight-150)return
  setVisibleCount(count=>Math.min(filtered.length,count+60))
 }
 const filtered=useMemo(()=>items.filter(item=>(!category||item.category===category)&&
  normalize(item.code+' '+item.name+' '+(item.category??'')).includes(normalize(search.trim()))),[items,search,category])
 const visible=filtered.slice(0,visibleCount)
 async function save(event:FormEvent){
  event.preventDefault()
  if(saving)return
  setSaving(true);setError('');setNotice('')
  try{
   const normalizedPrice=form.unitPrice?canonicalPrice(form.unitPrice,form.priceUnit,form.unit):''
   const added=await createSupplyMaterial(kitchenId,{...form,code:materialCode})
   if(normalizedPrice){await saveSupplyMaterialPrice(kitchenId,added.id,normalizedPrice)}
   await onCreated()
   setNotice('Đã thêm nguyên vật liệu vào danh mục. Có thể chọn ngay khi tạo phiếu nhập kho.')
   setForm({code:'',name:'',unit:'kg',category:'Gia vị',unitPrice:'',priceUnit:'kg'});setMaterialCode(createMaterialCode());setAdding(false)
  }catch(e){setError(e instanceof Error?e.message:'Không lưu được nguyên vật liệu.')}
  finally{setSaving(false)}
 }
 async function savePrice(ingredientId:string){
  if(saving)return
  setSaving(true);setError('');setNotice('')
  try{
   const item=items.find(row=>row.id===ingredientId)
   if(!item)throw new Error('Không tìm thấy nguyên vật liệu.')
   await saveSupplyMaterialPrice(kitchenId,ingredientId,canonicalPrice(priceDraft,priceUnit,item.unit));await onCreated();setEditingPrice(null);setPriceDraft('');setNotice('Đã cập nhật đơn giá mặc định của nguyên vật liệu.')}
  catch(e){setError(e instanceof Error?e.message:'Không cập nhật được đơn giá.')}
  finally{setSaving(false)}
 }
 return <section className="card supply-panel material-catalog">
  <header className="supply-section-heading material-catalog__heading">
   <div className="material-catalog__heading-copy"><h3>Danh mục nguyên vật liệu</h3><p className="muted">Quản lý nguyên vật liệu và giá nhập mặc định. Tồn kho chỉ cập nhật khi ghi nhận phiếu nhập.</p></div>
   {canEdit&&<button className="primary" type="button" onClick={()=>{setAdding(x=>!x);setError('')}}>{adding?'Đóng biểu mẫu':'+ Thêm nguyên vật liệu'}</button>}
  </header>
  {notice&&<p role="status" className="material-catalog__success">{notice}</p>}
  {adding&&canEdit&&<form className="material-catalog__form material-catalog__form--better" onSubmit={save}>
   <div className="material-catalog__form-header">
    <div className="material-catalog__form-header-icon" aria-hidden="true">+</div>
    <div><h4>Thêm nguyên vật liệu mới</h4><p>Thông tin được lưu vào danh mục để chọn nhanh khi nhập kho.</p></div>
   </div>
   <div className="material-catalog__form-grid">
    <label className="material-catalog__field material-catalog__field--code">
     <span>Mã nguyên vật liệu *</span>
     <input readOnly aria-label="Mã nguyên vật liệu tự động" value={materialCode} title="Mã hiện sẵn và do hệ thống tạo, không cần nhập" className="material-catalog__generated-code"/>
    </label>
    <label className="material-catalog__field material-catalog__field--name">
     <span>Tên nguyên vật liệu *</span>
     <input required minLength={2} maxLength={160} value={form.name} placeholder="VD: Dầu ăn thực vật"
      onChange={e=>setForm(f=>({...f,name:e.target.value}))}/>
    </label>
    <label className="material-catalog__field">
     <span>Nhóm *</span>
     <select value={form.category} onChange={e=>setForm(f=>({...f,category:e.target.value}))}>
      {groups.map(group=><option key={group}>{group}</option>)}
     </select>
    </label>
    <label className="material-catalog__field">
     <span>Đơn vị kho *</span>
     <select value={form.unit} onChange={e=>setForm(f=>({...f,unit:e.target.value,priceUnit:defaultPriceUnit(e.target.value),unitPrice:''}))}>
      {units.map(unit=><option key={unit}>{unit}</option>)}
     </select>
    </label>
    <label className="material-catalog__field">
     <span>Giá mặc định (VND)</span>
     <input inputMode="decimal" value={formatMoneyInput(form.unitPrice)}
      onChange={e=>setForm(f=>({...f,unitPrice:parseMoneyInput(e.target.value,6)}))}
      placeholder="VD: 30.000"/>
    </label>
    <label className="material-catalog__field material-catalog__field--price-unit"><span>Đơn vị tính giá</span>
     <select value={form.priceUnit} onChange={e=>setForm(f=>({...f,priceUnit:e.target.value}))}>
      {priceUnits(form.unit).map(unit=><option key={unit} value={unit}>{unit}</option>)}
     </select>
    </label>
    <div className="material-catalog__actions">
     <button className="primary" type="submit" disabled={saving}>{saving?'Đang lưu...':'Thêm nguyên vật liệu'}</button>
    </div>
   </div>
   <p className="material-catalog__form-hint">{form.unitPrice?`Giá quy đổi: ${pricePreview(form.unitPrice,form.priceUnit,form.unit)} đ/${form.unit}. `:''}Giá sẽ tự điền khi tạo phiếu nhập mới và vẫn có thể điều chỉnh.</p>
   {error&&<p className="material-catalog__error" role="alert">{error}</p>}
  </form>}
  {error&&!adding&&<p className="material-catalog__error" role="alert">{error}</p>}
  <div className="material-catalog__filters">
   <label>Tìm nguyên vật liệu<input value={search} placeholder="Nhập mã hoặc tên..." onChange={e=>{setSearch(e.target.value);resetScroll()}}/></label>
   <label>Lọc nhóm<select value={category} onChange={e=>{setCategory(e.target.value);resetScroll()}}><option value="">Tất cả nhóm</option>{groups.map(group=><option key={group}>{group}</option>)}</select></label>
   <span>{filtered.length} mặt hàng</span>
  </div>
  <div ref={scrollRef} className="material-catalog__scroll" role="region" aria-label="Danh sách nguyên vật liệu, cuộn để xem thêm" tabIndex={0} onScroll={loadMoreOnScroll}><table className="supply-table">
   <thead><tr><th>Mã</th><th>Tên nguyên vật liệu</th><th>Nhóm</th><th>Đơn vị kho</th><th>Đơn giá mặc định (VND)</th><th>Thiết lập giá</th></tr></thead>
   <tbody>{visible.map(item=><tr key={item.id}>
    <td>{item.code}</td><td>{item.name}</td><td>{item.category||'Chưa phân nhóm'}</td><td>{item.unit}</td><td>{item.defaultUnitPrice?Number(item.defaultUnitPrice).toLocaleString('vi-VN',{maximumFractionDigits:6})+' đ / '+item.unit:'Chưa thiết lập'}</td>
    <td className="material-catalog__price-cell">{canEdit&&(editingPrice===item.id?<div className="material-catalog__price-editor">
      <div className="material-catalog__price-editor-controls">
       <input aria-label={'Đơn giá '+item.name} inputMode="decimal" value={formatMoneyInput(priceDraft)} onChange={e=>setPriceDraft(parseMoneyInput(e.target.value,6))} placeholder="Nhập giá" />
       <select aria-label={'Đơn vị tính giá '+item.name} title="Đơn vị tính giá" value={priceUnit} onChange={e=>setPriceUnit(e.target.value)}>{priceUnits(item.unit).map(unit=><option key={unit} value={unit}>{unit}</option>)}</select>
       <button type="button" className="primary" disabled={saving||!priceDraft||Number(priceDraft)<=0} onClick={()=>void savePrice(item.id)}>{saving?'Đang lưu':'Lưu giá'}</button>
       <button type="button" className="outline" disabled={saving} onClick={()=>setEditingPrice(null)}>Hủy</button>
      </div>
      {priceDraft&&<small className="material-catalog__converted">Quy đổi: {pricePreview(priceDraft,priceUnit,item.unit)} đ/{item.unit}</small>}
     </div>:<button type="button" className="outline" onClick={()=>{setEditingPrice(item.id);setPriceUnit(defaultPriceUnit(item.unit));setPriceDraft(displayPrice(item.defaultUnitPrice,item.unit));setError('')}}>{item.defaultUnitPrice?'Cập nhật giá':'Thiết lập giá'}</button>)}</td>
   </tr>)}
   {filtered.length===0&&<tr><td colSpan={6}>Chưa có mặt hàng phù hợp. Chọn “Thêm nguyên vật liệu” để tạo mới.</td></tr>}
   </tbody>
  </table></div>
  <div className="material-catalog__list-info" role="status">{filtered.length?`Hiển thị ${visible.length}/${filtered.length} nguyên vật liệu${visible.length<filtered.length?" · Cuộn xuống để xem thêm":""}`:"Không có nguyên vật liệu phù hợp"}</div>
 </section>
}
