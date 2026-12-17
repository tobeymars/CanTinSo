import { useEffect, useRef, useState } from 'react'
import type { ReactNode } from 'react'
import type { FormEvent } from 'react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Boxes, ClipboardList, PackagePlus, Plus, RefreshCw, Search, ShieldCheck, Truck, X, FileText } from 'lucide-react'
import type { ViewRole } from './lib/store'
import {
  getSupplyKitchens,getSupplySuppliers,getSupplyIngredients,getSupplyLots,getSupplyMovements,getSupplySchools,getSupplyFinance,getSupplyMinimums,getStockVouchers,downloadStockVoucherEvidence,returnSupplyIssue,getSupplyApprovedPlans,getSupplyIngredientRequirements,getSupplyWeeklyIngredientPlan,
  issueSupplyLot,getInventoryDisposals,createInventoryDisposal,completeInventoryDisposal,uploadInventoryDisposalEvidence,downloadInventoryDisposalEvidence,deleteInventoryDisposalEvidence,saveSupplySupplier,updateSupplySupplierStatus,changeSupplyLotStatus,moveSupplyLot,importSupplySuppliers,setSupplyMinimum,
} from './lib/supplyApi'
import type { SupplySupplier,SupplyLot,StockEvidenceInput,StockVoucher,InventoryDisposalInput } from './lib/supplyApi'
import { StockInspectionFields,StockEvidenceFields,emptyInspection } from './StockVoucherEvidenceFields'
import './WarehouseManagement.css'
import './RealSupplyWorkspace.css'
import RealSupplierFinance from './RealSupplierFinance'
import RealPurchaseReceipt from './RealPurchaseReceipt'
import MaterialCatalog from './MaterialCatalog'
import RealSupplierDocuments from './RealSupplierDocuments'
import RealWarehouseOverview from './RealWarehouseOverview'
import { convertReceiptQuantity, formatReceiptQuantity, receiptUnitOptions, preferredReceiptUnit, readableStockQuantity } from './lib/supervisionUnits'

function SupplyDialog({onClose,busy,children,wide=false,receiptWide=false,title='Tạo phiếu nhập kho',eyebrow='QUẢN LÝ KHO · NHẬP NGUYÊN LIỆU',description='Kiểm nhận hàng hóa, nguyên liệu và lưu ảnh, chứng từ theo từng phiếu.'}:{onClose:()=>void;busy:boolean;children:ReactNode;wide?:boolean;receiptWide?:boolean;title?:string;eyebrow?:string;description?:string}){
  const dialogRef=useRef<HTMLDialogElement>(null)
  useEffect(()=>{
    const dialog=dialogRef.current
    if(!dialog)return
    if(typeof dialog.showModal==='function'){
      try{if(!dialog.open)dialog.showModal()}
      catch{dialog.setAttribute('open','');dialog.classList.add('supply-receipt-modal-fallback')}
    }else{
      dialog.setAttribute('open','')
      dialog.classList.add('supply-receipt-modal-fallback')
    }
    return ()=>{if(dialog.open && typeof dialog.close==='function')dialog.close()}
  },[])
  return <dialog ref={dialogRef} className={`supply-receipt-modal${wide?" supply-finance-modal":""}${receiptWide?" supply-receipt-modal--wide":""}`} aria-label={title}
    onCancel={event=>{event.preventDefault();if(!busy)onClose()}}>
    <header className="supply-receipt-modal__heading">
      <div><small>{eyebrow}</small><h2>{title}</h2><p>{description}</p></div>
      <button type="button" className="supply-receipt-modal__close" title="Đóng cửa sổ" aria-label="Đóng cửa sổ" disabled={busy} onClick={onClose}><X size={20}/></button>
    </header>
    <div className="supply-receipt-modal__content">{children}</div>
  </dialog>
}

const emptySupplier=()=>({code:'',name:'',taxCode:'',contactName:'',phone:'',email:'',address:'',note:''})
const emptyIssue=()=>({voucherNumber:'',quantity:'',unit:'',note:'',schoolId:'',serviceDate:new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10),mealType:'LUNCH' as 'BREAKFAST'|'LUNCH'|'DINNER'|'SNACK'})
const traceEventLabels:Record<string,string>={
  RECEIVED:'Nhập kho',
  ISSUED:'Xuất kho',
  RETURNED:'Nhập hoàn kho',
  INSPECTED:'Đã kiểm tra',
  STORED:'Chuyển vị trí bảo quản',
  PREPARED:'Sơ chế',
  COOKED:'Chế biến',
  SERVED:'Đã phục vụ',
  REJECTED:'Cách ly / không đạt',
}
function traceEventLabel(event:{eventType:string;metadata:unknown}):string{
  if(event.eventType==='INSPECTED'&&event.metadata&&typeof event.metadata==='object'&&!Array.isArray(event.metadata)){
    const meta=event.metadata as Record<string,unknown>
    if(meta.action==='AUTO_STOCK_VOUCHER_CREATED')return 'Tạo phiếu xuất tự động · Không trừ tồn'
  }
  if(event.eventType==='ISSUED'&&event.metadata&&typeof event.metadata==='object'&&!Array.isArray(event.metadata)){
    const meta=event.metadata as Record<string,unknown>
    if(meta.kind==='SUPERVISION_INTAKE')return meta.action==='DISPATCH_STOCK_VOUCHER_POSTED'?'Ghi giảm tồn · Xuất bếp':'Ghi giảm tồn · Kiểm thực bước 1'
  }
  if(event.eventType==='REJECTED'&&event.metadata&&typeof event.metadata==='object'&&!Array.isArray(event.metadata)){
    const meta=event.metadata as Record<string,unknown>
    if(meta.action==='EXPIRED_LOT_DISPOSAL')return 'Đã xử lý lô quá hạn'
  }
  return traceEventLabels[event.eventType]??'Sự kiện khác'
}
const fmt=(value:number)=>value.toLocaleString('vi-VN',{maximumFractionDigits:3})
const serviceMonday=(date:string)=>{
 const d=new Date(date.slice(0,10)+'T00:00:00.000Z');
 d.setUTCDate(d.getUTCDate()-((d.getUTCDay()+6)%7));
 return d.toISOString().slice(0,10);
}
const movementMeta=(metadata:unknown):Record<string,unknown> =>
  metadata&&typeof metadata==='object'&&!Array.isArray(metadata)?metadata as Record<string,unknown>:{}
const auditNumber=(value:unknown):string =>
  typeof value==='number'&&Number.isFinite(value)?fmt(value):
  typeof value==='string'&&value.trim()!==''&&Number.isFinite(Number(value))?fmt(Number(value)):'—'
const auditText=(value:unknown):string =>
  typeof value==='string'&&value.trim()?value:'—'
const auditBalance=(metadata:unknown,key:'beforeQty'|'afterQty'):string =>
  auditNumber(movementMeta(metadata)[key])
const auditQuantity=(metadata:unknown):string => {
  const meta=movementMeta(metadata)
  const qty=Number(meta.quantity)
  if(meta.action==='AUTO_STOCK_VOUCHER_CREATED')return '0 (chứng từ)'
  if(!Number.isFinite(qty)||qty<=0)return '—'
  return (meta.action==='EXPIRED_LOT_DISPOSAL'||meta.kind==='ISSUE'||meta.kind==='SUPERVISION_INTAKE'?'-':'+')+fmt(qty)
}

// Display-only audit quantities: preserve canonical amounts in the stock ledger.
const readableAuditAmount=(metadata:unknown,baseUnit:string,key?:'beforeQty'|'afterQty'):string=>{
  const meta=movementMeta(metadata)
  if(!key && meta.action==='AUTO_STOCK_VOUCHER_CREATED')return '0 (chứng từ)'
  const raw=key?meta[key]:meta.quantity
  if(raw===null||raw===undefined||raw===''||!Number.isFinite(Number(raw)))return '—'
  const quantity=Number(raw)
  if(!key&&quantity<=0)return '—'
  const signed=!key&&(meta.action==='EXPIRED_LOT_DISPOSAL'||meta.kind==='ISSUE'||meta.kind==='SUPERVISION_INTAKE')?'-':!key?'+':''
  if(baseUnit.trim().toLowerCase()==='g')return signed+formatReceiptQuantity(quantity/1000)+' kg'
  return signed+readableStockQuantity(quantity,baseUnit)
}
// Describe supervision deductions using their recorded meal context, including old events.
const movementDescription=(item:{description?:string|null;metadata:unknown;mealContext?:{schoolName:string|null;ageGroupNames:string[]}}):string=>{
  const meta=movementMeta(item.metadata)
  if(meta.kind!=='SUPERVISION_INTAKE')return item.description??'—'
  const mealNames:Record<string,string>={BREAKFAST:'bữa sáng',LUNCH:'bữa trưa',DINNER:'bữa tối',SNACK:'bữa phụ'}
  const meal=typeof meta.mealType==='string'?mealNames[meta.mealType]:undefined
  const rawDate=typeof meta.serviceDate==='string'?meta.serviceDate.slice(0,10):''
  const readableDate=/^\d{4}-\d{2}-\d{2}$/.test(rawDate)
    ? rawDate.slice(8,10)+'/'+rawDate.slice(5,7)+'/'+rawDate.slice(0,4):''
  const schoolName=typeof meta.schoolName==='string'&&meta.schoolName.trim()
    ? meta.schoolName.trim():item.mealContext?.schoolName?.trim()??''
  const ageGroupNames=Array.isArray(meta.ageGroupNames)
    ? meta.ageGroupNames.filter((value):value is string=>typeof value==='string'&&!!value.trim())
    :item.mealContext?.ageGroupNames??[]
  const groups=[...new Set(ageGroupNames)]
  return 'Ghi nhận nguyên liệu sử dụng'+(meal?' cho '+meal:' cho bữa ăn')
    +(readableDate?' ngày '+readableDate:'')
    +(schoolName?' · Trường '+schoolName:'')
    +(groups.length?' · Nhóm lớp theo thực đơn: '+groups.join(', '):' · Nhóm lớp: chưa ghi nhận')
}
const date=(value?:string|null)=>value?new Date(value).toLocaleDateString('vi-VN'):'Chưa có'
const expired=(value?:string|null)=>!!value&&value.slice(0,10)<new Date(Date.now()-new Date().getTimezoneOffset()*60000).toISOString().slice(0,10)
export default function RealSupplyWorkspace({mode,role}:{mode:'suppliers'|'warehouse';role:ViewRole}){
  const qc=useQueryClient()
  const importRef=useRef<HTMLInputElement>(null)
  const canEdit=role==='central_kitchen'||role==='school_kitchen'
  const kitchenQuery=useQuery({queryKey:['real-supply-kitchens'],queryFn:getSupplyKitchens})
  const [kitchenId,setKitchenId]=useState('')
  const kitchens=kitchenQuery.data??[]
  const activeId=kitchens.some(item=>item.id===kitchenId)?kitchenId:kitchens[0]?.id??''
  const schoolQuery=useQuery({queryKey:['supply-schools',activeId],queryFn:()=>getSupplySchools(activeId),enabled:!!activeId&&mode==='warehouse'})
  const minimums=useQuery({queryKey:['supply-minimums',activeId],queryFn:()=>getSupplyMinimums(activeId),enabled:!!activeId&&mode==='warehouse'})
  const finance=useQuery({queryKey:['supply-finance',activeId],queryFn:()=>getSupplyFinance(activeId),enabled:!!activeId&&canEdit})
  const suppliers=useQuery({queryKey:['supply-suppliers',activeId],queryFn:()=>getSupplySuppliers(activeId),enabled:!!activeId})
  const ingredients=useQuery({queryKey:['supply-ingredients',activeId],queryFn:()=>getSupplyIngredients(activeId),enabled:!!activeId&&mode==='warehouse'})
  const lots=useQuery({queryKey:['supply-lots',activeId],queryFn:()=>getSupplyLots(activeId),enabled:!!activeId&&mode==='warehouse'})
  const disposals=useQuery({queryKey:['supply-disposals',activeId],queryFn:()=>getInventoryDisposals(activeId),enabled:!!activeId&&mode==='warehouse'})
  const movements=useQuery({queryKey:['supply-movements',activeId],queryFn:()=>getSupplyMovements(activeId),enabled:!!activeId&&mode==='warehouse'})
  const vouchers=useQuery({queryKey:['supply-vouchers',activeId],queryFn:()=>getStockVouchers(activeId),enabled:!!activeId&&mode==='warehouse'})
  const approvedPlans=useQuery({queryKey:['supply-approved-plans',activeId],queryFn:()=>getSupplyApprovedPlans(activeId),enabled:!!activeId&&mode==='warehouse'&&canEdit})
  const [selectedPlanRevisionId,setSelectedPlanRevisionId]=useState('')
  const [selectedWeek,setSelectedWeek]=useState('')
  const planWeeks=[...new Set((approvedPlans.data??[]).map(p=>serviceMonday(p.serviceDate)))].sort().reverse()
  const currentWeek=serviceMonday(new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date()))
  const weekId=selectedWeek&&planWeeks.includes(selectedWeek)?selectedWeek:([...planWeeks].sort().find(w=>w>=currentWeek)??planWeeks[0]??'')
  const weeklyPlan=useQuery({queryKey:['supply-weekly-plan',activeId,weekId],
    queryFn:()=>getSupplyWeeklyIngredientPlan(activeId,weekId),
    enabled:!!activeId&&!!weekId&&mode==='warehouse'&&canEdit})
  const planRevisionId=approvedPlans.data?.some(p=>p.revisionId===selectedPlanRevisionId)?selectedPlanRevisionId:approvedPlans.data?.[0]?.revisionId??''
  const requirements=useQuery({queryKey:['supply-plan-requirements',activeId,planRevisionId],
    queryFn:()=>getSupplyIngredientRequirements(activeId,planRevisionId),
    enabled:!!activeId&&!!planRevisionId&&mode==='warehouse'&&canEdit})
  const [vendor,setVendor]=useState(emptySupplier)
  const [vendorDialogOpen,setVendorDialogOpen]=useState(false)
  const [financeDialogOpen,setFinanceDialogOpen]=useState(false)
  const [statusTarget,setStatusTarget]=useState<SupplySupplier|null>(null)
  const [importDraft,setImportDraft]=useState<unknown[]|null>(null)
  const [editingVendor,setEditingVendor]=useState<string|null>(null)
  const [viewingSupplier,setViewingSupplier]=useState<string|null>(null)
  const [supplierSearch,setSupplierSearch]=useState('')
  const [supplierDebtOnly,setSupplierDebtOnly]=useState(false)
  const [supplierPage,setSupplierPage]=useState(1)
  const [issue,setIssue]=useState(emptyIssue)
  const [issueInspection,setIssueInspection]=useState(emptyInspection)
  const [issueEvidences,setIssueEvidences]=useState<StockEvidenceInput[]>([])
  const [selectedVoucher,setSelectedVoucher]=useState<StockVoucher|null>(null)
  const [returnVoucherNumber,setReturnVoucherNumber]=useState('')
  const [returnQuantity,setReturnQuantity]=useState('')
  const [returnReason,setReturnReason]=useState('')
  const [returnSafe,setReturnSafe]=useState(false)
  const [returnInspection,setReturnInspection]=useState(emptyInspection)
  const [returnEvidences,setReturnEvidences]=useState<StockEvidenceInput[]>([])
  const [returnOpen,setReturnOpen]=useState(false)
  const [issueLot,setIssueLot]=useState<SupplyLot|null>(null)
  const [issuePlanLink,setIssuePlanLink]=useState<{revisionId:string;ingredientId:string}|null>(null)
  const [section,setSection]=useState<'overview'|'stock'|'materials'|'receipts'|'issues'|'transfers'|'lots'|'trace'>('overview')
  const [receiptFormOpen,setReceiptFormOpen]=useState(false)
  const [receiptSearch,setReceiptSearch]=useState('')
  const [receiptPage,setReceiptPage]=useState(1)
  const [receiptViewId,setReceiptViewId]=useState<string|null>(null)
  const [lotSearch,setLotSearch]=useState('')
  const [lotPage,setLotPage]=useState(1)
  const [lotPageSize,setLotPageSize]=useState(10)
  const [movementSearch,setMovementSearch]=useState('')
  const [movementPage,setMovementPage]=useState(1)
  const [movementPageSize,setMovementPageSize]=useState(10)
  const [traceVoucherPage,setTraceVoucherPage]=useState(1)
  const [traceVoucherPageSize,setTraceVoucherPageSize]=useState(10)
  const [moveLot,setMoveLot]=useState<SupplyLot|null>(null)
  const [newLocation,setNewLocation]=useState('')
  const [moveReason,setMoveReason]=useState('')
  const [statusLot,setStatusLot]=useState<SupplyLot|null>(null)
  const [disposalLot,setDisposalLot]=useState<SupplyLot|null>(null)
  const [disposalForm,setDisposalForm]=useState<InventoryDisposalInput>({number:'',quantity:0,reason:'Nguyên liệu hết hạn sử dụng',method:'',evidenceReference:'',handlerName:''})
  const [disposalFiles,setDisposalFiles]=useState<File[]>([])

  const [statusReason,setStatusReason]=useState('')
  const [minimumDialogOpen,setMinimumDialogOpen]=useState(false)
  const [thresholdIngredient,setThresholdIngredient]=useState('')
  const [thresholdQty,setThresholdQty]=useState('')
  const [thresholdUnit,setThresholdUnit]=useState('')
  const [error,setError]=useState('')
  const [notice,setNotice]=useState('')
  const [busy,setBusy]=useState(false)
  useEffect(()=>{setEditingVendor(null);setVendor(emptySupplier());setIssueLot(null);setIssuePlanLink(null);setSelectedPlanRevisionId('');setViewingSupplier(null);setVendorDialogOpen(false);setFinanceDialogOpen(false);setStatusTarget(null);setImportDraft(null);setSupplierPage(1);setMoveLot(null);setStatusLot(null);setDisposalLot(null);setDisposalFiles([]);setSection('overview');setMinimumDialogOpen(false);setReceiptFormOpen(false);setReceiptViewId(null);setReceiptSearch('');setReceiptPage(1);setSelectedVoucher(null);setReturnOpen(false);setIssueInspection(emptyInspection());setIssueEvidences([]);setError('');setNotice('')},[activeId])
  async function refresh(){
    await Promise.all([
      qc.invalidateQueries({queryKey:['supply-suppliers',activeId]}),
      qc.invalidateQueries({queryKey:['supply-finance',activeId]}),
      qc.invalidateQueries({queryKey:['supply-lots',activeId]}),
      qc.invalidateQueries({queryKey:['supply-minimums',activeId]}),
      qc.invalidateQueries({queryKey:['supply-movements',activeId]}),
      qc.invalidateQueries({queryKey:['supply-disposals',activeId]}),
      qc.invalidateQueries({queryKey:['supply-plan-requirements',activeId]}),
      qc.invalidateQueries({queryKey:['supply-approved-plans',activeId]}),
      qc.invalidateQueries({queryKey:['supply-weekly-plan',activeId]}),
      qc.invalidateQueries({queryKey:['supply-vouchers',activeId]}),
      qc.invalidateQueries({queryKey:['supervision-context']}),
    ])
  }
  async function execute(work:()=>Promise<unknown>,success:string):Promise<void>{
    setBusy(true);setError('');setNotice('')
    try{await work();await refresh();setNotice(success)}
    catch(e){setError(e instanceof Error?e.message:'Không thể lưu dữ liệu.')}
    finally{setBusy(false)}
  }
  function exportWarehouseCsv(){
    const rows=section==='trace'
      ? [['Thời điểm','Mã lô','Nguyên liệu','Loại sự kiện','Số lượng ±','Tồn trước','Tồn sau','Đơn vị','Người thao tác','Số phiếu','Diễn giải'],...matchedMovements.map(item=>[item.occurredAt,item.lot.lotCode,item.lot.ingredient.name,traceEventLabel(item),auditQuantity(item.metadata),auditBalance(item.metadata,'beforeQty'),auditBalance(item.metadata,'afterQty'),item.lot.unit,item.actorName,auditText(movementMeta(item.metadata).voucherNumber??movementMeta(item.metadata).receiptNumber??movementMeta(item.metadata).number),item.description??''])]
      : section==='receipts'
        ? [['Phiếu nhập','Ngày nhập','Nhà cung cấp','Tổng tiền VND','Đã trả VND','Còn nợ VND'],...(finance.data?.receipts??[]).map(item=>[item.number,item.createdAt,item.supplier.name,String(item.total),String(item.paid),String(item.debt)])]
        : [['Mã lô','Nguyên liệu','Nhà cung cấp','Số lượng nhập','Số lượng tồn','Đơn vị','Hạn dùng','Vị trí','Trạng thái'],...matchedLots.map(item=>[item.lotCode,item.ingredient.name,item.supplier.name,String(item.quantity),String(item.remainingQty),item.unit,item.expiryDate??'',item.storageLocation??'',item.status])];
    const content='\uFEFF'+rows.map(row=>row.map(value=>'"'+value.replaceAll('"','""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([content],{type:'text/csv;charset=utf-8'}));
    const a=document.createElement('a');a.href=url;a.download='bao-cao-kho-'+section+'.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  function exportSupplierList(){
    const rows=[['Mã','Tên','Người liên hệ','Điện thoại','Email','Mã số thuế','Địa chỉ','Ghi chú','Trạng thái'],...(suppliers.data??[]).map(row=>[row.code,row.name,row.contactName??'',row.phone??'',row.email??'',row.taxCode??'',row.address??'',row.note??'',row.status])];
    const csv='\uFEFF'+rows.map(row=>row.map(value=>'"'+value.replaceAll('"','""')+'"').join(',')).join('\r\n');
    const url=URL.createObjectURL(new Blob([csv],{type:'text/csv;charset=utf-8'}));
    const link=document.createElement('a');link.href=url;link.download='nha-cung-cap.csv';link.click();setTimeout(()=>URL.revokeObjectURL(url),2000);
  }
  async function importSupplierFile(file?:File){
    if(!file)return;
    if(file.size>1024*1024){setError('Tệp import vượt giới hạn 1 MB.');return}
    try{
      const parsed:unknown=JSON.parse(await file.text())
      const list=Array.isArray(parsed)?parsed:parsed&&typeof parsed==='object'&&'suppliers' in parsed?(parsed as {suppliers:unknown}).suppliers:null;
      if(!Array.isArray(list)||!list.length||list.length>100)throw Error('Chỉ nhận JSON mảng từ 1 đến 100 nhà cung cấp.');
      setImportDraft(list)
    }catch(error){setError(error instanceof Error?error.message:'Tệp JSON không hợp lệ.')}
  }
  function editVendor(item:SupplySupplier){
    setEditingVendor(item.id);setVendor({code:item.code,name:item.name,taxCode:item.taxCode??'',contactName:item.contactName??'',phone:item.phone??'',email:item.email??'',address:item.address??'',note:item.note??''})
    setVendorDialogOpen(true)
  }
  function submitVendor(e:FormEvent){
    e.preventDefault()
    void execute(async()=>{await saveSupplySupplier(activeId,vendor,editingVendor??undefined);setEditingVendor(null);setVendor(emptySupplier());setVendorDialogOpen(false)},'Đã lưu nhà cung cấp vào dữ liệu bếp.')
  }
  function submitIssue(e:FormEvent){
    e.preventDefault()
    if(!issueLot)return
    // Manual lot issues can also belong to the selected approved plan when every scope key matches.
    // Never attach a voucher to a different school, service date or meal.
    const sameScope = requirements.data &&
      issue.schoolId === requirements.data.schoolId &&
      issue.serviceDate === requirements.data.serviceDate &&
      issue.mealType === requirements.data.mealType
    const rowInPlan = sameScope ? requirements.data!.items.find(row=>row.ingredientId===issueLot.ingredientId) : undefined
    const link = issuePlanLink ?? (rowInPlan ? {revisionId:requirements.data!.revisionId,ingredientId:rowInPlan.ingredientId} : null)
    if(issuePlanLink && (!sameScope || issuePlanLink.ingredientId!==issueLot.ingredientId || issuePlanLink.revisionId!==requirements.data?.revisionId)){
      setError('Thông tin trường, ngày hoặc bữa đã khác dự trù được chọn. Hãy chọn lại lô từ bảng dự trù để bảo đảm xuất đúng bữa.')
      return
    }
    void execute(async()=>{await issueSupplyLot(activeId,issueLot.id,{
      quantity:Number(issue.quantity),unit:issue.unit||issueLot.unit,note:issue.note,schoolId:issue.schoolId,serviceDate:issue.serviceDate,mealType:issue.mealType,
      voucherNumber:issue.voucherNumber,inspection:{...issueInspection,documentNumber:issue.voucherNumber},evidences:issueEvidences,
      ...(link?{mealPlanRevisionId:link.revisionId,ingredientId:link.ingredientId}:{}),
    });setIssueLot(null);setIssuePlanLink(null);setIssue(emptyIssue());setIssueInspection(emptyInspection());setIssueEvidences([])},'Đã ghi sổ phiếu xuất kho và lưu minh chứng. Tồn lô đã được trừ một lần.')
  }
  function submitReturn(e:FormEvent){
    e.preventDefault()
    if(!selectedVoucher?.id||!selectedVoucher.unit)return
    void execute(async()=>{
      await returnSupplyIssue(activeId,selectedVoucher.id,{voucherNumber:returnVoucherNumber,quantity:Number(returnQuantity),
        unit:selectedVoucher.unit!,reason:returnReason,unusedAndSafe:returnSafe,
        inspection:{...returnInspection,documentNumber:returnVoucherNumber},evidences:returnEvidences})
      setSelectedVoucher(null);setReturnOpen(false);setReturnQuantity('');setReturnReason('');setReturnSafe(false)
      setReturnInspection(emptyInspection());setReturnEvidences([])
    },'Đã nhập hoàn nguyên liệu chưa sử dụng, ghi chứng từ và tăng tồn đúng một lần.')
  }
  const filteredSuppliers=(suppliers.data??[]).filter(item=>{const query=supplierSearch.toLocaleLowerCase('vi');return (item.code+' '+item.name+' '+(item.phone??'')).toLocaleLowerCase('vi').includes(query)&&(!supplierDebtOnly||(finance.data?.suppliers.find(row=>row.id===item.id)?.debt??0)>0)})
  const supplierPages=Math.max(1,Math.ceil(filteredSuppliers.length/10))
  const visibleSuppliers=filteredSuppliers.slice((Math.min(supplierPage,supplierPages)-1)*10,Math.min(supplierPage,supplierPages)*10)
  // Highlight actionable, expired stock first; empty lots remain visually secondary.
  const lotVisualState=(lot:SupplyLot)=>{
    if(lot.remainingQty<=0||lot.status==='DEPLETED')return 'depleted' as const
    if(expired(lot.expiryDate)){
      return lot.status==='QUARANTINED'||lot.status==='EXPIRED'
        ? 'expired-isolated' as const : 'expired-warning' as const
    }
    return lot.status==='AVAILABLE'?'available' as const:'isolated' as const
  }
  const lotUrgency:Record<ReturnType<typeof lotVisualState>,number>={
    'expired-warning':0,'expired-isolated':1,isolated:2,available:3,depleted:4
  }
  const matchedLots=(lots.data??[])
    .filter(lot=>(lot.lotCode+' '+lot.ingredient.name+' '+lot.supplier.name).toLocaleLowerCase('vi').includes(lotSearch.toLocaleLowerCase('vi')))
    .sort((a,b)=>lotUrgency[lotVisualState(a)]-lotUrgency[lotVisualState(b)] || (a.expiryDate??'9999').localeCompare(b.expiryDate??'9999'))
  const lotPageCount=Math.max(1,Math.ceil(matchedLots.length/lotPageSize))
  const currentLotPage=Math.min(lotPage,lotPageCount)
  const visibleLots=matchedLots.slice((currentLotPage-1)*lotPageSize,currentLotPage*lotPageSize)
  // A historical finance receipt may predate the new evidence-backed voucher model.
  // Keep it visible without mislabelling it as a fully documented receipt.
  const receiptVouchers=(vouchers.data??[]).filter(v=>v.kind==='RECEIPT')
  const documentedReceiptIds=new Set(receiptVouchers.map(v=>v.receipt?.id).filter(Boolean))
  const receiptRows=[
    ...receiptVouchers.map(v=>({
      id:v.id,number:v.number,postedAt:v.postedAt,supplier:v.receipt?.supplier.name??'Chưa có thông tin',
      lineCount:v.receipt?.lines.length??0,amount:(finance.data?.receipts??[]).find(r=>r.id===v.receipt?.id)?.total??null,
      voucher:v,
    })),
    ...(finance.data?.receipts??[]).filter(r=>!documentedReceiptIds.has(r.id)).map(r=>({
      id:'legacy-'+r.id,number:r.number,postedAt:r.createdAt,supplier:r.supplier.name,
      lineCount:r.lines.length,amount:r.total,voucher:null as StockVoucher|null,
    })),
  ].sort((a,b)=>new Date(b.postedAt).getTime()-new Date(a.postedAt).getTime())
  const filteredReceipts=receiptRows.filter(row=>(row.number+' '+row.supplier+' '+row.postedAt).toLocaleLowerCase('vi').includes(receiptSearch.trim().toLocaleLowerCase('vi')))
  const receiptPageCount=Math.max(1,Math.ceil(filteredReceipts.length/10))
  const shownReceiptPage=Math.min(receiptPage,receiptPageCount)
  const visibleReceipts=filteredReceipts.slice((shownReceiptPage-1)*10,shownReceiptPage*10)
  const viewedReceipt=receiptRows.find(r=>r.id===receiptViewId)
  const matchedMovements=(movements.data??[]).filter(item=>(item.lot.lotCode+' '+item.lot.ingredient.name+' '+(item.description??'')+' '+item.actorName+' '+auditText(movementMeta(item.metadata).voucherNumber??movementMeta(item.metadata).receiptNumber??movementMeta(item.metadata).number)).toLocaleLowerCase('vi').includes(movementSearch.toLocaleLowerCase('vi')))
  const movementPageCount=Math.max(1,Math.ceil(matchedMovements.length/movementPageSize))
  const currentMovementPage=Math.min(movementPage,movementPageCount)
  const visibleMovements=matchedMovements.slice((currentMovementPage-1)*movementPageSize,currentMovementPage*movementPageSize)
  const traceVouchers=vouchers.data??[]
  const traceVoucherPageCount=Math.max(1,Math.ceil(traceVouchers.length/traceVoucherPageSize))
  const currentTraceVoucherPage=Math.min(traceVoucherPage,traceVoucherPageCount)
  const visibleTraceVouchers=traceVouchers.slice((currentTraceVoucherPage-1)*traceVoucherPageSize,currentTraceVoucherPage*traceVoucherPageSize)
  function confirmMove(e:FormEvent){e.preventDefault();if(!moveLot)return
    void execute(async()=>{await moveSupplyLot(activeId,moveLot.id,newLocation,moveReason);setMoveLot(null);setNewLocation('');setMoveReason('')},'Đã chuyển vị trí bảo quản và ghi nhật ký.')
  }
  function submitDisposal(e:FormEvent){
    e.preventDefault();if(!disposalLot)return
    void execute(async()=>{
      const created=await createInventoryDisposal(activeId,disposalLot.id,disposalForm)
      setDisposalLot(null)
      try {
        for(const file of disposalFiles)await uploadInventoryDisposalEvidence(activeId,created.id,file)
      } catch (caught) {
        await refresh()
        throw new Error('Đã lưu phiếu nháp '+created.number+' nhưng tải chứng từ thất bại. Mở phiếu trong danh sách để tải lại. '+(caught instanceof Error?caught.message:''))
      }
      setDisposalFiles([])
    },'Đã lưu phiếu xử lý nháp và tệp chứng từ. Chỉ ghi giảm tồn sau khi hoàn tất xử lý.')
  }
  function addExistingDisposalEvidence(disposalId:string,files:FileList|null){
    if(!files?.length)return
    void execute(async()=>{
      try {
        for(const file of Array.from(files))await uploadInventoryDisposalEvidence(activeId,disposalId,file)
      } catch (caught) {
        await refresh()
        throw caught
      }
    },'Đã tải chứng từ lên phiếu xử lý.')
  }
  function removeExistingDisposalEvidence(disposalId:string,fileId:string){
    if(!window.confirm('Xóa chứng từ khỏi phiếu nháp?'))return
    void execute(()=>deleteInventoryDisposalEvidence(activeId,disposalId,fileId),'Đã xóa chứng từ của phiếu nháp.')
  }
  function postDisposal(id:string,number:string){
    if(!window.confirm('Xác nhận nguyên liệu của phiếu '+number+' đã được xử lý thực tế theo chứng từ? Thao tác sẽ ghi giảm tồn kho và không thể hoàn tác.'))return
    void execute(()=>completeInventoryDisposal(activeId,id),'Đã hoàn tất phiếu xử lý và trừ tồn kho. Lịch sử được giữ lại để truy xuất.')
  }
  function confirmStatus(e:FormEvent){e.preventDefault();if(!statusLot)return
    const nextStatus=statusLot.status==='QUARANTINED'?'AVAILABLE':'QUARANTINED'
    void execute(async()=>{await changeSupplyLotStatus(activeId,statusLot.id,nextStatus,statusReason);setStatusLot(null);setStatusReason('')},nextStatus==='AVAILABLE'?'Đã mở cách ly lô.':'Đã cách ly lô và ghi rõ lý do.')
  }
  const isLoading=kitchenQuery.isLoading||(!!activeId&&(suppliers.isLoading|| (mode==='warehouse'&&lots.isLoading)))
  const failure=kitchenQuery.error||suppliers.error||lots.error||ingredients.error||movements.error||finance.error||schoolQuery.error||minimums.error
  return <section className={`card supply-workspace${mode==='suppliers'?' supply-workspace--suppliers':''}`}>
    <div className="card-header supply-workspace__header">
      <div><span className="section-kicker">QUẢN LÝ VẬN HÀNH</span>
        <h2>{mode==='suppliers'?'Nhà cung cấp của bếp':'Quản lý kho bếp'}</h2>
        <p className="muted">Theo dõi nhà cung cấp, nguyên liệu và hoạt động kho của bếp.</p></div>
      <div className="supply-header-actions">
        {activeId&&mode==='warehouse'&&<button type="button" className="outline" onClick={exportWarehouseCsv}>Xuất báo cáo CSV</button>}
        <button type="button" className="outline" onClick={()=>void refresh()} disabled={!activeId}><RefreshCw size={16}/>Làm mới</button>
      </div>
    </div>
    {kitchens.length>1&&<div className="supply-supplier-kitchen-select"><label htmlFor="supply-active-kitchen">Chọn bếp cần xem</label><select id="supply-active-kitchen" value={activeId} onChange={e=>setKitchenId(e.target.value)}>{kitchens.map(k=><option key={k.id} value={k.id}>{k.name}</option>)}</select></div>}
    {activeId&&<p className="muted supply-supplier-scope"><ShieldCheck size={15}/><span><strong>Kho: {kitchens.find(k=>k.id===activeId)?.name}</strong> · {canEdit?'Có quyền cập nhật':'Chỉ xem'}</span></p>}
    {isLoading&&<p role="status">Đang tải thông tin…</p>}
    {failure&&<p className="error" role="alert">{failure instanceof Error?failure.message:'Không tải được dữ liệu kho.'}</p>}
    {!isLoading&&!failure&&!activeId&&<div className="empty-state" role="status">
      {role==='school_board'
        ? 'Trường chưa có bếp nấu tại trường, vì vậy BGH không có kho nguyên liệu hoặc nhà cung cấp nội bộ để xem. Kho của bếp trung tâm thuộc quyền quản lý riêng của bếp; nhà trường theo dõi thực đơn và việc giao nhận món ăn trong Giám sát & an toàn.'
        : 'Tài khoản chưa được phân quyền xem bếp nào.'}
    </div>}
    {error&&<p className="error" role="alert">{error}</p>}
    {notice&&<p role="status" className="supervision-status-message">{notice}</p>}
    {activeId&&mode==='suppliers'&&<>
      <div className="supply-supplier-summary">
        <div className="supply-section-heading supply-supplier-heading">
          <div>
            <h3><span className="supply-supplier-title-icon"><Truck size={19}/></span> Danh sách nhà cung cấp</h3>
            <p className="muted">Quản lý thông tin liên hệ, hồ sơ pháp lý và lịch sử cung ứng trong phạm vi bếp.</p>
          </div>
          <div className="supply-supplier-actions">
            {canEdit&&<button type="button" className="primary" onClick={()=>{setVendor(emptySupplier());setEditingVendor(null);setVendorDialogOpen(true)}}><Plus size={16}/> Thêm nhà cung cấp</button>}
            {finance.data&&<button type="button" className="outline" onClick={()=>setFinanceDialogOpen(true)}><ClipboardList size={16}/> Công nợ & thanh toán</button>}
            {canEdit&&<><input type="file" hidden ref={importRef} accept=".json,application/json" onChange={event=>{void importSupplierFile(event.target.files?.[0]);event.target.value=''}}/><button className="outline" type="button" onClick={()=>importRef.current?.click()}>Import JSON</button></>}
            <button className="outline" type="button" onClick={exportSupplierList}>Xuất CSV</button>
          </div>
        </div>
        <div className="management-toolbar supply-filterbar supply-filterbar--refined" role="search" aria-label="Tìm kiếm nhà cung cấp">
          <div className="supply-supplier-search">
            <label htmlFor="supply-supplier-search-input">Tìm nhà cung cấp</label>
            <div className="supply-supplier-search-field">
              <Search size={18} aria-hidden="true"/>
              <input id="supply-supplier-search-input" type="search" placeholder="Nhập tên, mã hoặc số điện thoại…" value={supplierSearch} onChange={e=>{setSupplierSearch(e.target.value);setSupplierPage(1)}}/>
              {supplierSearch.trim()&&<button type="button" className="supply-supplier-search-clear" aria-label="Xóa nội dung tìm kiếm" title="Xóa tìm kiếm" onClick={()=>{setSupplierSearch('');setSupplierPage(1)}}><X size={16}/></button>}
            </div>
          </div>
          {canEdit&&<label className="management-check supply-supplier-debt-filter"><input type="checkbox" checked={supplierDebtOnly} onChange={e=>{setSupplierDebtOnly(e.target.checked);setSupplierPage(1)}}/> Còn công nợ</label>}
          <span className="supply-supplier-result-count" role="status"><strong>{filteredSuppliers.length}</strong><span>nhà cung cấp</span></span>
        </div>
        {suppliers.data?.length===0&&<p className="muted">Chưa có nhà cung cấp. Chọn “Thêm nhà cung cấp” để bắt đầu.</p>}
        <div className="supply-table-scroll"><table className="supply-table supply-table--suppliers">
          <thead><tr><th>Mã</th><th>Tên nhà cung cấp</th><th>Liên hệ</th><th>Trạng thái</th><th>Còn phải trả</th><th>Chức năng</th></tr></thead>
          <tbody>{visibleSuppliers.map(item=><tr key={item.id}>
            <td><span className="supply-supplier-code">{item.code}</span></td>
            <td><strong className="supply-supplier-name">{item.name}</strong></td>
            <td>{item.contactName??'—'}<small style={{display:'block'}}>{item.phone??''}</small></td>
            <td><span className={`supply-supplier-state ${item.status==='ACTIVE'?'is-active':'is-inactive'}`}>{item.status==='ACTIVE'?'Đang hoạt động':'Ngừng hoạt động'}</span></td>
            <td>{canEdit?(finance.data?.suppliers.find(row=>row.id===item.id)?.debt??0).toLocaleString('vi-VN')+' đ':'Chỉ bếp được xem'}</td>
            <td><div className="supply-supplier-row-actions">
              <button type="button" className="outline supply-supplier-profile" onClick={()=>setViewingSupplier(item.id)}><FileText size={15}/> Hồ sơ</button>
              {canEdit&&<>
                <button className="outline" type="button" onClick={()=>editVendor(item)}>Sửa</button>
                <button className="outline" type="button" disabled={busy} onClick={()=>setStatusTarget(item)}>{item.status==='ACTIVE'?'Ngừng dùng':'Kích hoạt'}</button>
              </>}
            </div></td>
          </tr>)}</tbody>
        </table></div>
        <nav className="management-pagination supply-supplier-pagination" aria-label="Phân trang nhà cung cấp">
          <span className="supply-supplier-pagination__summary">Hiển thị <strong>{filteredSuppliers.length===0?0:(Math.min(supplierPage,supplierPages)-1)*10+1}–{Math.min(Math.min(supplierPage,supplierPages)*10,filteredSuppliers.length)}</strong> trong <strong>{filteredSuppliers.length}</strong> nhà cung cấp</span>
          <div className="supply-supplier-pagination__controls">
            <button type="button" className="outline" aria-label="Trang trước" disabled={supplierPage<=1} onClick={()=>setSupplierPage(page=>Math.max(1,page-1))}>Trước</button>
            <span className="supply-supplier-pagination__page" aria-live="polite">Trang <strong>{Math.min(supplierPage,supplierPages)}</strong> / {supplierPages}</span>
            <button type="button" className="outline" aria-label="Trang sau" disabled={supplierPage>=supplierPages} onClick={()=>setSupplierPage(page=>Math.min(supplierPages,page+1))}>Sau</button>
          </div>
        </nav>
      </div>
      {vendorDialogOpen&&canEdit&&<SupplyDialog title={editingVendor?'Sửa thông tin nhà cung cấp':'Thêm nhà cung cấp'} eyebrow="DANH MỤC NHÀ CUNG CẤP"
        description="Thông tin được lưu cho bếp đang quản lý. Giấy tờ pháp lý được đính kèm trong Hồ sơ nhà cung cấp."
        busy={busy} onClose={()=>{setVendorDialogOpen(false);setEditingVendor(null);setVendor(emptySupplier())}}>
        <form className="supply-panel supply-vendor-form" onSubmit={submitVendor}>
          <div className="supply-form-grid">
            <label>Mã nhà cung cấp (tự động)<input readOnly disabled value={editingVendor?vendor.code:'Tự sinh khi lưu'}/></label>
            <label>Tên nhà cung cấp *<input required maxLength={200} value={vendor.name} onChange={e=>setVendor(v=>({...v,name:e.target.value}))}/></label>
            <label>Người liên hệ<input maxLength={150} value={vendor.contactName} onChange={e=>setVendor(v=>({...v,contactName:e.target.value}))}/></label>
            <label>Số điện thoại<input maxLength={40} value={vendor.phone} onChange={e=>setVendor(v=>({...v,phone:e.target.value}))}/></label>
            <label>Email<input type="email" value={vendor.email} onChange={e=>setVendor(v=>({...v,email:e.target.value}))}/></label>
            <label>Mã số thuế<input maxLength={30} value={vendor.taxCode} onChange={e=>setVendor(v=>({...v,taxCode:e.target.value}))}/></label>
            <label>Địa chỉ<input maxLength={300} value={vendor.address} onChange={e=>setVendor(v=>({...v,address:e.target.value}))}/></label>
            <label>Ghi chú<textarea rows={3} maxLength={500} value={vendor.note} onChange={e=>setVendor(v=>({...v,note:e.target.value}))}/></label>
          </div>
          <div className="supply-form-actions">
            <button className="primary" type="submit" disabled={busy}><Plus size={16}/>{editingVendor?'Lưu thay đổi':'Thêm nhà cung cấp'}</button>
            <button className="outline" type="button" disabled={busy} onClick={()=>{setVendorDialogOpen(false);setEditingVendor(null);setVendor(emptySupplier())}}>Hủy</button>
          </div>
        </form>
      </SupplyDialog>}
      {viewingSupplier&&suppliers.data?.some(item=>item.id===viewingSupplier)&&<SupplyDialog
        title={'Hồ sơ · '+(suppliers.data.find(item=>item.id===viewingSupplier)?.name??'Nhà cung cấp')}
        eyebrow="HỒ SƠ PHÁP LÝ & CHỨNG TỪ" description="Xem giấy tờ đã lưu, thời hạn và chứng từ liên quan. Việc lưu trữ chứng từ không xóa hồ sơ gốc."
        busy={busy} onClose={()=>setViewingSupplier(null)}>
        <RealSupplierDocuments key={viewingSupplier} kitchenId={activeId} supplierId={viewingSupplier}
          supplierName={suppliers.data.find(item=>item.id===viewingSupplier)?.name??''}
          receipts={(finance.data?.receipts??[]).map(item=>({id:item.id,number:item.number,supplierId:item.supplier.id}))}
          canEdit={canEdit} busy={busy} execute={execute}/>
      </SupplyDialog>}
      {financeDialogOpen&&finance.data&&<SupplyDialog wide title="Công nợ & thanh toán" eyebrow="ĐỐI SOÁT NHÀ CUNG CẤP"
        description="Xem phiếu nhập, số dư và các chứng từ thanh toán đã ghi nhận của bếp."
        busy={busy} onClose={()=>setFinanceDialogOpen(false)}>
        <RealSupplierFinance key={activeId} kitchenId={activeId} finance={finance.data} canEdit={canEdit} busy={busy} execute={execute}/>
      </SupplyDialog>}
      {importDraft&&canEdit&&<SupplyDialog title="Xác nhận nhập danh sách" eyebrow="IMPORT NHÀ CUNG CẤP"
        description="Kiểm tra số lượng bản ghi trước khi đưa dữ liệu vào danh mục bếp." busy={busy} onClose={()=>setImportDraft(null)}>
        <div className="supply-supplier-status-dialog">
          <p><strong>{importDraft.length} nhà cung cấp</strong> được đọc từ tệp JSON.</p>
          <p>Hệ thống chỉ nhập danh tính, liên hệ và ghi chú. Không nhập giao dịch demo, công nợ hoặc tệp minh chứng.</p>
          <div className="supply-form-actions">
            <button className="primary" type="button" disabled={busy} onClick={()=>void execute(async()=>{
              await importSupplySuppliers(activeId,importDraft)
              setImportDraft(null)
            },'Đã nhập danh sách nhà cung cấp thật, không bao gồm công nợ DEMO.')}>Xác nhận import</button>
            <button className="outline" type="button" disabled={busy} onClick={()=>setImportDraft(null)}>Hủy</button>
          </div>
        </div>
      </SupplyDialog>}
      {statusTarget&&canEdit&&<SupplyDialog title={statusTarget.status==='ACTIVE'?'Ngừng sử dụng nhà cung cấp':'Kích hoạt nhà cung cấp'}
        eyebrow="QUẢN LÝ TRẠNG THÁI" description="Xác nhận thay đổi trạng thái nhà cung cấp trong danh mục bếp."
        busy={busy} onClose={()=>setStatusTarget(null)}>
        <div className="supply-supplier-status-dialog">
          <p><strong>{statusTarget.name}</strong> · {statusTarget.code}</p>
          <p>{statusTarget.status==='ACTIVE'?'Ngừng cho phép chọn nhà cung cấp này trong các giao dịch mới. Chứng từ và lịch sử đã lưu được giữ nguyên.':'Cho phép tiếp tục sử dụng nhà cung cấp này trong các giao dịch mới.'}</p>
          <div className="supply-form-actions">
            <button type="button" className="primary" disabled={busy} onClick={()=>void execute(async()=>{
              await updateSupplySupplierStatus(activeId,statusTarget.id,statusTarget.status==='ACTIVE'?'INACTIVE':'ACTIVE')
              setStatusTarget(null)
            },statusTarget.status==='ACTIVE'?'Đã ngừng sử dụng nhà cung cấp.':'Đã kích hoạt nhà cung cấp.')}>Xác nhận</button>
            <button type="button" className="outline" disabled={busy} onClick={()=>setStatusTarget(null)}>Hủy</button>
          </div>
        </div>
      </SupplyDialog>}
    </>}
    {activeId&&mode==='warehouse'&&<>
      <nav className="supply-tabs" aria-label="Quản lý kho">
        {([['overview','Tổng quan'],['stock','Tồn kho'],['materials','Nguyên vật liệu'],['receipts','Nhập kho'],['issues','Dự trù & phiếu xuất'],['transfers','Chuyển vị trí'],['lots','Lô hàng'],['trace','Truy xuất nguồn gốc']] as const).map(([id,label])=><button type="button" key={id} className={section===id?'primary':'outline'} onClick={()=>setSection(id)}>{label}</button>)}
      </nav>
      {section==='materials'&&<MaterialCatalog kitchenId={activeId} items={ingredients.data??[]} canEdit={canEdit} onCreated={async()=>{await qc.invalidateQueries({queryKey:['supply-ingredients',activeId]})}}/>}
      {section==='overview'&&<RealWarehouseOverview lots={lots.data??[]} movements={movements.data??[]} vouchers={vouchers.data??[]} ingredients={ingredients.data??[]} finance={finance.data} minimums={minimums.data??[]} onOpen={setSection}/>}
      {section==='stock'&&canEdit&&<div className="supply-minimum-launch"><div><strong>Định mức tồn kho</strong><small>Thiết lập ngưỡng cảnh báo cho từng nguyên liệu.</small></div><button type="button" className="outline" onClick={()=>{setError('');setMinimumDialogOpen(true)}}><Plus size={15}/> Thiết lập định mức</button></div>}
      {minimumDialogOpen&&canEdit&&<SupplyDialog title="Thiết lập định mức tồn kho" eyebrow="QUẢN LÝ KHO · ĐỊNH MỨC" description="Cập nhật ngưỡng cảnh báo tồn kho theo từng nguyên liệu." busy={busy} onClose={()=>setMinimumDialogOpen(false)}>
      <form className="supply-minimum-form supply-modal-short-form" onSubmit={e=>{e.preventDefault();if(!thresholdIngredient)return;void execute(async()=>{await setSupplyMinimum(activeId,thresholdIngredient,Number(thresholdQty),thresholdUnit||ingredients.data?.find(row=>row.id===thresholdIngredient)?.unit||'');setThresholdIngredient('');setThresholdQty('');setThresholdUnit('');setMinimumDialogOpen(false)},'Đã cập nhật định mức tồn kho của bếp.')}} >
        <label>Nguyên liệu cần đặt định mức<select required value={thresholdIngredient} onChange={e=>{setThresholdIngredient(e.target.value);const base=ingredients.data?.find(item=>item.id===e.target.value)?.unit??''
          const preferred=preferredReceiptUnit(base)
          const stored=minimums.data?.find(item=>item.ingredientId===e.target.value)?.minimumQty
          setThresholdQty(stored===undefined?'':String(convertReceiptQuantity(Number(stored),base,preferred)??stored))
          setThresholdUnit(preferred)}}><option value="">Chọn nguyên liệu</option>{ingredients.data?.map(item=><option key={item.id} value={item.id}>{item.name} · {item.unit}</option>)}</select></label>
        <label>Tồn tối thiểu (0 = tắt cảnh báo)<input required type="number" min="0" step="any" value={thresholdQty} onChange={e=>setThresholdQty(e.target.value)}/></label>
        <label>Đơn vị định mức<select value={thresholdUnit} onChange={e=>{
          const base=ingredients.data?.find(item=>item.id===thresholdIngredient)?.unit??''
          const previous=thresholdUnit||base
          const value=convertReceiptQuantity(Number(thresholdQty),previous,e.target.value)
          setThresholdUnit(e.target.value)
          if(thresholdQty&&value!==null)setThresholdQty(String(value))
        }}>{receiptUnitOptions(ingredients.data?.find(item=>item.id===thresholdIngredient)?.unit??'').map(unit=><option key={unit} value={unit}>{unit}</option>)}</select></label>
        {error&&<p role="alert" className="error">{error}</p>}
        <div className="supply-form-actions"><button type="button" className="outline" disabled={busy} onClick={()=>setMinimumDialogOpen(false)}>Hủy</button><button className="primary" type="submit" disabled={busy}>Lưu định mức</button></div>
      </form></SupplyDialog>}
      {section==='issues'&&canEdit&&<section className="supply-panel supply-production-plan supply-production-plan--refined">
        <div className="supply-section-heading">
          <div><h3><ClipboardList size={18}/> Kế hoạch nguyên liệu</h3>
            <p className="muted">Theo thực đơn đã công bố và số suất được hệ thống tự chốt lúc 20:00 thứ Bảy. Dự trù không tự trừ kho.</p></div>
          <button type="button" className="outline" onClick={()=>{void approvedPlans.refetch();void requirements.refetch();void weeklyPlan.refetch()}}><RefreshCw size={15}/> Làm mới</button>
        </div>
        <div className="supply-plan-week-heading">
          <div><strong>Tổng hợp nguyên liệu cho cả tuần</strong><small>Cộng nhu cầu mọi trường cùng Bếp phục vụ; so sánh với tồn của một kho duy nhất.</small></div>
          <label>Tuần phục vụ
            <select value={weekId} onChange={e=>setSelectedWeek(e.target.value)} aria-label="Chọn tuần phục vụ để tổng hợp">
              {!planWeeks.length&&<option value="">Chưa có kế hoạch</option>}
              {planWeeks.map(w=><option key={w} value={w}>Từ {new Date(w+'T00:00:00Z').toLocaleDateString('vi-VN',{timeZone:'UTC'})}</option>)}
            </select>
          </label>
        </div>
        {weeklyPlan.isLoading&&<p className="muted">Đang tổng hợp nguyên liệu toàn tuần theo bản chốt…</p>}
        {weeklyPlan.isError&&<p className="error">Không thể tổng hợp kế hoạch tuần: {weeklyPlan.error.message}</p>}
        {weeklyPlan.data&&<div className="supply-weekly-result">
          <div className="supply-plan-kpis">
            <div><small>Trường phục vụ</small><strong>{weeklyPlan.data.schools}</strong></div>
            <div><small>Bữa đã chốt / công bố</small><strong>{weeklyPlan.data.lockedMeals}/{weeklyPlan.data.publishedMeals}</strong></div>
            <div><small>Suất đã chốt</small><strong>{fmt(weeklyPlan.data.totalServings)}</strong></div>
            <div><small>Nguyên liệu đang thiếu</small><strong className={weeklyPlan.data.items.some(row=>row.shortage>0)?'supply-plan-kpi-alert':''}>{weeklyPlan.data.items.filter(row=>row.shortage>0).length} loại</strong></div>
          </div>
          <div className="supply-table-scroll supply-plan-table-scroll"><table className="supply-table supply-plan-table">
            <thead><tr><th>Nguyên liệu · Toàn tuần</th><th>Tổng cần</th><th>Đã xuất</th><th>Tồn khả dụng</th><th>Thiếu</th></tr></thead>
            <tbody>{weeklyPlan.data.items.map(row=><tr key={row.ingredientId}>
              <td><strong>{row.name}</strong></td>
              <td>{fmt(row.plannedQuantity)} {row.unit}</td>
              <td>{fmt(row.issueQuantity)} {row.unit}</td>
              <td>{fmt(row.stockAvailable)} {row.unit}</td>
              <td><strong className={row.shortage>0?'supply-plan-shortage':''}>{row.shortage>0?fmt(row.shortage)+' '+row.unit:'Đủ'}</strong></td>
            </tr>)}</tbody>
          </table></div>
          {weeklyPlan.data.items.length===0&&<p className="muted supply-plan-empty">Chưa có nguyên liệu từ bản chốt tuần này.</p>}
          {weeklyPlan.data.warnings.map((warning,index)=><p className="supply-plan-warning" key={index} role="note">{warning}</p>)}
        </div>}
        <div className="supply-plan-detail-divider">Chi tiết theo từng trường · ngày · bữa</div>
        <label className="supply-plan-selector">Chọn ngày, bữa và trường phục vụ
          <select value={planRevisionId} onChange={e=>{setSelectedPlanRevisionId(e.target.value);setIssueLot(null);setIssuePlanLink(null)}}>
            {!approvedPlans.data?.length&&<option value="">Chưa có thực đơn đã công bố</option>}
            {approvedPlans.data?.map(p=><option key={p.revisionId} value={p.revisionId}>
              {p.schoolName} · {p.serviceDate} · {{BREAKFAST:'Ăn sáng',LUNCH:'Ăn trưa',SNACK:'Ăn xế',DINNER:'Ăn tối'}[p.mealType]} · {p.locked?'Đã chốt '+(p.totalServings??0)+' suất':'Chờ tự chốt'}
            </option>)}
          </select>
        </label>
        {approvedPlans.isLoading&&<p className="muted">Đang tải thực đơn đã công bố…</p>}
        {approvedPlans.isError&&<p className="error">Không tải được danh sách thực đơn: {approvedPlans.error.message}</p>}
        {requirements.isLoading&&planRevisionId&&<p className="muted">Đang đối chiếu nguyên liệu và tồn kho…</p>}
        {requirements.isError&&<p className="error">Không tính được kế hoạch: {requirements.error.message}</p>}
        {requirements.data&&<>
          <div className="supply-plan-kpis" role="status">
            <div><small>Trạng thái</small><strong className={requirements.data.locked?'supply-plan-kpi-good':''}>{requirements.data.locked?'Đã tự chốt':'Chờ tự chốt'}</strong></div>
            <div><small>Số suất đã chốt</small><strong>{requirements.data.locked?fmt(requirements.data.totalServings??0)+' suất':'—'}</strong></div>
            <div><small>Nguyên liệu cần dùng</small><strong>{requirements.data.items.length} loại</strong></div>
            <div><small>Nguyên liệu thiếu</small><strong className={requirements.data.items.some(i=>i.shortage>0)?'supply-plan-kpi-alert':''}>{requirements.data.items.filter(i=>i.shortage>0).length} loại</strong></div>
          </div>
          {requirements.data.locked&&requirements.data.dishes.length>0&&<div className="supply-plan-dish-breakdown">
            <strong>Món phụ huynh đã chọn</strong>
            <div>{requirements.data.dishes.filter(d=>d.servings>0).map((dish,index)=><span key={dish.dishVersionId+'-'+index}>{dish.name} <b>{fmt(dish.servings)} suất</b></span>)}</div>
          </div>}
          <div className="supply-plan-meta"><span>{requirements.data.locked?'Nhu cầu đã chốt · '+(requirements.data.lockedAt?new Date(requirements.data.lockedAt).toLocaleString('vi-VN',{timeZone:'Asia/Ho_Chi_Minh'}):'Đã chốt'):'Dự trù chính thức sẽ xuất hiện khi hệ thống chốt tuần'}</span><span>Phiên bản {requirements.data.revisionNo}</span></div>
          <div className="supply-table-scroll supply-plan-table-scroll"><table className="supply-table supply-plan-table">
            <thead><tr><th>Nguyên liệu</th><th>Dự trù</th><th>Đã xuất</th><th>Tồn kho</th><th>Còn cần</th></tr></thead>
            <tbody>{requirements.data.items.map(item=>{
              const pending=Math.max(0,Math.round((item.plannedQuantity-item.issueQuantity)*1000)/1000)
              return <tr key={item.ingredientId}>
                <td><strong>{item.name}</strong><small className="supply-plan-dish-names" title={item.dishes.map(d=>d.name+' ('+fmt(d.quantity)+' '+item.unit+')').join(', ')}>{item.dishes.map(d=>d.name).join(', ')}</small></td>
                <td>{fmt(item.plannedQuantity)} {item.unit}</td><td>{fmt(item.issueQuantity)} {item.unit}</td>
                <td>{fmt(item.stockAvailable)} {item.unit}</td><td>{fmt(pending)} {item.unit}
                  {item.shortage>0&&<small className="supply-plan-shortage">Thiếu {fmt(item.shortage)} {item.unit}</small>}</td>
              </tr>
            })}</tbody>
          </table></div>
          {!requirements.data.items.length&&<p className="muted">Không có nhu cầu nguyên liệu đã chốt. Nếu số suất lớn hơn 0, hãy kiểm tra định lượng và đơn vị của công thức.</p>}
          {requirements.data.warnings.map((warning,index)=><p className="supply-plan-warning" key={index} role="note">{warning}</p>)}
        </>}
      </section>}
      {(section==='stock'||section==='lots'||section==='issues')&&<>
        <h3><Boxes size={19}/>{section==='issues'?'Tồn kho để chuẩn bị kiểm thực':'Tồn kho theo lô'} ({matchedLots.length})</h3>
        <label>Tìm mã lô / nguyên liệu / nhà cung cấp <input value={lotSearch} onChange={e=>{setLotSearch(e.target.value);setLotPage(1)}} placeholder="Nhập từ khóa để lọc…"/></label>
        {section==='lots'&&<p className="muted" role="note" style={{lineHeight:1.65,margin:'9px 0 14px'}}>
          <strong>Phiếu xử lý lô quá hạn:</strong> Nút “Lập phiếu xử lý” chỉ hiện khi lô đã hết hạn sử dụng, vẫn còn tồn và đã được cách ly.
          Lô còn hạn hoặc đã hết tồn không cần lập phiếu xử lý quá hạn. Với lô quá hạn chưa cách ly, hãy chọn “Cách ly” và ghi rõ lý do trước.
        </p>}

        {lots.data?.length===0&&<p className="muted">Bếp chưa có lô nguyên liệu thật. Hãy tạo nhà cung cấp và nhập kho.</p>}
        <div className="supply-table-scroll"><table className="supply-table supply-table--lots"><thead><tr><th>Lô</th><th>Nguyên liệu</th><th>Nhà cung cấp</th><th>Tồn</th><th>Hạn dùng</th><th>Trạng thái</th><th></th></tr></thead><tbody>
        {visibleLots.map(lot=><tr key={lot.id} className={`supply-lot-row supply-lot-row--${lotVisualState(lot)}`}><td><strong className="supply-lot-code">{lot.lotCode}</strong><small style={{display:'block'}}>{lot.storageLocation||'Chưa cập nhật vị trí'}</small></td><td>{lot.ingredient.name}</td><td>{lot.supplier.name}</td><td><strong>{readableStockQuantity(lot.remainingQty,lot.unit)}</strong></td><td>{date(lot.expiryDate)}</td><td><span className={`supply-lot-status supply-lot-status--${lotVisualState(lot)}`}>
          {lotVisualState(lot)==='expired-warning'?'⚠ Quá hạn · cần cách ly':
           lotVisualState(lot)==='expired-isolated'?'● Quá hạn · đã cách ly':
           lotVisualState(lot)==='depleted'?'Đã hết':
           lotVisualState(lot)==='available'?'Khả dụng':'Cách ly / tạm ngưng'}
        </span></td><td><div style={{display:'flex',gap:5,flexWrap:'wrap'}}>
          {canEdit&&lot.status!=='DEPLETED'&&<button type="button" className="outline" onClick={()=>{setMoveLot(lot);setNewLocation(lot.storageLocation??'');setMoveReason('');setError('');setSection('transfers')}}>Chuyển vị trí</button>}
          {canEdit&&lot.remainingQty>0&&(lot.status==='AVAILABLE'||(lot.status==='QUARANTINED'&&!expired(lot.expiryDate)))&&<button type="button" className="outline" onClick={()=>{setStatusLot(lot);setStatusReason('');setError('')}}>{lot.status==='QUARANTINED'?'Mở cách ly':'Cách ly'}</button>}
          {canEdit&&lot.remainingQty>0&&expired(lot.expiryDate)&&['QUARANTINED','EXPIRED'].includes(lot.status)&&<button type="button" className="outline" onClick={()=>{
            setDisposalLot(lot);setDisposalFiles([]);setDisposalForm({number:'',quantity:lot.remainingQty,reason:'Nguyên liệu hết hạn sử dụng',method:'',evidenceReference:'',handlerName:''});setError('');setSection('lots')
          }}>Lập phiếu xử lý</button>}
        </div></td></tr>)}
        </tbody></table></div>
        {matchedLots.length===0&&!!lotSearch.trim()&&<p className="muted" role="status">Không tìm thấy lô nguyên liệu phù hợp với từ khóa.</p>}
        {matchedLots.length>0&&<nav className="supply-list-pagination" aria-label="Phân trang danh sách lô nguyên liệu">
          <span>Hiển thị <strong>{(currentLotPage-1)*lotPageSize+1}–{Math.min(currentLotPage*lotPageSize,matchedLots.length)}</strong> / <strong>{matchedLots.length}</strong> lô</span>
          <label>Số dòng/trang <select aria-label="Số lô nguyên liệu mỗi trang" value={lotPageSize}
            onChange={e=>{setLotPageSize(Number(e.target.value));setLotPage(1)}}>
            <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
          </select></label>
          <div className="supply-list-pagination__controls">
            <button type="button" disabled={currentLotPage<=1} onClick={()=>setLotPage(p=>Math.max(1,p-1))}>Trước</button>
            <span>Trang {currentLotPage}/{lotPageCount}</span>
            <button type="button" disabled={currentLotPage>=lotPageCount} onClick={()=>setLotPage(p=>Math.min(lotPageCount,p+1))}>Sau</button>
          </div>
        </nav>}
        {issueLot&&canEdit&&<form className="supply-panel supply-issue-form" onSubmit={submitIssue}>
          <h3><ClipboardList size={18}/>Xuất kho · {issueLot.lotCode} ({readableStockQuantity(issueLot.remainingQty,issueLot.unit)} còn lại)</h3>
          <p className="muted">Chỉ ghi trừ tồn khi có đủ chứng từ và kiểm xuất đạt. Mã phiếu không được trùng trong kho.</p>
          {!issuePlanLink&&<p className="supply-plan-warning" role="note">Xuất lô độc lập: chỉ được ghi vào “Đã xuất ròng” của dự trù nếu trường, ngày, bữa và nguyên liệu trùng chính xác. Để tránh nhầm, nên xuất qua nút “Chọn lô để xuất” trong bảng dự trù.</p>}
          {issuePlanLink&&<p className="supply-plan-link"><strong>Liên kết thực đơn đã công bố:</strong> {requirements.data?.schoolName} · {requirements.data?.serviceDate} · {requirements.data?.mealType} · phiên bản {requirements.data?.revisionNo}. Khối lượng thực xuất phải được cân lại; không tự trừ theo dự trù.</p>}
          <label>Mã phiếu xuất (tự động)<input readOnly disabled value="Tự sinh khi lưu"/></label>
          <div style={{display:'grid',gridTemplateColumns:'minmax(160px,1fr) minmax(95px,140px)',gap:10}}>
            <label>Số lượng xuất *<input type="number" required min="0.000001" step="any" max={convertReceiptQuantity(issueLot.remainingQty,issueLot.unit,issue.unit||issueLot.unit)??undefined} value={issue.quantity} onChange={e=>setIssue(v=>({...v,quantity:e.target.value}))}/></label>
            <label>Đơn vị<select value={issue.unit||issueLot.unit} onChange={e=>setIssue(v=>{
              const converted=convertReceiptQuantity(Number(v.quantity),v.unit||issueLot.unit,e.target.value)
              return {...v,unit:e.target.value,quantity:v.quantity&&converted!==null?String(converted):v.quantity}
            })}>{receiptUnitOptions(issueLot.unit).map(unit=><option key={unit} value={unit}>{unit}</option>)}</select></label>
          </div>
          <small className="muted">Tồn có thể xuất: {formatReceiptQuantity(issueLot.remainingQty)} {issueLot.unit}. Hệ thống quy đổi trước khi trừ tồn.</small>
          <label>Trường được cấp nguyên liệu *<select required value={issue.schoolId} onChange={e=>setIssue(v=>({...v,schoolId:e.target.value}))}><option value="">Chọn trường nhận</option>{schoolQuery.data?.map(s=><option key={s.id} value={s.id}>{s.name}</option>)}</select></label>
          <label>Ngày sử dụng *<input type="date" required value={issue.serviceDate} onChange={e=>setIssue(v=>({...v,serviceDate:e.target.value}))}/></label>
          <label>Bữa sử dụng *<select value={issue.mealType} onChange={e=>setIssue(v=>({...v,mealType:e.target.value as typeof issue.mealType}))}><option value="BREAKFAST">Bữa sáng</option><option value="LUNCH">Bữa trưa</option><option value="DINNER">Bữa tối</option><option value="SNACK">Bữa xế</option></select></label>
          <label>Lý do / chứng từ xuất *<input required maxLength={500} value={issue.note} onChange={e=>setIssue(v=>({...v,note:e.target.value}))}/></label>
          <StockInspectionFields kind="ISSUE" value={issueInspection} onChange={setIssueInspection}/>
          <StockEvidenceFields kind="ISSUE" value={issueEvidences} onChange={setIssueEvidences}/>
          <div className="supply-form-actions"><button className="primary" type="submit" disabled={busy||!issueEvidences.some(x=>x.category==='ISSUE_PHOTO')||!issueEvidences.some(x=>x.category==='SCALE_PHOTO')}>Xác nhận xuất kho</button><button className="outline" type="button" onClick={()=>{setIssueLot(null);setIssuePlanLink(null)}}>Hủy</button></div>
        </form>}
      </>}
      {section==='receipts'&&<section className="supply-receipts-workspace">
        <div className="supply-section-heading supply-receipts-heading">
          <div>
            <h3><PackagePlus size={19}/> Quản lý phiếu nhập kho</h3>
            <p className="muted">Xem phiếu đã ghi nhận và kiểm tra chứng từ theo từng lô. Tạo phiếu mới bằng chức năng riêng, không chỉnh sửa số liệu đã ghi sổ.</p>
          </div>
          {canEdit&&<button type="button" className="primary" onClick={()=>{setReceiptFormOpen(true);setReceiptViewId(null)}}>
            <Plus size={16}/> Tạo phiếu nhập
          </button>}
        </div>
        {receiptFormOpen&&canEdit&&<SupplyDialog receiptWide busy={busy} onClose={()=>setReceiptFormOpen(false)}>
          <RealPurchaseReceipt key={activeId} kitchenId={activeId} suppliers={suppliers.data??[]} ingredients={ingredients.data??[]} existingLots={lots.data??[]} canEdit={canEdit} busy={busy} error={error} execute={execute} onSaved={()=>{setReceiptFormOpen(false);setReceiptViewId(null);setReceiptPage(1)}}/>
        </SupplyDialog>}
        <>
          <div className="management-toolbar supply-filterbar supply-receipt-filterbar">
            <label>Tìm kiếm phiếu nhập
              <input value={receiptSearch} onChange={e=>{setReceiptSearch(e.target.value);setReceiptPage(1)}} placeholder="Mã phiếu, nhà cung cấp, ngày nhập…"/>
            </label>
            <span className="muted">{filteredReceipts.length} phiếu nhập</span>
          </div>
          {vouchers.isLoading||(canEdit&&finance.isLoading)?<p role="status" className="muted">Đang tải danh sách phiếu nhập…</p>:
          <div className="supply-table-scroll">
            <table className="supply-table supply-receipt-list">
              <thead><tr><th>Mã phiếu</th><th>Thời gian</th><th>Nhà cung cấp</th><th>Số dòng</th><th>Giá trị</th><th>Hồ sơ</th><th>Thao tác</th></tr></thead>
              <tbody>
                {visibleReceipts.map(row=><tr key={row.id}>
                  <td><strong>{row.number}</strong></td>
                  <td>{new Date(row.postedAt).toLocaleString('vi-VN')}</td>
                  <td>{row.supplier}</td>
                  <td>{row.lineCount}</td>
                  <td>{row.amount===null?'—':row.amount.toLocaleString('vi-VN')+' đ'}</td>
                  <td>{row.voucher?<span className="supply-receipt-status">Đã lưu {row.voucher.evidences.length} minh chứng</span>:<span className="muted">Phiếu cũ · chưa có hồ sơ số hóa</span>}</td>
                  <td><button type="button" className="outline" aria-label={'Xem phiếu '+row.number} onClick={()=>setReceiptViewId(current=>current===row.id?null:row.id)}>{receiptViewId===row.id?'Đóng':'Xem chi tiết'}</button></td>
                </tr>)}
                {!visibleReceipts.length&&<tr><td colSpan={7} className="supply-empty-receipts">Không tìm thấy phiếu nhập. {canEdit?'Chọn “Tạo phiếu nhập” để lập phiếu mới.':'Chưa có phiếu trong phạm vi được xem.'}</td></tr>}
              </tbody>
            </table>
          </div>}
          <div className="management-pagination supply-receipt-pagination">
            <span>Trang {shownReceiptPage}/{receiptPageCount} · Hiển thị {visibleReceipts.length}/{filteredReceipts.length} phiếu</span>
            <button type="button" className="outline" disabled={shownReceiptPage===1} onClick={()=>setReceiptPage(page=>Math.max(1,page-1))}>Trước</button>
            <button type="button" className="outline" disabled={shownReceiptPage>=receiptPageCount} onClick={()=>setReceiptPage(page=>Math.min(receiptPageCount,page+1))}>Sau</button>
          </div>
          {viewedReceipt&&<section className="supply-panel supply-receipt-detail supply-receipt-detail--redesign" aria-label={'Chi tiết phiếu '+viewedReceipt.number}>
            <header className="supply-receipt-detail__header">
              <div className="supply-receipt-detail__header-copy">
                <span className="supply-receipt-detail__eyebrow">HỒ SƠ NHẬP KHO</span>
                <h3><ClipboardList size={20}/> Phiếu nhập {viewedReceipt.number}</h3>
                <p>Thông tin ghi nhận, danh sách lô nguyên liệu và chứng từ đi kèm.</p>
              </div>
              <button type="button" className="outline" onClick={()=>setReceiptViewId(null)}>Đóng</button>
            </header>
            <div className="supply-receipt-detail__facts">
              <div><small>Thời điểm ghi nhận</small><strong>{new Date(viewedReceipt.postedAt).toLocaleString('vi-VN')}</strong></div>
              <div><small>Nhà cung cấp</small><strong>{viewedReceipt.supplier}</strong></div>
              <div><small>Giá trị phiếu</small><strong className="supply-receipt-detail__amount">{viewedReceipt.amount===null?'Không có dữ liệu':viewedReceipt.amount.toLocaleString('vi-VN')+' đ'}</strong></div>
              <div><small>Số dòng nguyên liệu</small><strong>{viewedReceipt.lineCount}</strong></div>
            </div>
            {viewedReceipt.voucher?<>
              <div className="supply-receipt-detail__section">
                <div className="supply-receipt-detail__section-title"><ShieldCheck size={17}/><h4>Thông tin giao nhận & kiểm nhận</h4></div>
                <div className="supply-receipt-detail__metadata">
                  <div><small>Người ghi sổ</small><strong>{viewedReceipt.voucher.postedByName}</strong></div>
                  <div><small>Người kiểm nhận</small><strong>{viewedReceipt.voucher.inspection.inspector}</strong></div>
                  <div><small>Người giao hàng</small><strong>{viewedReceipt.voucher.inspection.counterparty}</strong></div>
                  <div><small>Khu vực kiểm nhận</small><strong>{viewedReceipt.voucher.inspection.location}</strong></div>
                  <div><small>Giờ kiểm</small><strong>{viewedReceipt.voucher.inspection.actualTime}</strong></div>
                  <div><small>Số chứng từ</small><strong>{viewedReceipt.voucher.inspection.documentNumber||viewedReceipt.number}</strong></div>
                </div>
                <div className="supply-receipt-detail__remarks"><span>Ghi chú kiểm nhận</span><p>{viewedReceipt.voucher.inspection.remarks||'Không có ghi chú'}</p></div>
              </div>
              {!!viewedReceipt.voucher.receipt?.lines.length&&<div className="supply-receipt-detail__section">
                <div className="supply-receipt-detail__section-title"><Boxes size={17}/><h4>Danh sách lô nguyên liệu</h4><span>{viewedReceipt.voucher.receipt.lines.length} dòng</span></div>
                <div className="supply-table-scroll supply-receipt-detail__table-scroll"><table className="supply-table supply-receipt-detail__table">
                  <thead><tr><th>STT</th><th>Nguyên liệu</th><th>Mã lô hàng</th><th>Lượng thực nhập</th></tr></thead>
                  <tbody>{viewedReceipt.voucher.receipt.lines.map((line,i)=><tr key={i}>
                    <td>{i+1}</td><td><strong>{line.lot.ingredient.name}</strong></td><td><code title={line.lot.lotCode}>{line.lot.lotCode}</code></td><td className="supply-receipt-detail__quantity">{readableStockQuantity(Number(line.quantity),line.lot.ingredient.unit)}</td>
                  </tr>)}</tbody>
                </table></div>
              </div>}
              <div className="supply-receipt-detail__section supply-receipt-detail__proof">
                <div className="supply-receipt-detail__section-title"><FileText size={17}/><h4>Ảnh và giấy tờ minh chứng</h4><span>{viewedReceipt.voucher.evidences.length} tệp</span></div>
                <div className="stock-voucher-evidences supply-receipt-detail__files">{viewedReceipt.voucher.evidences.map(file=><button type="button" className="outline" key={file.id} onClick={()=>void(async()=>{
                  try{
                    const content=await downloadStockVoucherEvidence(activeId,viewedReceipt.voucher!.id,file.id)
                    const bytes=Uint8Array.from(atob(content.base64),c=>c.charCodeAt(0))
                    const url=URL.createObjectURL(new Blob([bytes],{type:content.mimeType}))
                    const link=document.createElement('a');link.href=url;link.download=content.filename;link.click()
                    setTimeout(()=>URL.revokeObjectURL(url),3000)
                  }catch(e){setError(e instanceof Error?e.message:'Không tải được chứng từ.')}
                })()}><FileText size={17}/><span><strong title={file.filename}>{file.filename}</strong><small>{file.category==='DELIVERY_NOTE'?'Phiếu giao hàng':file.category==='LOT_PHOTO'?'Ảnh lô hàng':file.category}</small></span><span className="supply-receipt-detail__download">Tải xuống</span></button>)}</div>
              </div>
            </>:<p className="muted">Phiếu được lập trước khi triển khai bộ chứng từ điện tử. Hệ thống không tự tạo hoặc giả lập ảnh, biên bản cho dữ liệu cũ.</p>}
          </section>}
        </>
      </section>}
      {section==='trace'&&<>
        <h3>Phiếu kho đã ghi sổ · Truy xuất biên bản và tệp minh chứng</h3>
        <div className="supply-table-scroll"><table className="supply-table"><thead><tr><th>Mã phiếu</th><th>Nghiệp vụ</th><th>Thời điểm</th><th>Minh chứng</th><th>Thao tác</th></tr></thead><tbody>
          {visibleTraceVouchers.map(v=><tr key={v.id}>
            <td><strong>{v.number}</strong></td><td>{v.kind==='RECEIPT'?'Nhập kho':v.kind==='RETURN'?'Nhập hoàn':'Xuất kho'}</td>
            <td>{new Date(v.postedAt).toLocaleString('vi-VN')}</td><td>{v.evidences.length} tệp</td>
            <td><button type="button" className="outline" onClick={()=>{setReturnOpen(false);setError('');setSelectedVoucher(v)}}>Xem phiếu</button></td>
          </tr>)}
          {!vouchers.data?.length&&<tr><td colSpan={5}>Chưa có phiếu theo quy trình chứng từ mới.</td></tr>}
        </tbody></table></div>
        {traceVouchers.length>0&&<nav className="supply-list-pagination" aria-label="Phân trang phiếu kho truy xuất">
          <span>Hiển thị <strong>{(currentTraceVoucherPage-1)*traceVoucherPageSize+1}–{Math.min(currentTraceVoucherPage*traceVoucherPageSize,traceVouchers.length)}</strong> / <strong>{traceVouchers.length}</strong> phiếu kho</span>
          <label>Số dòng/trang <select aria-label="Số phiếu kho mỗi trang" value={traceVoucherPageSize} onChange={e=>{setTraceVoucherPageSize(Number(e.target.value));setTraceVoucherPage(1)}}>
            <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
          </select></label>
          <div className="supply-list-pagination__controls">
            <button type="button" disabled={currentTraceVoucherPage<=1} onClick={()=>setTraceVoucherPage(p=>Math.max(1,p-1))}>Trước</button>
            <span>Trang {currentTraceVoucherPage}/{traceVoucherPageCount}</span>
            <button type="button" disabled={currentTraceVoucherPage>=traceVoucherPageCount} onClick={()=>setTraceVoucherPage(p=>Math.min(traceVoucherPageCount,p+1))}>Sau</button>
          </div>
        </nav>}
        {selectedVoucher&&<SupplyDialog
          title={selectedVoucher.number+' · '+(selectedVoucher.kind==='RECEIPT'?'Nhập kho':selectedVoucher.kind==='RETURN'?'Nhập hoàn':'Xuất kho')}
          eyebrow="QUẢN LÝ KHO · HỒ SƠ CHỨNG TỪ"
          description="Chi tiết phiếu đã ghi sổ, thông tin truy xuất và các tệp minh chứng."
          busy={busy}
          onClose={()=>{setSelectedVoucher(null);setReturnOpen(false);setError('')}}
        >
          <div className="supply-voucher-detail">
            <section className="supply-voucher-detail__section" aria-label="Thông tin chung">
              <h3>Thông tin phiếu</h3>
              <dl className="supply-voucher-detail__facts">
                <div><dt>Số phiếu</dt><dd>{selectedVoucher.number}</dd></div>
                <div><dt>Nghiệp vụ</dt><dd>{selectedVoucher.kind==='RECEIPT'?'Nhập kho':selectedVoucher.kind==='RETURN'?'Nhập hoàn':'Xuất kho'}</dd></div>
                <div><dt>Thời gian ghi sổ</dt><dd>{new Date(selectedVoucher.postedAt).toLocaleString('vi-VN')}</dd></div>
                <div><dt>Người ghi sổ</dt><dd>{selectedVoucher.postedByName||'Chưa ghi nhận'}</dd></div>
                {selectedVoucher.inspection.origin==='SUPERVISION_INTAKE' ? (<>
                  <div><dt>Nguồn chứng từ</dt><dd>Tự động từ Kiểm thực bước 1</dd></div>
                  <div><dt>Hồ sơ kiểm thực tham chiếu</dt><dd>{selectedVoucher.inspection.evidenceRef||'Kiểm thực bước 1'}</dd></div>
                  <div><dt>Ghi giảm tồn</dt><dd>Đã trừ khi kiểm nhận nguyên liệu, không trừ thêm tại Xuất bếp</dd></div>
                </>) : (<>
                <div><dt>Người kiểm tra</dt><dd>{selectedVoucher.inspection.inspector||'Chưa ghi nhận'}</dd></div>
                <div><dt>Người giao/nhận</dt><dd>{selectedVoucher.inspection.counterparty||'Chưa ghi nhận'}</dd></div>
                <div><dt>Vị trí</dt><dd>{selectedVoucher.inspection.location||'Chưa ghi nhận'}</dd></div>
                <div><dt>Thời điểm kiểm tra</dt><dd>{selectedVoucher.inspection.actualTime||'Chưa ghi nhận'}</dd></div>
                <div><dt>Chứng từ tham chiếu</dt><dd>{selectedVoucher.inspection.documentNumber||'Chưa ghi nhận'}</dd></div>
                </>)}
              </dl>
            </section>
            {selectedVoucher.receipt&&<section className="supply-voucher-detail__section">
              <h3>Thông tin nhập nguyên liệu</h3>
              <p className="supply-voucher-detail__subline"><strong>Nhà cung cấp:</strong> {selectedVoucher.receipt.supplier.name}</p>
              <div className="supply-voucher-detail__table-wrap"><table>
                <thead><tr><th>Mã lô</th><th>Nguyên liệu</th><th>Khối lượng thực nhập</th></tr></thead>
                <tbody>{selectedVoucher.receipt.lines.map((line,index)=><tr key={index}><td>{line.lot.lotCode}</td><td>{line.lot.ingredient.name}</td><td>{fmt(Number(line.quantity))} {line.lot.ingredient.unit}</td></tr>)}</tbody>
              </table></div>
            </section>}
            {(selectedVoucher.kind==='ISSUE'||selectedVoucher.kind==='RETURN')&&<section className="supply-voucher-detail__section">
              <h3>Trường nhận và nguyên liệu</h3>
              <dl className="supply-voucher-detail__facts">
                <div><dt>Trường nhận</dt><dd>{selectedVoucher.school?.name??selectedVoucher.schoolId??'Chưa ghi nhận'}</dd></div>
                <div><dt>Ngày sử dụng</dt><dd>{selectedVoucher.serviceDate?date(selectedVoucher.serviceDate):'Chưa ghi nhận'}</dd></div>
                <div><dt>Bữa sử dụng</dt><dd>{({BREAKFAST:'Bữa sáng',LUNCH:'Bữa trưa',DINNER:'Bữa tối',SNACK:'Bữa xế'} as Record<string,string>)[selectedVoucher.mealType??'']??selectedVoucher.mealType??'Chưa ghi nhận'}</dd></div>
                <div><dt>Nguyên liệu</dt><dd>{selectedVoucher.lot?.ingredient.name??'Chưa đối chiếu'}</dd></div>
                <div><dt>Mã lô</dt><dd>{selectedVoucher.lot?.lotCode??selectedVoucher.lotId??'Chưa ghi nhận'}</dd></div>
                <div><dt>Khối lượng</dt><dd>{selectedVoucher.quantity===null?'Chưa ghi nhận':fmt(Number(selectedVoucher.quantity))} {selectedVoucher.unit??''}</dd></div>
              </dl>
            </section>}
            <section className="supply-voucher-detail__section">
              <h3>Đối chiếu và ghi chú nghiệp vụ</h3>
              {selectedVoucher.kind==='ISSUE'&&requirements.data&&<div className="supply-voucher-detail__notice" role="status">
                <strong>Đối chiếu dự trù đang chọn</strong>
                <p>{selectedVoucher.schoolId!==requirements.data.schoolId?'Khác trường nhận.':
                  selectedVoucher.serviceDate?.slice(0,10)!==requirements.data.serviceDate?'Khác ngày sử dụng.':
                  selectedVoucher.mealType!==requirements.data.mealType?'Khác bữa sử dụng.':
                  !requirements.data.items.some(row=>row.ingredientId===selectedVoucher.lot?.ingredientId)?'Nguyên liệu này không nằm trong nhu cầu từ suất ăn đã chốt.':
                  'Đúng trường, ngày, bữa và nguyên liệu. Phiếu này phải được tính trong Đã xuất ròng (trừ các phiếu nhập hoàn liên quan).'}</p>
              </div>}
              {selectedVoucher.inspection.approvedPlan&&<div className="supply-voucher-detail__notice">
                <strong>Liên kết thực đơn đã công bố</strong>
                <p>Phiên bản thực đơn: {selectedVoucher.inspection.approvedPlan.revisionId}</p>
                <p>Mã nguyên liệu: {selectedVoucher.inspection.approvedPlan.ingredientId}</p>
                <p>{selectedVoucher.inspection.approvedPlan.dishVersionIds.length} phiên bản món liên quan. Dữ liệu được lưu cùng phiếu.</p>
              </div>}
              <div className="supply-voucher-detail__remarks"><strong>Ghi chú</strong><p>{selectedVoucher.inspection.remarks||'Không có ghi chú'}</p></div>
            </section>
            <section className="supply-voucher-detail__section">
              <h3>Minh chứng ({selectedVoucher.evidences.length} tệp)</h3>
              {selectedVoucher.evidences.length?<div className="supply-voucher-detail__evidence-list">
                {selectedVoucher.evidences.map(file=><div className="supply-voucher-detail__evidence" key={file.id}>
                  <div><strong>{file.filename}</strong><small>{file.category} · SHA-256: {file.sha256.slice(0,16)}…</small></div>
                  <button type="button" className="outline" onClick={()=>void (async()=>{
                    try{
                      setError('')
                      const content=await downloadStockVoucherEvidence(activeId,selectedVoucher.id,file.id)
                      const bytes=Uint8Array.from(atob(content.base64),c=>c.charCodeAt(0))
                      const url=URL.createObjectURL(new Blob([bytes],{type:content.mimeType}))
                      const link=document.createElement('a');link.href=url;link.download=content.filename;link.click()
                      setTimeout(()=>URL.revokeObjectURL(url),3000)
                    }catch(e){setError(e instanceof Error?e.message:'Không thể tải minh chứng.')}
                  })()}>Tải tệp</button>
                </div>)}
              </div>:<p className="muted">{selectedVoucher.inspection.origin==='SUPERVISION_INTAKE'?'Phiếu được tạo từ hồ sơ Kiểm thực bước 1. Mở Giám sát & an toàn để xem biên bản kiểm nhận nguyên liệu gốc.':'Chưa có tệp minh chứng được ghi nhận.'}</p>}
            </section>
            {selectedVoucher.kind==='ISSUE'&&canEdit&&<section className="supply-voucher-detail__section">
              <h3>Nghiệp vụ nhập hoàn</h3>
              {!returnOpen&&<button type="button" className="outline" onClick={()=>{setReturnOpen(true);setReturnVoucherNumber('');setReturnQuantity('');setReturnReason('');setReturnSafe(false);setReturnInspection(emptyInspection());setReturnEvidences([])}}>Lập phiếu nhập hoàn nguyên liệu dư</button>}
              {returnOpen&&<form className="stock-audit-return-form" onSubmit={submitReturn}>
                <h3>Nhập hoàn từ phiếu {selectedVoucher.number}</h3>
                <p className="muted">Chỉ hoàn nguyên liệu chưa sơ chế/chế biến, còn đủ điều kiện an toàn. Mỗi phiếu hoàn có chứng từ riêng; không sửa phiếu xuất gốc.</p>
                <div className="supply-form-grid">
                  <label>Số phiếu nhập hoàn (tự động)<input readOnly disabled value="Tự sinh khi ghi sổ"/></label>
                  <label>Khối lượng nhập hoàn ({selectedVoucher.unit}) *<input type="number" required min="0.001" step="any" max={selectedVoucher.quantity??undefined} value={returnQuantity} onChange={e=>setReturnQuantity(e.target.value)}/></label>
                </div>
                <label>Lý do nhập hoàn *<textarea required minLength={10} maxLength={500} value={returnReason} onChange={e=>setReturnReason(e.target.value)}/></label>
                <label className="stock-return-confirm"><input type="checkbox" required checked={returnSafe} onChange={e=>setReturnSafe(e.target.checked)}/> Tôi xác nhận hàng chưa sử dụng, đủ điều kiện bảo quản và có thể nhập hoàn.</label>
                <StockInspectionFields kind="RETURN" value={returnInspection} onChange={setReturnInspection}/>
                <StockEvidenceFields kind="RETURN" value={returnEvidences} onChange={setReturnEvidences}/>
                <div className="supply-form-actions"><button type="submit" className="primary" disabled={busy||!returnEvidences.some(x=>x.category==='RETURN_PHOTO')||!returnEvidences.some(x=>x.category==='SCALE_PHOTO')}>Ghi sổ nhập hoàn</button><button type="button" className="outline" disabled={busy} onClick={()=>setReturnOpen(false)}>Hủy nhập hoàn</button></div>
              </form>}
            </section>}
            {error&&<p role="alert" className="supply-voucher-detail__error">{error}</p>}
            <div className="supply-voucher-detail__footer"><button type="button" className="outline" disabled={busy} onClick={()=>{setSelectedVoucher(null);setReturnOpen(false);setError('')}}>Đóng chi tiết phiếu</button></div>
          </div>
        </SupplyDialog>}

        <h3>Truy xuất nguồn gốc và nhật ký nhập / xuất</h3>
        <p className="muted">Nhật ký hiển thị 200 sự kiện mới nhất; dấu “—” nghĩa là dữ liệu lịch sử chưa có số dư tại thời điểm ghi. Phiếu xuất tự động không ghi giảm tồn lần hai.</p>
        <label>Tìm mã lô hoặc nguyên liệu <input value={movementSearch} onChange={e=>{setMovementSearch(e.target.value);setMovementPage(1)}} placeholder="Mã lô / nguyên liệu / diễn giải"/></label>
        {movements.data?.length===0&&<p className="muted">Chưa có nhật ký.</p>}
        <div className="supply-table-scroll supply-audit-scroll"><table className="supply-table supply-table--events"><thead><tr><th>Thời điểm</th><th>Nguyên liệu</th><th>Mã lô</th><th>Nghiệp vụ</th><th>Thay đổi</th><th>Tồn trước</th><th>Tồn sau</th><th>Người thao tác</th><th>Số phiếu</th><th>Diễn giải</th></tr></thead><tbody>
        {visibleMovements.map(item=>{
          const occurredAt=new Date(item.occurredAt)
          const movement=readableAuditAmount(item.metadata,item.lot.unit)
          const kind=movementMeta(item.metadata).kind
          const isIntake=kind==='SUPERVISION_INTAKE'
          const description=movementDescription(item)
          const voucher=auditText(movementMeta(item.metadata).voucherNumber??movementMeta(item.metadata).receiptNumber??movementMeta(item.metadata).number)
          return <tr key={item.id}>
            <td className="supply-audit-time">
              <strong>{occurredAt.toLocaleTimeString('vi-VN',{hour:'2-digit',minute:'2-digit',second:'2-digit',hour12:false})}</strong>
              <small>{occurredAt.toLocaleDateString('vi-VN')}</small>
            </td>
            <td className="supply-audit-material"><strong>{item.lot.ingredient.name}</strong></td>
            <td><span className="supply-audit-code" title={item.lot.lotCode}>{item.lot.lotCode}</span></td>
            <td><span className={'supply-audit-kind '+(isIntake?'is-intake':item.eventType==='RECEIVED'?'is-receipt':item.eventType==='ISSUED'?'is-issue':'')}>{isIntake?<><strong>Ghi giảm tồn</strong><small>{movementMeta(item.metadata).action==='DISPATCH_STOCK_VOUCHER_POSTED'?'Xuất bếp · Phiếu xuất kho':'Kiểm thực bước 1'}</small></>:traceEventLabel(item)}</span></td>
            <td className={'supply-audit-amount '+(movement.startsWith('-')?'is-minus':movement.startsWith('+')?'is-plus':'')}>{movement}</td>
            <td className="supply-audit-amount">{readableAuditAmount(item.metadata,item.lot.unit,'beforeQty')}</td>
            <td className="supply-audit-amount is-after">{readableAuditAmount(item.metadata,item.lot.unit,'afterQty')}</td>
            <td className="supply-audit-actor">{item.actorName}</td>
            <td><span className="supply-audit-voucher" title={voucher==='—'?'Chưa có số phiếu':voucher}>{voucher}</span></td>
            <td className="supply-audit-description" title={description}>{isIntake
              ?description.split(' · ').map((part,index)=><span key={index} className={index===0?'supply-audit-description__main':'supply-audit-description__detail'}>{part}</span>)
              :<span className="supply-audit-description__main">{description}</span>}</td>
          </tr>
        })}
        </tbody></table></div>
        {matchedMovements.length===0&&!!movementSearch.trim()&&<p className="muted" role="status">Không tìm thấy nhật ký phù hợp với từ khóa.</p>}
        {matchedMovements.length>0&&<nav className="supply-list-pagination" aria-label="Phân trang nhật ký truy xuất nguồn gốc">
          <span>Hiển thị <strong>{(currentMovementPage-1)*movementPageSize+1}–{Math.min(currentMovementPage*movementPageSize,matchedMovements.length)}</strong> / <strong>{matchedMovements.length}</strong> nhật ký</span>
          <label>Số dòng/trang <select aria-label="Số nhật ký mỗi trang" value={movementPageSize} onChange={e=>{setMovementPageSize(Number(e.target.value));setMovementPage(1)}}>
            <option value={10}>10</option><option value={20}>20</option><option value={50}>50</option>
          </select></label>
          <div className="supply-list-pagination__controls">
            <button type="button" disabled={currentMovementPage<=1} onClick={()=>setMovementPage(p=>Math.max(1,p-1))}>Trước</button>
            <span>Trang {currentMovementPage}/{movementPageCount}</span>
            <button type="button" disabled={currentMovementPage>=movementPageCount} onClick={()=>setMovementPage(p=>Math.min(movementPageCount,p+1))}>Sau</button>
          </div>
        </nav>}
      </>}
      {section==='transfers'&&<div className="supply-panel supply-transfer-section">
        <h3>Chuyển vị trí bảo quản nội bộ</h3>
        <p className="muted">Chỉ thay đổi vị trí bảo quản của nguyên lô trong cùng bếp và lưu nhật ký; không phải chuyển hàng giữa hai bếp.</p>
        {canEdit&&<label>Chọn lô hàng <select value={moveLot?.id??''} onChange={e=>{const lot=lots.data?.find(row=>row.id===e.target.value)??null;setMoveLot(lot);setNewLocation(lot?.storageLocation??'');setMoveReason('');setError('')}}><option value="">Chọn lô cần chuyển</option>{lots.data?.filter(row=>row.status!=='DEPLETED').map(row=><option key={row.id} value={row.id}>{row.lotCode} · {row.ingredient.name}</option>)}</select></label>}

      </div>}

      {section==='lots'&&<section className="card supply-panel">
        <h3>Phiếu xử lý nguyên liệu quá hạn</h3>
        <p className="muted">Phiếu nháp không làm giảm tồn. Chỉ xác nhận khi xử lý thực tế đã hoàn tất và có chứng từ đối chiếu.</p>
        {disposals.isLoading&&<p>Đang tải phiếu xử lý…</p>}
        {disposals.isError&&<p role="alert">Không tải được danh sách phiếu xử lý.</p>}
        <div className="supply-table-scroll"><table className="supply-table"><thead><tr><th>Số phiếu</th><th>Lô</th><th>Số lượng</th><th>Trạng thái</th><th>Thao tác</th></tr></thead><tbody>
          {(disposals.data??[]).map(item=><tr key={item.id}>
            <td><strong>{item.number}</strong><small style={{display:'block'}}>{item.lot.ingredient.name}</small>
              <details style={{marginTop:6}}><summary style={{cursor:'pointer'}}>Xem hồ sơ xử lý</summary>
                <p><strong>Lý do:</strong> {item.reason}</p>
                <p><strong>Phương án:</strong> {item.method}</p>
                <p><strong>Chứng từ tham chiếu:</strong> {item.evidenceReference}</p>
                <div className="supply-disposal-documents">
                  <strong>Tệp đính kèm ({item.attachments?.length??0})</strong>
                  {(item.attachments??[]).map(file=><div key={file.id} className="supply-disposal-document">
                    <button type="button" className="text-button" onClick={()=>void downloadInventoryDisposalEvidence(activeId,item.id,file).catch(err=>setError(err instanceof Error?err.message:'Không tải được chứng từ.'))}>{file.name} ({(file.size/1024).toFixed(0)} KB)</button>
                    {canEdit&&item.status==='DRAFT'&&<button type="button" className="outline" disabled={busy} onClick={()=>removeExistingDisposalEvidence(item.id,file.id)}>Xóa</button>}
                  </div>)}
                  {canEdit&&item.status==='DRAFT'&&<label className="supply-disposal-file-label">Bổ sung biên bản / ảnh
                    <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" multiple disabled={busy} onChange={e=>{addExistingDisposalEvidence(item.id,e.target.files);e.target.value=''}}/>
                  </label>}
                  {!(item.attachments??[]).length&&<small>Chưa có tệp chứng từ. Cần đính kèm trước khi hoàn tất.</small>}
                </div>
                <p><strong>Người phụ trách:</strong> {item.handlerName}</p>
                <p><strong>Ghi nhận:</strong> {date(item.createdAt)}{item.completedAt?' · Hoàn tất '+date(item.completedAt):''}</p>
              </details></td>
            <td>{item.lot.lotCode}</td><td>{fmt(item.quantity)} {item.unit}</td>
            <td>{item.status==='DRAFT'?'Chờ hoàn tất xử lý':'Đã xử lý · ghi giảm tồn'}</td>
            <td>{canEdit&&item.status==='DRAFT'&&<button type="button" className="outline" disabled={busy||!(item.attachments?.length)} title={!(item.attachments?.length)?'Vui lòng đính kèm chứng từ trước khi hoàn tất':undefined} onClick={()=>postDisposal(item.id,item.number)}>Xác nhận đã xử lý</button>}</td>
          </tr>)}
        </tbody></table></div>
        {!disposals.isLoading&&!disposals.data?.length&&<p className="muted">Chưa có phiếu xử lý nào.</p>}
      </section>}
      {disposalLot&&canEdit&&<SupplyDialog
        title={`Lập phiếu xử lý · ${disposalLot.lotCode}`}
        eyebrow="QUẢN LÝ KHO · XỬ LÝ NGUYÊN LIỆU"
        description="Lập hồ sơ xử lý lô quá hạn và lưu biên bản, hình ảnh đối chiếu."
        busy={busy}
        onClose={()=>{setDisposalLot(null);setDisposalFiles([]);setError('')}}
      >
        <form onSubmit={submitDisposal} className="supply-disposal-modal-form">
        <div className="supply-disposal-modal-summary"><ShieldCheck size={20}/><p>Tồn thực tế: <strong>{readableStockQuantity(disposalLot.remainingQty,disposalLot.unit)}</strong> · Đơn vị lưu kho: {disposalLot.unit}. Lô phải được cách ly trước khi xử lý.</p></div>
        
        <div className="supply-disposal-modal-grid"><label>Số phiếu xử lý (tự động)<input readOnly disabled value="Tự sinh khi lập phiếu"/></label>
        <label>Số lượng xử lý ({disposalLot.unit}) *<input required type="number" min="0.001" step="0.001" max={disposalLot.remainingQty} value={disposalForm.quantity||''} onChange={e=>setDisposalForm({...disposalForm,quantity:Number(e.target.value)})}/></label>
        </div><label>Lý do xử lý *<textarea required minLength={10} maxLength={600} value={disposalForm.reason} onChange={e=>setDisposalForm({...disposalForm,reason:e.target.value})}/></label>
        <label>Phương án xử lý thực tế *<textarea required minLength={8} maxLength={400} value={disposalForm.method} onChange={e=>setDisposalForm({...disposalForm,method:e.target.value})} placeholder="Ví dụ: Tiêu hủy theo quy trình nội bộ"/></label>
        <label>Biên bản hoặc chứng từ tham chiếu *<input required minLength={3} maxLength={240} value={disposalForm.evidenceReference} onChange={e=>setDisposalForm({...disposalForm,evidenceReference:e.target.value})}/></label>
        <label>Người phụ trách *<input required minLength={2} maxLength={120} value={disposalForm.handlerName} onChange={e=>setDisposalForm({...disposalForm,handlerName:e.target.value})}/></label>
        <label className="supply-disposal-file-label supply-disposal-modal-attachments">Đính kèm biên bản, chứng từ hoặc ảnh thực tế (PDF/JPG/PNG/WEBP, tối đa 8 MB/tệp, 8 tệp/phiếu)
          <input type="file" accept=".pdf,.jpg,.jpeg,.png,.webp,application/pdf,image/jpeg,image/png,image/webp" multiple onChange={e=>{
            const selected=Array.from(e.target.files??[])
            if(selected.length>8||selected.some(file=>!['application/pdf','image/jpeg','image/png','image/webp'].includes(file.type)||!file.size||file.size>8*1024*1024)){
              setError('Chọn tối đa 8 tệp PDF/JPG/PNG/WEBP, mỗi tệp không quá 8 MB.');setDisposalFiles([])
            }else{setError('');setDisposalFiles(selected)}
          }}/>
        </label>
        {!!disposalFiles.length&&<p className="muted">Đã chọn: {disposalFiles.map(file=>file.name).join(', ')}</p>}
        <div className="supply-disposal-modal-footer"><button className="outline" type="button" disabled={busy} onClick={()=>{setDisposalLot(null);setDisposalFiles([]);setError('')}}>Hủy</button><button className="primary" type="submit" disabled={busy}>{busy?'Đang lưu…':'Lưu phiếu nháp'}</button></div>
      </form>
      </SupplyDialog>}
      {moveLot&&canEdit&&<SupplyDialog title={`Chuyển vị trí · ${moveLot.lotCode}`} eyebrow="QUẢN LÝ KHO · CHUYỂN VỊ TRÍ" description="Chuyển vị trí bảo quản trong cùng bếp; hệ thống lưu lịch sử thay đổi." busy={busy} onClose={()=>{setMoveLot(null);setMoveReason('')}}>
        <form className="supply-modal-short-form" onSubmit={confirmMove}>
          <p><strong>{moveLot.ingredient.name}</strong> · Vị trí hiện tại: {moveLot.storageLocation||'Chưa cập nhật'}</p>
          <label>Vị trí mới *<input required maxLength={120} value={newLocation} onChange={e=>setNewLocation(e.target.value)}/></label>
          <label>Lý do / chứng từ *<input required maxLength={500} value={moveReason} onChange={e=>setMoveReason(e.target.value)}/></label>
          {error&&<p role="alert" className="error">{error}</p>}
          <div className="supply-form-actions"><button type="button" className="outline" disabled={busy} onClick={()=>{setMoveLot(null);setMoveReason('')}}>Hủy</button><button className="primary" type="submit" disabled={busy}>Xác nhận chuyển vị trí</button></div>
        </form>
      </SupplyDialog>}
      {statusLot&&canEdit&&<SupplyDialog title={`${statusLot.status==='QUARANTINED'?'Mở cách ly':'Cách ly'} · ${statusLot.lotCode}`} eyebrow="QUẢN LÝ KHO · TRẠNG THÁI LÔ" description="Ghi nhận lý do và căn cứ thay đổi trạng thái lô nguyên liệu." busy={busy} onClose={()=>{setStatusLot(null);setStatusReason('')}}>
        <form onSubmit={confirmStatus} className="supply-modal-short-form supply-status-form">
          <label>Lý do và căn cứ *<input required autoFocus maxLength={500} value={statusReason} onChange={e=>setStatusReason(e.target.value)}/></label>
          {error&&<p role="alert" className="error">{error}</p>}
          <div className="supply-form-actions"><button type="button" className="outline" disabled={busy} onClick={()=>{setStatusLot(null);setStatusReason('')}}>Hủy</button><button type="submit" className="primary" disabled={busy}>Lưu trạng thái</button></div>
        </form>
      </SupplyDialog>}
    </>}
  </section>
}
