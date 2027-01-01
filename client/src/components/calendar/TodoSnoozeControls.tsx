import React, { useMemo, useState } from 'react';
import { CalendarClock, Check, Clock, SlidersHorizontal } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { TodoSnoozePreset, TodoSnoozeRequest } from '../../types/spaces';
import { addDaysYmd } from '../../utils/calendarUtils';
import { formatSnoozeUntilShort, getNowJstContext } from '../../utils/todoEventUtils';

type CustomSnoozeMode = 'relative' | 'datetime';
type RelativeUnit = 'minutes' | 'hours' | 'days';

const MAX_SNOOZE_MINUTES = 365 * 1440;

function epochMinToJstShort(epochMin: number): string {
  const dayEpochMin = Math.floor(epochMin / 1440) * 1440;
  const minOfDay = ((epochMin % 1440) + 1440) % 1440;
  const dt = new Date(dayEpochMin * 60000);
  const y = dt.getUTCFullYear();
  const m = String(dt.getUTCMonth() + 1).padStart(2, '0');
  const d = String(dt.getUTCDate()).padStart(2, '0');
  const hh = String(Math.floor(minOfDay / 60)).padStart(2, '0');
  const mm = String(minOfDay % 60).padStart(2, '0');
  return `${y}-${m}-${d} ${hh}:${mm}`;
}

function parseYmdTimeToEpochMin(ymd: string, hhmm: string): number | null {
  const dm = String(ymd || '').trim().match(/^(\d{4})-(\d{2})-(\d{2})$/);
  const tm = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!dm || !tm) return null;
  const y = Number(dm[1]);
  const mo = Number(dm[2]);
  const d = Number(dm[3]);
  const h = Number(tm[1]);
  const mi = Number(tm[2]);
  if (mo < 1 || mo > 12 || d < 1 || d > 31 || h < 0 || h > 23 || mi < 0 || mi > 59) return null;
  const utc = Date.UTC(y, mo - 1, d);
  const check = new Date(utc);
  if (check.getUTCFullYear() !== y || check.getUTCMonth() !== mo - 1 || check.getUTCDate() !== d) {
    return null;
  }
  return Math.floor(utc / 60000) + h * 60 + mi;
}

function getNextMondayYmd(todayYmd: string): string {
  const [y, m, d] = todayYmd.split('-').map(Number);
  const dow = new Date(Date.UTC(y, (m || 1) - 1, d || 1)).getUTCDay(); // 0=Sun, 1=Mon...
  const daysUntilNextMon = dow === 0 ? 1 : 8 - dow;
  return addDaysYmd(todayYmd, daysUntilNextMon);
}

function getDefaultDateTimeInputs(): { date: string; time: string } {
  const now = getNowJstContext();
  // Default to +60 min rounded up to next 5-minute mark in JST
  const targetEpochMin = Math.ceil((now.nowEpochMin + 60) / 5) * 5;
  const short = epochMinToJstShort(targetEpochMin);
  const [date, time] = short.split(' ');
  return { date, time };
}

interface TodoSnoozeControlsProps {
  disabled?: boolean;
  onSnooze: (req: TodoSnoozeRequest) => void | Promise<void>;
  prefix?: React.ReactNode;
  compact?: boolean;
  className?: string;
}

export const TodoSnoozeControls: React.FC<TodoSnoozeControlsProps> = ({
  disabled = false,
  onSnooze,
  prefix,
  compact = false,
  className = '',
}) => {
  const { L } = useLanguage();
  const [customOpen, setCustomOpen] = useState(false);
  const [mode, setMode] = useState<CustomSnoozeMode>('relative');
  const [unit, setUnit] = useState<RelativeUnit>('minutes');
  const [amountInput, setAmountInput] = useState<string>('15');
  const [targetDate, setTargetDate] = useState<string>(() => getDefaultDateTimeInputs().date);
  const [targetTime, setTargetTime] = useState<string>(() => getDefaultDateTimeInputs().time);

  const nowCtx = getNowJstContext();

  const toggleCustomOpen = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!customOpen) {
      const def = getDefaultDateTimeInputs();
      setTargetDate(def.date);
      setTargetTime(def.time);
    }
    setCustomOpen((prev) => !prev);
  };

  const handleSelectUnit = (nextUnit: RelativeUnit) => {
    setUnit(nextUnit);
    if (nextUnit === 'minutes') setAmountInput('15');
    else if (nextUnit === 'hours') setAmountInput('2');
    else setAmountInput('1');
  };

  const relativeCalc = useMemo(() => {
    const raw = Number(amountInput);
    if (!Number.isFinite(raw) || !Number.isInteger(raw) || raw < 1) {
      return { valid: false, totalMinutes: 0, preview: '', error: L('1 이상의 정수를 입력해주세요.', '1以上の整数を入力してください。', 'Enter a whole number ≥ 1.') };
    }
    const multiplier = unit === 'days' ? 1440 : unit === 'hours' ? 60 : 1;
    const totalMinutes = raw * multiplier;
    if (totalMinutes > MAX_SNOOZE_MINUTES) {
      return { valid: false, totalMinutes: 0, preview: '', error: L('최대 1년 이내로 설정해주세요.', '最大1年以内で設定してください。', 'Maximum is 1 year.') };
    }
    const targetShort = epochMinToJstShort(nowCtx.nowEpochMin + totalMinutes);
    return { valid: true, totalMinutes, preview: formatSnoozeUntilShort(targetShort), error: '' };
  }, [amountInput, unit, nowCtx.nowEpochMin, L]);

  const dateTimeCalc = useMemo(() => {
    const epochMin = parseYmdTimeToEpochMin(targetDate, targetTime);
    if (epochMin === null) {
      return { valid: false, until: '', preview: '', error: L('날짜와 시간을 모두 선택해주세요.', '日付と時刻を選択してください。', 'Select both date and time.') };
    }
    if (epochMin <= nowCtx.nowEpochMin) {
      return { valid: false, until: '', preview: '', error: L('현재 시각 이후로 지정해주세요.', '現在時刻より後を指定してください。', 'Choose a time in the future.') };
    }
    if (epochMin > nowCtx.nowEpochMin + MAX_SNOOZE_MINUTES) {
      return { valid: false, until: '', preview: '', error: L('최대 1년 이내의 날짜만 지정할 수 있습니다.', '最大1年以内の日時を指定してください。', 'Maximum is 1 year ahead.') };
    }
    const until = epochMinToJstShort(epochMin);
    return { valid: true, until, preview: formatSnoozeUntilShort(until), error: '' };
  }, [targetDate, targetTime, nowCtx.nowEpochMin, L]);

  const handleApplyCustom = async (e: React.MouseEvent | React.FormEvent) => {
    e.preventDefault();
    e.stopPropagation();
    if (disabled) return;

    if (mode === 'relative') {
      if (!relativeCalc.valid) return;
      setCustomOpen(false);
      await onSnooze({ minutes: relativeCalc.totalMinutes });
    } else {
      if (!dateTimeCalc.valid) return;
      setCustomOpen(false);
      await onSnooze({ until: dateTimeCalc.until });
    }
  };

  const quickRelativeChips: Array<{ value: number; label: string }> =
    unit === 'minutes'
      ? [
          { value: 5, label: L('5분', '5分', '5m') },
          { value: 15, label: L('15분', '15分', '15m') },
          { value: 20, label: L('20분', '20分', '20m') },
          { value: 45, label: L('45분', '45分', '45m') },
          { value: 90, label: L('90분', '90分', '90m') },
        ]
      : unit === 'hours'
        ? [
            { value: 2, label: L('2시간', '2時間', '2h') },
            { value: 3, label: L('3시간', '3時間', '3h') },
            { value: 6, label: L('6시간', '6時間', '6h') },
            { value: 12, label: L('12시간', '12時間', '12h') },
          ]
        : [
            { value: 1, label: L('1일', '1日', '1d') },
            { value: 2, label: L('2일', '2日', '2d') },
            { value: 3, label: L('3일', '3日', '3d') },
            { value: 7, label: L('7일', '7日', '7d') },
          ];

  const tomorrowYmd = addDaysYmd(nowCtx.todayStr, 1);
  const nextMondayYmd = getNextMondayYmd(nowCtx.todayStr);
  const quickDateTimeChips: Array<{ date: string; time: string; label: string }> = [
    ...(nowCtx.nowMinOfDay < 19 * 60
      ? [{ date: nowCtx.todayStr, time: '19:00', label: L('오늘 19:00', '今日 19:00', 'Today 19:00') }]
      : []),
    ...(nowCtx.nowMinOfDay < 21 * 60
      ? [{ date: nowCtx.todayStr, time: '21:00', label: L('오늘 21:00', '今日 21:00', 'Today 21:00') }]
      : []),
    { date: tomorrowYmd, time: '09:00', label: L('내일 09:00', '明日 09:00', 'Tmrw 09:00') },
    { date: tomorrowYmd, time: '14:00', label: L('내일 14:00', '明日 14:00', 'Tmrw 14:00') },
    { date: nextMondayYmd, time: '09:00', label: L('다음 주 월 09:00', '来週月 09:00', 'Next Mon 09:00') },
  ];

  const presetBtnClass = compact
    ? 'px-2 py-1 rounded-lg bg-white hover:bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-950 transition disabled:opacity-50'
    : 'px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-950 transition disabled:opacity-50';

  return (
    <div onClick={(e) => e.stopPropagation()} className={`space-y-2 ${className}`}>
      <div className="flex flex-wrap items-center gap-1.5">
        {prefix}
        {(
          [
            ['10m', L('10분', '10分', '10m')],
            ['30m', L('30분', '30分', '30m')],
            ['60m', L('1시간', '1時間', '1h')],
            ['tomorrow_9am', L('내일 09:00', '明日 09:00', 'Tomorrow 09:00')],
          ] as Array<[TodoSnoozePreset, string]>
        ).map(([preset, label]) => (
          <button
            key={preset}
            type="button"
            disabled={disabled}
            onClick={(e) => {
              e.stopPropagation();
              setCustomOpen(false);
              void onSnooze({ preset });
            }}
            className={presetBtnClass}
          >
            {label}
          </button>
        ))}

        <button
          type="button"
          disabled={disabled}
          onClick={toggleCustomOpen}
          className={`inline-flex items-center gap-1 ${
            compact ? 'px-2 py-1' : 'px-2.5 py-1.5'
          } rounded-lg border text-[11px] font-bold transition disabled:opacity-50 ${
            customOpen
              ? 'bg-amber-700 border-amber-700 text-white shadow-xs'
              : 'bg-amber-50 hover:bg-amber-100 border-amber-300 text-amber-950'
          }`}
        >
          <SlidersHorizontal className="w-3 h-3" />
          {L('직접 설정', 'カスタム', 'Custom')}
        </button>
      </div>

      {customOpen && (
        <div className="p-2.5 rounded-xl bg-amber-50/80 border border-amber-300 space-y-2.5">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-1 p-0.5 rounded-lg bg-white/90 border border-amber-200">
            <button
              type="button"
              onClick={() => setMode('relative')}
              className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-bold transition ${
                mode === 'relative'
                  ? 'bg-amber-700 text-white shadow-xs'
                  : 'text-charcoal-700 hover:bg-amber-50'
              }`}
            >
              <Clock className="w-3.5 h-3.5" />
              {L('~분 / ~시간 후', '〜分・時間後', 'In N min/hr')}
            </button>
            <button
              type="button"
              onClick={() => setMode('datetime')}
              className={`inline-flex items-center justify-center gap-1 py-1.5 px-2 rounded-md text-[11px] font-bold transition ${
                mode === 'datetime'
                  ? 'bg-amber-700 text-white shadow-xs'
                  : 'text-charcoal-700 hover:bg-amber-50'
              }`}
            >
              <CalendarClock className="w-3.5 h-3.5" />
              {L('날짜 · 시간 지정', '日時を指定', 'Date & Time')}
            </button>
          </div>

          {mode === 'relative' ? (
            <div className="space-y-2">
              <div className="flex flex-wrap items-center gap-1.5">
                <input
                  type="number"
                  inputMode="numeric"
                  min={1}
                  max={unit === 'days' ? 365 : unit === 'hours' ? 8760 : MAX_SNOOZE_MINUTES}
                  value={amountInput}
                  onChange={(e) => setAmountInput(e.target.value)}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && relativeCalc.valid) {
                      void handleApplyCustom(e);
                    }
                  }}
                  aria-label={L('미룰 시간 숫자', '延期する数値', 'Snooze amount')}
                  className="w-20 h-9 px-2.5 rounded-lg bg-white border border-amber-300 text-sm font-bold text-charcoal-900 text-center focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />

                <div className="inline-flex rounded-lg bg-white border border-amber-300 p-0.5">
                  {(
                    [
                      ['minutes', L('분', '分', 'min')],
                      ['hours', L('시간', '時間', 'hr')],
                      ['days', L('일', '日', 'day')],
                    ] as Array<[RelativeUnit, string]>
                  ).map(([u, label]) => (
                    <button
                      key={u}
                      type="button"
                      onClick={() => handleSelectUnit(u)}
                      className={`px-2.5 py-1 rounded-md text-xs font-bold transition ${
                        unit === u
                          ? 'bg-amber-700 text-white'
                          : 'text-charcoal-700 hover:bg-amber-50'
                      }`}
                    >
                      {label}
                    </button>
                  ))}
                </div>

                <span className="text-xs font-bold text-charcoal-600">
                  {L('후', '後', 'later')}
                </span>
              </div>

              {/* Quick chips */}
              <div className="flex flex-wrap items-center gap-1">
                {quickRelativeChips.map((chip) => (
                  <button
                    key={chip.value}
                    type="button"
                    onClick={() => setAmountInput(String(chip.value))}
                    className={`px-2 py-1 rounded-md text-[11px] font-bold border transition ${
                      amountInput === String(chip.value)
                        ? 'bg-amber-200 border-amber-400 text-amber-950'
                        : 'bg-white border-amber-200 text-charcoal-700 hover:bg-amber-100/70'
                    }`}
                  >
                    {chip.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/80">
                <div className="text-[11px] font-semibold">
                  {relativeCalc.valid ? (
                    <span className="text-amber-950">
                      → {relativeCalc.preview} (JST)
                    </span>
                  ) : (
                    <span className="text-rose-700">{relativeCalc.error}</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={disabled || !relativeCalc.valid}
                  onClick={(e) => void handleApplyCustom(e)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold shadow-xs transition disabled:opacity-40"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                  {L('미루기 적용', '適用', 'Apply')}
                </button>
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                <input
                  type="date"
                  min={nowCtx.todayStr}
                  value={targetDate}
                  onChange={(e) => setTargetDate(e.target.value)}
                  aria-label={L('미룰 날짜', '延期する日付', 'Snooze date')}
                  className="w-full h-9 px-2.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-charcoal-900 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
                <input
                  type="time"
                  value={targetTime}
                  onChange={(e) => setTargetTime(e.target.value)}
                  aria-label={L('미룰 시간', '延期する時刻', 'Snooze time')}
                  className="w-full h-9 px-2.5 rounded-lg bg-white border border-amber-300 text-xs font-bold text-charcoal-900 focus:outline-none focus:ring-2 focus:ring-amber-500/40"
                />
              </div>

              {/* Quick date+time chips */}
              <div className="flex flex-wrap items-center gap-1">
                {quickDateTimeChips.map((chip) => {
                  const isSelected = targetDate === chip.date && targetTime === chip.time;
                  return (
                    <button
                      key={`${chip.date}-${chip.time}`}
                      type="button"
                      onClick={() => {
                        setTargetDate(chip.date);
                        setTargetTime(chip.time);
                      }}
                      className={`px-2 py-1 rounded-md text-[11px] font-bold border transition ${
                        isSelected
                          ? 'bg-amber-200 border-amber-400 text-amber-950'
                          : 'bg-white border-amber-200 text-charcoal-700 hover:bg-amber-100/70'
                      }`}
                    >
                      {chip.label}
                    </button>
                  );
                })}
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-amber-200/80">
                <div className="text-[11px] font-semibold">
                  {dateTimeCalc.valid ? (
                    <span className="text-amber-950">
                      → {dateTimeCalc.preview} (JST)
                    </span>
                  ) : (
                    <span className="text-rose-700">{dateTimeCalc.error}</span>
                  )}
                </div>
                <button
                  type="button"
                  disabled={disabled || !dateTimeCalc.valid}
                  onClick={(e) => void handleApplyCustom(e)}
                  className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-amber-700 hover:bg-amber-800 text-white text-xs font-bold shadow-xs transition disabled:opacity-40"
                >
                  <Check className="w-3.5 h-3.5 stroke-[2.8]" />
                  {L('미루기 적용', '適用', 'Apply')}
                </button>
              </div>
            </div>
          )}
        </div>
      )}
    </div>
  );
};
