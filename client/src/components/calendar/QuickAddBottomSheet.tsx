import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { CalendarPlus, ChevronDown, ChevronUp, Copy, Plus, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { CalendarEventItem, CollabSpace } from '../../types/spaces';
import { Button } from '../common/Button';
import { SpaceOriginBadge } from '../spaces/SpaceOriginBadge';
import { useModalBackHandler } from '../../utils/modalHistory';

interface QuickAddBottomSheetProps {
  targetDate: string | null;
  onClose: () => void;
  recentEvents: CalendarEventItem[];
  spacesById?: Map<number, CollabSpace>;
  showSpaceBadge?: boolean;
  onCreateNewEvent: (ymd: string) => void;
  onCopyRecentEvent: (event: CalendarEventItem, targetDate: string) => void;
}

export const QuickAddBottomSheet: React.FC<QuickAddBottomSheetProps> = ({
  targetDate,
  onClose,
  recentEvents,
  spacesById,
  showSpaceBadge = false,
  onCreateNewEvent,
  onCopyRecentEvent,
}) => {
  const { L } = useLanguage();
  const isOpen = Boolean(targetDate);
  useModalBackHandler(isOpen, onClose);
  const [renderedDate, setRenderedDate] = useState<string>('');
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);
  const startYRef = useRef<number | null>(null);
  const lastDragRef = useRef<{ y: number; t: number; velocity: number }>({ y: 0, t: 0, velocity: 0 });

  useEffect(() => {
    if (isOpen && targetDate) {
      setRenderedDate(targetDate);
      setMounted(true);
      setExpanded(false);
      setDragDeltaY(0);
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setVisible(true));
      });
      return () => window.cancelAnimationFrame(raf);
    } else {
      setVisible(false);
      const timer = window.setTimeout(() => setMounted(false), 240);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, targetDate]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const handleDragStart = (clientY: number) => {
    startYRef.current = clientY;
    lastDragRef.current = { y: clientY, t: performance.now(), velocity: 0 };
    setIsDragging(true);
    setDragDeltaY(0);
  };

  const handleDragMove = (clientY: number) => {
    if (startYRef.current === null) return;
    const now = performance.now();
    const dt = Math.max(now - lastDragRef.current.t, 8);
    lastDragRef.current = {
      y: clientY,
      t: now,
      velocity: (clientY - lastDragRef.current.y) / dt,
    };
    const rawDelta = clientY - startYRef.current;
    const damped = rawDelta < 0 ? -Math.min(72, Math.abs(rawDelta) * 0.42) : rawDelta;
    setDragDeltaY(damped);
  };

  const handleDragCancel = () => {
    startYRef.current = null;
    setIsDragging(false);
    setDragDeltaY(0);
  };

  const handleDragEnd = () => {
    if (startYRef.current === null) return;
    const delta = dragDeltaY;
    const last = lastDragRef.current;
    const velocity = performance.now() - last.t < 50 ? last.velocity : 0;
    startYRef.current = null;
    setIsDragging(false);
    setDragDeltaY(0);

    const flickedUp = velocity < -0.35;
    const flickedDown = velocity > 0.35;
    const flickedBack = Math.sign(velocity) === -Math.sign(delta) && Math.abs(velocity) > 0.14;

    if (!flickedBack && (flickedUp || delta < -36)) {
      setExpanded(true);
    } else if (!flickedBack && ((flickedDown && delta > 24) || delta > 140)) {
      onClose();
    } else if (!flickedBack && (flickedDown || delta > 55)) {
      if (expanded) {
        setExpanded(false);
      } else {
        onClose();
      }
    }
  };

  if (!mounted) return null;

  const targetHeight = expanded ? '88dvh' : '56dvh';
  const effectiveHeight =
    isDragging && dragDeltaY < 0
      ? `calc(${targetHeight} + ${Math.abs(dragDeltaY)}px)`
      : targetHeight;
  const translateStyle = !visible
    ? 'translateY(100%)'
    : isDragging && dragDeltaY > 0
      ? `translateY(${dragDeltaY}px)`
      : 'translateY(0)';

  return createPortal(
    <div
      className={`no-select-surface fixed inset-0 z-50 flex flex-col justify-end ${
        !visible ? 'pointer-events-none' : ''
      }`}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-charcoal-950/45 backdrop-blur-[1px] transition-opacity ${
          visible ? 'opacity-100 duration-300' : 'opacity-0 duration-200 pointer-events-none'
        }`}
      />

      {/* Slide-Up Sheet (Identical dimensions & drag behavior to MobileDayBottomSheet) */}
      <div
        style={{
          height: effectiveHeight,
          transform: translateStyle,
          transition: isDragging
            ? 'none'
            : visible
              ? 'transform var(--duration-drawer-in) var(--ease-drawer), height 240ms var(--ease-drawer)'
              : 'transform var(--duration-drawer-out) var(--ease-drawer)',
          paddingBottom: 'env(safe-area-inset-bottom, 0px)',
        }}
        className="relative z-10 w-full max-w-2xl mx-auto bg-white rounded-t-3xl shadow-ms-modal border-t border-ivory-300 flex flex-col overflow-hidden"
      >
        {/* Draggable Top Handle Bar */}
        <div
          onPointerDown={(e) => {
            e.currentTarget.setPointerCapture(e.pointerId);
            handleDragStart(e.clientY);
          }}
          onPointerMove={(e) => {
            if (isDragging) handleDragMove(e.clientY);
          }}
          onPointerUp={handleDragEnd}
          onPointerCancel={handleDragCancel}
          className="pt-2.5 pb-1.5 flex flex-col items-center cursor-grab active:cursor-grabbing touch-none select-none shrink-0 bg-ivory-50"
        >
          <div className="w-11 h-1.5 rounded-full bg-charcoal-300" />
        </div>

        {/* Sheet Header */}
        <div className="px-4 py-2.5 bg-ivory-50 border-b border-ivory-200 flex items-center justify-between gap-2 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <CalendarPlus className="w-4 h-4 text-forest-700 shrink-0" />
            <div className="min-w-0">
              <div className="text-sm font-bold text-forest-900 truncate">
                {renderedDate} · {L('빠른 일정 추가', 'クイック追加', 'Quick Add Event')}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <button
              type="button"
              onClick={() => setExpanded((v) => !v)}
              aria-label={expanded ? L('반화면으로', '半画面へ', 'Half height') : L('전체 확장', '全画面へ', 'Expand')}
              className="ms-press p-1.5 rounded-xl text-charcoal-500 hover:bg-ivory-200"
              title={expanded ? L('반화면으로', '半画面へ', 'Half height') : L('전체 확장', '全画面へ', 'Expand')}
            >
              {expanded ? <ChevronDown className="w-4 h-4" aria-hidden="true" /> : <ChevronUp className="w-4 h-4" aria-hidden="true" />}
            </button>
            <button
              type="button"
              onClick={onClose}
              aria-label={L('닫기', '閉じる', 'Close')}
              className="ms-press p-1.5 rounded-xl text-charcoal-500 hover:bg-ivory-200"
              title={L('닫기', '閉じる', 'Close')}
            >
              <X className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* Sheet Body */}
        <div className="flex-1 overflow-y-auto overscroll-contain p-4 space-y-4 bg-white">
          <Button
            type="button"
            className="w-full py-2.5"
            onClick={() => {
              const dt = renderedDate;
              onClose();
              onCreateNewEvent(dt);
            }}
          >
            <Plus className="w-4 h-4 mr-1.5" />
            {L(`${renderedDate}에 새 일정 추가`, `${renderedDate} に新しい予定を追加`, `Add New Event on ${renderedDate}`)}
          </Button>

          <div className="space-y-2">
            <div className="flex items-center justify-between text-xs font-bold text-charcoal-700">
              <span>
                {L(
                  '최근 추가한 10개 일정에서 바로 복사',
                  '最近追加した10件の予定からコピー',
                  'Quick-copy from last 10 created events'
                )}
              </span>
              <span className="text-[11px] text-charcoal-400">{recentEvents.length}/10</span>
            </div>

            {recentEvents.length === 0 ? (
              <div className="py-10 text-center text-xs text-charcoal-400 bg-ivory-50 rounded-2xl border border-ivory-200">
                {L('최근 추가한 일정이 아직 없습니다.', '最近の予定はまだありません。', 'No recent events yet.')}
              </div>
            ) : (
              <div className="divide-y divide-ivory-200 border border-ivory-200 rounded-2xl overflow-hidden bg-white">
                {recentEvents.map((rev) => (
                  <button
                    key={rev.id}
                    type="button"
                    onClick={() => {
                      const dt = renderedDate;
                      onClose();
                      onCopyRecentEvent(rev, dt);
                    }}
                    className="w-full px-3.5 py-3 flex items-center justify-between gap-2.5 text-left hover:bg-forest-50 active:bg-forest-100 transition"
                  >
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span
                        className="w-3 h-3 rounded-full shrink-0"
                        style={{ backgroundColor: rev.color }}
                      />
                      <div className="min-w-0">
                        <div className="flex items-center gap-1.5 min-w-0">
                          {showSpaceBadge && (
                            <SpaceOriginBadge space={spacesById?.get(rev.space_id)} />
                          )}
                          <div className="text-xs font-bold text-charcoal-900 truncate">{rev.title}</div>
                        </div>
                        <div className="text-[11px] text-charcoal-500 flex items-center gap-1.5">
                          <span>
                            {rev.is_all_day
                              ? L('하루 종일', '終日', 'All Day')
                              : `${rev.start_time || ''}${rev.end_time ? `~${rev.end_time}` : ''}`}
                          </span>
                          <span>·</span>
                          <span>{rev.start_date}</span>
                        </div>
                      </div>
                    </div>
                    <span className="shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ivory-100 text-forest-800 text-[11px] font-bold">
                      <Copy className="w-3 h-3" />
                      {L('복사', 'コピー', 'Copy')}
                    </span>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>
    </div>,
    document.body
  );
};
