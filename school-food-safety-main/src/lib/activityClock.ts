import { getStoredUser } from './authApi'

export type ActivityEntry = { at: number; kind: 'action' | 'sync'; title: string }
const EVENT = 'cantinso-activity-updated'
const MAX_ENTRIES = 30
const key = () => 'cantinso-activity-v1:' + (getStoredUser()?.id ?? 'guest')

export function readActivity(): ActivityEntry[] {
  if (typeof window === 'undefined') return []
  try {
    const parsed: unknown = JSON.parse(sessionStorage.getItem(key()) ?? '[]')
    if (!Array.isArray(parsed)) return []
    return parsed.filter((entry): entry is ActivityEntry =>
      typeof entry === 'object' && entry !== null &&
      typeof entry.at === 'number' && Number.isFinite(entry.at) &&
      (entry.kind === 'sync' || entry.kind === 'action') &&
      typeof entry.title === 'string').slice(0, MAX_ENTRIES)
  } catch { return [] }
}

/** Client-side display history, not a substitute for server audit records. */
export function recordActivity(kind: ActivityEntry['kind'], title: string) {
  if (typeof window === 'undefined' || !getStoredUser()) return
  const at = Date.now()
  const entries = readActivity()
  // Background polling may refresh often; keep a recent sync stamp without
  // pushing every polling response into the history.
  if (kind === 'sync' && entries.some(item => item.kind === 'sync' && at - item.at < 10000)) return
  const next = [{at, kind, title}, ...entries].slice(0, MAX_ENTRIES)
  try { sessionStorage.setItem(key(), JSON.stringify(next)) } catch { /* Storage may be blocked. */ }
  window.dispatchEvent(new Event(EVENT))
}

export function subscribeActivity(listener: () => void) {
  window.addEventListener(EVENT, listener)
  return () => window.removeEventListener(EVENT, listener)
}

export function formatActivityTime(at: number) {
  return new Intl.DateTimeFormat('vi-VN', {
    timeZone: 'Asia/Ho_Chi_Minh', hour: '2-digit', minute: '2-digit',
    second: '2-digit', day: '2-digit', month: '2-digit', year: 'numeric',
    hour12: false,
  }).format(new Date(at))
}
