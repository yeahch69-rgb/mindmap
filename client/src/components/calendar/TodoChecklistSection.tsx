import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Check,
  Edit2,
  GripVertical,
  ListChecks,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import {
  reorderArray,
  useVerticalPointerDragReorder,
} from '../../hooks/useVerticalPointerDragReorder';
import { CalendarEventItem } from '../../types/spaces';
import { getTodoChecklistOccurrenceProgress } from '../../utils/todoEventUtils';
import { triggerHaptic } from '../../utils/nativeBridge';
import { TranslateButton } from '../common/TranslateButton';

interface TodoChecklistSectionProps {
  spaceId: number;
  event: CalendarEventItem;
  occurrenceDate: string;
  currentUserId?: number | null;
  onEventUpdated: (nextEvent: CalendarEventItem, parentTransition?: string) => void;
}

const DropIndicatorLine: React.FC = () => (
  <div className="relative h-1 my-0.5 flex items-center pointer-events-none" aria-hidden="true">
    <span className="w-2.5 h-2.5 rounded-full bg-forest-600 shrink-0 -ml-0.5" />
    <span className="flex-1 h-0.5 bg-forest-600 rounded-full" />
  </div>
);

export const TodoChecklistSection: React.FC<TodoChecklistSectionProps> = ({
  spaceId,
  event,
  occurrenceDate,
  currentUserId,
  onEventUpdated,
}) => {
  const { L } = useLanguage();
  const translator = useContentTranslation();

  const [newTitle, setNewTitle] = useState('');
  const [adding, setAdding] = useState(false);
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [editingId, setEditingId] = useState<number | null>(null);
  const [editingTitle, setEditingTitle] = useState('');
  const [savingEditId, setSavingEditId] = useState<number | null>(null);
  const [deletingId, setDeletingId] = useState<number | null>(null);
  const [reordering, setReordering] = useState(false);
  const [optimisticUncheckedIds, setOptimisticUncheckedIds] = useState<number[] | null>(null);
  const [error, setError] = useState('');

  const addInputRef = useRef<HTMLInputElement | null>(null);
  const isSharedMode = event.todo_completion_mode !== 'INDIVIDUAL';

  const progress = useMemo(
    () => getTodoChecklistOccurrenceProgress(event, occurrenceDate, currentUserId),
    [event, occurrenceDate, currentUserId]
  );

  // Clear optimistic order once server data refreshes
  useEffect(() => {
    setOptimisticUncheckedIds(null);
  }, [event.todo_checklist_items]);

  const displayedUnchecked = useMemo(() => {
    if (!optimisticUncheckedIds) return progress.uncheckedItems;
    const byId = new Map(progress.uncheckedItems.map((u) => [u.item.id, u]));
    const ordered: typeof progress.uncheckedItems = [];
    for (const id of optimisticUncheckedIds) {
      const found = byId.get(id);
      if (found) {
        ordered.push(found);
        byId.delete(id);
      }
    }
    for (const rest of byId.values()) {
      ordered.push(rest);
    }
    return ordered;
  }, [progress.uncheckedItems, optimisticUncheckedIds]);

  const handleReorderUnchecked = async (fromIndex: number, toIndex: number) => {
    if (reordering || fromIndex === toIndex) return;
    const currentUncheckedIds = displayedUnchecked.map((u) => u.item.id);
    if (
      fromIndex < 0 ||
      toIndex < 0 ||
      fromIndex >= currentUncheckedIds.length ||
      toIndex >= currentUncheckedIds.length
    ) {
      return;
    }

    const nextUncheckedIds = reorderArray(currentUncheckedIds, fromIndex, toIndex);
    const checkedIds = progress.checkedItems.map((c) => c.item.id);
    const nextOrderedIds = [...nextUncheckedIds, ...checkedIds];

    setError('');
    setOptimisticUncheckedIds(nextUncheckedIds);
    try {
      setReordering(true);
      const res = await api.post<{ event: CalendarEventItem }>(
        `/spaces/${spaceId}/events/${event.id}/todo-checklist/reorder`,
        { ordered_ids: nextOrderedIds }
      );
      if (res.event) {
        onEventUpdated(res.event);
      }
    } catch (err: any) {
      setOptimisticUncheckedIds(null);
      setError(
        err?.message || L('순서 변경에 실패했습니다.', '並び替えに失敗しました。', 'Failed to reorder.')
      );
    } finally {
      setReordering(false);
    }
  };

  const uncheckedKeys = useMemo(
    () => displayedUnchecked.map((u) => String(u.item.id)),
    [displayedUnchecked]
  );

  const drag = useVerticalPointerDragReorder({
    itemKeys: uncheckedKeys,
    onReorder: (fromIdx, toIdx) => void handleReorderUnchecked(fromIdx, toIdx),
    disabled: reordering || editingId !== null || displayedUnchecked.length <= 1,
  });

  const handleAdd = async (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const trimmed = newTitle.trim();
    if (!trimmed || adding) return;
    setError('');
    try {
      setAdding(true);
      const res = await api.post<{ event: CalendarEventItem; parentTransition?: string }>(
        `/spaces/${spaceId}/events/${event.id}/todo-checklist`,
        { title: trimmed, occurrenceDate }
      );
      setNewTitle('');
      triggerHaptic('light');
      if (res.event) {
        onEventUpdated(res.event, res.parentTransition);
      }
      window.setTimeout(() => {
        addInputRef.current?.focus();
      }, 20);
    } catch (err: any) {
      setError(
        err?.message || L('항목 추가에 실패했습니다.', '項目の追加に失敗しました。', 'Failed to add item.')
      );
    } finally {
      setAdding(false);
    }
  };

  const handleToggle = async (itemId: number, nextChecked: boolean) => {
    if (togglingId !== null) return;
    setError('');
    triggerHaptic('light');
    try {
      setTogglingId(itemId);
      const res = await api.post<{ event: CalendarEventItem; parentTransition?: string }>(
        `/spaces/${spaceId}/events/${event.id}/todo-checklist/${itemId}/toggle`,
        { occurrenceDate, checked: nextChecked }
      );
      if (res.parentTransition === 'auto_completed') {
        triggerHaptic('success');
      }
      if (res.event) {
        onEventUpdated(res.event, res.parentTransition);
      }
    } catch (err: any) {
      setError(
        err?.message || L('체크 상태 변경에 실패했습니다.', '更新に失敗しました。', 'Failed to update.')
      );
    } finally {
      setTogglingId(null);
    }
  };

  const startEdit = (itemId: number, currentTitle: string) => {
    setEditingId(itemId);
    setEditingTitle(currentTitle);
    setError('');
  };

  const cancelEdit = () => {
    setEditingId(null);
    setEditingTitle('');
  };

  const handleSaveEdit = async (itemId: number) => {
    const trimmed = editingTitle.trim();
    if (!trimmed) {
      cancelEdit();
      return;
    }
    try {
      setSavingEditId(itemId);
      const res = await api.patch<{ event: CalendarEventItem }>(
        `/spaces/${spaceId}/events/${event.id}/todo-checklist/${itemId}`,
        { title: trimmed }
      );
      cancelEdit();
      if (res.event) {
        onEventUpdated(res.event);
      }
    } catch (err: any) {
      setError(
        err?.message || L('수정에 실패했습니다.', '更新に失敗しました。', 'Failed to rename item.')
      );
    } finally {
      setSavingEditId(null);
    }
  };

  const handleDelete = async (itemId: number) => {
    if (deletingId !== null) return;
    setError('');
    try {
      setDeletingId(itemId);
      const res = await api.delete<{ event: CalendarEventItem; parentTransition?: string }>(
        `/spaces/${spaceId}/events/${event.id}/todo-checklist/${itemId}?occurrenceDate=${encodeURIComponent(
          occurrenceDate
        )}`
      );
      if (editingId === itemId) cancelEdit();
      if (res.event) {
        onEventUpdated(res.event, res.parentTransition);
      }
    } catch (err: any) {
      setError(
        err?.message || L('삭제에 실패했습니다.', '削除に失敗しました。', 'Failed to delete item.')
      );
    } finally {
      setDeletingId(null);
    }
  };

  const percent =
    progress.totalCount > 0 ? Math.round((progress.checkedCount / progress.totalCount) * 100) : 0;

  const draggingEntry =
    drag.draggingKey !== null
      ? displayedUnchecked.find((u) => String(u.item.id) === drag.draggingKey) ?? null
      : null;

  const renderChecklistRow = (
    entry: (typeof progress.orderedItems)[number],
    uncheckedIdx: number
  ) => {
    const { item, checked, checkedByName } = entry;
    const itemKey = String(item.id);
    const isEditing = editingId === item.id;
    const isBeingDragged = !checked && drag.draggingKey === itemKey;
    const isBusy =
      togglingId === item.id ||
      deletingId === item.id ||
      reordering ||
      savingEditId === item.id;

    const transKey = `todo-chk-${item.id}`;
    const isTranslated = translator.isTranslated(transKey);
    const showTrans = translator.shouldShowButton(item.title);
    const dispTitle = translator.getText(transKey, 'title', item.title);
    const canDrag = !checked && displayedUnchecked.length > 1 && !isEditing;

    return (
      <React.Fragment key={item.id}>
        {!checked && drag.shouldShowDropLineBefore(uncheckedIdx) && <DropIndicatorLine />}
        <div
          ref={!checked ? drag.setRowRef(itemKey) : undefined}
          className={`flex items-center gap-2 px-2 py-2 rounded-xl border transition ${
            isBeingDragged
              ? 'opacity-35 border-dashed border-forest-500 bg-forest-50/50'
              : checked
                ? 'bg-ivory-50/80 border-ivory-200 text-charcoal-400'
                : 'bg-white border-ivory-200 hover:border-forest-300 text-charcoal-900'
          }`}
        >
          <button
            type="button"
            disabled={isBusy}
            onClick={() => void handleToggle(item.id, !checked)}
            aria-label={
              checked
                ? L('체크 해제', 'チェック解除', 'Uncheck item')
                : L('체크 완료', 'チェック完了', 'Check item')
            }
            className="w-8 h-8 flex items-center justify-center rounded-lg shrink-0 hover:bg-ivory-100/80 transition"
          >
            <span
              className={`w-5 h-5 rounded-md border-2 flex items-center justify-center transition ${
                checked
                  ? 'bg-emerald-600 border-emerald-700 text-white'
                  : 'bg-white border-charcoal-300 hover:border-emerald-600 text-transparent'
              }`}
            >
              <Check className="w-3.5 h-3.5 stroke-[3]" />
            </span>
          </button>

          {isEditing ? (
            <div className="flex-1 min-w-0 flex items-center gap-1.5">
              <input
                type="text"
                value={editingTitle}
                onChange={(e) => setEditingTitle(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault();
                    void handleSaveEdit(item.id);
                  } else if (e.key === 'Escape') {
                    cancelEdit();
                  }
                }}
                maxLength={200}
                autoFocus
                aria-label={L('체크항목 수정', 'チェック項目を編集', 'Edit checklist item')}
                className="flex-1 min-w-0 px-2.5 py-2 text-xs rounded-lg border border-forest-400 bg-white text-charcoal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/35"
              />
              <button
                type="button"
                disabled={isBusy || !editingTitle.trim()}
                onClick={() => void handleSaveEdit(item.id)}
                aria-label={L('저장', '保存', 'Save')}
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg bg-forest-800 hover:bg-forest-900 text-white shrink-0 transition"
                title={L('저장', '保存', 'Save')}
              >
                <Check className="w-4 h-4" aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={cancelEdit}
                aria-label={L('취소', 'キャンセル', 'Cancel')}
                className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-ivory-200 text-charcoal-600 hover:bg-ivory-200 shrink-0 transition"
                title={L('취소', 'キャンセル', 'Cancel')}
              >
                <X className="w-4 h-4" aria-hidden="true" />
              </button>
            </div>
          ) : (
            <>
              <div className="flex-1 min-w-0 space-y-1">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span
                    className={`text-xs font-semibold break-words leading-snug ${
                      checked ? 'line-through text-charcoal-400' : 'text-charcoal-900'
                    }`}
                  >
                    {dispTitle}
                  </span>
                  {checked && isSharedMode && checkedByName && (
                    <span className="px-1.5 py-0.5 rounded-full bg-emerald-50 border border-emerald-200 text-[10px] font-bold text-emerald-800 shrink-0">
                      {checkedByName}
                    </span>
                  )}
                </div>
                {showTrans && (
                  <TranslateButton
                    visible={showTrans}
                    translated={isTranslated}
                    loading={translator.isTranslating(transKey)}
                    error={translator.getError(transKey)}
                    onClick={(e) => {
                      e.stopPropagation();
                      void translator.toggleTranslate(
                        transKey,
                        { title: item.title },
                        'todo-checklist-item'
                      );
                    }}
                  />
                )}
              </div>

              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => startEdit(item.id, item.title)}
                  aria-label={L('수정', '編集', 'Edit')}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-ivory-200 bg-white text-charcoal-600 hover:text-forest-800 hover:bg-ivory-100 hover:border-ivory-300 disabled:opacity-40 transition"
                  title={L('수정', '編集', 'Edit')}
                >
                  <Edit2 className="w-4 h-4" />
                </button>
                <button
                  type="button"
                  disabled={isBusy}
                  onClick={() => void handleDelete(item.id)}
                  aria-label={L('삭제', '削除', 'Delete')}
                  className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-ivory-200 bg-white text-charcoal-500 hover:text-rose-700 hover:bg-rose-50 hover:border-rose-200 disabled:opacity-40 transition"
                  title={L('삭제', '削除', 'Delete')}
                >
                  <Trash2 className="w-4 h-4" />
                </button>
                {canDrag && (
                  <button
                    type="button"
                    disabled={isBusy}
                    {...drag.getHandleProps(itemKey, uncheckedIdx)}
                    aria-label={L('드래그하여 순서 이동', 'ドラッグして並び替え', 'Drag to reorder')}
                    title={L('꾹 눌러 드래그로 순서 이동', 'ドラッグで並び替え', 'Drag to reorder')}
                    className="w-9 h-9 inline-flex items-center justify-center rounded-lg border border-ivory-300 bg-ivory-50 text-charcoal-500 hover:text-forest-800 hover:bg-ivory-100 cursor-grab active:cursor-grabbing select-none disabled:opacity-40 transition"
                  >
                    <GripVertical className="w-[18px] h-[18px]" />
                  </button>
                )}
              </div>
            </>
          )}
        </div>
        {!checked &&
          drag.shouldShowDropLineAfterLast(uncheckedIdx, displayedUnchecked.length) && (
            <DropIndicatorLine />
          )}
      </React.Fragment>
    );
  };

  return (
    <div className="border border-ivory-300 rounded-xl overflow-hidden bg-white">
      {/* Header */}
      <div className="px-3.5 py-2.5 bg-ivory-50 border-b border-ivory-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-1.5 min-w-0">
          <ListChecks className="w-4 h-4 text-forest-700 shrink-0" />
          <span className="text-xs font-bold text-charcoal-900">
            {L('할 일 체크리스트', 'ToDoチェックリスト', 'Todo Checklist')}
          </span>
          {progress.totalCount > 0 && (
            <span
              className={`px-1.5 py-0.5 rounded-full text-[10px] font-bold tabular-nums ${
                progress.isAllChecked
                  ? 'bg-emerald-100 text-emerald-800 border border-emerald-200'
                  : 'bg-forest-50 text-forest-800 border border-forest-200'
              }`}
            >
              {progress.checkedCount}/{progress.totalCount}
            </span>
          )}
        </div>
        <span className="text-[10px] font-semibold text-charcoal-500">
          {displayedUnchecked.length > 1
            ? L(
                '우측 ⋮⋮ 드래그로 순서 이동 · 전부 체크 시 완료',
                '右の⋮⋮をドラッグで並替・全チェックで完了',
                'Drag ⋮⋮ to reorder · All checked completes'
              )
            : L(
                '전부 체크하면 할 일 자동 완료',
                'すべてチェックで自動完了',
                'Auto-completes when all checked'
              )}
        </span>
      </div>

      {/* Progress Bar */}
      {progress.totalCount > 0 && (
        <div className="h-1.5 w-full bg-ivory-200 overflow-hidden">
          <div
            className={`w-full h-full origin-left transition-transform duration-200 ${
              progress.isAllChecked ? 'bg-emerald-600' : 'bg-forest-700'
            }`}
            style={{ transform: `scaleX(${percent / 100})` }}
          />
        </div>
      )}

      <div className="p-3 space-y-2.5">
        {/* Quick Add Input */}
        <form onSubmit={(e) => void handleAdd(e)} className="flex items-center gap-1.5">
          <input
            ref={addInputRef}
            type="text"
            value={newTitle}
            onChange={(e) => setNewTitle(e.target.value)}
            maxLength={200}
            placeholder={L(
              '항목 입력 후 Enter (예: 반찬 사기, 과일 사기)',
              '項目を入力してEnter（例: おかず・果物を買う）',
              'Add checklist item & press Enter...'
            )}
            className="flex-1 min-w-0 px-3 py-2 text-xs rounded-lg border border-ivory-300 bg-white focus:outline-none focus:ring-2 focus:ring-forest-500"
          />
          <button
            type="submit"
            disabled={adding || !newTitle.trim()}
            className="inline-flex items-center gap-1 px-3 py-2 rounded-lg bg-forest-800 hover:bg-forest-900 disabled:opacity-45 text-white text-xs font-bold shrink-0 transition"
          >
            <Plus className="w-4 h-4" />
            <span>{L('추가', '追加', 'Add')}</span>
          </button>
        </form>

        {error && (
          <div className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700">
            {error}
          </div>
        )}

        {/* Checklist Items (Unchecked first & draggable, Checked automatically below) */}
        {progress.totalCount === 0 ? (
          <p className="text-[11px] text-charcoal-400 text-center py-3">
            {L(
              '세부 체크리스트 항목을 추가해 보세요. 모든 항목을 완료하면 이 할 일이 자동으로 완료됩니다.',
              '細かいチェック項目を追加できます。すべて完了するとこのToDoも自動で完了になります。',
              'Add checklist steps. Checking all items will automatically complete this todo.'
            )}
          </p>
        ) : (
          <div className="space-y-1.5">
            {displayedUnchecked.map((entry, idx) => renderChecklistRow(entry, idx))}
            {progress.checkedItems.map((entry) => renderChecklistRow(entry, -1))}
          </div>
        )}
      </div>

      {/* Floating drag preview rendered in body portal so modal transforms never offset coordinates */}
      {drag.isDragging &&
        drag.floatingRect &&
        draggingEntry &&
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
            className="pointer-events-none flex items-center gap-2 px-2 py-2 rounded-xl border-2 border-forest-600 bg-white shadow-xl text-charcoal-900"
          >
            <span className="w-8 h-8 flex items-center justify-center shrink-0">
              <span className="w-5 h-5 rounded-md border-2 border-charcoal-300 bg-white" />
            </span>
            <span className="flex-1 min-w-0 text-xs font-bold break-words leading-snug line-clamp-2">
              {draggingEntry.item.title}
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
