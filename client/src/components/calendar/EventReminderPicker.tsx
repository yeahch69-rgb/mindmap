import React, { useEffect, useState } from 'react';
import { Bell, CalendarClock, Plus, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { SharedEventReminder } from '../../types/spaces';

export const SHARED_REMINDER_PRESETS = [0, 10, 30, 60, 1440, 4320, 10080] as const;
const MAX_RELATIVE_MINUTES = 365 * 24 * 60;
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

function sortReminders(list: SharedEventReminder[]): SharedEventReminder[] {
  return [...list].sort((a, b) => {
    if (a.type === 'RELATIVE' && b.type === 'RELATIVE') return a.minutes - b.minutes;
    if (a.type === 'RELATIVE') return -1;
    if (b.type === 'RELATIVE') return 1;
    return `${a.date}T${a.time}`.localeCompare(`${b.date}T${b.time}`);
  });
}

function reminderKey(r: SharedEventReminder): string {
  return r.type === 'RELATIVE' ? `R:${r.minutes}` : `A:${r.date}T${r.time}`;
}

export function formatSharedReminderLabel(rem: SharedEventReminder, L: TranslateFn): string {
  if (rem.type === 'ABSOLUTE') {
    return L(`지정 ${rem.date} ${rem.time}`, `指定 ${rem.date} ${rem.time}`, `${rem.date} ${rem.time}`);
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
  const ymd = trigger.toISOString().slice(0, 10);
  const hhmm = trigger.toISOString().slice(11, 16);
  return `${ymd} ${hhmm}`;
}

interface EventReminderPickerProps {
  reminders: SharedEventReminder[];
  onChange: (next: SharedEventReminder[]) => void;
  startDate: string;
  startTime: string;
  isAllDay: boolean;
}

export const EventReminderPicker: React.FC<EventReminderPickerProps> = ({
  reminders,
  onChange,
  startDate,
  startTime,
  isAllDay,
}) => {
  const { L } = useLanguage();
  const [relAmount, setRelAmount] = useState('');
  const [relUnit, setRelUnit] = useState<'min' | 'hour' | 'day'>('min');
  const [absDate, setAbsDate] = useState(startDate || '');
  const [absTime, setAbsTime] = useState(isAllDay ? '09:00' : (startTime || '09:00'));
  const [validationMsg, setValidationMsg] = useState('');

  useEffect(() => {
    setAbsDate(startDate || '');
  }, [startDate]);

  useEffect(() => {
    setAbsTime(isAllDay ? '09:00' : (startTime || '09:00'));
  }, [isAllDay, startTime]);

  const addReminder = (rem: SharedEventReminder) => {
    setValidationMsg('');
    const k = reminderKey(rem);
    if (reminders.some((r) => reminderKey(r) === k)) return;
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
    if (reminders.some((r) => reminderKey(r) === key)) {
      onChange(reminders.filter((r) => reminderKey(r) !== key));
    } else {
      addReminder({ type: 'RELATIVE', minutes });
    }
  };

  const removeReminder = (target: SharedEventReminder) => {
    const k = reminderKey(target);
    onChange(reminders.filter((r) => reminderKey(r) !== k));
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

      {/* Manual Timing Inputs: Custom Relative + Exact Date/Time */}
      <div className="grid grid-cols-1 lg:grid-cols-2 gap-2 pt-0.5">
        {/* Custom Relative (N min/hour/day before) */}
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

        {/* Custom Exact Date + Time (JST) */}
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
      </div>

      {validationMsg && (
        <p className="text-[11px] font-semibold text-rose-700">{validationMsg}</p>
      )}

      {/* Active Reminders List with Trigger Preview */}
      {reminders.length > 0 && (
        <div className="flex flex-wrap gap-1.5 pt-1">
          {reminders.map((rem) => {
            const key = reminderKey(rem);
            const label = formatSharedReminderLabel(rem, L);
            const preview =
              rem.type === 'RELATIVE'
                ? computeRelativeTriggerPreview(startDate, isAllDay, startTime, rem.minutes)
                : null;
            return (
              <span
                key={key}
                className="inline-flex items-center gap-1.5 pl-2.5 pr-1.5 py-1 rounded-full bg-forest-50 border border-forest-200 text-forest-900 text-[11px] font-semibold"
              >
                {rem.type === 'ABSOLUTE' ? (
                  <CalendarClock className="w-3 h-3 text-forest-700 shrink-0" />
                ) : (
                  <Bell className="w-3 h-3 text-forest-700 shrink-0" />
                )}
                <span>{label}</span>
                {preview && (
                  <span className="font-mono text-forest-700/80">· {preview}</span>
                )}
                <button
                  type="button"
                  onClick={() => removeReminder(rem)}
                  title={L('리마인더 삭제', 'リマインダー削除', 'Remove reminder')}
                  aria-label={L('리마인더 삭제', 'リマインダー削除', 'Remove reminder')}
                  className="p-0.5 rounded-full hover:bg-forest-200/70 text-forest-700 hover:text-red-600 transition-colors"
                >
                  <X className="w-3 h-3" />
                </button>
              </span>
            );
          })}
        </div>
      )}

      <p className="text-[11px] text-charcoal-500">
        {isAllDay
          ? L(
              '※ 하루 종일 일정의 상대 시간 알림은 오전 09:00(JST) 기준이며, 날짜·시각을 직접 지정한 알림은 지정한 시각 그대로 발송됩니다.',
              '※ 終日予定の相対時間通知は午前09:00(JST)基準、日時指定通知は指定時刻にそのまま送信されます。',
              '* Relative reminders for all-day events use 09:00 JST; exact date/time reminders fire at the chosen JST time.'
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
