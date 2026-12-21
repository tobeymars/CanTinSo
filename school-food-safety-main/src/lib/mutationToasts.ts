import { notifyError, notifySuccess } from './toast'

/** Show a toast only after a server-side data mutation is acknowledged.
 * This shared bridge covers different API clients without changing their error handling.
 * Ordinary reads, authentication, AI previews and file downloads are excluded.
 */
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
    if (!isMutation || !isApi || excluded) return original(input, init)
    try {
      const response = await original(input, init)
      if (response.ok) {
        notifySuccess(method === 'DELETE' ? 'Đã xóa thành công' : 'Thao tác thành công', 'Hệ thống đã ghi nhận thay đổi.')
      } else {
        const data = await response.clone().json().catch(() => null)
        const raw = data?.message
        const message = Array.isArray(raw) ? raw.join(', ') : typeof raw === 'string' ? raw : ''
        notifyError('Thao tác không thành công', message || `Máy chủ phản hồi lỗi ${response.status}.`)
      }
      return response
    } catch (error) {
      notifyError('Không thể kết nối máy chủ', error instanceof Error ? error.message : 'Vui lòng kiểm tra kết nối và thử lại.')
      throw error
    }
  }
}
