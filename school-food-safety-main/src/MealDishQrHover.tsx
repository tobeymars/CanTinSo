import { useEffect, useRef, useState, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { QRCodeSVG } from 'qrcode.react';
import { ExternalLink, QrCode } from 'lucide-react';
import './MealDishQrHover.css';

type Props = {
  itemId: string;
  ageGroupId: string;
  dishName: string;
  children: ReactNode;
};

const POPUP_WIDTH = 265;
const POPUP_HEIGHT = 331;

/** One shared preview for guardians, school leaders and ward administrators.
 * The URL identifies a published recipe revision, never a student or a choice.
 * Portaling avoids clipping inside the horizontally scrolling weekly table.
 */
export default function MealDishQrHover({ itemId, ageGroupId, dishName, children }: Props) {
  const anchor = useRef<HTMLDivElement>(null);
  const tooltip = useRef<HTMLDivElement>(null);
  const hideTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const [visible, setVisible] = useState(false);
  const [position, setPosition] = useState({ top: 0, left: 0 });
  const url = typeof window === 'undefined' ? '' :
    window.location.origin + '/truy-xuat-mon/' + encodeURIComponent(itemId) + '/' + encodeURIComponent(ageGroupId);

  const clearTimer = () => {
    if (hideTimer.current !== null) {
      clearTimeout(hideTimer.current);
      hideTimer.current = null;
    }
  };
  const open = () => {
    clearTimer();
    if (!anchor.current) return;
    const box = anchor.current.getBoundingClientRect();
    const spaceRight = window.innerWidth - box.right;
    const preferredLeft = spaceRight >= POPUP_WIDTH + 12
      ? box.right + 10 : box.left - POPUP_WIDTH - 10;
    setPosition({
      left: Math.max(8, Math.min(preferredLeft, window.innerWidth - POPUP_WIDTH - 8)),
      top: Math.max(8, Math.min(box.top, window.innerHeight - POPUP_HEIGHT - 8)),
    });
    setVisible(true);
  };
  const scheduleHide = () => {
    clearTimer();
    hideTimer.current = setTimeout(() => setVisible(false), 130);
  };

  useEffect(() => {
    const dismissOnScroll = () => setVisible(false);
    window.addEventListener('scroll', dismissOnScroll, true);
    window.addEventListener('resize', dismissOnScroll);
    return () => {
      if (hideTimer.current !== null) clearTimeout(hideTimer.current);
      window.removeEventListener('scroll', dismissOnScroll, true);
      window.removeEventListener('resize', dismissOnScroll);
    };
  }, []);

  if (!itemId || !ageGroupId) return <>{children}</>;
  return <>
    <div className="meal-dish-qr-anchor" ref={anchor}
      tabIndex={0} aria-label={dishName + '. Rê chuột hoặc nhấn Enter để xem mã QR truy xuất'}
      onMouseEnter={open} onMouseLeave={scheduleHide}
      onClick={open} onFocus={open} onBlur={event => {
        const next = event.relatedTarget as Node | null;
        if (next && (anchor.current?.contains(next) || tooltip.current?.contains(next))) return;
        scheduleHide();
      }}
      onKeyDown={event => {
        if (event.key === 'Escape') { clearTimer(); setVisible(false); }
        if (event.key === 'Enter') { event.preventDefault(); open(); }
      }}>
      {children}
      <span className="meal-dish-qr-hint" aria-hidden="true"><QrCode size={13}/></span>
    </div>
    {visible && typeof document !== 'undefined' && createPortal(
      <div ref={tooltip} className="meal-dish-qr-tooltip"
        role="dialog" aria-label={'Mã QR truy xuất ' + dishName}
        style={{ position: 'fixed', top: position.top, left: position.left }}
        onMouseEnter={clearTimer} onMouseLeave={scheduleHide}
        onFocus={clearTimer}
        onBlur={event => {
          const next = event.relatedTarget as Node | null;
          if (next && (tooltip.current?.contains(next) || anchor.current?.contains(next))) return;
          scheduleHide();
        }}>
        <div className="meal-dish-qr-tooltip__heading"><QrCode size={16}/><strong>Truy xuất món ăn</strong></div>
        <p title={dishName}>{dishName}</p>
        <div className="meal-dish-qr-tooltip__code">
          <QRCodeSVG value={url} size={150} level="M" bgColor="#FFFFFF" fgColor="#123354"
            marginSize={1} title={'Quét để xem món ' + dishName}/>
        </div>
        <small>Quét mã để xem nguyên liệu, định lượng và dinh dưỡng theo nhóm tuổi.</small>
        <a href={url} target="_blank" rel="noopener noreferrer" aria-label={'Xem chi tiết món ' + dishName}>
          <ExternalLink size={14}/> Xem chi tiết món ăn
        </a>
      </div>, document.body)}
  </>;
}
