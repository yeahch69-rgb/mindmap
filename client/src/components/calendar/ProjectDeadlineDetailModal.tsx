import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertCircle,
  BookMarked,
  Calendar,
  CheckCircle2,
  Clock,
  Edit2,
  ExternalLink,
  Loader2,
  Paperclip,
  Target,
  User,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import {
  CalendarEventItem,
  CollabSpace,
  ProjectCalendarSyncDetail,
  ProjectJumpFocusTarget,
} from '../../types/spaces';
import { diffDaysYmd } from '../../utils/calendarUtils';
import { getJstTodayStr } from '../../utils/dateTime';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { AttachmentGallery } from '../common/SharedAttachmentUI';
import { TranslateButton } from '../common/TranslateButton';
import { SpaceOriginBadge } from '../spaces/SpaceOriginBadge';

export interface ProjectSyncModalTarget {
  spaceId: number;
  sourceKind: 'NEXT_ACTION' | 'ENTRY';
  projectId: number;
  entryId: number | null;
  fallbackEvent?: CalendarEventItem | null;
}

interface ProjectDeadlineDetailModalProps {
  isOpen: boolean;
  target: ProjectSyncModalTarget | null;
  spacesById?: Map<number, CollabSpace>;
  showSpaceBadge?: boolean;
  realtimeTick: number;
  onClose: () => void;
  onJumpToMindmapProject: (projectId: number, focusTarget?: ProjectJumpFocusTarget) => void;
  onMutated?: () => void;
}

export const ProjectDeadlineDetailModal: React.FC<ProjectDeadlineDetailModalProps> = ({
  isOpen,
  target,
  spacesById,
  showSpaceBadge = false,
  realtimeTick,
  onClose,
  onJumpToMindmapProject,
  onMutated,
}) => {
  const { L } = useLanguage();
  const translator = useContentTranslation();

  const [detail, setDetail] = useState<ProjectCalendarSyncDetail | null>(null);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');

  // In-place Edit state
  const [isEditing, setIsEditing] = useState(false);
  const [editContent, setEditContent] = useState('');
  const [editDueDate, setEditDueDate] = useState('');
  const [editDueTime, setEditDueTime] = useState('');
  const [isSavingEdit, setIsSavingEdit] = useState(false);

  // In-place Complete state
  const [isCompletingConfirm, setIsCompletingConfirm] = useState(false);
  const [completeNote, setCompleteNote] = useState('');
  const [isSubmittingComplete, setIsSubmittingComplete] = useState(false);

  // Inline action error
  const [actionError, setActionError] = useState('');

  useEffect(() => {
    setIsEditing(false);
    setIsCompletingConfirm(false);
    setCompleteNote('');
    setActionError('');
  }, [isOpen, target?.spaceId, target?.sourceKind, target?.projectId, target?.entryId]);

  useEffect(() => {
    if (!isOpen || !target) {
      setDetail(null);
      setErrorMsg('');
      setLoading(false);
      return;
    }

    let cancelled = false;
    const kindPath = target.sourceKind === 'NEXT_ACTION' ? 'next-action' : 'entry';
    const targetId = target.sourceKind === 'NEXT_ACTION' ? target.projectId : target.entryId;

    if (!targetId) {
      setDetail(null);
      setErrorMsg(
        L(
          '연동된 마감 항목 정보를 불러올 수 없습니다.',
          '連携された期限項目の情報を読み込めませんでした。',
          'Could not load the synced deadline item.'
        )
      );
      return;
    }

    setLoading((prev) => (detail ? prev : true));
    setErrorMsg('');

    api
      .get<{ detail: ProjectCalendarSyncDetail }>(
        `/spaces/${target.spaceId}/project-deadlines/${kindPath}/${targetId}`
      )
      .then((res) => {
        if (cancelled) return;
        setDetail(res.detail || null);
        setErrorMsg('');
      })
      .catch((err: any) => {
        if (cancelled) return;
        setDetail(null);
        const status = Number(err?.status || err?.response?.status || 0);
        if (status === 403) {
          setErrorMsg(
            L(
              '이 프로젝트에 대한 접근 권한이 없습니다.',
              'このプロジェクトへのアクセス権限がありません。',
              'You do not have permission to view this project.'
            )
          );
        } else {
          setErrorMsg(
            L(
              '항목이 완료되었거나 프로젝트 상태가 변경되어 더 이상 공유 캘린더에 표시되지 않습니다.',
              '項目が完了したかプロジェクト状態が変更されたため、共有カレンダーには表示されなくなりました。',
              'This item has been completed or is no longer synced to the shared calendar.'
            )
          );
        }
      })
      .finally(() => {
        if (!cancelled) setLoading(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    target?.spaceId,
    target?.sourceKind,
    target?.projectId,
    target?.entryId,
    realtimeTick,
    L,
  ]);

  const startEdit = () => {
    if (!detail || !detail.can_edit) return;
    setIsCompletingConfirm(false);
    setActionError('');
    setEditContent(detail.content || '');
    setEditDueDate(detail.due_date || '');
    setEditDueTime(detail.due_time || '');
    setIsEditing(true);
  };

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!detail || isSavingEdit) return;
    const trimmedContent = editContent.trim();
    if (!trimmedContent && (detail.source_kind === 'NEXT_ACTION' || (detail.attachments?.length || 0) === 0)) {
      setActionError(L('내용을 입력해 주세요.', '内容を入力してください。', 'Please enter content.'));
      return;
    }

    const kindPath = detail.source_kind === 'NEXT_ACTION' ? 'next-action' : 'entry';
    const targetId = detail.source_kind === 'NEXT_ACTION' ? detail.project_id : detail.entry_id;
    if (!targetId) return;

    try {
      setIsSavingEdit(true);
      setActionError('');
      const res = await api.patch<{
        ok: boolean;
        removedFromCalendar?: boolean;
        detail?: ProjectCalendarSyncDetail | null;
      }>(`/spaces/${detail.space_id}/project-deadlines/${kindPath}/${targetId}`, {
        content: trimmedContent,
        due_date: editDueDate.trim() || null,
        due_time: detail.source_kind === 'ENTRY' && editDueDate.trim() ? editDueTime.trim() || null : null,
      });

      onMutated?.();
      if (res.removedFromCalendar || !res.detail) {
        setIsEditing(false);
        onClose();
      } else {
        setDetail(res.detail);
        setIsEditing(false);
      }
    } catch (err: any) {
      setActionError(
        err?.message ||
          L('수정 저장에 실패했습니다.', '変更の保存に失敗しました。', 'Failed to save changes.')
      );
    } finally {
      setIsSavingEdit(false);
    }
  };

  const handleConfirmComplete = async () => {
    if (!detail || isSubmittingComplete) return;
    const kindPath = detail.source_kind === 'NEXT_ACTION' ? 'next-action' : 'entry';
    const targetId = detail.source_kind === 'NEXT_ACTION' ? detail.project_id : detail.entry_id;
    if (!targetId) return;

    try {
      setIsSubmittingComplete(true);
      setActionError('');
      await api.post(`/spaces/${detail.space_id}/project-deadlines/${kindPath}/${targetId}/complete`, {
        note: completeNote.trim() || undefined,
      });
      onMutated?.();
      setIsCompletingConfirm(false);
      setCompleteNote('');
      onClose();
    } catch (err: any) {
      setActionError(
        err?.message ||
          L('완료 처리에 실패했습니다.', '完了処理に失敗しました。', 'Failed to mark as complete.')
      );
    } finally {
      setIsSubmittingComplete(false);
    }
  };

  const fallbackMeta = target?.fallbackEvent?.project_sync || null;
  const displayEmoji = detail?.project_emoji || fallbackMeta?.project_emoji || '📌';
  const displayColor = detail?.project_color || fallbackMeta?.project_color || '#1B4D3E';
  const displayProjectTitle = detail?.project_title || fallbackMeta?.project_title || '';

  const transKey = detail
    ? `proj-sync-detail-${detail.source_kind}-${detail.project_id}-${detail.entry_id || 0}`
    : 'proj-sync-detail-none';
  const isTranslated = detail ? translator.isTranslated(transKey) : false;
  const showTranslateBtn = detail
    ? translator.shouldShowButton(detail.project_title, detail.content, detail.intent_summary)
    : false;
  const translatedProjectTitle = detail
    ? translator.getText(transKey, 'project_title', detail.project_title)
    : displayProjectTitle;
  const translatedContent = detail
    ? translator.getText(transKey, 'content', detail.content)
    : '';
  const translatedIntent = detail
    ? translator.getText(transKey, 'intent_summary', detail.intent_summary)
    : '';

  const dDayInfo = useMemo(() => {
    if (!detail?.due_date) return null;
    const todayJst = getJstTodayStr();
    const diff = diffDaysYmd(todayJst, detail.due_date);
    if (diff === 0) {
      return {
        label: L('오늘 마감 (D-Day)', '本日締切 (D-Day)', 'Due Today (D-Day)'),
        tone: 'bg-amber-100 text-amber-900 border-amber-300',
      };
    }
    if (diff > 0) {
      return {
        label: `D-${diff}`,
        tone: 'bg-forest-50 text-forest-800 border-forest-200',
      };
    }
    return {
      label: L(`D+${Math.abs(diff)} 지연`, `D+${Math.abs(diff)} 超過`, `D+${Math.abs(diff)} overdue`),
      tone: 'bg-rose-100 text-rose-800 border-rose-300',
    };
  }, [detail?.due_date, L]);

  const entrySubtypeLabel = useMemo(() => {
    if (!detail || detail.source_kind !== 'ENTRY') return null;
    if (detail.entry_type === 'DIALOGUE_ME' || detail.entry_type === 'DIALOGUE_THEM') {
      return L('대화 기록', '会話記録', 'Dialogue');
    }
    if (detail.entry_type === 'INTENT') {
      return L('의도 · 결정', '意図・決定', 'Intent · Note');
    }
    return null;
  }, [detail, L]);

  const spaceObj = target ? spacesById?.get(target.spaceId) : undefined;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="lg"
      title={
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          {showSpaceBadge && spaceObj && <SpaceOriginBadge space={spaceObj} size="sm" />}
          <span
            className="inline-flex items-center justify-center w-6 h-6 rounded-lg text-sm shrink-0"
            style={{
              backgroundColor: `${displayColor}1F`,
              border: `1px solid ${displayColor}4D`,
            }}
          >
            {displayEmoji}
          </span>
          <span className="min-w-0 break-words">
            {translatedProjectTitle || L('연동 프로젝트 마감일', '連携プロジェクト期限', 'Synced Project Deadline')}
          </span>
        </div>
      }
    >
      {loading && !detail ? (
        <div className="py-12 flex flex-col items-center justify-center gap-2 text-xs text-charcoal-500">
          <Loader2 className="w-5 h-5 animate-spin text-forest-700" />
          <span>{L('프로젝트 마감 정보를 불러오는 중...', 'プロジェクト期限情報を読み込み中...', 'Loading project deadline...')}</span>
        </div>
      ) : errorMsg || !detail ? (
        <div className="py-8 space-y-4 text-center">
          <div className="inline-flex items-center justify-center w-11 h-11 rounded-full bg-amber-50 border border-amber-200 text-amber-700">
            <AlertCircle className="w-5 h-5" />
          </div>
          <p className="text-sm text-charcoal-700 leading-relaxed max-w-md mx-auto">
            {errorMsg ||
              L(
                '연동된 마감 항목을 찾을 수 없습니다.',
                '連携された期限項目が見つかりません。',
                'Synced deadline item not found.'
              )}
          </p>
          <div className="flex justify-center pt-2">
            <Button type="button" variant="secondary" onClick={onClose}>
              {L('닫기', '閉じる', 'Close')}
            </Button>
          </div>
        </div>
      ) : (
        <div className="space-y-4">
          {/* Top badges: Item Kind + Subtype + Translate */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <span
                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold text-white"
                style={{ backgroundColor: detail.project_color }}
              >
                {detail.source_kind === 'NEXT_ACTION' ? (
                  <Target className="w-3 h-3 shrink-0" />
                ) : (
                  <BookMarked className="w-3 h-3 shrink-0" />
                )}
                <span>
                  {detail.source_kind === 'NEXT_ACTION'
                    ? L('다음 할 일', '次のアクション', 'Next Step')
                    : L('타임라인 마감 기록', 'タイムライン期限記録', 'Timeline Deadline')}
                </span>
              </span>
              {entrySubtypeLabel && (
                <span className="px-2 py-0.5 rounded-full text-[11px] font-semibold bg-ivory-100 text-charcoal-700 border border-ivory-300">
                  {entrySubtypeLabel}
                </span>
              )}
            </div>

            <TranslateButton
              size="sm"
              visible={showTranslateBtn}
              translated={isTranslated}
              loading={translator.isTranslating(transKey)}
              error={translator.getError(transKey)}
              onClick={(e) => {
                e.stopPropagation();
                void translator.toggleTranslate(
                  transKey,
                  {
                    project_title: detail.project_title,
                    content: detail.content,
                    intent_summary: detail.intent_summary || '',
                  },
                  'project-deadline-detail'
                );
              }}
            />
          </div>

          {actionError && (
            <div className="p-2.5 rounded-xl bg-rose-50 border border-rose-200 text-xs text-rose-700 flex items-center gap-1.5">
              <AlertCircle className="w-4 h-4 shrink-0" />
              <span>{actionError}</span>
            </div>
          )}

          {isEditing ? (
            <form onSubmit={handleSaveEdit} className="p-4 rounded-xl bg-ivory-50 border border-forest-300 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold text-forest-900">
                  {detail.source_kind === 'NEXT_ACTION'
                    ? L('다음 할 일 바로 수정', '次のアクションを編集', 'Edit Next Step')
                    : L('마감 기록 바로 수정', '期限記録を編集', 'Edit Deadline Record')}
                </span>
                <button
                  type="button"
                  onClick={() => {
                    setIsEditing(false);
                    setActionError('');
                  }}
                  className="text-xs text-charcoal-500 hover:text-charcoal-800 inline-flex items-center gap-0.5"
                >
                  <X className="w-3.5 h-3.5" />
                  <span>{L('취소', 'キャンセル', 'Cancel')}</span>
                </button>
              </div>

              <div className="space-y-1">
                <label className="block text-[11px] font-bold text-charcoal-700">
                  {L('내용', '内容', 'Content')}
                </label>
                <textarea
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  rows={4}
                  className="w-full p-2.5 rounded-lg bg-white border border-ivory-300 text-sm text-charcoal-900 focus:outline-none focus:ring-2 focus:ring-forest-700/30"
                  placeholder={L('내용을 입력해 주세요.', '内容を入力してください。', 'Enter content')}
                />
                {isTranslated && (
                  <div className="p-2 rounded-lg bg-emerald-50/70 border border-emerald-200 text-xs text-emerald-900 whitespace-pre-wrap break-words">
                    <span className="font-bold mr-1.5">
                      {L('번역 미리보기:', '翻訳プレビュー:', 'Translation preview:')}
                    </span>
                    {translatedContent}
                  </div>
                )}
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div className="space-y-1">
                  <label className="block text-[11px] font-bold text-charcoal-700">
                    {L('마감일 (JST)', '期限日 (JST)', 'Due Date (JST)')}
                  </label>
                  <div className="flex items-center gap-1.5">
                    <input
                      type="date"
                      value={editDueDate}
                      onChange={(e) => setEditDueDate(e.target.value)}
                      className="flex-1 min-w-0 p-2 rounded-lg bg-white border border-ivory-300 text-xs font-mono font-bold text-charcoal-900"
                    />
                    {editDueDate && (
                      <button
                        type="button"
                        onClick={() => {
                          setEditDueDate('');
                          setEditDueTime('');
                        }}
                        className="px-2 py-2 rounded-lg bg-white border border-ivory-300 text-[11px] font-bold text-charcoal-600 hover:bg-ivory-100 shrink-0"
                        title={L('마감일 해제', '期限を解除', 'Clear date')}
                      >
                        {L('해제', '解除', 'Clear')}
                      </button>
                    )}
                  </div>
                </div>

                {detail.source_kind === 'ENTRY' && (
                  <div className="space-y-1">
                    <label className="block text-[11px] font-bold text-charcoal-700">
                      {L('마감 시각 (선택 · 24시간)', '期限時刻（任意・24時間）', 'Due Time (Optional · 24h)')}
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="time"
                        value={editDueTime}
                        disabled={!editDueDate}
                        onChange={(e) => setEditDueTime(e.target.value)}
                        className="flex-1 min-w-0 p-2 rounded-lg bg-white border border-ivory-300 text-xs font-mono font-bold text-charcoal-900 disabled:opacity-50"
                      />
                      {editDueTime && (
                        <button
                          type="button"
                          onClick={() => setEditDueTime('')}
                          className="px-2 py-2 rounded-lg bg-white border border-ivory-300 text-[11px] font-bold text-charcoal-600 hover:bg-ivory-100 shrink-0"
                        >
                          {L('종일', '終日', 'All day')}
                        </button>
                      )}
                    </div>
                  </div>
                )}
              </div>

              {!editDueDate && (
                <p className="text-[11px] text-amber-800 bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5">
                  {L(
                    '마감일을 해제하면 프로젝트에는 기록이 유지되지만 공유 캘린더에서는 즉시 사라집니다.',
                    '期限を解除するとプロジェクトには残りますが、共有カレンダーからは即座に非表示になります。',
                    'Clearing the due date keeps the item in the project but removes it from the shared calendar.'
                  )}
                </p>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <Button
                  type="button"
                  variant="secondary"
                  size="sm"
                  onClick={() => {
                    setIsEditing(false);
                    setActionError('');
                  }}
                >
                  {L('취소', 'キャンセル', 'Cancel')}
                </Button>
                <Button type="submit" variant="primary" size="sm" isLoading={isSavingEdit}>
                  {L('저장', '保存', 'Save')}
                </Button>
              </div>
            </form>
          ) : (
            <>
              <div className="p-3 rounded-xl bg-ivory-50 border border-ivory-200 flex flex-wrap items-center justify-between gap-2">
                <div className="flex flex-wrap items-center gap-3 text-xs sm:text-sm font-bold text-charcoal-900">
                  <span className="inline-flex items-center gap-1.5">
                    <Calendar className="w-4 h-4 text-forest-700 shrink-0" />
                    <span className="font-mono">{detail.due_date}</span>
                  </span>
                  <span className="inline-flex items-center gap-1 text-charcoal-600 font-semibold">
                    <Clock className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {detail.due_time
                        ? detail.due_time
                        : L('하루 종일', '終日', 'All Day')}
                    </span>
                  </span>
                </div>
                {dDayInfo && (
                  <span className={`px-2.5 py-0.5 rounded-full text-[11px] font-bold border ${dDayInfo.tone}`}>
                    {dDayInfo.label}
                  </span>
                )}
              </div>

              <div className="p-4 rounded-xl bg-white border border-ivory-300 shadow-2xs space-y-2">
                <div className="text-[11px] font-bold text-charcoal-500 uppercase tracking-wide">
                  {detail.source_kind === 'NEXT_ACTION'
                    ? L('다음 할 일 내용', '次のアクション内容', 'Next Step Details')
                    : L('마감 기록 전체 내용', '期限記録の内容', 'Deadline Record Details')}
                </div>
                <p className="text-sm text-charcoal-900 whitespace-pre-wrap break-words leading-relaxed">
                  {translatedContent}
                </p>
              </div>
            </>
          )}

          {isCompletingConfirm && (
            <div className="p-3.5 rounded-xl bg-emerald-50 border border-emerald-300 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                  <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />
                  <span>
                    {L(
                      '이 항목을 완료 처리할까요?',
                      'この項目を完了にしますか？',
                      'Mark this item as complete?'
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsCompletingConfirm(false);
                    setCompleteNote('');
                  }}
                  className="text-xs text-emerald-800 hover:underline"
                >
                  {L('취소', 'キャンセル', 'Cancel')}
                </button>
              </div>
              <input
                type="text"
                value={completeNote}
                onChange={(e) => setCompleteNote(e.target.value)}
                placeholder={L(
                  '완료 메모 (선택 · 비워두면 기존 내용으로 완료 기록 생성)',
                  '完了メモ（任意・空欄時は元の内容で完了記録を作成）',
                  'Completion note (optional)'
                )}
                className="w-full p-2 rounded-lg bg-white border border-emerald-300 text-xs text-charcoal-900 focus:outline-none focus:ring-2 focus:ring-emerald-600/30"
              />
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] text-emerald-800">
                  {L(
                    '프로젝트 타임라인에 완료 기록이 추가되고 달력에서 즉시 사라집니다.',
                    'プロジェクトに完了記録が追加され、カレンダーから即座に消えます。',
                    'Logs completion in the project timeline and removes it from the calendar.'
                  )}
                </span>
                <div className="flex items-center gap-1.5 ml-auto">
                  <Button
                    type="button"
                    variant="secondary"
                    size="sm"
                    onClick={() => {
                      setIsCompletingConfirm(false);
                      setCompleteNote('');
                    }}
                  >
                    {L('취소', 'キャンセル', 'Cancel')}
                  </Button>
                  <Button
                    type="button"
                    variant="primary"
                    size="sm"
                    isLoading={isSubmittingComplete}
                    onClick={() => void handleConfirmComplete()}
                  >
                    {L('완료 확정', '完了にする', 'Confirm Complete')}
                  </Button>
                </div>
              </div>
            </div>
          )}

          {(detail.author_name || detail.speaker_name || detail.entry_date) && (
            <div className="flex flex-wrap items-center gap-3 text-xs text-charcoal-600 px-1">
              {(detail.speaker_name || detail.author_name) && (
                <span className="inline-flex items-center gap-1">
                  <User className="w-3.5 h-3.5 text-charcoal-400 shrink-0" />
                  <span>
                    {detail.speaker_name
                      ? `${detail.speaker_name}${detail.author_name && detail.author_name !== detail.speaker_name ? ` (${detail.author_name})` : ''}`
                      : detail.author_name}
                  </span>
                </span>
              )}
              {detail.entry_date && (
                <span className="text-charcoal-500">
                  {L('기록일:', '記録日:', 'Recorded:')} {detail.entry_date}
                  {detail.entry_time ? ` ${detail.entry_time}` : ''}
                </span>
              )}
            </div>
          )}

          <div
            className="p-3.5 rounded-xl border space-y-1.5"
            style={{
              backgroundColor: `${detail.project_color}0D`,
              borderColor: `${detail.project_color}33`,
            }}
          >
            <div className="flex items-center gap-2 text-xs font-bold text-charcoal-900">
              <span className="text-base leading-none shrink-0">{detail.project_emoji || '📌'}</span>
              <span className="break-words">{translatedProjectTitle}</span>
            </div>
            {detail.intent_summary && (
              <p className="text-xs text-charcoal-700 whitespace-pre-wrap break-words leading-relaxed">
                {translatedIntent}
              </p>
            )}
          </div>

          {detail.attachments && detail.attachments.length > 0 && (
            <div className="space-y-2">
              <div className="flex items-center gap-1.5 text-xs font-bold text-charcoal-800">
                <Paperclip className="w-3.5 h-3.5 text-forest-700" />
                <span>
                  {L(
                    `첨부파일 (${detail.attachments.length})`,
                    `添付ファイル (${detail.attachments.length})`,
                    `Attachments (${detail.attachments.length})`
                  )}
                </span>
              </div>
              <AttachmentGallery attachments={detail.attachments} />
            </div>
          )}

          <div className="pt-3 border-t border-ivory-200 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
            <div className="flex flex-wrap items-center gap-1.5">
              {detail.can_complete && !isEditing && (
                <button
                  type="button"
                  onClick={() => {
                    setActionError('');
                    setIsCompletingConfirm((v) => !v);
                  }}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-xs font-bold transition shadow-2xs"
                >
                  <CheckCircle2 className="w-3.5 h-3.5" />
                  <span>{L('완료 처리', '完了にする', 'Mark Complete')}</span>
                </button>
              )}
              {detail.can_edit && !isEditing && (
                <button
                  type="button"
                  onClick={startEdit}
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-xl bg-white hover:bg-ivory-100 border border-ivory-300 text-charcoal-800 text-xs font-bold transition"
                >
                  <Edit2 className="w-3.5 h-3.5 text-forest-700" />
                  <span>{L('바로 수정', '編集', 'Edit')}</span>
                </button>
              )}
              {!detail.can_edit && !isEditing && detail.source_kind === 'ENTRY' && (
                <span className="text-[11px] text-charcoal-500">
                  {L(
                    '타인이 작성한 기록은 완료 처리하거나 프로젝트에서 수정 요청할 수 있습니다.',
                    '他メンバーの記録は完了処理またはプロジェクトから修正依頼できます。',
                    'You can complete this item or request edits in the project.'
                  )}
                </span>
              )}
            </div>

            <div className="flex items-center justify-end gap-2 shrink-0">
              <Button type="button" variant="secondary" onClick={onClose}>
                {L('닫기', '閉じる', 'Close')}
              </Button>
              <Button
                type="button"
                variant="primary"
                onClick={() => {
                  const pid = detail.project_id;
                  const focusTarget: ProjectJumpFocusTarget = {
                    sourceKind: detail.source_kind,
                    entryId: detail.entry_id,
                  };
                  onClose();
                  onJumpToMindmapProject(pid, focusTarget);
                }}
              >
                <span className="inline-flex items-center gap-1.5">
                  <ExternalLink className="w-3.5 h-3.5" />
                  <span>{L('프로젝트로 이동', 'プロジェクトへ移動', 'Go to Project')}</span>
                </span>
              </Button>
            </div>
          </div>
        </div>
      )}
    </Modal>
  );
};
