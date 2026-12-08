import { useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { formatMoneyInput, parseMoneyInput } from './lib/moneyInput'
import type { FormEvent } from 'react'
import { Plus, Trash2 } from 'lucide-react'
import { createSupplyPurchase, getNextSupplyReceiptNumber } from './lib/supplyApi'
import type { StockEvidenceInput } from './lib/supplyApi'
import { StockEvidenceFields,StockInspectionFields,emptyInspection } from './StockVoucherEvidenceFields'
import type { SupplyIngredient,SupplySupplier,SupplyLot } from './lib/supplyApi'
import { convertReceiptQuantity, receiptUnitOptions, formatReceiptQuantity, preferredReceiptUnit } from './lib/supervisionUnits'
import { IngredientSearchSelect } from './IngredientSearchSelect'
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
  const nextNumber=useQuery({queryKey:['supply-receipt-next-number',kitchenId],queryFn:()=>getNextSupplyReceiptNumber(kitchenId),enabled:!!kitchenId,staleTime:0,refetchOnWindowFocus:true})
  const [supplierId,setSupplierId]=useState('')
  const [description,setDescription]=useState('')
  const [inspection,setInspection]=useState(emptyInspection)
  const [evidences,setEvidences]=useState<StockEvidenceInput[]>([])
  const [lines,setLines]=useState<Line[]>([blank(1)])
  const [entryMode,setEntryMode]=useState<'detail'|'bulk'>('detail')
  const [nextId,setNextId]=useState(2)
  const sum=lines.reduce((total,line)=>total+Math.round((Number(line.quantity)||0)*(Number(line.unitPrice)||0)),0)
  function change(key:number,patch:Partial<Line>){setLines(rows=>rows.map(line=>line.key===key?{...line,...patch}:line))}
  function importRows(parsed:Line[]){
    setLines(parsed.map((line,index)=>({...line,key:index+1})))
    setNextId(parsed.length+1)
    setEntryMode('bulk')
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
      const codes = lines.map(line => line.lotCode.trim()).filter(Boolean)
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
        lines:lines.map(line=>({ingredientId:line.ingredientId,lotCode:line.lotCode,manufacturerLotCode:line.manufacturerLotCode,quantity:Number(line.quantity),deliveredQuantity:Number(line.deliveredQuantity),rejectionReason:line.rejectionReason,origin:line.origin,producer:line.producer,packagingStatus:line.packagingStatus,sensoryStatus:line.sensoryStatus,unit:line.unit,
          unitPrice:Number(line.unitPrice),expiryDate:line.expiryDate,storageLocation:line.storageLocation}))})
      await queryClient.invalidateQueries({queryKey:['supply-receipt-next-number',kitchenId]})
      setSupplierId('');setDescription('');setLines([blank(1)]);setNextId(2);setInspection(emptyInspection());setEvidences([]);onSaved()
    },'Đã ghi sổ nhập kho kèm biên bản kiểm nhận, ảnh và chứng từ.')
  }
  if(!canEdit)return <p className="muted">Bạn chỉ có quyền xem phiếu nhập, không được tạo chứng từ.</p>
  return <form className="supply-purchase-form" onSubmit={submit}>
    <h3>Phiếu nhập nguyên liệu · nhiều dòng hàng</h3>
    {error && <div role="alert" className="supply-receipt-inline-error" style={{padding:'12px 14px',border:'1px solid #efb9a8',borderRadius:10,background:'#fff5f0',color:'#9a3412',fontWeight:650,margin:'10px 0 16px',lineHeight:1.5}}>Không thể ghi phiếu nhập: {error}</div>}
    <p className="muted">Mã phiếu nhập và mã lô mới do hệ thống tự tạo khi lưu. Chỉ nhập mã lô nếu muốn cộng bổ sung vào một lô đã có; lô cũ phải khớp nguyên liệu, nhà cung cấp, hạn dùng, vị trí và nguồn gốc.</p>
    <p className="muted">Có thể chọn kg/g hoặc lít/ml. Đơn giá tính trên đúng đơn vị đã chọn; hệ thống quy đổi tồn kho riêng. Khi đổi đơn vị, cả số lượng và đơn giá được quy đổi để giữ nguyên thành tiền (tối đa 6 chữ số thập phân cho đơn giá).</p>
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
    <div className="supply-section-heading receipt-entry-heading">
      <div><h3>Chi tiết nguyên liệu ({lines.length} dòng)</h3>
        <p className="muted">Một phiếu nhập có thể chứa nhiều nguyên liệu; mỗi dòng liên kết với một lô kho.</p></div>
      <div className="receipt-entry-actions">
        <div className="receipt-entry-modes" role="group" aria-label="Chế độ nhập nguyên liệu">
          <button type="button" className={entryMode==='detail'?'is-active':''}
            disabled={lines.length>15} onClick={()=>setEntryMode('detail')}>Nhập chi tiết</button>
          <button type="button" className={entryMode==='bulk'?'is-active':''}
            onClick={()=>setEntryMode('bulk')}>Nhập nhanh / Excel</button>
        </div>
        <button type="button" className="outline" disabled={lines.length>=MAX_RECEIPT_LINES} onClick={()=>{
          setLines(items=>[...items,blank(nextId)]);setNextId(nextId+1)
          if(lines.length>=15)setEntryMode('bulk')
        }}><Plus size={15}/> Thêm dòng</button>
      </div>
    </div>
    {entryMode==='bulk'&&<ReceiptBulkImportPanel ingredients={ingredients} count={lines.length}
      onImport={importRows} onApply={applyDefaults}/>}
    {entryMode==='bulk'&&<ReceiptBulkTable lines={lines} ingredients={ingredients}
      onChange={change} onDelete={key=>setLines(items=>items.filter(item=>item.key!==key))}/>}
    {entryMode==='detail'&&
    <div className="supply-receipt-lines">
      {lines.map((line,index)=>{
        const base=ingredients.find(item=>item.id===line.ingredientId)?.unit??''
        const normalized=base&&line.quantity?convertReceiptQuantity(Number(line.quantity),line.unit||base,base):null
        const matchedLot=existingLots.find(lot=>lot.lotCode===line.lotCode.trim())
        return <section className="supply-receipt-line" key={line.key}>
          <div className="supply-receipt-line__head">
            <div><span className="supply-step">Dòng {index+1}</span><strong>{ingredients.find(item=>item.id===line.ingredientId)?.name??'Chọn nguyên liệu'}</strong></div>
            <button type="button" className="outline supply-remove" aria-label={'Xóa dòng '+(index+1)} disabled={lines.length===1} onClick={()=>setLines(items=>items.filter(item=>item.key!==line.key))}><Trash2 size={16}/> Xóa dòng</button>
          </div>
          <div className="supply-form-grid supply-form-grid--receipt">
            <div className="supply-wide">
              <span className="supply-field-label">Nguyên liệu *</span>
              <IngredientSearchSelect ingredients={ingredients} value={line.ingredientId} lineNumber={index+1}
                onChange={ingredientId=>change(line.key,{ingredientId,unit:preferredReceiptUnit(ingredients.find(item=>item.id===ingredientId)?.unit??''),quantity:'',deliveredQuantity:'',unitPrice:''})}/>
            </div>
            <label>Mã lô nội bộ (tự động nếu để trống)<input aria-label={'Mã lô dòng '+(index+1)} maxLength={100} value={line.lotCode} onChange={e=>change(line.key,{lotCode:e.target.value})} placeholder="Tự sinh khi lưu · hoặc mã lô đã có"/></label>
            <label>Mã lô nhà sản xuất / trên bao bì<input maxLength={100} value={line.manufacturerLotCode} onChange={e=>change(line.key,{manufacturerLotCode:e.target.value})} placeholder="Nhập theo nhãn thực tế, nếu có"/></label>
            {matchedLot&&<p className="muted supply-wide" role="status" style={{margin:'0 0 8px',lineHeight:1.6}}>
              <strong>Đã có lô {matchedLot.lotCode}:</strong> {matchedLot.ingredient.name} · {matchedLot.supplier.name} · còn {formatReceiptQuantity(matchedLot.remainingQty)+' '+matchedLot.unit} · hạn dùng {matchedLot.expiryDate?.slice(0,10)??'Chưa có'}.
              {matchedLot.status!=='AVAILABLE'||matchedLot.remainingQty<=0?' Lô không được nhập bổ sung tự động.':' Nếu các thông tin trùng khớp, lần nhập mới sẽ cộng vào lô này.'}
            </p>}
            <label>Số lượng hàng giao *<input type="number" min="0.000001" step="any" required value={line.deliveredQuantity} onChange={e=>change(line.key,{deliveredQuantity:e.target.value})} placeholder="Số hàng giao"/></label>
            <label>Số lượng chấp nhận nhập kho *<input aria-label={'Số lượng dòng '+(index+1)} type="number" required min="0.000001" step="any" value={line.quantity} onChange={e=>change(line.key,{quantity:e.target.value})} placeholder="Thực nhập"/></label>
            <label>Xuất xứ/nguồn gốc *<input required maxLength={160} value={line.origin} onChange={e=>change(line.key,{origin:e.target.value})} placeholder="Địa điểm / cơ sở xuất xứ"/></label>
            <label>Đơn vị sản xuất/đóng gói *<input required maxLength={160} value={line.producer} onChange={e=>change(line.key,{producer:e.target.value})}/></label>
            <label>Đánh giá bao gói *<select required value={line.packagingStatus} onChange={e=>change(line.key,{packagingStatus:e.target.value as Line['packagingStatus']})}><option value="PENDING">Chưa kiểm tra</option><option value="PASS">Đạt</option></select></label>
            <label>Đánh giá cảm quan *<select required value={line.sensoryStatus} onChange={e=>change(line.key,{sensoryStatus:e.target.value as Line['sensoryStatus']})}><option value="PENDING">Chưa kiểm tra</option><option value="PASS">Đạt</option></select></label>
            {Number(line.deliveredQuantity)>Number(line.quantity)&&<label>Lý do hàng giao khác lượng thực nhập *<textarea required minLength={10} maxLength={500} rows={2} value={line.rejectionReason} onChange={e=>change(line.key,{rejectionReason:e.target.value})} placeholder="Số lượng không nhận và lý do xử lý"/></label>}
            <label>Đơn vị nhập *
              <select required aria-label={'Đơn vị nhập dòng '+(index+1)} value={line.unit} onChange={e=>{
                const converted=convertReceiptQuantity(Number(line.quantity),line.unit||base,e.target.value)
                const factor=convertReceiptQuantity(1,line.unit||base,e.target.value)
                if(converted===null||factor===null||factor<=0)return
                const changedPrice=line.unitPrice?Number(line.unitPrice)/factor:null
                const rounded=changedPrice===null?null:Number(changedPrice.toFixed(6))
                if(rounded!==null&&rounded<=0){window.alert('Đơn giá sau quy đổi quá nhỏ để lưu chính xác. Giữ đơn vị hiện tại.');return}
                if(line.quantity&&rounded!==null&&Math.round(converted*rounded)!==Math.round(Number(line.quantity)*Number(line.unitPrice))){
                  window.alert('Đổi đơn vị có thể làm thay đổi thành tiền do làm tròn đơn giá. Giữ đơn vị hiện tại để bảo toàn chứng từ.');return
                }
                change(line.key,{unit:e.target.value,quantity:line.quantity?String(converted):line.quantity,deliveredQuantity:line.deliveredQuantity?(convertReceiptQuantity(Number(line.deliveredQuantity),line.unit||base,e.target.value)?.toString()??line.deliveredQuantity):'',unitPrice:rounded!==null?String(rounded):line.unitPrice})
              }}>
                <option value="" disabled>Chọn đơn vị</option>
                {receiptUnitOptions(base).map(unit=><option key={unit} value={unit}>{unit}</option>)}
              </select>
            </label>
            <label>Đơn giá / {line.unit||'đơn vị nhập'} (VND) *
              <input aria-label={'Đơn giá dòng '+(index+1)} type="text" inputMode="decimal" autoComplete="off" required value={formatMoneyInput(line.unitPrice)} onChange={e=>change(line.key,{unitPrice:parseMoneyInput(e.target.value,6)})} placeholder="Ví dụ: 25.000 hoặc 25.000,5"/>
            </label>
            <label>Hạn sử dụng<input aria-label={'Hạn dùng dòng '+(index+1)} type="date" value={line.expiryDate} onChange={e=>change(line.key,{expiryDate:e.target.value})}/></label>
            <label>Vị trí lưu kho<input aria-label={'Vị trí dòng '+(index+1)} maxLength={120} value={line.storageLocation} onChange={e=>change(line.key,{storageLocation:e.target.value})} placeholder="Ví dụ: Kệ A1"/></label>
          </div>
          <div className="supply-receipt-line__summary">
            <div><span>Quy đổi về đơn vị kho</span><strong>{normalized===null?'Chưa có số lượng':formatReceiptQuantity(normalized)+' '+base}</strong></div>
            <div><span>Thành tiền dòng hàng</span><strong>{cash(Math.round((Number(line.quantity)||0)*(Number(line.unitPrice)||0)))}</strong></div>
          </div>
        </section>
      })}
    </div>
    }
    <StockInspectionFields kind="RECEIPT" value={inspection} onChange={setInspection}/>
    <StockEvidenceFields kind="RECEIPT" value={evidences} onChange={setEvidences}/>
    <div className="supply-form-footer">
      <strong>Tổng tiền hàng: {cash(sum)}</strong>
      <button type="submit" className="primary" disabled={busy||!ingredients.length||!suppliers.some(item=>item.status==='ACTIVE')||!evidences.some(x=>x.category==='DELIVERY_NOTE')||!evidences.some(x=>x.category==='LOT_PHOTO')}>Xác nhận phiếu nhập</button>
    </div>
  </form>
}
