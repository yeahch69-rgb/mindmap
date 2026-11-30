export type SharedEventReminder =
  | { type: 'RELATIVE'; minutes: number }
  | { type: 'ABSOLUTE'; date: string; time: string };

const YMD_RE = /^\d{4}-\d{2}-\d{2}$/;
const HM_RE = /^(\d{1,2}):(\d{2})$/;
const MAX_RELATIVE_MINUTES = 365 * 24 * 60; // 365 days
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
    if (a.type === 'RELATIVE' && b.type === 'RELATIVE') return a.minutes - b.minutes;
    if (a.type === 'RELATIVE') return -1;
    if (b.type === 'RELATIVE') return 1;
    return `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`);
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
