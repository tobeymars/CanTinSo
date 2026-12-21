import { recordActivity } from './activityClock'

export type ToastKind = 'success' | 'error' | 'info'
export type ToastMessage = { id: number; kind: ToastKind; title: string; detail?: string }
type Listener = (toast: ToastMessage) => void

const listeners = new Set<Listener>()
let sequence = 0
let previous = { key: '', time: 0 }

export function notify(kind: ToastKind, title: string, detail?: string) {
  if (typeof window === 'undefined') return
  const key = [kind, title, detail ?? ''].join('|')
  const time = Date.now()
  if (previous.key === key && time - previous.time < 1200) return
  previous = { key, time }
  if (kind === 'success') recordActivity('action', title)
  const message = { id: ++sequence, kind, title, detail }
  listeners.forEach(listener => listener(message))
}

export const notifySuccess = (title: string, detail?: string) => notify('success', title, detail)
export const notifyError = (title: string, detail?: string) => notify('error', title, detail)

export function subscribeToasts(listener: Listener) {
  listeners.add(listener)
  return () => { listeners.delete(listener) }
}
