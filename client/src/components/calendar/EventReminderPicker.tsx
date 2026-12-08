import React, { useEffect, useState } from 'react';
import { AlertTriangle, Bell, CalendarClock, Plus, Repeat, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { RecurrenceType, SharedEventReminder } from '../../types/spaces';

export const SHARED_REMINDER_PRESETS = [0, 10, 30, 60, 1440, 4320, 10080] as const;
const MAX_RELATIVE_MINUTES = 365 * 24 * 60;
const MAX_OFFSET_DAYS = 365;
const MAX_REMINDERS = 20;

type TranslateFn = (ko: string, ja: string, en: string) => string;

export function resolveEventRemindersList(event?: {
  reminders?: SharedEventReminder[];
  reminder_minutes?: number | null;
} | null): SharedEventReminder[] {
  if (!event) return [];
  if (Array.isArray(event.reminders) && event.reminders.length > 0) {
    return sortReminders(event.reminders);
  }
  if (
    event.reminders === undefined &&
    event.reminder_minutes !== null &&
    event.reminder_minutes !== undefined
  ) {
    const n = Number(event.reminder_minutes);
    if (Number.isInteger(n) && n >= 0) {
      return [{ type: 'RELATIVE', minutes: n }];
    }
  }
  return [];
}

function reminderSortRank(r: SharedEventReminder): number {
  if (r.type === 'RELATIVE') return 0;
  if (r.type === 'OFFSET_TIME') return 1;
  return 2;
}

function sortReminders(list: SharedEventReminder[]): SharedEventReminder[] {
  return [...list].sort((a, b) => {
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
}

export function getSharedReminderKey(r: SharedEventReminder): string {
  if (r.type === 'RELATIVE') return `R:${r.minutes}`;
  if (r.type === 'OFFSET_TIME') return `O:${r.daysBefore}T${r.time}`;
  return `A:${r.date}T${r.time}`;
}

export function getRecurrenceShortLabel(recurrenceType: RecurrenceType | undefined, L: TranslateFn): string {
  if (recurrenceType === 'DAILY') return L('매일', '毎日', 'Daily');
  if (recurrenceType === 'WEEKLY') return L('매주', '毎週', 'Weekly');
  if (recurrenceType === 'MONTHLY') return L('매월', '毎月', 'Monthly');
  if (recurrenceType === 'YEARLY') return L('매년', '毎年', 'Yearly');
  return '';
}

export function formatSharedReminderLabel(rem: SharedEventReminder, L: TranslateFn): string {
  if (rem.type === 'ABSOLUTE') {
    return L(`지정 ${rem.date} ${rem.time}`, `指定 ${rem.date} ${rem.time}`, `${rem.date} ${rem.time}`);
  }
  if (rem.type === 'OFFSET_TIME') {
    const d = rem.daysBefore;
    if (d === 0) return L(`당일 ${rem.time}`, `当日 ${rem.time}`, `Same day ${rem.time}`);
    if (d === 1) return L(`하루 전 ${rem.time}`, `1日前 ${rem.time}`, `1 day before ${rem.time}`);
    if (d % 7 === 0) {
      const w = d / 7;
      return L(`${w}주 전 ${rem.time}`, `${w}週間前 ${rem.time}`, `${w}w before ${rem.time}`);
    }
    return L(`${d}일 전 ${rem.time}`, `${d}日前 ${rem.time}`, `${d}d before ${rem.time}`);
  }
  const min = rem.minutes;
  if (min === 0) return L('일정 시작 시각', '開始時刻', 'At start');
  if (min % (7 * 1440) === 0) {
    const w = min / (7 * 1440);
    return L(`${w}주 전`, `${w}週間前`, `${w}w before`);
  }
  if (min % 1440 === 0) {
    const d = min / 1440;
    return d === 1
      ? L('하루 전', '1日前', '1 day before')
      : L(`${d}일 전`, `${d}日前`, `${d}d before`);
  }
  if (min % 60 === 0) {
    const h = min / 60;
    return L(`${h}시간 전`, `${h}時間前`, `${h}h before`);
  }
  if (min > 60) {
    const h = Math.floor(min / 60);
    const m = min % 60;
    return L(`${h}시간 ${m}분 전`, `${h}時間${m}分前`, `${h}h ${m}m before`);
  }
  return L(`${min}분 전`, `${min}分前`, `${min}m before`);
}

function formatUtcDateYmd(dt: Date): string {
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  return `${y}-${m}-${d}`;
}

function formatUtcTimeHHMM(dt: Date): string {
  const h = String(dt.getUTCHours()).padStart(2, '0');
  const min = String(dt.getUTCMinutes()).padStart(2, '0');
  return `${h}:${min}`;
}

function diffCalendarDays(fromYmd: string, toYmd: string): number | null {
  const fm = String(fromYmd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = String(toYmd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!fm || !tm) return null;
  const fromMs = Date.UTC(Number(fm[1]), Number(fm[2]) - 1, Number(fm[3]));
  const toMs = Date.UTC(Number(tm[1]), Number(tm[2]) - 1, Number(tm[3]));
  return Math.round((toMs - fromMs) / 86400000);
}

function computeRelativeTriggerPreview(
  startDate: string,
  isAllDay: boolean,
  startTime: string,
  minutesBefore: number
): string | null {
  const dm = String(startDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dm) return null;
  const baseTime = isAllDay ? '09:00' : (startTime || '09:00');
  const tm = baseTime.match(/^(\d{1,2}):(\d{2})$/);
  if (!tm) return null;
  const baseMs = Date.UTC(
    Number(dm[1]),
    Number(dm[2]) - 1,
    Number(dm[3]),
    Number(tm[1]),
    Number(tm[2])
  );
  const trigger = new Date(baseMs - minutesBefore * 60000);
  return `${formatUtcDateYmd(trigger)} ${formatUtcTimeHHMM(trigger)}`;
}

function computeOffsetTimeTriggerPreview(
  startDate: string,
  daysBefore: number,
  time: string
): string | null {
  const dm = String(startDate || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  if (!dm) return null;
  const tm = String(time || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!tm) return null;
  const triggerDate = new Date(Date.UTC(Number(dm[1]), Number(dm[2]) - 1, Number(dm[3]) - daysBefore));
  return `${formatUtcDateYmd(triggerDate)} ${String(Number(tm[1])).padStart(2, '0')}:${tm[2]}`;
}

interface EventReminderPickerProps {
  reminders: SharedEventReminder[];
  onChange: (next: SharedEventReminder[]) => void;
  startDate: string;
  startTime: string;
  isAllDay: boolean;
  recurrenceType?: RecurrenceType;
  isSubEvent?: boolean;
}

export const EventReminderPicker: React.FC<EventReminderPickerProps> = ({
  reminders,
  onChange,
  startDate,
  startTime,
  isAllDay,
  recurrenceType = 'NONE',
  isSubEvent = false,
}) => {
  const { L } = useLanguage();
  const isRecurring = recurrenceType !== 'NONE';
  const recShortLabel = getRecurrenceShortLabel(recurrenceType, L);

  const [relAmount, setRelAmount] = useState('');
  const [relUnit, setRelUnit] = useState<'min' | 'hour' | 'day'>('min');
  const [customTimeMode, setCustomTimeMode] = useState<'OFFSET_TIME' | 'ABSOLUTE'>(
    isRecurring ? 'OFFSET_TIME' : 'ABSOLUTE'
  );
  const [offsetDaysPreset, setOffsetDaysPreset] = useState<string>('0');
  const [offsetDaysCustom, setOffsetDaysCustom] = useState('5');
  const [offsetTime, setOffsetTime] = useState(isAllDay ? '09:00' : (startTime || '09:00'));
  const [absDate, setAbsDate] = useState(startDate || '');
  const [absTime, setAbsTime] = useState(isAllDay ? '09:00' : (startTime || '09:00'));
  const [validationMsg, setValidationMsg] = useState('');

  useEffect(() => {
    setAbsDate(startDate || '');
  }, [startDate]);

  useEffect(() => {
    const nextTime = isAllDay ? '09:00' : (startTime || '09:00');
    setAbsTime(nextTime);
    setOffsetTime(nextTime);
  }, [isAllDay, startTime]);

  useEffect(() => {
    setCustomTimeMode(isRecurring ? 'OFFSET_TIME' : 'ABSOLUTE');
  }, [isRecurring]);

  const addReminder = (rem: SharedEventReminder) => {
    setValidationMsg('');
    const k = getSharedReminderKey(rem);
    if (reminders.some((r) => getSharedReminderKey(r) === k)) return;
    if (reminders.length >= MAX_REMINDERS) {
      setValidationMsg(
        L(
          `리마인더는 최대 ${MAX_REMINDERS}개까지 등록할 수 있습니다.`,
          `リマインダーは最大${MAX_REMINDERS}件まで登録できます。`,
          `Up to ${MAX_REMINDERS} reminders allowed.`
        )
      );
      return;
    }
    onChange(sortReminders([...reminders, rem]));
  };

  const togglePreset = (minutes: number) => {
    setValidationMsg('');
    const key = `R:${minutes}`;
    if (reminders.some((r) => getSharedReminderKey(r) === key)) {
      onChange(reminders.filter((r) => getSharedReminderKey(r) !== key));
    } else {
      addReminder({ type: 'RELATIVE', minutes });
    }
  };

  const removeReminder = (target: SharedEventReminder) => {
    const k = getSharedReminderKey(target);
    onChange(reminders.filter((r) => getSharedReminderKey(r) !== k));
  };

  const convertAbsoluteToOffsetTime = (
    target: { type: 'ABSOLUTE'; date: string; time: string },
    daysBefore: number
  ) => {
    const targetKey = getSharedReminderKey(target);
    const converted: SharedEventReminder = { type: 'OFFSET_TIME', daysBefore, time: target.time };
    const convertedKey = getSharedReminderKey(converted);
    const filtered = reminders.filter((r) => {
      const k = getSharedReminderKey(r);
      return k !== targetKey && k !== convertedKey;
    });
    onChange(sortReminders([...filtered, converted]));
  };

  const handleAddCustomRelative = () => {
    const trimmed = relAmount.trim();
    if (!trimmed) return;
    const n = Number(trimmed);
    if (!Number.isInteger(n) || n < 0) {
      setValidationMsg(
        L('0 이상의 정수를 입력해 주세요.', '0以上の整数を入力してください。', 'Enter a non-negative integer.')
      );
      return;
    }
    const multiplier = relUnit === 'day' ? 1440 : relUnit === 'hour' ? 60 : 1;
    const totalMinutes = n * multiplier;
    if (totalMinutes > MAX_RELATIVE_MINUTES) {
      setValidationMsg(
        L('최대 365일 전까지 설정할 수 있습니다.', '最大365日前まで設定できます。', 'Max is 365 days before.')
      );
      return;
    }
    addReminder({ type: 'RELATIVE', minutes: totalMinutes });
    setRelAmount('');
  };

  const handleAddOffsetTime = () => {
    const t = offsetTime.trim();
    if (!/^\d{2}:\d{2}$/.test(t)) {
      setValidationMsg(
        L('알림 시각을 입력해 주세요.', '通知時刻を入力してください。', 'Please select a reminder time.')
      );
      return;
    }
    const rawDays = offsetDaysPreset === 'custom' ? offsetDaysCustom.trim() : offsetDaysPreset;
    const d = Number(rawDays);
    if (!Number.isInteger(d) || d < 0 || d > MAX_OFFSET_DAYS) {
      setValidationMsg(
        L(
          `0~${MAX_OFFSET_DAYS}일 범위의 정수를 입력해 주세요.`,
          `0〜${MAX_OFFSET_DAYS}日の整数を入力してください。`,
          `Enter an integer between 0 and ${MAX_OFFSET_DAYS} days.`
        )
      );
      return;
    }
    addReminder({ type: 'OFFSET_TIME', daysBefore: d, time: t });
  };

  const handleAddAbsolute = () => {
    const d = absDate.trim();
    const t = absTime.trim();
    if (!/^\d{4}-\d{2}-\d{2}$/.test(d) || !/^\d{2}:\d{2}$/.test(t)) {
      setValidationMsg(
        L('날짜와 시각을 모두 입력해 주세요.', '日付と時刻を両方入力してください。', 'Please select both date and time.')
      );
      return;
    }
    addReminder({ type: 'ABSOLUTE', date: d, time: t });
  };

  const hasAbsoluteOnRecurring = isRecurring && reminders.some((r) => r.type === 'ABSOLUTE');

  return (
    <div className="p-3 rounded-xl border border-ivory-300 bg-ivory-50/70 space-y-2.5">
      {/* Header */}
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <label className="text-xs font-bold text-charcoal-700 flex items-center gap-1.5">
          <Bell className="w-3.5 h-3.5 text-forest-700" />
          <span>{L('푸시 알림 리마인더 (복수 지정)', 'リマインダー通知 (複数指定可)', 'Reminder Push (Multiple)')}</span>
        </label>
        <div className="flex items-center gap-1.5">
          <span className="text-[11px] font-semibold text-forest-800 bg-forest-50 border border-forest-200 px-2 py-0.5 rounded-full">
            {reminders.length > 0
              ? L(`${reminders.length}개 설정됨`, `${reminders.length}件設定中`, `${reminders.length} active`)
              : L('알림 없음', '通知なし', 'No reminders')}
          </span>
          {reminders.length > 0 && (
            <button
              type="button"
              onClick={() => onChange([])}
              className="text-[11px] font-semibold text-charcoal-500 hover:text-red-600 transition-colors"
            >
              {L('전체 해제', '全解除', 'Clear all')}
            </button>
          )}
        </div>
      </div>

      {/* Recurring Reminder Reassurance Banner */}
      {isRecurring && (
        <div className="flex items-start gap-2 px-2.5 py-2 rounded-lg bg-emerald-50/90 border border-emerald-200 text-[11px] text-emerald-900">
          <Repeat className="w-3.5 h-3.5 text-emerald-700 shrink-0 mt-0.5" />
          <span>
            {isSubEvent
              ? L(
                  `${recShortLabel} 반복 일정의 소일정입니다. 상대 시간 및 '매 회차 시각' 알림은 ${recShortLabel} 반복 회차마다 자동 발송됩니다.`,
                  `${recShortLabel}繰り返し予定の詳細予定です。相対時間および「各回の時刻」通知は${recShortLabel}の繰り返しごとに自動送信されます。`,
                  `Sub-event of a ${recShortLabel.toLowerCase()} recurring event. Relative & per-occurrence time reminders fire automatically on every occurrence.`
                )
              : L(
                  `${recShortLabel} 반복 일정입니다. 상대 시간 알림과 '매 회차 시각' 알림은 ${recShortLabel} 반복 날짜마다 자동 발송됩니다.`,
                  `${recShortLabel}繰り返し予定です。相対時間通知と「各回の時刻」通知は${recShortLabel}の繰り返し日ごとに自動送信されます。`,
                  `${recShortLabel} recurring event. Relative & per-occurrence time reminders automatically fire for every occurrence.`
                )}
          </span>
        </div>
      )}

      {/* Preset One-Click Toggle Chips */}
      <div className="flex flex-wrap items-center gap-1.5">
        {SHARED_REMINDER_PRESETS.map((mins) => {
          const active = reminders.some((r) => r.type === 'RELATIVE' && r.minutes === mins);
          const label = formatSharedReminderLabel({ type: 'RELATIVE', minutes: mins }, L);
          return (
            <button
              key={mins}
              type="button"
              onClick={() => togglePreset(mins)}
              aria-pressed={active}
              className={`px-2.5 py-1 rounded-lg text-[11px] font-semibold border transition-colors ${
                active
                  ? 'bg-forest-800 text-white border-forest-800 shadow-2xs'
                  : 'bg-white text-charcoal-700 border-ivory-300 hover:bg-ivory-100'
              }`}
            >
              {label}
            </button>
          );
        })}
      </div>

      {/* Manual Timing Inputs: Custom Relative + Offset-Time / Exact Date */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 pt-0.5">
        {/* Custom Relative (N min/hour/day before) */}
        <div className="flex flex-col justify-end gap-1 min-w-0">
          <span className="text-[10px] font-bold text-charcoal-500">
            {isRecurring
              ? L('상대 시간 직접 입력 (매 회차 반복)', '相対時間を直接入力 (毎回繰り返し)', 'Custom relative (repeats every occurrence)')
              : L('상대 시간 직접 입력', '相対時間を直接入力', 'Custom relative offset')}
          </span>
          <div className="flex items-center gap-1.5 min-w-0">
            <input
              type="number"
              min={0}
              max={relUnit === 'day' ? 365 : relUnit === 'hour' ? 8760 : MAX_RELATIVE_MINUTES}
              step={1}
              value={relAmount}
              onChange={(e) => setRelAmount(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                  e.preventDefault();
                  handleAddCustomRelative();
                }
              }}
              placeholder={L('직접 입력 (예: 15)', '数値入力 (例: 15)', 'Custom (e.g. 15)')}
              className="w-24 sm:flex-1 min-w-0 px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
            />
            <select
              value={relUnit}
              onChange={(e) => setRelUnit(e.target.value as 'min' | 'hour' | 'day')}
              className="px-2 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white shrink-0"
            >
              <option value="min">{L('분 전', '分前', 'min before')}</option>
              <option value="hour">{L('시간 전', '時間前', 'hr before')}</option>
              <option value="day">{L('일 전', '日前', 'day before')}</option>
            </select>
            <button
              type="button"
              onClick={handleAddCustomRelative}
              className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-forest-700 bg-white text-forest-800 hover:bg-forest-50 text-xs font-bold shrink-0 transition-colors"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{L('추가', '追加', 'Add')}</span>
            </button>
          </div>
        </div>

        {/* Right Side: Per-Occurrence Fixed Time (OFFSET_TIME) vs One-Time Exact Date (ABSOLUTE) */}
        <div className="flex flex-col gap-1 min-w-0">
          <div className="flex items-center justify-between gap-1">
            <div className="inline-flex items-center rounded-md bg-ivory-200/80 p-0.5">
              <button
                type="button"
                onClick={() => setCustomTimeMode('OFFSET_TIME')}
                className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                  customTimeMode === 'OFFSET_TIME'
                    ? 'bg-white text-forest-900 shadow-2xs'
                    : 'text-charcoal-600 hover:text-charcoal-900'
                }`}
              >
                {isRecurring
                  ? L('매 회차 시각 (반복)', '各回の時刻 (繰り返し)', 'Each occurrence time')
                  : L('N일 전 특정 시각', 'N日前の指定時刻', 'Day offset + time')}
              </button>
              <button
                type="button"
                onClick={() => setCustomTimeMode('ABSOLUTE')}
                className={`px-2 py-0.5 rounded text-[10px] font-bold transition-colors ${
                  customTimeMode === 'ABSOLUTE'
                    ? 'bg-white text-forest-900 shadow-2xs'
                    : 'text-charcoal-600 hover:text-charcoal-900'
                }`}
              >
                {isRecurring
                  ? L('특정 날짜 (1회만)', '特定日 (1回のみ)', 'Fixed date (1x)')
                  : L('날짜·시각 지정', '日時指定', 'Exact date & time')}
              </button>
            </div>
          </div>

          {customTimeMode === 'OFFSET_TIME' ? (
            <div className="flex items-center gap-1.5 min-w-0">
              <select
                value={offsetDaysPreset}
                onChange={(e) => setOffsetDaysPreset(e.target.value)}
                aria-label={L('며칠 전', '何日前', 'Days before')}
                className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
              >
                <option value="0">{L('당일', '当日', 'Same day')}</option>
                <option value="1">{L('1일 전', '1日前', '1 day before')}</option>
                <option value="2">{L('2일 전', '2日前', '2 days before')}</option>
                <option value="3">{L('3일 전', '3日前', '3 days before')}</option>
                <option value="7">{L('1주 전 (7일)', '1週間前 (7日)', '1 week before')}</option>
                <option value="custom">{L('직접 N일 전', '日数入力', 'Custom days')}</option>
              </select>
              {offsetDaysPreset === 'custom' && (
                <div className="flex items-center gap-1 shrink-0">
                  <input
                    type="number"
                    min={0}
                    max={MAX_OFFSET_DAYS}
                    step={1}
                    value={offsetDaysCustom}
                    onChange={(e) => setOffsetDaysCustom(e.target.value)}
                    aria-label={L('일 수 입력', '日数入力', 'Custom days before')}
                    className="w-14 px-2 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
                  />
                  <span className="text-[11px] font-semibold text-charcoal-600">{L('일 전', '日前', 'd')}</span>
                </div>
              )}
              <input
                type="time"
                value={offsetTime}
                onChange={(e) => setOffsetTime(e.target.value)}
                aria-label={L('매 회차 알림 시각', '各回の通知時刻', 'Per-occurrence reminder time')}
                className="w-28 shrink-0 px-2 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
              />
              <button
                type="button"
                onClick={handleAddOffsetTime}
                title={L('매 회차 지정 시각 알림 추가', '各回の指定時刻通知を追加', 'Add per-occurrence time reminder')}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-forest-700 bg-white text-forest-800 hover:bg-forest-50 text-xs font-bold shrink-0 transition-colors"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{L('추가', '追加', 'Add')}</span>
              </button>
            </div>
          ) : (
            <div className="space-y-1">
              <div className="flex items-center gap-1.5 min-w-0">
                <input
                  type="date"
                  value={absDate}
                  onChange={(e) => setAbsDate(e.target.value)}
                  aria-label={L('직접 지정 날짜', '指定日付', 'Custom reminder date')}
                  className="flex-1 min-w-0 px-2 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
                />
                <input
                  type="time"
                  value={absTime}
                  onChange={(e) => setAbsTime(e.target.value)}
                  aria-label={L('직접 지정 시각', '指定時刻', 'Custom reminder time')}
                  className="w-28 shrink-0 px-2 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
                />
                <button
                  type="button"
                  onClick={handleAddAbsolute}
                  title={L('특정 날짜·시각 알림 추가', '指定日時の通知を追加', 'Add exact date/time reminder')}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg border border-forest-700 bg-white text-forest-800 hover:bg-forest-50 text-xs font-bold shrink-0 transition-colors"
                >
                  <CalendarClock className="w-3.5 h-3.5" />
                  <span>{L('지정', '指定', 'Set')}</span>
                </button>
              </div>
              {isRecurring && (
                <p className="text-[10px] font-semibold text-amber-800 flex items-center gap-1">
                  <AlertTriangle className="w-3 h-3 shrink-0" />
                  <span>
                    {L(
                      '반복 일정이어도 특정 날짜 지정 알림은 선택한 날짜에 1회만 발송됩니다.',
                      '繰り返し予定でも特定日指定は選んだ日付に1回のみ送信されます。',
                      'Even on recurring events, a fixed-date reminder fires only once on that date.'
                    )}
                  </span>
                </p>
              )}
            </div>
          )}
        </div>
      </div>

      {validationMsg && (
        <p className="text-[11px] font-semibold text-rose-700">{validationMsg}</p>
      )}

      {/* Active Reminders List with Trigger Preview */}
      {reminders.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {reminders.map((rem) => {
            const key = getSharedReminderKey(rem);
            const label = formatSharedReminderLabel(rem, L);
            const preview =
              rem.type === 'RELATIVE'
                ? computeRelativeTriggerPreview(startDate, isAllDay, startTime, rem.minutes)
                : rem.type === 'OFFSET_TIME'
                  ? computeOffsetTimeTriggerPreview(startDate, rem.daysBefore, rem.time)
                  : null;
            const isOneTimeOnRecurring = isRecurring && rem.type === 'ABSOLUTE';
            const convertibleDaysBefore =
              isOneTimeOnRecurring && rem.type === 'ABSOLUTE'
                ? (() => {
                    const diff = diffCalendarDays(rem.date, startDate);
                    return diff !== null && diff >= 0 && diff <= MAX_OFFSET_DAYS ? diff : null;
                  })()
                : null;

            return (
              <span
                key={key}
                className={`inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full border text-[11px] font-semibold flex-wrap ${
                  isOneTimeOnRecurring
                    ? 'bg-amber-50 border-amber-300 text-amber-950'
                    : 'bg-forest-50 border-forest-200 text-forest-900'
                }`}
              >
                {rem.type === 'ABSOLUTE' ? (
                  <CalendarClock
                    className={`w-3 h-3 shrink-0 ${isOneTimeOnRecurring ? 'text-amber-700' : 'text-forest-700'}`}
                  />
                ) : rem.type === 'OFFSET_TIME' ? (
                  <CalendarClock className="w-3 h-3 text-forest-700 shrink-0" />
                ) : (
                  <Bell className="w-3 h-3 text-forest-700 shrink-0" />
                )}
                <span>{label}</span>
                {preview && (
                  <span className="font-mono text-forest-700/80">
                    · {isRecurring ? L(`첫 알림 ${preview}`, `初回 ${preview}`, `1st ${preview}`) : preview}
                  </span>
                )}
                {isRecurring && rem.type !== 'ABSOLUTE' && (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                    <Repeat className="w-2.5 h-2.5" />
                    {L(`${recShortLabel} 반복`, `${recShortLabel}`, recShortLabel)}
                  </span>
                )}
                {isOneTimeOnRecurring && rem.type === 'ABSOLUTE' && (
                  <>
                    <span className="px-1.5 py-0.5 rounded-full bg-amber-200/80 text-amber-950 text-[10px] font-bold">
                      {L('1회만 발송', '1回のみ', 'One-time')}
                    </span>
                    {convertibleDaysBefore !== null && (
                      <button
                        type="button"
                        onClick={() => convertAbsoluteToOffsetTime(rem, convertibleDaysBefore)}
                        className="px-1.5 py-0.5 rounded-full bg-white border border-amber-400 text-amber-900 hover:bg-amber-100 text-[10px] font-bold transition-colors"
                      >
                        {L('매 회차로 전환', '毎回に変更', 'Make recurring')}
                      </button>
                    )}
                  </>
                )}
                <button
                  type="button"
                  onClick={() => removeReminder(rem)}
                  title={L('리마인더 삭제', 'リマインダー削除', 'Remove reminder')}
                  aria-label={L('리마인더 삭제', 'リマインダー削除', 'Remove reminder')}
                  className={`p-0.5 rounded-full transition-colors ${
                    isOneTimeOnRecurring
                      ? 'hover:bg-amber-200/70 text-amber-800 hover:text-red-600'
                      : 'hover:bg-forest-200/70 text-forest-700 hover:text-red-600'
                  }`}
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      {hasAbsoluteOnRecurring && (
        <p className="text-[11px] font-semibold text-amber-800 flex items-start gap-1">
          <AlertTriangle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
          <span>
            {L(
              '노란색으로 표시된 지정 날짜 알림은 반복되지 않고 해당 날짜에 1회만 울립니다. 매 회차 반복 알림은 \'매 회차로 전환\'을 누르거나 상대 시간·매 회차 시각으로 추가해 주세요.',
              '黄色の指定日通知は繰り返されず、その日付に1回のみ送信されます。毎回通知するには「毎回に変更」を押すか、相対時間・各回の時刻で追加してください。',
              'Amber fixed-date reminders fire only once. Click "Make recurring" or add a relative / per-occurrence time reminder so it repeats.'
            )}
          </span>
        </p>
      )}

      <p className="text-[11px] text-charcoal-500">
        {isAllDay
          ? L(
              '※ 하루 종일 일정의 상대 시간 알림은 오전 09:00(JST) 기준이며, 매 회차 시각·날짜 지정 알림은 지정한 시각(JST) 그대로 발송됩니다.',
              '※ 終日予定の相対時間通知は午前09:00(JST)基準、各回の時刻・日時指定通知は指定時刻(JST)にそのまま送信されます。',
              '* Relative reminders for all-day events use 09:00 JST; per-occurrence time and exact date/time reminders fire at the chosen JST time.'
            )
          : L(
              '※ 설정한 타이밍(JST 기준)에 선택된 참여자에게 푸시 알림이 발송됩니다.',
              '※ 設定したタイミング(JST基準)に選択された参加者へプッシュ通知が送信されます。',
              '* Sent to selected attendees at each scheduled JST timing.'
            )}
      </p>
    </div>
  );
};
