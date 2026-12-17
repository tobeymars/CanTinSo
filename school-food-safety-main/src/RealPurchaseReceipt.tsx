import { useEffect, useRef, useState } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import type { FormEvent } from 'react'
import { createSupplyPurchase, getNextSupplyReceiptNumber, getSupplyLotCodePreviews, getSupplyRecipeIngredientIds } from './lib/supplyApi'
import type { StockEvidenceInput } from './lib/supplyApi'
import { StockEvidenceFields,StockInspectionFields,emptyInspection } from './StockVoucherEvidenceFields'
import type { SupplyIngredient,SupplySupplier,SupplyLot } from './lib/supplyApi'
import { convertReceiptQuantity,preferredReceiptUnit } from './lib/supervisionUnits'
import { ReceiptBulkImportPanel } from './ReceiptBulkImportPanel'
import { ReceiptBulkTable } from './ReceiptBulkTable'
import ReceiptIngredientPicker from './ReceiptIngredientPicker'
import { MAX_RECEIPT_LINES,blankReceiptLine } from './receipt-bulk-import'
import type { ReceiptLine } from './receipt-bulk-import'
import { currentReceiptDraftKey, deleteReceiptDraft, loadReceiptDraft, saveReceiptDraft } from './receipt-draft-storage'
import type { PurchaseReceiptDraft } from './receipt-draft-storage'

type Line=ReceiptLine
const blank=blankReceiptLine
const cash=(n:number)=>n.toLocaleString('vi-VN',{style:'currency',currency:'VND',maximumFractionDigits:0})
const NO_CODES:string[]=[]
export default function RealPurchaseReceipt({kitchenId,ingredients,suppliers,existingLots,canEdit,busy,execute,onSaved,error}:{
  kitchenId:string;ingredients:SupplyIngredient[];suppliers:SupplySupplier[];existingLots:SupplyLot[];canEdit:boolean;busy:boolean;
  execute:(action:()=>Promise<unknown>,success:string)=>Promise<void>;onSaved:()=>void;error?:string;
}){
  const queryClient=useQueryClient()
  const [draftKey]=useState(()=>currentReceiptDraftKey(kitchenId))
  const [initialDraft]=useState(()=>loadReceiptDraft(draftKey))
  const [restored,setRestored]=useState(Boolean(initialDraft))
  const [lastSaved,setLastSaved]=useState(initialDraft?.savedAt??'')
  const [draftError,setDraftError]=useState('')
  const completed=useRef(false)
  const skipNextSave=useRef(false)
  const pendingDraft=useRef<PurchaseReceiptDraft|null>(null)
  const [restoredLotCodes,setRestoredLotCodes]=useState<string[]>(initialDraft?.lotCodes??[])
  // A fresh preview batch for every new receipt form, never reuse lot IDs from an older form.
  const [lotPreviewSession]=useState(()=>Date.now()+'-'+Math.random())
  const lotPreviews=useQuery({queryKey:['supply-lot-previews',kitchenId,lotPreviewSession],queryFn:()=>getSupplyLotCodePreviews(kitchenId,MAX_RECEIPT_LINES),enabled:!!kitchenId,staleTime:Infinity})
  const nextNumber=useQuery({queryKey:['supply-receipt-next-number',kitchenId],queryFn:()=>getNextSupplyReceiptNumber(kitchenId),enabled:!!kitchenId,staleTime:0,refetchOnWindowFocus:true})
  const [supplierId,setSupplierId]=useState(initialDraft?.supplierId??'')
  const [description,setDescription]=useState(initialDraft?.description??'')
  const [inspection,setInspection]=useState(()=>initialDraft?.inspection??emptyInspection())
  const [evidences,setEvidences]=useState<StockEvidenceInput[]>([])
  const [lines,setLines]=useState<Line[]>(()=>initialDraft?.lines??[blank(1)])
  const recipeCatalog=useQuery({
    queryKey:['supply-recipe-ingredients',kitchenId],
    queryFn:()=>getSupplyRecipeIngredientIds(kitchenId),
    enabled:!!kitchenId&&canEdit,
  })
  const [ingredientPickerOpen,setIngredientPickerOpen]=useState(false)
  const [showTools,setShowTools]=useState(false)
  const [commonOrigin,setCommonOrigin]=useState('')
  const [commonProducer,setCommonProducer]=useState('')
  const [commonLocation,setCommonLocation]=useState('')
  const [commonConfirmed,setCommonConfirmed]=useState(false)
  const [commonNotice,setCommonNotice]=useState('')
  const activeLotCodes=restoredLotCodes.length?restoredLotCodes:(lotPreviews.data?.codes??NO_CODES)
  const lotCodeFor=(line:Line)=>line.lotCode.trim()||(activeLotCodes[line.key-1]??'')
  // Text and rows are kept locally; file attachments intentionally remain upload-only.
  // Preserve the most recent values on close or navigation even before the save debounce.
  pendingDraft.current={version:1,savedAt:new Date().toISOString(),supplierId,description,
    lines,inspection,lotCodes:activeLotCodes}
  useEffect(()=>{
    if(completed.current||!draftKey)return
    if(skipNextSave.current){skipNextSave.current=false;return}
    const snapshot=pendingDraft.current
    const timer=window.setTimeout(()=>{
      if(completed.current||!snapshot)return
      if(saveReceiptDraft(draftKey,snapshot)){
        setLastSaved(snapshot.savedAt)
        setDraftError('')
      }else setDraftError('Không lưu được bản nháp trên trình duyệt. Hãy kiểm tra dung lượng hoặc chế độ riêng tư.')
    },350)
    return ()=>{
      window.clearTimeout(timer)
      if(!completed.current&&!skipNextSave.current&&snapshot)saveReceiptDraft(draftKey,snapshot)
    }
  },[draftKey,supplierId,description,lines,inspection,activeLotCodes])
  useEffect(()=>{
    if(!draftKey)return
    const flush=()=>{
      if(!completed.current&&pendingDraft.current)saveReceiptDraft(draftKey,pendingDraft.current)
    }
    const onVisibility=()=>{if(document.visibilityState==='hidden')flush()}
    window.addEventListener('pagehide',flush)
    document.addEventListener('visibilitychange',onVisibility)
    return ()=>{
      window.removeEventListener('pagehide',flush)
      document.removeEventListener('visibilitychange',onVisibility)
    }
  },[draftKey])
  function discardDraft(){
    if(!window.confirm('Xóa bản nháp phiếu nhập hiện tại và nhập lại từ đầu?'))return
    skipNextSave.current=true
    if(!deleteReceiptDraft(draftKey)){
      skipNextSave.current=false
      setDraftError('Không xóa được bản nháp trên thiết bị.')
      return
    }
    setSupplierId('')
    setDescription('')
    setInspection(emptyInspection())
    setEvidences([])
    setLines([blank(1)])
    setCommonOrigin('');setCommonProducer('');setCommonLocation('');setCommonConfirmed(false);setCommonNotice('')
    setRestoredLotCodes([])
    setLastSaved('')
    setRestored(false)
    setDraftError('')
  }
  // Only one physical inspection per lot. The receipt-level summary reuses
  // packaging and sensory findings from all lines instead of asking again.
  const allPackagingChecked=lines.length>0&&lines.every(line=>line.packagingStatus==='PASS')
  const allSensoryChecked=lines.length>0&&lines.every(line=>line.sensoryStatus==='PASS')
  const inspectionForReceipt={...inspection,
    packaging:allPackagingChecked?'PASS' as const:'PENDING' as const,
    sensory:allSensoryChecked?'PASS' as const:'PENDING' as const}
  const sum=lines.reduce((total,line)=>total+Math.round((Number(line.quantity)||0)*(Number(line.unitPrice)||0)),0)
  function change(key:number,patch:Partial<Line>){setLines(rows=>rows.map(line=>line.key===key?{...line,...patch}:line))}
  function addCatalogIngredients(ids:string[]){
    const catalog=new Map(ingredients.map(item=>[item.id,item]))
    setLines(rows=>{
      const next=rows.map(item=>({...item}))
      const existing=new Set(next.map(row=>row.ingredientId).filter(Boolean))
      const usedKeys=new Set(next.map(row=>row.key))
      for(const id of ids){
        const ingredient=catalog.get(id)
        if(!ingredient||existing.has(id))continue
        let blankRow=next.find(row=>!row.ingredientId)
        if(!blankRow){
          if(next.length>=MAX_RECEIPT_LINES)break
          const key=Array.from({length:MAX_RECEIPT_LINES},(_,index)=>index+1).find(value=>!usedKeys.has(value))
          if(!key)break
          blankRow=blank(key)
          next.push(blankRow)
          usedKeys.add(key)
        }
        const unit=preferredReceiptUnit(ingredient.unit)
        const factor=convertReceiptQuantity(1,unit,ingredient.unit)
        const price=ingredient.defaultUnitPrice&&factor!==null
          ?String(Number((Number(ingredient.defaultUnitPrice)*factor).toFixed(6))):''
        Object.assign(blankRow,{ingredientId:ingredient.id,unit,unitPrice:price,
          quantity:'',deliveredQuantity:'',lotCode:''})
        existing.add(id)
      }
      return next
    })
    setIngredientPickerOpen(false)
  }
  function importRows(parsed:Line[]){
    setLines(parsed.map((line,index)=>({...line,key:index+1,
      lotCode:existingLots.some(lot=>lot.lotCode===line.lotCode)?line.lotCode:''})))
    setShowTools(false)
  }
  function applyCommonInspection(){
    if(!commonOrigin.trim()||!commonProducer.trim()){
      setCommonNotice('Cần khai báo xuất xứ và đơn vị sản xuất trước khi áp dụng chung.')
      return
    }
    setLines(rows=>rows.map(line=>({
      ...line,
      origin:line.origin||commonOrigin.trim(),
      producer:line.producer||commonProducer.trim(),
      storageLocation:line.storageLocation||commonLocation.trim(),
      ...(commonConfirmed?{
        packagingStatus:'PASS' as const,
        sensoryStatus:'PASS' as const,
      }:{})
    })))
    setCommonNotice(commonConfirmed?'Đã áp dụng thông tin và xác nhận kiểm nhận cho các dòng. Hãy rà soát các trường hợp ngoại lệ.':'Đã điền thông tin chung cho các dòng còn trống. Chưa xác nhận bao gói và cảm quan.')
  }

  function submit(event:FormEvent){
    event.preventDefault()
    void execute(async()=>{
      if(!activeLotCodes.length)throw new Error('Chưa cấp được mã lô. Hãy thử tải lại biểu mẫu.')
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
        if(!line.deliveredQuantity||Number(line.deliveredQuantity)<Number(line.quantity))throw new Error(`Dòng ${index+1}: “Số lượng hàng giao” phải lớn hơn hoặc bằng “Số lượng thực nhập”. Hãy chỉnh trực tiếp hai cột trong bảng.`)
        if(Number(line.deliveredQuantity)>Number(line.quantity)&&line.rejectionReason.trim().length<10)throw new Error('Cần nêu lý do chênh lệch hàng giao và thực nhập tối thiểu 10 ký tự.')
      }
      await createSupplyPurchase(kitchenId,{number:'',supplierId,description,
        inspection:{...inspectionForReceipt,documentNumber:''},evidences,
        lines:lines.map(line=>({ingredientId:line.ingredientId,lotCode:lotCodeFor(line),manufacturerLotCode:line.manufacturerLotCode,quantity:Number(line.quantity),deliveredQuantity:Number(line.deliveredQuantity),rejectionReason:line.rejectionReason,origin:line.origin,producer:line.producer,packagingStatus:line.packagingStatus,sensoryStatus:line.sensoryStatus,unit:line.unit,
          unitPrice:Number(line.unitPrice),expiryDate:line.expiryDate,storageLocation:line.storageLocation}))})
      // Only clear the local draft after the server has committed the receipt.
      completed.current=true
      deleteReceiptDraft(draftKey)
      void queryClient.invalidateQueries({queryKey:['supply-receipt-next-number',kitchenId]})
      onSaved()
    },'Đã ghi sổ nhập kho kèm biên bản kiểm nhận, ảnh và chứng từ.')
  }
  if(!canEdit)return <p className="muted">Bạn chỉ có quyền xem phiếu nhập, không được tạo chứng từ.</p>
  return <form className="supply-purchase-form" onSubmit={submit}>
    <div className="receipt-design-title"><div><span>QUẢN LÝ KHO / NHẬP HÀNG</span><h3>Tạo phiếu nhập kho</h3><p>Nhập nguyên liệu, kiểm nhận và hoàn tất chứng từ theo từng phiếu.</p></div><span className="receipt-design-title__status">Bản nháp</span></div>
    <div className="receipt-draft-bar" role="status">
      <div className="receipt-draft-bar__message">
        <strong>{restored?'Đã khôi phục bản nháp':'Tự động lưu bản nháp'}</strong>
        <span>{lastSaved?`Đã lưu trên thiết bị lúc ${new Date(lastSaved).toLocaleString('vi-VN')}`:'Đang lưu các thông tin phiếu nhập trên thiết bị...'}</span>
        <small>Bản nháp riêng theo tài khoản và bếp trên trình duyệt này, dùng được khi mất mạng. Ảnh và tệp minh chứng cần chọn lại sau khi đóng phiếu.</small>
      </div>
      <button type="button" className="outline" onClick={discardDraft} disabled={busy}>Xóa nháp · Nhập mới</button>
    </div>
    {draftError&&<p className="receipt-draft-error" role="alert">{draftError}</p>}
    {error && <div role="alert" className="supply-receipt-inline-error" style={{padding:'12px 14px',border:'1px solid #efb9a8',borderRadius:10,background:'#fff5f0',color:'#9a3412',fontWeight:650,margin:'10px 0 16px',lineHeight:1.5}}>Không thể ghi phiếu nhập: {error}</div>}
    <section className="receipt-design-card receipt-design-card--meta">
      <div className="receipt-design-card__heading"><span className="receipt-design-card__step">01</span><div><h4>Thông tin phiếu nhập</h4><p>Chọn nhà cung cấp và kiểm tra mã phiếu tự động.</p></div></div>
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
    </section>
    <section className="receipt-design-card receipt-design-card--lines">
      <div className="receipt-design-card__heading"><span className="receipt-design-card__step">02</span><div><h4>Danh sách nguyên vật liệu</h4><p>Mở danh mục nguyên liệu trong các món ăn, chọn những loại thực sự nhập rồi điền số lượng và giá.</p></div></div>
    <div className="receipt-simple__intro">
      <p>Chọn nguyên liệu, nhập số lượng và đơn giá trực tiếp trên bảng. <strong>Số lô tự sinh</strong> nếu để trống.</p>
      <button type="button" className="outline" onClick={()=>setShowTools(current=>!current)}>
        {showTools?'Ẩn nhập Excel':'Nhập từ Excel / CSV'}
      </button>
    </div>
    {showTools&&<ReceiptBulkImportPanel ingredients={ingredients} count={lines.length}
      onImport={importRows}/>}
    <ReceiptBulkTable lines={lines} ingredients={ingredients} existingLots={existingLots} supplierId={supplierId}
      onBrowse={()=>setIngredientPickerOpen(true)}
      lotCodes={activeLotCodes} onChange={change}
      onDelete={key=>setLines(items=>items.filter(item=>item.key!==key))}
      onAdd={()=>{
        if(lines.length>=MAX_RECEIPT_LINES)return
        setLines(items=>{
          const used=new Set(items.map(item=>item.key))
          const free=Array.from({length:MAX_RECEIPT_LINES},(_,index)=>index+1).find(key=>!used.has(key))
          return free?[...items,blank(free)]:items
        })
      }}/>
    {ingredientPickerOpen&&<ReceiptIngredientPicker
      ingredients={ingredients} recipeIds={recipeCatalog.data?.ingredientIds??[]}
      recipeLoading={recipeCatalog.isLoading} recipeError={recipeCatalog.isError} alreadySelected={lines.map(row=>row.ingredientId).filter(Boolean)}
      maxAdd={MAX_RECEIPT_LINES-lines.filter(row=>row.ingredientId).length}
      onAdd={addCatalogIngredients} onClose={()=>setIngredientPickerOpen(false)}/>}
    {lotPreviews.isError&&!activeLotCodes.length&&<p role="alert" className="receipt-simple__hint">Không lấy được mã lô tự động. Bản nháp vẫn được giữ trên thiết bị; hãy kết nối mạng rồi thử lại trước khi lưu.</p>}
    <p className="receipt-simple__hint">Mỗi lô mới được cấp mã tự động; số lượng hàng giao mặc định bằng số lượng nhập. Chỉ dùng <strong>Ngoại lệ</strong> khi một dòng có thông tin riêng hoặc cần nhập bổ sung lô cũ.</p>
    </section>
    <section className="receipt-design-card receipt-design-card--common">
      <div className="receipt-design-card__heading"><span className="receipt-design-card__step">03</span><div><h4>Kiểm nhận chung</h4><p>Khai báo một lần cho nhiều dòng; chỉ xác nhận đạt sau khi kiểm tra thực tế.</p></div></div>
    <div className="receipt-common-check" aria-label="Thông tin nguồn gốc và kiểm nhận chung">
      <div className="receipt-common-check__heading">
        <strong>Thông tin & kiểm nhận chung</strong>
        <span>Áp dụng cho các dòng chưa có thông tin riêng · Không ghi đè xuất xứ đã khai báo</span>
      </div>
      <div className="receipt-common-check__grid">
        <label>Xuất xứ / nguồn gốc *<input maxLength={160} value={commonOrigin} onChange={e=>setCommonOrigin(e.target.value)} placeholder="Nguồn gốc theo chứng từ"/></label>
        <label>Đơn vị sản xuất / đóng gói *<input maxLength={160} value={commonProducer} onChange={e=>setCommonProducer(e.target.value)} placeholder="Tên cơ sở sản xuất"/></label>
        <label>Vị trí lưu kho<input maxLength={120} value={commonLocation} onChange={e=>setCommonLocation(e.target.value)} placeholder="Ví dụ: Kệ khô A1"/></label>
      </div>
      <div className="receipt-common-check__footer">
        <label className="receipt-common-check__confirm">
          <input type="checkbox" checked={commonConfirmed} onChange={e=>setCommonConfirmed(e.target.checked)}/>
          Tôi đã kiểm tra thực tế hàng hóa, bao gói và cảm quan của các dòng áp dụng đều đạt.
        </label>
        <button type="button" className="outline" onClick={applyCommonInspection}>Áp dụng cho các dòng</button>
      </div>
      {commonNotice&&<p className="receipt-common-check__notice" role="status">{commonNotice}</p>}
    </div>
    </section>
    <section className="receipt-design-card receipt-design-card--inspection">
      <div className="receipt-design-card__heading"><span className="receipt-design-card__step">04</span><div><h4>Biên bản & minh chứng</h4><p>Đối chiếu điều kiện nhận hàng và bổ sung chứng từ trước khi ghi sổ.</p></div></div>
    <StockInspectionFields kind="RECEIPT" value={inspectionForReceipt} onChange={setInspection} derivedChecks={{packaging:allPackagingChecked,sensory:allSensoryChecked}}/>
    <StockEvidenceFields kind="RECEIPT" value={evidences} onChange={setEvidences}/>
    </section>
    <div className="supply-form-footer receipt-design-footer">
      <div className="receipt-design-footer__summary"><small>TỔNG GIÁ TRỊ PHIẾU NHẬP</small><strong>{cash(sum)}</strong><span>{lines.length} dòng nguyên liệu · Chỉ ghi sổ khi kiểm nhận đạt</span></div>
      <button type="button" className="outline" disabled={busy} onClick={()=>{
        const snapshot=pendingDraft.current
        if(!snapshot || !saveReceiptDraft(draftKey,snapshot)){setDraftError('Không lưu được bản nháp trên thiết bị.');return}
        setLastSaved(snapshot.savedAt);setDraftError('')
      }}>Lưu nháp</button>
      <button type="submit" className="primary" disabled={busy||!ingredients.length||!suppliers.some(item=>item.status==='ACTIVE')||!evidences.some(x=>x.category==='DELIVERY_NOTE')||!evidences.some(x=>x.category==='LOT_PHOTO')}>Xác nhận phiếu nhập</button>
    </div>
  </form>
}
