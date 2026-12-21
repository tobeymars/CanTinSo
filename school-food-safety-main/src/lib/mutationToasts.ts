import { notifyError, notifySuccess } from './toast'
import { recordActivity } from './activityClock'

/** Show a toast only after a server-side data mutation is acknowledged.
 * This shared bridge covers different API clients without changing their error handling.
 * Ordinary reads, authentication, AI previews and file downloads are excluded.
 */

/** Action-specific copy; avoid claiming a workflow is complete when only a request was saved. */
export function mutationMessage(pathname: string, method: string): {title:string;detail?:string} {
  const path = pathname.toLowerCase()
  if (/\/meal-plans\/[^/]+\/qr\/issue$/.test(path)) return {title:'Đã phát hành mã QR',detail:'Mã truy xuất món ăn đã được tạo theo thực đơn.'}
  if (/\/meal-plans\/[^/]+\/qr\/revoke$/.test(path)) return {title:'Đã thu hồi mã QR',detail:'Mã đã thu hồi không còn hiệu lực.'}
  if (/\/meal-plans\/[^/]+\/approve$/.test(path)) return {title:'Đã phê duyệt thực đơn',detail:'Phiên bản thực đơn đã được cập nhật.'}
  if (/\/meal-plans\/[^/]+\/(?:return|reject)$/.test(path)) return {title:'Đã trả thực đơn để điều chỉnh'}
  if (path.includes('/meal-plans/') && path.endsWith('/parent-choice')) return {title:'Đã lưu lựa chọn món ăn'}
  if (path.includes('/meal-plans')) return {title:'Đã cập nhật thực đơn',detail:'Thông tin đã được lưu trên hệ thống.'}
  if (path.includes('/supervision/')) return {title:'Đã lưu hồ sơ giám sát',detail:'Kết quả đã được ghi nhận vào lịch sử bữa ăn.'}
  if (/\/purchase-receipts$/.test(path)) return {title:'Đã lập phiếu nhập kho',detail:'Phiếu và thông tin nguyên liệu đã được lưu.'}
  if (/\/vouchers\/[^/]+\/returns$/.test(path)) return {title:'Đã ghi nhận nhập hoàn nguyên liệu'}
  if (/\/lots\/[^/]+\/issues$/.test(path)) return {title:'Đã ghi sổ phiếu xuất kho'}
  if (/\/disposals\/[^/]+\/complete$/.test(path)) return {title:'Đã hoàn tất xử lý nguyên liệu'}
  if (path.includes('/disposals')) return {title:method==='DELETE'?'Đã xóa chứng từ xử lý':'Đã lưu hồ sơ xử lý nguyên liệu'}
  if (/\/lots\/[^/]+\/status$/.test(path)) return {title:'Đã cập nhật trạng thái lô nguyên liệu'}
  if (path.includes('/suppliers')) return {title:method==='DELETE'?'Đã xóa thông tin nhà cung cấp':'Đã cập nhật thông tin nhà cung cấp'}
  if (path.includes('/payments')) return {title:'Đã cập nhật thanh toán'}
  if (path.includes('/supply/')) return {title:method==='DELETE'?'Đã xóa dữ liệu kho':'Đã cập nhật dữ liệu kho'}
  if (method==='DELETE') return {title:'Đã xóa dữ liệu'}
  return {title:'Đã lưu thay đổi'}
}

export function installMutationToasts() {
  if (typeof window === 'undefined') return
  const original = window.fetch.bind(window)
  window.fetch = async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    const request = input instanceof Request ? input : null
    const method = (init?.method ?? request?.method ?? 'GET').toUpperCase()
    const target = request?.url ?? String(input)
    let pathname: string
    try { pathname = new URL(target, window.location.href).pathname } catch { return original(input, init) }
    const isMutation = ['POST', 'PUT', 'PATCH', 'DELETE'].includes(method)
    const isApi = pathname.includes('/api/v1/')
    const excluded = /\/(?:auth|ai-suggestions)(?:\/|$)|\/download(?:\/|$)|\/preview(?:\/|$)/i.test(pathname)
    if (!isApi || excluded || /\/(?:stream|events)(?:\/|$)/i.test(pathname)) return original(input, init)
    if (!isMutation) {
      const response = await original(input, init)
      if (response.ok && method === 'GET' && (init?.headers || request?.headers)) recordActivity('sync', 'Đồng bộ dữ liệu hệ thống')
      return response
    }
    try {
      const response = await original(input, init)
      if (response.ok) {
        const copy = mutationMessage(pathname, method)
        recordActivity('action', copy.title)
        notifySuccess(copy.title, copy.detail)
      } else {
        const data = await response.clone().json().catch(() => null)
        const raw = data?.message
        const message = Array.isArray(raw) ? raw.join(', ') : typeof raw === 'string' ? raw : ''
        notifyError('Không thể hoàn tất yêu cầu', message || `Máy chủ phản hồi lỗi ${response.status}.`)
      }
      return response
    } catch (error) {
      notifyError('Không thể kết nối máy chủ', error instanceof Error ? error.message : 'Vui lòng kiểm tra kết nối và thử lại.')
      throw error
    }
  }
}
