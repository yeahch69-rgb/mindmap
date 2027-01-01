import crypto from 'node:crypto';
import {
  addDaysYmdCalendar,
  diffDaysYmdCalendar,
  epochMinutesToYmd,
  eventOccursOnDate,
  parseReminderTimeMinutes,
  ymdToEpochMinutes,
} from './sharedEventReminders.js';

export type TodoCompletionMode = 'SHARED' | 'INDIVIDUAL';
export type TodoSnoozePreset = '10m' | '30m' | '60m' | 'tomorrow_9am';

export const TODO_ALL_DAY_DEADLINE_TIME = '18:00';
export const TODO_ALL_DAY_DEADLINE_MIN = 18 * 60;
export const TODO_QUIET_START_MIN = 23 * 60; // 23:00 JST
export const TODO_QUIET_END_MIN = 8 * 60; // 08:00 JST
export const TODO_SINGLE_MAX_NAG_MINUTES = 7 * 1440; // 7 days
export const TODO_MAX_SNOOZE_MINUTES = 365 * 1440; // 1 year
export const TODO_NAG_MIN_INTERVAL = 1;
export const TODO_NAG_MAX_INTERVAL = 7 * 1440;

export interface TodoEventLike {
  id: number;
  space_id: number;
  title: string;
  start_date: string;
  end_date: string;
  start_time: string | null;
  end_time: string | null;
  is_all_day: number | boolean;
  recurrence_type: string | null;
  recurrence_until: string | null;
  is_todo?: number | boolean;
  todo_completion_mode?: string | null;
  todo_nag_interval_minutes?: number | null;
  todo_nag_ignore_quiet_hours?: number | boolean;
}

export interface ActiveOverdueOccurrence {
  occurrenceDate: string;
  deadlineDate: string;
  deadlineTime: string;
  deadlineEpochMin: number;
  overdueMinutes: number;
}

export function normalizeTodoCompletionMode(raw: unknown): TodoCompletionMode {
  return String(raw || '').toUpperCase() === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'SHARED';
}

export function normalizeTodoNagInterval(raw: unknown): number | null {
  if (raw === null || raw === undefined || raw === '' || raw === false) return null;
  const n = Math.round(Number(raw));
  if (!Number.isFinite(n) || n <= 0) return null;
  return Math.max(TODO_NAG_MIN_INTERVAL, Math.min(TODO_NAG_MAX_INTERVAL, n));
}

export function isInTodoQuietHours(nowMinOfDay: number): boolean {
  return nowMinOfDay >= TODO_QUIET_START_MIN || nowMinOfDay < TODO_QUIET_END_MIN;
}

export function parseJstDateTimeToEpochMin(raw: string | null | undefined): number | null {
  const s = String(raw || '').trim();
  const m = s.match(/^(\d{4}-\d{2}-\d{2})[ T](\d{1,2}:\d{2})/);
  if (!m) return null;
  const dateMin = ymdToEpochMinutes(m[1]);
  const timeMin = parseReminderTimeMinutes(m[2]);
  if (dateMin === null || timeMin === null) return null;
  return dateMin + timeMin;
}

export function epochMinToJstDateTimeShort(epochMin: number): string {
  const dayEpochMin = Math.floor(epochMin / 1440) * 1440;
  const minOfDay = ((epochMin % 1440) + 1440) % 1440;
  const ymd = epochMinutesToYmd(dayEpochMin);
  const hh = String(Math.floor(minOfDay / 60)).padStart(2, '0');
  const mm = String(minOfDay % 60).padStart(2, '0');
  return `${ymd} ${hh}:${mm}`;
}

export function computeSnoozeUntilJst(
  params: { preset?: string | null; minutes?: number | null; until?: string | null },
  nowEpochMin: number,
  todayJst: string
): string {
  const resolved = resolveSnoozeUntilJst(params, nowEpochMin, todayJst);
  if (resolved.ok) return resolved.snoozedUntil;
  return epochMinToJstDateTimeShort(nowEpochMin + 10);
}

export function resolveSnoozeUntilJst(
  params: { preset?: string | null; minutes?: number | null; until?: string | null },
  nowEpochMin: number,
  todayJst: string
): { ok: true; snoozedUntil: string } | { ok: false; error: string } {
  const rawUntil = String(params.until || '').trim();
  if (rawUntil) {
    const targetEpochMin = parseJstDateTimeToEpochMin(rawUntil);
    if (targetEpochMin === null) {
      return {
        ok: false,
        error: '미루기 날짜와 시간 형식이 올바르지 않습니다. (YYYY-MM-DD HH:mm)',
      };
    }
    if (targetEpochMin <= nowEpochMin) {
      return {
        ok: false,
        error: '현재 시각 이후의 날짜와 시간을 선택해주세요.',
      };
    }
    if (targetEpochMin > nowEpochMin + TODO_MAX_SNOOZE_MINUTES) {
      return {
        ok: false,
        error: '최대 1년 이내의 날짜와 시간만 지정할 수 있습니다.',
      };
    }
    return { ok: true, snoozedUntil: epochMinToJstDateTimeShort(targetEpochMin) };
  }

  const preset = String(params.preset || '').trim();
  if (preset === 'tomorrow_9am') {
    const tomorrow = addDaysYmdCalendar(todayJst, 1) || todayJst;
    return { ok: true, snoozedUntil: `${tomorrow} 09:00` };
  }
  if (preset === '10m') return { ok: true, snoozedUntil: epochMinToJstDateTimeShort(nowEpochMin + 10) };
  if (preset === '30m') return { ok: true, snoozedUntil: epochMinToJstDateTimeShort(nowEpochMin + 30) };
  if (preset === '60m') return { ok: true, snoozedUntil: epochMinToJstDateTimeShort(nowEpochMin + 60) };

  if (params.minutes !== undefined && params.minutes !== null && String(params.minutes).trim() !== '') {
    const customMin = Math.round(Number(params.minutes));
    if (!Number.isFinite(customMin) || customMin < 1) {
      return { ok: false, error: '1분 이상의 시간을 입력해주세요.' };
    }
    if (customMin > TODO_MAX_SNOOZE_MINUTES) {
      return { ok: false, error: '최대 1년 이내로 입력해주세요.' };
    }
    return { ok: true, snoozedUntil: epochMinToJstDateTimeShort(nowEpochMin + customMin) };
  }

  return { ok: true, snoozedUntil: epochMinToJstDateTimeShort(nowEpochMin + 10) };
}

export function computeOccurrenceDeadline(
  ev: Pick<TodoEventLike, 'start_date' | 'end_date' | 'start_time' | 'end_time' | 'is_all_day'>,
  occurrenceStartDate: string
): { deadlineDate: string; deadlineTime: string; deadlineEpochMin: number } | null {
  const baseStart = String(ev.start_date || '').slice(0, 10);
  const baseEnd = String(ev.end_date || baseStart).slice(0, 10);
  const spanDays = Math.max(0, diffDaysYmdCalendar(baseStart, baseEnd) ?? 0);
  const deadlineDate = addDaysYmdCalendar(occurrenceStartDate, spanDays);
  if (!deadlineDate) return null;
  const deadlineBaseMin = ymdToEpochMinutes(deadlineDate);
  if (deadlineBaseMin === null) return null;

  const isAllDay = Boolean(ev.is_all_day);
  const rawTime = isAllDay
    ? TODO_ALL_DAY_DEADLINE_TIME
    : ev.end_time || ev.start_time || TODO_ALL_DAY_DEADLINE_TIME;
  const timeMin = parseReminderTimeMinutes(rawTime) ?? TODO_ALL_DAY_DEADLINE_MIN;
  const hh = String(Math.floor(timeMin / 60)).padStart(2, '0');
  const mm = String(timeMin % 60).padStart(2, '0');

  return {
    deadlineDate,
    deadlineTime: `${hh}:${mm}`,
    deadlineEpochMin: deadlineBaseMin + timeMin,
  };
}

function getLastDayOfMonth(year: number, month1: number): number {
  return new Date(Date.UTC(year, month1, 0)).getUTCDate();
}

function formatYmdParts(year: number, month1: number, day: number): string {
  return `${year}-${String(month1).padStart(2, '0')}-${String(day).padStart(2, '0')}`;
}

export function findNextOccurrenceStartAfter(
  ev: Pick<TodoEventLike, 'start_date' | 'recurrence_type' | 'recurrence_until'>,
  occurrenceStartDate: string
): string | null {
  const rec = String(ev.recurrence_type || 'NONE');
  if (rec === 'NONE') return null;

  const start = String(ev.start_date || '').slice(0, 10);
  const until = ev.recurrence_until ? String(ev.recurrence_until).slice(0, 10) : '';
  const [sy, sm, sd] = start.split('-').map(Number);
  const [oy, om] = occurrenceStartDate.split('-').map(Number);
  if (!sy || !sm || !sd || !oy || !om) return null;

  let next: string | null = null;
  if (rec === 'DAILY') {
    next = addDaysYmdCalendar(occurrenceStartDate, 1);
  } else if (rec === 'WEEKLY') {
    next = addDaysYmdCalendar(occurrenceStartDate, 7);
  } else if (rec === 'MONTHLY') {
    const nextIdx = oy * 12 + (om - 1) + 1;
    const ny = Math.floor(nextIdx / 12);
    const nm = (nextIdx % 12) + 1;
    next = formatYmdParts(ny, nm, Math.min(sd, getLastDayOfMonth(ny, nm)));
  } else if (rec === 'YEARLY') {
    const ny = oy + 1;
    next = formatYmdParts(ny, sm, Math.min(sd, getLastDayOfMonth(ny, sm)));
  }

  if (!next) return null;
  if (until && next > until) return null;
  return next;
}

/**
 * Finds the most recent candidate occurrences on or before `todayJst` (ordered newest -> oldest)
 * for computing the currently active overdue occurrence of a todo event.
 */
function listRecentCandidateOccurrences(
  ev: Pick<TodoEventLike, 'start_date' | 'end_date' | 'recurrence_type' | 'recurrence_until'>,
  todayJst: string
): string[] {
  const start = String(ev.start_date || '').slice(0, 10);
  if (!start || start > todayJst) return [];

  const rec = String(ev.recurrence_type || 'NONE');
  if (rec === 'NONE') {
    return [start];
  }

  const until = ev.recurrence_until ? String(ev.recurrence_until).slice(0, 10) : '';
  const capDate = until && until < todayJst ? until : todayJst;
  if (capDate < start) return [];

  const spanDays = Math.max(0, diffDaysYmdCalendar(start, String(ev.end_date || start).slice(0, 10)) ?? 0);
  const out: string[] = [];

  if (rec === 'DAILY') {
    const steps = Math.min(14, spanDays + 8);
    for (let i = 0; i < steps; i++) {
      const cand = addDaysYmdCalendar(capDate, -i);
      if (!cand || cand < start) break;
      out.push(cand);
    }
    return out;
  }

  if (rec === 'WEEKLY') {
    const diff = diffDaysYmdCalendar(start, capDate) ?? 0;
    const weeks = Math.floor(diff / 7);
    const latest = addDaysYmdCalendar(start, weeks * 7);
    for (let i = 0; i < 3; i++) {
      const cand = latest ? addDaysYmdCalendar(latest, -i * 7) : null;
      if (!cand || cand < start) break;
      if (eventOccursOnDate(ev, cand)) out.push(cand);
    }
    return out;
  }

  const [sy, sm, sd] = start.split('-').map(Number);
  const [cy, cm] = capDate.split('-').map(Number);
  if (!sy || !sm || !sd || !cy || !cm) return [];

  if (rec === 'MONTHLY') {
    const capMonthIdx = cy * 12 + (cm - 1);
    for (let i = 0; i < 3; i++) {
      const idx = capMonthIdx - i;
      const y = Math.floor(idx / 12);
      const m = (idx % 12) + 1;
      const cand = formatYmdParts(y, m, Math.min(sd, getLastDayOfMonth(y, m)));
      if (cand >= start && cand <= capDate) {
        out.push(cand);
      }
    }
    return out;
  }

  if (rec === 'YEARLY') {
    for (let i = 0; i < 3; i++) {
      const y = cy - i;
      if (y < sy) break;
      const cand = formatYmdParts(y, sm, Math.min(sd, getLastDayOfMonth(y, sm)));
      if (cand >= start && cand <= capDate) {
        out.push(cand);
      }
    }
    return out;
  }

  return [];
}

/**
 * Returns the currently active overdue occurrence for nagging alarms, enforcing:
 * - Deadline = end_date + end_time (or 18:00 JST when is_all_day)
 * - Recurring events: auto-stops previous occurrence as soon as the next occurrence starts
 * - Single (or final) occurrence: auto-stops 7 days after deadline
 */
export function findActiveOverdueOccurrence(
  ev: TodoEventLike,
  nowEpochMin: number,
  todayJst: string,
  maxSnoozeEpochMin?: number | null
): ActiveOverdueOccurrence | null {
  const candidates = listRecentCandidateOccurrences(ev, todayJst);
  if (candidates.length === 0) return null;

  for (const occDate of candidates) {
    const deadline = computeOccurrenceDeadline(ev, occDate);
    if (!deadline) continue;
    if (nowEpochMin < deadline.deadlineEpochMin) {
      // This occurrence hasn't reached deadline yet; check previous occurrence (if any)
      continue;
    }

    const overdueMinutes = nowEpochMin - deadline.deadlineEpochMin;
    const effectiveMaxOverdue =
      maxSnoozeEpochMin != null && maxSnoozeEpochMin > deadline.deadlineEpochMin
        ? Math.max(TODO_SINGLE_MAX_NAG_MINUTES, maxSnoozeEpochMin - deadline.deadlineEpochMin + 1440)
        : TODO_SINGLE_MAX_NAG_MINUTES;
    if (overdueMinutes > effectiveMaxOverdue) {
      // Past 7-day auto-expiry limit (and past any explicit snooze)
      return null;
    }

    // For recurring events, stop nagging previous occurrence once next occurrence starts
    const nextOccStart = findNextOccurrenceStartAfter(ev, occDate);
    if (nextOccStart) {
      const nextBaseMin = ymdToEpochMinutes(nextOccStart);
      if (nextBaseMin !== null) {
        const nextStartTimeMin = ev.is_all_day
          ? 0
          : (parseReminderTimeMinutes(ev.start_time) ?? 0);
        if (nowEpochMin >= nextBaseMin + nextStartTimeMin) {
          return null;
        }
      }
    }

    return {
      occurrenceDate: occDate,
      deadlineDate: deadline.deadlineDate,
      deadlineTime: deadline.deadlineTime,
      deadlineEpochMin: deadline.deadlineEpochMin,
      overdueMinutes,
    };
  }

  return null;
}

export function formatOverdueDurationLocalized(overdueMinutes: number): {
  ko: string;
  ja: string;
  en: string;
} {
  const mins = Math.max(0, Math.floor(overdueMinutes));
  if (mins < 1) {
    return { ko: '마감 도달', ja: '期限到来', en: 'Due now' };
  }
  if (mins < 60) {
    return { ko: `${mins}분 경과`, ja: `${mins}分経過`, en: `${mins}m overdue` };
  }
  if (mins < 1440) {
    const h = Math.floor(mins / 60);
    const m = mins % 60;
    if (m === 0) {
      return { ko: `${h}시간 경과`, ja: `${h}時間経過`, en: `${h}h overdue` };
    }
    return { ko: `${h}시간 ${m}분 경과`, ja: `${h}時間${m}分経過`, en: `${h}h ${m}m overdue` };
  }
  const d = Math.floor(mins / 1440);
  const h = Math.floor((mins % 1440) / 60);
  if (h === 0) {
    return { ko: `${d}일 경과`, ja: `${d}日経過`, en: `${d}d overdue` };
  }
  return { ko: `${d}일 ${h}시간 경과`, ja: `${d}日${h}時間経過`, en: `${d}d ${h}h overdue` };
}

export interface TodoActionTokenPayload {
  uid: number;
  sid: number;
  eid: number;
  occ: string;
  exp: number;
}

export function signTodoActionToken(
  payload: Omit<TodoActionTokenPayload, 'exp'>,
  secret: string,
  ttlSeconds = 10 * 24 * 3600
): string {
  const full: TodoActionTokenPayload = {
    ...payload,
    exp: Math.floor(Date.now() / 1000) + ttlSeconds,
  };
  const encoded = Buffer.from(JSON.stringify(full), 'utf8').toString('base64url');
  const sig = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
  return `${encoded}.${sig}`;
}

export function verifyTodoActionToken(token: string, secret: string): TodoActionTokenPayload | null {
  try {
    const parts = String(token || '').split('.');
    if (parts.length !== 2) return null;
    const [encoded, sig] = parts;
    const expected = crypto.createHmac('sha256', secret).update(encoded).digest('base64url');
    const a = Buffer.from(sig);
    const b = Buffer.from(expected);
    if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return null;
    const parsed = JSON.parse(Buffer.from(encoded, 'base64url').toString('utf8')) as TodoActionTokenPayload;
    if (
      !Number.isInteger(parsed.uid) ||
      parsed.uid <= 0 ||
      !Number.isInteger(parsed.sid) ||
      parsed.sid <= 0 ||
      !Number.isInteger(parsed.eid) ||
      parsed.eid <= 0 ||
      !/^\d{4}-\d{2}-\d{2}$/.test(String(parsed.occ || '')) ||
      !Number.isFinite(parsed.exp) ||
      parsed.exp < Math.floor(Date.now() / 1000)
    ) {
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
}
