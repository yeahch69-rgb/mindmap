const JST_TIMEZONE = 'Asia/Tokyo';

export function parseServerTimestamp(raw?: string | Date | null): Date | null {
  if (!raw) return null;
  if (raw instanceof Date) {
    return Number.isNaN(raw.getTime()) ? null : raw;
  }

  const trimmed = String(raw).trim();
  if (!trimmed) return null;

  if (/^\d{4}-\d{2}-\d{2} \d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
    const parsed = new Date(`${trimmed.replace(' ', 'T')}Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  if (/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(:\d{2}(\.\d+)?)?$/.test(trimmed)) {
    const parsed = new Date(`${trimmed}Z`);
    return Number.isNaN(parsed.getTime()) ? null : parsed;
  }

  const parsed = new Date(trimmed);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

export function formatJstTime(raw?: string | Date | null): string {
  const date = parseServerTimestamp(raw);
  if (!date) return '';
  return new Intl.DateTimeFormat('en-GB', {
    timeZone: JST_TIMEZONE,
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).format(date);
}

export function getJstDateKey(raw?: string | Date | null): string {
  const date = parseServerTimestamp(raw);
  if (!date) return '';
  return new Intl.DateTimeFormat('sv-SE', {
    timeZone: JST_TIMEZONE,
  }).format(date);
}

export function getJstNowParts(offsetDays = 0): {
  year: number;
  month: number;
  day: number;
  hours: number;
  minutes: number;
  seconds: number;
  dateStr: string;
  monthStr: string;
  timeStr: string;
  timeWithSecondsStr: string;
} {
  const jstMs = Date.now() + offsetDays * 24 * 60 * 60 * 1000 + 9 * 60 * 60 * 1000;
  const d = new Date(jstMs);
  const year = d.getUTCFullYear();
  const month = d.getUTCMonth() + 1;
  const day = d.getUTCDate();
  const hours = d.getUTCHours();
  const minutes = d.getUTCMinutes();
  const seconds = d.getUTCSeconds();
  const mm = String(month).padStart(2, '0');
  const dd = String(day).padStart(2, '0');
  const hh = String(hours).padStart(2, '0');
  const mi = String(minutes).padStart(2, '0');
  const ss = String(seconds).padStart(2, '0');
  return {
    year,
    month,
    day,
    hours,
    minutes,
    seconds,
    dateStr: `${year}-${mm}-${dd}`,
    monthStr: `${year}-${mm}`,
    timeStr: `${hh}:${mi}`,
    timeWithSecondsStr: `${hh}:${mi}:${ss}`,
  };
}

export function getJstTodayStr(): string {
  return getJstNowParts().dateStr;
}
