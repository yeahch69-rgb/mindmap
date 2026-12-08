export type SharedEventReminder =
  | { type: 'RELATIVE'; minutes: number }
  | { type: 'OFFSET_TIME'; daysBefore: number; time: string }
  | { type: 'ABSOLUTE'; date: string; time: string };

export interface RecurrenceRuleLike {
  start_date?: string | null;
  recurrence_type?: string | null;
  recurrence_until?: string | null;
}

export type DueSharedReminder =
  | {
      kind: 'RELATIVE';
      reminder: { type: 'RELATIVE'; minutes: number };
      occurrenceDate: string;
      dedupSuffix: string;
      tagSuffix: string;
    }
  | {
      kind: 'OFFSET_TIME';
      reminder: { type: 'OFFSET_TIME'; daysBefore: number; time: string };
      occurrenceDate: string;
      dedupSuffix: string;
      tagSuffix: string;
    }
  | {
      kind: 'ABSOLUTE';
      reminder: { type: 'ABSOLUTE'; date: string; time: string };
      occurrenceDate: string;
      dedupSuffix: string;
      tagSuffix: string;
    };

const YMD_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HM_RE = /^(\d{1,2}):(\d{2})$/;
const MAX_RELATIVE_MINUTES = 365 * 24 * 60; // 365 days
const MAX_OFFSET_DAYS = 365;
const MAX_REMINDERS_PER_EVENT = 20;

function normalizeTimeHHMM(raw: unknown): string | null {
  const m = String(raw || '').trim().match(HM_RE);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return `${String(h).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
}

export function parseReminderTimeMinutes(hhmm: string | null | undefined): number | null {
  const m = String(hhmm || '').trim().match(HM_RE);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (!Number.isInteger(h) || !Number.isInteger(min) || h < 0 || h > 23 || min < 0 || min > 59) {
    return null;
  }
  return h * 60 + min;
}

export function ymdToEpochMinutes(ymd: string): number | null {
  const m = String(ymd || '').trim().match(YMD_RE);
  if (!m) return null;
  return Math.floor(Date.UTC(Number(m[1]), Number(m[2]) - 1, Number(m[3])) / 60000);
}

export function epochMinutesToYmd(epochMin: number): string {
  const d = new Date(epochMin * 60000);
  const y = d.getUTCFullYear();
  const m = String(d.getUTCMonth() + 1).padStart(2, '0');
  const day = String(d.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function addDaysYmdCalendar(ymd: string, deltaDays: number): string | null {
  const baseMin = ymdToEpochMinutes(ymd);
  if (baseMin === null) return null;
  return epochMinutesToYmd(baseMin + deltaDays * 1440);
}

export function diffDaysYmdCalendar(fromYmd: string, toYmd: string): number | null {
  const a = ymdToEpochMinutes(fromYmd);
  const b = ymdToEpochMinutes(toYmd);
  if (a === null || b === null) return null;
  return Math.round((b - a) / 1440);
}

export function eventOccursOnDate(ev: RecurrenceRuleLike, targetYmd: string): boolean {
  const start = String(ev.start_date || '').slice(0, 10);
  if (!start || targetYmd < start) return false;
  const rec = String(ev.recurrence_type || 'NONE');
  const until = ev.recurrence_until ? String(ev.recurrence_until).slice(0, 10) : '';
  if (rec === 'NONE') {
    return targetYmd === start;
  }
  if (until && targetYmd > until) return false;
  const [sy, sm, sd] = start.split('-').map(Number);
  const [ty, tm, td] = targetYmd.split('-').map(Number);
  if (!sy || !sm || !sd || !ty || !tm || !td) return false;
  if (rec === 'DAILY') return true;
  if (rec === 'WEEKLY') {
    const sDow = new Date(Date.UTC(sy, sm - 1, sd)).getUTCDay();
    const tDow = new Date(Date.UTC(ty, tm - 1, td)).getUTCDay();
    return sDow === tDow;
  }
  if (rec === 'MONTHLY') {
    const lastDay = new Date(Date.UTC(ty, tm, 0)).getUTCDate();
    return td === Math.min(sd, lastDay);
  }
  if (rec === 'YEARLY') {
    const lastDay = new Date(Date.UTC(ty, sm, 0)).getUTCDate();
    return tm === sm && td === Math.min(sd, lastDay);
  }
  return false;
}

function reminderSortRank(r: SharedEventReminder): number {
  if (r.type === 'RELATIVE') return 0;
  if (r.type === 'OFFSET_TIME') return 1;
  return 2;
}

export function sanitizeSharedEventReminders(raw: unknown): SharedEventReminder[] {
  let list: unknown = raw;
  if (typeof raw === 'string') {
    try {
      list = JSON.parse(raw);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(list)) return [];

  const seen = new Set<string>();
  const out: SharedEventReminder[] = [];

  for (const item of list) {
    if (!item || typeof item !== 'object') continue;
    const rec = item as Record<string, unknown>;
    const kind = String(rec.type || '').toUpperCase();

    if (kind === 'RELATIVE') {
      const mins = Number(rec.minutes);
      if (Number.isInteger(mins) && mins >= 0 && mins <= MAX_RELATIVE_MINUTES) {
        const key = `R:${mins}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ type: 'RELATIVE', minutes: mins });
        }
      }
    } else if (kind === 'OFFSET_TIME') {
      const rawDays = rec.daysBefore !== undefined ? rec.daysBefore : rec.days_before;
      const daysBefore = Number(rawDays);
      const time = normalizeTimeHHMM(rec.time);
      if (Number.isInteger(daysBefore) && daysBefore >= 0 && daysBefore <= MAX_OFFSET_DAYS && time) {
        const key = `O:${daysBefore}T${time}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ type: 'OFFSET_TIME', daysBefore, time });
        }
      }
    } else if (kind === 'ABSOLUTE') {
      const date = String(rec.date || '').trim();
      const time = normalizeTimeHHMM(rec.time);
      if (YMD_RE.test(date) && time) {
        const key = `A:${date}T${time}`;
        if (!seen.has(key)) {
          seen.add(key);
          out.push({ type: 'ABSOLUTE', date, time });
        }
      }
    }
  }

  out.sort((a, b) => {
    const rankDiff = reminderSortRank(a) - reminderSortRank(b);
    if (rankDiff !== 0) return rankDiff;
    if (a.type === 'RELATIVE' && b.type === 'RELATIVE') return a.minutes - b.minutes;
    if (a.type === 'OFFSET_TIME' && b.type === 'OFFSET_TIME') {
      if (a.daysBefore !== b.daysBefore) return a.daysBefore - b.daysBefore;
      return a.time.localeCompare(b.time);
    }
    if (a.type === 'ABSOLUTE' && b.type === 'ABSOLUTE') {
      return `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`);
    }
    return 0;
  });

  return out.slice(0, MAX_REMINDERS_PER_EVENT);
}

/**
 * Resolves stored event reminders with full backward compatibility for legacy `reminder_minutes`.
 */
export function resolveStoredEventReminders(
  remindersJson: unknown,
  legacyReminderMinutes: unknown
): SharedEventReminder[] {
  const hasExplicitJson =
    typeof remindersJson === 'string' && remindersJson.trim() !== '';
  if (hasExplicitJson) {
    const parsed = sanitizeSharedEventReminders(remindersJson);
    if (parsed.length > 0) return parsed;
    if (
      legacyReminderMinutes !== null &&
      legacyReminderMinutes !== undefined &&
      legacyReminderMinutes !== ''
    ) {
      const legacyNum = Number(legacyReminderMinutes);
      if (Number.isInteger(legacyNum) && legacyNum >= 0 && legacyNum <= MAX_RELATIVE_MINUTES) {
        return [{ type: 'RELATIVE', minutes: legacyNum }];
      }
    }
    return [];
  }

  if (
    legacyReminderMinutes !== null &&
    legacyReminderMinutes !== undefined &&
    legacyReminderMinutes !== ''
  ) {
    const legacyNum = Number(legacyReminderMinutes);
    if (Number.isInteger(legacyNum) && legacyNum >= 0 && legacyNum <= MAX_RELATIVE_MINUTES) {
      return [{ type: 'RELATIVE', minutes: legacyNum }];
    }
  }
  return [];
}

/**
 * Extracts normalized `reminders` and backward-compatible `reminder_minutes` from an incoming API body.
 */
export function parseIncomingEventReminders(
  body: Record<string, unknown> | null | undefined,
  fallback?: { reminders_json?: unknown; reminder_minutes?: unknown }
): { reminders: SharedEventReminder[]; remindersJson: string; legacyMinutes: number | null } {
  const hasRemindersField = body !== null && body !== undefined && body.reminders !== undefined;
  const hasLegacyField = body !== null && body !== undefined && body.reminder_minutes !== undefined;

  let reminders: SharedEventReminder[];
  if (hasRemindersField) {
    reminders = sanitizeSharedEventReminders(body?.reminders);
  } else if (hasLegacyField) {
    const rawMin = body?.reminder_minutes;
    if (rawMin === null || rawMin === '') {
      reminders = [];
    } else {
      const n = Number(rawMin);
      reminders =
        Number.isInteger(n) && n >= 0 && n <= MAX_RELATIVE_MINUTES
          ? [{ type: 'RELATIVE', minutes: n }]
          : [];
    }
  } else if (fallback) {
    reminders = resolveStoredEventReminders(fallback.reminders_json, fallback.reminder_minutes);
  } else {
    reminders = [];
  }

  const firstRel = reminders.find((r): r is { type: 'RELATIVE'; minutes: number } => r.type === 'RELATIVE');
  return {
    reminders,
    remindersJson: JSON.stringify(reminders),
    legacyMinutes: firstRel ? firstRel.minutes : null,
  };
}

export function formatRelativeReminderLocalized(remMin: number): {
  ko: string;
  ja: string;
  en: string;
} {
  if (remMin === 0) {
    return { ko: '지금 시작', ja: 'まもなく開始', en: 'Starting now' };
  }
  if (remMin % (7 * 1440) === 0) {
    const w = remMin / (7 * 1440);
    return { ko: `${w}주 전`, ja: `${w}週間前`, en: `${w}w before` };
  }
  if (remMin % 1440 === 0) {
    const d = remMin / 1440;
    return {
      ko: d === 1 ? '하루 전' : `${d}일 전`,
      ja: `${d}日前`,
      en: d === 1 ? '1 day before' : `${d}d before`,
    };
  }
  if (remMin % 60 === 0) {
    const h = remMin / 60;
    return { ko: `${h}시간 전`, ja: `${h}時間前`, en: `${h}h before` };
  }
  if (remMin > 60) {
    const h = Math.floor(remMin / 60);
    const m = remMin % 60;
    return { ko: `${h}시간 ${m}분 전`, ja: `${h}時間${m}分前`, en: `${h}h ${m}m before` };
  }
  return { ko: `${remMin}분 전`, ja: `${remMin}分前`, en: `${remMin}m before` };
}

export function formatOffsetTimeReminderLocalized(
  daysBefore: number,
  time: string
): { ko: string; ja: string; en: string } {
  if (daysBefore === 0) {
    return {
      ko: `당일 ${time}`,
      ja: `当日 ${time}`,
      en: `Same day ${time}`,
    };
  }
  if (daysBefore === 1) {
    return {
      ko: `하루 전 ${time}`,
      ja: `1日前 ${time}`,
      en: `1 day before ${time}`,
    };
  }
  if (daysBefore % 7 === 0) {
    const w = daysBefore / 7;
    return {
      ko: `${w}주 전 ${time}`,
      ja: `${w}週間前 ${time}`,
      en: `${w}w before ${time}`,
    };
  }
  return {
    ko: `${daysBefore}일 전 ${time}`,
    ja: `${daysBefore}日前 ${time}`,
    en: `${daysBefore}d before ${time}`,
  };
}

/**
 * Computes all due reminders for a main calendar event at `nowEpochMin` (JST epoch minutes),
 * supporting `RELATIVE`, `OFFSET_TIME` (per-occurrence day offset + fixed JST time), and `ABSOLUTE` (one-time).
 */
export function findDueEventReminders(params: {
  event: RecurrenceRuleLike;
  reminders: SharedEventReminder[];
  eventTimeMin: number;
  nowEpochMin: number;
  catchUpWindowMin?: number;
}): DueSharedReminder[] {
  const { event, reminders, eventTimeMin, nowEpochMin, catchUpWindowMin = 5 } = params;
  const due: DueSharedReminder[] = [];
  const masterStartDate = String(event.start_date || '').slice(0, 10);

  for (const rem of reminders) {
    if (rem.type === 'ABSOLUTE') {
      const absDateMin = ymdToEpochMinutes(rem.date);
      const absTimeMin = parseReminderTimeMinutes(rem.time);
      if (absDateMin === null || absTimeMin === null) continue;
      const triggerEpochMin = absDateMin + absTimeMin;
      const elapsed = nowEpochMin - triggerEpochMin;
      if (elapsed >= 0 && elapsed <= catchUpWindowMin) {
        due.push({
          kind: 'ABSOLUTE',
          reminder: rem,
          occurrenceDate: masterStartDate,
          dedupSuffix: `abs:${rem.date}T${rem.time}`,
          tagSuffix: `abs-${rem.date}-${rem.time.replace(':', '')}`,
        });
      }
      continue;
    }

    if (rem.type === 'OFFSET_TIME') {
      const remTimeMin = parseReminderTimeMinutes(rem.time);
      if (remTimeMin === null) continue;
      const candidateTriggerDates = Array.from(
        new Set([
          epochMinutesToYmd(nowEpochMin - catchUpWindowMin),
          epochMinutesToYmd(nowEpochMin),
        ])
      );
      for (const triggerDate of candidateTriggerDates) {
        const triggerDateBaseMin = ymdToEpochMinutes(triggerDate);
        if (triggerDateBaseMin === null) continue;
        const occDate = addDaysYmdCalendar(triggerDate, rem.daysBefore);
        if (!occDate || !eventOccursOnDate(event, occDate)) continue;
        const triggerEpochMin = triggerDateBaseMin + remTimeMin;
        const elapsed = nowEpochMin - triggerEpochMin;
        if (elapsed >= 0 && elapsed <= catchUpWindowMin) {
          due.push({
            kind: 'OFFSET_TIME',
            reminder: rem,
            occurrenceDate: occDate,
            dedupSuffix: `ot:${occDate}:${rem.daysBefore}:${rem.time}`,
            tagSuffix: `ot-${occDate}-${rem.daysBefore}-${rem.time.replace(':', '')}`,
          });
        }
      }
      continue;
    }

    // RELATIVE reminder: O(1) candidate occurrence dates for any offset (0m ~ 365d)
    const remMin = rem.minutes;
    const candidateDates = Array.from(
      new Set([
        epochMinutesToYmd(nowEpochMin + remMin - catchUpWindowMin),
        epochMinutesToYmd(nowEpochMin + remMin),
      ])
    );

    for (const occDate of candidateDates) {
      if (!eventOccursOnDate(event, occDate)) continue;
      const occDateBaseMin = ymdToEpochMinutes(occDate);
      if (occDateBaseMin === null) continue;
      const triggerEpochMin = occDateBaseMin + eventTimeMin - remMin;
      const elapsed = nowEpochMin - triggerEpochMin;
      if (elapsed >= 0 && elapsed <= catchUpWindowMin) {
        due.push({
          kind: 'RELATIVE',
          reminder: rem,
          occurrenceDate: occDate,
          dedupSuffix: `${occDate}:${remMin}`,
          tagSuffix: `${occDate}-${remMin}`,
        });
      }
    }
  }

  return due;
}

/**
 * Computes all due reminders for a sub-event at `nowEpochMin` (JST epoch minutes),
 * inheriting the parent event's recurrence rule while preserving the sub-event's day offset
 * from the parent's `start_date`.
 */
export function findDueSubEventReminders(params: {
  parentEvent: RecurrenceRuleLike;
  subDate: string;
  reminders: SharedEventReminder[];
  subTimeMin: number;
  nowEpochMin: number;
  catchUpWindowMin?: number;
}): DueSharedReminder[] {
  const { parentEvent, subDate, reminders, subTimeMin, nowEpochMin, catchUpWindowMin = 5 } = params;
  const due: DueSharedReminder[] = [];
  const normalizedSubDate = String(subDate || '').slice(0, 10);
  const parentStartDate = String(parentEvent.start_date || '').slice(0, 10);
  const subDayOffset =
    parentStartDate && normalizedSubDate
      ? (diffDaysYmdCalendar(parentStartDate, normalizedSubDate) ?? 0)
      : 0;
  const isParentRecurring =
    Boolean(parentEvent.recurrence_type) && parentEvent.recurrence_type !== 'NONE';

  const subOccursOnDate = (candidateSubYmd: string): boolean => {
    if (!isParentRecurring) {
      return candidateSubYmd === normalizedSubDate;
    }
    const correspondingParentOcc = addDaysYmdCalendar(candidateSubYmd, -subDayOffset);
    if (!correspondingParentOcc) return false;
    return eventOccursOnDate(parentEvent, correspondingParentOcc);
  };

  for (const rem of reminders) {
    if (rem.type === 'ABSOLUTE') {
      const absDateMin = ymdToEpochMinutes(rem.date);
      const absTimeMin = parseReminderTimeMinutes(rem.time);
      if (absDateMin === null || absTimeMin === null) continue;
      const triggerEpochMin = absDateMin + absTimeMin;
      const elapsed = nowEpochMin - triggerEpochMin;
      if (elapsed >= 0 && elapsed <= catchUpWindowMin) {
        due.push({
          kind: 'ABSOLUTE',
          reminder: rem,
          occurrenceDate: normalizedSubDate,
          dedupSuffix: `abs:${rem.date}T${rem.time}`,
          tagSuffix: `abs-${rem.date}-${rem.time.replace(':', '')}`,
        });
      }
      continue;
    }

    if (rem.type === 'OFFSET_TIME') {
      const remTimeMin = parseReminderTimeMinutes(rem.time);
      if (remTimeMin === null) continue;
      const candidateTriggerDates = Array.from(
        new Set([
          epochMinutesToYmd(nowEpochMin - catchUpWindowMin),
          epochMinutesToYmd(nowEpochMin),
        ])
      );
      for (const triggerDate of candidateTriggerDates) {
        const triggerDateBaseMin = ymdToEpochMinutes(triggerDate);
        if (triggerDateBaseMin === null) continue;
        const effectiveSubDate = addDaysYmdCalendar(triggerDate, rem.daysBefore);
        if (!effectiveSubDate || !subOccursOnDate(effectiveSubDate)) continue;
        const triggerEpochMin = triggerDateBaseMin + remTimeMin;
        const elapsed = nowEpochMin - triggerEpochMin;
        if (elapsed >= 0 && elapsed <= catchUpWindowMin) {
          due.push({
            kind: 'OFFSET_TIME',
            reminder: rem,
            occurrenceDate: effectiveSubDate,
            dedupSuffix: `ot:${effectiveSubDate}:${rem.daysBefore}:${rem.time}`,
            tagSuffix: `ot-${effectiveSubDate}-${rem.daysBefore}-${rem.time.replace(':', '')}`,
          });
        }
      }
      continue;
    }

    const remMin = rem.minutes;
    const candidateSubDates = Array.from(
      new Set([
        epochMinutesToYmd(nowEpochMin + remMin - catchUpWindowMin),
        epochMinutesToYmd(nowEpochMin + remMin),
      ])
    );

    for (const effectiveSubDate of candidateSubDates) {
      if (!subOccursOnDate(effectiveSubDate)) continue;
      const subDateBaseMin = ymdToEpochMinutes(effectiveSubDate);
      if (subDateBaseMin === null) continue;
      const triggerEpochMin = subDateBaseMin + subTimeMin - remMin;
      const elapsed = nowEpochMin - triggerEpochMin;
      if (elapsed >= 0 && elapsed <= catchUpWindowMin) {
        due.push({
          kind: 'RELATIVE',
          reminder: rem,
          occurrenceDate: effectiveSubDate,
          dedupSuffix: `${effectiveSubDate}:${remMin}`,
          tagSuffix: `${effectiveSubDate}-${remMin}`,
        });
      }
    }
  }

  return due;
}
