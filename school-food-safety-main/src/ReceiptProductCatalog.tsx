import { useMemo, useState } from 'react'
import type { SupplyIngredient } from './lib/supplyApi'
import { normalizeIngredient } from './receipt-bulk-import'

const PAGE_SIZE=12

/** Select registered products in bulk without creating fictional stock or catalog records. */
export function ReceiptProductCatalog({products,remaining,onAdd,onClose}:{
 products:SupplyIngredient[];remaining:number;onAdd:(ids:string[])=>void;onClose:()=>void
}){
 const [query,setQuery]=useState('')
 const [category,setCategory]=useState('')
 const [selected,setSelected]=useState<string[]>([])
 const [page,setPage]=useState(1)
 const categories=useMemo(()=>Array.from(new Set(products.map(item=>item.category?.trim()).filter((s):s is string=>Boolean(s)))).sort((a,b)=>a.localeCompare(b,'vi')),[products])
 const results=useMemo(()=>products.filter(item=>{
  const q=normalizeIngredient(query)
  return (!category||(category==='__other'? !item.category?.trim():item.category?.trim()===category))
   &&normalizeIngredient(item.code+' '+item.name+' '+(item.category??'')).includes(q)
 }).sort((a,b)=>a.name.localeCompare(b.name,'vi')),[products,query,category])
 const pages=Math.max(1,Math.ceil(results.length/PAGE_SIZE))
 const visible=results.slice((Math.min(page,pages)-1)*PAGE_SIZE,Math.min(page,pages)*PAGE_SIZE)
 const selectedSet=new Set(selected)
 const toggle=(id:string)=>setSelected(current=>current.includes(id)?current.filter(x=>x!==id):[...current,id])
 const add=()=>{if(selected.length&&selected.length<=remaining){onAdd(selected);setSelected([])}}
 const canAdd=remaining>0&&selected.length>0&&selected.length<=remaining
 return <section className="receipt-product-catalog" aria-label="Danh mục sản phẩm để thêm vào phiếu nhập">
  <header className="receipt-product-catalog__header">
   <div><strong>Danh mục Product · Chọn hàng nhập kho</strong>
    <p>Tích chọn nhiều thực phẩm, gia vị hoặc phụ liệu rồi thêm vào bảng phiếu nhập. Sản phẩm lấy từ danh mục đã đăng ký.</p>
   </div>
   <button type="button" className="outline" onClick={onClose}>Đóng danh mục</button>
  </header>
  <div className="receipt-product-catalog__filters">
   <label>Tìm theo mã hoặc tên
    <input value={query} onChange={e=>{setQuery(e.target.value);setPage(1)}} placeholder="Ví dụ: dầu ăn, nước tương, gạo..."/>
   </label>
   <label>Nhóm sản phẩm
    <select value={category} onChange={e=>{setCategory(e.target.value);setPage(1)}}>
     <option value="">Tất cả nhóm</option>
     {categories.map(c=><option key={c} value={c}>{c}</option>)}
     {products.some(item=>!item.category?.trim())&&<option value="__other">Chưa phân nhóm</option>}
    </select>
   </label>
  </div>
  <div className="receipt-product-catalog__scroll">
   <table>
    <thead><tr><th scope="col">Chọn</th><th scope="col">Mã</th><th scope="col">Sản phẩm / nguyên liệu</th><th scope="col">Nhóm</th><th scope="col">ĐVT kho</th></tr></thead>
    <tbody>{visible.map(item=><tr key={item.id}>
     <td><input type="checkbox" checked={selectedSet.has(item.id)} onChange={()=>toggle(item.id)} aria-label={'Chọn '+item.name}/></td>
     <td>{item.code}</td><td><strong>{item.name}</strong></td><td>{item.category||'Chưa phân nhóm'}</td><td>{item.unit}</td>
    </tr>)}
    {!visible.length&&<tr><td colSpan={5}>Không có sản phẩm phù hợp. Hãy kiểm tra danh mục nguyên liệu của bếp.</td></tr>}
    </tbody>
   </table>
  </div>
  <footer className="receipt-product-catalog__footer">
   <span>{results.length} sản phẩm · Đã chọn {selected.length} · Còn tối đa {remaining} dòng có thể thêm</span>
   <div className="receipt-product-catalog__pages">
    <button type="button" className="outline" disabled={page<=1} onClick={()=>setPage(v=>v-1)}>Trước</button>
    <span>{Math.min(page,pages)}/{pages}</span>
    <button type="button" className="outline" disabled={page>=pages} onClick={()=>setPage(v=>v+1)}>Sau</button>
   </div>
   <button type="button" className="primary" disabled={!canAdd} onClick={add}>Thêm {selected.length} sản phẩm vào phiếu</button>
  </footer>
  {selected.length>remaining&&<p role="alert" className="receipt-product-catalog__notice">Đã chọn vượt giới hạn dòng phiếu. Hãy bỏ bớt {selected.length-remaining} sản phẩm.</p>}
 </section>
}
