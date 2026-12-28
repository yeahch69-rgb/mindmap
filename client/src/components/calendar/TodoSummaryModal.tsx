import React, { useMemo, useState } from 'react';
import {
  AlarmClock,
  AlertTriangle,
  BellRing,
  Calendar,
  Check,
  CheckSquare,
  Clock,
  ListChecks,
  Repeat,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import {
  CalendarEventItem,
  CollabSpace,
  TodoSnoozePreset,
} from '../../types/spaces';
import {
  buildPendingTodoSummary,
  formatSnoozeUntilShort,
  formatTodoNagIntervalLabel,
  formatTodoOverdueLabel,
  getTodoChecklistOccurrenceProgress,
  PendingTodoSummaryItem,
} from '../../utils/todoEventUtils';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { TranslateButton } from '../common/TranslateButton';
import { SpaceOriginBadge } from '../spaces/SpaceOriginBadge';

interface TodoSummaryModalProps {
  isOpen: boolean;
  onClose: () => void;
  events: CalendarEventItem[];
  currentUserId?: number | null;
  spacesById?: Map<number, CollabSpace>;
  showSpaceBadge?: boolean;
  onCompleteTodo: (event: CalendarEventItem, occurrenceDate: string, completed: boolean) => Promise<void>;
  onSnoozeTodo: (event: CalendarEventItem, occurrenceDate: string, preset: TodoSnoozePreset) => Promise<void>;
  onOpenEvent: (event: CalendarEventItem, occurrenceDate: string) => void;
}

export const TodoSummaryModal: React.FC<TodoSummaryModalProps> = ({
  isOpen,
  onClose,
  events,
  currentUserId,
  spacesById,
  showSpaceBadge = false,
  onCompleteTodo,
  onSnoozeTodo,
  onOpenEvent,
}) => {
  const { L } = useLanguage();
  const translator = useContentTranslation();
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const [snoozeOpenKey, setSnoozeOpenKey] = useState<string | null>(null);

  const summary = useMemo(
    () => buildPendingTodoSummary(events, currentUserId),
    [events, currentUserId]
  );

  const handleComplete = async (item: PendingTodoSummaryItem) => {
    if (busyKey) return;
    try {
      setBusyKey(item.key);
      await onCompleteTodo(item.event, item.occurrenceDate, true);
    } finally {
      setBusyKey(null);
    }
  };

  const handleSnooze = async (item: PendingTodoSummaryItem, preset: TodoSnoozePreset) => {
    if (busyKey) return;
    try {
      setBusyKey(item.key);
      setSnoozeOpenKey(null);
      await onSnoozeTodo(item.event, item.occurrenceDate, preset);
    } finally {
      setBusyKey(null);
    }
  };

  const renderCard = (item: PendingTodoSummaryItem) => {
    const { event: ev, state } = item;
    const isBusy = busyKey === item.key;
    const transKey = `todo-sum-${item.key}`;
    const isTranslated = translator.isTranslated(transKey);
    const showTrans = translator.shouldShowButton(ev.title, ev.description, ev.location);
    const dispTitle = translator.getText(transKey, 'title', ev.title);
    const dispDesc = translator.getText(transKey, 'description', ev.description);

    return (
      <div
        key={item.key}
        className={`p-3 rounded-xl border transition space-y-2 ${
          state.isOverdue
            ? 'bg-rose-50/70 border-rose-300'
            : item.bucket === 'today'
              ? 'bg-amber-50/50 border-amber-200'
              : 'bg-white border-ivory-200'
        }`}
      >
        <div className="flex items-start gap-2.5">
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleComplete(item)}
            aria-label={L('완료 처리', '完了にする', 'Mark done')}
            className="mt-0.5 w-5 h-5 rounded-md border-2 border-emerald-600 bg-white hover:bg-emerald-600 text-transparent hover:text-white flex items-center justify-center shrink-0 transition"
          >
            <Check className="w-3.5 h-3.5 stroke-[3]" />
          </button>

          <div
            onClick={() => {
              onClose();
              onOpenEvent(ev, item.occurrenceDate);
            }}
            className="min-w-0 flex-1 cursor-pointer space-y-1"
          >
            <div className="flex flex-wrap items-center gap-1.5">
              {showSpaceBadge && <SpaceOriginBadge space={spacesById?.get(ev.space_id)} />}
              <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ backgroundColor: ev.color }} />
              <span
                className={`text-xs sm:text-[13px] font-bold text-charcoal-900 ${
                  isTranslated ? 'break-words' : 'truncate'
                }`}
              >
                {dispTitle}
              </span>
              {ev.recurrence_type !== 'NONE' && (
                <Repeat className="w-3 h-3 text-forest-700 shrink-0" />
              )}
            </div>

            <div className="flex flex-wrap items-center gap-1.5 text-[11px] text-charcoal-600">
              <span className="inline-flex items-center gap-1 font-semibold">
                <Clock className="w-3 h-3" />
                {state.deadlineDate} {state.deadlineTime}
              </span>
              {state.isOverdue && (
                <span className="px-1.5 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                  {formatTodoOverdueLabel(state.overdueMinutes, L)}
                </span>
              )}
              {state.isSnoozed && state.mySnoozeUntil && (
                <span className="px-1.5 py-0.5 rounded-full bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold inline-flex items-center gap-0.5">
                  <AlarmClock className="w-2.5 h-2.5" />
                  {formatSnoozeUntilShort(state.mySnoozeUntil)}
                </span>
              )}
              <span className="px-1.5 py-0.5 rounded-full bg-white border border-ivory-300 text-[10px] font-bold text-charcoal-600">
                {ev.todo_completion_mode === 'INDIVIDUAL'
                  ? L('각자', '各自', 'Indiv.')
                  : L('공동', '共同', 'Shared')}
              </span>
              {(() => {
                const checklistProg = getTodoChecklistOccurrenceProgress(
                  ev,
                  item.occurrenceDate,
                  currentUserId
                );
                if (checklistProg.totalCount === 0) return null;
                return (
                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-forest-50 border border-forest-200 text-[10px] font-bold text-forest-800 tabular-nums">
                    <ListChecks className="w-2.5 h-2.5" />
                    {checklistProg.checkedCount}/{checklistProg.totalCount}
                  </span>
                );
              })()}
              {Boolean(ev.todo_nag_interval_minutes) && (
                <span className="inline-flex items-center gap-0.5 text-[10px] font-semibold text-rose-700">
                  <BellRing className="w-2.5 h-2.5" />
                  {formatTodoNagIntervalLabel(ev.todo_nag_interval_minutes, L)}
                </span>
              )}
            </div>

            {ev.description && (
              <p
                className={`text-[11px] text-charcoal-600 whitespace-pre-wrap ${
                  isTranslated ? 'break-words' : 'line-clamp-1'
                }`}
              >
                {dispDesc}
              </p>
            )}
          </div>

          <div className="flex items-center gap-1 shrink-0">
            <TranslateButton
              visible={showTrans}
              translated={isTranslated}
              loading={translator.isTranslating(transKey)}
              error={translator.getError(transKey)}
              onClick={(e) => {
                e.stopPropagation();
                void translator.toggleTranslate(
                  transKey,
                  { title: ev.title, description: ev.description, location: ev.location },
                  'shared-calendar-todo-summary'
                );
              }}
            />
            {Boolean(ev.todo_nag_interval_minutes) && (
              <button
                type="button"
                disabled={isBusy}
                onClick={(e) => {
                  e.stopPropagation();
                  setSnoozeOpenKey((cur) => (cur === item.key ? null : item.key));
                }}
                className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-900 transition"
                title={L('알람 미루기', 'スヌーズ', 'Snooze alarm')}
              >
                <AlarmClock className="w-3.5 h-3.5" />
                <span className="hidden sm:inline">{L('미루기', '延期', 'Snooze')}</span>
              </button>
            )}
          </div>
        </div>

        {snoozeOpenKey === item.key && (
          <div className="flex flex-wrap items-center gap-1.5 pl-7 pt-1 border-t border-black/10">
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
                disabled={isBusy}
                onClick={() => void handleSnooze(item, preset)}
                className="px-2.5 py-1 rounded-lg bg-white hover:bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950 transition"
              >
                {label}
              </button>
            ))}
          </div>
        )}
      </div>
    );
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="2xl"
      title={
        <div className="flex items-center gap-2">
          <CheckSquare className="w-4 h-4 text-rose-700" />
          <span>{L('미완료 · 연체 할 일 모아보기', '未完了・期限超過ToDo一覧', 'Pending & Overdue Todos')}</span>
          <span className="px-2 py-0.5 rounded-full bg-ivory-200 text-charcoal-800 text-xs font-bold">
            {summary.totalPendingCount}
          </span>
        </div>
      }
    >
      <div className="space-y-4">
        {summary.totalPendingCount === 0 ? (
          <div className="py-12 text-center space-y-2">
            <div className="text-2xl">🎉</div>
            <div className="text-sm font-bold text-charcoal-800">
              {L('미완료 할 일이 없습니다!', '未完了のToDoはありません！', 'All caught up!')}
            </div>
            <p className="text-xs text-charcoal-500">
              {L(
                '일정 추가에서 [할 일 일정]을 선택해 마감·재촉 알람 할 일을 등록할 수 있습니다.',
                '予定追加で[ToDo予定]を選ぶと期限・リマインド付きToDoを登録できます。',
                'Create a Todo Event from Add Event to track deadlines with nagging alarms.'
              )}
            </p>
          </div>
        ) : (
          <div className="space-y-4 max-h-[65vh] overflow-y-auto pr-0.5">
            {summary.overdue.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-rose-800">
                  <AlertTriangle className="w-4 h-4 text-rose-600" />
                  <span>
                    {L(
                      `연체 · 마감 초과 (${summary.overdue.length})`,
                      `期限超過 (${summary.overdue.length})`,
                      `Overdue (${summary.overdue.length})`
                    )}
                  </span>
                </div>
                <div className="space-y-2">{summary.overdue.map(renderCard)}</div>
              </div>
            )}

            {summary.today.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900">
                  <Clock className="w-4 h-4 text-amber-600" />
                  <span>
                    {L(
                      `오늘 마감 (${summary.today.length})`,
                      `本日期限 (${summary.today.length})`,
                      `Due Today (${summary.today.length})`
                    )}
                  </span>
                </div>
                <div className="space-y-2">{summary.today.map(renderCard)}</div>
              </div>
            )}

            {summary.upcoming.length > 0 && (
              <div className="space-y-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-charcoal-700">
                  <Calendar className="w-4 h-4 text-forest-700" />
                  <span>
                    {L(
                      `예정된 할 일 (${summary.upcoming.length})`,
                      `今後のToDo (${summary.upcoming.length})`,
                      `Upcoming (${summary.upcoming.length})`
                    )}
                  </span>
                </div>
                <div className="space-y-2">{summary.upcoming.map(renderCard)}</div>
              </div>
            )}
          </div>
        )}

        <div className="flex justify-end pt-2 border-t border-ivory-200">
          <Button type="button" variant="secondary" onClick={onClose}>
            {L('닫기', '閉じる', 'Close')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
