import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  AlarmClock,
  AlertTriangle,
  Bell,
  BellRing,
  BookMarked,
  Cake,
  CalendarPlus,
  Check,
  CheckSquare,
  ChevronLeft,
  ChevronRight,
  Clock,
  Copy,
  Edit2,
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
  Settings,
  Sparkles,
  Sun,
  ThumbsUp,
  Trash2,
  Undo2,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { scheduleNativeLocalAlarmsSync, triggerHaptic } from '../../utils/nativeBridge';
import {
  CalendarEventItem,
  CalendarSubEventItem,
  CollabSpace,
  ProjectJumpFocusTarget,
  SpaceAnniversary,
  SpaceSelection,
  TodoSnoozeRequest,
} from '../../types/spaces';
import {
  applyOptimisticTodoChecklistToggle,
  buildPendingTodoSummary,
  formatSnoozeUntilShort,
  formatTodoNagIntervalLabel,
  formatTodoOverdueLabel,
  getNowJstContext,
  getTodoChecklistOccurrenceProgress,
  getTodoOccurrenceState,
} from '../../utils/todoEventUtils';
import {
  AnniversaryDDaySummary,
  AnniversaryOccurrence,
  computeAnniversaryDDay,
  expandAnniversariesForRange,
  formatBaseCalendarBadge,
} from '../../utils/anniversaryUtils';
import {
  buildMonthGrid,
  compareDayEvents,
  ExpandedEventInstance,
  expandEventsForRange,
  formatShortDate,
  getSubEventsForInstanceDate,
  layoutWeekEvents,
  MonthCell,
  parseYmd,
} from '../../utils/calendarUtils';
import { getJstTodayStr } from '../../utils/dateTime';
import { CompactShiftBadge, getCompactShiftBadge, SyncedShiftRow } from '../../utils/shiftDisplay';
import {
  CalendarHolidayPrefs,
  getHolidaysForRange,
  loadCalendarHolidayPrefs,
  LocalizedStatutoryHoliday,
  saveCalendarHolidayPrefs,
} from '../../utils/statutoryHolidays';
import { useModalBackHandler } from '../../utils/modalHistory';
import { Button } from '../common/Button';
import { CountryFlag } from '../common/CountryFlag';
import { Modal } from '../common/Modal';
import { TranslateButton } from '../common/TranslateButton';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import { reorderArray, useVerticalPointerDragReorder } from '../../hooks/useVerticalPointerDragReorder';
import { AnniversaryDetailModal } from './AnniversaryDetailModal';
import { AnniversaryManagerModal } from './AnniversaryManagerModal';
import { TodoSnoozeControls } from './TodoSnoozeControls';
import { CalendarAnniversaryBar } from './CalendarAnniversaryBar';
import { EventEditorModal } from './EventEditorModal';
import { EventDetailChatModal } from './EventDetailChatModal';
import { ProjectDeadlineDetailModal, ProjectSyncModalTarget } from './ProjectDeadlineDetailModal';
import { MobileDayBottomSheet } from './MobileDayBottomSheet';
import { QuickAddBottomSheet } from './QuickAddBottomSheet';
import { QuickAddEventBar, QuickAddSubmitPayload } from './QuickAddEventBar';
import { TodoSummaryModal } from './TodoSummaryModal';
import { LinkedProjectsHeaderControl } from '../spaces/LinkedProjectsHeaderControl';
import { SpaceOriginBadge } from '../spaces/SpaceOriginBadge';
import { DraggableFab } from '../common/DraggableFab';
import type { QuickEventPrefill } from '../../utils/quickEventParser';

interface SharedCalendarPageProps {
  spaces: CollabSpace[];
  activeSpace: CollabSpace | null;
  isAllSpaces: boolean;
  defaultWriteSpace: CollabSpace | null;
  onSelectSpace: (spaceId: SpaceSelection) => void;
  onOpenCreateSpace: () => void;
  onOpenSpaceSettings: (space: CollabSpace) => void;
  onOpenActivityFeed: () => void;
  onJumpToThought: (thoughtId: number, spaceId?: number) => void;
  onJumpToMindmapProject: (projectId: number, focusTarget?: ProjectJumpFocusTarget) => void;
  onSpacesNeedRefresh: () => void;
  realtimeTick: number;
  initialFocusEventId?: number | null;
  initialFocusDate?: string | null;
  initialFocusSpaceId?: number | null;
  onConsumeInitialFocus?: () => void;
}

const WEEKDAYS_KO = ['일', '월', '화', '수', '목', '금', '토'];
const WEEKDAYS_JA = ['日', '月', '火', '水', '木', '金', '土'];
const WEEKDAYS_EN = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];

interface YearMonth {
  year: number;
  month0: number;
}

function shiftYearMonth(year: number, month0: number, delta: number): YearMonth {
  const total = year * 12 + month0 + delta;
  const nextYear = Math.floor(total / 12);
  const nextMonth0 = ((total % 12) + 12) % 12;
  return { year: nextYear, month0: nextMonth0 };
}

interface CalendarMonthPaneProps {
  weeks: MonthCell[][];
  expandedInstances: ExpandedEventInstance[];
  anniversariesByDate: Record<string, AnniversaryOccurrence[]>;
  holidaysByDate: Record<string, LocalizedStatutoryHoliday[]>;
  shiftBadgesByDate?: Record<string, CompactShiftBadge>;
  spacesById?: Map<number, CollabSpace>;
  showSpaceBadge?: boolean;
  showSpaceDot?: boolean;
  weekdays: string[];
  todayStr: string;
  selectedDate: string;
  currentUserId?: number | null;
  isActive: boolean;
  cardDragHoveredDate: string | null;
  dropChoiceTargetDate: string | null;
  hasPendingAction: boolean;
  copySelectedDates?: string[];
  isCompactViewport: boolean;
  onDateCellClick?: (ymd: string) => void;
  onDateContextMenu?: (e: React.MouseEvent, ymd: string) => void;
  onDatePointerDown?: (e: React.PointerEvent, ymd: string) => void;
  onPointerMoveLongPress?: (e: React.PointerEvent) => void;
  onClearLongPress?: () => void;
}

const CalendarMonthPane = React.memo<CalendarMonthPaneProps>(
  ({
    weeks,
    expandedInstances,
    anniversariesByDate,
    holidaysByDate,
    shiftBadgesByDate,
    spacesById,
    showSpaceBadge = false,
    showSpaceDot = true,
    weekdays,
    todayStr,
    selectedDate,
    currentUserId,
    isActive,
    cardDragHoveredDate,
    dropChoiceTargetDate,
    hasPendingAction,
    copySelectedDates,
    isCompactViewport,
    onDateCellClick,
    onDateContextMenu,
    onDatePointerDown,
    onPointerMoveLongPress,
    onClearLongPress,
  }) => {
    const nowCtx = getNowJstContext();
    return (
      <>
        {/* Weekday Header */}
        <div className="grid grid-cols-7 border-b border-ivory-200 bg-ivory-50/90">
          {weekdays.map((wd, idx) => (
            <div
              key={wd}
              className={`py-2 text-center text-[11px] font-semibold ${
                idx === 0 ? 'text-rose-600' : idx === 6 ? 'text-sky-700' : 'text-charcoal-500'
              }`}
            >
              {wd}
            </div>
          ))}
        </div>

        {/* Week Rows with Two-Layer Spanning + Per-Day Multi-Line Stack */}
        <div className="divide-y divide-ivory-200">
          {weeks.map((week, wIdx) => {
            const weekLayout = layoutWeekEvents(week, expandedInstances, {
              maxSlots: 4,
              isCompactViewport,
              showSpaceDot: showSpaceBadge && showSpaceDot,
              hasChecklistBadge: (inst) => {
                const ev = inst.event;
                if (ev.is_todo) {
                  return getTodoChecklistOccurrenceProgress(ev, inst.startDate, currentUserId).totalCount > 0;
                }
                return (ev.sub_event_count || 0) > 0;
              },
              isOverdue: (inst) => {
                const ev = inst.event;
                if (!ev.is_todo) return false;
                return getTodoOccurrenceState(ev, inst.startDate, currentUserId, nowCtx).isOverdue;
              },
            });

            const renderEventBar = (params: {
              instance: ExpandedEventInstance;
              isSpanning: boolean;
              continuesBefore: boolean;
              continuesAfter: boolean;
              maxLines: 1 | 2 | 3;
              isCrowded: boolean;
              gridColumn?: string;
            }) => {
              const {
                instance,
                isSpanning,
                continuesBefore,
                continuesAfter,
                maxLines,
                isCrowded,
                gridColumn,
              } = params;
              const ev = instance.event;
              const isProjectSync = Boolean(ev.is_project_sync && ev.project_sync);
              const isProposed = ev.event_status === 'PROPOSED';
              const todoState = ev.is_todo
                ? getTodoOccurrenceState(ev, instance.startDate, currentUserId, nowCtx)
                : null;
              const evSpace = showSpaceBadge ? spacesById?.get(ev.space_id) : null;
              const checklistLabel = (() => {
                if (ev.is_todo) {
                  const clProg = getTodoChecklistOccurrenceProgress(ev, instance.startDate, currentUserId);
                  return clProg.totalCount > 0 ? `${clProg.checkedCount}/${clProg.totalCount}` : null;
                }
                if ((ev.sub_event_count || 0) <= 0) return null;
                return (ev.sub_event_done_count || 0) > 0
                  ? `${ev.sub_event_done_count}/${ev.sub_event_count}`
                  : String(ev.sub_event_count);
              })();

              const colorStyle: React.CSSProperties = isProposed
                ? {
                    borderColor: ev.color,
                    backgroundColor: `${ev.color}18`,
                    color:
                      ev.text_color && ev.text_color.toUpperCase() !== '#FFFFFF'
                        ? ev.text_color
                        : ev.color,
                  }
                : {
                    backgroundColor: ev.color,
                    color: ev.text_color || '#ffffff',
                  };

              const radiusMarginClass = isSpanning
                ? `${continuesBefore ? 'ml-0 rounded-l-none' : 'ml-[3px] rounded-l-md'} ${
                    continuesAfter ? 'mr-0 rounded-r-none' : 'mr-[3px] rounded-r-md'
                  }`
                : 'mx-[3px] rounded-md';
              const statusClass = `${isProposed ? 'border border-dashed' : ''} ${
                todoState?.isDone ? 'opacity-50 line-through' : ''
              } ${todoState?.isOverdue ? 'ring-1 ring-rose-500' : ''}`;

              if (maxLines > 1) {
                return (
                  <div
                    key={instance.instanceKey}
                    style={{
                      WebkitUserSelect: 'none',
                      userSelect: 'none',
                      WebkitTouchCallout: 'none',
                      ...colorStyle,
                    }}
                    className={`pointer-events-none ${radiusMarginClass} ${statusClass} px-1 sm:px-1.5 py-[2.5px] font-bold cal-bar-title`}
                  >
                    <div className={`cal-bar-clip ${maxLines === 2 ? 'cal-bar-lines-2' : 'cal-bar-lines-3'}`}>
                      {showSpaceDot && evSpace && !continuesBefore && (
                        <span
                          className="inline-block align-middle w-1.5 h-1.5 rounded-full mr-0.5 sm:mr-1 ring-1 ring-white/85"
                          style={{ backgroundColor: evSpace.color }}
                        />
                      )}
                      {todoState && !continuesBefore && (
                        <span className="cal-bar-meta inline align-baseline mr-0.5">
                          {todoState.isDone ? '☑' : '☐'}
                        </span>
                      )}
                      {isProjectSync && !continuesBefore && (
                        <span className="inline align-baseline mr-0.5">
                          {ev.project_sync?.project_emoji || '📌'}
                        </span>
                      )}
                      {isProposed && <span className="inline align-baseline mr-0.5">?</span>}
                      {!ev.is_all_day && ev.start_time && !continuesBefore && (
                        <span className="inline cal-bar-meta opacity-90 tabular-nums tracking-tight whitespace-nowrap mr-1">
                          {ev.start_time}
                        </span>
                      )}
                      <span>{ev.title}</span>
                      {todoState?.isOverdue && (
                        <span
                          style={{ fontSize: '0.8em' }}
                          className="inline-flex align-middle items-center justify-center w-[1.25em] h-[1.25em] rounded-full bg-rose-600 text-white font-black ring-1 ring-white ml-1"
                        >
                          !
                        </span>
                      )}
                      {ev.recurrence_type !== 'NONE' && (
                        <Repeat className="w-[0.9em] h-[0.9em] hidden sm:inline align-middle opacity-85 ml-1" />
                      )}
                      {checklistLabel && (
                        <span className="inline-flex align-middle items-center gap-0.5 cal-bar-meta px-1 py-[0.5px] rounded bg-black/15 opacity-95 tabular-nums whitespace-nowrap ml-1">
                          <ListChecks className="w-[0.95em] h-[0.95em] shrink-0" />
                          <span>{checklistLabel}</span>
                        </span>
                      )}
                      {ev.comment_count > 0 && (
                        <span className="hidden sm:inline-flex align-middle items-center gap-0.5 cal-bar-meta opacity-90 ml-1">
                          <MessageSquare className="w-[0.9em] h-[0.9em]" />
                          {ev.comment_count}
                        </span>
                      )}
                    </div>
                  </div>
                );
              }

              return (
                <div
                  key={instance.instanceKey}
                  style={{
                    ...(gridColumn ? { gridColumn } : {}),
                    height: 'var(--cal-slot-h)',
                    WebkitUserSelect: 'none',
                    userSelect: 'none',
                    WebkitTouchCallout: 'none',
                    ...colorStyle,
                  }}
                  className={`pointer-events-none ${radiusMarginClass} ${statusClass} px-1 flex items-center gap-0.5 font-bold overflow-hidden whitespace-nowrap [text-overflow:clip] cal-bar-title`}
                >
                  {showSpaceDot && evSpace && !continuesBefore && (
                    <span
                      className="w-1.5 h-1.5 rounded-full shrink-0 ring-1 ring-white/85"
                      style={{ backgroundColor: evSpace.color }}
                    />
                  )}
                  {todoState && !continuesBefore && (
                    <span className="shrink-0 leading-none cal-bar-meta">
                      {todoState.isDone ? '☑' : '☐'}
                    </span>
                  )}
                  {isProjectSync && !continuesBefore && (
                    <span className="shrink-0 leading-none">
                      {ev.project_sync?.project_emoji || '📌'}
                    </span>
                  )}
                  {isProposed && <span className="shrink-0">?</span>}
                  {!ev.is_all_day && ev.start_time && !continuesBefore && (
                    <span className="opacity-90 shrink-0 cal-bar-meta tabular-nums tracking-tight whitespace-nowrap">
                      {ev.start_time}
                    </span>
                  )}
                  <span className="min-w-0 flex-1 overflow-hidden whitespace-nowrap [text-overflow:clip]">
                    {ev.title}
                  </span>
                  {todoState?.isOverdue && (
                    <span
                      style={{ fontSize: '0.8em' }}
                      className="shrink-0 inline-flex items-center justify-center w-[1.25em] h-[1.25em] rounded-full bg-rose-600 text-white font-black ring-1 ring-white"
                    >
                      !
                    </span>
                  )}
                  {!isCrowded && ev.recurrence_type !== 'NONE' && (
                    <Repeat className="w-[0.9em] h-[0.9em] shrink-0 opacity-85 hidden sm:inline" />
                  )}
                  {!isCrowded && checklistLabel && (
                    <span className="inline-flex shrink-0 items-center gap-0.5 cal-bar-meta px-1 py-[0.5px] rounded bg-black/15 opacity-95 tabular-nums whitespace-nowrap">
                      <ListChecks className="w-[0.95em] h-[0.95em] shrink-0" />
                      <span>{checklistLabel}</span>
                    </span>
                  )}
                  {!isCrowded && ev.comment_count > 0 && (
                    <span className="ml-auto shrink-0 hidden sm:inline-flex items-center gap-0.5 cal-bar-meta opacity-90">
                      <MessageSquare className="w-[0.9em] h-[0.9em]" />
                      {ev.comment_count}
                    </span>
                  )}
                </div>
              );
            };

            return (
              <div key={wIdx} className="cal-week-row relative min-h-[124px] sm:min-h-[136px]">
                {/* Background 7 Date Cells */}
                <div className="grid grid-cols-7 divide-x divide-ivory-200 absolute inset-0">
                  {week.map((cell, cIdx) => {
                    const isToday = cell.ymd === todayStr;
                    const isSelected = cell.ymd === selectedDate;
                    const isCopySelected = Boolean(copySelectedDates?.includes(cell.ymd));
                    const dayAnnivs = anniversariesByDate[cell.ymd] || [];
                    const hasAnniversary = dayAnnivs.length > 0;
                    const dayHolidays = holidaysByDate[cell.ymd] || [];
                    const isRedHoliday = dayHolidays.some((h) => h.isRedDay);
                    const holidayLabel = dayHolidays.map((h) => h.labelWithFlag).join(' · ');
                    const shiftBadge = shiftBadgesByDate?.[cell.ymd];
                    const isDragOver =
                      isActive &&
                      (cardDragHoveredDate === cell.ymd ||
                        dropChoiceTargetDate === cell.ymd);

                    return (
                      <div
                        key={cell.ymd}
                        data-calendar-date={isActive ? cell.ymd : undefined}
                        style={{
                          WebkitUserSelect: 'none',
                          userSelect: 'none',
                          WebkitTouchCallout: 'none',
                        }}
                        onClick={isActive ? () => onDateCellClick?.(cell.ymd) : undefined}
                        onContextMenu={isActive ? (e) => onDateContextMenu?.(e, cell.ymd) : undefined}
                        onPointerDown={isActive ? (e) => onDatePointerDown?.(e, cell.ymd) : undefined}
                        onPointerMove={isActive ? onPointerMoveLongPress : undefined}
                        onPointerUp={isActive ? onClearLongPress : undefined}
                        onPointerCancel={isActive ? onClearLongPress : undefined}
                        onPointerLeave={isActive ? onClearLongPress : undefined}
                        className={`p-1 sm:p-1.5 transition-colors cursor-pointer flex flex-col justify-between ${
                          isCopySelected
                            ? 'bg-emerald-100 shadow-ms-copy'
                            : isDragOver
                            ? 'bg-sky-100'
                            : isSelected
                              ? 'bg-forest-50/90 shadow-ms-selected'
                              : !cell.inCurrentMonth
                                ? 'bg-ivory-50/75 hover:bg-ivory-100/80'
                                : hasAnniversary
                                  ? 'bg-gold-100/45 hover:bg-gold-100/75'
                                  : 'bg-white hover:bg-ivory-50'
                        } ${hasPendingAction && !isDragOver && !isCopySelected ? 'hover:bg-emerald-100/80' : ''}`}
                      >
                        <div className="flex items-center justify-between gap-1 min-w-0">
                          <div className="flex items-center gap-1 min-w-0 flex-1">
                            <span
                              className={`inline-flex items-center justify-center w-5 h-5 sm:w-6 sm:h-6 rounded-full font-display text-[10px] sm:text-[11px] font-bold tabular-nums shrink-0 ${
                                isToday
                                  ? isRedHoliday
                                    ? 'bg-rose-600 text-white shadow-xs'
                                    : 'bg-forest-700 text-white shadow-xs'
                                  : !cell.inCurrentMonth
                                    ? isRedHoliday || cIdx === 0
                                      ? 'text-rose-300'
                                      : 'text-charcoal-300'
                                    : isRedHoliday || cIdx === 0
                                      ? 'text-rose-600'
                                      : cIdx === 6
                                        ? 'text-sky-700'
                                        : 'text-charcoal-800'
                              }`}
                            >
                              {cell.day}
                            </span>
                            {isCopySelected && (
                              <span className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-emerald-600 text-white shrink-0">
                                <Check className="w-2.5 h-2.5 stroke-[3]" />
                              </span>
                            )}
                            {dayHolidays.length > 0 && (
                              <span
                                title={holidayLabel}
                                className={`hidden sm:inline-flex items-center gap-1 min-w-0 overflow-hidden text-[10px] font-bold leading-tight ${
                                  !cell.inCurrentMonth
                                    ? isRedHoliday
                                      ? 'text-rose-300'
                                      : 'text-charcoal-300'
                                    : isRedHoliday
                                      ? 'text-rose-600'
                                      : 'text-charcoal-500'
                                }`}
                              >
                                {dayHolidays.map((h, hIdx) => (
                                  <span
                                    key={h.key}
                                    className="inline-flex items-center gap-0.5 min-w-0 truncate"
                                  >
                                    {hIdx > 0 && <span className="shrink-0 opacity-60">·</span>}
                                    <span className="inline-flex items-center gap-0.5 shrink-0">
                                      {h.countries.map((country) => (
                                        <CountryFlag
                                          key={country}
                                          country={country}
                                          className={`w-3 h-2 ${!cell.inCurrentMonth ? 'opacity-50' : ''}`}
                                        />
                                      ))}
                                    </span>
                                    <span className="truncate">{h.name}</span>
                                  </span>
                                ))}
                              </span>
                            )}
                          </div>

                          {(hasAnniversary || shiftBadge) && (
                            <div
                              className={`flex items-center justify-end gap-0.5 min-w-0 shrink-0 ${
                                dayHolidays.length > 0 ? 'max-w-[48%]' : ''
                              }`}
                            >
                              {hasAnniversary && (
                                <span
                                  title={dayAnnivs
                                    .map((a) => {
                                      const sp = showSpaceBadge ? spacesById?.get(a.anniversary.space_id) : null;
                                      return sp ? `[${sp.name}] 🎂 ${a.anniversary.title}` : `🎂 ${a.anniversary.title}`;
                                    })
                                    .join('\n')}
                                  className="pointer-events-none min-w-0 max-w-full inline-flex items-center gap-0.5 px-1 py-0.5 rounded-md bg-rose-100 text-rose-800 border border-rose-200/90 text-[9px] sm:text-[10px] font-bold leading-none overflow-hidden"
                                >
                                  <Cake className="w-2.5 h-2.5 shrink-0 text-rose-600" />
                                  <span className="hidden sm:inline truncate">
                                    {dayAnnivs[0].anniversary.title}
                                  </span>
                                  {dayAnnivs.length > 1 && (
                                    <span className="shrink-0 text-[9px] text-rose-700">
                                      +{dayAnnivs.length - 1}
                                    </span>
                                  )}
                                </span>
                              )}

                              {shiftBadge && (
                                <span className="inline-flex items-center gap-0.5 shrink-0">
                                  <span
                                    title={shiftBadge.title}
                                    className={`inline-flex items-center justify-center rounded border px-1 py-0 text-[9px] sm:text-[10px] sm:px-1.5 leading-[14px] sm:leading-[16px] font-bold whitespace-nowrap ${
                                      shiftBadge.className
                                    } ${!cell.inCurrentMonth ? 'opacity-50' : ''}`}
                                  >
                                    {shiftBadge.label}
                                  </span>
                                  {shiftBadge.secondaryLabel && (
                                    <span
                                      title={shiftBadge.title}
                                      className={`hidden sm:inline-flex items-center justify-center rounded border px-1 py-0 text-[10px] leading-[16px] font-bold whitespace-nowrap ${
                                        shiftBadge.secondaryClassName || ''
                                      } ${!cell.inCurrentMonth ? 'opacity-50' : ''}`}
                                    >
                                      {shiftBadge.secondaryLabel}
                                    </span>
                                  )}
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Layer A: Multi-day / Cross-week Spanning Bars Overlay */}
                {weekLayout.spanningLaneCount > 0 && (
                  <div className="absolute inset-x-0 top-7 sm:top-8 pointer-events-none">
                    <div className="grid grid-cols-7 gap-y-[2px]">
                      {Array.from({ length: weekLayout.spanningLaneCount }).map((_, laneIdx) => {
                        const laneBars = weekLayout.spanningBars.filter((b) => b.lane === laneIdx);
                        return (
                          <div
                            key={laneIdx}
                            style={{ height: 'var(--cal-slot-h)' }}
                            className="col-span-7 grid grid-cols-7 items-center"
                          >
                            {laneBars.map((bar) =>
                              renderEventBar({
                                instance: bar.instance,
                                isSpanning: true,
                                continuesBefore: bar.continuesBefore,
                                continuesAfter: bar.continuesAfter,
                                maxLines: 1,
                                isCrowded: false,
                                gridColumn: `${bar.colStart + 1} / span ${bar.colSpan}`,
                              })
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Layer B: Per-Day Independent Single-Day Vertical Stacks + Option 2 Overflow Chip */}
                <div className="relative pt-7 sm:pt-8 pb-1.5 pointer-events-none">
                  <div className="grid grid-cols-7 items-start">
                    {weekLayout.columns.map((col) => (
                      <div
                        key={col.ymd}
                        style={{
                          paddingTop:
                            col.reservedTop > 0
                              ? `calc(${col.reservedTop} * var(--cal-slot-stride))`
                              : undefined,
                        }}
                        className="min-w-0 flex flex-col gap-[2px]"
                      >
                        {col.singleEvents.map((item) =>
                          renderEventBar({
                            instance: item.instance,
                            isSpanning: false,
                            continuesBefore: false,
                            continuesAfter: false,
                            maxLines: item.maxLines,
                            isCrowded: item.isCrowded,
                          })
                        )}
                        {col.overflowCount > 0 && (
                          <div
                            style={{ height: 'var(--cal-slot-h)' }}
                            className="pointer-events-none mx-[3px] px-1.5 rounded-md bg-ivory-100/95 border border-ivory-200/90 text-charcoal-600 cal-bar-meta font-bold flex items-center justify-start truncate"
                          >
                            +{col.overflowCount}
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                </div>
              </div>
            );
          })}
        </div>
      </>
    );
  }
);
CalendarMonthPane.displayName = 'CalendarMonthPane';

export const SharedCalendarPage: React.FC<SharedCalendarPageProps> = ({
  spaces,
  activeSpace,
  isAllSpaces,
  defaultWriteSpace,
  onSelectSpace,
  onOpenCreateSpace,
  onOpenSpaceSettings,
  onOpenActivityFeed,
  onJumpToThought,
  onJumpToMindmapProject,
  onSpacesNeedRefresh,
  realtimeTick,
  initialFocusEventId,
  initialFocusDate,
  initialFocusSpaceId,
  onConsumeInitialFocus,
}) => {
  const { user } = useAuth();
  const { L, language } = useLanguage();
  const translator = useContentTranslation();
  const todayStr = useMemo(() => getJstTodayStr(), []);
  const todayParsed = useMemo(() => parseYmd(todayStr), [todayStr]);
  const [isCompactViewport, setIsCompactViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 640 : false
  );
  useEffect(() => {
    if (typeof window === 'undefined' || !window.matchMedia) return;
    const mq = window.matchMedia('(max-width: 639px)');
    const update = () => setIsCompactViewport(mq.matches);
    update();
    mq.addEventListener?.('change', update);
    return () => mq.removeEventListener?.('change', update);
  }, []);

  const spacesById = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const totalUnread = useMemo(() => spaces.reduce((sum, s) => sum + (s.unread_count || 0), 0), [spaces]);
  const hasContext = isAllSpaces ? spaces.length > 0 : Boolean(activeSpace);

  const [viewYear, setViewYear] = useState(todayParsed.year);
  const [viewMonth0, setViewMonth0] = useState(todayParsed.month - 1);
  const [selectedDate, setSelectedDate] = useState(todayStr);

  const [events, setEvents] = useState<CalendarEventItem[]>([]);
  const [recentEvents, setRecentEvents] = useState<CalendarEventItem[]>([]);
  const [anniversaries, setAnniversaries] = useState<SpaceAnniversary[]>([]);
  const [syncedShiftsByDate, setSyncedShiftsByDate] = useState<Record<string, SyncedShiftRow>>({});
  const [anniversaryManagerOpen, setAnniversaryManagerOpen] = useState(false);
  const [anniversaryManageSpaceId, setAnniversaryManageSpaceId] = useState<number | null>(null);
  const [holidayPrefs, setHolidayPrefs] = useState<CalendarHolidayPrefs>(() =>
    loadCalendarHolidayPrefs(user?.id)
  );
  useEffect(() => {
    setHolidayPrefs(loadCalendarHolidayPrefs(user?.id));
  }, [user?.id]);
  const handleChangeHolidayPrefs = useCallback(
    (next: CalendarHolidayPrefs) => {
      setHolidayPrefs(next);
      saveCalendarHolidayPrefs(next, user?.id);
    },
    [user?.id]
  );
  const [showSpaceDot, setShowSpaceDot] = useState<boolean>(() => {
    try {
      return localStorage.getItem('pj_calendar_show_space_dot') !== '0';
    } catch {
      return true;
    }
  });
  const handleToggleShowSpaceDot = useCallback(() => {
    setShowSpaceDot((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('pj_calendar_show_space_dot', next ? '1' : '0');
      } catch {
        // ignore storage errors
      }
      return next;
    });
  }, []);
  const toolbarRef = useRef<HTMLDivElement | null>(null);
  const [showStickyMonthBar, setShowStickyMonthBar] = useState(false);
  useEffect(() => {
    if (!hasContext) {
      setShowStickyMonthBar(false);
      return;
    }
    const updateSticky = () => {
      const el = toolbarRef.current;
      if (!el) return;
      const rect = el.getBoundingClientRect();
      setShowStickyMonthBar(rect.bottom <= 52);
    };
    updateSticky();
    window.addEventListener('scroll', updateSticky, { passive: true });
    window.addEventListener('resize', updateSticky, { passive: true });
    return () => {
      window.removeEventListener('scroll', updateSticky);
      window.removeEventListener('resize', updateSticky);
    };
  }, [hasContext]);
  const [detailAnniversary, setDetailAnniversary] = useState<{
    anniversary: SpaceAnniversary;
    occurrence: AnniversaryOccurrence | null;
  } | null>(null);
  const [loading, setLoading] = useState(false);
  const [toastMsg, setToastMsg] = useState('');

  // Modals & TimeTree Popups
  const [editorOpen, setEditorOpen] = useState(false);
  const [editorInitialDate, setEditorInitialDate] = useState(todayStr);
  const [editorPrefill, setEditorPrefill] = useState<QuickEventPrefill | null>(null);
  const [editingEvent, setEditingEvent] = useState<CalendarEventItem | null>(null);
  const [quickComposerOpen, setQuickComposerOpen] = useState(false);
  const [quickCreatedToast, setQuickCreatedToast] = useState<{
    event: CalendarEventItem;
    summary: string;
  } | null>(null);
  const [undoingQuickEvent, setUndoingQuickEvent] = useState(false);
  const quickToastTimerRef = useRef<number | null>(null);
  const [detailEventId, setDetailEventId] = useState<number | null>(null);
  const [detailEventSpaceId, setDetailEventSpaceId] = useState<number | null>(null);
  const [detailOccurrenceDate, setDetailOccurrenceDate] = useState<string | null>(null);
  const [todoSummaryOpen, setTodoSummaryOpen] = useState(false);
  const [sidebarSnoozeOpenKey, setSidebarSnoozeOpenKey] = useState<string | null>(null);
  const [projectSyncDetailTarget, setProjectSyncDetailTarget] = useState<ProjectSyncModalTarget | null>(null);
  const [autoOpenSubEventAdd, setAutoOpenSubEventAdd] = useState(false);

  // Long-press / Right-click popups & Mobile slide-up bottom sheet
  const [quickAddDate, setQuickAddDate] = useState<string | null>(null);
  const [eventActionTarget, setEventActionTarget] = useState<CalendarEventItem | null>(null);
  const [mobileDaySheetOpen, setMobileDaySheetOpen] = useState(false);

  // Move / Copy target-selection mode (TimeTree style — works across months too!)
  const [pendingAction, setPendingAction] = useState<
    | { type: 'move'; event: CalendarEventItem }
    | { type: 'copy'; event: CalendarEventItem; selectedDates: string[] }
    | null
  >(null);

  // Mobile/Tablet & Pointer Long-Press Card Drag-and-Drop state (from Bottom Sheet onto Calendar)
  const [cardDragState, setCardDragState] = useState<{
    event: CalendarEventItem;
    x: number;
    y: number;
    hoveredDate: string | null;
    mode: 'touch' | 'pointer';
  } | null>(null);
  const cardDragRef = useRef<{
    event: CalendarEventItem;
    hoveredDate: string | null;
    mode: 'touch' | 'pointer';
  } | null>(null);
  const cardDragEndedAtRef = useRef<number>(0);
  const ghostPillRef = useRef<HTMLDivElement | null>(null);

  // Floating [Move / Copy] choice popover right above the dropped date cell
  const [dropChoice, setDropChoice] = useState<{
    event: CalendarEventItem;
    targetDate: string;
    x: number;
    y: number;
  } | null>(null);
  useModalBackHandler(Boolean(dropChoice), () => setDropChoice(null));

  // Long-press pointer refs
  const longPressTimerRef = useRef<number | null>(null);
  const longPressStartRef = useRef<{ x: number; y: number } | null>(null);
  const longPressFiredRef = useRef(false);
  const restoreLongPressSelectionRef = useRef<(() => void) | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  // Month touch-swipe & slide-fade transition refs / state
  const swipeViewportRef = useRef<HTMLDivElement | null>(null);
  const prevPaneRef = useRef<HTMLDivElement | null>(null);
  const currPaneRef = useRef<HTMLDivElement | null>(null);
  const nextPaneRef = useRef<HTMLDivElement | null>(null);
  const viewYMRef = useRef<YearMonth>({ year: viewYear, month0: viewMonth0 });
  viewYMRef.current = { year: viewYear, month0: viewMonth0 };

  const [animTargetYM, setAnimTargetYM] = useState<YearMonth | null>(null);
  const animRef = useRef<{
    type: 'commit' | 'snapback';
    delta: -1 | 0 | 1;
    targetYM: YearMonth;
    timerId: number;
    cleanupTransitionEnd: (() => void) | null;
  } | null>(null);
  const queuedDeltaRef = useRef<number>(0);
  const swipeActiveRef = useRef<boolean>(false);
  const lastSwipeEndedAtRef = useRef<number>(0);
  const touchSessionRef = useRef<{
    touchId: number;
    startX: number;
    startY: number;
    lastX: number;
    width: number;
    lock: 'undecided' | 'horizontal' | 'vertical';
    samples: Array<{ x: number; t: number }>;
  } | null>(null);

  const showToast = useCallback((msg: string, durationMs = 2800) => {
    if (toastTimerRef.current !== null) {
      window.clearTimeout(toastTimerRef.current);
    }
    setToastMsg(msg);
    toastTimerRef.current = window.setTimeout(() => {
      toastTimerRef.current = null;
      setToastMsg((cur) => (cur === msg ? '' : cur));
    }, durationMs);
  }, []);

  const loadEvents = useCallback(async () => {
    if (!hasContext) return;
    try {
      const evEndpoint = isAllSpaces ? '/spaces/all/events' : `/spaces/${activeSpace!.id}/events`;
      const annEndpoint = isAllSpaces ? '/spaces/all/anniversaries' : `/spaces/${activeSpace!.id}/anniversaries`;
      const [evRes, annRes] = await Promise.all([
        api.get<{ events: CalendarEventItem[]; recentEvents: CalendarEventItem[] }>(evEndpoint),
        api
          .get<{ anniversaries: SpaceAnniversary[] }>(annEndpoint)
          .catch(() => ({ anniversaries: [] as SpaceAnniversary[] })),
      ]);
      setEvents(evRes.events || []);
      setRecentEvents(evRes.recentEvents || []);
      setAnniversaries(annRes.anniversaries || []);
    } catch {
      // ignore transient error
    }
  }, [hasContext, isAllSpaces, activeSpace?.id]);

  useEffect(() => {
    if (!hasContext) return;
    setLoading(true);
    void loadEvents().finally(() => setLoading(false));
  }, [hasContext, isAllSpaces, activeSpace?.id, loadEvents]);

  useEffect(() => {
    if (hasContext && realtimeTick > 0) {
      void loadEvents();
    }
  }, [realtimeTick, hasContext, isAllSpaces, activeSpace?.id, loadEvents]);

  useEffect(() => {
    if (!hasContext || !('serviceWorker' in navigator)) return;
    const onSwMsg = (event: MessageEvent) => {
      if (event.data?.type === 'TODO_ALARM_UPDATED') {
        void loadEvents();
      }
    };
    navigator.serviceWorker.addEventListener('message', onSwMsg);
    return () => {
      navigator.serviceWorker.removeEventListener('message', onSwMsg);
    };
  }, [hasContext, loadEvents]);

  const resetPaneStylesImmediate = useCallback(() => {
    const prevEl = prevPaneRef.current;
    const currEl = currPaneRef.current;
    const nextEl = nextPaneRef.current;

    if (currEl) {
      currEl.style.transition = 'none';
      currEl.style.transform = '';
      currEl.style.opacity = '1';
      currEl.style.willChange = '';
    }
    if (prevEl) {
      prevEl.style.transition = 'none';
      prevEl.style.transform = 'translate3d(-100%, 0, 0)';
      prevEl.style.opacity = '0';
      prevEl.style.visibility = 'hidden';
      prevEl.style.willChange = '';
    }
    if (nextEl) {
      nextEl.style.transition = 'none';
      nextEl.style.transform = 'translate3d(100%, 0, 0)';
      nextEl.style.opacity = '0';
      nextEl.style.visibility = 'hidden';
      nextEl.style.willChange = '';
    }
  }, []);

  const clearActiveAnimation = useCallback(() => {
    const active = animRef.current;
    if (!active) return;
    window.clearTimeout(active.timerId);
    active.cleanupTransitionEnd?.();
    animRef.current = null;
  }, []);

  const jumpToYearMonth = useCallback(
    (year: number, month0: number) => {
      clearActiveAnimation();
      queuedDeltaRef.current = 0;
      touchSessionRef.current = null;
      swipeActiveRef.current = false;
      setAnimTargetYM(null);
      if (viewYMRef.current.year === year && viewYMRef.current.month0 === month0) {
        resetPaneStylesImmediate();
      } else {
        setViewYear(year);
        setViewMonth0(month0);
      }
    },
    [clearActiveAnimation, resetPaneStylesImmediate]
  );

  // Handle deep link / jump from Shared Thought or Activity Feed
  useEffect(() => {
    if (initialFocusDate && /^\d{4}-\d{2}-\d{2}$/.test(initialFocusDate)) {
      const parsed = parseYmd(initialFocusDate);
      jumpToYearMonth(parsed.year, parsed.month - 1);
      setSelectedDate(initialFocusDate);
    }
    if (initialFocusEventId) {
      setDetailEventSpaceId(initialFocusSpaceId ?? null);
      setDetailOccurrenceDate(
        initialFocusDate && /^\d{4}-\d{2}-\d{2}$/.test(initialFocusDate) ? initialFocusDate : null
      );
      setDetailEventId(initialFocusEventId);
    }
    if (initialFocusDate || initialFocusEventId) {
      onConsumeInitialFocus?.();
    }
  }, [initialFocusEventId, initialFocusDate, initialFocusSpaceId, onConsumeInitialFocus, jumpToYearMonth]);

  const prevYM = useMemo(() => shiftYearMonth(viewYear, viewMonth0, -1), [viewYear, viewMonth0]);
  const nextYM = useMemo(() => shiftYearMonth(viewYear, viewMonth0, 1), [viewYear, viewMonth0]);

  const prevWeeks = useMemo(() => buildMonthGrid(prevYM.year, prevYM.month0), [prevYM.year, prevYM.month0]);
  const weeks = useMemo(() => buildMonthGrid(viewYear, viewMonth0), [viewYear, viewMonth0]);
  const nextWeeks = useMemo(() => buildMonthGrid(nextYM.year, nextYM.month0), [nextYM.year, nextYM.month0]);

  useEffect(() => {
    if (!hasContext) {
      setSyncedShiftsByDate({});
      return;
    }
    let cancelled = false;
    const rangeStart = prevWeeks[0][0].ymd;
    const rangeEnd = nextWeeks[nextWeeks.length - 1][6].ymd;
    const shiftEndpoint = isAllSpaces
      ? `/spaces/all/synced-shifts?startDate=${encodeURIComponent(rangeStart)}&endDate=${encodeURIComponent(rangeEnd)}`
      : `/spaces/${activeSpace!.id}/synced-shifts?startDate=${encodeURIComponent(rangeStart)}&endDate=${encodeURIComponent(rangeEnd)}`;

    api
      .get<{ enabled: boolean; shifts: SyncedShiftRow[] }>(shiftEndpoint)
      .then((res) => {
        if (cancelled) return;
        if (!res?.enabled || !Array.isArray(res.shifts)) {
          setSyncedShiftsByDate({});
          return;
        }
        const map: Record<string, SyncedShiftRow> = {};
        for (const row of res.shifts) {
          if (row?.work_date) {
            map[row.work_date] = {
              work_date: row.work_date,
              shift_type: row.shift_type,
              secondary_shift_type: row.secondary_shift_type ?? null,
            };
          }
        }
        setSyncedShiftsByDate(map);
      })
      .catch(() => {
        if (!cancelled) setSyncedShiftsByDate({});
      });

    return () => {
      cancelled = true;
    };
  }, [hasContext, isAllSpaces, activeSpace?.id, prevWeeks, nextWeeks, realtimeTick]);

  const shiftBadgesByDate = useMemo(() => {
    const badges: Record<string, CompactShiftBadge> = {};
    for (const [ymd, shift] of Object.entries(syncedShiftsByDate)) {
      const badge = getCompactShiftBadge(shift.shift_type, shift.secondary_shift_type, L);
      if (badge) badges[ymd] = badge;
    }
    return badges;
  }, [syncedShiftsByDate, L]);

  const selectedDayShiftBadge = shiftBadgesByDate[selectedDate] || null;

  const prevExpandedInstances = useMemo(
    () => expandEventsForRange(events, prevWeeks[0][0].ymd, prevWeeks[prevWeeks.length - 1][6].ymd),
    [events, prevWeeks]
  );
  const expandedInstances = useMemo(
    () => expandEventsForRange(events, weeks[0][0].ymd, weeks[weeks.length - 1][6].ymd),
    [events, weeks]
  );
  const nextExpandedInstances = useMemo(
    () => expandEventsForRange(events, nextWeeks[0][0].ymd, nextWeeks[nextWeeks.length - 1][6].ymd),
    [events, nextWeeks]
  );

  const indexAnniversariesByDate = useCallback(
    (grid: MonthCell[][]) => {
      const list = expandAnniversariesForRange(
        anniversaries,
        grid[0][0].ymd,
        grid[grid.length - 1][6].ymd
      );
      const map: Record<string, AnniversaryOccurrence[]> = {};
      for (const occ of list) {
        if (!map[occ.solarDate]) map[occ.solarDate] = [];
        map[occ.solarDate].push(occ);
      }
      return map;
    },
    [anniversaries]
  );

  const prevAnniversariesByDate = useMemo(
    () => indexAnniversariesByDate(prevWeeks),
    [indexAnniversariesByDate, prevWeeks]
  );
  const anniversariesByDate = useMemo(
    () => indexAnniversariesByDate(weeks),
    [indexAnniversariesByDate, weeks]
  );
  const nextAnniversariesByDate = useMemo(
    () => indexAnniversariesByDate(nextWeeks),
    [indexAnniversariesByDate, nextWeeks]
  );

  const selectedDayAnniversaries = useMemo(
    () => anniversariesByDate[selectedDate] || [],
    [anniversariesByDate, selectedDate]
  );

  const prevHolidaysByDate = useMemo(
    () => getHolidaysForRange(prevWeeks[0][0].ymd, prevWeeks[prevWeeks.length - 1][6].ymd, language, holidayPrefs),
    [prevWeeks, language, holidayPrefs]
  );
  const holidaysByDate = useMemo(
    () => getHolidaysForRange(weeks[0][0].ymd, weeks[weeks.length - 1][6].ymd, language, holidayPrefs),
    [weeks, language, holidayPrefs]
  );
  const nextHolidaysByDate = useMemo(
    () => getHolidaysForRange(nextWeeks[0][0].ymd, nextWeeks[nextWeeks.length - 1][6].ymd, language, holidayPrefs),
    [nextWeeks, language, holidayPrefs]
  );
  const selectedDayHolidays = useMemo(
    () => getHolidaysForRange(selectedDate, selectedDate, language, holidayPrefs)[selectedDate] || [],
    [selectedDate, language, holidayPrefs]
  );

  const selectedDayEvents = useMemo(() => {
    return expandedInstances
      .filter((inst) => inst.startDate <= selectedDate && inst.endDate >= selectedDate)
      .sort(compareDayEvents);
  }, [expandedInstances, selectedDate]);

  const regularSelectedDayEvents = useMemo(
    () => selectedDayEvents.filter((inst) => !inst.event.is_project_sync),
    [selectedDayEvents]
  );
  const projectSyncSelectedDayEvents = useMemo(
    () => selectedDayEvents.filter((inst) => Boolean(inst.event.is_project_sync)),
    [selectedDayEvents]
  );
  const orderedSidebarDayEvents = useMemo(
    () => [...regularSelectedDayEvents, ...projectSyncSelectedDayEvents],
    [regularSelectedDayEvents, projectSyncSelectedDayEvents]
  );

  const handleReorderDayEvents = useCallback(
    async (orderedEvents: CalendarEventItem[]) => {
      if (orderedEvents.length <= 1) return;
      const orderById = new Map<number, number>();
      orderedEvents.forEach((ev, idx) => {
        orderById.set(ev.id, idx);
      });

      let prevSnapshot: CalendarEventItem[] | null = null;
      setEvents((cur) => {
        prevSnapshot = cur;
        return cur.map((ev) =>
          orderById.has(ev.id) ? { ...ev, sort_order: orderById.get(ev.id)! } : ev
        );
      });

      try {
        await api.post('/spaces/events/reorder', {
          items: orderedEvents.map((ev) => ({ space_id: ev.space_id, event_id: ev.id })),
        });
      } catch (err: any) {
        if (prevSnapshot) {
          setEvents(prevSnapshot);
        }
        showToast(
          err?.message ||
            L('일정 순서 변경에 실패했습니다.', '予定の並び替えに失敗しました。', 'Failed to reorder events.')
        );
      }
    },
    [showToast, L]
  );

  const sidebarRegularKeys = useMemo(
    () => regularSelectedDayEvents.map((inst) => inst.instanceKey),
    [regularSelectedDayEvents]
  );
  const sidebarReorderDrag = useVerticalPointerDragReorder({
    itemKeys: sidebarRegularKeys,
    onReorder: (fromIdx, toIdx) => {
      if (fromIdx === toIdx) return;
      const reordered = reorderArray(regularSelectedDayEvents, fromIdx, toIdx);
      void handleReorderDayEvents(reordered.map((inst) => inst.event));
    },
    disabled: regularSelectedDayEvents.length <= 1,
  });
  const draggingSidebarInst = useMemo(
    () =>
      sidebarReorderDrag.draggingKey !== null
        ? regularSelectedDayEvents.find((inst) => inst.instanceKey === sidebarReorderDrag.draggingKey) ?? null
        : null,
    [sidebarReorderDrag.draggingKey, regularSelectedDayEvents]
  );

  const proposedEventsInSpace = useMemo(
    () => events.filter((e) => e.event_status === 'PROPOSED'),
    [events]
  );

  const todoSummary = useMemo(
    () => buildPendingTodoSummary(events, user?.id),
    [events, user?.id]
  );

  const hasAnyTodoEvents = useMemo(
    () => events.some((e) => Boolean(e.is_todo) && e.event_status === 'CONFIRMED'),
    [events]
  );

  const applyDragFrame = useCallback((dx: number, width: number) => {
    const prevEl = prevPaneRef.current;
    const currEl = currPaneRef.current;
    const nextEl = nextPaneRef.current;
    if (!currEl || !prevEl || !nextEl) return;

    const clampedDx = Math.max(-width, Math.min(width, dx));
    const progress = Math.min(1, Math.abs(clampedDx) / Math.max(1, width));
    const currOpacity = Math.max(0.12, 1 - progress * 0.88);
    const incomingOpacity = Math.min(1, 0.18 + progress * 0.82);

    currEl.style.transition = 'none';
    currEl.style.willChange = 'transform, opacity';
    currEl.style.transform = `translate3d(${clampedDx}px, 0, 0)`;
    currEl.style.opacity = String(currOpacity);

    if (clampedDx > 0) {
      prevEl.style.transition = 'none';
      prevEl.style.willChange = 'transform, opacity';
      prevEl.style.visibility = 'visible';
      prevEl.style.transform = `translate3d(${clampedDx - width}px, 0, 0)`;
      prevEl.style.opacity = String(incomingOpacity);

      nextEl.style.transition = 'none';
      nextEl.style.visibility = 'hidden';
      nextEl.style.opacity = '0';
      nextEl.style.transform = `translate3d(${width}px, 0, 0)`;
    } else if (clampedDx < 0) {
      nextEl.style.transition = 'none';
      nextEl.style.willChange = 'transform, opacity';
      nextEl.style.visibility = 'visible';
      nextEl.style.transform = `translate3d(${clampedDx + width}px, 0, 0)`;
      nextEl.style.opacity = String(incomingOpacity);

      prevEl.style.transition = 'none';
      prevEl.style.visibility = 'hidden';
      prevEl.style.opacity = '0';
      prevEl.style.transform = `translate3d(${-width}px, 0, 0)`;
    } else {
      prevEl.style.transition = 'none';
      prevEl.style.visibility = 'hidden';
      prevEl.style.opacity = '0';
      prevEl.style.transform = `translate3d(${-width}px, 0, 0)`;

      nextEl.style.transition = 'none';
      nextEl.style.visibility = 'hidden';
      nextEl.style.opacity = '0';
      nextEl.style.transform = `translate3d(${width}px, 0, 0)`;
    }
  }, []);

  const startCommitSlide = useCallback(
    (delta: -1 | 1, durationMs: number, fromScratch: boolean) => {
      const viewport = swipeViewportRef.current;
      const prevEl = prevPaneRef.current;
      const currEl = currPaneRef.current;
      const nextEl = nextPaneRef.current;
      const targetYM = shiftYearMonth(viewYMRef.current.year, viewYMRef.current.month0, delta);

      const width = viewport?.offsetWidth || 0;
      const reducedMotion =
        typeof window !== 'undefined' &&
        Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)').matches);

      if (!currEl || !prevEl || !nextEl || width <= 0 || reducedMotion) {
        clearActiveAnimation();
        setAnimTargetYM(null);
        setViewYear(targetYM.year);
        setViewMonth0(targetYM.month0);
        resetPaneStylesImmediate();
        return;
      }

      clearActiveAnimation();

      const incomingEl = delta === -1 ? prevEl : nextEl;
      const otherEl = delta === -1 ? nextEl : prevEl;
      const exitX = delta === -1 ? width : -width;
      const enterStartX = delta === -1 ? -width : width;

      if (fromScratch) {
        currEl.style.transition = 'none';
        currEl.style.willChange = 'transform, opacity';
        currEl.style.transform = 'translate3d(0px, 0, 0)';
        currEl.style.opacity = '1';

        incomingEl.style.transition = 'none';
        incomingEl.style.willChange = 'transform, opacity';
        incomingEl.style.visibility = 'visible';
        incomingEl.style.transform = `translate3d(${enterStartX}px, 0, 0)`;
        incomingEl.style.opacity = '0.18';

        otherEl.style.transition = 'none';
        otherEl.style.visibility = 'hidden';
        otherEl.style.opacity = '0';
        otherEl.style.transform = `translate3d(${-enterStartX}px, 0, 0)`;

        // Force reflow so the browser registers the starting frame before transitioning
        void currEl.offsetWidth;
      } else {
        otherEl.style.transition = 'none';
        otherEl.style.visibility = 'hidden';
        otherEl.style.opacity = '0';
        incomingEl.style.visibility = 'visible';
      }

      const easing = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${durationMs}ms ease-out`;
      currEl.style.transition = easing;
      incomingEl.style.transition = easing;

      currEl.style.transform = `translate3d(${exitX}px, 0, 0)`;
      currEl.style.opacity = '0.12';
      incomingEl.style.transform = 'translate3d(0px, 0, 0)';
      incomingEl.style.opacity = '1';

      setAnimTargetYM(targetYM);

      let finished = false;
      const complete = () => {
        if (finished) return;
        finished = true;
        clearActiveAnimation();
        setAnimTargetYM(null);
        setViewYear(targetYM.year);
        setViewMonth0(targetYM.month0);
      };

      const onTransitionEnd = (e: TransitionEvent) => {
        if (e.target === currEl && e.propertyName === 'transform') {
          complete();
        }
      };
      currEl.addEventListener('transitionend', onTransitionEnd);
      const timerId = window.setTimeout(complete, durationMs + 50);

      animRef.current = {
        type: 'commit',
        delta,
        targetYM,
        timerId,
        cleanupTransitionEnd: () => currEl.removeEventListener('transitionend', onTransitionEnd),
      };
    },
    [clearActiveAnimation, resetPaneStylesImmediate]
  );

  const startSnapBackSlide = useCallback(
    (width: number, dxSign: number) => {
      const prevEl = prevPaneRef.current;
      const currEl = currPaneRef.current;
      const nextEl = nextPaneRef.current;
      if (!currEl || !prevEl || !nextEl || width <= 0 || dxSign === 0) {
        clearActiveAnimation();
        resetPaneStylesImmediate();
        return;
      }

      clearActiveAnimation();

      const durationMs = 220;
      const easing = `transform ${durationMs}ms cubic-bezier(0.22, 1, 0.36, 1), opacity ${durationMs}ms ease-out`;

      currEl.style.transition = easing;
      currEl.style.transform = 'translate3d(0px, 0, 0)';
      currEl.style.opacity = '1';

      if (dxSign > 0) {
        prevEl.style.transition = easing;
        prevEl.style.transform = `translate3d(${-width}px, 0, 0)`;
        prevEl.style.opacity = '0.18';
      } else {
        nextEl.style.transition = easing;
        nextEl.style.transform = `translate3d(${width}px, 0, 0)`;
        nextEl.style.opacity = '0.18';
      }

      let finished = false;
      const complete = () => {
        if (finished) return;
        finished = true;
        clearActiveAnimation();
        resetPaneStylesImmediate();
      };

      const onTransitionEnd = (e: TransitionEvent) => {
        if (e.target === currEl && e.propertyName === 'transform') {
          complete();
        }
      };
      currEl.addEventListener('transitionend', onTransitionEnd);
      const timerId = window.setTimeout(complete, durationMs + 50);

      animRef.current = {
        type: 'snapback',
        delta: 0,
        targetYM: viewYMRef.current,
        timerId,
        cleanupTransitionEnd: () => currEl.removeEventListener('transitionend', onTransitionEnd),
      };
    },
    [clearActiveAnimation, resetPaneStylesImmediate]
  );

  // Synchronously reset pane transforms right after React commits a new month (zero flicker)
  useLayoutEffect(() => {
    resetPaneStylesImmediate();

    if (queuedDeltaRef.current !== 0) {
      const nextStep: -1 | 1 = queuedDeltaRef.current > 0 ? 1 : -1;
      queuedDeltaRef.current -= nextStep;
      startCommitSlide(nextStep, 200, true);
    }
  }, [viewYear, viewMonth0, resetPaneStylesImmediate, startCommitSlide]);

  useEffect(() => {
    return () => {
      clearActiveAnimation();
      queuedDeltaRef.current = 0;
    };
  }, [clearActiveAnimation]);

  const triggerMonthStep = useCallback(
    (delta: -1 | 1) => {
      if (swipeActiveRef.current) return;
      const active = animRef.current;
      if (active) {
        if (active.type === 'commit') {
          if (delta === -active.delta) {
            // Reversing mid-flight smoothly snaps back to current month
            const width = swipeViewportRef.current?.offsetWidth || 360;
            queuedDeltaRef.current = 0;
            setAnimTargetYM(null);
            startSnapBackSlide(width, active.delta === -1 ? 1 : -1);
            return;
          }
          // Rapid repeated click in same direction: commit in-flight month and queue follow-up
          const target = active.targetYM;
          clearActiveAnimation();
          queuedDeltaRef.current = delta;
          setAnimTargetYM(shiftYearMonth(target.year, target.month0, delta));
          setViewYear(target.year);
          setViewMonth0(target.month0);
          return;
        }
        clearActiveAnimation();
        resetPaneStylesImmediate();
      }
      startCommitSlide(delta, 260, true);
    },
    [clearActiveAnimation, resetPaneStylesImmediate, startCommitSlide, startSnapBackSlide]
  );

  const goPrevMonth = () => triggerMonthStep(-1);

  const goNextMonth = () => triggerMonthStep(1);

  const goToday = () => {
    jumpToYearMonth(todayParsed.year, todayParsed.month - 1);
    setSelectedDate(todayStr);
  };

  // Execute Move or Copy onto targetDate
  const executeMoveOrCopy = async (type: 'move' | 'copy', event: CalendarEventItem, targetDate: string) => {
    const targetSpaceId = event.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    try {
      if (type === 'move') {
        await api.post(`/spaces/${targetSpaceId}/events/${event.id}/move`, { targetDate });
        showToast(
          L(
            `'${event.title}' 일정을 ${targetDate}로 이동했습니다.`,
            `「${event.title}」を ${targetDate} に移動しました。`,
            `Moved '${event.title}' to ${targetDate}.`
          )
        );
      } else {
        await api.post(`/spaces/${targetSpaceId}/events/${event.id}/copy`, { targetDate });
        showToast(
          L(
            `'${event.title}' 일정을 ${targetDate}에 복사했습니다.`,
            `「${event.title}」を ${targetDate} にコピーしました。`,
            `Copied '${event.title}' to ${targetDate}.`
          )
        );
      }
      setSelectedDate(targetDate);
      setPendingAction(null);
      await loadEvents();
      onSpacesNeedRefresh();
    } catch (err: any) {
      showToast(err.message || L('처리에 실패했습니다.', '処理に失敗しました。', 'Failed.'));
    }
  };

  const [copyingMulti, setCopyingMulti] = useState(false);
  const copyingMultiRef = useRef(false);

  const toggleCopyDate = (ymd: string) => {
    if (copyingMultiRef.current) return;
    setPendingAction((prev) => {
      if (!prev || prev.type !== 'copy') return prev;
      const cur = prev.selectedDates;
      return {
        ...prev,
        selectedDates: cur.includes(ymd) ? cur.filter((d) => d !== ymd) : [...cur, ymd].sort(),
      };
    });
  };

  const executeMultiCopy = async () => {
    if (!pendingAction || pendingAction.type !== 'copy') return;
    const dates = pendingAction.selectedDates;
    if (dates.length === 0 || copyingMultiRef.current) return;
    const event = pendingAction.event;
    const targetSpaceId = event.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    copyingMultiRef.current = true;
    setCopyingMulti(true);
    try {
      const res = await api.post<{ event: CalendarEventItem; events?: CalendarEventItem[]; count?: number }>(
        `/spaces/${targetSpaceId}/events/${event.id}/copy`,
        { targetDate: dates[0], targetDates: dates }
      );
      const copiedCount = typeof res?.count === 'number' ? res.count : dates.length;
      showToast(
        L(
          `'${event.title}' 일정을 ${copiedCount}개 날짜에 복사했습니다.`,
          `「${event.title}」を ${copiedCount} 日分コピーしました。`,
          `Copied '${event.title}' to ${copiedCount} date(s).`
        )
      );
      setSelectedDate(dates[dates.length - 1]);
      setPendingAction((prev) =>
        prev && prev.type === 'copy' && prev.event.id === event.id ? null : prev
      );
      await loadEvents();
      onSpacesNeedRefresh();
    } catch (err: any) {
      const errDetail = err?.message ? ` (${err.message})` : '';
      showToast(
        L(
          `복사에 실패했습니다${errDetail}. 선택한 날짜는 그대로 유지됩니다.`,
          `コピーに失敗しました${errDetail}。選択した日付はそのまま残っています。`,
          `Failed to copy${errDetail}. Your selected dates remain selected.`
        ),
        4500
      );
    } finally {
      copyingMultiRef.current = false;
      setCopyingMulti(false);
    }
  };

  const handleDeleteEventQuick = async (event: CalendarEventItem) => {
    const targetSpaceId = event.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    const ok = window.confirm(
      L(`'${event.title}' 일정을 삭제할까요?`, `「${event.title}」を削除しますか？`, `Delete '${event.title}'?`)
    );
    if (!ok) return;
    try {
      await api.delete(`/spaces/${targetSpaceId}/events/${event.id}`);
      setEvents((prev) => prev.filter((item) => item.id !== event.id));
      setEventActionTarget(null);
      void loadEvents();
      onSpacesNeedRefresh();
      scheduleNativeLocalAlarmsSync(300);
      showToast(L('일정을 삭제했습니다.', '予定を削除しました。', 'Event deleted.'));
    } catch (err: any) {
      showToast(
        err?.message ||
          L('일정 삭제에 실패했습니다.', '予定の削除に失敗しました。', 'Failed to delete event.')
      );
    }
  };

  // Long-press helpers
  const clearLongPress = useCallback(() => {
    if (longPressTimerRef.current !== null) {
      window.clearTimeout(longPressTimerRef.current);
      longPressTimerRef.current = null;
    }
    longPressStartRef.current = null;
  }, []);

  const isCardDragBlocking = useCallback(
    () => Boolean(cardDragRef.current) || performance.now() - cardDragEndedAtRef.current < 400,
    []
  );

  const isSwipeBlocking = useCallback(
    () => swipeActiveRef.current || performance.now() - lastSwipeEndedAtRef.current < 350,
    []
  );

  // Native touch-swipe listeners on calendar viewport (non-passive touchmove for iOS Safari / Android Chrome)
  useEffect(() => {
    const viewport = swipeViewportRef.current;
    if (!viewport) return;

    const findTouchById = (list: TouchList, id: number): Touch | null => {
      for (let i = 0; i < list.length; i++) {
        if (list[i].identifier === id) return list[i];
      }
      return null;
    };

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1) return;
      if (isCardDragBlocking() || animRef.current) return;

      const t = e.touches[0];
      const now = performance.now();
      touchSessionRef.current = {
        touchId: t.identifier,
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        width: viewport.offsetWidth || 360,
        lock: 'undecided',
        samples: [{ x: t.clientX, t: now }],
      };
    };

    const onTouchMove = (e: TouchEvent) => {
      const session = touchSessionRef.current;
      if (!session) return;

      if (e.touches.length !== 1 || isCardDragBlocking()) {
        if (session.lock === 'horizontal') {
          const dx = session.lastX - session.startX;
          swipeActiveRef.current = false;
          lastSwipeEndedAtRef.current = performance.now();
          startSnapBackSlide(session.width, dx);
        }
        touchSessionRef.current = null;
        return;
      }

      const t = findTouchById(e.touches, session.touchId);
      if (!t) return;

      const dx = t.clientX - session.startX;
      const dy = t.clientY - session.startY;

      if (session.lock === 'undecided') {
        if (longPressFiredRef.current) {
          touchSessionRef.current = null;
          return;
        }
        if (Math.abs(dx) < 8 && Math.abs(dy) < 8) return;

        if (Math.abs(dx) > Math.abs(dy) * 1.15) {
          session.lock = 'horizontal';
          swipeActiveRef.current = true;
          clearLongPress();
        } else {
          session.lock = 'vertical';
          return;
        }
      }

      if (session.lock !== 'horizontal') return;

      if (e.cancelable) {
        e.preventDefault();
      }

      const now = performance.now();
      session.lastX = t.clientX;
      session.samples.push({ x: t.clientX, t: now });
      while (session.samples.length > 6 || (session.samples.length > 1 && now - session.samples[0].t > 120)) {
        session.samples.shift();
      }

      applyDragFrame(dx, session.width);
    };

    const finishTouch = (e: TouchEvent, cancelled: boolean) => {
      const session = touchSessionRef.current;
      if (!session) return;

      // Ignore if tracked finger is still touching
      if (findTouchById(e.touches, session.touchId)) return;

      touchSessionRef.current = null;
      if (session.lock !== 'horizontal') return;

      const endedTouch = findTouchById(e.changedTouches, session.touchId);
      const endX = endedTouch ? endedTouch.clientX : session.lastX;
      const dx = endX - session.startX;
      const width = session.width;

      swipeActiveRef.current = false;
      lastSwipeEndedAtRef.current = performance.now();

      if (cancelled) {
        startSnapBackSlide(width, dx);
        return;
      }

      const now = performance.now();
      const lastSample = session.samples[session.samples.length - 1];
      let velocityPxPerMs = 0;
      if (lastSample && now - lastSample.t <= 90) {
        const recent = session.samples.filter((s) => now - s.t <= 120);
        const oldest = recent[0] ?? lastSample;
        const dt = Math.max(8, now - oldest.t);
        velocityPxPerMs = (endX - oldest.x) / dt;
      }

      const absDx = Math.abs(dx);
      const absV = Math.abs(velocityPxPerMs);
      const sameDir = velocityPxPerMs === 0 || Math.sign(velocityPxPerMs) === Math.sign(dx);
      const reversingFlick = absV >= 0.35 && Math.sign(velocityPxPerMs) !== Math.sign(dx);

      const passDistance = absDx >= width * 0.25 && !reversingFlick;
      const passFlick = absDx >= 35 && absV >= 0.35 && sameDir;

      if (passDistance || passFlick) {
        const delta: -1 | 1 = dx > 0 ? -1 : 1;
        const remaining = 1 - Math.min(1, absDx / Math.max(1, width));
        let durationMs = Math.round(Math.max(170, Math.min(270, 140 + remaining * 140)));
        if (absV > 0.7) {
          durationMs = Math.min(durationMs, 210);
        }
        startCommitSlide(delta, durationMs, false);
      } else {
        startSnapBackSlide(width, dx);
      }
    };

    const onTouchEnd = (e: TouchEvent) => finishTouch(e, false);
    const onTouchCancel = (e: TouchEvent) => finishTouch(e, true);

    viewport.addEventListener('touchstart', onTouchStart, { passive: true });
    viewport.addEventListener('touchmove', onTouchMove, { passive: false });
    viewport.addEventListener('touchend', onTouchEnd, { passive: true });
    viewport.addEventListener('touchcancel', onTouchCancel, { passive: true });

    return () => {
      viewport.removeEventListener('touchstart', onTouchStart);
      viewport.removeEventListener('touchmove', onTouchMove);
      viewport.removeEventListener('touchend', onTouchEnd);
      viewport.removeEventListener('touchcancel', onTouchCancel);
    };
  }, [hasContext, applyDragFrame, clearLongPress, isCardDragBlocking, startCommitSlide, startSnapBackSlide]);

  useEffect(() => {
    return () => {
      clearLongPress();
      restoreLongPressSelectionRef.current?.();
      if (toastTimerRef.current !== null) {
        window.clearTimeout(toastTimerRef.current);
        toastTimerRef.current = null;
      }
    };
  }, [clearLongPress]);

  const startLongPress = (e: React.PointerEvent, onTrigger: () => void) => {
    if (isCardDragBlocking() || isSwipeBlocking()) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if ((e.target as HTMLElement).closest('button')) return;
    clearLongPress();
    longPressFiredRef.current = false;
    longPressStartRef.current = { x: e.clientX, y: e.clientY };
    longPressTimerRef.current = window.setTimeout(() => {
      longPressFiredRef.current = true;
      // The sheet/modal opens under the still-pressed finger; without this the
      // browser starts a native text selection in it (copy toolbar + handles).
      restoreLongPressSelectionRef.current?.();
      try {
        window.getSelection()?.removeAllRanges();
      } catch {}
      const prevUserSelect = document.body.style.userSelect;
      const prevWebkitUserSelect = document.body.style.getPropertyValue('-webkit-user-select');
      document.body.style.userSelect = 'none';
      document.body.style.setProperty('-webkit-user-select', 'none');
      const restoreSelection = () => {
        window.removeEventListener('pointerup', restoreSelection);
        window.removeEventListener('pointercancel', restoreSelection);
        window.removeEventListener('blur', restoreSelection);
        if (restoreLongPressSelectionRef.current === restoreSelection) {
          restoreLongPressSelectionRef.current = null;
        }
        document.body.style.userSelect = prevUserSelect;
        if (prevWebkitUserSelect) {
          document.body.style.setProperty('-webkit-user-select', prevWebkitUserSelect);
        } else {
          document.body.style.removeProperty('-webkit-user-select');
        }
        try {
          window.getSelection()?.removeAllRanges();
        } catch {}
      };
      restoreLongPressSelectionRef.current = restoreSelection;
      window.addEventListener('pointerup', restoreSelection);
      window.addEventListener('pointercancel', restoreSelection);
      window.addEventListener('blur', restoreSelection);
      triggerHaptic('medium');
      onTrigger();
    }, 450);
  };

  const handlePointerMoveLongPress = (e: React.PointerEvent) => {
    if (!longPressStartRef.current) return;
    const dx = Math.abs(e.clientX - longPressStartRef.current.x);
    const dy = Math.abs(e.clientY - longPressStartRef.current.y);
    if (dx > 10 || dy > 10) {
      clearLongPress();
    }
  };

  const findCalendarDateAtPoint = useCallback((clientX: number, clientY: number): string | null => {
    const els = document.elementsFromPoint(clientX, clientY);
    for (const el of els) {
      const cell = (el as HTMLElement).closest?.('[data-calendar-date]') as HTMLElement | null;
      const ymd = cell?.getAttribute('data-calendar-date');
      if (ymd) return ymd;
    }
    return null;
  }, []);

  const openDropChoiceAtDate = useCallback((event: CalendarEventItem, targetDate: string) => {
    const cellEl = document.querySelector(`[data-calendar-date="${targetDate}"]`) as HTMLElement | null;
    if (cellEl) {
      const rect = cellEl.getBoundingClientRect();
      const halfSafe = Math.min(120, Math.max(100, window.innerWidth / 2 - 12));
      const clampedX = Math.min(window.innerWidth - halfSafe, Math.max(halfSafe, rect.left + rect.width / 2));
      const clampedY = Math.max(104, rect.top);
      setDropChoice({ event, targetDate, x: clampedX, y: clampedY });
    } else {
      setDropChoice({
        event,
        targetDate,
        x: window.innerWidth / 2,
        y: window.innerHeight / 2,
      });
    }
  }, []);

  useEffect(() => {
    if (!dropChoice) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setDropChoice(null);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [dropChoice]);

  const handleStartCardDragMove = useCallback(
    (event: CalendarEventItem, clientX: number, clientY: number, mode: 'touch' | 'pointer') => {
      const initialHover = findCalendarDateAtPoint(clientX, clientY);
      cardDragRef.current = { event, hoveredDate: initialHover, mode };
      setCardDragState({ event, x: clientX, y: clientY, hoveredDate: initialHover, mode });
    },
    [findCalendarDateAtPoint]
  );

  const handleUpdateCardDragMove = useCallback(
    (clientX: number, clientY: number) => {
      if (!cardDragRef.current) return;
      const hoveredDate = findCalendarDateAtPoint(clientX, clientY);
      cardDragRef.current.hoveredDate = hoveredDate;
      setCardDragState((prev) => (prev ? { ...prev, x: clientX, y: clientY, hoveredDate } : null));
    },
    [findCalendarDateAtPoint]
  );

  const handleEndCardDragMove = useCallback(
    (clientX?: number, clientY?: number) => {
      const current = cardDragRef.current;
      cardDragRef.current = null;
      cardDragEndedAtRef.current = performance.now();
      setCardDragState(null);
      if (!current) return;
      const finalHoveredDate =
        typeof clientX === 'number' && typeof clientY === 'number'
          ? findCalendarDateAtPoint(clientX, clientY) ?? current.hoveredDate
          : current.hoveredDate;
      if (finalHoveredDate && finalHoveredDate !== current.event.start_date) {
        openDropChoiceAtDate(current.event, finalHoveredDate);
      }
    },
    [findCalendarDateAtPoint, openDropChoiceAtDate]
  );

  const handleCancelCardDragMove = useCallback(() => {
    cardDragRef.current = null;
    cardDragEndedAtRef.current = performance.now();
    setCardDragState(null);
  }, []);

  // Pointer (mouse / pen) drag listeners — strictly ignore touch so spurious mobile pointercancel never cancels touch drag
  useEffect(() => {
    if (!cardDragState || cardDragState.mode !== 'pointer') return;

    const onPointerMove = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      handleUpdateCardDragMove(e.clientX, e.clientY);
    };

    const onPointerUp = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      handleEndCardDragMove(e.clientX, e.clientY);
    };

    const onPointerCancel = (e: PointerEvent) => {
      if (e.pointerType === 'touch') return;
      handleCancelCardDragMove();
    };

    window.addEventListener('pointermove', onPointerMove, { passive: true });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);

    return () => {
      window.removeEventListener('pointermove', onPointerMove);
      window.removeEventListener('pointerup', onPointerUp);
      window.removeEventListener('pointercancel', onPointerCancel);
    };
  }, [cardDragState?.mode, handleUpdateCardDragMove, handleEndCardDragMove, handleCancelCardDragMove]);

  // Prevent background overscroll / pull-to-refresh and OS contextmenu while card drag is active
  useEffect(() => {
    if (!cardDragState) return;
    const prevOverscroll = document.body.style.overscrollBehavior;
    const prevUserSelect = document.body.style.userSelect;
    document.body.style.overscrollBehavior = 'none';
    document.body.style.userSelect = 'none';
    const suppressContextMenu = (e: MouseEvent) => {
      e.preventDefault();
      e.stopPropagation();
    };
    window.addEventListener('contextmenu', suppressContextMenu, true);
    return () => {
      document.body.style.overscrollBehavior = prevOverscroll;
      document.body.style.userSelect = prevUserSelect;
      window.removeEventListener('contextmenu', suppressContextMenu, true);
    };
  }, [Boolean(cardDragState)]);

  // Clamp ghost pill strictly inside viewport bounds with constant layout width (left:0; top:0 + translate3d)
  useLayoutEffect(() => {
    if (!cardDragState || !ghostPillRef.current) return;
    const el = ghostPillRef.current;
    const margin = 12;
    const fingerOffsetY = 28;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const maxLeft = Math.max(margin, vw - w - margin);
    const maxTop = Math.max(margin, vh - h - margin);
    const clampedLeft = Math.min(Math.max(margin, cardDragState.x - w / 2), maxLeft);
    const clampedTop = Math.min(Math.max(margin, cardDragState.y - h - fingerOffsetY), maxTop);
    el.style.transform = `translate3d(${Math.round(clampedLeft)}px, ${Math.round(clampedTop)}px, 0)`;
  }, [cardDragState]);

  const handleDateCellClick = (ymd: string) => {
    if (isCardDragBlocking() || isSwipeBlocking()) return;
    if (longPressFiredRef.current) {
      longPressFiredRef.current = false;
      return;
    }
    if (pendingAction) {
      if (pendingAction.type === 'copy') {
        toggleCopyDate(ymd);
      } else {
        void executeMoveOrCopy(pendingAction.type, pendingAction.event, ymd);
      }
      return;
    }
    setSelectedDate(ymd);
    if (window.innerWidth < 1280) {
      setMobileDaySheetOpen(true);
    }
  };

  const handleDateContextMenu = (e: React.MouseEvent, ymd: string) => {
    e.preventDefault();
    if (pendingAction) return;
    if (isCardDragBlocking() || isSwipeBlocking()) return;
    setSelectedDate(ymd);
    setQuickAddDate(ymd);
  };

  const handleDatePointerDown = (e: React.PointerEvent, ymd: string) => {
    if (pendingAction) return;
    startLongPress(e, () => {
      setSelectedDate(ymd);
      setQuickAddDate(ymd);
    });
  };

  const openProjectSyncDetail = useCallback((ev: CalendarEventItem) => {
    if (!ev.is_project_sync || !ev.project_sync) return;
    setProjectSyncDetailTarget({
      spaceId: ev.space_id,
      sourceKind: ev.project_sync.source_kind,
      projectId: ev.project_sync.project_id,
      entryId: ev.project_sync.entry_id,
      fallbackEvent: ev,
    });
  }, []);

  const openNewEventForDate = useCallback((ymd: string, prefill?: QuickEventPrefill) => {
    setEditingEvent(null);
    setEditorInitialDate(ymd);
    setEditorPrefill(prefill ?? null);
    setEditorOpen(true);
  }, []);

  const dismissQuickCreatedToast = useCallback(() => {
    if (quickToastTimerRef.current !== null) {
      window.clearTimeout(quickToastTimerRef.current);
      quickToastTimerRef.current = null;
    }
    setQuickCreatedToast(null);
  }, []);

  useEffect(() => {
    return () => {
      if (quickToastTimerRef.current !== null) {
        window.clearTimeout(quickToastTimerRef.current);
      }
    };
  }, []);

  const handleQuickCreateEvent = useCallback(
    async (payload: QuickAddSubmitPayload): Promise<boolean> => {
      const targetSp =
        spacesById.get(payload.spaceId) || activeSpace || defaultWriteSpace || spaces[0];
      if (!targetSp) return false;

      const { parsed, isTodo } = payload;
      if (!parsed.title.trim()) return false;

      const defaultLabel = targetSp.labels?.[0] || {
        key: 'emerald',
        color: '#1B4D3E',
        name: '기본 일정',
      };
      const chosenLabel = parsed.matchedLabel || defaultLabel;
      const attendeeIds =
        parsed.matchedAttendees.length > 0
          ? parsed.matchedAttendees.map((m) => m.user_id)
          : (targetSp.members || []).map((m) => m.user_id);
      const firstRelReminder = parsed.reminders.find(
        (r): r is { type: 'RELATIVE'; minutes: number } => r.type === 'RELATIVE'
      );

      try {
        const res = await api.post<{ event: CalendarEventItem }>(
          `/spaces/${targetSp.id}/events`,
          {
            title: parsed.title.trim(),
            start_date: parsed.startDate,
            end_date: parsed.endDate < parsed.startDate ? parsed.startDate : parsed.endDate,
            is_all_day: parsed.isAllDay,
            start_time: parsed.isAllDay ? null : parsed.startTime,
            end_time: parsed.isAllDay
              ? null
              : isTodo && !parsed.hasExplicitEndTime
                ? parsed.startTime
                : parsed.endTime,
            label_key: chosenLabel.key,
            color: chosenLabel.color,
            text_color: '#FFFFFF',
            location: '',
            url: '',
            description: '',
            attendee_ids: attendeeIds,
            recurrence_type: parsed.recurrenceType,
            recurrence_until: null,
            reminders: parsed.reminders,
            reminder_minutes: firstRelReminder ? firstRelReminder.minutes : null,
            event_status: 'CONFIRMED',
            is_todo: isTodo,
            todo_completion_mode: 'SHARED',
            todo_nag_interval_minutes: isTodo ? 15 : null,
            todo_nag_ignore_quiet_hours: false,
          }
        );

        const created = res.event;
        if (created) {
          setEvents((prev) => {
            const filtered = prev.filter((item) => item.id !== created.id);
            return [...filtered, created];
          });
          setSelectedDate(created.start_date);

          const sp = parseYmd(created.start_date);
          const timeSuffix = created.is_all_day
            ? L('종일', '終日', 'All day')
            : created.start_time || '';
          const summary = L(
            `${sp.month}월 ${sp.day}일 ${timeSuffix} "${created.title}" 추가됨`,
            `${sp.month}月${sp.day}日 ${timeSuffix}「${created.title}」を追加`,
            `Added "${created.title}" (${sp.month}/${sp.day} ${timeSuffix})`
          );

          if (quickToastTimerRef.current !== null) {
            window.clearTimeout(quickToastTimerRef.current);
          }
          setToastMsg('');
          setQuickCreatedToast({ event: created, summary });
          quickToastTimerRef.current = window.setTimeout(() => {
            quickToastTimerRef.current = null;
            setQuickCreatedToast(null);
          }, 5500);
        }

        void loadEvents();
        onSpacesNeedRefresh();
        scheduleNativeLocalAlarmsSync(300);
        return true;
      } catch (err: any) {
        showToast(
          err?.message ||
            L('일정 추가에 실패했습니다.', '予定の追加に失敗しました。', 'Failed to create event.')
        );
        return false;
      }
    },
    [spacesById, activeSpace, defaultWriteSpace, spaces, loadEvents, onSpacesNeedRefresh, showToast, L]
  );

  const handleUndoQuickCreatedEvent = useCallback(async () => {
    if (!quickCreatedToast || undoingQuickEvent) return;
    const ev = quickCreatedToast.event;
    setUndoingQuickEvent(true);
    try {
      await api.delete(`/spaces/${ev.space_id}/events/${ev.id}`);
      setEvents((prev) => prev.filter((item) => item.id !== ev.id));
      dismissQuickCreatedToast();
      void loadEvents();
      onSpacesNeedRefresh();
      scheduleNativeLocalAlarmsSync(300);
      showToast(
        L(
          `"${ev.title}" 일정을 취소했습니다.`,
          `「${ev.title}」を取り消しました。`,
          `Undid "${ev.title}".`
        )
      );
    } catch (err: any) {
      showToast(
        err?.message || L('취소에 실패했습니다.', '取り消しに失敗しました。', 'Failed to undo.')
      );
    } finally {
      setUndoingQuickEvent(false);
    }
  }, [quickCreatedToast, undoingQuickEvent, dismissQuickCreatedToast, loadEvents, onSpacesNeedRefresh, showToast, L]);

  // Desktop keyboard shortcut ('/' or 'q') to open Quick-Add Chat Composer
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key !== '/' && e.key.toLowerCase() !== 'q') return;
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }
      if (
        quickComposerOpen ||
        editorOpen ||
        mobileDaySheetOpen ||
        Boolean(detailEventId) ||
        Boolean(detailAnniversary) ||
        anniversaryManagerOpen ||
        todoSummaryOpen ||
        Boolean(quickAddDate) ||
        Boolean(eventActionTarget) ||
        Boolean(projectSyncDetailTarget)
      ) {
        return;
      }
      e.preventDefault();
      setQuickComposerOpen(true);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    quickComposerOpen,
    editorOpen,
    mobileDaySheetOpen,
    detailEventId,
    detailAnniversary,
    anniversaryManagerOpen,
    todoSummaryOpen,
    quickAddDate,
    eventActionTarget,
    projectSyncDetailTarget,
  ]);

  const handleToggleTodoComplete = useCallback(
    async (ev: CalendarEventItem, occurrenceDate: string, completed: boolean) => {
      try {
        const res = await api.post<{ event: CalendarEventItem }>(
          `/spaces/${ev.space_id}/events/${ev.id}/todo/complete`,
          { occurrenceDate, completed }
        );
        if (res.event) {
          setEvents((prev) => prev.map((item) => (item.id === res.event.id ? res.event : item)));
        } else {
          await loadEvents();
        }
        showToast(
          completed
            ? L('할 일을 완료했습니다.', 'ToDoを完了しました。', 'Todo marked done.')
            : L('할 일 완료를 취소했습니다.', 'ToDoの完了を取り消しました。', 'Todo reopened.')
        );
      } catch (err: any) {
        showToast(err.message || L('처리에 실패했습니다.', '処理に失敗しました。', 'Failed.'));
      }
    },
    [loadEvents, showToast, L]
  );

  const handleSnoozeTodo = useCallback(
    async (ev: CalendarEventItem, occurrenceDate: string, req: TodoSnoozeRequest) => {
      try {
        const res = await api.post<{ snoozed_until: string; event: CalendarEventItem }>(
          `/spaces/${ev.space_id}/events/${ev.id}/todo/snooze`,
          { occurrenceDate, ...req }
        );
        if (res.event) {
          setEvents((prev) => prev.map((item) => (item.id === res.event.id ? res.event : item)));
        } else {
          await loadEvents();
        }
        scheduleNativeLocalAlarmsSync(300);
        showToast(
          L(
            `알람을 ${formatSnoozeUntilShort(res.snoozed_until)}까지 미뤘습니다.`,
            `${formatSnoozeUntilShort(res.snoozed_until)}まで延期しました。`,
            `Snoozed until ${formatSnoozeUntilShort(res.snoozed_until)}.`
          )
        );
      } catch (err: any) {
        showToast(err.message || L('처리에 실패했습니다.', '処理に失敗しました。', 'Failed.'));
      }
    },
    [loadEvents, showToast, L]
  );

  const handleToggleSubEventDone = useCallback(
    async (ev: CalendarEventItem, sub: CalendarSubEventItem) => {
      const nextDone = !sub.is_done;
      setEvents((prev) =>
        prev.map((item) => {
          if (item.id !== ev.id) return item;
          const nextSubs = (item.sub_events || []).map((s) =>
            s.id === sub.id ? { ...s, is_done: nextDone } : s
          );
          return {
            ...item,
            sub_events: nextSubs,
            sub_event_count: nextSubs.length,
            sub_event_done_count: nextSubs.filter((s) => s.is_done).length,
          };
        })
      );
      try {
        await api.patch(`/spaces/${ev.space_id}/events/${ev.id}/sub-events/${sub.id}`, {
          is_done: nextDone,
        });
      } catch {
        void loadEvents();
      }
    },
    [loadEvents]
  );

  const handleToggleTodoChecklistItem = useCallback(
    async (ev: CalendarEventItem, itemId: number, occurrenceDate: string, checked: boolean) => {
      setEvents((prev) =>
        prev.map((item) =>
          item.id === ev.id
            ? applyOptimisticTodoChecklistToggle(
                item,
                itemId,
                occurrenceDate,
                checked,
                user?.id,
                user?.name || ''
              )
            : item
        )
      );
      try {
        const res = await api.post<{ event?: CalendarEventItem; parentTransition?: string }>(
          `/spaces/${ev.space_id}/events/${ev.id}/todo-checklist/${itemId}/toggle`,
          { occurrenceDate, checked }
        );
        if (res.event) {
          const updated = res.event;
          setEvents((prev) => prev.map((item) => (item.id === updated.id ? updated : item)));
        }
        if (res.parentTransition === 'AUTO_COMPLETED') {
          showToast(
            L(
              '체크리스트를 모두 완료해 할 일이 완료되었습니다!',
              'チェックリストをすべて完了し、ToDoが完了になりました！',
              'All checklist items checked — todo completed!'
            )
          );
        } else if (res.parentTransition === 'AUTO_REOPENED') {
          showToast(
            L(
              '체크를 해제해 할 일이 미완료로 전환되었습니다.',
              'チェックを外したためToDoが未完了に戻りました。',
              'Item unchecked — todo reopened.'
            )
          );
        }
      } catch (err: any) {
        void loadEvents();
        showToast(err?.message || L('처리에 실패했습니다.', '処理に失敗しました。', 'Failed.'));
      }
    },
    [loadEvents, showToast, L, user?.id, user?.name]
  );

  const handleSelectAnniversarySummary = useCallback(
    (summary: AnniversaryDDaySummary) => {
      const targetDate = summary.primaryOccurrence.solarDate;
      const p = parseYmd(targetDate);
      jumpToYearMonth(p.year, p.month - 1);
      setSelectedDate(targetDate);
      setDetailAnniversary({
        anniversary: summary.anniversary,
        occurrence: summary.primaryOccurrence,
      });
    },
    [jumpToYearMonth]
  );

  const weekdays = language === 'ja' ? WEEKDAYS_JA : language === 'en' ? WEEKDAYS_EN : WEEKDAYS_KO;
  const headerYM = animTargetYM ?? { year: viewYear, month0: viewMonth0 };

  const resolvedDetailEventSpace = useMemo(() => {
    if (!detailEventId) return null;
    if (!isAllSpaces && activeSpace) return activeSpace;
    const foundEv = events.find((e) => e.id === detailEventId) || recentEvents.find((e) => e.id === detailEventId);
    const sid = foundEv?.space_id ?? detailEventSpaceId;
    if (sid) return spacesById.get(sid) || defaultWriteSpace || spaces[0] || null;
    return defaultWriteSpace || spaces[0] || null;
  }, [detailEventId, detailEventSpaceId, isAllSpaces, activeSpace, events, recentEvents, spacesById, defaultWriteSpace, spaces]);

  const unreadFeedCount = isAllSpaces ? totalUnread : activeSpace?.unread_count || 0;

  if (!hasContext) {
    return (
      <div className="py-16 text-center text-xs text-charcoal-500">
        {L('공유 스페이스를 불러오는 중...', '共有スペースを読み込み中...', 'Loading shared space...')}
      </div>
    );
  }

  const activeCopySelectedDates = pendingAction?.type === 'copy' ? pendingAction.selectedDates : undefined;

  return (
    <div className="space-y-3 pb-20 lg:pb-6">
      {/* Auto-appearing Sticky Mini Month Bar (zero layout height so scrolling never jumps) */}
      <div
        aria-hidden={!showStickyMonthBar}
        className="sticky top-12 z-20 h-0 overflow-visible pointer-events-none -mx-2 sm:-mx-3 lg:-mx-5"
      >
        <div
          style={{ transitionTimingFunction: 'var(--ease-out)' }}
          className={`transition-[opacity,transform] duration-200 ${
            showStickyMonthBar
              ? 'opacity-100 translate-y-0 pointer-events-auto'
              : 'opacity-0 -translate-y-2 pointer-events-none'
          }`}
        >
          <div className="bg-white border-b border-ivory-300 px-3 sm:px-5 py-1.5 shadow-ms-sheet flex items-center justify-between gap-2">
            <button
              type="button"
              tabIndex={showStickyMonthBar ? 0 : -1}
              onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
              className="flex items-center gap-1.5 min-w-0 max-w-[34%] text-left hover:opacity-80 transition-opacity"
              title={L('상단으로 이동', '上部へ戻る', 'Scroll to top')}
            >
              {isAllSpaces ? (
                <span className="w-2.5 h-2.5 rounded-full shrink-0 bg-forest-700" />
              ) : (
                <span
                  className="w-2.5 h-2.5 rounded-full shrink-0"
                  style={{ backgroundColor: activeSpace!.color }}
                />
              )}
              <span className="text-[11px] font-bold text-charcoal-600 truncate">
                {isAllSpaces ? L('전체', 'すべて', 'All') : activeSpace!.name}
              </span>
            </button>

            <div className="flex items-center gap-0.5 bg-ivory-100 rounded-lg p-0.5 border border-ivory-200 shrink-0">
              <button
                type="button"
                tabIndex={showStickyMonthBar ? 0 : -1}
                onClick={goPrevMonth}
                aria-label={L('이전 달', '前月', 'Previous month')}
                className="p-1 rounded-md hover:bg-white text-charcoal-700 transition-colors"
                title={L('이전 달', '前月', 'Previous month')}
              >
                <ChevronLeft className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
              <button
                type="button"
                tabIndex={showStickyMonthBar ? 0 : -1}
                onClick={() => window.scrollTo({ top: 0, behavior: 'smooth' })}
                className="px-2 text-xs sm:text-sm font-bold text-charcoal-900 tabular-nums whitespace-nowrap"
                title={L('상단으로 이동', '上部へ戻る', 'Scroll to top')}
              >
                {language === 'en'
                  ? `${headerYM.year}-${String(headerYM.month0 + 1).padStart(2, '0')}`
                  : language === 'ja'
                    ? `${headerYM.year}年 ${headerYM.month0 + 1}月`
                    : `${headerYM.year}년 ${headerYM.month0 + 1}월`}
              </button>
              <button
                type="button"
                tabIndex={showStickyMonthBar ? 0 : -1}
                onClick={goNextMonth}
                aria-label={L('다음 달', '翌月', 'Next month')}
                className="p-1 rounded-md hover:bg-white text-charcoal-700 transition-colors"
                title={L('다음 달', '翌月', 'Next month')}
              >
                <ChevronRight className="w-3.5 h-3.5" aria-hidden="true" />
              </button>
            </div>

            <button
              type="button"
              tabIndex={showStickyMonthBar ? 0 : -1}
              onClick={goToday}
              className="px-2 py-1 rounded-lg bg-white hover:bg-ivory-100 border border-ivory-300 text-[11px] font-bold text-charcoal-700 shrink-0 transition"
            >
              {L('오늘', '今日', 'Today')}
            </button>
          </div>
        </div>
      </div>

      {/* Toast feedback */}
      {toastMsg && !quickCreatedToast && (
        <div
          role="status"
          aria-live="polite"
          className="ms-toast fixed bottom-20 lg:bottom-6 left-4 right-4 sm:left-auto sm:max-w-sm z-[60] px-4 py-2.5 rounded-xl bg-charcoal-900 text-white text-xs font-bold shadow-ms-modal flex items-center gap-2 break-words"
        >
          <span>{toastMsg}</span>
        </div>
      )}

      {/* Interactive Quick-Created Event Toast (Edit + Undo) */}
      {quickCreatedToast && (
        <div
          role="status"
          aria-live="polite"
          className="ms-toast fixed bottom-20 lg:bottom-6 left-3 right-3 sm:left-auto sm:right-6 sm:max-w-md z-[60] px-3.5 py-2.5 rounded-2xl bg-charcoal-900 text-white text-xs font-bold shadow-ms-modal flex items-center justify-between gap-2.5"
        >
          <span className="min-w-0 truncate">{quickCreatedToast.summary}</span>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() => {
                const ev = quickCreatedToast.event;
                dismissQuickCreatedToast();
                setMobileDaySheetOpen(false);
                setEditorPrefill(null);
                setEditingEvent(ev);
                setEditorInitialDate(ev.start_date);
                setEditorOpen(true);
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white/15 hover:bg-white/25 text-white text-[11px] font-bold transition whitespace-nowrap"
            >
              <Edit2 className="w-3 h-3" />
              <span>{L('상세 편집', '詳細編集', 'Edit')}</span>
            </button>
            <button
              type="button"
              disabled={undoingQuickEvent}
              onClick={() => void handleUndoQuickCreatedEvent()}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-rose-500/85 hover:bg-rose-500 disabled:opacity-50 text-white text-[11px] font-bold transition whitespace-nowrap"
            >
              <Undo2 className="w-3 h-3" />
              <span>{L('취소', '取消', 'Undo')}</span>
            </button>
          </div>
        </div>
      )}

      {/* Top Toolbar */}
      <div
        ref={toolbarRef}
        data-tour="calendar-space-month-bar"
        className="!mt-0 bg-white rounded-xl border border-ivory-300 px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-ms-sheet"
      >
        {/* Left: Space Switcher (especially handy on mobile/tablet!) + Month controls */}
        <div className="flex flex-wrap items-center gap-2 min-w-0">
          <div className="flex items-center gap-1.5">
            {isAllSpaces ? (
              <span className="w-3 h-3 rounded-full shrink-0 bg-forest-700" />
            ) : (
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: activeSpace!.color }} />
            )}
            <select
              aria-label={L('공유 스페이스 선택', '共有スペース選択', 'Select shared space')}
              value={isAllSpaces ? '__ALL__' : activeSpace!.id}
              onChange={(e) => {
                if (e.target.value === '__ALL__') {
                  onSelectSpace('all');
                  return;
                }
                if (e.target.value === '__NEW__') {
                  onOpenCreateSpace();
                  return;
                }
                onSelectSpace(Number(e.target.value));
              }}
              className="text-xs sm:text-sm font-bold text-charcoal-900 bg-ivory-50 border border-ivory-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-forest-600 max-w-[180px] sm:max-w-[240px]"
            >
              {spaces.length >= 2 && (
                <option value="__ALL__">
                  {L(`전체 (${spaces.length}개 스페이스)`, `すべて (${spaces.length}スペース)`, `All (${spaces.length} spaces)`)}
                </option>
              )}
              {spaces.map((s) => (
                <option key={s.id} value={s.id}>
                  {(s.linked_project_count || 0) > 0 || s.linked_project ? '🔗 ' : ''}{s.name} ({s.members.length})
                </option>
              ))}
              <option value="__NEW__">+ {L('새 공유 스페이스 만들기', '新しいスペース作成', 'New Space')}</option>
            </select>
          </div>

          <div className="flex items-center gap-1 bg-ivory-200/75 rounded-lg p-0.5">
            <button
              type="button"
              onClick={goPrevMonth}
              aria-label={L('이전 달', '前月', 'Previous month')}
              className="ms-press p-1.5 rounded-md hover:bg-white text-charcoal-700"
              title={L('이전 달', '前月', 'Previous month')}
            >
              <ChevronLeft className="w-4 h-4" aria-hidden="true" />
            </button>
            <span className="font-display px-2.5 text-sm sm:text-base font-bold tracking-[-0.02em] text-charcoal-900 tabular-nums whitespace-nowrap">
              {language === 'en'
                ? `${headerYM.year}-${String(headerYM.month0 + 1).padStart(2, '0')}`
                : `${headerYM.year}년 ${headerYM.month0 + 1}월`}
            </span>
            <button
              type="button"
              onClick={goNextMonth}
              aria-label={L('다음 달', '翌月', 'Next month')}
              className="ms-press p-1.5 rounded-md hover:bg-white text-charcoal-700"
              title={L('다음 달', '翌月', 'Next month')}
            >
              <ChevronRight className="w-4 h-4" aria-hidden="true" />
            </button>
          </div>

          <button
            type="button"
            onClick={goToday}
            className="px-2.5 py-1 rounded-lg bg-white hover:bg-ivory-100 border border-ivory-300 text-xs font-bold text-charcoal-700 transition"
          >
            {L('오늘', '今日', 'Today')}
          </button>
        </div>

        {/* Right: Actions (Space Dot Toggle in All view, Linked Project(s), Feed Bell, Space Settings, Add Event) */}
        <div className="flex items-center gap-1.5 flex-wrap">
          {isAllSpaces && (
            <button
              type="button"
              role="switch"
              aria-checked={showSpaceDot}
              onClick={handleToggleShowSpaceDot}
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                showSpaceDot
                  ? 'bg-forest-50 hover:bg-forest-100 text-forest-900 border-forest-300'
                  : 'bg-ivory-100 hover:bg-ivory-200 text-charcoal-500 border-ivory-300'
              }`}
              title={L(
                '전체 보기에서 일정 앞 스페이스 대표색 점 표시 켜기/끄기',
                '全体表示で予定の前のスペース色ドットを表示/非表示',
                'Toggle space color dot on events in All Spaces view'
              )}
            >
              <span
                className={`w-2.5 h-2.5 rounded-full shrink-0 transition-colors ${
                  showSpaceDot
                    ? 'bg-forest-700 ring-1 ring-white/80'
                    : 'border-2 border-dashed border-charcoal-400 bg-transparent'
                }`}
              />
              <span>{L('스페이스 점', 'スペース点', 'Space Dot')}</span>
            </button>
          )}

          {!isAllSpaces && activeSpace && (
            <LinkedProjectsHeaderControl
              space={activeSpace}
              onJumpToMindmapProject={onJumpToMindmapProject}
            />
          )}

          <button
            type="button"
            onClick={onOpenActivityFeed}
            className="relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-ivory-100 hover:bg-ivory-200 text-charcoal-800 text-xs font-bold transition"
            title={L('새 소식 피드', '新着フィード', 'Activity Feed')}
          >
            <Bell className="w-4 h-4 text-forest-800" />
            <span className="hidden sm:inline">{L('새 소식', '新着', 'Feed')}</span>
            {unreadFeedCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                {unreadFeedCount > 99 ? '99+' : unreadFeedCount}
              </span>
            )}
          </button>

          {!isAllSpaces && activeSpace && (
            <button
              type="button"
              onClick={() => onOpenSpaceSettings(activeSpace)}
              className="relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-ivory-100 hover:bg-ivory-200 text-charcoal-800 text-xs font-bold transition"
              title={L('멤버 초대 · 라벨 · 스페이스 설정', '招待・ラベル・設定', 'Invite & Settings')}
            >
              <Users className="w-4 h-4 text-forest-700" />
              <span className="hidden sm:inline">{activeSpace.members.length}</span>
              {(activeSpace.pending_join_request_count || 0) > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {activeSpace.pending_join_request_count}
                </span>
              )}
              <Settings className="w-3.5 h-3.5 text-charcoal-500" />
            </button>
          )}

          {(hasAnyTodoEvents || todoSummary.totalPendingCount > 0) && (
            <button
              type="button"
              onClick={() => setTodoSummaryOpen(true)}
              className={`inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl text-xs font-bold border transition ${
                todoSummary.overdue.length > 0
                  ? 'bg-rose-600 hover:bg-rose-700 text-white border-rose-700 shadow-xs'
                  : todoSummary.totalPendingCount > 0
                    ? 'bg-amber-50 hover:bg-amber-100 text-amber-900 border-amber-300'
                    : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-800 border-emerald-200'
              }`}
              title={L('미완료·연체 할 일 모아보기', '未完了・期限超過ToDo一覧', 'Pending & Overdue Todos')}
            >
              {todoSummary.overdue.length > 0 ? (
                <AlertTriangle className="w-3.5 h-3.5 shrink-0" />
              ) : (
                <CheckSquare className="w-3.5 h-3.5 shrink-0" />
              )}
              <span>
                {todoSummary.overdue.length > 0
                  ? L(
                      `연체 ${todoSummary.overdue.length} · 할 일 ${todoSummary.totalPendingCount}`,
                      `超過 ${todoSummary.overdue.length}・ToDo ${todoSummary.totalPendingCount}`,
                      `Overdue ${todoSummary.overdue.length} · Todo ${todoSummary.totalPendingCount}`
                    )
                  : L(
                      `할 일 ${todoSummary.totalPendingCount}`,
                      `ToDo ${todoSummary.totalPendingCount}`,
                      `Todos ${todoSummary.totalPendingCount}`
                    )}
              </span>
            </button>
          )}
        </div>
      </div>

      {/* Collapsible D-Day Summary Bar (persists collapsed/expanded state in localStorage) */}
      <CalendarAnniversaryBar
        anniversaries={anniversaries}
        todayStr={todayStr}
        spacesById={spacesById}
        showSpaceBadge={isAllSpaces}
        onSelectAnniversary={handleSelectAnniversarySummary}
        onManageAnniversaries={() => {
          setAnniversaryManageSpaceId(null);
          setAnniversaryManagerOpen(true);
        }}
      />

      {/* Active Move / Copy Mode Banner */}
      {pendingAction && (
        <div className="p-3 rounded-xl bg-forest-800 text-white flex flex-wrap items-center justify-between gap-2 shadow-md">
          <div className="flex items-center gap-2 text-xs font-bold">
            {pendingAction.type === 'move' ? (
              <Move className="w-4 h-4 shrink-0 animate-pulse" />
            ) : (
              <Copy className="w-4 h-4 shrink-0 animate-pulse" />
            )}
            <span>
              {pendingAction.type === 'move'
                ? L(
                    `'${pendingAction.event.title}' 일정을 이동할 날짜를 달력에서 선택하세요 (다른 달 이동 가능)`,
                    `「${pendingAction.event.title}」の移動先の日付をタップしてください`,
                    `Click any date to MOVE '${pendingAction.event.title}' (you can switch months)`
                  )
                : L(
                    `'${pendingAction.event.title}' 복사할 날짜를 여러 개 선택하세요 (다른 달 이동 가능) · ${pendingAction.selectedDates.length}개 선택됨`,
                    `「${pendingAction.event.title}」のコピー先を複数選択してください · ${pendingAction.selectedDates.length} 件選択中`,
                    `Select multiple dates to COPY '${pendingAction.event.title}' · ${pendingAction.selectedDates.length} selected`
                  )}
            </span>
          </div>
          <div className="flex items-center gap-2">
            {pendingAction.type === 'copy' && (
              <button
                type="button"
                disabled={pendingAction.selectedDates.length === 0 || copyingMulti}
                onClick={() => void executeMultiCopy()}
                className="px-3 py-1 rounded-lg bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 text-emerald-950 text-xs font-black transition"
              >
                {copyingMulti
                  ? L('복사 중…', 'コピー中…', 'Copying…')
                  : L(
                      `${pendingAction.selectedDates.length}개 날짜에 복사`,
                      `${pendingAction.selectedDates.length} 日分コピー`,
                      `Copy to ${pendingAction.selectedDates.length} date(s)`
                    )}
              </button>
            )}
            <button
              type="button"
              disabled={copyingMulti}
              onClick={() => setPendingAction(null)}
              className="px-3 py-1 rounded-lg bg-white/20 hover:bg-white/30 disabled:opacity-40 text-white text-xs font-bold transition"
            >
              {L('취소', 'キャンセル', 'Cancel')}
            </button>
          </div>
        </div>
      )}

      {/* Proposed Events Quick Strip (if any proposals exist in this space!) */}
      {proposedEventsInSpace.length > 0 && !pendingAction && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-3 py-2 flex items-center gap-2 overflow-x-auto">
          <span className="inline-flex items-center gap-1 text-[11px] font-bold text-amber-900 shrink-0">
            <Sparkles className="w-3.5 h-3.5 text-amber-700" />
            {L(`조율 중인 제안 일정 (${proposedEventsInSpace.length})`, `調整中の提案 (${proposedEventsInSpace.length})`, `Proposals (${proposedEventsInSpace.length})`)}:
          </span>
          {proposedEventsInSpace.map((pe) => {
            const okCount = pe.votes.filter((v) => v.vote === 'AVAILABLE').length;
            const peSpace = isAllSpaces ? spacesById.get(pe.space_id) : null;
            return (
              <button
                key={pe.id}
                type="button"
                onClick={() => {
                  const p = parseYmd(pe.start_date);
                  jumpToYearMonth(p.year, p.month - 1);
                  setSelectedDate(pe.start_date);
                  setDetailEventSpaceId(pe.space_id);
                  setDetailEventId(pe.id);
                }}
                className="shrink-0 inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full bg-white hover:bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950 transition"
              >
                {peSpace && <SpaceOriginBadge space={peSpace} />}
                <span>{formatShortDate(pe.start_date)}</span>
                <span className="truncate max-w-[140px]">{pe.title}</span>
                <span className="text-emerald-700">👍{okCount}</span>
              </button>
            );
          })}
        </div>
      )}

      {/* Main Split: Calendar Grid (max 1100px) + Selected Day Agenda (absorbs all extra width on wide monitors / collapsed sidebar) */}
      <div className="grid grid-cols-1 xl:grid-cols-[min(1100px,calc(100%_-_436px))_minmax(420px,1fr)] gap-4 items-start">
        {/* Monthly Calendar Grid Card */}
        <div
          data-tour="calendar-month-grid"
          className="no-select-surface bg-white rounded-xl border border-ivory-300 overflow-hidden shadow-ms-sheet select-none"
        >
          {/* Swipeable 3-Pane Viewport (Weekday Header + Week Rows) */}
          <div
            ref={swipeViewportRef}
            className="relative overflow-hidden bg-white"
            style={{ touchAction: 'pan-y' }}
          >
            {/* Previous Month Preview Pane */}
            <div
              ref={prevPaneRef}
              aria-hidden="true"
              className="absolute inset-x-0 top-0 pointer-events-none bg-white"
              style={{
                transform: 'translate3d(-100%, 0, 0)',
                opacity: 0,
                visibility: 'hidden',
              }}
            >
              <CalendarMonthPane
                weeks={prevWeeks}
                expandedInstances={prevExpandedInstances}
                anniversariesByDate={prevAnniversariesByDate}
                holidaysByDate={prevHolidaysByDate}
                shiftBadgesByDate={shiftBadgesByDate}
                spacesById={spacesById}
                showSpaceBadge={isAllSpaces}
                showSpaceDot={showSpaceDot}
                weekdays={weekdays}
                todayStr={todayStr}
                selectedDate={selectedDate}
                currentUserId={user?.id}
                isActive={false}
                cardDragHoveredDate={null}
                dropChoiceTargetDate={null}
                hasPendingAction={false}
                copySelectedDates={activeCopySelectedDates}
                isCompactViewport={isCompactViewport}
              />
            </div>

            {/* Active Current Month Pane */}
            <div ref={currPaneRef} className="relative bg-white">
              <CalendarMonthPane
                weeks={weeks}
                expandedInstances={expandedInstances}
                anniversariesByDate={anniversariesByDate}
                holidaysByDate={holidaysByDate}
                shiftBadgesByDate={shiftBadgesByDate}
                spacesById={spacesById}
                showSpaceBadge={isAllSpaces}
                showSpaceDot={showSpaceDot}
                weekdays={weekdays}
                todayStr={todayStr}
                selectedDate={selectedDate}
                currentUserId={user?.id}
                isActive={true}
                cardDragHoveredDate={cardDragState?.hoveredDate ?? null}
                dropChoiceTargetDate={dropChoice?.targetDate ?? null}
                hasPendingAction={Boolean(pendingAction)}
                copySelectedDates={activeCopySelectedDates}
                isCompactViewport={isCompactViewport}
                onDateCellClick={handleDateCellClick}
                onDateContextMenu={handleDateContextMenu}
                onDatePointerDown={handleDatePointerDown}
                onPointerMoveLongPress={handlePointerMoveLongPress}
                onClearLongPress={clearLongPress}
              />
            </div>

            {/* Next Month Preview Pane */}
            <div
              ref={nextPaneRef}
              aria-hidden="true"
              className="absolute inset-x-0 top-0 pointer-events-none bg-white"
              style={{
                transform: 'translate3d(100%, 0, 0)',
                opacity: 0,
                visibility: 'hidden',
              }}
            >
              <CalendarMonthPane
                weeks={nextWeeks}
                expandedInstances={nextExpandedInstances}
                anniversariesByDate={nextAnniversariesByDate}
                holidaysByDate={nextHolidaysByDate}
                shiftBadgesByDate={shiftBadgesByDate}
                spacesById={spacesById}
                showSpaceBadge={isAllSpaces}
                showSpaceDot={showSpaceDot}
                weekdays={weekdays}
                todayStr={todayStr}
                selectedDate={selectedDate}
                currentUserId={user?.id}
                isActive={false}
                cardDragHoveredDate={null}
                dropChoiceTargetDate={null}
                hasPendingAction={false}
                copySelectedDates={activeCopySelectedDates}
                isCompactViewport={isCompactViewport}
              />
            </div>
          </div>

          {/* Subtle TimeTree Gesture Hint Footer */}
          <div className="px-3.5 py-2 bg-ivory-50/90 border-t border-ivory-200 text-[11px] text-charcoal-500 flex flex-wrap items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5">
              <Lightbulb className="w-3.5 h-3.5 text-gold-600 shrink-0" />
              <span>
                {L(
                  '날짜 탭 → 일정 목록 열기 · 날짜 길게 누르기(PC 우클릭) → 최근 10개 일정에서 빠른 복사·추가',
                  '日付をタップで予定一覧・日付を長押し(PC右クリック)で最近の予定10件からクイック追加・コピー',
                  'Tap any date to view events · Long-press / right-click any date to quick-add or copy from last 10 events'
                )}
              </span>
            </span>
            {loading && (
              <span role="status" aria-live="polite" className="font-semibold text-forest-700">
                {L('동기화 중…', '同期中…', 'Syncing…')}
              </span>
            )}
          </div>
        </div>

        {/* Selected Day Agenda Sidebar (Desktop >= 1280px; Mobile/Tablet uses Slide-Up Bottom Sheet) */}
        <div
          data-tour="calendar-day-agenda"
          className="hidden xl:block xl:sticky xl:top-16 bg-white rounded-xl border border-ivory-300 overflow-hidden shadow-ms-sheet"
        >
          <div className="px-4 py-3 bg-ivory-50/90 border-b border-ivory-200 flex items-center justify-between gap-2">
            <div>
              <div className="flex items-center gap-1.5 flex-wrap">
                <div
                  className={`font-display text-sm font-bold tracking-[-0.02em] tabular-nums ${
                    selectedDayHolidays.some((h) => h.isRedDay) ? 'text-rose-600' : 'text-charcoal-900'
                  }`}
                >
                  {selectedDate}
                </div>
                {selectedDayHolidays.map((h) => (
                  <span
                    key={h.key}
                    className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-md border text-[10px] font-bold leading-none ${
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
                {selectedDayShiftBadge && (
                  <span className="inline-flex items-center gap-1">
                    <span
                      title={selectedDayShiftBadge.title}
                      className={`inline-flex items-center gap-1 rounded border px-1.5 py-0.5 text-[10px] font-bold leading-none ${selectedDayShiftBadge.className}`}
                    >
                      <span>{selectedDayShiftBadge.label}</span>
                      <span className="font-semibold opacity-90">{selectedDayShiftBadge.title}</span>
                    </span>
                  </span>
                )}
              </div>
              <div className="text-[11px] text-charcoal-500">
                {selectedDayAnniversaries.length > 0 && (
                  <span className="text-rose-700 font-bold mr-1">
                    {L(
                      `기념일 ${selectedDayAnniversaries.length}건`,
                      `記念日 ${selectedDayAnniversaries.length}件`,
                      `${selectedDayAnniversaries.length} anniv.`
                    )}
                    {' · '}
                  </span>
                )}
                {L(
                  `선택한 날짜의 일정 ${selectedDayEvents.length}건`,
                  `選択日の予定 ${selectedDayEvents.length}件`,
                  `${selectedDayEvents.length} event(s) on this day`
                )}
              </div>
            </div>
            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setQuickAddDate(selectedDate)}
                className="inline-flex items-center gap-1 px-2 py-1.5 rounded-lg bg-white hover:bg-ivory-100 border border-ivory-300 text-[11px] font-bold text-charcoal-700 transition"
                title={L('최근 10개 일정에서 복사', '最近の予定からコピー', 'Copy from recent 10')}
              >
                <Copy className="w-3.5 h-3.5 text-forest-700" />
                <span>{L('최근 복사', '履歴コピー', 'Recent')}</span>
              </button>
              <button
                type="button"
                onClick={() => openNewEventForDate(selectedDate)}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-forest-800 hover:bg-forest-900 text-white text-[11px] font-bold transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{L('추가', '追加', 'Add')}</span>
              </button>
            </div>
          </div>

          <div className="p-3.5 space-y-2.5 max-h-[calc(100vh-12rem)] overflow-y-auto">
            {/* Anniversaries on selected date */}
            {selectedDayAnniversaries.map((occ) => {
              const ann = occ.anniversary;
              const dday = computeAnniversaryDDay(ann, todayStr);
              const cardKey = `cal-anniv-${ann.id}`;
              const cardTrans = translator.isTranslated(cardKey);
              const showTrans = translator.shouldShowButton(ann.title, ann.memo);
              const dispTitle = translator.getText(cardKey, 'title', ann.title);
              const dispMemo = translator.getText(cardKey, 'memo', ann.memo);
              return (
                <div
                  key={occ.occurrenceKey}
                  onClick={() => setDetailAnniversary({ anniversary: ann, occurrence: occ })}
                  className="p-3 rounded-xl border border-rose-200 bg-rose-50/55 hover:border-rose-400 hover:bg-rose-50 transition cursor-pointer"
                >
                  <div className="flex items-start gap-2.5">
                    <span className="w-7 h-7 rounded-lg bg-rose-100 text-rose-700 flex items-center justify-center shrink-0 mt-0.5">
                      <Cake className="w-4 h-4" />
                    </span>
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center gap-1.5">
                        {isAllSpaces && <SpaceOriginBadge space={spacesById.get(ann.space_id)} />}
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
                        <span className="text-xs sm:text-[13px] font-bold text-rose-950 leading-snug break-words">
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
                        <p
                          className={`text-[11px] text-charcoal-700 whitespace-pre-wrap leading-relaxed ${
                            cardTrans ? '' : 'line-clamp-2'
                          }`}
                        >
                          {dispMemo}
                        </p>
                      )}

                      {showTrans && (
                        <div className="pt-0.5">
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

            {selectedDayEvents.length === 0 && selectedDayAnniversaries.length === 0 ? (
              <div className="py-10 text-center space-y-2">
                <p className="text-xs text-charcoal-400">
                  {L('이 날에 등록된 일정이 없습니다.', 'この日の予定はありません。', 'No events on this day.')}
                </p>
                <button
                  type="button"
                  onClick={() => setQuickAddDate(selectedDate)}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ivory-100 hover:bg-ivory-200 text-xs font-bold text-charcoal-700 transition"
                >
                  <CalendarPlus className="w-3.5 h-3.5 text-forest-700" />
                  {L('새 일정 추가 또는 최근 일정 복사', '新規作成・最近の予定からコピー', 'Add or copy recent event')}
                </button>
              </div>
            ) : (
              orderedSidebarDayEvents.map((inst, idx) => {
                const ev = inst.event;
                const isProjectSync = Boolean(ev.is_project_sync && ev.project_sync);
                const regularIdx = isProjectSync ? -1 : idx;
                const canSidebarReorder = !isProjectSync && regularSelectedDayEvents.length > 1;
                const isBeingSidebarReordered =
                  !isProjectSync && sidebarReorderDrag.draggingKey === inst.instanceKey;
                const projMeta = ev.project_sync || null;
                const isProposed = ev.event_status === 'PROPOSED';
                const todoState = ev.is_todo
                  ? getTodoOccurrenceState(ev, inst.startDate, user?.id)
                  : null;
                const okVotes = ev.votes.filter((v) => v.vote === 'AVAILABLE').length;
                const cardKey = `cal-ev-${ev.id}`;
                const cardTranslated = translator.isTranslated(cardKey);
                const showCardTrans = translator.shouldShowButton(
                  ev.title,
                  ev.location,
                  ev.description,
                  projMeta?.project_title
                );
                const dispTitle = translator.getText(cardKey, 'title', ev.title);
                const dispLocation = translator.getText(cardKey, 'location', ev.location);
                const dispDesc = translator.getText(cardKey, 'description', ev.description);
                const dispProjTitle = projMeta
                  ? translator.getText(cardKey, 'project_title', projMeta.project_title)
                  : '';
                const daySubEvents = getSubEventsForInstanceDate(inst, selectedDate);
                return (
                  <div
                    key={inst.instanceKey}
                    ref={!isProjectSync ? sidebarReorderDrag.setRowRef(inst.instanceKey) : undefined}
                    style={!isProjectSync ? sidebarReorderDrag.getRowStyle(regularIdx) : undefined}
                    onClick={() => {
                      if (sidebarReorderDrag.isDragging) return;
                      if (isProjectSync) {
                        openProjectSyncDetail(ev);
                        return;
                      }
                      setDetailEventSpaceId(ev.space_id);
                      setDetailOccurrenceDate(inst.startDate);
                      setDetailEventId(ev.id);
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      if (isProjectSync || pendingAction || copyingMultiRef.current) return;
                      setEventActionTarget(ev);
                    }}
                    className={`p-3 rounded-xl border transition-colors cursor-pointer group ${
                      isBeingSidebarReordered
                        ? '[&>*]:invisible border-2 border-dashed border-forest-300/80 bg-forest-50/45'
                        : isProposed
                          ? 'bg-amber-50/70 border-dashed border-amber-300 hover:bg-amber-50'
                          : todoState?.isDone
                            ? 'bg-ivory-50/80 border-ivory-200 opacity-70 hover:opacity-95'
                            : todoState?.isOverdue
                              ? 'bg-rose-50/70 border-rose-300 hover:bg-rose-50'
                              : 'bg-white border-ivory-200 hover:border-forest-300 hover:bg-ivory-50/40'
                    }`}
                  >
                    <div className="flex items-start gap-2.5">
                      <span
                        className="w-1.5 self-stretch rounded-full shrink-0"
                        style={{ backgroundColor: ev.color }}
                      />
                      {todoState && (
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            void handleToggleTodoComplete(ev, inst.startDate, !todoState.isDone);
                          }}
                          aria-label={
                            todoState.isDone
                              ? L('할 일 완료 취소', 'ToDo完了を取り消す', 'Mark todo incomplete')
                              : L('할 일 완료 처리', 'ToDoを完了にする', 'Mark todo done')
                          }
                          className={`mt-0.5 w-4.5 h-4.5 rounded border-2 flex items-center justify-center shrink-0 transition ${
                            todoState.isDone
                              ? 'bg-emerald-600 border-emerald-700 text-white'
                              : todoState.isOverdue
                                ? 'bg-white border-rose-500 text-transparent hover:border-emerald-600'
                                : 'bg-white border-charcoal-400 text-transparent hover:border-emerald-600'
                          }`}
                        >
                          <Check className="w-3 h-3 stroke-[3]" />
                        </button>
                      )}
                      <div className="min-w-0 flex-1 space-y-1.5">
                        <div className="flex items-start justify-between gap-2">
                          <div
                            className={`text-xs sm:text-[13px] font-bold leading-snug break-words flex flex-wrap items-center gap-1.5 min-w-0 ${
                              todoState?.isDone ? 'line-through text-charcoal-500' : 'text-charcoal-900'
                            }`}
                          >
                            {isAllSpaces && <SpaceOriginBadge space={spacesById.get(ev.space_id)} />}
                            {isProjectSync && projMeta && (
                              <span className="shrink-0 leading-none">{projMeta.project_emoji || '📌'}</span>
                            )}
                            {isProposed && (
                              <span className="px-1.5 py-0.5 rounded bg-amber-200 text-amber-950 text-[10px] font-bold shrink-0 mt-0.5">
                                {L('제안', '提案', 'Prop')}
                              </span>
                            )}
                            <span className="break-words">{dispTitle}</span>
                          </div>
                          {!isProjectSync && (
                            <div className="flex items-center gap-0.5 shrink-0">
                              <div className="flex items-center gap-0.5 opacity-0 group-hover:opacity-100 transition">
                                <button
                                  type="button"
                                  disabled={copyingMulti}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (copyingMultiRef.current) return;
                                    setPendingAction({ type: 'move', event: ev });
                                  }}
                                  className="p-1 rounded hover:bg-ivory-200 disabled:opacity-40 text-charcoal-500"
                                  title={L('이동', '移動', 'Move')}
                                >
                                  <Move className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={copyingMulti}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (copyingMultiRef.current) return;
                                    setPendingAction({ type: 'copy', event: ev, selectedDates: [] });
                                  }}
                                  className="p-1 rounded hover:bg-ivory-200 disabled:opacity-40 text-charcoal-500"
                                  title={L('복사', 'コピー', 'Copy')}
                                >
                                  <Copy className="w-3.5 h-3.5" />
                                </button>
                                <button
                                  type="button"
                                  disabled={copyingMulti}
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    if (copyingMultiRef.current) return;
                                    void handleDeleteEventQuick(ev);
                                  }}
                                  aria-label={L('일정 삭제', '予定を削除', 'Delete event')}
                                  className="p-1 rounded hover:bg-rose-100 disabled:opacity-40 text-rose-600"
                                  title={L('삭제', '削除', 'Delete')}
                                >
                                  <Trash2 className="w-3.5 h-3.5" />
                                </button>
                              </div>
                              {canSidebarReorder && (
                                <button
                                  type="button"
                                  {...sidebarReorderDrag.getHandleProps(inst.instanceKey, regularIdx)}
                                  onClick={(e) => e.stopPropagation()}
                                  aria-label={L('드래그하여 일정 순서 변경', 'ドラッグして予定の順序を変更', 'Drag to reorder event')}
                                  title={L('드래그하여 순서 변경', 'ドラッグで並び替え', 'Drag to reorder')}
                                  className="p-1 rounded text-charcoal-400 hover:text-forest-800 hover:bg-ivory-200 cursor-grab active:cursor-grabbing select-none transition"
                                >
                                  <GripVertical className="w-3.5 h-3.5" />
                                </button>
                              )}
                            </div>
                          )}
                        </div>

                        <div className="flex flex-wrap items-center gap-2 text-[11px] text-charcoal-500">
                          <span className="inline-flex items-center gap-1">
                            <Clock className="w-3 h-3" />
                            {ev.is_all_day
                              ? L('하루 종일', '終日', 'All Day')
                              : `${ev.start_time || ''}${ev.end_time ? `~${ev.end_time}` : ''}`}
                          </span>
                          {ev.end_date !== ev.start_date && (
                            <span>
                              ({formatShortDate(inst.startDate)}~{formatShortDate(inst.endDate)})
                            </span>
                          )}
                          {ev.location && (
                            <span className={`text-charcoal-600 ${cardTranslated ? 'break-words' : 'truncate max-w-[200px]'}`}>
                              📍 {dispLocation}
                            </span>
                          )}
                          {ev.recurrence_type !== 'NONE' && <Repeat className="w-3 h-3 text-forest-700" />}
                        </div>

                        {ev.description && (
                          <p
                            className={`text-[11px] text-charcoal-600 whitespace-pre-wrap leading-relaxed ${
                              cardTranslated ? 'break-words' : 'line-clamp-2'
                            }`}
                          >
                            {dispDesc}
                          </p>
                        )}

                        <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                          {todoState && (
                            <>
                              {todoState.isOverdue && (
                                <span className="inline-flex items-center text-[10px] font-bold bg-rose-600 text-white px-1.5 py-0.5 rounded-full">
                                  {formatTodoOverdueLabel(todoState.overdueMinutes, L)}
                                </span>
                              )}
                              {todoState.isSnoozed && todoState.mySnoozeUntil && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-900 bg-amber-100 border border-amber-300 px-1.5 py-0.5 rounded-full">
                                  <AlarmClock className="w-2.5 h-2.5" />
                                  {formatSnoozeUntilShort(todoState.mySnoozeUntil)}
                                </span>
                              )}
                              <span className="inline-flex items-center text-[10px] font-bold text-charcoal-600 bg-ivory-100 px-1.5 py-0.5 rounded-full border border-ivory-200">
                                {ev.todo_completion_mode === 'INDIVIDUAL'
                                  ? L(
                                      `각자 ${todoState.completions.length}/${Math.max(1, ev.attendee_ids.length)}`,
                                      `各自 ${todoState.completions.length}/${Math.max(1, ev.attendee_ids.length)}`,
                                      `Indiv. ${todoState.completions.length}/${Math.max(1, ev.attendee_ids.length)}`
                                    )
                                  : L('공동 완료', '共同完了', 'Shared')}
                              </span>
                              {Boolean(ev.todo_nag_interval_minutes) && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-rose-800 bg-rose-50 px-1.5 py-0.5 rounded-full border border-rose-200">
                                  <BellRing className="w-2.5 h-2.5" />
                                  {formatTodoNagIntervalLabel(ev.todo_nag_interval_minutes, L)}
                                </span>
                              )}
                              {!todoState.isDone && Boolean(ev.todo_nag_interval_minutes) && (
                                <button
                                  type="button"
                                  onClick={(e) => {
                                    e.stopPropagation();
                                    setSidebarSnoozeOpenKey((cur) =>
                                      cur === inst.instanceKey ? null : inst.instanceKey
                                    );
                                  }}
                                  className="inline-flex items-center gap-0.5 text-[10px] font-bold text-amber-900 bg-white hover:bg-amber-50 border border-amber-300 px-1.5 py-0.5 rounded-full"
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
                                className="inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full max-w-full"
                                style={{
                                  backgroundColor: `${ev.color}1A`,
                                  color: ev.color,
                                  border: `1px solid ${ev.color}38`,
                                }}
                              >
                                <span className="shrink-0 leading-none">{projMeta.project_emoji || '📌'}</span>
                                <span className={cardTranslated ? 'break-words' : 'truncate max-w-[140px]'}>
                                  {dispProjTitle}
                                </span>
                              </span>
                              <span className="inline-flex items-center text-[10px] font-bold text-charcoal-600 bg-ivory-100 px-1.5 py-0.5 rounded-full border border-ivory-200">
                                {projMeta.source_kind === 'NEXT_ACTION'
                                  ? L('다음 할 일', '次のアクション', 'Next Step')
                                  : L('마감 기록', '期限記録', 'Deadline')}
                              </span>
                              {(ev.attachments?.length || 0) > 0 && (
                                <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-charcoal-600 bg-ivory-100 px-1.5 py-0.5 rounded-full">
                                  <Paperclip className="w-2.5 h-2.5" />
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
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-sky-700 bg-sky-50 px-1.5 py-0.5 rounded-full">
                              <MessageSquare className="w-2.5 h-2.5" />
                              {ev.comment_count}
                            </span>
                          )}
                          {(() => {
                            if (ev.is_todo) {
                              const clProg = getTodoChecklistOccurrenceProgress(
                                ev,
                                inst.startDate,
                                user?.id
                              );
                              if (clProg.totalCount === 0) return null;
                              return (
                                <span
                                  className={`inline-flex items-center gap-1 text-[10px] font-bold px-1.5 py-0.5 rounded-full tabular-nums ${
                                    clProg.isAllChecked
                                      ? 'text-emerald-800 bg-emerald-50'
                                      : 'text-forest-800 bg-forest-50'
                                  }`}
                                >
                                  <ListChecks className="w-2.5 h-2.5" />
                                  {clProg.checkedCount}/{clProg.totalCount}
                                </span>
                              );
                            }
                            if ((ev.sub_event_count || 0) <= 0) return null;
                            return (
                              <span className="inline-flex items-center gap-1 text-[10px] font-bold text-forest-800 bg-forest-50 px-1.5 py-0.5 rounded-full">
                                <ListChecks className="w-2.5 h-2.5" />
                                {ev.sub_event_done_count || 0}/{ev.sub_event_count}
                              </span>
                            );
                          })()}
                          {isProposed && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-emerald-800 bg-emerald-50 px-1.5 py-0.5 rounded-full">
                              <ThumbsUp className="w-2.5 h-2.5" />
                              {okVotes}
                            </span>
                          )}
                          {ev.linked_thought_id && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-forest-800 bg-forest-50 px-1.5 py-0.5 rounded-full">
                              <Lightbulb className="w-2.5 h-2.5" />
                              {L('생각 연결됨', 'メモ連携', 'Thought linked')}
                            </span>
                          )}
                          {ev.mindmap_links && ev.mindmap_links.length > 0 && (
                            <span className="inline-flex items-center gap-1 text-[10px] font-bold text-indigo-800 bg-indigo-50 px-1.5 py-0.5 rounded-full">
                              <BookMarked className="w-2.5 h-2.5" />
                              {L('마인드맵 연동', 'マインドマップ', 'Mindmap')}
                            </span>
                          )}
                        </div>

                        {todoState && !todoState.isDone && sidebarSnoozeOpenKey === inst.instanceKey && (
                          <TodoSnoozeControls
                            compact
                            onSnooze={(req) => {
                              setSidebarSnoozeOpenKey(null);
                              void handleSnoozeTodo(ev, inst.startDate, req);
                            }}
                            className="pt-1.5 border-t border-ivory-200"
                          />
                        )}

                        {/* Inline Todo Checklist Preview (for Todo events) */}
                        {ev.is_todo &&
                          (() => {
                            const clProg = getTodoChecklistOccurrenceProgress(
                              ev,
                              inst.startDate,
                              user?.id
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
                                      className={`flex items-start gap-2 px-2 py-1.5 rounded-lg border text-[11px] transition ${
                                        checked
                                          ? 'bg-ivory-50/80 border-ivory-200 text-charcoal-400'
                                          : 'bg-ivory-50/40 border-ivory-200/80 text-charcoal-800'
                                      }`}
                                    >
                                      <button
                                        type="button"
                                        onClick={(e) => {
                                          e.stopPropagation();
                                          void handleToggleTodoChecklistItem(
                                            ev,
                                            item.id,
                                            inst.startDate,
                                            !checked
                                          );
                                        }}
                                        aria-label={
                                          checked
                                            ? L('체크 해제', 'チェック解除', 'Uncheck')
                                            : L('체크 완료', 'チェック完了', 'Check')
                                        }
                                        className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                                          checked
                                            ? 'bg-emerald-600 border-emerald-700 text-white'
                                            : 'bg-white border-charcoal-300 hover:border-forest-600 text-transparent'
                                        }`}
                                      >
                                        <Check className="w-2.5 h-2.5 stroke-[3]" />
                                      </button>
                                      <div
                                        onClick={() => {
                                          setDetailEventSpaceId(ev.space_id);
                                          setDetailOccurrenceDate(inst.startDate);
                                          setDetailEventId(ev.id);
                                        }}
                                        className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5 cursor-pointer"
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
                          })()}

                        {/* Same-day Sub-events Timeline Preview inside Parent Card (Regular events only) */}
                        {!ev.is_todo && daySubEvents.length > 0 && (
                          <div
                            onClick={(e) => e.stopPropagation()}
                            className="mt-2 pt-2 border-t border-ivory-200 space-y-1.5"
                          >
                            {daySubEvents.map((sub) => {
                              const subKey = `agenda-sub-${sub.id}`;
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
                                  className={`flex items-start gap-2 px-2 py-1.5 rounded-lg border text-[11px] transition ${
                                    sub.is_done
                                      ? 'bg-ivory-50/80 border-ivory-200 text-charcoal-400'
                                      : 'bg-ivory-50/40 border-ivory-200/80 text-charcoal-800'
                                  }`}
                                >
                                  <button
                                    type="button"
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      void handleToggleSubEventDone(ev, sub);
                                    }}
                                    aria-label={
                                      sub.is_done
                                        ? L('완료 해제', '完了を解除', 'Mark incomplete')
                                        : L('완료 표시', '完了にする', 'Mark complete')
                                    }
                                    className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                                      sub.is_done
                                        ? 'bg-emerald-600 border-emerald-700 text-white'
                                        : 'bg-white border-charcoal-300 hover:border-forest-600 text-transparent'
                                    }`}
                                  >
                                    <Check className="w-2.5 h-2.5 stroke-[3]" />
                                  </button>

                                  <div
                                    onClick={() => {
                                      setDetailEventSpaceId(ev.space_id);
                                      setDetailEventId(ev.id);
                                    }}
                                    className="min-w-0 flex-1 space-y-0.5 cursor-pointer"
                                  >
                                    <div className="flex items-start gap-1.5 flex-wrap">
                                      <span className="text-[10px] font-bold tabular-nums text-forest-800 bg-white border border-ivory-300 px-1.5 py-0 rounded shrink-0">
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
                                      <p className="text-[10px] text-charcoal-600 whitespace-pre-wrap break-words leading-relaxed pt-0.5">
                                        {subMemo}
                                      </p>
                                    )}
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {/* Desktop Right Panel Bottom Chat-Style Quick Add Bar */}
          <QuickAddEventBar
            variant="panel"
            baseDate={selectedDate}
            viewYear={viewYear}
            viewMonth={viewMonth0 + 1}
            activeSpace={activeSpace}
            spaces={spaces}
            isAllSpaces={isAllSpaces}
            onSubmitQuickEvent={handleQuickCreateEvent}
            onOpenDetailModal={(ymd, prefill) => openNewEventForDate(ymd, prefill)}
          />
        </div>
      </div>

      {/* Empty-Date Long-Press Slide-Up Sheet: New Event + Recent 10 Events Quick Copy */}
      <QuickAddBottomSheet
        targetDate={quickAddDate}
        onClose={() => setQuickAddDate(null)}
        recentEvents={recentEvents}
        spacesById={spacesById}
        showSpaceBadge={isAllSpaces}
        onCreateNewEvent={(dt) => openNewEventForDate(dt)}
        onCopyRecentEvent={(rev, dt) => void executeMoveOrCopy('copy', rev, dt)}
      />

      {/* TimeTree Event Long-Press / Right-Click Action Popup */}
      <Modal
        isOpen={Boolean(eventActionTarget)}
        onClose={() => setEventActionTarget(null)}
        size="lg"
        noSelect
        title={
          eventActionTarget ? (
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              {isAllSpaces && <SpaceOriginBadge space={spacesById.get(eventActionTarget.space_id)} size="sm" />}
              <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: eventActionTarget.color }} />
              <span className="truncate">{eventActionTarget.title}</span>
            </div>
          ) : (
            ''
          )
        }
      >
        {eventActionTarget && (
          <div className="space-y-2">
            <div className="text-[11px] text-charcoal-500 pb-1">
              {eventActionTarget.start_date}
              {eventActionTarget.end_date !== eventActionTarget.start_date ? ` ~ ${eventActionTarget.end_date}` : ''}{' '}
              ·{' '}
              {eventActionTarget.is_all_day
                ? L('하루 종일', '終日', 'All Day')
                : `${eventActionTarget.start_time || ''}~${eventActionTarget.end_time || ''}`}
            </div>

            <button
              type="button"
              onClick={() => {
                const target = eventActionTarget;
                setEventActionTarget(null);
                setPendingAction({ type: 'move', event: target });
              }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-forest-50 hover:bg-forest-100 border border-forest-200 text-forest-950 text-xs font-bold flex items-center gap-2.5 transition"
            >
              <Move className="w-4 h-4 text-forest-700" />
              <span>{L('다른 날짜로 이동', '別の日に移動', 'Move to another date')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = eventActionTarget;
                setEventActionTarget(null);
                setPendingAction({ type: 'copy', event: target, selectedDates: [] });
              }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-sky-50 hover:bg-sky-100 border border-sky-200 text-sky-950 text-xs font-bold flex items-center gap-2.5 transition"
            >
              <Copy className="w-4 h-4 text-sky-700" />
              <span>{L('다른 날짜에 복사', '別の日にコピー', 'Copy to another date')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const id = eventActionTarget.id;
                const sid = eventActionTarget.space_id;
                setEventActionTarget(null);
                setDetailEventSpaceId(sid);
                setDetailEventId(id);
              }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white hover:bg-ivory-100 border border-ivory-300 text-charcoal-800 text-xs font-bold flex items-center gap-2.5 transition"
            >
              <MessageSquare className="w-4 h-4 text-charcoal-600" />
              <span>{L('상세 · 채팅 열기', '詳細・チャットを開く', 'Open details & chat')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                const target = eventActionTarget;
                setEventActionTarget(null);
                setEditingEvent(target);
                setEditorInitialDate(target.start_date);
                setEditorOpen(true);
              }}
              className="w-full px-3.5 py-2.5 rounded-xl bg-white hover:bg-ivory-100 border border-ivory-300 text-charcoal-800 text-xs font-bold flex items-center gap-2.5 transition"
            >
              <Edit2 className="w-4 h-4 text-charcoal-600" />
              <span>{L('일정 수정', '予定を編集', 'Edit event')}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleDeleteEventQuick(eventActionTarget)}
              className="w-full px-3.5 py-2.5 rounded-xl bg-rose-50 hover:bg-rose-100 border border-rose-200 text-rose-800 text-xs font-bold flex items-center gap-2.5 transition"
            >
              <Trash2 className="w-4 h-4 text-rose-700" />
              <span>{L('일정 삭제', '予定を削除', 'Delete event')}</span>
            </button>
          </div>
        )}
      </Modal>

      {/* Event Editor Modal */}
      <EventEditorModal
        isOpen={editorOpen}
        onClose={() => {
          setEditorOpen(false);
          setEditingEvent(null);
          setEditorPrefill(null);
        }}
        space={
          editingEvent
            ? spacesById.get(editingEvent.space_id) || activeSpace || defaultWriteSpace
            : activeSpace || defaultWriteSpace
        }
        availableSpaces={spaces}
        showSpaceSelector={isAllSpaces}
        showSpaceBadge={isAllSpaces}
        initialDate={editorInitialDate}
        editingEvent={editingEvent}
        prefill={editorPrefill}
        onSaved={(saved, opts) => {
          setEditorPrefill(null);
          setSelectedDate(saved.start_date);
          void loadEvents();
          onSpacesNeedRefresh();
          if (opts?.openSubEvents) {
            setAutoOpenSubEventAdd(true);
            setDetailEventSpaceId(saved.space_id);
            setDetailEventId(saved.id);
          }
        }}
      />

      {/* Mobile / Tablet Draggable Slide-Up Day Bottom Sheet */}
      <MobileDayBottomSheet
        isOpen={mobileDaySheetOpen}
        isCardDragging={Boolean(cardDragState)}
        onClose={() => setMobileDaySheetOpen(false)}
        selectedDate={selectedDate}
        todayStr={todayStr}
        viewYear={viewYear}
        viewMonth={viewMonth0 + 1}
        dayEvents={selectedDayEvents}
        dayAnniversaries={selectedDayAnniversaries}
        dayHolidays={selectedDayHolidays}
        dayShiftBadge={selectedDayShiftBadge}
        activeSpace={activeSpace}
        spaces={spaces}
        isAllSpaces={isAllSpaces}
        spacesById={spacesById}
        showSpaceBadge={isAllSpaces}
        currentUserId={user?.id}
        onOpenEventDetail={(id, occDate) => {
          const found = events.find((e) => e.id === id);
          setDetailEventSpaceId(found?.space_id ?? null);
          setDetailOccurrenceDate(occDate ?? found?.start_date ?? null);
          setDetailEventId(id);
        }}
        onOpenProjectSyncDetail={openProjectSyncDetail}
        onToggleSubEventDone={(ev, sub) => void handleToggleSubEventDone(ev, sub)}
        onToggleTodoComplete={(ev, occDate, completed) =>
          void handleToggleTodoComplete(ev, occDate, completed)
        }
        onToggleTodoChecklistItem={(ev, itemId, occDate, checked) =>
          void handleToggleTodoChecklistItem(ev, itemId, occDate, checked)
        }
        onSnoozeTodo={(ev, occDate, preset) => void handleSnoozeTodo(ev, occDate, preset)}
        onOpenAnniversaryDetail={(occ) =>
          setDetailAnniversary({ anniversary: occ.anniversary, occurrence: occ })
        }
        onOpenNewEvent={(ymd, prefill) => openNewEventForDate(ymd, prefill)}
        onSubmitQuickEvent={handleQuickCreateEvent}
        onOpenRecentCopy={(ymd) => setQuickAddDate(ymd)}
        onStartMove={(ev) => setPendingAction({ type: 'move', event: ev })}
        onStartCopy={(ev) => setPendingAction({ type: 'copy', event: ev, selectedDates: [] })}
        onDeleteEvent={(ev) => void handleDeleteEventQuick(ev)}
        onReorderEvents={(ordered) => void handleReorderDayEvents(ordered)}
        onStartCardDragMove={handleStartCardDragMove}
        onUpdateCardDragMove={handleUpdateCardDragMove}
        onEndCardDragMove={handleEndCardDragMove}
        onCancelCardDragMove={handleCancelCardDragMove}
      />

      {/* Anniversary Detail Modal */}
      <AnniversaryDetailModal
        isOpen={Boolean(detailAnniversary)}
        onClose={() => setDetailAnniversary(null)}
        anniversary={detailAnniversary?.anniversary ?? null}
        space={detailAnniversary ? spacesById.get(detailAnniversary.anniversary.space_id) ?? null : null}
        showSpaceBadge={isAllSpaces}
        focusedOccurrence={detailAnniversary?.occurrence ?? null}
        todayStr={todayStr}
        onJumpToDate={(ymd) => {
          const p = parseYmd(ymd);
          jumpToYearMonth(p.year, p.month - 1);
          setSelectedDate(ymd);
        }}
        onOpenManage={() => {
          setAnniversaryManageSpaceId(detailAnniversary?.anniversary.space_id ?? null);
          setAnniversaryManagerOpen(true);
        }}
      />

      {/* Dedicated Anniversaries & D-Day Manager Modal */}
      <AnniversaryManagerModal
        isOpen={anniversaryManagerOpen}
        onClose={() => {
          setAnniversaryManagerOpen(false);
          setAnniversaryManageSpaceId(null);
        }}
        space={
          isAllSpaces
            ? (anniversaryManageSpaceId ? spacesById.get(anniversaryManageSpaceId) : null) || defaultWriteSpace
            : activeSpace
        }
        spaces={spaces}
        isAllSpaces={isAllSpaces}
        holidayPrefs={holidayPrefs}
        onChangeHolidayPrefs={handleChangeHolidayPrefs}
        onChanged={async () => {
          await loadEvents();
          onSpacesNeedRefresh();
        }}
      />

      {/* Floating Ghost Pill during Mobile/Touch Card Drag-and-Drop */}
      {cardDragState && (
        <div
          ref={ghostPillRef}
          style={{ left: 0, top: 0 }}
          className="fixed z-[70] pointer-events-none select-none w-max max-w-[min(220px,calc(100vw-24px))]"
        >
          <div className="px-3.5 py-2 rounded-2xl bg-charcoal-900/95 text-white shadow-2xl border border-white/20 flex items-center gap-2 text-xs font-bold whitespace-nowrap">
            <span
              className="w-2.5 h-2.5 rounded-full shrink-0"
              style={{ backgroundColor: cardDragState.event.color }}
            />
            <span className="truncate">{cardDragState.event.title}</span>
          </div>
        </div>
      )}

      {/* Floating [Move / Copy] Choice Popover anchored right above the dropped date cell */}
      {dropChoice && (
        <>
          <div
            onClick={() => setDropChoice(null)}
            className="fixed inset-0 z-[65] bg-transparent"
            aria-hidden="true"
          />
          <div
            style={{
              left: 0,
              top: 0,
              transform: `translate3d(calc(${dropChoice.x}px - 50%), calc(${dropChoice.y - 8}px - 100%), 0)`,
            }}
            className="fixed z-[70] bg-white rounded-2xl shadow-2xl border border-ivory-300 px-3 py-2.5 w-max min-w-[200px] max-w-[min(240px,calc(100vw-24px))]"
          >
            <div className="text-[11px] font-bold text-charcoal-500 text-center mb-2 truncate max-w-[210px]">
              {dropChoice.targetDate} · {dropChoice.event.title}
            </div>
            <div className="grid grid-cols-2 gap-1.5">
              <button
                type="button"
                onClick={() => {
                  const { event, targetDate } = dropChoice;
                  setDropChoice(null);
                  void executeMoveOrCopy('move', event, targetDate);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold whitespace-nowrap transition shadow-xs"
              >
                <Move className="w-3.5 h-3.5 shrink-0" />
                <span>{L('이동', '移動', 'Move')}</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  const { event, targetDate } = dropChoice;
                  setDropChoice(null);
                  void executeMoveOrCopy('copy', event, targetDate);
                }}
                className="inline-flex items-center justify-center gap-1.5 px-3 py-2 rounded-xl bg-sky-700 hover:bg-sky-800 text-white text-xs font-bold whitespace-nowrap transition shadow-xs"
              >
                <Copy className="w-3.5 h-3.5 shrink-0" />
                <span>{L('복사', 'コピー', 'Copy')}</span>
              </button>
            </div>
            {/* Downward pointer caret */}
            <div className="w-3 h-3 bg-white border-r border-b border-ivory-300 rotate-45 absolute left-1/2 -translate-x-1/2 -bottom-1.5" />
          </div>
        </>
      )}

      {/* Dedicated Read-Only Detail Modal for Auto-Synced Project Deadlines */}
      <ProjectDeadlineDetailModal
        isOpen={Boolean(projectSyncDetailTarget)}
        target={projectSyncDetailTarget}
        spacesById={spacesById}
        showSpaceBadge={isAllSpaces}
        realtimeTick={realtimeTick}
        onClose={() => setProjectSyncDetailTarget(null)}
        onJumpToMindmapProject={onJumpToMindmapProject}
        onMutated={() => {
          void loadEvents();
          onSpacesNeedRefresh();
        }}
      />

      {/* Pending & Overdue Todos Summary Modal */}
      <TodoSummaryModal
        isOpen={todoSummaryOpen}
        onClose={() => setTodoSummaryOpen(false)}
        events={events}
        currentUserId={user?.id}
        spacesById={spacesById}
        showSpaceBadge={isAllSpaces}
        onCompleteTodo={handleToggleTodoComplete}
        onSnoozeTodo={handleSnoozeTodo}
        onOpenEvent={(ev, occDate) => {
          const p = parseYmd(occDate);
          jumpToYearMonth(p.year, p.month - 1);
          setSelectedDate(occDate);
          setDetailEventSpaceId(ev.space_id);
          setDetailOccurrenceDate(occDate);
          setDetailEventId(ev.id);
        }}
      />

      {/* Event Detail + Chat Modal */}
      <EventDetailChatModal
        isOpen={Boolean(detailEventId && resolvedDetailEventSpace)}
        onClose={() => {
          setDetailEventId(null);
          setDetailEventSpaceId(null);
          setDetailOccurrenceDate(null);
          setAutoOpenSubEventAdd(false);
        }}
        space={resolvedDetailEventSpace}
        showSpaceBadge={isAllSpaces}
        eventId={detailEventId}
        occurrenceDate={detailOccurrenceDate}
        realtimeTick={realtimeTick}
        autoOpenSubEventAdd={autoOpenSubEventAdd}
        onConsumedAutoOpenSubEventAdd={() => setAutoOpenSubEventAdd(false)}
        onEdit={(ev) => {
          setEditingEvent(ev);
          setEditorInitialDate(ev.start_date);
          setEditorOpen(true);
        }}
        onStartMove={(ev) => setPendingAction({ type: 'move', event: ev })}
        onStartCopy={(ev) => setPendingAction({ type: 'copy', event: ev, selectedDates: [] })}
        onJumpToThought={onJumpToThought}
        onJumpToMindmapProject={onJumpToMindmapProject}
        onMutated={() => {
          void loadEvents();
          onSpacesNeedRefresh();
        }}
      />

      {/* Draggable Floating Action Button for Quick-Add Chat Composer (Mobile & Desktop) */}
      <DraggableFab
        visibleOnDesktop
        storageKey="mindsync-calendar-quick-fab-pos"
        dataTour="calendar-add-event-btn"
        tone="primary"
        label={L('빠른 일정 추가 (드래그로 위치 이동)', 'クイック予定追加（ドラッグで移動）', 'Quick Add Event (drag to move)')}
        onClick={() => setQuickComposerOpen(true)}
        hidden={
          quickComposerOpen ||
          mobileDaySheetOpen ||
          editorOpen ||
          Boolean(detailEventId) ||
          Boolean(detailAnniversary) ||
          anniversaryManagerOpen ||
          todoSummaryOpen ||
          Boolean(quickAddDate) ||
          Boolean(eventActionTarget) ||
          Boolean(pendingAction) ||
          Boolean(projectSyncDetailTarget)
        }
      />

      {/* Quick-Add Chat Overlay opened from Calendar Main Draggable FAB (Always targets Today by default) */}
      <QuickAddEventBar
        variant="overlay"
        isOpen={quickComposerOpen}
        onClose={() => setQuickComposerOpen(false)}
        baseDate={todayStr}
        viewYear={viewYear}
        viewMonth={viewMonth0 + 1}
        activeSpace={activeSpace}
        spaces={spaces}
        isAllSpaces={isAllSpaces}
        onSubmitQuickEvent={handleQuickCreateEvent}
        onOpenDetailModal={(ymd, prefill) => openNewEventForDate(ymd, prefill)}
      />

      {/* Floating Mobile Quick Close for Move/Copy if needed */}
      {pendingAction?.type === 'copy' ? (
        <div className="fixed bottom-16 lg:bottom-6 left-1/2 -translate-x-1/2 z-40 flex items-center gap-2 px-3 py-2 rounded-full bg-charcoal-900 text-white shadow-lg">
          <span className="text-xs font-bold whitespace-nowrap">
            {L(
              `${pendingAction.selectedDates.length}개 선택`,
              `${pendingAction.selectedDates.length} 件選択`,
              `${pendingAction.selectedDates.length} selected`
            )}
          </span>
          <button
            type="button"
            disabled={pendingAction.selectedDates.length === 0 || copyingMulti}
            onClick={() => void executeMultiCopy()}
            className="px-3 py-1.5 rounded-full bg-emerald-400 hover:bg-emerald-300 disabled:opacity-40 text-emerald-950 text-xs font-black transition whitespace-nowrap"
          >
            {copyingMulti ? L('복사 중…', 'コピー中…', 'Copying…') : L('복사하기', 'コピー', 'Copy')}
          </button>
          <button
            type="button"
            disabled={copyingMulti}
            onClick={() => setPendingAction(null)}
            className="w-7 h-7 rounded-full bg-white/20 hover:bg-white/30 disabled:opacity-40 flex items-center justify-center"
            title={L('취소', 'キャンセル', 'Cancel')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      ) : pendingAction ? (
        <button
          type="button"
          onClick={() => setPendingAction(null)}
          className="lg:hidden fixed bottom-16 right-4 z-40 w-10 h-10 rounded-full bg-charcoal-900 text-white shadow-lg flex items-center justify-center"
          title={L('취소', 'キャンセル', 'Cancel')}
        >
          <X className="w-5 h-5" />
        </button>
      ) : null}

      {/* Floating drag preview for Desktop Agenda Sidebar vertical reorder */}
      {sidebarReorderDrag.isDragging &&
        sidebarReorderDrag.floatingRect &&
        draggingSidebarInst &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              top: sidebarReorderDrag.floatingRect.top,
              left: sidebarReorderDrag.floatingRect.left,
              width: sidebarReorderDrag.floatingRect.width,
              zIndex: 9999,
            }}
            className="pointer-events-none p-3 rounded-xl border-2 border-forest-600 bg-white shadow-xl scale-[1.015] text-charcoal-900"
          >
            <div className="flex items-center gap-2.5">
              <span
                className="w-1.5 h-7 rounded-full shrink-0"
                style={{ backgroundColor: draggingSidebarInst.event.color }}
              />
              <div className="min-w-0 flex-1">
                <div className="text-xs sm:text-[13px] font-bold truncate text-charcoal-900">
                  {draggingSidebarInst.event.title}
                </div>
                <div className="text-[11px] text-charcoal-500">
                  {draggingSidebarInst.event.is_all_day
                    ? L('하루 종일', '終日', 'All Day')
                    : `${draggingSidebarInst.event.start_time || ''}${
                        draggingSidebarInst.event.end_time ? `~${draggingSidebarInst.event.end_time}` : ''
                      }`}
                </div>
              </div>
              <span className="p-1 rounded bg-forest-700 text-white shrink-0">
                <GripVertical className="w-3.5 h-3.5" />
              </span>
            </div>
          </div>,
          document.body
        )}
    </div>
  );
};
