import React, { useMemo, useRef, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  Check,
  Edit2,
  ListChecks,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { useContentTranslation } from '../../hooks/useContentTranslation';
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
  const [reorderingId, setReorderingId] = useState<number | null>(null);
  const [error, setError] = useState('');

  const addInputRef = useRef<HTMLInputElement | null>(null);
  const isSharedMode = event.todo_completion_mode !== 'INDIVIDUAL';

  const progress = useMemo(
    () => getTodoChecklistOccurrenceProgress(event, occurrenceDate, currentUserId),
    [event, occurrenceDate, currentUserId]
  );

  const canonicalItems = useMemo(
    () =>
      [...(event.todo_checklist_items || [])].sort(
        (a, b) => a.sort_order - b.sort_order || a.id - b.id
      ),
    [event.todo_checklist_items]
  );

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

  const handleMoveUnchecked = async (itemId: number, dir: -1 | 1) => {
    if (reorderingId !== null) return;
    const uncheckedIds = progress.uncheckedItems.map((u) => u.item.id);
    const idx = uncheckedIds.indexOf(itemId);
    const swapIdx = idx + dir;
    if (idx < 0 || swapIdx < 0 || swapIdx >= uncheckedIds.length) return;

    const targetId = uncheckedIds[swapIdx];
    const allIds = canonicalItems.map((i) => i.id);
    const posA = allIds.indexOf(itemId);
    const posB = allIds.indexOf(targetId);
    if (posA < 0 || posB < 0) return;

    const nextIds = [...allIds];
    [nextIds[posA], nextIds[posB]] = [nextIds[posB], nextIds[posA]];

    try {
      setReorderingId(itemId);
      const res = await api.post<{ event: CalendarEventItem }>(
        `/spaces/${spaceId}/events/${event.id}/todo-checklist/reorder`,
        { ordered_ids: nextIds }
      );
      if (res.event) {
        onEventUpdated(res.event);
      }
    } catch (err: any) {
      setError(
        err?.message || L('순서 변경에 실패했습니다.', '並び替えに失敗しました。', 'Failed to reorder.')
      );
    } finally {
      setReorderingId(null);
    }
  };

  const percent =
    progress.totalCount > 0 ? Math.round((progress.checkedCount / progress.totalCount) * 100) : 0;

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
          {L(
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
            className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white focus:outline-none focus:ring-2 focus:ring-forest-500"
          />
          <button
            type="submit"
            disabled={adding || !newTitle.trim()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-forest-800 hover:bg-forest-900 disabled:opacity-45 text-white text-xs font-bold shrink-0 transition"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>{L('추가', '追加', 'Add')}</span>
          </button>
        </form>

        {error && (
          <div className="px-2.5 py-1.5 rounded-lg bg-rose-50 border border-rose-200 text-[11px] font-semibold text-rose-700">
            {error}
          </div>
        )}

        {/* Checklist Items (Unchecked first, Checked automatically below) */}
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
            {progress.orderedItems.map((entry) => {
              const { item, checked, checkedByName } = entry;
              const isEditing = editingId === item.id;
              const isBusy =
                togglingId === item.id ||
                deletingId === item.id ||
                reorderingId === item.id ||
                savingEditId === item.id;

              const uncheckedIndex = checked
                ? -1
                : progress.uncheckedItems.findIndex((u) => u.item.id === item.id);
              const canMoveUp = !checked && uncheckedIndex > 0;
              const canMoveDown =
                !checked && uncheckedIndex >= 0 && uncheckedIndex < progress.uncheckedItems.length - 1;

              const transKey = `todo-chk-${item.id}`;
              const isTranslated = translator.isTranslated(transKey);
              const showTrans = translator.shouldShowButton(item.title);
              const dispTitle = translator.getText(transKey, 'title', item.title);

              return (
                <div
                  key={item.id}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border transition ${
                    checked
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
                    className={`w-5 h-5 rounded-md border-2 flex items-center justify-center shrink-0 transition ${
                      checked
                        ? 'bg-emerald-600 border-emerald-700 text-white'
                        : 'bg-white border-charcoal-300 hover:border-emerald-600 text-transparent'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                  </button>

                  {isEditing ? (
                    <div className="flex-1 min-w-0 flex items-center gap-1">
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
                        className="flex-1 min-w-0 px-2 py-1 text-xs rounded-lg border border-forest-400 bg-white text-charcoal-900 focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/35"
                      />
                      <button
                        type="button"
                        disabled={isBusy || !editingTitle.trim()}
                        onClick={() => void handleSaveEdit(item.id)}
                        aria-label={L('저장', '保存', 'Save')}
                        className="p-1 rounded-lg bg-forest-800 hover:bg-forest-900 text-white shrink-0"
                        title={L('저장', '保存', 'Save')}
                      >
                        <Check className="w-3.5 h-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={cancelEdit}
                        className="p-1 rounded-lg text-charcoal-500 hover:bg-ivory-200 shrink-0"
                        title={L('취소', 'キャンセル', 'Cancel')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  ) : (
                    <>
                      <div className="flex-1 min-w-0 flex flex-wrap items-center gap-1.5">
                        <span
                          className={`text-xs font-semibold break-words ${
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

                      <div className="flex items-center gap-0.5 shrink-0">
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
                        {!checked && progress.uncheckedItems.length > 1 && (
                          <>
                            <button
                              type="button"
                              disabled={!canMoveUp || isBusy}
                              onClick={() => void handleMoveUnchecked(item.id, -1)}
                              className="p-1 rounded-md text-charcoal-400 hover:text-charcoal-800 hover:bg-ivory-100 disabled:opacity-30 transition"
                              title={L('위로 이동', '上へ移動', 'Move up')}
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              disabled={!canMoveDown || isBusy}
                              onClick={() => void handleMoveUnchecked(item.id, 1)}
                              className="p-1 rounded-md text-charcoal-400 hover:text-charcoal-800 hover:bg-ivory-100 disabled:opacity-30 transition"
                              title={L('아래로 이동', '下へ移動', 'Move down')}
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => startEdit(item.id, item.title)}
                          className="p-1 rounded-md text-charcoal-400 hover:text-forest-700 hover:bg-ivory-100 transition"
                          title={L('수정', '編集', 'Edit')}
                        >
                          <Edit2 className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          disabled={isBusy}
                          onClick={() => void handleDelete(item.id)}
                          className="p-1 rounded-md text-charcoal-400 hover:text-rose-600 hover:bg-rose-50 transition"
                          title={L('삭제', '削除', 'Delete')}
                        >
                          <Trash2 className="w-3 h-3" />
                        </button>
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
