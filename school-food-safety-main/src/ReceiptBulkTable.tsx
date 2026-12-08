import { Fragment, useState } from 'react'
import { ChevronDown, ChevronUp, Trash2 } from 'lucide-react'
import type { SupplyIngredient } from './lib/supplyApi'
import { receiptUnitOptions,preferredReceiptUnit,convertReceiptQuantity } from './lib/supervisionUnits'
import { formatMoneyInput,parseMoneyInput } from './lib/moneyInput'
import type { ReceiptLine } from './receipt-bulk-import'

const PAGE_SIZE=20

export function ReceiptBulkTable({lines,ingredients,onChange,onDelete}:{
 lines:ReceiptLine[];ingredients:SupplyIngredient[];
 onChange:(key:number,patch:Partial<ReceiptLine>)=>void;onDelete:(key:number)=>void
}){
 const [page,setPage]=useState(1)
 const [expanded,setExpanded]=useState<number|null>(null)
 const [search,setSearch]=useState('')
 const normalized=search.trim().toLocaleLowerCase('vi')
 const matches=normalized?lines.filter(line=>{
  const ingredient=ingredients.find(item=>item.id===line.ingredientId)
  return [ingredient?.code,ingredient?.name,line.lotCode,line.manufacturerLotCode].join(' ')
   .toLocaleLowerCase('vi').includes(normalized)
 }):lines
 const totalPages=Math.max(1,Math.ceil(matches.length/PAGE_SIZE))
 const current=Math.min(page,totalPages)
 const displayed=matches.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE)
 return <div className="receipt-bulk-grid">
  <p className="muted">Bảng nhập nhanh: mỗi dòng là một nguyên liệu/lô. Có thể sửa dữ liệu trước khi xác nhận. Nhấn “Chi tiết” để chỉnh mã lô, hạn dùng và lý do chênh lệch.</p>
  <label className="receipt-bulk-grid__search">Tìm trong các dòng của phiếu
   <input value={search} onChange={e=>{setSearch(e.target.value);setPage(1)}}
    placeholder="Mã, tên nguyên liệu hoặc mã lô..."/>
  </label>
  <div className="receipt-bulk-grid__scroll"><table>
   <thead><tr>
    <th>#</th><th>Nguyên liệu *</th><th>Hàng giao *</th><th>Nhập kho *</th>
    <th>Đơn vị *</th><th>Đơn giá (VND) *</th><th>Xuất xứ *</th><th>Đơn vị sản xuất *</th>
    <th>Bao gói *</th><th>Cảm quan *</th><th>Chi tiết</th><th></th>
   </tr></thead>
   <tbody>{displayed.map(line=>{
    const index=lines.findIndex(item=>item.key===line.key)
    const base=ingredients.find(item=>item.id===line.ingredientId)?.unit||''
    const open=expanded===line.key
    return <Fragment key={line.key}><tr className="receipt-bulk-grid__row">
     <td className="receipt-bulk-grid__index">{index+1}</td>
     <td><select aria-label={'Nguyên liệu dòng '+(index+1)} required value={line.ingredientId}
      onChange={event=>{
       const ingredient=ingredients.find(item=>item.id===event.target.value)
       onChange(line.key,{ingredientId:event.target.value,unit:preferredReceiptUnit(ingredient?.unit||''),quantity:'',deliveredQuantity:'',unitPrice:''})
      }}>
      <option value="">Chọn nguyên liệu</option>
      {ingredients.map(item=><option value={item.id} key={item.id}>{item.code} · {item.name}</option>)}
     </select></td>
     <td><input type="number" aria-label={'Hàng giao dòng '+(index+1)} required min="0.000001" step="any"
      value={line.deliveredQuantity} onChange={event=>onChange(line.key,{deliveredQuantity:event.target.value})}/></td>
     <td><input type="number" aria-label={'Thực nhập dòng '+(index+1)} required min="0.000001" step="any"
      value={line.quantity} onChange={event=>onChange(line.key,{quantity:event.target.value})}/></td>
     <td><select aria-label={'Đơn vị dòng '+(index+1)} required value={line.unit}
      onChange={event=>{
       const target=event.target.value
       if(!line.unit||!base){onChange(line.key,{unit:target});return}
       const amount=line.quantity?convertReceiptQuantity(Number(line.quantity),line.unit,target):0
       const delivered=line.deliveredQuantity?convertReceiptQuantity(Number(line.deliveredQuantity),line.unit,target):0
       const factor=convertReceiptQuantity(1,line.unit,target)
       if(amount===null||delivered===null||factor===null||factor<=0){window.alert('Đơn vị không tương thích.');return}
       const price=line.unitPrice?Number((Number(line.unitPrice)/factor).toFixed(6)):0
       if(line.unitPrice&&(price<=0||Math.round(Number(line.quantity)*Number(line.unitPrice))!==Math.round(amount*price))){
        window.alert('Đổi đơn vị có thể làm sai thành tiền. Hãy giữ đơn vị hiện tại.');return
       }
       onChange(line.key,{unit:target,quantity:line.quantity?String(amount):'',
         deliveredQuantity:line.deliveredQuantity?String(delivered):'',
         unitPrice:line.unitPrice?String(price):''})
      }}>
      <option value="">Đơn vị</option>
      {receiptUnitOptions(base).map(unit=><option key={unit} value={unit}>{unit}</option>)}
     </select></td>
     <td><input type="text" inputMode="decimal" required aria-label={'Đơn giá dòng '+(index+1)}
       value={formatMoneyInput(line.unitPrice)} onChange={event=>onChange(line.key,{unitPrice:parseMoneyInput(event.target.value,6)})}/></td>
     <td><input required aria-label={'Xuất xứ dòng '+(index+1)} maxLength={160} value={line.origin}
       onChange={event=>onChange(line.key,{origin:event.target.value})}/></td>
     <td><input required aria-label={'Đơn vị sản xuất dòng '+(index+1)} maxLength={160} value={line.producer}
       onChange={event=>onChange(line.key,{producer:event.target.value})}/></td>
     <td><select aria-label={'Bao gói dòng '+(index+1)} required value={line.packagingStatus}
       onChange={event=>onChange(line.key,{packagingStatus:event.target.value as ReceiptLine['packagingStatus']})}>
       <option value="PENDING">Chưa kiểm tra</option><option value="PASS">Đạt</option>
     </select></td>
     <td><select aria-label={'Cảm quan dòng '+(index+1)} required value={line.sensoryStatus}
       onChange={event=>onChange(line.key,{sensoryStatus:event.target.value as ReceiptLine['sensoryStatus']})}>
       <option value="PENDING">Chưa kiểm tra</option><option value="PASS">Đạt</option>
     </select></td>
     <td><button type="button" className="outline receipt-bulk-grid__action" onClick={()=>setExpanded(open?null:line.key)}>
       {open?<ChevronUp size={14}/>:<ChevronDown size={14}/>} Chi tiết
     </button>
     </td>
     <td><button className="outline receipt-bulk-grid__delete" type="button" disabled={lines.length===1}
      aria-label={'Xóa dòng '+(index+1)} onClick={()=>onDelete(line.key)}><Trash2 size={15}/></button></td>
    </tr>
    {open&&<tr className="receipt-bulk-grid__expanded"><td colSpan={12}><div className="receipt-bulk-grid__details">

      <label>Mã lô nội bộ (để trống để tự sinh)<input value={line.lotCode} maxLength={100} onChange={e=>onChange(line.key,{lotCode:e.target.value})}/></label>
      <label>Mã lô nhà sản xuất<input value={line.manufacturerLotCode} maxLength={100} onChange={e=>onChange(line.key,{manufacturerLotCode:e.target.value})}/></label>
      <label>Hạn sử dụng<input type="date" value={line.expiryDate} onChange={e=>onChange(line.key,{expiryDate:e.target.value})}/></label>
      <label>Vị trí lưu<input value={line.storageLocation} maxLength={120} onChange={e=>onChange(line.key,{storageLocation:e.target.value})}/></label>
      <label>Lý do chênh lệch (nếu có)<textarea rows={2} maxLength={500} value={line.rejectionReason}
        onChange={e=>onChange(line.key,{rejectionReason:e.target.value})}/></label>
     </div></td></tr>}
    </Fragment>
   })}</tbody>
  </table></div>
  <div className="receipt-bulk-grid__pagination">
   <span>{matches.length?`Hiển thị ${(current-1)*PAGE_SIZE+1}–${Math.min(current*PAGE_SIZE,matches.length)} / ${matches.length} dòng`:'Không tìm thấy dòng phù hợp'}{search?` (tổng ${lines.length} dòng trong phiếu)`:''}</span>
   <div>
    <button type="button" className="outline" disabled={current===1} onClick={()=>setPage(current-1)}>Trước</button>
    <span>Trang {current}/{totalPages}</span>
    <button type="button" className="outline" disabled={current===totalPages} onClick={()=>setPage(current+1)}>Sau</button>
   </div>
  </div>
 </div>
}
