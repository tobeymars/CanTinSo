import { useEffect, useMemo, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import {
  AlertCircle, CalendarDays, CheckCircle2, ChevronLeft, ChevronRight, Clock3,
  FileText, Image as ImageIcon, MessageCircle, MessageSquareText, RefreshCw,
  Search, Send, X,
} from 'lucide-react';
import {
  downloadKitchenExplanationDocument, listSchoolFeedback, replySchoolFeedback,
} from './lib/parentFeedbackApi';
import './SchoolFeedbackInbox.css';

type StatusFilter = 'ALL' | 'RECEIVED' | 'REPLIED';
type KindFilter = 'ALL' | 'MENU_SUGGESTION' | 'MEAL_QUALITY_REPORT';
const PAGE_SIZE = 6;
const kindName = (kind: string) => kind === 'MENU_SUGGESTION' ? 'Góp ý thực đơn' : 'Phản ánh chất lượng';
const formatTime = (date: string) => new Date(date).toLocaleString('vi-VN', {
  day: '2-digit', month: '2-digit', year: 'numeric', hour: '2-digit', minute: '2-digit',
});

export default function SchoolFeedbackInbox() {
  const qc = useQueryClient();
  const { data = [], isLoading, isError, error, isFetching, refetch } = useQuery({
    queryKey: ['school-parent-feedback'], queryFn: listSchoolFeedback,
    refetchInterval: 15000, staleTime: 5000,
  });
  const [sending, setSending] = useState<string | null>(null);
  const [notice, setNotice] = useState('');
  const [submitError, setSubmitError] = useState('');
  const [search, setSearch] = useState('');
  const [kind, setKind] = useState<KindFilter>('ALL');
  const [status, setStatus] = useState<StatusFilter>('ALL');
  const [page, setPage] = useState(1);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [reply, setReply] = useState('');
  const [downloading, setDownloading] = useState<string | null>(null);

  useEffect(() => {
    const refresh = () => { void qc.invalidateQueries({ queryKey: ['school-parent-feedback'] }); };
    window.addEventListener('cantinso:business-updated', refresh);
    return () => window.removeEventListener('cantinso:business-updated', refresh);
  }, [qc]);
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !sending) setSelectedId(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [sending]);

  const pending = data.filter(item => !item.reply).length;
  const replied = data.length - pending;
  const filtered = useMemo(() => data.filter(item => {
    const text = (item.content + ' ' + kindName(item.kind))
      .toLocaleLowerCase('vi');
    return (kind === 'ALL' || kind === item.kind)
      && (status === 'ALL' || (status === 'REPLIED' ? Boolean(item.reply) : !item.reply))
      && text.includes(search.trim().toLocaleLowerCase('vi'));
  }), [data, kind, status, search]);
  const pages = Math.max(1, Math.ceil(filtered.length / PAGE_SIZE));
  const currentPage = Math.min(page, pages);
  const visible = filtered.slice((currentPage - 1) * PAGE_SIZE, currentPage * PAGE_SIZE);
  const selected = data.find(item => item.id === selectedId);

  const resetPage = () => setPage(1);
  const open = (id: string) => {
    setSelectedId(id); setReply(''); setSubmitError('');
  };
  const close = () => {
    if (sending) return;
    setSelectedId(null); setReply(''); setSubmitError('');
  };
  const download = async (id: string, fileName: string) => {
    setDownloading(id); setSubmitError('');
    try { await downloadKitchenExplanationDocument(id, fileName); }
    catch (err) { setSubmitError(err instanceof Error ? err.message : 'Không thể tải văn bản giải trình.'); }
    finally { setDownloading(null); }
  };
  const send = async (event: React.FormEvent<HTMLFormElement>, id: string) => {
    event.preventDefault();
    const content = reply.trim();
    if (content.length < 5 || content.length > 3000) {
      setSubmitError('Phản hồi phải có từ 5 đến 3.000 ký tự.'); return;
    }
    if (!window.confirm('Xác nhận gửi phản hồi chính thức này đến phụ huynh?')) return;
    setSending(id); setSubmitError(''); setNotice('');
    try {
      await replySchoolFeedback(id, content);
      setNotice('Đã gửi phản hồi đến phụ huynh.');
      setSelectedId(null); setReply('');
      await qc.invalidateQueries({ queryKey: ['school-parent-feedback'] });
    } catch (err) {
      setSubmitError(err instanceof Error ? err.message : 'Không thể gửi phản hồi.');
    } finally { setSending(null); }
  };

  return <section className="card school-feedback-inbox">
    <header className="sf-header">
      <span className="sf-heading-icon"><MessageSquareText size={23}/></span>
      <div className="sf-heading-copy">
        <div className="section-kicker">LẮNG NGHE ĐỂ TỐT HƠN</div>
        <h2>Hộp tiếp nhận ý kiến</h2>
        <p>Tiếp nhận phản ánh phụ huynh, xem giải trình từ bếp và gửi phản hồi chính thức.</p>
      </div>
      <button className="sf-refresh" type="button" disabled={isFetching}
        onClick={() => void refetch()}><RefreshCw size={16}/> Làm mới</button>
    </header>

    <div className="sf-summary" aria-label="Thống kê phản ánh">
      <div><span className="sf-summary-icon"><MessageCircle size={18}/></span>
        <div><strong>{isLoading || isError ? '—' : data.length}</strong><small>Tổng ý kiến</small></div></div>
      <div><span className="sf-summary-icon"><Clock3 size={18}/></span>
        <div><strong>{isLoading || isError ? '—' : pending}</strong><small>Chờ phản hồi</small></div></div>
      <div><span className="sf-summary-icon"><CheckCircle2 size={18}/></span>
        <div><strong>{isLoading || isError ? '—' : replied}</strong><small>Đã phản hồi</small></div></div>
    </div>

    {notice && <p role="status" className="sf-message sf-message-success"><CheckCircle2 size={17}/>{notice}
      <button type="button" onClick={() => setNotice('')} aria-label="Đóng thông báo"><X size={16}/></button></p>}
    {submitError && !selected && <p role="alert" className="sf-message sf-message-error"><AlertCircle size={17}/>{submitError}
      <button type="button" onClick={() => setSubmitError('')} aria-label="Đóng lỗi"><X size={16}/></button></p>}

    <div className="sf-toolbar">
      <label className="sf-search"><span>Tìm kiếm ý kiến</span>
        <div><Search size={17}/><input type="search" value={search} placeholder="Tìm theo nội dung, loại phản ánh..."
          onChange={event => { setSearch(event.target.value); resetPage(); }}/></div>
      </label>
      <label><span>Loại ý kiến</span><select value={kind}
        onChange={event => { setKind(event.target.value as KindFilter); resetPage(); }}>
        <option value="ALL">Tất cả loại</option>
        <option value="MENU_SUGGESTION">Góp ý thực đơn</option>
        <option value="MEAL_QUALITY_REPORT">Phản ánh chất lượng</option>
      </select></label>
      <label><span>Trạng thái</span><select value={status}
        onChange={event => { setStatus(event.target.value as StatusFilter); resetPage(); }}>
        <option value="ALL">Tất cả trạng thái</option>
        <option value="RECEIVED">Chờ phản hồi</option>
        <option value="REPLIED">Đã phản hồi</option>
      </select></label>
    </div>

    <div className="sf-list-heading">
      <h3>Danh sách phản ánh</h3><span>{filtered.length} ý kiến</span>
    </div>
    {isLoading ? <div className="sf-empty" role="status">Đang tải ý kiến từ hệ thống…</div>
      : isError ? <div className="sf-empty" role="alert">
        <AlertCircle size={28}/><strong>Không tải được danh sách</strong>
        <p>{error instanceof Error ? error.message : 'Vui lòng kiểm tra kết nối API.'}</p>
        <button className="sf-outline" onClick={() => void refetch()}>Thử lại</button>
      </div>
      : !visible.length ? <div className="sf-empty"><MessageCircle size={29}/>
        <strong>{data.length ? 'Không có ý kiến phù hợp' : 'Chưa có ý kiến từ phụ huynh'}</strong>
        <p>{data.length ? 'Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm.' : 'Các phản ánh gửi đến trường sẽ xuất hiện ở đây.'}</p>
      </div>
      : <div className="sf-record-list">{visible.map(item => <article className="sf-record" key={item.id}>
        <div className="sf-record-main">
          <div className="sf-record-meta">
            <span className="sf-kind">{kindName(item.kind)}</span>
            <span className={'sf-state ' + (item.reply ? 'is-replied' : 'is-pending')}>
              {item.reply ? <CheckCircle2 size={13}/> : <Clock3 size={13}/>}
              {item.reply ? 'Đã phản hồi' : 'Chờ phản hồi'}
            </span>
          </div>
          <p className="sf-record-content">{item.content}</p>
          <div className="sf-record-foot">
            <span><CalendarDays size={14}/>{formatTime(item.createdAt)}</span>
            {item.attachments.length > 0 && <span><ImageIcon size={14}/>{item.attachments.length} ảnh đính kèm</span>}
            {!!item.kitchenExplanations?.length && <span><FileText size={14}/>Có giải trình từ bếp</span>}
          </div>
        </div>
        {item.attachments[0] && <div className="sf-record-thumb">
          <img src={item.attachments[0].dataUrl} alt="Ảnh minh chứng của phản ánh"/>
        </div>}
        <button type="button" className="sf-record-action" onClick={() => open(item.id)}>
          {item.reply ? 'Xem chi tiết' : 'Xem & phản hồi'} <span aria-hidden="true">→</span>
        </button>
      </article>)}</div>}
    {!isLoading && !isError && filtered.length > 0 &&
      <nav className="sf-pagination" aria-label="Phân trang danh sách phản ánh">
        <span>Hiển thị {(currentPage - 1) * PAGE_SIZE + 1}–{Math.min(currentPage * PAGE_SIZE, filtered.length)} / {filtered.length}</span>
        <div>
          <button type="button" disabled={currentPage <= 1} aria-label="Trang trước"
            onClick={() => setPage(value => value - 1)}><ChevronLeft size={18}/></button>
          <strong>Trang {currentPage}/{pages}</strong>
          <button type="button" disabled={currentPage >= pages} aria-label="Trang sau"
            onClick={() => setPage(value => value + 1)}><ChevronRight size={18}/></button>
        </div>
      </nav>}

    {selected && <div className="sf-backdrop" role="presentation"
      onMouseDown={event => { if (event.target === event.currentTarget) close(); }}>
      <section className="sf-dialog" role="dialog" aria-modal="true" aria-labelledby="sf-dialog-title">
        <header className="sf-dialog-header">
          <div><span className="section-kicker">HỒ SƠ PHẢN ÁNH CỦA PHỤ HUYNH</span>
            <h3 id="sf-dialog-title">{kindName(selected.kind)}</h3>
            <p>{formatTime(selected.createdAt)}</p></div>
          <button type="button" aria-label="Đóng" onClick={close} disabled={sending !== null}><X size={20}/></button>
        </header>
        <div className="sf-dialog-body">
          <section className="sf-detail-block"><h4>Nội dung phụ huynh gửi</h4>
            <p className="sf-detail-content">{selected.content}</p>
            {selected.attachments.length > 0 && <div className="sf-photo-grid">
              {selected.attachments.map((photo, index) => <a key={photo.id}
                href={photo.dataUrl} target="_blank" rel="noopener noreferrer" aria-label={'Xem ảnh đính kèm ' + (index + 1)}>
                <img src={photo.dataUrl} alt={photo.name || 'Ảnh đính kèm ' + (index + 1)}/>
              </a>)}
            </div>}
          </section>
          {!!selected.kitchenExplanations?.length && <section className="sf-detail-block sf-kitchen-notes">
            <h4><FileText size={17}/> Giải trình nghiệp vụ từ bếp</h4>
            {selected.kitchenExplanations.map(note => <div className="sf-kitchen-note" key={note.id}>
              <strong>{note.kitchen.name}</strong>
              <small>{note.author.fullName} · {formatTime(note.createdAt)}</small>
              {note.fileName && <button type="button" className="sf-outline" disabled={downloading !== null}
                onClick={() => void download(note.id, note.fileName!)}>
                <FileText size={16}/>{downloading === note.id ? 'Đang tải…' : 'Tải văn bản Word: ' + note.fileName}
              </button>}
              {note.content && <p>{note.content}</p>}
            </div>)}
            <p className="sf-help">Giải trình của bếp là thông tin nội bộ để BGH xem xét, không tự động gửi cho phụ huynh.</p>
          </section>}
          <section className="sf-detail-block sf-reply-block">
            <h4><MessageSquareText size={17}/> Phản hồi chính thức của BGH</h4>
            {selected.reply ? <div className="sf-existing-reply"><CheckCircle2 size={18}/>
              <div><strong>Đã phản hồi phụ huynh</strong><p>{selected.reply}</p>
                {selected.repliedAt && <small>{formatTime(selected.repliedAt)}</small>}</div>
            </div> : <form className="sf-reply-form" onSubmit={event => void send(event, selected.id)}>
              <label htmlFor="sf-reply">Nội dung phản hồi <span>*</span></label>
              <textarea id="sf-reply" name="reply" value={reply} minLength={5} maxLength={3000} required rows={5}
                onChange={event => setReply(event.target.value)} placeholder="Ghi rõ kết quả tiếp nhận, hướng xử lý và phản hồi gửi phụ huynh…"/>
              <div className="sf-reply-info"><small>{reply.trim().length}/3.000 ký tự</small>
                <span>Phản hồi sẽ được gửi chính thức đến phụ huynh.</span></div>
              {submitError && <p className="sf-message sf-message-error" role="alert"><AlertCircle size={16}/>{submitError}</p>}
              <button type="submit" className="sf-submit" disabled={sending !== null || reply.trim().length < 5}>
                <Send size={16}/>{sending === selected.id ? 'Đang gửi…' : 'Gửi phản hồi'}
              </button>
            </form>}
          </section>
          {submitError && selected.reply && <p className="sf-message sf-message-error" role="alert">{submitError}</p>}
        </div>
        <footer className="sf-dialog-footer"><button className="sf-outline" onClick={close} disabled={sending !== null}>Đóng</button></footer>
      </section>
    </div>}
  </section>;
}
