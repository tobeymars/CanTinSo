import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, ClipboardCheck, FileSearch, Info, MapPin, Package, Phone, ShieldCheck, Truck, X } from 'lucide-react'
import type { DishIngredientRecord } from './lib/boardingMenu'
import type { InventoryItem } from './lib/inventory'
import { getSupplyKitchens, getSupplyLots, getSupplySuppliers, getSupplierDocuments } from './lib/supplyApi'
import './IngredientTraceDialog.css'

const show = (value?: string | null) => value?.trim() || 'Chưa cập nhật'
const dateText = (value?: string | null) => value
  ? new Date(value).toLocaleDateString('vi-VN') : 'Chưa ghi nhận'

/**
 * Read-only view of authenticated supply APIs.
 * Never fall back to demo/localStorage supplier, license or lot records.
 * A lot is linked ONLY by exact lot code and, where provided, exact ingredient code/id.
 */
export default function IngredientTraceDialog({ record, stockItem, dishName, onClose }: {
  record?: DishIngredientRecord
  stockItem?: InventoryItem
  dishName?: string
  onClose: () => void
}) {
  const node = useRef<HTMLDialogElement>(null)
  useEffect(() => {
    const dialog = node.current
    dialog?.showModal()
    return () => { if (dialog?.open) dialog.close() }
  }, [])

  const lotCode = record?.lotCode?.trim() || stockItem?.lotCode?.trim() || ''
  const name = record?.name || stockItem?.ingredientName || 'Nguyên liệu'
  const kitchens = useQuery({
    queryKey: ['ingredient-trace-kitchens'],
    queryFn: getSupplyKitchens,
    retry: false,
  })
  const accessible = kitchens.data ?? []
  const lots = useQuery({
    queryKey: ['ingredient-trace-lots', accessible.map(k => k.id).join(',')],
    enabled: accessible.length > 0 && !!lotCode,
    queryFn: () => Promise.all(accessible.map(async kitchen => ({
      kitchen,
      lots: await getSupplyLots(kitchen.id),
    }))),
    retry: false,
  })
  const exactMatches = (lots.data ?? []).flatMap(group =>
    group.lots.filter(lot => lot.lotCode === lotCode &&
      (record?.ingredientCode
        ? lot.ingredient.name === name // ingredientCode is not supplied by the lot API
        : lot.ingredient.name === name))
      .map(lot => ({ lot, kitchen: group.kitchen }))
  )
  // One exact match only; duplicate lot codes across kitchens must not be arbitrarily selected.
  const match = exactMatches.length === 1 ? exactMatches[0] : null
  const supplierId = match?.lot.supplierId ?? ''
  const kitchenId = match?.kitchen.id ?? ''
  const suppliers = useQuery({
    queryKey: ['ingredient-trace-suppliers', kitchenId],
    enabled: !!kitchenId,
    queryFn: () => getSupplySuppliers(kitchenId),
    retry: false,
  })
  const supplier = suppliers.data?.find(row => row.id === supplierId)
  const documents = useQuery({
    queryKey: ['ingredient-trace-documents', kitchenId, supplierId],
    enabled: !!kitchenId && !!supplierId,
    queryFn: () => getSupplierDocuments(kitchenId, supplierId),
    retry: false,
  })
  const certificate = (documents.data ?? []).filter(row => row.category === 'food_safety')
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))[0]
  const failed = kitchens.isError || lots.isError || suppliers.isError || documents.isError
  const loading = kitchens.isLoading || lots.isLoading || suppliers.isLoading || documents.isLoading
  const missing = !lotCode
    ? 'Chưa có mã lô để tra cứu dữ liệu kho thực tế.'
    : accessible.length === 0
      ? 'Tài khoản không có quyền xem kho tương ứng; không hiển thị dữ liệu nội bộ của bếp khác.'
      : exactMatches.length > 1
        ? 'Mã lô trùng tại nhiều kho được phép xem. Cần bổ sung mã định danh lô duy nhất.'
        : 'Không tìm thấy lô khớp chính xác trong các kho được phép xem.'
  return <dialog ref={node} className="ingredient-trace-dialog" aria-label={`Hồ sơ nguyên liệu ${name}`}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="ingredient-trace-head">
      <div><span className="section-kicker">HỒ SƠ NGUYÊN LIỆU · API</span><h2>{name}</h2>
        <p>Thông tin từ hệ thống kho và chứng từ nhà cung cấp</p></div>
      <button type="button" aria-label="Đóng" className="icon-button" onClick={onClose}><X /></button>
    </div>
    <div className="ingredient-trace-journey">
      <span><Truck size={20}/> Nhà cung cấp</span><span>→</span>
      <span><Package size={20}/> Lô kho</span><span>→</span>
      <span><ClipboardCheck size={20}/> Món ăn</span>
    </div>
    {loading && <p className="ingredient-trace-feedback" role="status">Đang tải hồ sơ từ API…</p>}
    {failed && <p className="ingredient-trace-feedback" role="alert">Không tải được dữ liệu từ API. Vui lòng kiểm tra kết nối hoặc quyền truy cập.</p>}
    {!loading && !failed && !match && <p className="ingredient-trace-feedback">{missing}</p>}
    <section className="ingredient-trace-content">
      <h3><Truck size={18}/> Nhà cung cấp</h3>
      <dl>
        <div><dt>Tên đơn vị</dt><dd>{show(supplier?.name)}</dd></div>
        <div><dt>Mã nhà cung cấp</dt><dd>{show(supplier?.code)}</dd></div>
        <div><dt>Địa chỉ</dt><dd><MapPin size={14}/>{show(supplier?.address)}</dd></div>
        <div><dt>Điện thoại</dt><dd><Phone size={14}/>{show(supplier?.phone)}</dd></div>
      </dl>
    </section>
    <section className="ingredient-trace-content ingredient-license-section">
      <div className="ingredient-license-heading"><h3><ShieldCheck size={18}/> Hồ sơ giấy phép nhà cung cấp</h3><span>API</span></div>
      {certificate ? <article className="ingredient-license-card">
        <div className="ingredient-license-title"><span className="ingredient-license-icon"><ShieldCheck size={21}/></span>
          <div><small>CHỨNG TỪ ĐÃ TẢI LÊN · CHƯA XÁC MINH</small><h4>{certificate.filename}</h4></div>
          <span className="ingredient-license-status"><Info size={13}/> Chưa xác minh</span>
        </div>
        <dl className="ingredient-license-facts">
          <div><dt>Số hồ sơ</dt><dd>{show(certificate.documentNumber)}</dd></div>
          <div><dt>Đơn vị cấp / xác nhận</dt><dd>{show(certificate.issuer)}</dd></div>
          <div><dt>Ngày cấp</dt><dd><CalendarDays size={14}/>{dateText(certificate.issuedAt)}</dd></div>
          <div><dt>Ngày hết hiệu lực</dt><dd><CalendarDays size={14}/>{dateText(certificate.expiresAt)}</dd></div>
        </dl>
      </article> : <p className="ingredient-trace-docs-empty">Chưa có hồ sơ ATTP được lưu trong API cho nhà cung cấp này.</p>}
      <div className="ingredient-license-note"><Info size={16}/><span>
        Hồ sơ là dữ liệu do đơn vị tải lên. Không mặc nhiên được xác minh hoặc chứng nhận nguyên liệu an toàn.
      </span></div>
    </section>
    <section className="ingredient-trace-content">
      <h3><FileSearch size={18}/> Nguồn gốc & lô kho</h3>
      <dl>
        <div><dt>Mã lô</dt><dd>{show(match?.lot.lotCode)}</dd></div>
        <div><dt>Mã nguyên liệu trong kho</dt><dd>{show(match?.lot.ingredientId)}</dd></div>
        <div><dt>Nguyên liệu</dt><dd>{show(match?.lot.ingredient.name)}</dd></div>
        <div><dt>Kho tiếp nhận</dt><dd>{show(match?.kitchen.name)}</dd></div>
        <div><dt>Ngày nhập kho</dt><dd><CalendarDays size={14}/>{dateText(match?.lot.receivedAt)}</dd></div>
        <div><dt>Hạn sử dụng</dt><dd><CalendarDays size={14}/>{dateText(match?.lot.expiryDate)}</dd></div>
        <div><dt>Trạng thái kho</dt><dd>{match?.lot.status ?? 'Chưa cập nhật'}</dd></div>
        <div><dt>Vị trí lưu kho</dt><dd>{show(match?.lot.storageLocation)}</dd></div>
      </dl>
      <div className="ingredient-trace-status"><Info size={16}/>
        {match ? 'Đã đối chiếu mã lô với dữ liệu kho qua API. Chưa chứng minh lô đã được sử dụng để chế biến món ăn.'
          : 'Chưa đối chiếu được nguyên liệu với một lô kho hợp lệ.'}
      </div>
    </section>
    <section className="ingredient-trace-content">
      <h3><ClipboardCheck size={18}/> Món ăn sử dụng nguyên liệu</h3>
      <dl>
        <div><dt>Tên món ăn</dt><dd>{show(dishName)}</dd></div>
        <div><dt>Nguyên liệu tra cứu</dt><dd>{name}</dd></div>
        <div><dt>Định lượng theo kế hoạch / suất</dt><dd>{record?.amountPerServing != null
          ? `${record.amountPerServing.toLocaleString('vi-VN')} ${record.unit}`
          : 'Chưa ghi nhận'}</dd></div>
        <div><dt>Lô thực tế đã sử dụng</dt><dd>Chưa xác nhận</dd></div>
      </dl>
    </section>
    <footer><span>Dữ liệu kho và chứng từ lấy từ API, giới hạn theo phân quyền. Định lượng món ăn chỉ là thông tin kế hoạch.</span>
      <button type="button" className="primary" onClick={onClose}>Đóng</button></footer>
  </dialog>
}
