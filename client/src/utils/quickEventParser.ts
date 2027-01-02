import type {
  RecurrenceType,
  SharedEventReminder,
  SpaceLabelPreset,
  SpaceMember,
} from '../types/spaces';

export type QuickTokenKind =
  | 'date'
  | 'time'
  | 'recurrence'
  | 'reminder'
  | 'label'
  | 'attendee'
  | 'todo';

export interface QuickParsedToken {
  /** Stable ignore key (`${kind}:${normalizedRaw}`) so edits elsewhere keep ignored state */
  ignoreKey: string;
  kind: QuickTokenKind;
  start: number;
  end: number;
  raw: string;
  displayLabel: string;
}

export interface QuickEventParseContext {
  /** Fallback YYYY-MM-DD when user does not type a date */
  baseDate: string;
  /** Optional currently viewed calendar year (e.g. 2027) */
  viewYear?: number;
  /** Optional currently viewed calendar month (1-12) */
  viewMonth?: number;
  /** Space labels available for `#label` matching */
  labels?: SpaceLabelPreset[];
  /** Space members available for `@member` matching */
  members?: SpaceMember[];
  /** Set of `ignoreKey`s explicitly dismissed by the user */
  ignoredTokenKeys?: ReadonlySet<string>;
}

export interface QuickEventParseResult {
  rawText: string;
  title: string;
  startDate: string;
  endDate: string;
  hasExplicitDate: boolean;
  isAllDay: boolean;
  startTime: string | null;
  endTime: string | null;
  hasExplicitTime: boolean;
  hasExplicitEndTime: boolean;
  recurrenceType: RecurrenceType;
  reminders: SharedEventReminder[];
  matchedLabel: SpaceLabelPreset | null;
  matchedAttendees: SpaceMember[];
  detectedTodoKeyword: boolean;
  /** Non-overlapping active tokens sorted by start index (used for mirror highlight & chips) */
  tokens: QuickParsedToken[];
}

export interface QuickEventPrefill {
  spaceId?: number;
  title?: string;
  startDate?: string;
  endDate?: string;
  isAllDay?: boolean;
  startTime?: string | null;
  endTime?: string | null;
  isTodo?: boolean;
  recurrenceType?: RecurrenceType;
  reminders?: SharedEventReminder[];
  labelKey?: string;
  color?: string;
  attendeeIds?: number[];
}

interface InternalRange {
  start: number;
  end: number;
}

function pad2(n: number): string {
  return String(n).padStart(2, '0');
}

function parseYmdParts(ymd: string): { year: number; month: number; day: number } {
  const m = String(ymd || '').match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!m) {
    const now = new Date();
    return { year: now.getFullYear(), month: now.getMonth() + 1, day: now.getDate() };
  }
  return { year: Number(m[1]), month: Number(m[2]), day: Number(m[3]) };
}

function formatYmd(year: number, month: number, day: number): string {
  return `${String(year).padStart(4, '0')}-${pad2(month)}-${pad2(day)}`;
}

function getDaysInMonth(year: number, month: number): number {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

function isValidCalendarDate(year: number, month: number, day: number): boolean {
  if (!Number.isInteger(year) || !Number.isInteger(month) || !Number.isInteger(day)) return false;
  if (year < 1970 || year > 2199 || month < 1 || month > 12 || day < 1) return false;
  return day <= getDaysInMonth(year, month);
}

function addDaysToYmd(ymd: string, deltaDays: number): string {
  const { year, month, day } = parseYmdParts(ymd);
  const dt = new Date(Date.UTC(year, month - 1, day + deltaDays));
  return formatYmd(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate());
}

function getDayOfWeekUtc(ymd: string): number {
  const { year, month, day } = parseYmdParts(ymd);
  return new Date(Date.UTC(year, month - 1, day)).getUTCDay(); // 0=Sun..6=Sat
}

function inferYearForMonthDay(
  month: number,
  day: number,
  base: { year: number; month: number; day: number },
  viewYear?: number
): number {
  const anchorYear = viewYear ?? base.year;
  // If we're in Nov/Dec and user writes Jan/Feb (e.g. Dec 28 typing "1월 5일"), roll to next year
  if (anchorYear === base.year && base.month >= 11 && month <= 2) {
    return anchorYear + 1;
  }
  return anchorYear;
}

function resolveWeekdayDate(
  baseDate: string,
  targetDow: number,
  weekOffset: 'upcoming' | 'this' | 'next' | 'next2'
): string {
  const baseDow = getDayOfWeekUtc(baseDate);
  if (weekOffset === 'upcoming') {
    const delta = (targetDow - baseDow + 7) % 7;
    return addDaysToYmd(baseDate, delta === 0 ? 7 : delta);
  }
  // Treat Monday as start of week for "this week / next week" (Korean/Japanese standard)
  const mondayBasedCurrent = (baseDow + 6) % 7; // Mon=0..Sun=6
  const mondayBasedTarget = (targetDow + 6) % 7;
  const weekStartOffset = -mondayBasedCurrent;
  const extraWeeks = weekOffset === 'this' ? 0 : weekOffset === 'next' ? 1 : 2;
  return addDaysToYmd(baseDate, weekStartOffset + extraWeeks * 7 + mondayBasedTarget);
}

function makeIgnoreKey(kind: QuickTokenKind, raw: string): string {
  return `${kind}:${raw.trim().toLowerCase()}`;
}

function overlapsAny(start: number, end: number, used: InternalRange[]): boolean {
  for (const r of used) {
    if (start < r.end && end > r.start) return true;
  }
  return false;
}

function formatTimeHHMM(totalMinutes: number): string {
  const clamped = Math.max(0, Math.min(23 * 60 + 59, Math.round(totalMinutes)));
  const hh = Math.floor(clamped / 60);
  const mm = clamped % 60;
  return `${pad2(hh)}:${pad2(mm)}`;
}

function computeDefaultEndTime(startHHMM: string): string {
  const [h, m] = startHHMM.split(':').map(Number);
  const startMin = h * 60 + m;
  return formatTimeHHMM(Math.min(23 * 60 + 59, startMin + 60));
}

function resolveMeridiemHour(hour: number, meridiem?: string | null): number | null {
  if (!Number.isInteger(hour) || hour < 0 || hour > 24) return null;
  if (hour === 24) return 0;
  const mer = (meridiem || '').trim().toLowerCase();
  if (!mer) {
    return hour >= 0 && hour <= 23 ? hour : null;
  }

  const isAm =
    mer === 'am' ||
    mer === '오전' ||
    mer === '아침' ||
    mer === '새벽' ||
    mer === '午前' ||
    mer === '朝';
  const isPm =
    mer === 'pm' ||
    mer === '오후' ||
    mer === '점심' ||
    mer === '낮' ||
    mer === '저녁' ||
    mer === '밤' ||
    mer === '午後' ||
    mer === '昼' ||
    mer === '夕方' ||
    mer === '夜';

  if (isAm) {
    if (hour > 12) return null;
    return hour === 12 ? 0 : hour;
  }
  if (isPm) {
    if (hour > 12) return hour <= 23 ? hour : null;
    if (mer === '밤' && hour === 12) return 0;
    return hour === 12 ? 12 : hour + 12;
  }
  return hour <= 23 ? hour : null;
}

const KO_DOW_MAP: Record<string, number> = {
  일: 0,
  월: 1,
  화: 2,
  수: 3,
  목: 4,
  금: 5,
  토: 6,
};

const JA_DOW_MAP: Record<string, number> = {
  日: 0,
  月: 1,
  火: 2,
  水: 3,
  木: 4,
  金: 5,
  土: 6,
};

const EN_DOW_MAP: Record<string, number> = {
  sun: 0,
  sunday: 0,
  mon: 1,
  monday: 1,
  tue: 2,
  tues: 2,
  tuesday: 2,
  wed: 3,
  wednesday: 3,
  thu: 4,
  thur: 4,
  thurs: 4,
  thursday: 4,
  fri: 5,
  friday: 5,
  sat: 6,
  saturday: 6,
};

const EN_MONTH_MAP: Record<string, number> = {
  jan: 1,
  january: 1,
  feb: 2,
  february: 2,
  mar: 3,
  march: 3,
  apr: 4,
  april: 4,
  may: 5,
  jun: 6,
  june: 6,
  jul: 7,
  july: 7,
  aug: 8,
  august: 8,
  sep: 9,
  sept: 9,
  september: 9,
  oct: 10,
  october: 10,
  nov: 11,
  november: 11,
  dec: 12,
  december: 12,
};

function isWordBoundaryBefore(text: string, idx: number): boolean {
  if (idx <= 0) return true;
  const ch = text[idx - 1];
  return /[\s(\[{,./~-]/.test(ch);
}

function isWordBoundaryAfter(text: string, idx: number): boolean {
  if (idx >= text.length) return true;
  const ch = text[idx];
  return /[\s)\]},.!?;~-]/.test(ch);
}

/**
 * Checks if a Korean/Japanese date/time particle (`에`, `に`) follows immediately and should be
 * stripped from the resulting title (without visually swallowing unrelated words).
 */
function extendTrailingParticle(text: string, end: number): number {
  const rest = text.slice(end);
  const m = rest.match(/^(?:에|부터|까지|に)(?=\s|$)/);
  if (m) return end + m[0].length;
  return end;
}

function formatCompactDateBadge(ymd: string): string {
  const { month, day } = parseYmdParts(ymd);
  return `${month}/${day}`;
}

export function matchSpaceLabelByQuery(
  query: string,
  labels: SpaceLabelPreset[]
): SpaceLabelPreset | null {
  const q = query.trim().toLowerCase();
  if (!q || labels.length === 0) return null;

  // 1. Exact key or exact name
  const exact = labels.find(
    (l) => l.key.toLowerCase() === q || l.name.trim().toLowerCase() === q
  );
  if (exact) return exact;

  // 2. Any segment inside `업무 · 미팅` matches exact/prefix
  const segMatch = labels.find((l) => {
    const parts = l.name
      .toLowerCase()
      .split(/[·・/,|\s]+/)
      .filter(Boolean);
    return parts.some((p) => p === q || p.startsWith(q));
  });
  if (segMatch) return segMatch;

  // 3. Substring match
  return (
    labels.find(
      (l) => l.name.toLowerCase().includes(q) || l.key.toLowerCase().includes(q)
    ) || null
  );
}

export function matchSpaceMemberByQuery(
  query: string,
  members: SpaceMember[]
): SpaceMember | null {
  const q = query.trim().toLowerCase();
  if (!q || members.length === 0) return null;

  const exact = members.find(
    (m) =>
      m.name.trim().toLowerCase() === q ||
      m.email.split('@')[0].toLowerCase() === q
  );
  if (exact) return exact;

  const prefix = members.find(
    (m) =>
      m.name.trim().toLowerCase().startsWith(q) ||
      m.email.toLowerCase().startsWith(q)
  );
  if (prefix) return prefix;

  return members.find((m) => m.name.trim().toLowerCase().includes(q)) || null;
}

export function parseQuickEventText(
  rawText: string,
  context: QuickEventParseContext
): QuickEventParseResult {
  const baseDate = context.baseDate;
  const baseParts = parseYmdParts(baseDate);
  const labels = context.labels || [];
  const members = context.members || [];
  const ignored = context.ignoredTokenKeys || new Set<string>();

  const tokens: QuickParsedToken[] = [];
  const usedRanges: InternalRange[] = [];

  let startDate = baseDate;
  let endDate = baseDate;
  let hasExplicitDate = false;
  let recurrenceSuggestedDate: string | null = null;

  let isAllDay = true;
  let startTime: string | null = null;
  let endTime: string | null = null;
  let hasExplicitTime = false;
  let hasExplicitEndTime = false;

  let recurrenceType: RecurrenceType = 'NONE';
  const reminders: SharedEventReminder[] = [];
  const seenReminderMins = new Set<number>();

  let matchedLabel: SpaceLabelPreset | null = null;
  const matchedAttendees: SpaceMember[] = [];
  const matchedAttendeeIds = new Set<number>();
  let detectedTodoKeyword = false;

  const tryClaim = (
    kind: QuickTokenKind,
    start: number,
    end: number,
    displayLabel: string
  ): boolean => {
    if (start < 0 || end <= start || end > rawText.length) return false;
    if (overlapsAny(start, end, usedRanges)) return false;
    const raw = rawText.slice(start, end);
    const ignoreKey = makeIgnoreKey(kind, raw);
    if (ignored.has(ignoreKey)) return false;
    usedRanges.push({ start, end });
    tokens.push({ ignoreKey, kind, start, end, raw, displayLabel });
    return true;
  };

  // -------------------------------------------------------------------------
  // 1. `#label` tokens (match against target space labels)
  // -------------------------------------------------------------------------
  if (labels.length > 0) {
    const labelRe = /(^|\s)(#([^\s#@]+))/g;
    let m: RegExpExecArray | null;
    while ((m = labelRe.exec(rawText)) !== null) {
      if (matchedLabel) break;
      const tokenStart = m.index + m[1].length;
      const tokenEnd = tokenStart + m[2].length;
      const found = matchSpaceLabelByQuery(m[3], labels);
      if (found && tryClaim('label', tokenStart, tokenEnd, `#${found.name}`)) {
        matchedLabel = found;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 2. `@attendee` tokens (match against target space members)
  // -------------------------------------------------------------------------
  if (members.length > 0) {
    const attendeeRe = /(^|\s)(@([^\s#@]+))/g;
    let m: RegExpExecArray | null;
    while ((m = attendeeRe.exec(rawText)) !== null) {
      const tokenStart = m.index + m[1].length;
      const tokenEnd = tokenStart + m[2].length;
      const found = matchSpaceMemberByQuery(m[3], members);
      if (found && !matchedAttendeeIds.has(found.user_id)) {
        if (tryClaim('attendee', tokenStart, tokenEnd, `@${found.name}`)) {
          matchedAttendeeIds.add(found.user_id);
          matchedAttendees.push(found);
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 3. Todo keywords (`할일`, `todo`, `[]`, `やること`)
  // -------------------------------------------------------------------------
  {
    const todoRe = /(^|\s)(\[\s?\]|할\s?일|to-?do|やること)(?=\s|$)/gi;
    let m: RegExpExecArray | null;
    while ((m = todoRe.exec(rawText)) !== null) {
      const tokenStart = m.index + m[1].length;
      const tokenEnd = tokenStart + m[2].length;
      if (tryClaim('todo', tokenStart, tokenEnd, 'Todo')) {
        detectedTodoKeyword = true;
        break;
      }
    }
  }

  // -------------------------------------------------------------------------
  // 4. Reminders (`30분전`, `1시간 전`, `하루전`, `10分前`, `15m before`, `정각 알림`)
  // -------------------------------------------------------------------------
  {
    const addRem = (minutes: number, start: number, end: number, label: string) => {
      if (minutes < 0 || minutes > 365 * 1440) return;
      if (seenReminderMins.has(minutes)) return;
      if (tryClaim('reminder', start, end, label)) {
        seenReminderMins.add(minutes);
        reminders.push({ type: 'RELATIVE', minutes });
      }
    };

    // KO numeric reminder
    const remKoRe = /(?:알림\s*)?(\d{1,3})\s*(분|시간|일|주)\s*전(?:\s*알림)?/g;
    let m: RegExpExecArray | null;
    while ((m = remKoRe.exec(rawText)) !== null) {
      const n = Number(m[1]);
      const unit = m[2];
      const mult = unit === '분' ? 1 : unit === '시간' ? 60 : unit === '일' ? 1440 : 7 * 1440;
      addRem(n * mult, m.index, m.index + m[0].length, `${n}${unit} 전`);
    }

    // KO "하루 전" / "정각 알림"
    const remKoDayRe = /(?:알림\s*)?하루\s*전(?:\s*알림)?/g;
    while ((m = remKoDayRe.exec(rawText)) !== null) {
      addRem(1440, m.index, m.index + m[0].length, '하루 전');
    }
    const remKoZeroRe = /(?:정각|시작\s*시)\s*알림/g;
    while ((m = remKoZeroRe.exec(rawText)) !== null) {
      addRem(0, m.index, m.index + m[0].length, '정각 알림');
    }

    // JA reminder
    const remJaRe = /(?:通知\s*)?(\d{1,3})\s*(分|時間|日|週間?)\s*前(?:\s*通知)?/g;
    while ((m = remJaRe.exec(rawText)) !== null) {
      const n = Number(m[1]);
      const unit = m[2];
      const mult = unit === '分' ? 1 : unit === '時間' ? 60 : unit === '日' ? 1440 : 7 * 1440;
      addRem(n * mult, m.index, m.index + m[0].length, `${n}${unit}前`);
    }

    // EN reminder
    const remEnRe =
      /(?:remind(?:er)?\s*)?(\d{1,3})\s*(m|min|mins|minute|minutes|h|hr|hrs|hour|hours|d|day|days|w|wk|week|weeks)\s*(?:before|prior)\b/gi;
    while ((m = remEnRe.exec(rawText)) !== null) {
      const n = Number(m[1]);
      const u = m[2].toLowerCase();
      const mult = u.startsWith('m') ? 1 : u.startsWith('h') ? 60 : u.startsWith('d') ? 1440 : 7 * 1440;
      const shortU = u.startsWith('m') ? 'm' : u.startsWith('h') ? 'h' : u.startsWith('d') ? 'd' : 'w';
      addRem(n * mult, m.index, m.index + m[0].length, `${n}${shortU} before`);
    }
  }

  // -------------------------------------------------------------------------
  // 5. Recurrence (`매주 월요일`, `매월 25일`, `매일`, `毎週月曜`, `every mon`, ...)
  // -------------------------------------------------------------------------
  {
    const tryRec = (
      type: RecurrenceType,
      start: number,
      end: number,
      label: string,
      suggestedYmd?: string
    ): boolean => {
      if (recurrenceType !== 'NONE') return false;
      if (tryClaim('recurrence', start, end, label)) {
        recurrenceType = type;
        if (suggestedYmd) recurrenceSuggestedDate = suggestedYmd;
        return true;
      }
      return false;
    };

    // KO weekly + weekday: `매주 월요일` / `매주 월`
    const recKoWeekDow = /매주\s*(월|화|수|목|금|토|일)(?:요일)?(?=\s|$|에)/g;
    let m: RegExpExecArray | null;
    while ((m = recKoWeekDow.exec(rawText)) !== null) {
      const dow = KO_DOW_MAP[m[1]];
      const baseDow = getDayOfWeekUtc(baseDate);
      const delta = (dow - baseDow + 7) % 7;
      const nextYmd = addDaysToYmd(baseDate, delta);
      if (tryRec('WEEKLY', m.index, m.index + m[0].length, `매주 ${m[1]}`, nextYmd)) break;
    }

    // JA weekly + weekday: `毎週月曜` / `毎週月曜日`
    if (recurrenceType === 'NONE') {
      const recJaWeekDow = /毎週\s*(月|火|水|木|金|土|日)(?:曜日|曜)?/g;
      while ((m = recJaWeekDow.exec(rawText)) !== null) {
        const dow = JA_DOW_MAP[m[1]];
        const baseDow = getDayOfWeekUtc(baseDate);
        const delta = (dow - baseDow + 7) % 7;
        const nextYmd = addDaysToYmd(baseDate, delta);
        if (tryRec('WEEKLY', m.index, m.index + m[0].length, `毎週${m[1]}`, nextYmd)) break;
      }
    }

    // EN weekly + weekday: `every monday` / `every fri`
    if (recurrenceType === 'NONE') {
      const recEnWeekDow =
        /\bevery\s+(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/gi;
      while ((m = recEnWeekDow.exec(rawText)) !== null) {
        const dow = EN_DOW_MAP[m[1].toLowerCase()];
        const baseDow = getDayOfWeekUtc(baseDate);
        const delta = (dow - baseDow + 7) % 7;
        const nextYmd = addDaysToYmd(baseDate, delta);
        if (tryRec('WEEKLY', m.index, m.index + m[0].length, `Every ${m[1].slice(0, 3)}`, nextYmd)) {
          break;
        }
      }
    }

    // KO/JA monthly + day: `매월 25일`, `매달 1일`, `毎月25日`
    if (recurrenceType === 'NONE') {
      const recMonthlyDay = /(?:매월|매달|毎月)\s*(\d{1,2})\s*[일日]/g;
      while ((m = recMonthlyDay.exec(rawText)) !== null) {
        const dayNum = Number(m[1]);
        if (dayNum >= 1 && dayNum <= 31) {
          let y = baseParts.year;
          let mo = baseParts.month;
          if (dayNum < baseParts.day) {
            mo += 1;
            if (mo > 12) {
              mo = 1;
              y += 1;
            }
          }
          const clampedDay = Math.min(dayNum, getDaysInMonth(y, mo));
          const nextYmd = formatYmd(y, mo, clampedDay);
          if (tryRec('MONTHLY', m.index, m.index + m[0].length, `매월 ${dayNum}일`, nextYmd)) break;
        }
      }
    }

    // Simple recurrence keywords
    if (recurrenceType === 'NONE') {
      const simpleRecPatterns: Array<{ re: RegExp; type: RecurrenceType; label: string }> = [
        { re: /(?:매일|毎日|\bdaily\b|\bevery\s+day\b)/gi, type: 'DAILY', label: 'DAILY' },
        { re: /(?:매주|毎週|\bweekly\b|\bevery\s+week\b)/gi, type: 'WEEKLY', label: 'WEEKLY' },
        { re: /(?:매월|매달|毎月|\bmonthly\b|\bevery\s+month\b)/gi, type: 'MONTHLY', label: 'MONTHLY' },
        { re: /(?:매년|毎年|\byearly\b|\bannually\b|\bevery\s+year\b)/gi, type: 'YEARLY', label: 'YEARLY' },
      ];
      for (const pat of simpleRecPatterns) {
        if (recurrenceType !== 'NONE') break;
        while ((m = pat.re.exec(rawText)) !== null) {
          if (tryRec(pat.type, m.index, m.index + m[0].length, pat.label)) break;
        }
      }
    }
  }

  // -------------------------------------------------------------------------
  // 6. Dates & Multi-Day Ranges (`date`)
  // -------------------------------------------------------------------------
  const claimDateRange = (
    sYmd: string,
    eYmd: string,
    start: number,
    end: number
  ): boolean => {
    if (hasExplicitDate) return false;
    const finalEnd = eYmd >= sYmd ? eYmd : sYmd;
    const badge =
      finalEnd === sYmd
        ? formatCompactDateBadge(sYmd)
        : `${formatCompactDateBadge(sYmd)}~${formatCompactDateBadge(finalEnd)}`;
    if (tryClaim('date', start, end, badge)) {
      startDate = sYmd;
      endDate = finalEnd;
      hasExplicitDate = true;
      return true;
    }
    return false;
  };

  // 6a. Multi-day ranges (explicit month/day ~ month/day or day)
  if (!hasExplicitDate) {
    // `1월 15일 ~ 1월 17일`, `1월15일부터 17일까지`, `1月15日〜1月17日`, `1月15日〜17日`
    const koJaRangeRe =
      /(?:(\d{4})\s*[년年]\s*)?(\d{1,2})\s*[월月]\s*(\d{1,2})\s*[일日]\s*(?:부터|から)?\s*(?:~|〜|-|부터|から)?\s*(?:(?:(\d{4})\s*[년年]\s*)?(?:(\d{1,2})\s*[월月]\s*)?)(\d{1,2})\s*[일日](?:\s*(?:까지|まで))?/g;
    let m: RegExpExecArray | null;
    while ((m = koJaRangeRe.exec(rawText)) !== null) {
      // Ensure there's actually a range separator or second date part (regex requires second day)
      const sMo = Number(m[2]);
      const sDa = Number(m[3]);
      const sYr = m[1] ? Number(m[1]) : inferYearForMonthDay(sMo, sDa, baseParts, context.viewYear);
      const eMo = m[5] ? Number(m[5]) : sMo;
      const eDa = Number(m[6]);
      let eYr = m[4] ? Number(m[4]) : sYr;
      if (!m[4] && eMo < sMo) eYr = sYr + 1;
      if (isValidCalendarDate(sYr, sMo, sDa) && isValidCalendarDate(eYr, eMo, eDa)) {
        const sYmd = formatYmd(sYr, sMo, sDa);
        const eYmd = formatYmd(eYr, eMo, eDa);
        if (eYmd >= sYmd && claimDateRange(sYmd, eYmd, m.index, m.index + m[0].length)) break;
      }
    }
  }

  if (!hasExplicitDate) {
    // `1/15~1/17`, `1/15-17`, `2027-01-15~2027-01-17`, `1.15~1.17`
    const slashRangeRe =
      /(?:(\d{4})[-/.])?(\d{1,2})([/.])(\d{1,2})\s*[~〜-]\s*(?:(?:(\d{4})[-/.])?(\d{1,2})[/.])?(\d{1,2})/g;
    let m: RegExpExecArray | null;
    while ((m = slashRangeRe.exec(rawText)) !== null) {
      if (!isWordBoundaryBefore(rawText, m.index) || !isWordBoundaryAfter(rawText, m.index + m[0].length)) {
        continue;
      }
      const sMo = Number(m[2]);
      const sDa = Number(m[4]);
      const sYr = m[1] ? Number(m[1]) : inferYearForMonthDay(sMo, sDa, baseParts, context.viewYear);
      const eMo = m[6] ? Number(m[6]) : sMo;
      const eDa = Number(m[7]);
      let eYr = m[5] ? Number(m[5]) : sYr;
      if (!m[5] && eMo < sMo) eYr = sYr + 1;
      if (isValidCalendarDate(sYr, sMo, sDa) && isValidCalendarDate(eYr, eMo, eDa)) {
        const sYmd = formatYmd(sYr, sMo, sDa);
        const eYmd = formatYmd(eYr, eMo, eDa);
        if (eYmd >= sYmd && claimDateRange(sYmd, eYmd, m.index, m.index + m[0].length)) break;
      }
    }
  }

  if (!hasExplicitDate) {
    // Relative range: `오늘~내일`, `내일~모레`, `내일부터 모레까지`, `今日〜明日`
    const relOffsetMap: Record<string, number> = {
      오늘: 0,
      내일: 1,
      모레: 2,
      글피: 3,
      今日: 0,
      明日: 1,
      明後日: 2,
    };
    const relRangeRe =
      /(오늘|내일|모레|글피|今日|明日|明後日)\s*(?:부터|から|~|〜|-)\s*(?:[~〜-]\s*)?(오늘|내일|모레|글피|今日|明日|明後日)(?:까지|まで)?/g;
    let m: RegExpExecArray | null;
    while ((m = relRangeRe.exec(rawText)) !== null) {
      const o1 = relOffsetMap[m[1]];
      const o2 = relOffsetMap[m[2]];
      if (o1 !== undefined && o2 !== undefined && o2 >= o1) {
        if (
          claimDateRange(
            addDaysToYmd(baseDate, o1),
            addDaysToYmd(baseDate, o2),
            m.index,
            m.index + m[0].length
          )
        ) {
          break;
        }
      }
    }
  }

  // 6b. Single ISO / YMD date: `2027-01-15`, `2027.01.15`, `2027/1/15`, `2027년 1월 15일`
  if (!hasExplicitDate) {
    const ymdRe = /(\d{4})\s*[-/.년年]\s*(\d{1,2})\s*[-/.월月]\s*(\d{1,2})\s*[일日]?/g;
    let m: RegExpExecArray | null;
    while ((m = ymdRe.exec(rawText)) !== null) {
      const y = Number(m[1]);
      const mo = Number(m[2]);
      const da = Number(m[3]);
      if (isValidCalendarDate(y, mo, da)) {
        const ymd = formatYmd(y, mo, da);
        if (claimDateRange(ymd, ymd, m.index, m.index + m[0].length)) break;
      }
    }
  }

  // 6c. Single KO / JA Month + Day: `1월 15일`, `1월15일`, `1月15日`
  if (!hasExplicitDate) {
    const koJaMdRe = /(\d{1,2})\s*[월月]\s*(\d{1,2})\s*[일日]/g;
    let m: RegExpExecArray | null;
    while ((m = koJaMdRe.exec(rawText)) !== null) {
      const mo = Number(m[1]);
      const da = Number(m[2]);
      const y = inferYearForMonthDay(mo, da, baseParts, context.viewYear);
      if (isValidCalendarDate(y, mo, da)) {
        const ymd = formatYmd(y, mo, da);
        if (claimDateRange(ymd, ymd, m.index, m.index + m[0].length)) break;
      }
    }
  }

  // 6d. Slash / Dot Month/Day: `1/15`, `01/15`, `1.15` (strict boundary to avoid decimals/versions)
  if (!hasExplicitDate) {
    const mdSlashRe = /(\d{1,2})([/.])(\d{1,2})/g;
    let m: RegExpExecArray | null;
    while ((m = mdSlashRe.exec(rawText)) !== null) {
      const endIdx = m.index + m[0].length;
      if (!isWordBoundaryBefore(rawText, m.index) || !isWordBoundaryAfter(rawText, endIdx)) {
        continue;
      }
      // Avoid matching `v1.5` or `1.2.3`
      if (m.index > 0 && /[a-zA-Z0-9.]/.test(rawText[m.index - 1])) continue;
      if (endIdx < rawText.length && /[0-9.:]/.test(rawText[endIdx])) continue;
      const mo = Number(m[1]);
      const da = Number(m[3]);
      // For dot separator (`1.15`), require day >= 1 and avoid obvious decimal numbers when month=0
      if (mo < 1 || mo > 12 || da < 1 || da > 31) continue;
      const y = inferYearForMonthDay(mo, da, baseParts, context.viewYear);
      if (isValidCalendarDate(y, mo, da)) {
        const ymd = formatYmd(y, mo, da);
        if (claimDateRange(ymd, ymd, m.index, endIdx)) break;
      }
    }
  }

  // 6e. English Month + Day: `Jan 15`, `January 15th`, `Jan 15, 2027`
  if (!hasExplicitDate) {
    const enMdRe =
      /\b(jan(?:uary)?|feb(?:ruary)?|mar(?:ch)?|apr(?:il)?|may|jun(?:e)?|jul(?:y)?|aug(?:ust)?|sep(?:t(?:ember)?)?|oct(?:ober)?|nov(?:ember)?|dec(?:ember)?)\.?\s+(\d{1,2})(?:st|nd|rd|th)?(?:\s*,?\s*(\d{4}))?\b/gi;
    let m: RegExpExecArray | null;
    while ((m = enMdRe.exec(rawText)) !== null) {
      const mo = EN_MONTH_MAP[m[1].toLowerCase()];
      const da = Number(m[2]);
      const y = m[3] ? Number(m[3]) : inferYearForMonthDay(mo, da, baseParts, context.viewYear);
      if (mo && isValidCalendarDate(y, mo, da)) {
        const ymd = formatYmd(y, mo, da);
        if (claimDateRange(ymd, ymd, m.index, m.index + m[0].length)) break;
      }
    }
  }

  // 6f. Relative weekdays (KO / JA / EN)
  if (!hasExplicitDate) {
    // KO: `이번주 토요일`, `다음주 월`, `다다음주 수요일`, standalone `금요일`
    const koRelDowRe =
      /(?:(이번\s*주|금주|다음\s*주|차주|다다음\s*주)\s*)?(월|화|수|목|금|토|일)(요일)?(?=\s|$|에|부터|까지)/g;
    let m: RegExpExecArray | null;
    while ((m = koRelDowRe.exec(rawText)) !== null) {
      const prefix = m[1] ? m[1].replace(/\s+/g, '') : '';
      const hasFullSuffix = Boolean(m[3]);
      // Standalone single char `월` without prefix or `요일` must NOT match
      if (!prefix && !hasFullSuffix) continue;
      if (!isWordBoundaryBefore(rawText, m.index)) continue;
      const dow = KO_DOW_MAP[m[2]];
      const offset: 'upcoming' | 'this' | 'next' | 'next2' = !prefix
        ? 'upcoming'
        : prefix === '이번주' || prefix === '금주'
          ? 'this'
          : prefix === '다다음주'
            ? 'next2'
            : 'next';
      const ymd = resolveWeekdayDate(baseDate, dow, offset);
      if (claimDateRange(ymd, ymd, m.index, m.index + m[0].length)) break;
    }
  }

  if (!hasExplicitDate) {
    // JA: `今週土曜`, `来週月曜日`, `再来週水曜`, standalone `金曜日`
    const jaRelDowRe = /(?:(今週|来週|再来週)\s*)?(月|火|水|木|金|土|日)(曜日|曜)?/g;
    let m: RegExpExecArray | null;
    while ((m = jaRelDowRe.exec(rawText)) !== null) {
      const prefix = m[1] || '';
      const hasFullSuffix = m[3] === '曜日' || m[3] === '曜';
      if (!prefix && !hasFullSuffix) continue;
      const dow = JA_DOW_MAP[m[2]];
      const offset: 'upcoming' | 'this' | 'next' | 'next2' = !prefix
        ? 'upcoming'
        : prefix === '今週'
          ? 'this'
          : prefix === '再来週'
            ? 'next2'
            : 'next';
      const ymd = resolveWeekdayDate(baseDate, dow, offset);
      if (claimDateRange(ymd, ymd, m.index, m.index + m[0].length)) break;
    }
  }

  if (!hasExplicitDate) {
    // EN: `this fri`, `next monday`, standalone `monday`
    const enRelDowRe =
      /\b(?:(this|next)\s+)?(mon(?:day)?|tue(?:s(?:day)?)?|wed(?:nesday)?|thu(?:rs(?:day)?)?|fri(?:day)?|sat(?:urday)?|sun(?:day)?)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = enRelDowRe.exec(rawText)) !== null) {
      const prefix = (m[1] || '').toLowerCase();
      const dowWord = m[2].toLowerCase();
      // Without this/next, require full day name (avoid short abbreviations colliding with titles)
      if (!prefix && dowWord.length <= 4) continue;
      const dow = EN_DOW_MAP[dowWord];
      const offset: 'upcoming' | 'this' | 'next' = !prefix
        ? 'upcoming'
        : prefix === 'this'
          ? 'this'
          : 'next';
      const ymd = resolveWeekdayDate(baseDate, dow, offset);
      if (claimDateRange(ymd, ymd, m.index, m.index + m[0].length)) break;
    }
  }

  // 6g. Relative day offsets (`오늘`, `내일`, `모레`, `글피`, `3일 뒤`, `今日`, `明日`, `3日後`, `today`, `tomorrow`, `in 3 days`)
  if (!hasExplicitDate) {
    const relDaysRe =
      /(?:(\d{1,3})\s*일\s*(?:뒤|후)|(\d{1,3})\s*日後|\bin\s+(\d{1,3})\s+days?\b|\bday\s+after\s+tomorrow\b|\btomorrow\b|\btoday\b|오늘|내일|모레|글피|今日|明日|明後日)/gi;
    let m: RegExpExecArray | null;
    while ((m = relDaysRe.exec(rawText)) !== null) {
      const tok = m[0].toLowerCase();
      let delta: number | null = null;
      if (m[1]) delta = Number(m[1]);
      else if (m[2]) delta = Number(m[2]);
      else if (m[3]) delta = Number(m[3]);
      else if (tok === '오늘' || tok === '今日' || tok === 'today') delta = 0;
      else if (tok === '내일' || tok === '明日' || tok === 'tomorrow') delta = 1;
      else if (tok === '모레' || tok === '明後日' || tok.includes('after tomorrow')) delta = 2;
      else if (tok === '글피') delta = 3;

      if (delta !== null && delta >= 0 && delta <= 365) {
        const ymd = addDaysToYmd(baseDate, delta);
        if (claimDateRange(ymd, ymd, m.index, m.index + m[0].length)) break;
      }
    }
  }

  // 6h. Day-only (`15일`, `15日`) — carefully excludes `3일전`, `3일뒤`, `3일간`, `100일`
  if (!hasExplicitDate) {
    const dayOnlyRe = /(?<!\d)(\d{1,2})\s*[일日](?!\s*(?:전|뒤|후|간|째|前|後|間|目))/g;
    let m: RegExpExecArray | null;
    while ((m = dayOnlyRe.exec(rawText)) !== null) {
      const da = Number(m[1]);
      const y = context.viewYear ?? baseParts.year;
      const mo = context.viewMonth ?? baseParts.month;
      if (da >= 1 && da <= getDaysInMonth(y, mo)) {
        const ymd = formatYmd(y, mo, da);
        if (claimDateRange(ymd, ymd, m.index, m.index + m[0].length)) break;
      }
    }
  }

  // If recurrence suggested a date (e.g. `매주 월요일` or `매월 25일`) and no explicit date was typed, adopt it
  if (!hasExplicitDate && recurrenceSuggestedDate) {
    startDate = recurrenceSuggestedDate;
    endDate = recurrenceSuggestedDate;
  }

  // -------------------------------------------------------------------------
  // 7. Times & Time Ranges (`time`)
  // -------------------------------------------------------------------------
  const claimTime = (
    sTime: string,
    eTime: string,
    start: number,
    end: number,
    explicitEnd: boolean
  ): boolean => {
    if (hasExplicitTime) return false;
    const label = explicitEnd ? `${sTime}~${eTime}` : sTime;
    if (tryClaim('time', start, end, label)) {
      isAllDay = false;
      startTime = sTime;
      endTime = eTime;
      hasExplicitTime = true;
      hasExplicitEndTime = explicitEnd;
      return true;
    }
    return false;
  };

  // 7a. Colon time range: `14:00~16:00`, `9:30 - 11:00`
  if (!hasExplicitTime) {
    const colonRangeRe =
      /(?<!\d)(?:(오전|오후|아침|점심|낮|저녁|밤|새벽|午前|午後)\s*)?(\d{1,2}):([0-5]\d)\s*(am|pm)?\s*[~〜-]\s*(?:(오전|오후|아침|점심|낮|저녁|밤|새벽|午前|午後)\s*)?(\d{1,2}):([0-5]\d)\s*(am|pm)?(?!\d)/gi;
    let m: RegExpExecArray | null;
    while ((m = colonRangeRe.exec(rawText)) !== null) {
      const m1 = m[1] || m[4] || null;
      const m2 = m[5] || m[8] || m1;
      const h1 = resolveMeridiemHour(Number(m[2]), m1);
      const min1 = Number(m[3]);
      let h2 = resolveMeridiemHour(Number(m[6]), m2);
      const min2 = Number(m[7]);
      if (h1 !== null && h2 !== null) {
        if (h2 * 60 + min2 <= h1 * 60 + min1 && h2 < 12 && !m[5] && !m[8]) {
          h2 += 12;
        }
        const sTime = `${pad2(h1)}:${pad2(min1)}`;
        const eTime =
          h2 * 60 + min2 > h1 * 60 + min1
            ? `${pad2(Math.min(23, h2))}:${pad2(min2)}`
            : computeDefaultEndTime(sTime);
        if (claimTime(sTime, eTime, m.index, m.index + m[0].length, true)) break;
      }
    }
  }

  // 7b. KO / JA hour range: `오후 2시~4시`, `오후 2시 30분 ~ 4시 반`, `14시-16시`, `14時〜16時30分`
  if (!hasExplicitTime) {
    const koJaTimeRangeRe =
      /(?:(오전|오후|아침|점심|낮|저녁|밤|새벽|午前|午後|朝|昼|夕方|夜)\s*)?(\d{1,2})\s*[시時](?:\s*(?:(\d{1,2})\s*[분分](?!\s*[전前])|(반|半)))?\s*[~〜-]\s*(?:(오전|오후|아침|점심|낮|저녁|밤|새벽|午前|午後|朝|昼|夕方|夜)\s*)?(\d{1,2})\s*[시時](?:\s*(?:(\d{1,2})\s*[분分](?!\s*[전前])|(반|半)))?(?!\s*[간間])/g;
    let m: RegExpExecArray | null;
    while ((m = koJaTimeRangeRe.exec(rawText)) !== null) {
      const m1 = m[1] || null;
      const m2 = m[5] || m1;
      const h1 = resolveMeridiemHour(Number(m[2]), m1);
      const min1 = m[3] ? Number(m[3]) : m[4] ? 30 : 0;
      let h2 = resolveMeridiemHour(Number(m[6]), m2);
      const min2 = m[7] ? Number(m[7]) : m[8] ? 30 : 0;
      if (h1 !== null && h2 !== null && min1 < 60 && min2 < 60) {
        if (h2 * 60 + min2 <= h1 * 60 + min1 && h2 < 12 && !m[5]) {
          h2 += 12;
        }
        const sTime = `${pad2(h1)}:${pad2(min1)}`;
        const eTime =
          h2 * 60 + min2 > h1 * 60 + min1
            ? `${pad2(Math.min(23, h2))}:${pad2(min2)}`
            : computeDefaultEndTime(sTime);
        if (claimTime(sTime, eTime, m.index, m.index + m[0].length, true)) break;
      }
    }
  }

  // 7c. EN am/pm time range: `2pm-4pm`, `2:30pm ~ 4:00pm`
  if (!hasExplicitTime) {
    const enTimeRangeRe =
      /(?<!\d)(\d{1,2})(?::([0-5]\d))?\s*(am|pm)?\s*[~-]\s*(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = enTimeRangeRe.exec(rawText)) !== null) {
      const m2 = m[6];
      const m1 = m[3] || m2;
      const h1 = resolveMeridiemHour(Number(m[1]), m1);
      const min1 = m[2] ? Number(m[2]) : 0;
      const h2 = resolveMeridiemHour(Number(m[4]), m2);
      const min2 = m[5] ? Number(m[5]) : 0;
      if (h1 !== null && h2 !== null) {
        const sTime = `${pad2(h1)}:${pad2(min1)}`;
        const eTime =
          h2 * 60 + min2 > h1 * 60 + min1
            ? `${pad2(h2)}:${pad2(min2)}`
            : computeDefaultEndTime(sTime);
        if (claimTime(sTime, eTime, m.index, m.index + m[0].length, true)) break;
      }
    }
  }

  // 7d. Single colon time: `15:00`, `9:30`, `오후 3:30`, `3:30pm`
  if (!hasExplicitTime) {
    const singleColonRe =
      /(?<!\d)(?:(오전|오후|아침|점심|낮|저녁|밤|새벽|午前|午後)\s*)?(\d{1,2}):([0-5]\d)\s*(am|pm)?(?!\d)/gi;
    let m: RegExpExecArray | null;
    while ((m = singleColonRe.exec(rawText)) !== null) {
      const mer = m[1] || m[4] || null;
      const h = resolveMeridiemHour(Number(m[2]), mer);
      const min = Number(m[3]);
      if (h !== null) {
        const sTime = `${pad2(h)}:${pad2(min)}`;
        if (claimTime(sTime, computeDefaultEndTime(sTime), m.index, m.index + m[0].length, false)) break;
      }
    }
  }

  // 7e. Single KO / JA time: `오후 3시`, `오후3시`, `오후 3시 반`, `15시 30분`, `午後3時半`
  if (!hasExplicitTime) {
    const singleKoJaTimeRe =
      /(?:(오전|오후|아침|점심|낮|저녁|밤|새벽|午前|午後|朝|昼|夕方|夜)\s*)?(?<!\d)(\d{1,2})\s*[시時](?:\s*(?:(\d{1,2})\s*[분分](?!\s*[전前])|(반|半)))?(?!\s*[간間])/g;
    let m: RegExpExecArray | null;
    while ((m = singleKoJaTimeRe.exec(rawText)) !== null) {
      const h = resolveMeridiemHour(Number(m[2]), m[1] || null);
      const min = m[3] ? Number(m[3]) : m[4] ? 30 : 0;
      if (h !== null && min < 60) {
        const sTime = `${pad2(h)}:${pad2(min)}`;
        if (claimTime(sTime, computeDefaultEndTime(sTime), m.index, m.index + m[0].length, false)) break;
      }
    }
  }

  // 7f. Single EN am/pm time: `3pm`, `10am`, `3:30 pm`
  if (!hasExplicitTime) {
    const singleEnTimeRe = /(?<!\d)(\d{1,2})(?::([0-5]\d))?\s*(am|pm)\b/gi;
    let m: RegExpExecArray | null;
    while ((m = singleEnTimeRe.exec(rawText)) !== null) {
      const h = resolveMeridiemHour(Number(m[1]), m[3]);
      const min = m[2] ? Number(m[2]) : 0;
      if (h !== null) {
        const sTime = `${pad2(h)}:${pad2(min)}`;
        if (claimTime(sTime, computeDefaultEndTime(sTime), m.index, m.index + m[0].length, false)) break;
      }
    }
  }

  // Sort active tokens by start index
  tokens.sort((a, b) => a.start - b.start);

  // Build cleaned event title by stripping active tokens (and orphan trailing Korean/Japanese particles)
  const removeSpans: InternalRange[] = tokens.map((t) => ({
    start: t.start,
    end:
      t.kind === 'date' || t.kind === 'time' || t.kind === 'recurrence'
        ? extendTrailingParticle(rawText, t.end)
        : t.end,
  }));

  // Also trim English orphan `at` / `on` immediately preceding a date/time token
  for (let i = 0; i < tokens.length; i++) {
    const t = tokens[i];
    if (t.kind !== 'date' && t.kind !== 'time') continue;
    const before = rawText.slice(0, t.start);
    const prepMatch = before.match(/(?:^|\s)(at|on)\s+$/i);
    if (prepMatch) {
      const prepStart = t.start - prepMatch[0].length + (prepMatch[0].startsWith(' ') ? 1 : 0);
      if (!overlapsAny(prepStart, t.start, removeSpans)) {
        removeSpans[i].start = prepStart;
      }
    }
  }

  removeSpans.sort((a, b) => a.start - b.start);

  let titlePieces: string[] = [];
  let cursor = 0;
  for (const sp of removeSpans) {
    if (sp.start > cursor) {
      titlePieces.push(rawText.slice(cursor, sp.start));
    }
    cursor = Math.max(cursor, sp.end);
  }
  if (cursor < rawText.length) {
    titlePieces.push(rawText.slice(cursor));
  }

  const title = titlePieces
    .join(' ')
    .replace(/\s+/g, ' ')
    .replace(/^[-–—·:,]+\s*/, '')
    .replace(/\s*[-–—·:,]+$/, '')
    .trim();

  return {
    rawText,
    title,
    startDate,
    endDate,
    hasExplicitDate,
    isAllDay,
    startTime,
    endTime,
    hasExplicitTime,
    hasExplicitEndTime,
    recurrenceType,
    reminders,
    matchedLabel,
    matchedAttendees,
    detectedTodoKeyword,
    tokens,
  };
}

/**
 * Splits rawText into ordered plain & highlighted segments for rendering the mirror backdrop.
 * Adjacent `date` + `time` tokens separated only by whitespace are visually merged into a
 * single continuous blue pill (matching Samsung Calendar's `1월15일 오후3시` look!).
 */
export interface HighlightSegment {
  text: string;
  kind: QuickTokenKind | null;
  ignoreKey?: string;
}

export function buildHighlightSegments(
  rawText: string,
  tokens: QuickParsedToken[]
): HighlightSegment[] {
  if (!rawText) return [];
  if (tokens.length === 0) return [{ text: rawText, kind: null }];

  // Merge adjacent date + time tokens separated only by spaces so `1월15일 오후3시` renders as one crisp blue pill
  const merged: Array<{ start: number; end: number; kind: QuickTokenKind; ignoreKey: string }> = [];
  for (const tok of tokens) {
    const prev = merged[merged.length - 1];
    const isDateTimePair =
      prev &&
      ((prev.kind === 'date' && tok.kind === 'time') ||
        (prev.kind === 'time' && tok.kind === 'date')) &&
      /^\s*$/.test(rawText.slice(prev.end, tok.start));

    if (isDateTimePair) {
      prev.end = tok.end;
    } else {
      merged.push({
        start: tok.start,
        end: tok.end,
        kind: tok.kind,
        ignoreKey: tok.ignoreKey,
      });
    }
  }

  const out: HighlightSegment[] = [];
  let cursor = 0;
  for (const seg of merged) {
    if (seg.start > cursor) {
      out.push({ text: rawText.slice(cursor, seg.start), kind: null });
    }
    out.push({
      text: rawText.slice(seg.start, seg.end),
      kind: seg.kind,
      ignoreKey: seg.ignoreKey,
    });
    cursor = seg.end;
  }
  if (cursor < rawText.length) {
    out.push({ text: rawText.slice(cursor), kind: null });
  }
  return out;
}
