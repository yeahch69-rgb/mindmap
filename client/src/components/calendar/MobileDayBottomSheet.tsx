import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlarmClock,
  Bell,
  BellRing,
  BookMarked,
  Cake,
  CalendarPlus,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Copy,
  ExternalLink,
  GripVertical,
  Lightbulb,
  ListChecks,
  MessageSquare,
  Moon,
  Move,
  Paperclip,
  Plus,
  Repeat,
  Sun,
  ThumbsUp,
  Trash2,
  X,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { triggerHaptic } from '../../utils/nativeBridge';
import { CalendarEventItem, CalendarSubEventItem, CollabSpace, TodoSnoozeRequest } from '../../types/spaces';
import {
  formatSnoozeUntilShort,
  formatTodoNagIntervalLabel,
  formatTodoOverdueLabel,
  getTodoChecklistOccurrenceProgress,
  getTodoOccurrenceState,
} from '../../utils/todoEventUtils';
import {
  AnniversaryOccurrence,
  computeAnniversaryDDay,
  formatBaseCalendarBadge,
} from '../../utils/anniversaryUtils';
import {
  ExpandedEventInstance,
  formatShortDate,
  getSubEventsForInstanceDate,
} from '../../utils/calendarUtils';
import { CompactShiftBadge } from '../../utils/shiftDisplay';
import { LocalizedStatutoryHoliday } from '../../utils/statutoryHolidays';
import { TranslateButton } from '../common/TranslateButton';
import { CountryFlag } from '../common/CountryFlag';
import { SpaceOriginBadge } from '../spaces/SpaceOriginBadge';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import { reorderArray, useVerticalPointerDragReorder } from '../../hooks/useVerticalPointerDragReorder';
import { useModalBackHandler } from '../../utils/modalHistory';
import { TodoSnoozeControls } from './TodoSnoozeControls';
import { QuickAddEventBar, QuickAddSubmitPayload } from './QuickAddEventBar';
import type { QuickEventPrefill } from '../../utils/quickEventParser';

interface MobileDayBottomSheetProps {
  isOpen: boolean;
  isCardDragging?: boolean;
  onClose: () => void;
  selectedDate: string;
  todayStr: string;
  viewYear?: number;
  viewMonth?: number;
  dayEvents: ExpandedEventInstance[];
  dayAnniversaries: AnniversaryOccurrence[];
  dayHolidays?: LocalizedStatutoryHoliday[];
  dayShiftBadge?: CompactShiftBadge | null;
  activeSpace?: CollabSpace | null;
  spaces?: CollabSpace[];
  isAllSpaces?: boolean;
  spacesById?: Map<number, CollabSpace>;
  showSpaceBadge?: boolean;
  currentUserId?: number | null;
  onOpenEventDetail: (eventId: number, occurrenceDate?: string) => void;
  onOpenProjectSyncDetail?: (event: CalendarEventItem) => void;
  onToggleSubEventDone?: (event: CalendarEventItem, sub: CalendarSubEventItem) => void;
  onToggleTodoComplete?: (event: CalendarEventItem, occurrenceDate: string, completed: boolean) => void;
  onToggleTodoChecklistItem?: (
    event: CalendarEventItem,
    itemId: number,
    occurrenceDate: string,
    checked: boolean
  ) => void;
  onSnoozeTodo?: (event: CalendarEventItem, occurrenceDate: string, req: TodoSnoozeRequest) => void;
  onOpenAnniversaryDetail: (occ: AnniversaryOccurrence) => void;
  onOpenNewEvent: (ymd: string, prefill?: QuickEventPrefill) => void;
  onSubmitQuickEvent?: (payload: QuickAddSubmitPayload) => Promise<boolean>;
  onOpenRecentCopy: (ymd: string) => void;
  onStartMove: (event: CalendarEventItem) => void;
  onStartCopy: (event: CalendarEventItem) => void;
  onDeleteEvent?: (event: CalendarEventItem) => void;
  onReorderEvents?: (orderedEvents: CalendarEventItem[]) => void;
  onStartCardDragMove: (
    event: CalendarEventItem,
    clientX: number,
    clientY: number,
    mode: 'touch' | 'pointer'
  ) => void;
  onUpdateCardDragMove: (clientX: number, clientY: number) => void;
  onEndCardDragMove: (clientX?: number, clientY?: number) => void;
  onCancelCardDragMove: () => void;
}

export const MobileDayBottomSheet: React.FC<MobileDayBottomSheetProps> = ({
  isOpen,
  isCardDragging = false,
  onClose,
  selectedDate,
  todayStr,
  viewYear,
  viewMonth,
  dayEvents,
  dayAnniversaries,
  dayHolidays = [],
  dayShiftBadge,
  activeSpace = null,
  spaces = [],
  isAllSpaces = false,
  spacesById,
  showSpaceBadge = false,
  currentUserId,
  onOpenEventDetail,
  onOpenProjectSyncDetail,
  onToggleSubEventDone,
  onToggleTodoComplete,
  onToggleTodoChecklistItem,
  onSnoozeTodo,
  onOpenAnniversaryDetail,
  onOpenNewEvent,
  onSubmitQuickEvent,
  onOpenRecentCopy,
  onStartMove,
  onStartCopy,
  onDeleteEvent,
  onReorderEvents,
  onStartCardDragMove,
  onUpdateCardDragMove,
  onEndCardDragMove,
  onCancelCardDragMove,
}) => {
  const { L } = useLanguage();
  const translator = useContentTranslation();
  useModalBackHandler(isOpen || isCardDragging, () => {
    if (isCardDragging) {
      onCancelCardDragMove();
    } else {
      onClose();
    }
  });
  const [mounted, setMounted] = useState(false);
  const [visible, setVisible] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [snoozeOpenKey, setSnoozeOpenKey] = useState<string | null>(null);
  const [dragDeltaY, setDragDeltaY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const regularDayEvents = useMemo(
    () => dayEvents.filter((inst) => !inst.event.is_project_sync),
    [dayEvents]
  );
  const projectSyncDayEvents = useMemo(
    () => dayEvents.filter((inst) => Boolean(inst.event.is_project_sync)),
    [dayEvents]
  );
  const orderedSheetEvents = useMemo(
    () => [...regularDayEvents, ...projectSyncDayEvents],
    [regularDayEvents, projectSyncDayEvents]
  );
  const regularEventKeys = useMemo(
    () => regularDayEvents.map((inst) => inst.instanceKey),
    [regularDayEvents]
  );
  const reorderDrag = useVerticalPointerDragReorder({
    itemKeys: regularEventKeys,
    onReorder: (fromIdx, toIdx) => {
      if (!onReorderEvents || fromIdx === toIdx) return;
      const reordered = reorderArray(regularDayEvents, fromIdx, toIdx);
      onReorderEvents(reordered.map((inst) => inst.event));
    },
    disabled: !onReorderEvents || regularDayEvents.length <= 1 || isCardDragging,
  });
  const draggingReorderInst = useMemo(
    () =>
      reorderDrag.draggingKey !== null
        ? regularDayEvents.find((inst) => inst.instanceKey === reorderDrag.draggingKey) ?? null
        : null,
    [reorderDrag.draggingKey, regularDayEvents]
  );
  const startYRef = useRef<number | null>(null);
  const lastDragRef = useRef<{ y: number; t: number; velocity: number }>({ y: 0, t: 0, velocity: 0 });
  const cardHoldTimerRef = useRef<number | null>(null);
  const cardHoldStartRef = useRef<{ x: number; y: number; lastX: number; lastY: number } | null>(null);
  const cardDragTriggeredRef = useRef(false);
  const touchDragSessionRef = useRef<{
    touchId: number;
    event: CalendarEventItem;
    startX: number;
    startY: number;
    lastX: number;
    lastY: number;
    dragging: boolean;
  } | null>(null);

  const callbacksRef = useRef({
    onClose,
    onStartCardDragMove,
    onUpdateCardDragMove,
    onEndCardDragMove,
    onCancelCardDragMove,
  });
  callbacksRef.current = {
    onClose,
    onStartCardDragMove,
    onUpdateCardDragMove,
    onEndCardDragMove,
    onCancelCardDragMove,
  };

  const clearCardHold = () => {
    if (cardHoldTimerRef.current !== null) {
      window.clearTimeout(cardHoldTimerRef.current);
      cardHoldTimerRef.current = null;
    }
    cardHoldStartRef.current = null;
  };

  useEffect(() => {
    if (isOpen) {
      setMounted(true);
      setExpanded(false);
      setDragDeltaY(0);
      const raf = window.requestAnimationFrame(() => {
        window.requestAnimationFrame(() => setVisible(true));
      });
      return () => window.cancelAnimationFrame(raf);
    } else {
      setVisible(false);
      if (isCardDragging) {
        // Keep DOM mounted while touch drag is active so Touch.target stays attached and never cancels mid-drag
        return;
      }
      const timer = window.setTimeout(() => setMounted(false), 240);
      return () => window.clearTimeout(timer);
    }
  }, [isOpen, isCardDragging]);

  // Pre-register non-passive touch listeners whenever sheet is mounted so iOS Safari / Android Chrome
  // allow e.preventDefault() immediately once the 360ms long-press transitions into card drag mode.
  useEffect(() => {
    if (!mounted) return;

    const findTouchById = (list: TouchList, id: number): Touch | null => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i];
      }
      return null;
    };

    const onWindowTouchMove = (e: TouchEvent) => {
      const session = touchDragSessionRef.current;
      if (!session) return;
      const t = findTouchById(e.touches, session.touchId);
      if (!t) return;

      session.lastX = t.clientX;
      session.lastY = t.clientY;

      if (!session.dragging) {
        const dx = Math.abs(t.clientX - session.startX);
        const dy = Math.abs(t.clientY - session.startY);
        if (dx > 8 || dy > 8) {
          clearCardHold();
          touchDragSessionRef.current = null;
        }
        return;
      }

      if (e.cancelable) {
        e.preventDefault();
      }
      callbacksRef.current.onUpdateCardDragMove(t.clientX, t.clientY);
    };

    const onWindowTouchEnd = (e: TouchEvent) => {
      const session = touchDragSessionRef.current;
      if (!session) return;

      const stillTouching = findTouchById(e.touches, session.touchId);
      if (stillTouching) return;

      const endedTouch = findTouchById(e.changedTouches, session.touchId);
      const endX = endedTouch ? endedTouch.clientX : session.lastX;
      const endY = endedTouch ? endedTouch.clientY : session.lastY;
      const wasDragging = session.dragging;

      clearCardHold();
      touchDragSessionRef.current = null;

      if (wasDragging) {
        if (e.cancelable) {
          e.preventDefault();
        }
        callbacksRef.current.onEndCardDragMove(endX, endY);
      }
    };

    const onWindowTouchCancel = (e: TouchEvent) => {
      const session = touchDragSessionRef.current;
      if (!session) return;

      const stillTouching = findTouchById(e.touches, session.touchId);
      if (stillTouching) return;

      const wasDragging = session.dragging;
      clearCardHold();
      touchDragSessionRef.current = null;

      if (wasDragging) {
        callbacksRef.current.onCancelCardDragMove();
      }
    };

    const onWindowContextMenu = (e: MouseEvent) => {
      if (touchDragSessionRef.current) {
        e.preventDefault();
        e.stopPropagation();
      }
    };

    window.addEventListener('touchmove', onWindowTouchMove, { passive: false });
    window.addEventListener('touchend', onWindowTouchEnd, { passive: false });
    window.addEventListener('touchcancel', onWindowTouchCancel);
    window.addEventListener('contextmenu', onWindowContextMenu, true);

    return () => {
      window.removeEventListener('touchmove', onWindowTouchMove);
      window.removeEventListener('touchend', onWindowTouchEnd);
      window.removeEventListener('touchcancel', onWindowTouchCancel);
      window.removeEventListener('contextmenu', onWindowContextMenu, true);
    };
  }, [mounted]);

  useEffect(() => {
    return () => {
      clearCardHold();
      touchDragSessionRef.current = null;
    };
  }, []);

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
    // Rubber-band damping when dragging upward past natural top edge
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
    } else if (!flickedBack && (flickedDown && delta > 24 || delta > 140)) {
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
      className={`no-select-surface xl:hidden fixed inset-0 z-40 flex flex-col justify-end ${
        !visible || isCardDragging ? 'pointer-events-none' : ''
      }`}
    >
      {/* Backdrop */}
      <div
        onClick={onClose}
        className={`fixed inset-0 bg-charcoal-950/45 backdrop-blur-[1px] transition-opacity ${
          visible ? 'opacity-100 duration-300' : 'opacity-0 duration-200 pointer-events-none'
        }`}
      />

      {/* Slide-Up Sheet */}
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
        className="relative z-10 w-full max-w-2xl mx-auto bg-white rounded-t-3xl shadow-ms-modal border-t border-ivory-300 flex flex-col overflow-hidden overscroll-contain"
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

        {/* Sheet Header (Clean 2-row on narrow smartphones so date never wraps/squishes) */}
        <div className="px-4 py-2.5 bg-ivory-50 border-b border-ivory-200 space-y-2 shrink-0">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center flex-wrap gap-1.5 min-w-0">
              <div
                className={`text-sm font-bold whitespace-nowrap ${
                  dayHolidays.some((h) => h.isRedDay) ? 'text-rose-600' : 'text-forest-900'
                }`}
              >
                {selectedDate}
              </div>
              {dayHolidays.map((h) => (
                <span
                  key={h.key}
                  className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold leading-none whitespace-nowrap ${
                    h.isRedDay
                      ? 'bg-rose-50 border-rose-200 text-rose-700'
                      : 'bg-ivory-100 border-ivory-300 text-charcoal-700'
                  }`}
                >
                  <span className="inline-flex items-center gap-0.5 shrink-0">
                    {h.countries.map((country) => (
                      <CountryFlag key={country} country={country} className="w-3.5 h-2.5" />
                    ))}
                  </span>
                  <span>{h.name}</span>
                </span>
              ))}
              {dayShiftBadge && (
                <span
                  title={dayShiftBadge.title}
                  className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold leading-none whitespace-nowrap ${dayShiftBadge.className}`}
                >
                  <span>{dayShiftBadge.label}</span>
                  <span className="font-semibold opacity-90">{dayShiftBadge.title}</span>
                </span>
              )}
              <div className="text-[11px] text-charcoal-500 whitespace-nowrap">
                {dayAnniversaries.length > 0 && (
                  <span className="text-rose-700 font-bold mr-1.5">
                    {L(
                      `기념일 ${dayAnniversaries.length}`,
                      `記念日 ${dayAnniversaries.length}`,
                      `${dayAnniversaries.length} anniv.`
                    )}
                    {' · '}
                  </span>
                )}
                {L(
                  `일정 ${dayEvents.length}건`,
                  `予定 ${dayEvents.length}件`,
                  `${dayEvents.length} event(s)`
                )}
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

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenRecentCopy(selectedDate);
              }}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-white hover:bg-ivory-100 border border-ivory-300 text-xs font-bold text-charcoal-700 whitespace-nowrap transition"
            >
              <Copy className="w-3.5 h-3.5 text-forest-700 shrink-0" />
              <span>{L('최근 복사', '履歴コピー', 'Recent')}</span>
            </button>
            <button
              type="button"
              onClick={() => {
                onClose();
                onOpenNewEvent(selectedDate);
              }}
              className="flex-1 sm:flex-none inline-flex items-center justify-center gap-1.5 px-3 py-1.5 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold whitespace-nowrap transition"
            >
              <Plus className="w-3.5 h-3.5 shrink-0" />
              <span>{L('일정 추가', '追加', 'Add')}</span>
            </button>
          </div>
        </div>

        {/* Scrollable Event & Anniversary List */}
        <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5 bg-white">
          {/* Anniversaries on this date */}
          {dayAnniversaries.map((occ) => {
            const ann = occ.anniversary;
            const dday = computeAnniversaryDDay(ann, todayStr);
            const cardKey = `mob-anniv-${ann.id}`;
            const cardTrans = translator.isTranslated(cardKey);
            const showTrans = translator.shouldShowButton(ann.title, ann.memo);
            const dispTitle = translator.getText(cardKey, 'title', ann.title);
            const dispMemo = translator.getText(cardKey, 'memo', ann.memo);

            return (
              <div
                key={occ.occurrenceKey}
                onClick={() => {
                  onClose();
                  onOpenAnniversaryDetail(occ);
                }}
                className="p-3.5 rounded-2xl border border-rose-200 bg-rose-50/50 hover:border-rose-400 transition cursor-pointer"
              >
                <div className="flex items-start gap-2.5">
                  <span className="w-7 h-7 rounded-xl bg-rose-100 text-rose-700 flex items-center justify-center shrink-0">
                    <Cake className="w-4 h-4" />
                  </span>
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {showSpaceBadge && <SpaceOriginBadge space={spacesById?.get(ann.space_id)} />}
                      {dday && (
                        <span
                          className={`px-1.5 py-0.5 rounded-full text-[10px] font-extrabold shrink-0 ${
                            dday.primaryDiffDays === 0
                              ? 'bg-rose-600 text-white'
                              : dday.primaryDiffDays > 0
                                ? 'bg-forest-800 text-white'
                                : 'bg-amber-600 text-white'
                          }`}
                        >
                          {dday.primaryLabel}
                        </span>
                      )}
                      {dday?.elapsedLabel && (
                        <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-950 text-[10px] font-bold shrink-0">
                          {dday.elapsedLabel}
                        </span>
                      )}
                      <span className={`text-sm font-bold text-rose-950 ${cardTrans ? 'break-words' : 'truncate'}`}>
                        {dispTitle}
                      </span>
                    </div>

                    <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-charcoal-600">
                      <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-white border border-rose-200 font-bold text-[10px]">
                        {ann.calendar_type === 'LUNAR' ? (
                          <Moon className="w-3 h-3 text-indigo-700" />
                        ) : (
                          <Sun className="w-3 h-3 text-amber-600" />
                        )}
                        <span>{formatBaseCalendarBadge(ann, L)}</span>
                      </span>
                      {ann.is_recurring && <Repeat className="w-3 h-3 text-rose-600" />}
                      {(occ.adjustedFromLeapToNormal || occ.adjustedFrom30To29) && (
                        <span className="text-[10px] font-bold text-amber-800">
                          {[
                            occ.adjustedFromLeapToNormal ? L('평달 보정', '平月補正', 'normal mo.') : '',
                            occ.adjustedFrom30To29 ? L('29일 보정', '29日補正', 'day 29') : '',
                          ]
                            .filter(Boolean)
                            .join(' · ')}
                        </span>
                      )}
                    </div>

                    {ann.memo && (
                      <p className={`text-xs text-charcoal-700 whitespace-pre-wrap ${cardTrans ? '' : 'line-clamp-2'}`}>
                        {dispMemo}
                      </p>
                    )}

                    {showTrans && (
                      <div>
                        <TranslateButton
                          visible={showTrans}
                          translated={cardTrans}
                          loading={translator.isTranslating(cardKey)}
                          error={translator.getError(cardKey)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void translator.toggleTranslate(
                              cardKey,
                              { title: ann.title, memo: ann.memo },
                              'shared-calendar-anniversary'
                            );
                          }}
                        />
                      </div>
                    )}
                  </div>
                </div>
              </div>
            );
          })}

          {dayEvents.length === 0 && dayAnniversaries.length === 0 ? (
            <div className="py-12 text-center space-y-3">
              <p className="text-xs text-charcoal-400">
                {L('이 날짜에 등록된 일정이 없습니다.', 'この日の予定はありません。', 'No events on this day.')}
              </p>
              <div className="flex flex-wrap items-center justify-center gap-2">
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenNewEvent(selectedDate);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-forest-800 text-white text-xs font-bold"
                >
                  <Plus className="w-4 h-4" />
                  {L('새 일정 추가', '新しい予定を作成', 'New Event')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenRecentCopy(selectedDate);
                  }}
                  className="inline-flex items-center gap-1.5 px-3.5 py-2 rounded-xl bg-ivory-100 text-charcoal-800 text-xs font-bold border border-ivory-300"
                >
                  <CalendarPlus className="w-4 h-4 text-forest-700" />
                  {L('최근 10개 일정에서 복사', '最近の予定10件からコピー', 'Copy from Recent 10')}
                </button>
              </div>
            </div>
          ) : (
            orderedSheetEvents.map((inst, idx) => {
              const ev = inst.event;
              const isProjectSync = Boolean(ev.is_project_sync && ev.project_sync);
              const regularIdx = isProjectSync ? -1 : idx;
              const canReorder = !isProjectSync && Boolean(onReorderEvents) && regularDayEvents.length > 1;
              const isBeingReordered = !isProjectSync && reorderDrag.draggingKey === inst.instanceKey;
              const projMeta = ev.project_sync || null;
              const isProposed = ev.event_status === 'PROPOSED';
              const todoState = ev.is_todo
                ? getTodoOccurrenceState(ev, inst.startDate, currentUserId)
                : null;
              const okVotes = ev.votes.filter((v) => v.vote === 'AVAILABLE').length;
              const hasMindmapLink = Boolean(ev.mindmap_links && ev.mindmap_links.length > 0);
              const cardKey = `cal-ev-${ev.id}`;
              const cardTranslated = translator.isTranslated(cardKey);
              const showCardTrans = translator.shouldShowButton(
                ev.title,
                ev.location,
                ev.description,
                projMeta?.project_title
              );
              const dispTitle = translator.getText(cardKey, 'title', ev.title);
              const dispDesc = translator.getText(cardKey, 'description', ev.description);
              const dispProjTitle = projMeta
                ? translator.getText(cardKey, 'project_title', projMeta.project_title)
                : '';

              return (
                <div
                  key={inst.instanceKey}
                  ref={!isProjectSync ? reorderDrag.setRowRef(inst.instanceKey) : undefined}
                  draggable={false}
                  style={{
                    WebkitUserSelect: 'none',
                    userSelect: 'none',
                    WebkitTouchCallout: 'none',
                    ...(!isProjectSync ? reorderDrag.getRowStyle(regularIdx) : {}),
                  }}
                  onTouchStart={(e) => {
                    if (isProjectSync || reorderDrag.isDragging) return;
                    if (e.touches.length !== 1) return;
                    if ((e.target as HTMLElement).closest('button, [data-reorder-handle="true"]')) return;
                    clearCardHold();
                    cardDragTriggeredRef.current = false;
                    const touch = e.touches[0];
                    const session = {
                      touchId: touch.identifier,
                      event: ev,
                      startX: touch.clientX,
                      startY: touch.clientY,
                      lastX: touch.clientX,
                      lastY: touch.clientY,
                      dragging: false,
                    };
                    touchDragSessionRef.current = session;
                    cardHoldTimerRef.current = window.setTimeout(() => {
                      const cur = touchDragSessionRef.current;
                      if (!cur || cur.touchId !== session.touchId) return;
                      cur.dragging = true;
                      cardDragTriggeredRef.current = true;
                      triggerHaptic('medium');
                      callbacksRef.current.onClose();
                      callbacksRef.current.onStartCardDragMove(ev, cur.lastX, cur.lastY, 'touch');
                    }, 360);
                  }}
                  onPointerDown={(e) => {
                    if (isProjectSync || reorderDrag.isDragging) return;
                    if (e.pointerType === 'touch') return;
                    if (e.pointerType === 'mouse' && e.button !== 0) return;
                    if ((e.target as HTMLElement).closest('button, [data-reorder-handle="true"]')) return;
                    clearCardHold();
                    cardDragTriggeredRef.current = false;
                    const startX = e.clientX;
                    const startY = e.clientY;
                    cardHoldStartRef.current = { x: startX, y: startY, lastX: startX, lastY: startY };
                    cardHoldTimerRef.current = window.setTimeout(() => {
                      const cur = cardHoldStartRef.current;
                      const dragX = cur ? cur.lastX : startX;
                      const dragY = cur ? cur.lastY : startY;
                      cardHoldStartRef.current = null;
                      cardDragTriggeredRef.current = true;
                      triggerHaptic('medium');
                      callbacksRef.current.onClose();
                      callbacksRef.current.onStartCardDragMove(ev, dragX, dragY, 'pointer');
                    }, 360);
                  }}
                  onPointerMove={(e) => {
                    if (e.pointerType === 'touch') return;
                    if (!cardHoldStartRef.current) return;
                    cardHoldStartRef.current.lastX = e.clientX;
                    cardHoldStartRef.current.lastY = e.clientY;
                    const dx = Math.abs(e.clientX - cardHoldStartRef.current.x);
                    const dy = Math.abs(e.clientY - cardHoldStartRef.current.y);
                    if (dx > 10 || dy > 10) clearCardHold();
                  }}
                  onPointerUp={(e) => {
                    if (e.pointerType === 'touch') return;
                    clearCardHold();
                  }}
                  onPointerCancel={(e) => {
                    if (e.pointerType === 'touch') return;
                    clearCardHold();
                  }}
                  onContextMenu={(e) => e.preventDefault()}
                  onClick={() => {
                    if (reorderDrag.isDragging) return;
                    if (cardDragTriggeredRef.current) {
                      cardDragTriggeredRef.current = false;
                      return;
                    }
                    onClose();
                    if (isProjectSync) {
                      onOpenProjectSyncDetail?.(ev);
                    } else {
                      onOpenEventDetail(ev.id, inst.startDate);
                    }
                  }}
                  className={`p-3.5 rounded-2xl border transition-colors cursor-pointer select-none ${
                    isBeingReordered
                      ? '[&>*]:invisible border-2 border-dashed border-forest-300/80 bg-forest-50/45'
                      : isProposed
                        ? 'bg-amber-50/70 border-dashed border-amber-300 active:scale-[0.99]'
                        : todoState?.isDone
                          ? 'bg-ivory-50/80 border-ivory-200 opacity-70 active:scale-[0.99]'
                          : todoState?.isOverdue
                            ? 'bg-rose-50/70 border-rose-300 shadow-2xs active:scale-[0.99]'
                            : 'bg-white border-ivory-200 hover:border-forest-300 shadow-2xs active:scale-[0.99]'
                  }`}
                >
                  <div className="flex items-start gap-3">
                    <span
                      className="w-1.5 self-stretch rounded-full shrink-0"
                      style={{ backgroundColor: ev.color }}
                    />
                    {todoState && (
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleTodoComplete?.(ev, inst.startDate, !todoState.isDone);
                        }}
                        aria-label={
                          todoState.isDone
                            ? L('할 일 완료 취소', 'ToDo完了を取り消す', 'Mark todo incomplete')
                            : L('할 일 완료 처리', 'ToDoを完了にする', 'Mark todo done')
                        }
                        className={`mt-0.5 w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition ${
                          todoState.isDone
                            ? 'bg-emerald-600 border-emerald-700 text-white'
                            : todoState.isOverdue
                              ? 'bg-white border-rose-500 text-transparent'
                              : 'bg-white border-charcoal-400 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5 stroke-[3]" />
                      </button>
                    )}
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex items-start justify-between gap-2">
                        <div
                          className={`text-sm font-bold flex items-center gap-1.5 min-w-0 ${
                            todoState?.isDone ? 'line-through text-charcoal-500' : 'text-charcoal-900'
                          } ${
                            cardTranslated ? 'flex-wrap' : 'truncate'
                          }`}
                        >
                          {showSpaceBadge && <SpaceOriginBadge space={spacesById?.get(ev.space_id)} />}
                          {isProjectSync && projMeta && (
                            <span className="shrink-0 leading-none">{projMeta.project_emoji || '📌'}</span>
                          )}
                          {isProposed && (
                            <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] font-bold shrink-0">
                              {L('제안', '提案', 'Proposed')}
                            </span>
                          )}
                          <span className={cardTranslated ? 'break-words' : 'truncate'}>{dispTitle}</span>
                        </div>
                        {!isProjectSync && (
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onClose();
                                onStartMove(ev);
                              }}
                              className="p-1.5 rounded-lg bg-ivory-100 text-charcoal-600"
                              title={L('이동', '移動', 'Move')}
                            >
                              <Move className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                onClose();
                                onStartCopy(ev);
                              }}
                              className="p-1.5 rounded-lg bg-ivory-100 text-charcoal-600"
                              title={L('복사', 'コピー', 'Copy')}
                            >
                              <Copy className="w-3.5 h-3.5" />
                            </button>
                            {onDeleteEvent && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  onDeleteEvent(ev);
                                }}
                                aria-label={L('일정 삭제', '予定を削除', 'Delete event')}
                                className="p-1.5 rounded-lg bg-rose-50 hover:bg-rose-100 active:bg-rose-200 text-rose-600 transition"
                                title={L('삭제', '削除', 'Delete')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                            {canReorder && (
                              <button
                                type="button"
                                data-reorder-handle="true"
                                {...reorderDrag.getHandleProps(inst.instanceKey, regularIdx)}
                                onTouchStart={(e) => e.stopPropagation()}
                                onClick={(e) => e.stopPropagation()}
                                aria-label={L('드래그하여 일정 순서 변경', 'ドラッグして予定の順序を変更', 'Drag to reorder event')}
                                title={L('드래그하여 순서 변경', 'ドラッグで並び替え', 'Drag to reorder')}
                                className="p-1.5 rounded-lg border border-ivory-300 bg-ivory-50 text-charcoal-500 hover:text-forest-800 hover:bg-ivory-100 cursor-grab active:cursor-grabbing select-none"
                              >
                                <GripVertical className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-2 text-xs text-charcoal-500">
                        <span className="inline-flex items-center gap-1">
                          <Clock className="w-3.5 h-3.5" />
                          {ev.is_all_day
                            ? L('하루 종일', '終日', 'All Day')
                            : `${ev.start_time || ''}${ev.end_time ? ` ~ ${ev.end_time}` : ''}`}
                        </span>
                        {ev.end_date !== ev.start_date && (
                          <span>
                            ({formatShortDate(inst.startDate)} ~ {formatShortDate(inst.endDate)})
                          </span>
                        )}
                        {ev.recurrence_type !== 'NONE' && <Repeat className="w-3.5 h-3.5 text-forest-700" />}
                      </div>

                      {ev.description && (
                        <p
                          className={`text-xs text-charcoal-600 whitespace-pre-wrap leading-relaxed ${
                            cardTranslated ? 'break-words' : 'line-clamp-2'
                          }`}
                        >
                          {dispDesc}
                        </p>
                      )}

                      <div className="flex flex-wrap items-center gap-1.5">
                        {todoState && (
                          <>
                            {todoState.isOverdue && (
                              <span className="inline-flex items-center text-[10px] font-bold bg-rose-600 text-white px-2 py-0.5 rounded-full">
                                {formatTodoOverdueLabel(todoState.overdueMinutes, L)}
                              </span>
                            )}
                            {todoState.isSnoozed && todoState.mySnoozeUntil && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-2 py-0.5 rounded-full">
                                <AlarmClock className="w-2.5 h-2.5" />
                                {formatSnoozeUntilShort(todoState.mySnoozeUntil)}
                              </span>
                            )}
                            <span className="inline-flex items-center text-[10px] font-bold text-charcoal-600 bg-ivory-100 px-2 py-0.5 rounded-full border border-ivory-200">
                              {ev.todo_completion_mode === 'INDIVIDUAL'
                                ? L(
                                    `각자 ${todoState.completions.length}/${Math.max(1, ev.attendee_ids.length)}`,
                                    `各自 ${todoState.completions.length}/${Math.max(1, ev.attendee_ids.length)}`,
                                    `Indiv. ${todoState.completions.length}/${Math.max(1, ev.attendee_ids.length)}`
                                  )
                                : L('공동 완료', '共同完了', 'Shared')}
                            </span>
                            {Boolean(ev.todo_nag_interval_minutes) && (
                              <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-800 bg-rose-50 px-2 py-0.5 rounded-full border border-rose-200">
                                <BellRing className="w-2.5 h-2.5" />
                                {formatTodoNagIntervalLabel(ev.todo_nag_interval_minutes, L)}
                              </span>
                            )}
                            {!todoState.isDone && Boolean(ev.todo_nag_interval_minutes) && onSnoozeTodo && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setSnoozeOpenKey((cur) => (cur === inst.instanceKey ? null : inst.instanceKey));
                                }}
                                className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-900 bg-white border border-amber-300 px-2 py-0.5 rounded-full"
                              >
                                <AlarmClock className="w-2.5 h-2.5" />
                                {L('미루기', '延期', 'Snooze')}
                              </button>
                            )}
                          </>
                        )}
                        {isProjectSync && projMeta && (
                          <>
                            <span
                              className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full max-w-full"
                              style={{
                                backgroundColor: `${ev.color}1A`,
                                color: ev.color,
                                border: `1px solid ${ev.color}38`,
                              }}
                            >
                              <span className="shrink-0 leading-none">{projMeta.project_emoji || '📌'}</span>
                              <span className={cardTranslated ? 'break-words' : 'truncate max-w-[160px]'}>
                                {dispProjTitle}
                              </span>
                            </span>
                            <span className="inline-flex items-center text-[10px] font-bold text-charcoal-600 bg-ivory-100 px-2 py-0.5 rounded-full border border-ivory-200">
                              {projMeta.source_kind === 'NEXT_ACTION'
                                ? L('다음 할 일', '次のアクション', 'Next Step')
                                : L('마감 기록', '期限記録', 'Deadline')}
                            </span>
                            {(ev.attachments?.length || 0) > 0 && (
                              <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-charcoal-600 bg-ivory-100 px-2 py-0.5 rounded-full">
                                <Paperclip className="w-3 h-3" />
                                {ev.attachments!.length}
                              </span>
                            )}
                          </>
                        )}
                        <TranslateButton
                          visible={showCardTrans}
                          translated={cardTranslated}
                          loading={translator.isTranslating(cardKey)}
                          error={translator.getError(cardKey)}
                          onClick={(e) => {
                            e.stopPropagation();
                            void translator.toggleTranslate(
                              cardKey,
                              {
                                title: ev.title,
                                location: ev.location,
                                description: ev.description,
                                ...(projMeta ? { project_title: projMeta.project_title } : {}),
                              },
                              isProjectSync ? 'project-deadline-card' : 'shared-calendar-event'
                            );
                          }}
                        />
                        {ev.comment_count > 0 && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-sky-700 bg-sky-50 px-2 py-0.5 rounded-full">
                            <MessageSquare className="w-3 h-3" />
                            {ev.comment_count}
                          </span>
                        )}
                        {(() => {
                          if (ev.is_todo) {
                            const clProg = getTodoChecklistOccurrenceProgress(
                              ev,
                              inst.startDate,
                              currentUserId
                            );
                            if (clProg.totalCount === 0) return null;
                            return (
                              <span
                                className={`inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full tabular-nums ${
                                  clProg.isAllChecked
                                    ? 'text-emerald-800 bg-emerald-50'
                                    : 'text-forest-800 bg-forest-50'
                                }`}
                              >
                                <ListChecks className="w-3 h-3" />
                                {clProg.checkedCount}/{clProg.totalCount}
                              </span>
                            );
                          }
                          if ((ev.sub_event_count || 0) <= 0) return null;
                          return (
                            <span className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-800 bg-forest-50 px-2 py-0.5 rounded-full">
                              <ListChecks className="w-3 h-3" />
                              {ev.sub_event_done_count || 0}/{ev.sub_event_count}
                            </span>
                          );
                        })()}
                        {isProposed && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-800 bg-emerald-50 px-2 py-0.5 rounded-full">
                            <ThumbsUp className="w-3 h-3" />
                            {okVotes}
                          </span>
                        )}
                        {ev.linked_thought_id && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-800 bg-forest-50 px-2 py-0.5 rounded-full">
                            <Lightbulb className="w-3 h-3" />
                            {L('생각 연결', 'メモ連携', 'Thought')}
                          </span>
                        )}
                        {hasMindmapLink && (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-indigo-800 bg-indigo-50 px-2 py-0.5 rounded-full">
                            <BookMarked className="w-3 h-3" />
                            {L('마인드맵 연동', 'マインドマップ連携', 'Mindmap')}
                          </span>
                        )}
                      </div>

                      {todoState && !todoState.isDone && snoozeOpenKey === inst.instanceKey && onSnoozeTodo && (
                        <TodoSnoozeControls
                          onSnooze={(req) => {
                            setSnoozeOpenKey(null);
                            onSnoozeTodo(ev, inst.startDate, req);
                          }}
                          className="pt-1.5 border-t border-ivory-200"
                        />
                      )}

                      {(() => {
                        if (ev.is_todo) {
                          const clProg = getTodoChecklistOccurrenceProgress(
                            ev,
                            inst.startDate,
                            currentUserId
                          );
                          if (clProg.totalCount === 0) return null;
                          const isSharedMode = ev.todo_completion_mode !== 'INDIVIDUAL';
                          return (
                            <div
                              onClick={(e) => e.stopPropagation()}
                              className="mt-2 pt-2 border-t border-ivory-200 space-y-1.5"
                            >
                              {clProg.orderedItems.map((entry) => {
                                const { item, checked, checkedByName } = entry;
                                return (
                                  <div
                                    key={item.id}
                                    className={`flex items-start gap-2 px-2 py-1.5 rounded-xl border text-xs transition ${
                                      checked
                                        ? 'bg-ivory-50/80 border-ivory-200 text-charcoal-400'
                                        : 'bg-ivory-50/40 border-ivory-200 text-charcoal-800'
                                    }`}
                                  >
                                    <button
                                      type="button"
                                      onClick={(e) => {
                                        e.stopPropagation();
                                        onToggleTodoChecklistItem?.(ev, item.id, inst.startDate, !checked);
                                      }}
                                      aria-label={
                                        checked
                                          ? L('체크 해제', 'チェック解除', 'Uncheck')
                                          : L('체크 완료', 'チェック完了', 'Check')
                                      }
                                      className={`mt-0.5 w-4.5 h-4.5 rounded border flex items-center justify-center shrink-0 transition ${
                                        checked
                                          ? 'bg-emerald-600 border-emerald-700 text-white'
                                          : 'bg-white border-charcoal-300 text-transparent'
                                      }`}
                                    >
                                      <Check className="w-3 h-3 stroke-[3]" />
                                    </button>
                                    <div
                                      onClick={() => {
                                        onClose();
                                        onOpenEventDetail(ev.id, inst.startDate);
                                      }}
                                      className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5"
                                    >
                                      <span
                                        className={`font-semibold leading-snug break-words ${
                                          checked ? 'line-through text-charcoal-400' : 'text-charcoal-900'
                                        }`}
                                      >
                                        {item.title}
                                      </span>
                                      {checked && isSharedMode && checkedByName && (
                                        <span className="px-1.5 py-0 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800 shrink-0">
                                          {checkedByName}
                                        </span>
                                      )}
                                    </div>
                                  </div>
                                );
                              })}
                            </div>
                          );
                        }

                        const daySubEvents = getSubEventsForInstanceDate(inst, selectedDate);
                        if (daySubEvents.length === 0) return null;
                        return (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="mt-2 pt-2 border-t border-ivory-200 space-y-1.5"
                          >
                            {daySubEvents.map((sub) => {
                              const subKey = `mobile-sub-${sub.id}`;
                              const subTranslated = translator.isTranslated(subKey);
                              const showSubTrans = translator.shouldShowButton(sub.title, sub.location, sub.memo);
                              const subTitle = translator.getText(subKey, 'title', sub.title);
                              const subLocation = translator.getText(subKey, 'location', sub.location);
                              const subMemo = translator.getText(subKey, 'memo', sub.memo);
                              const attCount = sub.attachments?.length || 0;
                              const remCount = sub.reminders?.length || 0;

                              return (
                                <div
                                  key={sub.id}
                                  className={`flex items-start gap-2 px-2 py-1.5 rounded-xl border text-xs transition ${
                                    sub.is_done
                                      ? 'bg-ivory-50/80 border-ivory-200 text-charcoal-400'
                                      : 'bg-ivory-50/40 border-ivory-200 text-charcoal-800'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      onToggleSubEventDone?.(ev, sub);
                                    }}
                                    aria-label={
                                      sub.is_done
                                        ? L('완료 해제', '完了を解除', 'Mark incomplete')
                                        : L('완료 표시', '完了にする', 'Mark complete')
                                    }
                                    className={`mt-0.5 w-4.5 h-4.5 rounded border flex items-center justify-center shrink-0 transition ${
                                      sub.is_done
                                        ? 'bg-emerald-600 border-emerald-700 text-white'
                                        : 'bg-white border-charcoal-300 text-transparent'
                                    }`}
                                  >
                                    <Check className="w-3 h-3 stroke-[3]" />
                                  </button>

                                  <div
                                    onClick={() => {
                                      onClose();
                                      onOpenEventDetail(ev.id);
                                    }}
                                    className="min-w-0 flex-1 space-y-0.5"
                                  >
                                    <div className="flex items-start gap-1.5 flex-wrap">
                                      <span className="text-[10px] font-bold tabular-nums text-forest-800 bg-white border border-ivory-300 px-1.5 py-0.5 rounded shrink-0">
                                        {sub.start_time
                                          ? `${sub.start_time}${sub.end_time ? `~${sub.end_time}` : ''}`
                                          : L('미정', '未定', 'TBD')}
                                      </span>
                                      <span
                                        className={`font-semibold leading-snug ${
                                          sub.is_done ? 'line-through text-charcoal-400' : 'text-charcoal-900'
                                        } ${subTranslated ? 'break-words' : 'truncate flex-1 min-w-0'}`}
                                      >
                                        {subTitle}
                                      </span>
                                    </div>

                                    {(sub.location || attCount > 0 || remCount > 0 || sub.url || showSubTrans) && (
                                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-charcoal-500">
                                        {sub.location && (
                                          <span className={subTranslated ? 'break-words' : 'truncate max-w-[160px]'}>
                                            📍 {subLocation}
                                          </span>
                                        )}
                                        {attCount > 0 && (
                                          <span className="inline-flex items-center gap-0.5 text-charcoal-600">
                                            <Paperclip className="w-2.5 h-2.5" />
                                            {attCount}
                                          </span>
                                        )}
                                        {remCount > 0 && (
                                          <span className="inline-flex items-center gap-0.5 text-forest-700">
                                            <Bell className="w-2.5 h-2.5" />
                                            {remCount}
                                          </span>
                                        )}
                                        {sub.url && <ExternalLink className="w-2.5 h-2.5 text-sky-700" />}
                                        <TranslateButton
                                          visible={showSubTrans}
                                          translated={subTranslated}
                                          loading={translator.isTranslating(subKey)}
                                          error={translator.getError(subKey)}
                                          onClick={(e) => {
                                            e.stopPropagation();
                                            void translator.toggleTranslate(
                                              subKey,
                                              { title: sub.title, location: sub.location, memo: sub.memo },
                                              'shared-calendar-sub-event'
                                            );
                                          }}
                                        />
                                      </div>
                                    )}

                                    {sub.memo && subTranslated && (
                                      <p className="text-[11px] text-charcoal-600 whitespace-pre-wrap break-words leading-relaxed pt-0.5">
                                        {subMemo}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  </div>
                </div>
              );
            })
          )}
          {regularDayEvents.length > 0 && (
            <div className="pt-1 text-center text-[11px] text-charcoal-400">
              💡{' '}
              {regularDayEvents.length > 1 && onReorderEvents
                ? L(
                    '우측 ⋮⋮ 드래그로 캘린더 표시 순서 변경 · 카드를 꾹 눌러 다른 날짜로 이동·복사',
                    '右の⋮⋮をドラッグで表示順を変更・カード長押しで別の日へ移動・コピー',
                    'Drag ⋮⋮ to reorder display priority · Long-press card to move or copy to another date'
                  )
                : L(
                    '일정 카드를 꾹 눌러 달력의 다른 날짜로 드래그해 이동·복사할 수 있습니다.',
                    '予定カードを長押しして別の日へドラッグすると移動・コピーできます。',
                    'Long-press any card and drag onto another date to Move or Copy.'
                  )}
            </div>
          )}
        </div>

        {/* Sticky Bottom Chat-Style Quick Add Bar inside Day Detail Sheet */}
        {onSubmitQuickEvent && (
          <QuickAddEventBar
            variant="sheet"
            baseDate={selectedDate}
            viewYear={viewYear}
            viewMonth={viewMonth}
            activeSpace={activeSpace}
            spaces={spaces}
            isAllSpaces={isAllSpaces}
            onSubmitQuickEvent={onSubmitQuickEvent}
            onOpenDetailModal={(ymd, prefill) => {
              onClose();
              onOpenNewEvent(ymd, prefill);
            }}
            onFocusChange={(focused) => {
              if (focused) setExpanded(true);
            }}
          />
        )}
      </div>

      {/* Floating drag preview rendered in body portal so sheet transforms never offset coordinates */}
      {reorderDrag.isDragging &&
        reorderDrag.floatingRect &&
        draggingReorderInst && (
          <div
            style={{
              position: 'fixed',
              top: reorderDrag.floatingRect.top,
              left: reorderDrag.floatingRect.left,
              width: reorderDrag.floatingRect.width,
              zIndex: 9999,
            }}
            className="pointer-events-none p-3.5 rounded-2xl border-2 border-forest-600 bg-white shadow-2xl scale-[1.015] text-charcoal-900"
          >
            <div className="flex items-center gap-3">
              <span
                className="w-1.5 h-8 rounded-full shrink-0"
                style={{ backgroundColor: draggingReorderInst.event.color }}
              />
              <div className="min-w-0 flex-1">
                <div className="text-sm font-bold truncate text-charcoal-900">
                  {draggingReorderInst.event.title}
                </div>
                <div className="text-xs text-charcoal-500">
                  {draggingReorderInst.event.is_all_day
                    ? L('하루 종일', '終日', 'All Day')
                    : `${draggingReorderInst.event.start_time || ''}${
                        draggingReorderInst.event.end_time ? ` ~ ${draggingReorderInst.event.end_time}` : ''
                      }`}
                </div>
              </div>
              <span className="p-1.5 rounded-lg bg-forest-700 text-white shrink-0">
                <GripVertical className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>
        )}
    </div>,
    document.body
  );
};
