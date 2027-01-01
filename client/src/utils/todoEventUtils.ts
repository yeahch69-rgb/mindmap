import {
  CalendarEventItem,
  TodoChecklistCheckRecord,
  TodoChecklistItem,
  TodoCompletionRecord,
} from '../types/spaces';
import { addDaysYmd, diffDaysYmd, expandEventsForRange } from './calendarUtils';
import { getJstNowParts } from './dateTime';

export type LocalizeFn = (ko: string, ja: string, en: string) => string;

export const TODO_NAG_PRESET_MINUTES = [5, 10, 15, 30, 60, 180, 1440] as const;
export const TODO_ALL_DAY_DEADLINE_TIME = '18:00';
export const TODO_SINGLE_MAX_NAG_MINUTES = 7 * 1440;

function ymdToEpochMin(ymd: string): number {
  const [y, m, d] = String(ymd || '').slice(0, 10).split('-').map(Number);
  return Math.floor(Date.UTC(y || 2026, (m || 1) - 1, d || 1) / 60000);
}

function parseHHMMToMin(hhmm: string | null | undefined, fallbackMin = 18 * 60): number {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return fallbackMin;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return fallbackMin;
  }
  return h * 60 + min;
}

export function getNowJstContext(): {
  todayStr: string;
  nowTimeStr: string;
  nowDateTimeShort: string;
  nowEpochMin: number;
  nowMinOfDay: number;
} {
  const parts = getJstNowParts();
  const nowMinOfDay = parts.hours * 60 + parts.minutes;
  return {
    todayStr: parts.dateStr,
    nowTimeStr: parts.timeStr,
    nowDateTimeShort: `${parts.dateStr} ${parts.timeStr}`,
    nowEpochMin: ymdToEpochMin(parts.dateStr) + nowMinOfDay,
    nowMinOfDay,
  };
}

export function getTodoOccurrenceDeadline(
  ev: CalendarEventItem,
  occurrenceStartDate: string
): { deadlineDate: string; deadlineTime: string; deadlineEpochMin: number } {
  const spanDays = Math.max(0, diffDaysYmd(ev.start_date, ev.end_date));
  const deadlineDate = addDaysYmd(occurrenceStartDate, spanDays);
  const deadlineTime = ev.is_all_day
    ? TODO_ALL_DAY_DEADLINE_TIME
    : ev.end_time || ev.start_time || TODO_ALL_DAY_DEADLINE_TIME;
  const timeMin = parseHHMMToMin(deadlineTime, 18 * 60);
  const hh = String(Math.floor(timeMin / 60)).padStart(2, '0');
  const mm = String(timeMin % 60).padStart(2, '0');
  return {
    deadlineDate,
    deadlineTime: `${hh}:${mm}`,
    deadlineEpochMin: ymdToEpochMin(deadlineDate) + timeMin,
  };
}

export interface TodoOccurrenceState {
  occurrenceDate: string;
  deadlineDate: string;
  deadlineTime: string;
  deadlineEpochMin: number;
  isDone: boolean;
  isDoneByMe: boolean;
  completions: TodoCompletionRecord[];
  mySnoozeUntil: string | null;
  isSnoozed: boolean;
  isOverdue: boolean;
  overdueMinutes: number;
}

export function getTodoOccurrenceState(
  ev: CalendarEventItem,
  occurrenceStartDate: string,
  currentUserId?: number | null,
  nowCtx?: ReturnType<typeof getNowJstContext>
): TodoOccurrenceState {
  const now = nowCtx ?? getNowJstContext();
  const occDate = String(occurrenceStartDate || ev.start_date || '').slice(0, 10);
  const { deadlineDate, deadlineTime, deadlineEpochMin } = getTodoOccurrenceDeadline(ev, occDate);

  const completions = (ev.todo_completions || []).filter((c) => c.occurrence_date === occDate);
  const mode = ev.todo_completion_mode === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'SHARED';
  const isDoneByMe = Boolean(currentUserId && completions.some((c) => c.user_id === currentUserId));
  const isDone = mode === 'SHARED' ? completions.length > 0 : isDoneByMe;

  const mySnooze = (ev.todo_my_snoozes || []).find((s) => s.occurrence_date === occDate);
  const mySnoozeUntil = mySnooze?.snoozed_until || null;
  const isSnoozed = Boolean(!isDone && mySnoozeUntil && now.nowDateTimeShort < mySnoozeUntil);

  const overdueMinutes = Math.max(0, now.nowEpochMin - deadlineEpochMin);
  const isOverdue = !isDone && now.nowEpochMin >= deadlineEpochMin;

  return {
    occurrenceDate: occDate,
    deadlineDate,
    deadlineTime,
    deadlineEpochMin,
    isDone,
    isDoneByMe,
    completions,
    mySnoozeUntil,
    isSnoozed,
    isOverdue,
    overdueMinutes,
  };
}

export interface PendingTodoSummaryItem {
  key: string;
  event: CalendarEventItem;
  occurrenceDate: string;
  state: TodoOccurrenceState;
  bucket: 'overdue' | 'today' | 'upcoming';
}

/**
 * Builds deduplicated pending todo items across all events in view:
 * - Overdue incomplete occurrences (single events up to 30 days back; recurring events' latest active overdue occurrence)
 * - Today's incomplete occurrences (not yet overdue)
 * - Upcoming incomplete occurrences within the next 30 days
 */
export function buildPendingTodoSummary(
  events: CalendarEventItem[],
  currentUserId?: number | null
): {
  overdue: PendingTodoSummaryItem[];
  today: PendingTodoSummaryItem[];
  upcoming: PendingTodoSummaryItem[];
  totalPendingCount: number;
} {
  const now = getNowJstContext();
  const todoEvents = events.filter((e) => Boolean(e.is_todo) && e.event_status === 'CONFIRMED');
  if (todoEvents.length === 0) {
    return { overdue: [], today: [], upcoming: [], totalPendingCount: 0 };
  }

  const rangeStart = addDaysYmd(now.todayStr, -30);
  const rangeEnd = addDaysYmd(now.todayStr, 30);
  const instances = expandEventsForRange(todoEvents, rangeStart, rangeEnd);

  const overdueMap = new Map<string, PendingTodoSummaryItem>();
  const todayList: PendingTodoSummaryItem[] = [];
  const upcomingList: PendingTodoSummaryItem[] = [];

  // Group recurring overdue candidates so only the latest active overdue occurrence per recurring event shows
  const latestOverdueByRecurringEvent = new Map<number, PendingTodoSummaryItem>();

  for (const inst of instances) {
    const ev = inst.event;
    const state = getTodoOccurrenceState(ev, inst.startDate, currentUserId, now);
    if (state.isDone) continue;

    if (state.isOverdue) {
      if (ev.recurrence_type === 'NONE') {
        overdueMap.set(inst.instanceKey, {
          key: inst.instanceKey,
          event: ev,
          occurrenceDate: inst.startDate,
          state,
          bucket: 'overdue',
        });
      } else {
        // Keep the latest overdue occurrence whose next occurrence hasn't started yet
        const prev = latestOverdueByRecurringEvent.get(ev.id);
        if (!prev || inst.startDate > prev.occurrenceDate) {
          latestOverdueByRecurringEvent.set(ev.id, {
            key: inst.instanceKey,
            event: ev,
            occurrenceDate: inst.startDate,
            state,
            bucket: 'overdue',
          });
        }
      }
      continue;
    }

    if (state.deadlineDate === now.todayStr) {
      todayList.push({
        key: inst.instanceKey,
        event: ev,
        occurrenceDate: inst.startDate,
        state,
        bucket: 'today',
      });
    } else if (state.deadlineDate > now.todayStr && state.deadlineDate <= rangeEnd) {
      // For recurring events, only show the earliest upcoming occurrence so daily todos don't flood the panel
      if (ev.recurrence_type !== 'NONE') {
        const alreadyHasUpcoming =
          todayList.some((x) => x.event.id === ev.id) ||
          upcomingList.some((x) => x.event.id === ev.id);
        if (alreadyHasUpcoming) continue;
      }
      upcomingList.push({
        key: inst.instanceKey,
        event: ev,
        occurrenceDate: inst.startDate,
        state,
        bucket: 'upcoming',
      });
    }
  }

  for (const item of latestOverdueByRecurringEvent.values()) {
    // Only include recurring overdue if within 7-day window and no newer occurrence has already started
    const hasNewerStarted = instances.some((other) => {
      if (other.event.id !== item.event.id || other.startDate <= item.occurrenceDate) return false;
      const startMin =
        ymdToEpochMin(other.startDate) +
        (other.event.is_all_day ? 0 : parseHHMMToMin(other.event.start_time, 0));
      return now.nowEpochMin >= startMin;
    });
    if (!hasNewerStarted && item.state.overdueMinutes <= TODO_SINGLE_MAX_NAG_MINUTES) {
      overdueMap.set(item.key, item);
    }
  }

  const overdue = Array.from(overdueMap.values()).sort(
    (a, b) => b.state.overdueMinutes - a.state.overdueMinutes || a.event.id - b.event.id
  );
  todayList.sort((a, b) => a.state.deadlineEpochMin - b.state.deadlineEpochMin || a.event.id - b.event.id);
  upcomingList.sort((a, b) => a.state.deadlineEpochMin - b.state.deadlineEpochMin || a.event.id - b.event.id);

  return {
    overdue,
    today: todayList,
    upcoming: upcomingList,
    totalPendingCount: overdue.length + todayList.length + upcomingList.length,
  };
}

export function formatTodoNagIntervalLabel(minutes: number | null | undefined, L: LocalizeFn): string {
  if (!minutes || minutes <= 0) {
    return L('재촉 끄기', 'リマインドOFF', 'Nag off');
  }
  if (minutes === 1440) {
    return L('매일 재촉', '毎日リマインド', 'Daily nag');
  }
  if (minutes % 1440 === 0) {
    const d = minutes / 1440;
    return L(`${d}일마다 재촉`, `${d}日ごと`, `Every ${d}d`);
  }
  if (minutes % 60 === 0) {
    const h = minutes / 60;
    return L(`${h}시간마다 재촉`, `${h}時間ごと`, `Every ${h}h`);
  }
  if (minutes > 60) {
    const h = Math.floor(minutes / 60);
    const m = minutes % 60;
    return L(`${h}시간 ${m}분마다`, `${h}時間${m}分ごと`, `Every ${h}h ${m}m`);
  }
  return L(`${minutes}분마다 재촉`, `${minutes}分ごと`, `Every ${minutes}m`);
}

export function formatTodoOverdueLabel(overdueMinutes: number, L: LocalizeFn): string {
  const mins = Math.max(0, Math.floor(overdueMinutes));
  if (mins < 1) return L('마감 도달', '期限到来', 'Due now');
  if (mins < 60) return L(`${mins}분 경과`, `${mins}分超過`, `${mins}m overdue`);
  if (mins < 1440) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    return m === 0
      ? L(`${h}시간 경과`, `${h}時間超過`, `${h}h overdue`)
      : L(`${h}시간 ${m}분 경과`, `${h}時間${m}分超過`, `${h}h ${m}m overdue`);
  }
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  return h === 0
    ? L(`${d}일 경과`, `${d}日超過`, `${d}d overdue`)
    : L(`${d}일 ${h}시간 경과`, `${d}日${h}時間超過`, `${d}d ${h}h overdue`);
}

export function formatSnoozeUntilShort(snoozedUntil: string | null | undefined): string {
  if (!snoozedUntil) return '';
  const m = String(snoozedUntil).match(/^(\d{4})-(\d{2})-(\d{2}) (\d{2}:\d{2})/);
  if (!m) return snoozedUntil;
  const currentYear = getJstNowParts().dateStr.slice(0, 4);
  if (m[1] !== currentYear) {
    return `${m[1]}/${Number(m[2])}/${Number(m[3])} ${m[4]}`;
  }
  return `${Number(m[2])}/${Number(m[3])} ${m[4]}`;
}

export interface TodoChecklistResolvedEntry {
  item: TodoChecklistItem;
  checked: boolean;
  checkedByUserId: number | null;
  checkedByName: string;
  checkedAt: string | null;
}

export interface TodoChecklistOccurrenceProgress {
  occurrenceDate: string;
  totalCount: number;
  checkedCount: number;
  isAllChecked: boolean;
  uncheckedItems: TodoChecklistResolvedEntry[];
  checkedItems: TodoChecklistResolvedEntry[];
  orderedItems: TodoChecklistResolvedEntry[];
}

export function getTodoChecklistOccurrenceProgress(
  ev: CalendarEventItem,
  occurrenceStartDate: string,
  currentUserId?: number | null
): TodoChecklistOccurrenceProgress {
  const occDate = String(occurrenceStartDate || ev.start_date || '').slice(0, 10);
  const rawItems = [...(ev.todo_checklist_items || [])].sort(
    (a, b) => a.sort_order - b.sort_order || a.id - b.id
  );
  const mode = ev.todo_completion_mode === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'SHARED';
  const occChecks = (ev.todo_checklist_checks || []).filter((c) => c.occurrence_date === occDate);

  const checkByItemId = new Map<number, TodoChecklistCheckRecord>();
  for (const c of occChecks) {
    if (mode === 'INDIVIDUAL') {
      if (currentUserId && c.user_id === currentUserId) {
        checkByItemId.set(c.item_id, c);
      }
    } else {
      // In SHARED mode, keep the latest check record for display
      checkByItemId.set(c.item_id, c);
    }
  }

  const uncheckedItems: TodoChecklistResolvedEntry[] = [];
  const checkedItems: TodoChecklistResolvedEntry[] = [];

  for (const item of rawItems) {
    const rec = checkByItemId.get(item.id);
    const entry: TodoChecklistResolvedEntry = {
      item,
      checked: Boolean(rec),
      checkedByUserId: rec ? rec.user_id : null,
      checkedByName: rec ? rec.user_name : '',
      checkedAt: rec ? rec.checked_at : null,
    };
    if (entry.checked) {
      checkedItems.push(entry);
    } else {
      uncheckedItems.push(entry);
    }
  }

  const totalCount = rawItems.length;
  const checkedCount = checkedItems.length;
  return {
    occurrenceDate: occDate,
    totalCount,
    checkedCount,
    isAllChecked: totalCount > 0 && checkedCount >= totalCount,
    uncheckedItems,
    checkedItems,
    orderedItems: [...uncheckedItems, ...checkedItems],
  };
}

export function applyOptimisticTodoChecklistToggle(
  ev: CalendarEventItem,
  itemId: number,
  occurrenceStartDate: string,
  checked: boolean,
  currentUserId?: number | null,
  currentUserName = ''
): CalendarEventItem {
  const occDate = String(occurrenceStartDate || ev.start_date || '').slice(0, 10);
  const mode = ev.todo_completion_mode === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'SHARED';
  const uid = currentUserId || 0;

  const prevChecks = ev.todo_checklist_checks || [];
  let nextChecks: TodoChecklistCheckRecord[];
  if (checked) {
    const filtered =
      mode === 'SHARED'
        ? prevChecks.filter((c) => !(c.item_id === itemId && c.occurrence_date === occDate))
        : prevChecks.filter(
            (c) => !(c.item_id === itemId && c.occurrence_date === occDate && c.user_id === uid)
          );
    nextChecks = [
      ...filtered,
      {
        item_id: itemId,
        occurrence_date: occDate,
        user_id: uid,
        user_name: currentUserName,
        checked_at: '',
      },
    ];
  } else {
    nextChecks =
      mode === 'SHARED'
        ? prevChecks.filter((c) => !(c.item_id === itemId && c.occurrence_date === occDate))
        : prevChecks.filter(
            (c) => !(c.item_id === itemId && c.occurrence_date === occDate && c.user_id === uid)
          );
  }

  const nextEv: CalendarEventItem = {
    ...ev,
    todo_checklist_checks: nextChecks,
  };
  const prog = getTodoChecklistOccurrenceProgress(nextEv, occDate, currentUserId);
  const prevComps = ev.todo_completions || [];

  if (checked && prog.isAllChecked) {
    const alreadyDone =
      mode === 'SHARED'
        ? prevComps.some((c) => c.occurrence_date === occDate)
        : prevComps.some((c) => c.occurrence_date === occDate && c.user_id === uid);
    if (!alreadyDone) {
      nextEv.todo_completions = [
        ...prevComps,
        {
          occurrence_date: occDate,
          user_id: uid,
          user_name: currentUserName,
          completed_at: '',
        },
      ];
    }
  } else if (!checked && prog.totalCount > 0 && !prog.isAllChecked) {
    nextEv.todo_completions =
      mode === 'SHARED'
        ? prevComps.filter((c) => c.occurrence_date !== occDate)
        : prevComps.filter((c) => !(c.occurrence_date === occDate && c.user_id === uid));
  }

  return nextEv;
}

