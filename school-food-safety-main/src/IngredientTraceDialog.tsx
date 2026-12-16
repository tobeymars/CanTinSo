import { useEffect, useRef } from 'react'
import { useQuery } from '@tanstack/react-query'
import { CalendarDays, ClipboardCheck, FileSearch, Info, MapPin, Package, Phone, ShieldCheck, Truck, X } from 'lucide-react'
import type { DishIngredientRecord } from './lib/boardingMenu'
import type { InventoryItem } from './lib/inventory'
import { getPublicIngredientTrace } from './lib/supplyApi'
import './IngredientTraceDialog.css'

const show = (value?: string | null) => value?.trim() || 'Chưa cập nhật'
const dateText = (value?: string | null) => value ? new Date(value).toLocaleDateString('vi-VN') : 'Chưa ghi nhận'

export default function IngredientTraceDialog({ record, stockItem, dishName, onClose }: {
  record?: DishIngredientRecord
  stockItem?: InventoryItem
  dishName?: string
  onClose: () => void
}) {
  const node = useRef<HTMLDialogElement>(null)
  useEffect(() => { const dialog = node.current; dialog?.showModal(); return () => { if (dialog?.open) dialog.close() } }, [])
  const lotCode = record?.lotCode?.trim() || stockItem?.lotCode?.trim() || ''
  const name = record?.name || stockItem?.ingredientName || 'Nguyên liệu'
  const trace = useQuery({
    queryKey: ['public-ingredient-trace', lotCode, name],
    queryFn: () => getPublicIngredientTrace(lotCode, name),
    enabled: !!lotCode && !!name,
    retry: false,
  })
  const found = trace.data?.status === 'FOUND' ? trace.data : null
  const supplier = found?.supplier
  const lot = found?.lot
  const certificate = found?.certificate
  const message = !lotCode ? 'Thực đơn hiện chỉ có tên nguyên liệu và định lượng dự kiến, chưa liên kết mã lô xuất kho. Cần bếp ghi nhận phiếu xuất kho cho đúng trường, ngày và bữa ăn để có thể truy xuất nguồn gốc.'
    : trace.data?.status === 'AMBIGUOUS' ? 'Có nhiều lô trùng mã và tên nguyên liệu; cần mã lô duy nhất.'
    : trace.data?.status === 'NOT_FOUND' ? 'Chưa tìm thấy phiếu xuất kho được phép truy xuất cho lô nguyên liệu này.'
    : null

  return <dialog ref={node} className="ingredient-trace-dialog" aria-label={`Hồ sơ nguyên liệu ${name}`}
    onCancel={event => { event.preventDefault(); onClose() }}
    onClick={event => { if (event.target === event.currentTarget) onClose() }}>
    <div className="ingredient-trace-head">
      <div><span className="section-kicker">HỒ SƠ NGUYÊN LIỆU · API</span><h2>{name}</h2><p>Thông tin truy xuất theo phiếu xuất kho đã ghi nhận</p></div>
      <button type="button" aria-label="Đóng" className="icon-button" onClick={onClose}><X/></button>
    </div>
    <div className="ingredient-trace-journey">
      <span><Truck size={20}/> Nhà cung cấp</span><span>→</span>
      <span><Package size={20}/> Lô kho</span><span>→</span>
      <span><ClipboardCheck size={20}/> Món ăn</span>
    </div>
    {trace.isPending && !!lotCode && <p className="ingredient-trace-feedback" role="status">Đang truy xuất hồ sơ từ API…</p>}
    {trace.isError && <p className="ingredient-trace-feedback" role="alert">
      Không truy xuất được hồ sơ: {trace.error instanceof Error ? trace.error.message : 'Lỗi kết nối API.'}
    </p>}
    {message && !trace.isError && <p className="ingredient-trace-feedback">{message}</p>}
    {found && <section className="ingredient-trace-content">
      <h3><Truck size={18}/> Nhà cung cấp</h3>
      <dl>
        <div><dt>Tên đơn vị</dt><dd>{show(supplier?.name)}</dd></div>
        <div><dt>Mã nhà cung cấp</dt><dd>{show(supplier?.code)}</dd></div>
        <div><dt>Địa chỉ</dt><dd><MapPin size={14}/>{show(supplier?.address)}</dd></div>
        <div><dt>Điện thoại</dt><dd><Phone size={14}/>{show(supplier?.phone)}</dd></div>
      </dl>
    </section>}
    {found && <section className="ingredient-trace-content ingredient-license-section">
      <div className="ingredient-license-heading"><h3><ShieldCheck size={18}/> Hồ sơ giấy phép nhà cung cấp</h3><span>API</span></div>
      {certificate ? <article className="ingredient-license-card">
        <div className="ingredient-license-title">
          <span className="ingredient-license-icon"><ShieldCheck size={21}/></span>
          <div><small>HỒ SƠ KHAI BÁO · CHƯA XÁC MINH</small><h4>{certificate.filename}</h4></div>
          <span className="ingredient-license-status"><Info size={13}/> Chưa xác minh</span>
        </div>
        <dl className="ingredient-license-facts">
          <div><dt>Số hồ sơ</dt><dd>{show(certificate.documentNumber)}</dd></div>
          <div><dt>Đơn vị cấp / xác nhận</dt><dd>{show(certificate.issuer)}</dd></div>
          <div><dt>Ngày cấp</dt><dd><CalendarDays size={14}/>{dateText(certificate.issuedAt)}</dd></div>
          <div><dt>Ngày hết hiệu lực</dt><dd><CalendarDays size={14}/>{dateText(certificate.expiresAt)}</dd></div>
        </dl>
      </article> : <p className="ingredient-trace-docs-empty">Chưa có hồ sơ ATTP được liên kết và phép công khai cho lô này.</p>}
      <div className="ingredient-license-note"><Info size={16}/><span>Hồ sơ do đơn vị tải lên, chưa mặc nhiên được xác minh hoặc chứng nhận an toàn thực phẩm.</span></div>
    </section>}
    {found && <section className="ingredient-trace-content">
      <h3><FileSearch size={18}/> Nguồn gốc & lô kho</h3>
      <dl>
        <div><dt>Mã lô</dt><dd>{show(lot?.lotCode)}</dd></div>
        <div><dt>Mã nguyên liệu</dt><dd>{show(lot?.ingredientCode)}</dd></div>
        <div><dt>Nguyên liệu</dt><dd>{show(lot?.ingredientName)}</dd></div>
        <div><dt>Bếp xuất kho</dt><dd>{show(lot?.kitchenName)}</dd></div>
        <div><dt>Ngày nhập kho</dt><dd>{dateText(lot?.receivedAt)}</dd></div>
        <div><dt>Hạn sử dụng</dt><dd>{dateText(lot?.expiryDate)}</dd></div>
      </dl>
      <div className="ingredient-trace-status"><Info size={16}/>
        {found ? 'Đã có phiếu xuất kho liên quan trong hệ thống. Chưa xác nhận lô đã được chế biến thành món cụ thể.'
          : 'Chưa có bằng chứng xuất kho đối chiếu được với nguyên liệu đang xem.'}
      </div>
    </section>}
    <section className="ingredient-trace-content">
      <h3><ClipboardCheck size={18}/> Món ăn sử dụng nguyên liệu</h3>
      <dl>
        <div><dt>Tên món ăn theo thực đơn</dt><dd>{show(dishName)}</dd></div>
        <div><dt>Nguyên liệu</dt><dd>{name}</dd></div>
        <div><dt>Định lượng theo kế hoạch / suất</dt><dd>{record?.amountPerServing != null
          ? `${record.amountPerServing.toLocaleString('vi-VN')} ${record.unit}` : 'Chưa ghi nhận'}</dd></div>
        <div><dt>Xác nhận sử dụng lô trong món</dt><dd>Chưa xác nhận</dd></div>
      </dl>
    </section>
    <footer><span>Chỉ hiển thị dữ liệu truy xuất được phép công khai theo phiếu xuất kho; không hiển thị tồn kho hoặc chứng từ nội bộ.</span>
      <button type="button" className="primary" onClick={onClose}>Đóng</button></footer>
  </dialog>
}
