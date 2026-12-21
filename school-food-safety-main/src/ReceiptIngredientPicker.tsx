import { useEffect, useMemo, useRef, useState } from 'react'
import { Check, Search, X } from 'lucide-react'
import type { SupplyIngredient } from './lib/supplyApi'

const normalize=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'').replace(/đ/gi,'d').toLocaleLowerCase('vi')
type Filter='recipes'|'all'

export default function ReceiptIngredientPicker({ingredients,recipeIds,recipeLoading,recipeError,alreadySelected,maxAdd,onAdd,onClose}:{
 ingredients:SupplyIngredient[];recipeIds:string[];recipeLoading:boolean;recipeError:boolean;
 alreadySelected:string[];maxAdd:number;onAdd:(ids:string[])=>void;onClose:()=>void
}){
 const ref=useRef<HTMLDialogElement>(null)
 const [mode,setMode]=useState<Filter>('recipes')
 const [search,setSearch]=useState('')
 const [category,setCategory]=useState('')
 const [selected,setSelected]=useState<string[]>([])
 const used=new Set(alreadySelected)
 const inRecipes=new Set(recipeIds)
 useEffect(()=>{
  const dialog=ref.current
  if(!dialog)return
  if(typeof dialog.showModal==='function'){
   try{if(!dialog.open)dialog.showModal()}catch{dialog.setAttribute('open','')}
  }else dialog.setAttribute('open','')
  return ()=>{if(dialog.open&&typeof dialog.close==='function')dialog.close()}
 },[])
 const categories=useMemo(()=>[...new Set(ingredients.filter(item=>mode==='all'||inRecipes.has(item.id)).map(item=>item.category?.trim()||'Khác'))].sort((a,b)=>a.localeCompare(b,'vi')),[ingredients,mode,recipeIds])
 const available=useMemo(()=>ingredients.filter(item=>mode==='all'||inRecipes.has(item.id)),[ingredients,mode,recipeIds])
 const filtered=useMemo(()=>available.filter(item=>
  (!category||(item.category?.trim()||'Khác')===category)&&
  (!search.trim()||normalize(item.code+' '+item.name+' '+(item.category||'')).includes(normalize(search.trim())))
 ).sort((a,b)=>a.name.localeCompare(b.name,'vi')),[available,category,search])
 const selectedSet=new Set(selected)
 const selectable=filtered.filter(item=>!used.has(item.id))
 const allShownSelected=selectable.length>0&&selectable.every(item=>selectedSet.has(item.id))
 const change=(id:string,checked:boolean)=>setSelected(prev=>{
  if(!checked)return prev.filter(item=>item!==id)
  if(prev.includes(id)||prev.length>=maxAdd)return prev
  return [...prev,id]
 })
 const selectAllFiltered=()=>{
  if(allShownSelected){
   const shown=new Set(selectable.map(item=>item.id))
   setSelected(prev=>prev.filter(id=>!shown.has(id)))
  }else setSelected(prev=>{
   const result=[...prev]
   for(const item of selectable)if(!result.includes(item.id)&&result.length<maxAdd)result.push(item.id)
   return result
  })
 }
 return <dialog ref={ref} className="receipt-ingredient-picker" aria-label="Chọn nhiều nguyên liệu"
  onCancel={event=>{event.preventDefault();onClose()}}
  onMouseDown={event=>{if(event.target===event.currentTarget)onClose()}}>
  <header className="receipt-ingredient-picker__head">
   <div><small>QUẢN LÝ KHO / NHẬP NGUYÊN LIỆU</small><h2>Chọn nguyên liệu cần nhập</h2><p>Tích chọn các nguyên liệu để thêm vào phiếu nhập.</p></div>
   <button type="button" className="receipt-ingredient-picker__close" onClick={onClose} aria-label="Đóng"><X size={18}/></button>
  </header>
  <div className="receipt-ingredient-picker__body">
   <div className="receipt-ingredient-picker__tabs" role="group" aria-label="Phạm vi danh mục">
    <button type="button" className={mode==='recipes'?'active':''} aria-pressed={mode==='recipes'} onClick={()=>{setMode('recipes');setCategory('')}}>Nguyên liệu trong món ăn ({recipeIds.length})</button>
    <button type="button" className={mode==='all'?'active':''} aria-pressed={mode==='all'} onClick={()=>{setMode('all');setCategory('')}}>Toàn bộ danh mục ({ingredients.length})</button>
   </div>
   <div className="receipt-ingredient-picker__filters">
    <div className="receipt-ingredient-picker__search"><Search size={17} aria-hidden="true"/><input autoFocus value={search} onChange={event=>{setSearch(event.target.value)}} placeholder="Tìm theo tên hoặc mã nguyên liệu..." aria-label="Tìm nguyên liệu"/></div>
    <select aria-label="Lọc nhóm nguyên liệu" value={category} onChange={event=>{setCategory(event.target.value)}}>
     <option value="">Tất cả nhóm nguyên liệu</option>
     {categories.map(name=><option value={name} key={name}>{name}</option>)}
    </select>
   </div>
   <div className="receipt-ingredient-picker__meta">
    <span>{recipeLoading&&mode==='recipes'?'Đang tải nguyên liệu từ công thức…':`${filtered.length} nguyên liệu · Đã chọn ${selected.length}`}</span>
    <button type="button" disabled={!selectable.length||(!allShownSelected&&selected.length>=maxAdd)} onClick={selectAllFiltered}>{allShownSelected?'Bỏ chọn tất cả':'Chọn tất cả nguyên liệu'}</button>
   </div>
   <div className="receipt-ingredient-picker__list" role="group" aria-label="Danh sách nguyên liệu">
    {filtered.map(item=>{
     const inReceipt=used.has(item.id)
     const checked=selectedSet.has(item.id)
     return <label key={item.id} className={'receipt-ingredient-picker__item'+(checked?' selected':'')+(inReceipt?' already-added':'')}>
      <input type="checkbox" disabled={inReceipt||(!checked&&selected.length>=maxAdd)} checked={checked||inReceipt} onChange={event=>change(item.id,event.target.checked)}/>
      <span className="receipt-ingredient-picker__item-info"><strong>{item.name}</strong><small>{item.code} <span aria-hidden="true">·</span> {item.unit}{item.category?' · '+item.category:''}</small></span>
      {inReceipt?<em>Đã có trong phiếu</em>:checked?<Check size={17} aria-hidden="true"/>:null}
     </label>
    })}
    {!filtered.length&&<p className="receipt-ingredient-picker__empty">{recipeLoading?'Đang tải danh sách nguyên liệu…':recipeError&&mode==='recipes'?'Không tải được nguyên liệu từ công thức. Chọn “Toàn bộ danh mục” để tiếp tục.':mode==='recipes'&&!recipeIds.length?'Chưa có nguyên liệu trong công thức món ăn của Bếp. Hãy chọn “Toàn bộ danh mục”.':'Không có nguyên liệu phù hợp bộ lọc.'}</p>}
   </div>
   <div className="receipt-ingredient-picker__pages" aria-hidden="true"><span>Cuộn để xem toàn bộ danh sách</span></div>
  </div>
  <footer className="receipt-ingredient-picker__footer">
   <span>Đã chọn <strong>{selected.length}</strong> nguyên liệu <small>(tối đa {maxAdd} loại)</small></span>
   <div><button type="button" className="outline" onClick={onClose}>Hủy</button>
    <button type="button" className="primary" disabled={!selected.length} onClick={()=>onAdd(selected)}>Thêm {selected.length} nguyên liệu vào phiếu</button>
   </div>
  </footer>
 </dialog>
}
