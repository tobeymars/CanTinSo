import { useEffect, useMemo, useState } from 'react'
import type { FormEvent } from 'react'
import { CheckCircle2, ClipboardCheck, Clock3, FileClock, Pencil, Search, ShieldAlert, ShieldCheck, X } from 'lucide-react'
import { useQuery, useQueryClient } from '@tanstack/react-query'
import { Link } from 'react-router-dom'
import { isServerSupervisionScope, readServerSupervision, readSupervisionContext, writeServerSupervision } from './lib/supervisionApi'
import type { School } from './lib/data'
import type { ViewRole } from './lib/store'
import {
  CHECK_DEFINITIONS,
  SUPERVISION_STATUS_EVENT,
  SUPERVISION_STATUS_STORAGE_KEY,
  canConfirmSupervision,
  canReportSupervision,
  readSupervisionStatuses,
  supervisionEvidenceCatalog,
  updateSupervisionStatus,
} from './lib/supervisionStatus'
import type { CheckAction, CheckId, CheckStatus, SupervisionMealType, SupervisionScope } from './lib/supervisionStatus'
import type { IngredientReceiptLine } from './lib/supervisionStatus'
import { supervisionIngredientCatalog } from './lib/inventory'
import Select from './components/ui/Select'
import { convertReceiptQuantity, formatReceiptQuantity, receiptUnitOptions, preferredReceiptUnit } from './lib/supervisionUnits'
import { InspectionEditor, InspectionReadout, newInspectionDraft } from './SupervisionInspectionForm'
import SupervisionSampleLifecycle from './SupervisionSampleLifecycle'
import type { InspectionDraft, InspectionKind } from './SupervisionInspectionForm'
import { supervisionDateKind } from './SupervisionDateNotice'
import { getStoredUser } from './lib/authApi'
import { autoAllocateMealLots } from './lib/autoAllocateMealLots'

const labels: Record<CheckStatus, string> = {
  not_reported: 'Chưa cập nhật', reported: 'Chờ BGH xác nhận',
  revision_requested: 'Cần bổ sung', confirmed: 'Đã xác nhận (DEMO)',
}
const formatTimestamp = (value: string) => new Date(value).toLocaleString('vi-VN', { hour: '2-digit', minute: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric' })
const actionLabels: Record<CheckAction | 'reopen', string> = {
  report: 'Bếp ghi nhận', confirm: 'BGH xác nhận (quy trình cũ)', request_revision: 'Yêu cầu bổ sung (quy trình cũ)', reopen:'Mở điều chỉnh',
}

const formatDate = (value: string) => new Date(`${value}T12:00:00`).toLocaleDateString('vi-VN')
const formatDemandAmount=(amount:number,unit:string)=>{
  const normalized=unit.trim().toLocaleLowerCase('vi')
  if(normalized==='g' && Math.abs(amount)>=1000)
    return formatReceiptQuantity(amount/1000)+' kg'
  if(normalized==='ml' && Math.abs(amount)>=1000)
    return formatReceiptQuantity(amount/1000)+' lít'
  return formatReceiptQuantity(amount)+' '+unit
}


function IngredientReceiptDetails({ lines, serviceDate }: { lines: readonly IngredientReceiptLine[]; serviceDate: string }) {
  return <div className="supervision-ingredient-snapshots" aria-label="Nguyên liệu đã ghi nhận">
    {lines.map(line => {
      const expiredAtService = line.expiresAt < serviceDate
      return <article key={line.itemId}>
        <div className="supervision-ingredient-title">
          <span><strong>{line.ingredientName}</strong><small>Lô {line.lotCode}</small></span>
          <b>{(line.displayQuantity ?? line.quantity).toLocaleString('vi-VN')} {line.displayUnit ?? line.unit}{line.displayUnit && line.displayUnit !== line.unit ? ` (quy đổi: ${formatReceiptQuantity(line.quantity)} ${line.unit})` : ''}</b>
        </div>
        <dl>
          <div><dt>Nhà cung cấp</dt><dd>{line.supplierName}</dd></div>
          <div><dt>Người cấp / liên hệ</dt><dd>{line.supplierContact}</dd></div>
          <div><dt>Hạn sử dụng</dt><dd>{formatDate(line.expiresAt)} <em className={expiredAtService ? 'expired' : ''}>{expiredAtService ? 'Quá hạn tại ngày bữa ăn' : 'Còn hạn tại ngày bữa ăn'}</em></dd></div>
          {line.documentsStatus&&<div><dt>Chứng từ</dt><dd>{line.documentsStatus==='pass'?'Đạt':'Không đạt'}</dd></div>}
          {line.sensoryStatus&&<div><dt>Cảm quan</dt><dd>{line.sensoryStatus==='pass'?'Đạt':'Không đạt'}</dd></div>}
          {line.storageCondition&&<div><dt>Bảo quản</dt><dd>{line.storageCondition}</dd></div>}
          {line.handling&&<div><dt>Xử lý / ghi chú</dt><dd>{line.handling}</dd></div>}
        </dl>
      </article>
    })}
  </div>
}

type Editing = { id: CheckId; action: CheckAction | 'reopen' }
type IngredientDraftRow = { id: string; itemId: string; quantity: string; unit: string; documentsStatus: string; sensoryStatus: string; storageCondition: string; handling: string }
const createIngredientRow = (itemId = '', quantity = '', unit = '', documentsStatus = '', sensoryStatus = '', storageCondition = '', handling = ''): IngredientDraftRow => ({ id: crypto.randomUUID(), itemId, quantity, unit, documentsStatus, sensoryStatus, storageCondition, handling })
export default function SupervisionStatusPanel({ school, date, mealType, role }: {
  school: School
  date: string
  mealType: SupervisionMealType
  role: ViewRole
}) {
  const scope: SupervisionScope = { schoolId: school.id, serviceDate: date, mealType }
  const serverMode = isServerSupervisionScope(scope)
  const serverQuery = useQuery({queryKey:['supervision-server',scope.schoolId,scope.serviceDate,scope.mealType],queryFn:()=>readServerSupervision(scope),enabled:serverMode})
  const contextQuery = useQuery({queryKey:['supervision-context',scope.schoolId,scope.serviceDate,scope.mealType],queryFn:()=>readSupervisionContext(scope),enabled:serverMode})
  const [revision, setRevision] = useState(0)
  const [editing, setEditing] = useState<Editing | null>(null)
  const [note, setNote] = useState('')
  const [lateReason,setLateReason] = useState('')
  // Internal inspection record ID; not an external certificate/sample number.
  // Create once when the dialog opens so saving/retrying preserves the preview.
  const makeInspectionCode=(kind:CheckId)=>{
    const tag:Record<string,string>={
      ingredient_receipt:'KT1',processing:'KT2',before_serving:'KT3',food_sample:'LM',
    }
    const datePart=date.replaceAll('-','')
    const suffix=crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase()
    return 'CTS-'+(tag[kind]??'GS')+'-'+datePart+'-'+suffix
  }
  const [evidenceRef, setEvidenceRef] = useState('')
  const [ingredientRows, setIngredientRows] = useState<IngredientDraftRow[]>([])
  const [lotSearch,setLotSearch]=useState('')
  const [showAllLots,setShowAllLots]=useState(false)
  const [allocationNotice,setAllocationNotice]=useState('')
  const [lotPage,setLotPage]=useState(1)
  const [intakeStorage,setIntakeStorage]=useState('')
  const [intakeHandling,setIntakeHandling]=useState('')
  const [expandedLotId,setExpandedLotId]=useState<string|null>(null)
  const [inspectionDraft,setInspectionDraft] = useState<InspectionDraft | null>(null)
  const [skipSample,setSkipSample] = useState(false)
  const [skipReason,setSkipReason] = useState('')
  const [error, setError] = useState('')
  const [message, setMessage] = useState('')
  const [showHistory, setShowHistory] = useState(false)
  const queryClient = useQueryClient()
  useEffect(() => {
    const update = () => setRevision(value => value + 1)
    const onStorage = (event: StorageEvent) => {
      if (!event.key || event.key === SUPERVISION_STATUS_STORAGE_KEY) update()
    }
    window.addEventListener(SUPERVISION_STATUS_EVENT, update)
    window.addEventListener('storage', onStorage)
    return () => {
      window.removeEventListener(SUPERVISION_STATUS_EVENT, update)
      window.removeEventListener('storage', onStorage)
    }
  }, [])
  // Recalculate after writes in this tab and cross-tab storage changes.
  void revision
  const statusLabel = (status: CheckStatus) => serverMode ? status === 'confirmed' ? 'Bếp đã ghi nhận' : status === 'reported' ? 'Có vấn đề cần xử lý' : status === 'revision_requested' ? 'Đang điều chỉnh' : 'Chưa cập nhật' : labels[status]
  const checks = serverMode ? CHECK_DEFINITIONS.map(def => {const record=serverQuery.data?.checks[def.id];return {id:def.id,status:(record?.status ?? 'not_reported') as CheckStatus,history:(record?.history ?? []).map((event: any) => ({ id: String(event.id), action: event.action === 'request_revision' ? 'request_revision' : event.action, actorLabel: serverQuery.data?.actors?.[event.actorId] ?? (event.actorRole === 'SCHOOL_ADMIN' ? 'Ban Giám hiệu' : 'Bếp'), recordedAt: event.at, note: [event.note, event.lateReason ? 'Lý do ghi muộn: '+event.lateReason : ''].filter(Boolean).join(' · '), evidenceRef: event.evidenceRef ?? '', ingredientReceipts: Array.isArray(event.ingredientReceipts) ? event.ingredientReceipts : [], inspection:event.inspection })) as ReturnType<typeof readSupervisionStatuses>[number]['history']}}) : readSupervisionStatuses(scope)
  const demoIngredientCatalog = useMemo(() => supervisionIngredientCatalog(school.id), [school.id])
  const ingredientCatalog = serverMode ? (contextQuery.data?.lots ?? []).map(lot=>({
    itemId:lot.itemId,ingredientId:lot.ingredientId, ingredientName:lot.ingredientName,lotCode:lot.lotCode,
    supplierName:lot.supplierName,supplierContact:lot.supplierContact,supplierId:'',
    expiresAt:lot.expiresAt ?? '9999-12-31',unit:lot.unit,quantityAvailable:lot.quantityAvailable,
  })) : demoIngredientCatalog
  const neededIds = new Set(contextQuery.data?.ingredientDemand?.items.map(item=>item.ingredientId)??[])
  const filteredIngredientCatalog = ingredientCatalog.filter(lot => {
    if(serverMode&&!showAllLots&&neededIds.size>0&&!neededIds.has('ingredientId' in lot ? String(lot.ingredientId) : ''))return false
    const query=lotSearch.trim().toLocaleLowerCase('vi')
    return !query || [lot.ingredientName,lot.lotCode,lot.supplierName].some(value=>String(value??'').toLocaleLowerCase('vi').includes(query))
  })
  const lotPageSize=20
  const lotTotalPages=Math.max(1,Math.ceil(filteredIngredientCatalog.length/lotPageSize))
  const currentLotPage=Math.min(lotPage,lotTotalPages)
  const pagedIngredientCatalog=filteredIngredientCatalog.slice((currentLotPage-1)*lotPageSize,currentLotPage*lotPageSize)
  const evidenceOptions = editing && !serverMode ? supervisionEvidenceCatalog(scope, editing.id) : []
  const dateKind=serverMode?supervisionDateKind(date):'today'
  const dateLocked=dateKind==='future'
  const approvedMeal=false // Phiên bản cũ có BGH duyệt; dữ liệu bếp không còn bị khóa bởi phê duyệt này.
  const isSchoolReceiver = serverMode && role === 'school_kitchen' && !getStoredUser()?.kitchenId
  const canReport = (serverMode ? (role === 'central_kitchen' || role === 'school_kitchen') && !isSchoolReceiver : canReportSupervision(role, school.mode)) && !dateLocked && !approvedMeal
  const canConfirm = !serverMode && canConfirmSupervision(role) && !dateLocked
  const confirmedCount = checks.filter(item => item.status === 'confirmed').length
  const pendingCount = checks.filter(item => item.status === 'reported').length
  const mealLabel = mealType === 'BREAKFAST' ? 'bữa sáng' : mealType === 'LUNCH' ? 'bữa trưa' : 'bữa xế'
  const selected = editing && CHECK_DEFINITIONS.find(item => item.id === editing.id)
  const start = (id: CheckId, action: CheckAction | 'reopen') => {
    if(serverMode && id==='ingredient_receipt' && action==='report')
      void contextQuery.refetch()
    setEditing({ id, action })
    setError('')
    setNote('')
    setLateReason('')
    setEvidenceRef(serverMode && action==='report' ? makeInspectionCode(id) : '')
    setLotSearch('')
    setLotPage(1)
    setShowAllLots(false)
    setAllocationNotice('')
    setIntakeStorage('');setIntakeHandling('');setExpandedLotId(null)
    const previousIngredients = checks.find(item => item.id === id)?.history.filter(item => item.action === 'report').at(-1)?.ingredientReceipts
    const inspectionKind=['processing','before_serving','food_sample'].includes(id) ? id as InspectionKind : null
    const previousInspection=serverQuery.data?.checks[id]?.inspection
    setSkipSample(!!(action==='report' && id==='food_sample' && (previousInspection as {notApplicable?:boolean}|undefined)?.notApplicable))
    setSkipReason(typeof (previousInspection as {reason?:string}|undefined)?.reason==='string'?(previousInspection as {reason:string}).reason:'')
    setInspectionDraft(inspectionKind && action==='report' && contextQuery.data?.menu
      ? newInspectionDraft(contextQuery.data.menu,previousInspection,date) : null)
    setIngredientRows(id === 'ingredient_receipt' && action === 'report'
      ? Array.isArray(previousIngredients) && previousIngredients.length > 0
        ? previousIngredients.map(item => createIngredientRow(item.itemId, String(item.displayQuantity ?? item.quantity), item.displayUnit ?? item.unit, item.documentsStatus ?? '', item.sensoryStatus ?? '', item.storageCondition ?? '', item.handling ?? ''))
        : []
      : [])
  }
  const suggestMealLots = () => {
    const demand=contextQuery.data?.ingredientDemand
    if(!serverMode||!demand?.ready||!demand.items.length){
      setAllocationNotice('Chưa có nhu cầu đã chốt hoặc tồn kho chưa đủ. Hãy kiểm tra thực đơn, số suất và công thức trước.')
      return
    }
    const today=new Intl.DateTimeFormat('sv-SE',{timeZone:'Asia/Ho_Chi_Minh',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date())
    const result=autoAllocateMealLots(demand.items,contextQuery.data?.lots??[],date,today)
    if(result.issues.length||!result.rows.length){
      setAllocationNotice(result.issues.join(' ')||'Chưa có lô nguyên liệu phù hợp để gợi ý.')
      return
    }
    if(ingredientRows.length&&!window.confirm('Thay danh sách lô đang chọn bằng gợi ý FEFO? Các đánh giá chưa lưu sẽ bị thay thế.'))return
    setIngredientRows(result.rows.map(row=>createIngredientRow(row.itemId,String(Number(row.quantity.toFixed(6))),row.unit)))
    setLotSearch('')
    setLotPage(1)
    setAllocationNotice('Đã gợi ý '+result.rows.length+' lô theo hạn sử dụng sớm nhất (FEFO). Hãy kiểm tra số lượng thực tế, chứng từ và cảm quan trước khi lưu. Chưa trừ kho.')
  }
  const hasFailedIngredientRows=editing?.id==='ingredient_receipt'&&editing.action==='report'&&ingredientRows.some(row=>row.itemId&&(row.documentsStatus==='fail'||row.sensoryStatus==='fail'))
  const submit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault()
    if (!editing) return
    try {
      if (serverMode && (serverQuery.isLoading || contextQuery.isLoading)) throw Error('Dữ liệu giám sát chưa tải xong.')
      if (serverMode && (serverQuery.isError || contextQuery.isError)) throw Error('Không tải được dữ liệu trường và kho thực tế.')
      if(serverMode && editing.id==='ingredient_receipt' && editing.action==='report' &&
        contextQuery.data?.ingredientDemand?.ready!==true && !hasFailedIngredientRows)
        throw Error('Nguyên liệu chưa đủ theo thực đơn hoặc công thức chưa hoàn chỉnh. Có thể lưu hồ sơ có lô Không đạt để ghi nhận bất thường; không được xác nhận đạt hoặc xuất bếp.')
      if(editing.id==='ingredient_receipt' && editing.action==='report' && ingredientRows.filter(row=>row.itemId).length===0)
        throw Error('Hãy chọn ít nhất một lô nguyên liệu để kiểm nhận.')
      if(serverMode && editing.id==='ingredient_receipt' && editing.action==='report'){
        const incomplete=ingredientRows.find(row=>row.itemId&&(!row.storageCondition.trim()||!row.handling.trim()||!row.documentsStatus||!row.sensoryStatus))
        if(incomplete)throw Error('Cần điền đầy đủ điều kiện bảo quản, ghi chú và đánh giá chứng từ/cảm quan cho tất cả lô đã chọn.')
      }
      const ingredientReceipts = editing.id === 'ingredient_receipt' && editing.action === 'report'
        ? ingredientRows.filter(row => row.itemId).map(row => {
            const ingredient = ingredientCatalog.find(item => item.itemId === row.itemId)
            const unit = row.unit || ingredient?.unit || ''
            const quantity = Number(row.quantity)
            if (!ingredient || !receiptUnitOptions(ingredient.unit).includes(unit)) throw Error('Đơn vị nhận nguyên liệu không phù hợp với lô đã chọn.')
            const baseQuantity = convertReceiptQuantity(quantity, unit, ingredient.unit)
            if (baseQuantity === null || baseQuantity <= 0 || (serverMode && baseQuantity > (contextQuery.data?.lots.find(lot => lot.itemId === ingredient.itemId)?.quantityAvailable ?? 0) + 0.000000001)) throw Error('Số lượng nguyên liệu vượt tồn khả dụng hoặc không hợp lệ.')
            return serverMode ? { itemId: row.itemId, quantity, unit, documentsStatus:row.documentsStatus, sensoryStatus:row.sensoryStatus, storageCondition:row.storageCondition, handling:row.handling } : { itemId: row.itemId, quantity: baseQuantity }
          })
        : undefined
      if (serverMode) {
        const hasStructuredInspection=editing.action==='report' && ['processing','before_serving','food_sample'].includes(editing.id)
        if(hasStructuredInspection && (!inspectionDraft || !contextQuery.data?.menu?.dishes.length))throw Error('Chưa có thực đơn được duyệt và biểu mẫu chi tiết để kiểm thực.')
        const inspection=hasStructuredInspection?(editing.id==='food_sample' && skipSample
          ? {kind:'food_sample',notApplicable:true,reason:skipReason}
          : {...inspectionDraft!,dishes:inspectionDraft!.dishes.map(line=>({...line,servings:Number(line.servings),amount:Number(line.amount),temperature:Number(line.temperature)}))}):undefined
        await writeServerSupervision(scope,{action:editing.action==='report'?'check_report':editing.action==='confirm'?'check_confirm':editing.action==='reopen'?'check_reopen':'check_revision',itemId:editing.id,note,lateReason,evidenceRef,ingredientReceipts,inspection})
        await queryClient.invalidateQueries({queryKey:['supervision-server',scope.schoolId,scope.serviceDate,scope.mealType]})
        await queryClient.invalidateQueries({queryKey:['supervision-context',scope.schoolId,scope.serviceDate,scope.mealType]})
        await queryClient.invalidateQueries({queryKey:['supply-lots']})
      } else updateSupervisionStatus({ scope, id: editing.id, action: editing.action as CheckAction, role, schoolMode: school.mode, note, evidenceRef, ingredientReceipts })
      setEditing(null)
      setError('')
      setMessage(serverMode ? (hasFailedIngredientRows ? 'Đã lưu hồ sơ kiểm thực có lô Không đạt. Bữa ăn chưa được xác nhận đủ điều kiện, không thể Xuất bếp. Hãy xử lý/cách ly lô, bổ sung nguyên liệu đạt và mở điều chỉnh để kiểm thực lại.' : 'Đã lưu trạng thái giám sát cho ' + mealLabel + '.') : 'Đã cập nhật trạng thái DEMO cho ' + mealLabel + '. Chưa phải kết quả kiểm tra ATTP chính thức.')
      void queryClient.invalidateQueries({ queryKey: ['supervision-meal-day', school.id, date, mealType] })
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Không thể lưu trạng thái. Vui lòng thử lại.')
    }
  }
  return (
    <section className="card supervision-checklist" aria-label={`Cập nhật trạng thái giám sát ${mealLabel}`}>
      <div className="card-header supervision-checklist-header">
        <div>
          <div className="section-kicker">KIỂM THỰC VÀ LƯU MẪU THEO BỮA</div>
          <h2>{serverMode && !canReport ? 'Hồ sơ kiểm thực của bếp cung cấp' : 'Trạng thái giám sát'} · {mealLabel}</h2>
          <p className="muted">{serverMode && !canReport ? 'Nhà trường chỉ xem các hồ sơ nguyên liệu, chế biến và lưu mẫu do bếp sản xuất thực hiện; không tiếp nhận nguyên liệu sống. Việc nhận món ăn thành phẩm được xác nhận tại mốc Đến trường bên dưới.' : 'Bếp tự ghi nhận kiểm thực nguyên liệu, chế biến và lưu mẫu. Nhà trường tiếp nhận món ăn thành phẩm và xem được lịch sử hồ sơ liên quan.'}</p>
        </div>
        <div className="supervision-checklist-actions">
          <span className="supervision-check-count"><ShieldCheck size={16}/>{confirmedCount}/{checks.length} đã ghi nhận</span>
          {canReport && <button type="button" className="primary" disabled={(serverMode && (serverQuery.isLoading || contextQuery.isLoading || serverQuery.isError || contextQuery.isError)) || !checks.some(item => item.status === 'not_reported' || item.status === 'revision_requested')} onClick={() => {
            const first = checks.find(item => item.status === 'not_reported' || item.status === 'revision_requested')
            if (first) start(first.id, 'report')
          }}><Pencil size={16}/>Cập nhật trạng thái</button>}
          {canConfirm && pendingCount > 0 && <button type="button" className="primary" onClick={() => {
            const first = checks.find(item => item.status === 'reported')
            if (first) start(first.id, 'confirm')
          }}><ClipboardCheck size={16}/>Xác nhận trạng thái ({pendingCount})</button>}
        </div>
      </div>
      {serverMode && contextQuery.isError && <p className="error" role="alert">Không lấy được dữ liệu kho, thực đơn theo trường và bữa từ hệ thống.</p>}
      {serverMode && contextQuery.data?.menu && (
        <p className="supervision-context-summary">
          <span><strong>Món đã đăng ký:</strong> {contextQuery.data.menu.dishes.map(dish=>dish.name).join(', ') || 'Chưa có món'}</span>
          <span className="supervision-context-divider" aria-hidden="true">·</span>
          <span><strong>Số suất đã chốt:</strong> {contextQuery.data.menu.servings.toLocaleString('vi-VN')} suất</span>
        </p>
      )}
      {serverMode && contextQuery.data && (
        <p className="supervision-context-summary">
          <span><strong>Hồ sơ pháp lý của bếp:</strong> {contextQuery.data.legalDocuments.length} hồ sơ</span>
          <span className="supervision-context-divider" aria-hidden="true">·</span>
          <span>{contextQuery.data.legalDocuments.filter(doc=>doc.status==='valid').length} hồ sơ được đánh dấu còn hiệu lực</span>
          <Link to="/ho-so-phap-ly" className="supervision-context-link">Xem hồ sơ pháp lý</Link>
        </p>
      )}
      {message && <div className="supervision-status-message" role="status"><CheckCircle2 size={16}/><span>{message}</span><button type="button" aria-label="Đóng thông báo" onClick={() => setMessage('')}><X size={15}/></button></div>}
      <div className="supervision-check-rows">
        {CHECK_DEFINITIONS.map(def => {
          const item = checks.find(check => check.id === def.id)!
          const latest = item.history.at(-1)
          const reportedIngredients = item.history.filter(entry => entry.action === 'report').at(-1)?.ingredientReceipts
          return <article key={def.id} className="supervision-check-row">
            <div className="supervision-check-icon">{item.status === 'confirmed' ? <CheckCircle2 size={21}/> : item.status === 'revision_requested' ? <ShieldAlert size={21}/> : <FileClock size={21}/>}</div>
            <div className="supervision-check-main">
              <strong>{def.label}</strong>
              <p>{def.description}</p>
              {def.id === 'ingredient_receipt' && Array.isArray(reportedIngredients) && reportedIngredients.length > 0 && (canReport || canConfirm || serverMode) && <div className="supervision-ingredient-summary"><strong>{reportedIngredients.length} nguyên liệu đã ghi nhận</strong><span>{reportedIngredients.map(line => `${line.ingredientName}: ${(line.displayQuantity ?? line.quantity).toLocaleString('vi-VN')} ${line.displayUnit ?? line.unit}`).join(' · ')}</span></div>}
              {serverMode && ['processing','before_serving','food_sample'].includes(def.id) && Boolean(serverQuery.data?.checks[def.id]?.inspection) && <details className="sif-report-details"><summary>Xem nội dung kiểm thực đã báo cáo</summary><InspectionReadout inspection={serverQuery.data?.checks[def.id]?.inspection}/></details>}
              {latest && (canReport || canConfirm || serverMode) && <small>{latest.actorLabel} · {formatTimestamp(latest.recordedAt)} · {latest.evidenceRef ? `Tham chiếu: ${latest.evidenceRef}` : 'Không có tham chiếu'}</small>}
              {showHistory && (canReport || canConfirm || serverMode) && item.history.length > 0 && <ol className="supervision-status-history">{item.history.map(entry => <li key={entry.id}>
                  <strong>{actionLabels[entry.action]}</strong> · {entry.actorLabel} · {formatTimestamp(entry.recordedAt)} · {entry.note}
                  {serverMode && entry.action==='report' && (Boolean(entry.inspection) || !!entry.ingredientReceipts?.length) && <details className="sif-report-details">
                    <summary>Xem dữ liệu của phiên bản này</summary>
                    {Boolean(entry.inspection) && <InspectionReadout inspection={entry.inspection}/> }
                    {!!entry.ingredientReceipts?.length && <IngredientReceiptDetails lines={entry.ingredientReceipts} serviceDate={date}/>}
                    {entry.evidenceRef && <small>Tham chiếu hồ sơ: {entry.evidenceRef}</small>}
                  </details>}
                </li>)}</ol>}
            </div>
            <div className="supervision-check-controls">
              <span className={`supervision-check-pill ${item.status}`}>{item.status === 'confirmed' ? <CheckCircle2 size={13}/> : <Clock3 size={13}/>} {statusLabel(item.status)}</span>
              {canReport && (item.status === 'not_reported' || item.status === 'revision_requested') && <button className="outline" type="button" onClick={() => start(def.id, 'report')}>Cập nhật</button>}
              {serverMode && canReport && (item.status === 'confirmed' || item.status === 'reported') && <button className="outline" type="button" onClick={() => start(def.id, 'reopen')}>Mở điều chỉnh</button>}
              {canConfirm && item.status === 'reported' && <><button className="primary" type="button" onClick={() => start(def.id, 'confirm')}>Xác nhận</button><button className="outline" type="button" onClick={() => start(def.id, 'request_revision')}>Yêu cầu bổ sung</button></>}
            </div>
          </article>
        })}
      </div>
      {serverMode && serverQuery.data && <SupervisionSampleLifecycle key={scope.schoolId+'-'+date+'-'+mealType} scope={scope} data={serverQuery.data} role={role}/>}
      <div className="supervision-check-footer">
        <p><ShieldAlert size={16}/> Nhật ký tự báo cáo không thay thế hồ sơ, biên bản hoặc kết luận của cơ quan có thẩm quyền. {serverMode ? 'Dữ liệu được ghi nhận trên hệ thống.' : 'Dữ liệu DEMO chỉ lưu trên trình duyệt này.'}</p>
        {(canReport || canConfirm || serverMode) && <button type="button" className="text-button" aria-expanded={showHistory} onClick={() => setShowHistory(value => !value)}>{showHistory ? 'Ẩn lịch sử cập nhật' : 'Xem lịch sử cập nhật'}</button>}
      </div>
      {editing && selected && <div className="supervision-edit-backdrop" role="presentation" onMouseDown={event => { if (event.target === event.currentTarget) setEditing(null) }}>
        <section role="dialog" aria-modal="true" aria-labelledby="supervision-edit-title" className={editing.id==='ingredient_receipt'&&editing.action==='report'?'supervision-edit-dialog supervision-intake-modal':['processing','before_serving','food_sample'].includes(editing.id)&&editing.action==='report'?'supervision-edit-dialog supervision-inspection-modal'+(editing.id==='food_sample'?' supervision-sample-dialog':''):'supervision-edit-dialog'}>
          <div className="dialog-head"><div className="supervision-edit-heading">{editing.id==='ingredient_receipt'&&editing.action==='report'&&<small>KIỂM THỰC BA BƯỚC · BƯỚC 1</small>}<h2 id="supervision-edit-title">{editing.action === 'report' ? (editing.id==='ingredient_receipt'?'Tiếp nhận nguyên liệu':'Bếp ghi nhận kiểm thực') : editing.action === 'confirm' ? 'Xác nhận trạng thái' : editing.action === 'reopen' ? 'Bếp mở điều chỉnh kiểm thực' : 'Yêu cầu bổ sung'}</h2>{editing.id==='ingredient_receipt'&&editing.action==='report'&&<p>Đối chiếu lô nguyên liệu, số lượng thực nhận, chứng từ và cảm quan.</p>}</div><button type="button" className="icon-button" aria-label="Đóng" onClick={() => setEditing(null)}><X size={20}/></button></div>
          <p className="supervision-edit-context">{school.name} · {date} · {mealLabel} · <strong>{selected.label}</strong></p>
          <form onSubmit={submit} className="supervision-edit-form">
            {editing.action === 'report' && <label className="supervision-reference-field"><span className="supervision-field-caption">{serverMode?'Mã hồ sơ kiểm thực (tự động)':'Mã sổ / mã mẫu / tham chiếu hồ sơ'} <span aria-hidden="true">*</span></span>
              {serverMode ? <input required readOnly maxLength={180} value={evidenceRef} aria-label="Mã hồ sơ kiểm thực" /> : <Select label="Tham chiếu hồ sơ" required searchable value={evidenceRef} options={evidenceOptions} placeholder={evidenceOptions.length ? 'Tìm và chọn hồ sơ' : 'Chưa có hồ sơ phù hợp'} searchPlaceholder="Tìm theo mã, loại hồ sơ hoặc nguyên liệu…" onValueChange={setEvidenceRef}/>}
              {!serverMode && evidenceOptions.length === 0 && <small className="supervision-reference-empty">Chưa có hồ sơ thuộc đúng trường, ngày và bữa để liên kết.</small>}
            </label>}
            {editing.action !== 'report' && <p className="supervision-edit-guidance">{editing.action === 'confirm' ? 'BGH xác nhận đã đối chiếu nội dung báo cáo.' : 'Mục này chuyển sang trạng thái đang điều chỉnh. Bản cũ, lý do, người thực hiện và thời điểm vẫn được giữ trong lịch sử.'}</p>}
            {editing.id === 'ingredient_receipt' && editing.action === 'report' && <fieldset className="supervision-ingredient-fieldset">
              <legend>Nguyên liệu kiểm nhận để sử dụng <span aria-hidden="true">*</span></legend>
              <p className="sif-intake-help">Hệ thống đối chiếu nguyên liệu theo công thức và số suất đã duyệt. Kiểm thực bước 1 <strong>chưa trừ tồn kho</strong>; chỉ ghi giảm khi lập phiếu xuất ở mốc Xuất bếp.</p>
              {serverMode && <section className={'sif-intake-demand '+(contextQuery.data?.ingredientDemand?.ready?'is-ready':'is-short')} aria-label="Đối chiếu nguyên liệu theo thực đơn">
                <div className="sif-intake-demand-heading">
                <div className="sif-intake-demand-heading-copy">
                  <span className="sif-intake-demand-eyebrow">ĐỐI CHIẾU TỒN KHO · THEO THỰC ĐƠN</span>
                  <strong>Nguyên liệu cho bữa ăn</strong>
                  <small>{contextQuery.data?.menu
                    ? `${contextQuery.data.ingredientDemand?.servings??contextQuery.data.menu.servings} suất đã chốt · ${date.split('-').reverse().join('/')} · ${mealLabel}`
                    :'Chưa có thực đơn được duyệt để đối chiếu'}</small>
                </div>
                <button type="button" className="outline sif-intake-demand-refresh" onClick={()=>void contextQuery.refetch()} disabled={contextQuery.isFetching}>
                  <Search size={14} aria-hidden="true"/>{contextQuery.isFetching?'Đang kiểm tra…':'Kiểm tra lại'}
                </button>
              </div>
              {contextQuery.data?.menu && <div className="sif-intake-scheduled" aria-label="Món ăn đã lên lịch">
                <div className="sif-intake-scheduled-head">
                  <strong>Món được chọn cho bữa ăn</strong>
                  <span>{contextQuery.data.menu.dishes.length} món · {contextQuery.data.menu.servings.toLocaleString('vi-VN')} suất đã chốt</span>
                </div>
                {contextQuery.data.menu.dishes.length
                  ?<div className="sif-intake-scheduled-list">
                    {contextQuery.data.menu.dishes.map((dish,index)=><div className="sif-intake-scheduled-dish" key={dish.id}>
                      <span className="sif-intake-scheduled-index">{index+1}</span>
                      <strong>{dish.name}</strong>
                    </div>)}
                  </div>
                  :<p className="sif-intake-demand-note">Chưa có món được ghi nhận trong thực đơn đã duyệt.</p>}
              </div>}
              {!!contextQuery.data?.ingredientDemand?.items.length&&<div className="sif-intake-required">
                <strong>Nguyên liệu cần sử dụng từ công thức</strong>
                <div className="sif-intake-required-list">{contextQuery.data.ingredientDemand.items.map(item=>
                  <div key={item.ingredientId}>
                    <span>{item.name}</span>
                    <b>{formatDemandAmount(item.required,item.unit)}</b>
                    {item.shortage>0&&<small className="sif-intake-demand-shortage">Thiếu {formatDemandAmount(item.shortage,item.unit)}</small>}
                  </div>)}</div>
              </div>}
              {contextQuery.isFetching && !contextQuery.data?.ingredientDemand
                ?<p className="sif-intake-demand-note">Đang đối chiếu nguyên liệu và tồn kho thực tế…</p>
                :contextQuery.data?.ingredientDemand ? <>
                  {contextQuery.data.ingredientDemand.items.some(item=>item.shortage>0)
                    ?<div className="sif-intake-demand-alert" role="alert">
                      <span className="sif-intake-demand-alert-icon"><ShieldAlert size={18}/></span>
                      <div><strong>Cần nhập bổ sung nguyên liệu</strong>
                        <p>Kho hiện không đủ nguyên liệu cho số suất đã lên lịch. Bếp trung tâm cần nhập kho trước khi hoàn tất tiếp nhận.</p>
                      </div>
                      <span className="sif-intake-demand-alert-count">{contextQuery.data.ingredientDemand.items.filter(item=>item.shortage>0).length} loại thiếu</span>
                    </div>
                    :contextQuery.data.ingredientDemand.ready
                      ?<p className="sif-intake-demand-ok"><CheckCircle2 size={16}/> Đủ nguyên liệu theo công thức đã duyệt. Hãy chọn lô và ghi lượng sử dụng thực tế.</p>
                      :<p className="sif-intake-demand-alert" role="alert"><ShieldAlert size={17}/> Chưa thể xác nhận đủ nguyên liệu. Hãy kiểm tra lại công thức, số suất và tồn kho.</p>}
                  {contextQuery.data.ingredientDemand.items.some(item=>item.shortage>0)&&
                    <div className="sif-intake-demand-list" role="table" aria-label="Nguyên liệu cần nhập bổ sung">
                      <div className="sif-intake-demand-list-head" role="row">
                        <span role="columnheader">Nguyên liệu</span>
                        <span role="columnheader">Nhu cầu</span>
                        <span role="columnheader">Trong kho</span>
                        <span role="columnheader">Cần nhập thêm</span>
                      </div>
                      {contextQuery.data.ingredientDemand.items.filter(item=>item.shortage>0).map(item=>
                        <div key={item.ingredientId} className="sif-intake-demand-line" role="row">
                          <strong role="cell">{item.name}</strong>
                          <span role="cell">{formatDemandAmount(item.required,item.unit)}</span>
                          <span role="cell">{formatDemandAmount(item.available,item.unit)}</span>
                          <b role="cell" className="sif-intake-demand-shortage">{formatDemandAmount(item.shortage,item.unit)}</b>
                        </div>)}
                    </div>}
                  {!!contextQuery.data.ingredientDemand.warnings.length&&
                    <ul className="sif-intake-demand-warnings">{contextQuery.data.ingredientDemand.warnings.map((warning,index)=><li key={index}>{warning}</li>)}</ul>}
                  {!contextQuery.data.ingredientDemand.ready && role==='central_kitchen' &&
                    <Link to="/quan-ly-kho" className="sif-intake-demand-link">Đi đến Quản lý kho <span aria-hidden="true">→</span></Link>}
                </> : <p className="sif-intake-demand-note">Không tải được thông tin đối chiếu. Vui lòng kiểm tra kết nối và tải lại.</p>}
              </section>}
              <div className="sif-intake-toolbar">
                <strong>Chọn lô nguyên liệu</strong>
                <span>{ingredientRows.filter(row=>row.itemId).length} đã chọn / {filteredIngredientCatalog.length} lô đang lọc</span>
              </div>
              {serverMode&&<div className="sif-intake-auto-actions">
                <button type="button" className="primary" disabled={contextQuery.isFetching||contextQuery.data?.ingredientDemand?.ready!==true} onClick={suggestMealLots}>Gợi ý lô tự động (FEFO)</button>
                <label><input type="checkbox" checked={showAllLots} onChange={event=>{setShowAllLots(event.target.checked);setLotPage(1)}}/> Hiện tất cả lô trong kho</label>
                <small>Ưu tiên lô hết hạn sớm nhất, tự chia nhiều lô nếu cần. Không ghi giảm tồn khi gợi ý.</small>
                {allocationNotice&&<p role="status" className="sif-intake-demand-note">{allocationNotice}</p>}
              </div>}
              <label className="sif-intake-search">
                <Search size={17} aria-hidden="true"/>
                <input type="search" value={lotSearch} onChange={event=>{setLotSearch(event.target.value);setLotPage(1)}}
                  placeholder="Tìm tên nguyên liệu, mã lô hoặc nhà cung cấp…"
                  aria-label="Tìm lô nguyên liệu"/>
                {lotSearch&&<button type="button" onClick={()=>{setLotSearch('');setLotPage(1)}} aria-label="Xóa từ khóa tìm kiếm"><X size={15}/></button>}
              </label>
              {lotSearch.trim()&&<small className="sif-intake-search-count">{filteredIngredientCatalog.length} / {ingredientCatalog.length} lô phù hợp</small>}
              {ingredientCatalog.length===0
                ?<div className="supervision-ingredient-empty">Chưa có lô nguyên liệu đủ điều kiện trong kho. Hãy kiểm tra hạn dùng và tồn kho trước khi kiểm thực.</div>
                :filteredIngredientCatalog.length===0
                  ?<div className="supervision-ingredient-empty">Không tìm thấy nguyên liệu phù hợp. Hãy thử từ khóa khác hoặc xóa bộ lọc.</div>
                :<div className="sif-intake-catalog" role="group" aria-label="Chọn các lô nguyên liệu sẽ kiểm nhận">
                  {pagedIngredientCatalog.map(lot=>{
                    const selectedRow=ingredientRows.find(row=>row.itemId===lot.itemId)
                    return <label key={lot.itemId} className={'sif-intake-catalog-item'+(selectedRow?' is-selected':'')}>
                      <input type="checkbox" checked={Boolean(selectedRow)} onChange={event=>setIngredientRows(current=>event.target.checked
                        ?current.some(row=>row.itemId===lot.itemId)?current:[...current,createIngredientRow(lot.itemId,'',serverMode?preferredReceiptUnit(lot.unit,'quantityAvailable' in lot?Number(lot.quantityAvailable):0):lot.unit)]
                        :current.filter(row=>row.itemId!==lot.itemId))}/>
                      <span><strong>{lot.ingredientName}</strong><small title={lot.lotCode}>{lot.lotCode} · {lot.supplierName}</small></span>
                      {selectedRow?<b>Đã chọn</b>:null}
                    </label>
                  })}
                </div>}
              {filteredIngredientCatalog.length>0&&<nav className="sif-intake-pagination" aria-label="Phân trang lô nguyên liệu">
                <span>Hiển thị {(currentLotPage-1)*lotPageSize+1}–{Math.min(currentLotPage*lotPageSize,filteredIngredientCatalog.length)} / {filteredIngredientCatalog.length} lô</span>
                {lotTotalPages>1&&<div>
                  <button type="button" disabled={currentLotPage===1} onClick={()=>setLotPage(page=>Math.max(1,page-1))}>Trước</button>
                  <strong>Trang {currentLotPage}/{lotTotalPages}</strong>
                  <button type="button" disabled={currentLotPage===lotTotalPages} onClick={()=>setLotPage(page=>Math.min(lotTotalPages,page+1))}>Sau</button>
                </div>}
              </nav>}
              {hasFailedIngredientRows&&<div className="sif-intake-demand-alert" role="alert"><ShieldAlert size={18}/><div><strong>Đã phát hiện nguyên liệu Không đạt</strong><p>Bạn vẫn được lưu phiếu kiểm thực để ghi nhận sai lệch và lý do xử lý. Phiếu sẽ ở trạng thái cần xử lý, không được dùng làm căn cứ xác nhận đạt hoặc Xuất bếp. Hãy cách ly, thay thế nguyên liệu và kiểm thực lại trước khi tiếp tục.</p></div></div>}
              {ingredientRows.length>0&&<div className="sif-intake-compact">
                <div className="sif-intake-selected-heading"><strong>Kiểm nhận {ingredientRows.length} lô đã chọn</strong><span>Điền từng dòng, không cần mở nhiều biểu mẫu</span></div>
                {serverMode&&<div className="sif-intake-shared">
                  <div className="sif-intake-shared-fields">
                    <label>Điều kiện bảo quản / nhãn lô *
                      <input maxLength={500} value={intakeStorage} placeholder="Nhập thông tin áp dụng chung" onChange={event=>setIntakeStorage(event.target.value)}/>
                    </label>
                    <label>Xử lý / ghi chú *
                      <input maxLength={1000} value={intakeHandling} placeholder="Ví dụ: Không có" onChange={event=>setIntakeHandling(event.target.value)}/>
                    </label>
                    <button type="button" className="outline" onClick={()=>setIngredientRows(current=>current.map(row=>({
                      ...row,storageCondition:row.storageCondition||intakeStorage.trim(),handling:row.handling||intakeHandling.trim()
                    })))} disabled={!intakeStorage.trim()||!intakeHandling.trim()}>Áp dụng cho ô trống</button>
                  </div>
                  <small>Chỉ điền ô còn trống. Chứng từ và cảm quan vẫn kiểm tra theo từng lô.</small>
                </div>}
                <div className="sif-intake-table-scroll">
                  <table className="sif-intake-table">
                    <thead><tr><th>Nguyên liệu / lô</th><th>Số lượng *</th><th>Đơn vị</th>{serverMode&&<><th>Chứng từ *</th><th>Cảm quan *</th><th>Thông tin</th></>}<th></th></tr></thead>
                    <tbody>{ingredientRows.map(row=>{
                      const lot=ingredientCatalog.find(item=>item.itemId===row.itemId)
                      if(!lot)return <tr key={row.id}><td colSpan={serverMode?7:4}>Lô không còn khả dụng. <button type="button" onClick={()=>setIngredientRows(current=>current.filter(item=>item.id!==row.id))}>Bỏ lô</button></td></tr>
                      const stockQuantity=contextQuery.data?.lots.find(item=>item.itemId===lot.itemId)?.quantityAvailable??0
                      const available=serverMode?convertReceiptQuantity(stockQuantity,lot.unit,row.unit||lot.unit):null
                      const expanded=expandedLotId===row.id
                      const exceptional=row.documentsStatus==='fail'||row.sensoryStatus==='fail'
                      return <tr key={row.id} className={exceptional?'sif-intake-table-alert':''}>
                        <td><div className="sif-intake-cell-name"><strong>{lot.ingredientName}</strong><small title={lot.lotCode}>{lot.lotCode}</small><small title={lot.supplierName}>{lot.supplierName} · HSD {formatDate(lot.expiresAt)}{serverMode?' · Tồn '+formatReceiptQuantity(available??0)+' '+(row.unit||lot.unit):''}</small></div></td>
                        <td><input required type="number" inputMode="decimal" min="0.000001" step="any"
                          max={serverMode?(available??undefined):undefined} aria-label={'Số lượng '+lot.ingredientName} value={row.quantity}
                          onChange={event=>setIngredientRows(current=>current.map(item=>item.id===row.id?{...item,quantity:event.target.value}:item))}/></td>
                        <td><select aria-label={'Đơn vị '+lot.ingredientName} value={row.unit||lot.unit} onChange={event=>{
                          const unit=event.target.value
                          setIngredientRows(current=>current.map(item=>{
                            if(item.id!==row.id)return item
                            const converted=convertReceiptQuantity(Number(item.quantity),item.unit||lot.unit,unit)
                            return {...item,unit,quantity:item.quantity&&converted!==null?String(converted):item.quantity}
                          }))
                        }}>{receiptUnitOptions(lot.unit).map(unit=><option key={unit} value={unit}>{unit}</option>)}</select></td>
                        {serverMode&&<>
                          {(['documentsStatus','sensoryStatus'] as const).map(key=><td key={key}><select required
                            aria-label={(key==='documentsStatus'?'Chứng từ ':'Cảm quan ')+lot.ingredientName} value={row[key]}
                            onChange={event=>setIngredientRows(current=>current.map(item=>item.id===row.id?{...item,[key]:event.target.value}:item))}>
                            <option value="">Chọn</option><option value="pass">Đạt</option><option value="fail">Không đạt</option>
                          </select></td>)}
                          <td><span className={row.storageCondition.trim()&&row.handling.trim()?'sif-intake-ready':'sif-intake-missing'}>{row.storageCondition.trim()&&row.handling.trim()?'Đã đủ':'Còn thiếu'}</span>
                            <button type="button" className="sif-intake-detail-button" onClick={()=>setExpandedLotId(expanded?null:row.id)} aria-expanded={expanded}>{expanded?'Thu gọn':'Chi tiết'}</button></td>
                        </>}
                        <td><button type="button" className="sif-intake-remove" aria-label={'Bỏ lô '+lot.ingredientName}
                          onClick={()=>{setIngredientRows(current=>current.filter(item=>item.id!==row.id));if(expanded)setExpandedLotId(null)}}><X size={15}/></button></td>
                      </tr>
                    })}</tbody>
                  </table>
                </div>
                {serverMode&&expandedLotId&&(()=>{
                  const row=ingredientRows.find(item=>item.id===expandedLotId)
                  const lot=ingredientCatalog.find(item=>item.itemId===row?.itemId)
                  if(!row||!lot)return null
                  return <div className="sif-intake-one-detail">
                    <div><strong>Thông tin riêng: {lot.ingredientName}</strong><button type="button" className="outline" onClick={()=>setExpandedLotId(null)}>Đóng</button></div>
                    <div className="sif-intake-one-detail-grid">
                      <label>Điều kiện bảo quản / nhãn lô *<input required maxLength={500} value={row.storageCondition}
                        onChange={event=>setIngredientRows(current=>current.map(item=>item.id===row.id?{...item,storageCondition:event.target.value}:item))}/></label>
                      <label>Xử lý / ghi chú *<textarea required rows={2} maxLength={1000} value={row.handling}
                        onChange={event=>setIngredientRows(current=>current.map(item=>item.id===row.id?{...item,handling:event.target.value}:item))}/></label>
                    </div>
                    {(row.documentsStatus==='fail'||row.sensoryStatus==='fail')&&<p className="sif-warning">Lô có chỉ tiêu không đạt: cần xử lý, kiểm tra lại trước khi hoàn tất.</p>}
                  </div>
                })()}
              </div>}
            </fieldset>}
            {editing.id === 'ingredient_receipt' && editing.action !== 'report' && (() => {
              const lines = checks.find(item => item.id === editing.id)?.history.filter(item => item.action === 'report').at(-1)?.ingredientReceipts
              return Array.isArray(lines) && lines.length > 0 ? <IngredientReceiptDetails lines={lines} serviceDate={date}/> : <p className="error" role="alert">Bản báo cáo chưa có danh sách nguyên liệu để đối chiếu.</p>
            })()}
            {serverMode && editing.action==='report' && ['processing','before_serving','food_sample'].includes(editing.id) && <>
              {editing.id==='food_sample' && contextQuery.data?.menu && contextQuery.data.menu.servings>0 && contextQuery.data.menu.servings<30 && <section className="sif-sample-exemption" aria-label="Phương án lưu mẫu thức ăn">
                <div className="sif-sample-exemption-head">
                  <span className="sif-sample-exemption-icon"><ShieldCheck size={20} aria-hidden="true"/></span>
                  <div><strong>Phương án lưu mẫu thức ăn</strong><p>Bữa ăn có <b>{contextQuery.data.menu.servings} suất</b> · Dưới ngưỡng 30 suất</p></div>
                </div>
                <label className="sif-sample-exemption-choice">
                  <input type="checkbox" checked={skipSample} onChange={event=>setSkipSample(event.target.checked)}/>
                  <span><strong>Ghi nhận không bắt buộc lưu mẫu</strong><small>Áp dụng cho bữa ăn 1–29 suất theo Quyết định 1246/QĐ-BYT. Bỏ chọn nếu vẫn thực hiện lưu mẫu tự nguyện.</small></span>
                </label>
                <p className="sif-sample-exemption-state">{skipSample?'Đang chọn: ghi nhận miễn áp dụng lưu mẫu. Cần nêu lý do để lưu hồ sơ.':'Đang chọn: thực hiện lưu mẫu thức ăn đầy đủ theo từng món.'}</p>
              </section>}
              {skipSample && editing.id==='food_sample'?<label className="sif-sample-reason">Lý do không áp dụng lưu mẫu (1–29 suất) *
                <textarea required minLength={1} maxLength={1000} rows={3} value={skipReason} onChange={event=>setSkipReason(event.target.value)} placeholder="Ví dụ: Bữa ăn có 2 suất đã chốt, thuộc trường hợp không bắt buộc lưu mẫu theo Quyết định 1246/QĐ-BYT."/>
                <small>Nêu rõ số suất và căn cứ miễn áp dụng; nội dung này được lưu trong hồ sơ.</small>
              </label>
              :contextQuery.data?.menu && inspectionDraft ? <InspectionEditor kind={editing.id as InspectionKind} menu={contextQuery.data.menu} value={inspectionDraft} onChange={setInspectionDraft}/>
              :<p role="alert" className="error">Chưa có thực đơn được duyệt cho trường, ngày và bữa này. Cần duyệt thực đơn trước khi ghi kiểm thực.</p>}
            </>}
            {serverMode && editing.action!=='report' && ['processing','before_serving','food_sample'].includes(editing.id) && <InspectionReadout inspection={serverQuery.data?.checks[editing.id]?.inspection}/>}
            {serverMode && dateKind==='past' && <label className="sif-sample-late-reason">Lý do thực hiện bổ sung cho ngày đã qua *<textarea required minLength={10} maxLength={1000} rows={3} value={lateReason} onChange={event=>setLateReason(event.target.value)} placeholder="Nêu lý do hồ sơ được ghi nhận sau ngày phục vụ, tối thiểu 10 ký tự…"/><small>Ghi rõ nguyên nhân cập nhật muộn; đây là thông tin khác với lý do miễn lưu mẫu.</small></label>}
            <label className={editing.id==='food_sample'&&editing.action==='report'?'sif-sample-general-note':undefined}>Ghi chú / nội dung ghi nhận <span aria-hidden="true">*</span><textarea required minLength={serverMode && editing.action==='reopen'?10:5} maxLength={1000} rows={editing.id==='food_sample'?3:4} value={note} onChange={event => setNote(event.target.value)} placeholder={editing.id==='food_sample'?'Ghi nhận người phụ trách, kết quả đối chiếu và nội dung xác nhận hồ sơ…':'Nhập thông tin đối chiếu hoặc nội dung cần bổ sung…'} /><small>{editing.id==='food_sample'&&editing.action==='report'?'Ghi chú nghiệp vụ sẽ được lưu cùng thời điểm và người ghi nhận hồ sơ.':''}</small></label>
            {error && <p className="error" role="alert">{error}</p>}
            <div className="supervision-edit-buttons"><button type="button" className="outline" onClick={() => setEditing(null)}>Hủy</button><button type="submit" className="primary" disabled={serverMode && editing.action==='report' && ['processing','before_serving','food_sample'].includes(editing.id) && !inspectionDraft}>{editing.action === 'report' ? (hasFailedIngredientRows ? 'Lưu hồ sơ Không đạt' : 'Lưu phiếu kiểm thực') : editing.action === 'confirm' ? (serverMode ? 'Xác nhận' : 'Xác nhận DEMO') : editing.action === 'reopen' ? 'Mở điều chỉnh và lưu lịch sử' : 'Gửi yêu cầu bổ sung'}</button></div>
          </form>
        </section>
      </div>}
    </section>
  )
}
