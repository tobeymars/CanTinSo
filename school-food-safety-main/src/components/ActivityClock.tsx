import { useEffect, useState } from 'react'
import { Clock3 } from 'lucide-react'
import { formatActivityTime, readActivity, subscribeActivity } from '../lib/activityClock'
import type { ActivityEntry } from '../lib/activityClock'
import './ActivityClock.css'

/** Data is refreshed on successful API responses. Writes appear only after success. */
export default function ActivityClock() {
  const [entries, setEntries] = useState<ActivityEntry[]>(readActivity)
  useEffect(() => subscribeActivity(() => setEntries(readActivity())), [])
  const lastSync = entries.find(item => item.kind === 'sync')
  const lastAction = entries.find(item => item.kind === 'action')
  const latest = entries[0]
  return <details className="activity-clock">
    <summary aria-label="Xem thời gian đồng bộ và lịch sử thao tác">
      <Clock3 size={13} aria-hidden="true"/>
      <span>{latest ? (latest.kind === 'action' ? 'Thao tác ' : 'Đồng bộ ') + formatActivityTime(latest.at) : 'Chưa đồng bộ'}</span>
    </summary>
    <div className="activity-clock__panel">
      <strong>Hoạt động trong phiên đăng nhập</strong>
      <div className="activity-clock__overview">
        <span>Dữ liệu tải thành công</span><b>{lastSync ? formatActivityTime(lastSync.at) : 'Chưa có'}</b>
        <span>Thao tác lưu thành công</span><b>{lastAction ? formatActivityTime(lastAction.at) : 'Chưa có'}</b>
      </div>
      <strong className="activity-clock__history-heading">Lịch sử gần đây</strong>
      {entries.length ? <ol>{entries.slice(0,12).map((entry,i) =>
        <li key={entry.at+'-'+i}><span>{entry.title}</span><time dateTime={new Date(entry.at).toISOString()}>{formatActivityTime(entry.at)}</time></li>
      )}</ol> : <p>Chưa có dữ liệu cập nhật trong phiên.</p>}
      <small>Lịch sử hiển thị trên trình duyệt trong phiên đăng nhập; không thay thế nhật ký kiểm toán trên máy chủ.</small>
    </div>
  </details>
}
