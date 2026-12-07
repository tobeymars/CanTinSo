import { useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { PackagePlus, Pencil, Search } from 'lucide-react'
import { getSupplyProducts, saveSupplyProduct, setSupplyProductStatus } from './lib/supplyApi'
import type { SupplyIngredient, SupplyProduct, SupplyProductInput } from './lib/supplyApi'
import { IngredientSearchSelect } from './IngredientSearchSelect'
import './RealProductCatalog.css'

const blank=():SupplyProductInput=>({
  ingredientId:'',code:'',name:'',brand:'',specification:'',barcode:'',packagingQuantity:null,packagingUnit:'',
})
export default function RealProductCatalog({kitchenId,ingredients,canEdit}:{
  kitchenId:string;ingredients:SupplyIngredient[];canEdit:boolean;
}){
  const client=useQueryClient()
  const products=useQuery({queryKey:['supply-products',kitchenId],queryFn:()=>getSupplyProducts(kitchenId),enabled:!!kitchenId})
  const [search,setSearch]=useState('')
  const [editing,setEditing]=useState<string|null>(null)
  const [opened,setOpened]=useState(false)
  const [form,setForm]=useState<SupplyProductInput>(blank)
  const [busy,setBusy]=useState(false)
  const [message,setMessage]=useState('')
  const [error,setError]=useState('')
  const filtered=useMemo(()=>products.data?.filter(item=>
    [item.code,item.name,item.brand??'',item.ingredient.name,item.ingredient.code].join(' ')
      .toLocaleLowerCase('vi').includes(search.trim().toLocaleLowerCase('vi')))||[],[products.data,search])
  const update=<K extends keyof SupplyProductInput>(key:K,value:SupplyProductInput[K])=>setForm(old=>({...old,[key]:value}))
  const create=()=>{setEditing(null);setForm(blank());setError('');setMessage('');setOpened(true)}
  const edit=(item:SupplyProduct)=>{
    setEditing(item.id);setOpened(true);setError('');setMessage('')
    setForm({ingredientId:item.ingredientId,code:item.code,name:item.name,brand:item.brand||'',
      specification:item.specification||'',barcode:item.barcode||'',
      packagingQuantity:item.packagingQuantity===null?null:Number(item.packagingQuantity),
      packagingUnit:item.packagingUnit||''})
  }
  const submit=async(event:FormEvent)=>{
    event.preventDefault();setBusy(true);setError('');setMessage('')
    try{
      await saveSupplyProduct(kitchenId,form,editing||undefined)
      await client.invalidateQueries({queryKey:['supply-products',kitchenId]})
      setOpened(false);setEditing(null);setForm(blank());setMessage('Đã lưu sản phẩm trong danh mục bếp.')
    }catch(e){setError(e instanceof Error?e.message:'Không lưu được sản phẩm.')}
    finally{setBusy(false)}
  }
  const toggle=async(item:SupplyProduct)=>{
    setBusy(true);setError('');setMessage('')
    try{
      await setSupplyProductStatus(kitchenId,item.id,!item.isActive)
      await client.invalidateQueries({queryKey:['supply-products',kitchenId]})
      setMessage('Đã cập nhật trạng thái sản phẩm.')
    }catch(e){setError(e instanceof Error?e.message:'Không cập nhật được trạng thái sản phẩm.')}
    finally{setBusy(false)}
  }
  return <section className="supply-product-catalog">
    <div className="supply-product-catalog__heading">
      <div><h3>Danh mục sản phẩm</h3>
        <p className="muted">Sản phẩm là hàng hóa thực tế của bếp (mã SKU, thương hiệu, quy cách). Mỗi sản phẩm gắn với một nguyên liệu chuẩn để tính định lượng, dinh dưỡng và tồn kho.</p></div>
      {canEdit&&<button type="button" className="primary" onClick={create}><PackagePlus size={17}/> Thêm sản phẩm</button>}
    </div>
    <label className="supply-product-catalog__search"><Search size={17}/><input aria-label="Tìm sản phẩm" value={search} onChange={event=>setSearch(event.target.value)}
      placeholder="Tìm mã sản phẩm, tên, thương hiệu hoặc nguyên liệu..."/></label>
    {message&&<p className="supply-product-catalog__success" role="status">{message}</p>}
    {error&&<p className="error" role="alert">{error}</p>}
    {opened&&canEdit&&<form className="supply-product-catalog__form" onSubmit={event=>void submit(event)}>
      <div className="supply-product-catalog__form-title"><strong>{editing?'Chỉnh sửa sản phẩm':'Thêm sản phẩm mới'}</strong>
        <button type="button" className="outline" disabled={busy} onClick={()=>setOpened(false)}>Đóng</button></div>
      <div className="supply-product-catalog__form-grid">
        <label>Mã sản phẩm *<input required maxLength={60} value={form.code} onChange={event=>update('code',event.target.value)} placeholder="VD: GAO-ST25-5KG"/></label>
        <label>Tên sản phẩm *<input required maxLength={200} value={form.name} onChange={event=>update('name',event.target.value)} placeholder="VD: Gạo tẻ túi 5 kg"/></label>
        <div className="supply-product-catalog__ingredient"><span>Nguyên liệu chuẩn *</span>
          <IngredientSearchSelect ingredients={ingredients} lineNumber={1} value={form.ingredientId} onChange={value=>update('ingredientId',value)}/></div>
        <label>Thương hiệu<input maxLength={120} value={form.brand} onChange={event=>update('brand',event.target.value)} placeholder="Tên thương hiệu (nếu có)"/></label>
        <label>Quy cách mô tả<input maxLength={250} value={form.specification} onChange={event=>update('specification',event.target.value)} placeholder="VD: Túi hút chân không 5 kg"/></label>
        <label>Mã vạch<input maxLength={100} value={form.barcode} onChange={event=>update('barcode',event.target.value)} placeholder="Mã vạch (nếu có)"/></label>
        <label>Số lượng / bao gói<input type="number" min="0.001" max="999999999" step="0.001" value={form.packagingQuantity??''} onChange={event=>update('packagingQuantity',event.target.value?Number(event.target.value):null)} placeholder="5"/></label>
        <label>Đơn vị bao gói<input maxLength={40} value={form.packagingUnit} onChange={event=>update('packagingUnit',event.target.value)} placeholder="kg, g, lít..."/></label>
      </div>
      <div className="supply-product-catalog__form-actions">
        <button type="button" className="outline" disabled={busy} onClick={()=>setOpened(false)}>Hủy</button>
        <button type="submit" className="primary" disabled={busy||!form.ingredientId}>{busy?'Đang lưu...':'Lưu sản phẩm'}</button>
      </div>
    </form>}
    {products.isLoading?<p className="muted">Đang tải danh mục sản phẩm…</p>:
      products.isError?<p role="alert" className="error">Không thể tải danh mục sản phẩm: {products.error.message}</p>:
      filtered.length?<div className="supply-table-scroll"><table className="supply-table">
        <thead><tr><th>Mã SKU</th><th>Sản phẩm</th><th>Nguyên liệu chuẩn</th><th>Quy cách</th><th>Trạng thái</th>{canEdit&&<th>Thao tác</th>}</tr></thead>
        <tbody>{filtered.map(item=><tr key={item.id}>
          <td><strong>{item.code}</strong></td>
          <td><strong>{item.name}</strong><small style={{display:'block'}}>{item.brand||'Chưa có thương hiệu'}</small></td>
          <td>{item.ingredient.name}<small style={{display:'block'}}>{item.ingredient.code}</small></td>
          <td>{item.packagingQuantity?Number(item.packagingQuantity).toLocaleString('vi-VN')+' '+(item.packagingUnit||''):item.specification||'—'}</td>
          <td>{item.isActive?'Đang sử dụng':'Ngừng sử dụng'}</td>
          {canEdit&&<td><div className="supply-product-catalog__actions">
            <button type="button" className="outline" disabled={busy} onClick={()=>edit(item)}><Pencil size={14}/> Sửa</button>
            <button type="button" className="outline" disabled={busy} onClick={()=>void toggle(item)}>{item.isActive?'Ngừng dùng':'Kích hoạt'}</button>
          </div></td>}
        </tr>)}</tbody>
      </table></div>:<p className="supply-product-catalog__empty">
        {search?'Không có sản phẩm phù hợp với từ khóa.':'Chưa có sản phẩm trong danh mục. Bếp có thể tạo sản phẩm và liên kết với nguyên liệu chuẩn.'}</p>}
  </section>
}
