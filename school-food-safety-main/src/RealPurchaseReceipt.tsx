import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { createSupplyPurchase, getNextSupplyReceiptNumber, getSupplyLotCodePreviews } from './lib/supplyApi'
import type { StockEvidenceInput } from './lib/supplyApi'
import { StockEvidenceFields,StockInspectionFields,emptyInspection } from './StockVoucherEvidenceFields'
import type { SupplyIngredient,SupplySupplier,SupplyLot } from './lib/supplyApi'
import { convertReceiptQuantity } from './lib/supervisionUnits'
import { ReceiptBulkImportPanel } from './ReceiptBulkImportPanel'
import { ReceiptBulkTable } from './ReceiptBulkTable'
import { MAX_RECEIPT_LINES,blankReceiptLine } from './receipt-bulk-import'
import type { ReceiptLine } from './receipt-bulk-import'

type Line=ReceiptLine
const blank=blankReceiptLine
const cash=(n:number)=>n.toLocaleString('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0})
export default function RealPurchaseReceipt({kitchenId,ingredients,suppliers,existingLots,canEdit,busy,execute,onSaved,error}:{
  kitchenId:string;ingredients:SupplyIngredient[];suppliers:SupplySupplier[];existingLots:SupplyLot[];canEdit:boolean;busy:boolean;
  execute:(action:()=>Promise<unknown>,success:string)=>Promise<void>;onSaved:()=>void;error?:string;
}){
  const queryClient=useQueryClient()
  // A fresh preview batch for every new receipt form, never reuse lot IDs from an older form.
  const [lotPreviewSession]=useState(()=>Date.now()+'-'+Math.random())
  const lotPreviews=useQuery({queryKey:['supply-lot-previews',kitchenId,lotPreviewSession],queryFn:()=>getSupplyLotCodePreviews(kitchenId,MAX_RECEIPT_LINES),enabled:!!kitchenId,staleTime:Infinity})
  const nextNumber=useQuery({queryKey:['supply-receipt-next-number',kitchenId],queryFn:()=>getNextSupplyReceiptNumber(kitchenId),enabled:!!kitchenId,staleTime:0,refetchOnWindowFocus:true})
  const [supplierId,setSupplierId]=useState('')
  const [description,setDescription]=useState('')
  const [inspection,setInspection]=useState(emptyInspection)
  const [evidences,setEvidences]=useState<StockEvidenceInput[]>([])
  const [lines,setLines]=useState<Line[]>([blank(1)])
  const [showTools,setShowTools]=useState(false)
  const lotCodeFor=(line:Line)=>line.lotCode.trim()||(lotPreviews.data?.codes[line.key-1]??'')
  const sum=lines.reduce((total,line)=>total+Math.round((Number(line.quantity)||0)*(Number(line.unitPrice)||0)),0)
  function change(key:number,patch:Partial<Line>){setLines(rows=>rows.map(line=>line.key===key?{...line,...patch}:line))}
  function importRows(parsed:Line[]){
    setLines(parsed.map((line,index)=>({...line,key:index+1,
      lotCode:existingLots.some(lot=>lot.lotCode===line.lotCode)?line.lotCode:''})))
    setShowTools(false)
  }
  function applyDefaults(data:{origin:string;producer:string;storageLocation:string;expiryDate:string;confirmed:boolean}){
    setLines(rows=>rows.map(line=>({
      ...line,
      origin:line.origin||data.origin,
      producer:line.producer||data.producer,
      storageLocation:line.storageLocation||data.storageLocation,
      expiryDate:line.expiryDate||data.expiryDate,
      ...(data.confirmed?{packagingStatus:'PASS' as const,sensoryStatus:'PASS' as const}:{}),
    })))
  }

  function submit(event:FormEvent){
    event.preventDefault()
    void execute(async()=>{
      if(!lotPreviews.data?.codes?.length)throw new Error('Chưa cấp được mã lô. Hãy thử tải lại biểu mẫu.')
      const codes = lines.map(lotCodeFor)
      const firstSeen = new Map<string, number>()
      codes.forEach((code,index) => {
        const previous = firstSeen.get(code)
        if(previous !== undefined)throw new Error(`Dòng ${previous+1} và dòng ${index+1} đang trùng mã lô “${code}”. Mỗi lô chỉ được khai báo một lần trong cùng phiếu nhập.`)
        firstSeen.set(code,index)
      })
      if(lines.length>MAX_RECEIPT_LINES)throw new Error(`Một phiếu tối đa ${MAX_RECEIPT_LINES} dòng.`)
      for(const [index,line] of lines.entries()){
        if(!line.origin.trim()||!line.producer.trim())throw new Error(`Dòng ${index+1}: Cần điền xuất xứ và đơn vị sản xuất.`)
        if(line.packagingStatus!=='PASS'||line.sensoryStatus!=='PASS')throw new Error(`Dòng ${index+1}: Phải kiểm tra bao gói và cảm quan đạt trước khi nhập.`)
        if(!line.ingredientId || !ingredients.some(item=>item.id===line.ingredientId))
          throw new Error(`Dòng ${index+1}: Hãy chọn nguyên liệu từ kết quả tìm kiếm.`)
        const existing = existingLots.find(lot => lot.lotCode === line.lotCode.trim())
        if(existing){
          if(existing.ingredientId !== line.ingredientId || existing.supplierId !== supplierId)
            throw new Error(`Dòng ${index+1}: Lô ${existing.lotCode} đã thuộc nguyên liệu hoặc nhà cung cấp khác.`)
          if(existing.status !== 'AVAILABLE' || existing.remainingQty <= 0)
            throw new Error(`Dòng ${index+1}: Lô ${existing.lotCode} đang không đủ điều kiện nhập bổ sung.`)
          if((existing.expiryDate?.slice(0,10)??'') !== line.expiryDate || (existing.storageLocation??'') !== line.storageLocation.trim())
            throw new Error(`Dòng ${index+1}: Hạn sử dụng hoặc vị trí lưu của lô ${existing.lotCode} không khớp dữ liệu đã lưu.`)
        }
        if(Number(line.unitPrice)<=0||Math.abs(Number(line.unitPrice)*1000000-Math.round(Number(line.unitPrice)*1000000))>0.0000001)throw new Error('Đơn giá phải lớn hơn 0 và có tối đa 6 chữ số thập phân.')
        const base=ingredients.find(item=>item.id===line.ingredientId)?.unit
        const normalized=base?convertReceiptQuantity(Number(line.quantity),line.unit||base,base):null
        if(normalized===null||normalized<=0||Math.abs(normalized*1000-Math.round(normalized*1000))>0.0000001)throw new Error('Số lượng sau quy đổi phải có tối đa 3 chữ số thập phân theo đơn vị kho.')
        if(Number(line.deliveredQuantity)<Number(line.quantity))throw new Error('Số hàng giao không được thấp hơn số hàng chấp nhận nhập.')
        if(Number(line.deliveredQuantity)>Number(line.quantity)&&line.rejectionReason.trim().length<10)throw new Error('Cần nêu lý do chênh lệch hàng giao và thực nhập tối thiểu 10 ký tự.')
      }
      await createSupplyPurchase(kitchenId,{number:'',supplierId,description,
        inspection:{...inspection,documentNumber:''},evidences,
        lines:lines.map(line=>({ingredientId:line.ingredientId,lotCode:lotCodeFor(line),manufacturerLotCode:line.manufacturerLotCode,quantity:Number(line.quantity),deliveredQuantity:Number(line.deliveredQuantity),rejectionReason:line.rejectionReason,origin:line.origin,producer:line.producer,packagingStatus:line.packagingStatus,sensoryStatus:line.sensoryStatus,unit:line.unit,
          unitPrice:Number(line.unitPrice),expiryDate:line.expiryDate,storageLocation:line.storageLocation}))})
      await queryClient.invalidateQueries({queryKey:['supply-receipt-next-number',kitchenId]})
      setSupplierId('');setDescription('');setLines([blank(1)]);setInspection(emptyInspection());setEvidences([]);onSaved()
    },'Đã ghi sổ nhập kho kèm biên bản kiểm nhận, ảnh và chứng từ.')
  }
  if(!canEdit)return <p className="muted">Bạn chỉ có quyền xem phiếu nhập, không được tạo chứng từ.</p>
  return <form className="supply-purchase-form" onSubmit={submit}>
    <h3>Phiếu nhập nguyên liệu · nhiều dòng hàng</h3>
    {error && <div role="alert" className="supply-receipt-inline-error" style={{padding:'12px 14px',border:'1px solid #efb9a8',borderRadius:10,background:'#fff5f0',color:'#9a3412',fontWeight:650,margin:'10px 0 16px',lineHeight:1.5}}>Không thể ghi phiếu nhập: {error}</div>}
    <p className="muted">Số phiếu nhập và mã lô được cấp tự động. Mã lô chỉ đọc; nếu cần nhập bổ sung lô cũ, hãy mở Chi tiết và chọn lô hiện có.</p>
    <p className="muted">Hỗ trợ các đơn vị khối lượng (mg, g, dag, hg, kg, yến, tạ, tấn) hoặc thể tích (ml, cl, dl, lít) tương thích với nguyên liệu. Đơn giá theo đơn vị chọn; hệ thống giữ đúng thành tiền và tồn kho chuẩn.</p>
    <div className="supply-form-grid supply-purchase-meta">
      <label>Số phiếu nhập
        <input readOnly tabIndex={-1} value={nextNumber.data?.number??''}
          placeholder={nextNumber.isLoading?'Đang lấy số phiếu...':'Chưa lấy được mã'}
          aria-label="Số phiếu nhập tự động, không thể chỉnh sửa"
          title="Hệ thống tự cấp số liên tục khi lưu phiếu nhập" />
      </label>
      <label>Nhà cung cấp *<select required value={supplierId} onChange={e=>setSupplierId(e.target.value)}><option value="">Chọn nhà cung cấp</option>{suppliers.filter(item=>item.status==='ACTIVE').map(item=><option value={item.id} key={item.id}>{item.code} · {item.name}</option>)}</select></label>
      <label>Diễn giải<input value={description} maxLength={500} onChange={e=>setDescription(e.target.value)}/></label>
    </div>
    <div className="receipt-simple__intro">
      <p>Chọn nguyên liệu, nhập số lượng và đơn giá trực tiếp trên bảng. <strong>Số lô tự sinh</strong> nếu để trống.</p>
      <button type="button" className="outline" onClick={()=>setShowTools(current=>!current)}>
        {showTools?'Ẩn công cụ mở rộng':'Nhập từ Excel / Điền thông tin chung'}
      </button>
    </div>
    {showTools&&<ReceiptBulkImportPanel ingredients={ingredients} count={lines.length}
      onImport={importRows} onApply={applyDefaults}/>}
    <ReceiptBulkTable lines={lines} ingredients={ingredients} existingLots={existingLots} supplierId={supplierId}
      lotCodes={lotPreviews.data?.codes??[]} onChange={change}
      onDelete={key=>setLines(items=>items.filter(item=>item.key!==key))}
      onAdd={()=>{
        if(lines.length>=MAX_RECEIPT_LINES)return
        setLines(items=>{
          const used=new Set(items.map(item=>item.key))
          const free=Array.from({length:MAX_RECEIPT_LINES},(_,index)=>index+1).find(key=>!used.has(key))
          return free?[...items,blank(free)]:items
        })
      }}/>
    {lotPreviews.isError&&<p role="alert" className="receipt-simple__hint">Không lấy được mã lô tự động. Hãy tải lại màn hình trước khi lưu.</p>}
    <p className="receipt-simple__hint">Bấm <strong>Chi tiết / Bổ sung</strong> tại mỗi dòng để nhập xuất xứ, đơn vị sản xuất, số lượng hàng giao và xác nhận bao gói, cảm quan. Có thể dùng công cụ điền thông tin chung để tránh nhập lặp lại.</p>
    <StockInspectionFields kind="RECEIPT" value={inspection} onChange={setInspection}/>
    <StockEvidenceFields kind="RECEIPT" value={evidences} onChange={setEvidences}/>
    <div className="supply-form-footer">
      <strong>Tổng tiền hàng: {cash(sum)}</strong>
      <button type="submit" className="primary" disabled={busy||!ingredients.length||!suppliers.some(item=>item.status==='ACTIVE')||!evidences.some(x=>x.category==='DELIVERY_NOTE')||!evidences.some(x=>x.category==='LOT_PHOTO')}>Xác nhận phiếu nhập</button>
    </div>
  </form>
}
