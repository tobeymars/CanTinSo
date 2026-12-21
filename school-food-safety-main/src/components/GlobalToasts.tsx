import { useEffect, useState } from 'react'
import { AlertCircle, CheckCircle2, Info, X } from 'lucide-react'
import { subscribeToasts } from '../lib/toast'
import type { ToastMessage } from '../lib/toast'
import './GlobalToasts.css'

export default function GlobalToasts() {
  const [items, setItems] = useState<ToastMessage[]>([])
  useEffect(() => {
    const timers = new Map<number, ReturnType<typeof setTimeout>>()
    const unsubscribe = subscribeToasts(message => {
      setItems(current => [...current.slice(-3), message])
      const timer = setTimeout(() => {
        setItems(current => current.filter(item => item.id !== message.id))
        timers.delete(message.id)
      }, message.kind === 'error' ? 6500 : 4200)
      timers.set(message.id, timer)
    })
    return () => { unsubscribe(); timers.forEach(timer => clearTimeout(timer)) }
  }, [])
  return <div className="global-toast-stack" aria-label="Thông báo hệ thống">
    {items.map(item => <div key={item.id} className={`global-toast global-toast--${item.kind}`}
      role={item.kind === 'error' ? 'alert' : 'status'}>
      <span className="global-toast__icon">{item.kind === 'success' ? <CheckCircle2 size={19}/> : item.kind === 'error' ? <AlertCircle size={19}/> : <Info size={19}/>}</span>
      <span className="global-toast__body"><strong>{item.title}</strong>{item.detail && <small>{item.detail}</small>}</span>
      <button type="button" aria-label="Đóng thông báo" onClick={() => setItems(current => current.filter(row => row.id !== item.id))}><X size={16}/></button>
    </div>)}
  </div>
}
