import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { Clock3, X } from 'lucide-react'
import { formatActivityTime, readActivity, subscribeActivity } from '../lib/activityClock'
import type { ActivityEntry } from '../lib/activityClock'
import './ActivityClock.css'

/** Session timestamps. Never present a successful read as a server-side modification. */
export default function ActivityClock() {
  const [entries, setEntries] = useState<ActivityEntry[]>(readActivity)
  const [open, setOpen] = useState(false)
  useEffect(() => subscribeActivity(() => setEntries(readActivity())), [])
  useEffect(() => {
    if (!open) return
    const onKey = (event: KeyboardEvent) => { if (event.key === 'Escape') setOpen(false) }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [open])
  const lastSync = entries.find(item => item.kind === 'sync')
  const lastAction = entries.find(item => item.kind === 'action')
  const latest = entries[0]
  return <>
    <button type="button" className="activity-clock" aria-haspopup="dialog" aria-expanded={open}
      onClick={() => setOpen(true)} title="Xem giờ đồng bộ và hoạt động gần đây">
      <Clock3 size={13} aria-hidden="true"/>
      <span>{latest ? (latest.kind === 'action' ? 'Thao tác ' : 'Đồng bộ ') + formatActivityTime(latest.at) : 'Chưa đồng bộ'}</span>
    </button>
    {open && createPortal(<div className="activity-clock__backdrop" onMouseDown={event => { if (event.target === event.currentTarget) setOpen(false) }}>
      <section role="dialog" aria-modal="true" aria-label="Thời gian cập nhật hệ thống" className="activity-clock__panel">
        <div className="activity-clock__heading"><strong>Hoạt động trong phiên đăng nhập</strong>
          <button type="button" autoFocus aria-label="Đóng lịch sử" onClick={() => setOpen(false)}><X size={18}/></button>
        </div>
        <div className="activity-clock__overview">
          <span>Dữ liệu tải thành công</span><b>{lastSync ? formatActivityTime(lastSync.at) : 'Chưa có'}</b>
          <span>Thao tác lưu thành công</span><b>{lastAction ? formatActivityTime(lastAction.at) : 'Chưa có'}</b>
        </div>
        <strong className="activity-clock__history-heading">Lịch sử gần đây</strong>
        {entries.length ? <ol>{entries.slice(0,12).map((entry,i) =>
          <li key={entry.at+'-'+i}><span>{entry.title}</span><time dateTime={new Date(entry.at).toISOString()}>{formatActivityTime(entry.at)}</time></li>
        )}</ol> : <p>Chưa có dữ liệu cập nhật trong phiên.</p>}
        <small>Lịch sử lưu trên trình duyệt trong phiên đăng nhập; không thay thế nhật ký kiểm toán trên máy chủ.</small>
      </section>
    </div>, document.body)}
  </>
}
