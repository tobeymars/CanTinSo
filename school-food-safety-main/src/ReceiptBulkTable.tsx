import { useMemo, useState } from 'react'
import { Plus, Search, Trash2, X, SlidersHorizontal } from 'lucide-react'
import type { SupplyIngredient, SupplyLot } from './lib/supplyApi'
import { convertReceiptQuantity, preferredReceiptUnit, receiptUnitOptions } from './lib/supervisionUnits'
import { formatMoneyInput, parseMoneyInput } from './lib/moneyInput'
import type { ReceiptLine } from './receipt-bulk-import'

const PAGE_SIZE=20
const normalize=(text:string)=>text.normalize('NFD').replace(/[\u0300-\u036f]/g,'')
 .replace(/đ/gi,'d').toLocaleLowerCase('vi')
const money=(n:number)=>n.toLocaleString('vi-VN',{maximumFractionDigits:0})+' đ'

export function ReceiptBulkTable({lines,ingredients,existingLots,supplierId,lotCodes,onChange,onDelete,onAdd,onBrowse}:{
 lines:ReceiptLine[];ingredients:SupplyIngredient[];existingLots:SupplyLot[];supplierId:string;lotCodes:string[];
 onChange:(key:number,patch:Partial<ReceiptLine>)=>void;onDelete:(key:number)=>void;onAdd:()=>void;onBrowse:()=>void
}){
 const [page,setPage]=useState(1)
 const [exceptionKey,setExceptionKey]=useState<number|null>(null)
 const [search,setSearch]=useState('')
 const [picker,setPicker]=useState<number|null>(null)
 const [pickerText,setPickerText]=useState('')
 const byId=useMemo(()=>new Map(ingredients.map(item=>[item.id,item])),[ingredients])
 const exceptionLine=lines.find(line=>line.key===exceptionKey)
 const matching=useMemo(()=>lines.filter(line=>{
  if(!search.trim())return true
  const ingredient=byId.get(line.ingredientId)
  return normalize([ingredient?.code,ingredient?.name,line.lotCode,line.manufacturerLotCode]
   .join(' ')).includes(normalize(search.trim()))
 }),[lines,byId,search])
 const totalPages=Math.max(1,Math.ceil(matching.length/PAGE_SIZE))
 const current=Math.min(page,totalPages)
 const displayed=matching.slice((current-1)*PAGE_SIZE,current*PAGE_SIZE)
 const choices=useMemo(()=>{
  const q=normalize(pickerText.trim())
  return ingredients.filter(item=>normalize(item.code+' '+item.name).includes(q)).slice(0,60)
 },[ingredients,pickerText])
 const sum=lines.reduce((total,line)=>total+Math.round((Number(line.quantity)||0)*(Number(line.unitPrice)||0)),0)
 const complete=lines.filter(line=>line.ingredientId&&line.origin.trim()&&line.producer.trim()&&
  line.packagingStatus==='PASS'&&line.sensoryStatus==='PASS'&&line.unit&&
  Number(line.quantity)>0&&Number(line.deliveredQuantity)>=Number(line.quantity)&&Number(line.unitPrice)>0).length
 const selectIngredient=(key:number,item:SupplyIngredient)=>{
  const unit=preferredReceiptUnit(item.unit)
  const factor=convertReceiptQuantity(1,unit,item.unit)
  const price=item.defaultUnitPrice&&factor!==null?String(Number((Number(item.defaultUnitPrice)*factor).toFixed(6))):''
  onChange(key,{ingredientId:item.id,unit,quantity:'',deliveredQuantity:'',unitPrice:price})
  setPicker(null)
  setPickerText('')
 }
 const changeUnit=(line:ReceiptLine,target:string)=>{
  const base=byId.get(line.ingredientId)?.unit
  if(!line.unit||!base){onChange(line.key,{unit:target});return}
  const qty=line.quantity?convertReceiptQuantity(Number(line.quantity),line.unit,target):0
  const delivered=line.deliveredQuantity?convertReceiptQuantity(Number(line.deliveredQuantity),line.unit,target):0
  const factor=convertReceiptQuantity(1,line.unit,target)
  if(qty===null||delivered===null||factor===null||factor<=0){window.alert('Đơn vị không tương thích.');return}
  const price=line.unitPrice?Number((Number(line.unitPrice)/factor).toFixed(6)):0
  if(line.unitPrice&&(price<=0||Math.round(Number(line.quantity)*Number(line.unitPrice))!==Math.round(qty*price))){
   window.alert('Đổi đơn vị sẽ làm sai thành tiền. Giữ đơn vị hiện tại.');return
  }
  onChange(line.key,{unit:target,quantity:line.quantity?String(qty):'',
   deliveredQuantity:line.deliveredQuantity?String(delivered):'',
   unitPrice:line.unitPrice?String(price):''})
 }
 return <section className="receipt-simple">
  <div className="receipt-simple__toolbar">
   <div><strong>Chi tiết hàng hóa</strong><span>{lines.length} dòng · {complete} dòng đã kiểm nhận đầy đủ</span></div>
   <label className="receipt-simple__search"><Search size={15}/>
    <input value={search} onChange={event=>{setSearch(event.target.value);setPage(1)}}
     placeholder="Tìm hàng hóa trong phiếu..." aria-label="Tìm hàng hóa trong phiếu"/>
   </label>
  </div>
  <div className="receipt-simple__scroller"><table className="receipt-simple__table">
   <thead><tr>
    <th>Mã hàng hóa</th><th>Tên hàng hóa</th><th>Số lô</th><th>Hạn sử dụng</th>
    <th>Số lượng hàng giao</th><th>Số lượng thực nhập</th><th>Đơn vị tính</th><th>Đơn giá (VND)</th><th>Thành tiền</th><th>Thao tác</th>
   </tr></thead>
   <tbody>
    {displayed.map(line=>{
     const ingredient=byId.get(line.ingredientId)
     const position=lines.findIndex(item=>item.key===line.key)+1
     const cost=Math.round((Number(line.quantity)||0)*(Number(line.unitPrice)||0))
     const displayedLotCode=line.lotCode||lotCodes[line.key-1]||''
     const hasException=Boolean(line.lotCode||line.manufacturerLotCode||line.rejectionReason||Number(line.deliveredQuantity)>Number(line.quantity))
     return <tr className="receipt-simple__line" key={line.key}>
       <td className="receipt-simple__code">{ingredient?.code??'—'}</td>
       <td><button className="receipt-simple__choose" type="button" onClick={()=>{setPicker(line.key);setPickerText('')}}>
        <span>{ingredient?.name??'Chọn nguyên liệu...'}</span><Search size={15}/>
       </button></td>
       <td><input aria-label={'Mã lô tự động dòng '+position} value={displayedLotCode} readOnly
         title={line.lotCode?'Đang nhập bổ sung lô đã tồn tại':'Mã lô do hệ thống tự tạo, không thể chỉnh sửa'}
         placeholder="Đang cấp mã lô..." className="receipt-simple__readonly"/></td>
       <td><input type="date" aria-label={'Hạn dùng dòng '+position} value={line.expiryDate}
         onChange={e=>onChange(line.key,{expiryDate:e.target.value})}/></td>
       <td><input type="number" min="0.000001" step="any" required aria-label={'Số lượng hàng giao dòng '+position}
         value={line.deliveredQuantity} onChange={e=>onChange(line.key,{deliveredQuantity:e.target.value})}
         aria-invalid={line.deliveredQuantity!==''&&Number(line.deliveredQuantity)<Number(line.quantity)}
         title="Số lượng do nhà cung cấp giao thực tế"/></td>
       <td><input type="number" min="0.000001" step="any" required aria-label={'Số lượng thực nhập dòng '+position}
         value={line.quantity} onChange={e=>{
          const v=e.target.value
          const syncDelivery=line.deliveredQuantity===''||line.deliveredQuantity===line.quantity
          onChange(line.key,{quantity:v,...(syncDelivery?{deliveredQuantity:v}:{})})
         }} aria-invalid={line.deliveredQuantity!==''&&Number(line.deliveredQuantity)<Number(line.quantity)}
         title="Số lượng chấp nhận nhập vào tồn kho"/></td>
       <td><select required aria-label={'Đơn vị dòng '+position} value={line.unit}
         onChange={e=>changeUnit(line,e.target.value)}>
         <option value="">Chọn</option>
         {receiptUnitOptions(ingredient?.unit??'').filter(Boolean).map(unit=><option key={unit} value={unit}>{unit}</option>)}
       </select></td>
       <td><input type="text" inputMode="decimal" required aria-label={'Đơn giá dòng '+position}
         value={formatMoneyInput(line.unitPrice)} onChange={e=>onChange(line.key,{unitPrice:parseMoneyInput(e.target.value,6)})}/></td>
       <td className="receipt-simple__amount">{money(cost)}</td>
       <td className="receipt-simple__actions">
        {line.deliveredQuantity!==''&&line.quantity!==''&&Number(line.deliveredQuantity)<Number(line.quantity)&&
         <span className="receipt-simple__quantity-error" role="alert" title="Số hàng giao không được thấp hơn số thực nhập">Giao thiếu</span>}
        {line.deliveredQuantity!==''&&line.quantity!==''&&Number(line.deliveredQuantity)>Number(line.quantity)&&
         <span className="receipt-simple__quantity-difference" title="Cần ghi lý do chênh lệch trong Ngoại lệ">Có chênh lệch</span>}
        <button type="button" className={'receipt-simple__detail'+(hasException?' needs-review':'')}
         onClick={()=>setExceptionKey(line.key)}
         aria-label={'Thông tin riêng dòng '+position} title="Chỉnh thông tin riêng hoặc nhập bổ sung lô cũ">
         <SlidersHorizontal size={15}/><span>Ngoại lệ</span>
        </button>
        <button type="button" className="receipt-simple__remove" disabled={lines.length===1}
         aria-label={'Xóa dòng '+position} onClick={()=>onDelete(line.key)}><Trash2 size={15}/></button>
       </td>
      </tr>
    })}
    {!matching.length&&<tr><td colSpan={10} className="receipt-simple__empty">Không có nguyên liệu phù hợp với từ khóa.</td></tr>}
    <tr className="receipt-simple__total"><td colSpan={8}>TỔNG CỘNG</td><td>{money(sum)}</td><td>{lines.length} dòng</td></tr>
   </tbody>
  </table></div>
  <div className="receipt-simple__bottom">
   <div className="receipt-simple__add-actions">
    <button type="button" className="primary" onClick={onBrowse}><Search size={15}/> Chọn nguyên liệu từ các món ăn</button>
    <button type="button" className="outline" onClick={onAdd}><Plus size={15}/> Thêm dòng nguyên liệu</button>
   </div>
   <div className="receipt-simple__pages">
    <span>Trang {current}/{totalPages} · {matching.length} dòng</span>
    <button type="button" disabled={current===1} onClick={()=>setPage(current-1)}>Trước</button>
    <button type="button" disabled={current===totalPages} onClick={()=>setPage(current+1)}>Sau</button>
   </div>
  </div>
  {exceptionLine&&<div className="receipt-simple__overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setExceptionKey(null)}}>
   <section className="receipt-simple__exception-dialog" role="dialog" aria-modal="true" aria-label="Thông tin riêng từng lô">
    <div className="receipt-simple__picker-header"><strong>Thông tin riêng · Dòng {lines.findIndex(line=>line.key===exceptionLine.key)+1}</strong>
     <button type="button" aria-label="Đóng thông tin riêng" onClick={()=>setExceptionKey(null)}><X size={18}/></button></div>
    <p className="muted">Số lượng giao và số thực nhập sửa trực tiếp trên bảng. Dùng phần này để giải trình chênh lệch, nhập bổ sung lô cũ hoặc khai báo thông tin riêng.</p>
    <div className="receipt-simple__details-grid">
     <label>Nhập bổ sung lô hiện có
      <select value={exceptionLine.lotCode} onChange={e=>onChange(exceptionLine.key,{lotCode:e.target.value})}>
       <option value="">Tạo lô mới tự động · {lotCodes[exceptionLine.key-1]||'đang cấp mã'}</option>
       {existingLots.filter(lot=>lot.ingredientId===exceptionLine.ingredientId&&lot.supplierId===supplierId&&lot.status==='AVAILABLE'&&lot.remainingQty>0)
        .map(lot=><option key={lot.id} value={lot.lotCode}>{lot.lotCode}</option>)}
      </select>
     </label>
     <label>Xuất xứ / nguồn gốc *<input required maxLength={160} value={exceptionLine.origin}
      onChange={e=>onChange(exceptionLine.key,{origin:e.target.value})}/></label>
     <label>Đơn vị sản xuất / đóng gói *<input required maxLength={160} value={exceptionLine.producer}
      onChange={e=>onChange(exceptionLine.key,{producer:e.target.value})}/></label>
     <label>Mã lô trên bao bì<input maxLength={100} value={exceptionLine.manufacturerLotCode}
      onChange={e=>onChange(exceptionLine.key,{manufacturerLotCode:e.target.value})}/></label>
     <label>Vị trí lưu kho<input maxLength={120} value={exceptionLine.storageLocation}
      onChange={e=>onChange(exceptionLine.key,{storageLocation:e.target.value})}/></label>
     <label>Đánh giá bao gói *<select value={exceptionLine.packagingStatus} onChange={e=>onChange(exceptionLine.key,{packagingStatus:e.target.value as ReceiptLine['packagingStatus']})}>
      <option value="PENDING">Chưa kiểm tra</option><option value="PASS">Đạt</option></select></label>
     <label>Đánh giá cảm quan *<select value={exceptionLine.sensoryStatus} onChange={e=>onChange(exceptionLine.key,{sensoryStatus:e.target.value as ReceiptLine['sensoryStatus']})}>
      <option value="PENDING">Chưa kiểm tra</option><option value="PASS">Đạt</option></select></label>
     {Number(exceptionLine.deliveredQuantity)>Number(exceptionLine.quantity)&&
      <label className="receipt-simple__wide">Lý do chênh lệch hàng giao / nhập *<textarea rows={2}
       minLength={10} maxLength={500} required value={exceptionLine.rejectionReason}
       onChange={e=>onChange(exceptionLine.key,{rejectionReason:e.target.value})}/></label>}
    </div>
    <div className="receipt-simple__exception-footer"><button type="button" className="primary" onClick={()=>setExceptionKey(null)}>Đóng thông tin riêng</button></div>
   </section>
  </div>}
  {picker!==null&&<div className="receipt-simple__overlay" role="presentation" onMouseDown={e=>{if(e.target===e.currentTarget)setPicker(null)}}>
   <section className="receipt-simple__picker" role="dialog" aria-modal="true" aria-label="Chọn nguyên liệu">
    <div className="receipt-simple__picker-header"><strong>Chọn nguyên liệu từ danh mục</strong>
     <button type="button" aria-label="Đóng" onClick={()=>setPicker(null)}><X size={18}/></button></div>
    <label className="receipt-simple__picker-search"><Search size={17}/><input autoFocus
     value={pickerText} onChange={e=>setPickerText(e.target.value)} placeholder="Nhập mã hoặc tên nguyên liệu..."/></label>
    <div className="receipt-simple__picker-options">{choices.map(item=><button type="button" key={item.id}
     onClick={()=>selectIngredient(picker,item)}><strong>{item.name}</strong><span>{item.code} · {item.unit}</span></button>)}
     {!choices.length&&<p>Không tìm thấy nguyên liệu.</p>}
    </div>
   </section>
  </div>}
 </section>
}
