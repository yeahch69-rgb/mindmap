import React, { useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  BellRing,
  GripVertical,
  ListChecks,
  Moon,
  Plus,
  Trash2,
  Users,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  reorderArray,
  useVerticalPointerDragReorder,
} from '../../hooks/useVerticalPointerDragReorder';
import { TodoCompletionMode } from '../../types/spaces';
import { TODO_NAG_PRESET_MINUTES } from '../../utils/todoEventUtils';

export interface TodoChecklistDraft {
  key: string;
  id?: number;
  title: string;
}

export function buildFinalTodoChecklistItems(
  drafts: TodoChecklistDraft[],
  pendingInput: string
): Array<{ id?: number; title: string }> {
  const trimmedPending = pendingInput.trim();
  return [
    ...drafts
      .map((d) => ({ ...(d.id ? { id: d.id } : {}), title: d.title.trim() }))
      .filter((d) => d.title.length > 0),
    ...(trimmedPending ? [{ title: trimmedPending }] : []),
  ];
}

interface TodoEventOptionsSectionProps {
  isAllDay: boolean;
  todoCompletionMode: TodoCompletionMode;
  onChangeCompletionMode: (mode: TodoCompletionMode) => void;
  todoNagInterval: number | null;
  onChangeNagInterval: (mins: number | null) => void;
  todoNagIgnoreQuietHours: boolean;
  onChangeIgnoreQuietHours: (ignore: boolean) => void;
  checklistDrafts: TodoChecklistDraft[];
  onChangeChecklistDrafts: React.Dispatch<React.SetStateAction<TodoChecklistDraft[]>>;
  checklistInput: string;
  onChangeChecklistInput: (val: string) => void;
}

export const TodoEventOptionsSection: React.FC<TodoEventOptionsSectionProps> = ({
  isAllDay,
  todoCompletionMode,
  onChangeCompletionMode,
  todoNagInterval,
  onChangeNagInterval,
  todoNagIgnoreQuietHours,
  onChangeIgnoreQuietHours,
  checklistDrafts,
  onChangeChecklistDrafts,
  checklistInput,
  onChangeChecklistInput,
}) => {
  const { L } = useLanguage();
  const isPreset =
    todoNagInterval !== null && (TODO_NAG_PRESET_MINUTES as readonly number[]).includes(todoNagInterval);
  const [customNagMode, setCustomNagMode] = useState<boolean>(
    () => todoNagInterval !== null && !isPreset
  );
  const [customNagValue, setCustomNagValue] = useState<string>(() => {
    if (todoNagInterval !== null && !isPreset) {
      return todoNagInterval >= 60 && todoNagInterval % 60 === 0
        ? String(todoNagInterval / 60)
        : String(todoNagInterval);
    }
    return '20';
  });
  const [customNagUnit, setCustomNagUnit] = useState<'min' | 'hour'>(() =>
    todoNagInterval !== null && !isPreset && todoNagInterval >= 60 && todoNagInterval % 60 === 0
      ? 'hour'
      : 'min'
  );

  return (
    <div className="space-y-3">
      {/* Todo Deadline & Nag Alarm Settings */}
      <div className="p-3.5 rounded-xl bg-rose-50/70 border border-rose-200 space-y-3">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <span className="text-xs font-bold text-rose-950 flex items-center gap-1.5">
            <BellRing className="w-3.5 h-3.5 text-rose-700" />
            {L('할 일 마감 & 재촉 알람 설정', 'ToDo期限・しつこいリマインド設定', 'Todo Deadline & Nag Alarm Settings')}
          </span>
          <span className="text-[11px] font-semibold text-rose-800">
            {isAllDay
              ? L('마감 기준: 종료일 18:00 (JST)', '期限基準: 終了日 18:00 (JST)', 'Deadline: End date 18:00 JST')
              : L('마감 기준: 종료일 · 종료 시각', '期限基準: 終了日・終了時刻', 'Deadline: End date & time')}
          </span>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-charcoal-700 flex items-center gap-1">
            <Users className="w-3 h-3 text-rose-700" />
            {L('공유 완료 방식', '完了方式', 'Completion Mode')}
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={() => onChangeCompletionMode('SHARED')}
              className={`px-3 py-2 rounded-lg text-left border transition ${
                todoCompletionMode === 'SHARED'
                  ? 'bg-white border-rose-500 ring-1 ring-rose-400'
                  : 'bg-white/60 border-rose-200 hover:bg-white'
              }`}
            >
              <div className="text-xs font-bold text-charcoal-900">
                {L('공동 완료', '共同完了', 'Shared Completion')}
              </div>
              <div className="text-[10px] text-charcoal-500">
                {L(
                  '참여자 중 1명만 완료해도 해당 회차 종료',
                  '参加者の誰か1人が完了すると終了',
                  'Done for everyone once any member completes it'
                )}
              </div>
            </button>
            <button
              type="button"
              onClick={() => onChangeCompletionMode('INDIVIDUAL')}
              className={`px-3 py-2 rounded-lg text-left border transition ${
                todoCompletionMode === 'INDIVIDUAL'
                  ? 'bg-white border-rose-500 ring-1 ring-rose-400'
                  : 'bg-white/60 border-rose-200 hover:bg-white'
              }`}
            >
              <div className="text-xs font-bold text-charcoal-900">
                {L('각자 완료', '各自完了', 'Individual Completion')}
              </div>
              <div className="text-[10px] text-charcoal-500">
                {L(
                  '각자 완료할 때까지 개인별로 재촉 지속',
                  '各自が完了するまで個別にリマインド継続',
                  'Nags each attendee until they complete it'
                )}
              </div>
            </button>
          </div>
        </div>

        <div className="space-y-1.5">
          <div className="text-[11px] font-bold text-charcoal-700">
            {L('마감 초과 시 재촉 주기', '期限超過後のリマインド間隔', 'Nag Interval After Deadline')}
          </div>
          <div className="flex flex-wrap gap-1.5">
            <button
              type="button"
              onClick={() => {
                onChangeNagInterval(null);
                setCustomNagMode(false);
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                todoNagInterval === null && !customNagMode
                  ? 'bg-charcoal-800 text-white border-charcoal-900'
                  : 'bg-white text-charcoal-600 border-ivory-300 hover:bg-ivory-50'
              }`}
            >
              {L('재촉 끄기', 'OFF', 'Off')}
            </button>
            {TODO_NAG_PRESET_MINUTES.map((mins) => {
              const label =
                mins === 1440
                  ? L('매일', '毎日', 'Daily')
                  : mins >= 60
                    ? L(`${mins / 60}시간`, `${mins / 60}時間`, `${mins / 60}h`)
                    : L(`${mins}분`, `${mins}分`, `${mins}m`);
              const active = !customNagMode && todoNagInterval === mins;
              return (
                <button
                  key={mins}
                  type="button"
                  onClick={() => {
                    onChangeNagInterval(mins);
                    setCustomNagMode(false);
                  }}
                  className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                    active
                      ? 'bg-rose-700 text-white border-rose-800'
                      : 'bg-white text-charcoal-700 border-rose-200 hover:bg-rose-50'
                  }`}
                >
                  {label}
                </button>
              );
            })}
            <button
              type="button"
              onClick={() => {
                setCustomNagMode(true);
                const n = Math.max(1, Number(customNagValue) || 20);
                onChangeNagInterval(customNagUnit === 'hour' ? Math.min(10080, n * 60) : Math.min(10080, n));
              }}
              className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                customNagMode
                  ? 'bg-rose-700 text-white border-rose-800'
                  : 'bg-white text-charcoal-700 border-rose-200 hover:bg-rose-50'
              }`}
            >
              {L('직접 입력', 'カスタム', 'Custom')}
            </button>
          </div>

          {customNagMode && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="number"
                min={1}
                max={customNagUnit === 'hour' ? 168 : 10080}
                value={customNagValue}
                onChange={(e) => {
                  const v = e.target.value;
                  setCustomNagValue(v);
                  const num = Math.round(Number(v));
                  if (Number.isFinite(num) && num >= 1) {
                    onChangeNagInterval(
                      customNagUnit === 'hour' ? Math.min(10080, num * 60) : Math.min(10080, num)
                    );
                  }
                }}
                className="w-24 px-2.5 py-1 text-xs font-bold rounded-lg border border-rose-300 bg-white"
              />
              <div className="inline-flex rounded-lg border border-rose-300 overflow-hidden bg-white">
                <button
                  type="button"
                  onClick={() => {
                    setCustomNagUnit('min');
                    const num = Math.max(1, Math.round(Number(customNagValue) || 20));
                    onChangeNagInterval(Math.min(10080, num));
                  }}
                  className={`px-2.5 py-1 text-xs font-bold ${
                    customNagUnit === 'min' ? 'bg-rose-700 text-white' : 'text-charcoal-700'
                  }`}
                >
                  {L('분', '分', 'min')}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setCustomNagUnit('hour');
                    const num = Math.max(1, Math.round(Number(customNagValue) || 1));
                    onChangeNagInterval(Math.min(10080, num * 60));
                  }}
                  className={`px-2.5 py-1 text-xs font-bold ${
                    customNagUnit === 'hour' ? 'bg-rose-700 text-white' : 'text-charcoal-700'
                  }`}
                >
                  {L('시간', '時間', 'hr')}
                </button>
              </div>
              <span className="text-[11px] text-charcoal-500">
                {L('마다 반복 재촉', 'ごとに再通知', 'repeat interval')}
              </span>
            </div>
          )}
        </div>

        {todoNagInterval !== null && (
          <div className="pt-1 border-t border-rose-200/80 flex items-center justify-between gap-2 flex-wrap">
            <label className="inline-flex items-center gap-2 text-xs font-bold text-charcoal-800 cursor-pointer">
              <input
                type="checkbox"
                checked={todoNagIgnoreQuietHours}
                onChange={(e) => onChangeIgnoreQuietHours(e.target.checked)}
                className="rounded text-rose-700 focus:ring-rose-500"
              />
              <Moon className="w-3.5 h-3.5 text-indigo-700" />
              <span>
                {L(
                  '야간에도 울림 (23:00~08:00 JST 방해금지 예외)',
                  '夜間も通知する（23:00〜08:00 JST例外）',
                  'Ring during quiet hours (23:00–08:00 JST)'
                )}
              </span>
            </label>
            <span className="text-[10px] text-charcoal-500">
              {L(
                '단발 7일 / 반복 다음 회차 시 자동 종료',
                '単発7日 / 繰返しは次回開始時に自動終了',
                'Auto-stops after 7d (or next recurrence)'
              )}
            </span>
          </div>
        )}
      </div>

      {/* Todo Checklist Items */}
      <TodoChecklistDraftAuthoring
        checklistDrafts={checklistDrafts}
        onChangeChecklistDrafts={onChangeChecklistDrafts}
        checklistInput={checklistInput}
        onChangeChecklistInput={onChangeChecklistInput}
      />
    </div>
  );
};

interface TodoChecklistDraftAuthoringProps {
  checklistDrafts: TodoChecklistDraft[];
  onChangeChecklistDrafts: React.Dispatch<React.SetStateAction<TodoChecklistDraft[]>>;
  checklistInput: string;
  onChangeChecklistInput: (val: string) => void;
}

export const TodoChecklistDraftAuthoring: React.FC<TodoChecklistDraftAuthoringProps> = ({
  checklistDrafts,
  onChangeChecklistDrafts,
  checklistInput,
  onChangeChecklistInput,
}) => {
  const { L } = useLanguage();

  const addChecklistDraft = () => {
    const trimmed = checklistInput.trim();
    if (!trimmed) return;
    onChangeChecklistDrafts((prev) => [
      ...prev,
      { key: `draft-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, title: trimmed },
    ]);
    onChangeChecklistInput('');
  };

  const draftKeys = useMemo(() => checklistDrafts.map((d) => d.key), [checklistDrafts]);

  const drag = useVerticalPointerDragReorder({
    itemKeys: draftKeys,
    onReorder: (fromIdx, toIdx) => {
      onChangeChecklistDrafts((prev) => reorderArray(prev, fromIdx, toIdx));
    },
    disabled: checklistDrafts.length <= 1,
  });

  const draggingItem =
    drag.draggingKey !== null
      ? checklistDrafts.find((d) => d.key === drag.draggingKey) ?? null
      : null;

  return (
    <div className="p-3.5 rounded-xl bg-ivory-50 border border-ivory-200 space-y-2.5">
      <div className="flex items-center justify-between gap-2 flex-wrap">
        <span className="text-xs font-bold text-charcoal-900 flex items-center gap-1.5">
          <ListChecks className="w-3.5 h-3.5 text-forest-700" />
          {L('체크리스트 항목', 'チェックリスト項目', 'Checklist Items')}
          {checklistDrafts.length > 0 && (
            <span className="px-1.5 py-0.5 rounded-full bg-forest-50 border border-forest-200 text-[10px] font-bold text-forest-800 tabular-nums">
              {checklistDrafts.length}
            </span>
          )}
        </span>
        <span className="text-[10px] font-semibold text-charcoal-500">
          {checklistDrafts.length > 1
            ? L(
                '우측 ⋮⋮ 드래그로 순서 이동 · 전부 체크 시 완료',
                '右の⋮⋮をドラッグで並替・全チェックで完了',
                'Drag ⋮⋮ to reorder · All checked completes'
              )
            : L(
                '항목을 모두 체크하면 할 일이 자동 완료됩니다',
                'すべてチェックすると自動完了になります',
                'Auto-completes todo when all items are checked'
              )}
        </span>
      </div>

      <div className="flex items-center gap-1.5">
        <input
          type="text"
          value={checklistInput}
          onChange={(e) => onChangeChecklistInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              addChecklistDraft();
            }
          }}
          maxLength={200}
          placeholder={L(
            '세부 항목 입력 후 Enter (예: 반찬 사기, 과일 사기)',
            '項目を入力してEnter（例: おかずを買う）',
            'Add item and press Enter (e.g. Buy fruit)...'
          )}
          className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-ivory-300 bg-white focus:outline-none focus:ring-2 focus:ring-forest-500"
        />
        <button
          type="button"
          onClick={addChecklistDraft}
          disabled={!checklistInput.trim()}
          className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-forest-800 hover:bg-forest-900 disabled:opacity-45 text-white text-xs font-bold shrink-0 transition"
        >
          <Plus className="w-4 h-4" />
          <span>{L('추가', '追加', 'Add')}</span>
        </button>
      </div>

      {checklistDrafts.length > 0 && (
        <div className="space-y-1.5">
          {checklistDrafts.map((item, idx) => {
            const isBeingDragged = drag.draggingKey === item.key;
            return (
              <React.Fragment key={item.key}>
                {drag.shouldShowDropLineBefore(idx) && (
                  <div className="relative h-1 my-0.5 flex items-center pointer-events-none" aria-hidden="true">
                    <span className="w-2.5 h-2.5 rounded-full bg-forest-600 shrink-0 -ml-0.5" />
                    <span className="flex-1 h-0.5 bg-forest-600 rounded-full" />
                  </div>
                )}
                <div
                  ref={drag.setRowRef(item.key)}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border transition ${
                    isBeingDragged
                      ? 'opacity-35 border-dashed border-forest-500 bg-forest-50/50'
                      : 'bg-white border-ivory-200'
                  }`}
                >
                  <span className="w-4 h-4 rounded border border-charcoal-300 shrink-0" />
                  <input
                    type="text"
                    value={item.title}
                    onChange={(e) => {
                      const val = e.target.value;
                      onChangeChecklistDrafts((prev) =>
                        prev.map((d) => (d.key === item.key ? { ...d, title: val } : d))
                      );
                    }}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') e.preventDefault();
                    }}
                    maxLength={200}
                    className="flex-1 min-w-0 px-2 py-1.5 text-xs font-medium text-charcoal-900 bg-transparent rounded-lg focus:outline-none focus:bg-ivory-50 focus-visible:ring-2 focus-visible:ring-forest-600/35"
                  />
                  <div className="flex items-center gap-1.5 shrink-0">
                    <button
                      type="button"
                      onClick={() =>
                        onChangeChecklistDrafts((prev) => prev.filter((d) => d.key !== item.key))
                      }
                      aria-label={L('삭제', '削除', 'Remove')}
                      className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-ivory-200 bg-white text-charcoal-500 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200 transition"
                      title={L('삭제', '削除', 'Remove')}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                    {checklistDrafts.length > 1 && (
                      <button
                        type="button"
                        {...drag.getHandleProps(item.key, idx)}
                        aria-label={L('드래그하여 순서 이동', 'ドラッグして並び替え', 'Drag to reorder')}
                        title={L('꾹 눌러 드래그로 순서 이동', 'ドラッグで並び替え', 'Drag to reorder')}
                        className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-ivory-300 bg-ivory-50 text-charcoal-500 hover:text-forest-800 hover:bg-ivory-100 cursor-grab active:cursor-grabbing select-none transition"
                      >
                        <GripVertical className="w-[18px] h-[18px]" />
                      </button>
                    )}
                  </div>
                </div>
                {drag.shouldShowDropLineAfterLast(idx, checklistDrafts.length) && (
                  <div className="relative h-1 my-0.5 flex items-center pointer-events-none" aria-hidden="true">
                    <span className="w-2.5 h-2.5 rounded-full bg-forest-600 shrink-0 -ml-0.5" />
                    <span className="flex-1 h-0.5 bg-forest-600 rounded-full" />
                  </div>
                )}
              </React.Fragment>
            );
          })}
        </div>
      )}

      {drag.isDragging &&
        drag.floatingRect &&
        draggingItem &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            style={{
              position: 'fixed',
              top: drag.floatingRect.top,
              left: drag.floatingRect.left,
              width: drag.floatingRect.width,
              zIndex: 9999,
            }}
            className="pointer-events-none flex items-center gap-2 px-2.5 py-2 rounded-xl border-2 border-forest-600 bg-white shadow-xl text-charcoal-900"
          >
            <span className="w-4 h-4 rounded border border-charcoal-300 shrink-0" />
            <span className="flex-1 min-w-0 text-xs font-bold truncate">
              {draggingItem.title}
            </span>
            <span className="w-9 h-9 inline-flex items-center justify-center rounded-lg bg-forest-700 text-white shrink-0">
              <GripVertical className="w-[18px] h-[18px]" />
            </span>
          </div>,
          document.body
        )}
    </div>
  );
};
