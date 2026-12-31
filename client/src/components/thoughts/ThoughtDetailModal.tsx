import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
  ArrowRight,
  Bell,
  BellRing,
  BookMarked,
  Calendar,
  CalendarPlus,
  Check,
  CheckCircle2,
  CheckSquare,
  Edit2,
  Eye,
  History,
  Lightbulb,
  MessageSquare,
  Pin,
  Plus,
  RotateCcw,
  Send,
  Sparkles,
  ThumbsDown,
  ThumbsUp,
  Trash2,
  User,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  CollabSpace,
  SharedThought,
  ThoughtChecklistItem,
  ThoughtComment,
  ThoughtCommentType,
  ThoughtNotificationPrefs,
  ThoughtRevision,
  ThoughtStance,
  ThoughtStatus,
  ThoughtType,
} from '../../types/spaces';
import { formatJstTime, getJstDateKey } from '../../utils/dateTime';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { TranslateButton } from '../common/TranslateButton';
import { SpaceOriginBadge } from '../spaces/SpaceOriginBadge';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import { AttachmentGallery, AttachmentPicker } from '../common/SharedAttachmentUI';
import {
  attachSharedFilesToEntity,
  deleteDraftSharedAttachment,
  detachSharedAttachmentFromEntity,
  type SharedAttachment,
} from '../../utils/sharedAttachments';
import {
  hasAnyThoughtNotificationPref,
  ThoughtNotificationPrefsModal,
} from './ThoughtNotificationPrefsModal';

interface ThoughtDetailModalProps {
  isOpen: boolean;
  onClose: () => void;
  space: CollabSpace | null;
  showSpaceBadge?: boolean;
  thoughtId: number | null;
  initialEditMode?: boolean;
  realtimeTick: number;
  onOpenProposeDate: (thought: SharedThought) => void;
  onOpenSendToMindmap: (thought: SharedThought) => void;
  onJumpToCalendarEvent: (eventId: number, startDate: string, spaceId?: number) => void;
  onJumpToMindmapProject: (projectId: number) => void;
  onAutoArchived?: (spaceId: number, thoughtId: number, itemId?: number) => void;
  onMutated: () => void;
}

export const ThoughtDetailModal: React.FC<ThoughtDetailModalProps> = ({
  isOpen,
  onClose,
  space,
  showSpaceBadge = false,
  thoughtId,
  initialEditMode = false,
  realtimeTick,
  onOpenProposeDate,
  onOpenSendToMindmap,
  onJumpToCalendarEvent,
  onJumpToMindmapProject,
  onAutoArchived,
  onMutated,
}) => {
  const { user } = useAuth();
  const { L } = useLanguage();
  const translator = useContentTranslation();

  const [thought, setThought] = useState<SharedThought | null>(null);
  const [comments, setComments] = useState<ThoughtComment[]>([]);
  const [revisions, setRevisions] = useState<ThoughtRevision[]>([]);
  const [loading, setLoading] = useState(false);

  // Edit mode
  const [isEditing, setIsEditing] = useState(false);
  const [editType, setEditType] = useState<ThoughtType>('NOTE');
  const [editTitle, setEditTitle] = useState('');
  const [editContent, setEditContent] = useState('');
  const [editConclusion, setEditConclusion] = useState('');
  const [editTagsText, setEditTagsText] = useState('');
  const [editImportant, setEditImportant] = useState(false);
  const [editAttachments, setEditAttachments] = useState<SharedAttachment[]>([]);
  const [showRevisions, setShowRevisions] = useState(false);

  // IDEA resolve / conclusion inline box
  const [conclusionDraft, setConclusionDraft] = useState('');
  const [editingConclusion, setEditingConclusion] = useState(false);
  const [savingConclusion, setSavingConclusion] = useState(false);

  // CHECKLIST management state
  const [newCheckContent, setNewCheckContent] = useState('');
  const [newCheckAssignee, setNewCheckAssignee] = useState<number | ''>('');
  const [addingCheck, setAddingCheck] = useState(false);
  const [editingCheckId, setEditingCheckId] = useState<number | null>(null);
  const [editingCheckText, setEditingCheckText] = useState('');

  // Per-thought notification prefs modal
  const [showNotifPrefs, setShowNotifPrefs] = useState(false);

  // Comment / Proposal composer
  const [commentType, setCommentType] = useState<ThoughtCommentType>('COMMENT');
  const [commentInput, setCommentInput] = useState('');
  const [commentAttachments, setCommentAttachments] = useState<SharedAttachment[]>([]);
  const [submitting, setSubmitting] = useState(false);

  // Merge preview modal inline
  const [mergingComment, setMergingComment] = useState<ThoughtComment | null>(null);
  const [mergedPreview, setMergedPreview] = useState('');

  const fetchDetail = useCallback(
    async (autoOpenEdit = false) => {
      if (!thoughtId || !space) return;
      try {
        const res = await api.get<{
          thought: SharedThought;
          comments: ThoughtComment[];
          revisions: ThoughtRevision[];
        }>(`/spaces/${space.id}/thoughts/${thoughtId}`);
        setThought(res.thought);
        setComments(res.comments || []);
        setRevisions(res.revisions || []);
        if (res.thought) {
          setConclusionDraft(res.thought.conclusion || '');
        }
        if (autoOpenEdit && res.thought) {
          setEditType(res.thought.thought_type || 'NOTE');
          setEditTitle(res.thought.title || '');
          setEditContent(res.thought.content);
          setEditConclusion(res.thought.conclusion || '');
          setEditTagsText((res.thought.tags || []).join(', '));
          setEditImportant(Boolean(res.thought.is_important));
          setEditAttachments(res.thought.attachments || []);
          setIsEditing(true);
        }
      } catch {
        // ignore if deleted
      }
    },
    [space?.id, thoughtId]
  );

  useEffect(() => {
    if (!isOpen || !thoughtId) return;
    setIsEditing(false);
    setMergingComment(null);
    setShowRevisions(false);
    setEditingConclusion(false);
    setEditingCheckId(null);
    setShowNotifPrefs(false);
    setNewCheckContent('');
    setNewCheckAssignee('');
    setLoading(true);
    void fetchDetail(initialEditMode).finally(() => setLoading(false));
  }, [isOpen, thoughtId, initialEditMode, fetchDetail]);

  useEffect(() => {
    if (isOpen && thoughtId && realtimeTick > 0) {
      void fetchDetail();
    }
  }, [realtimeTick, isOpen, thoughtId, fetchDetail]);

  const startEditing = () => {
    if (!thought) return;
    setEditType(thought.thought_type || 'NOTE');
    setEditTitle(thought.title || '');
    setEditContent(thought.content);
    setEditConclusion(thought.conclusion || '');
    setEditTagsText(thought.tags.join(', '));
    setEditImportant(Boolean(thought.is_important));
    setEditAttachments(thought.attachments || []);
    setIsEditing(true);
  };

  const canSaveEdit = Boolean(
    editContent.trim() || editAttachments.length > 0 || (thought?.checklist_items?.length || 0) > 0
  );

  const handleSaveEdit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!space || !thought || !canSaveEdit) return;
    const tags = editTagsText
      .split(/[,\s]+/)
      .map((s) => s.replace(/^#/, '').trim())
      .filter(Boolean);
    await api.patch(`/spaces/${space.id}/thoughts/${thought.id}`, {
      thought_type: editType,
      title: editTitle.trim(),
      content: editContent.trim(),
      conclusion: editConclusion.trim(),
      tags,
      is_important: editImportant,
      attachment_ids: editAttachments.map((a) => a.id),
    });
    setIsEditing(false);
    await fetchDetail();
    onMutated();
  };

  const handleChangeThoughtType = async (nextType: ThoughtType) => {
    if (!space || !thought || thought.thought_type === nextType) return;
    const res = await api.patch<{ thought: SharedThought }>(
      `/spaces/${space.id}/thoughts/${thought.id}`,
      { thought_type: nextType }
    );
    setThought(res.thought);
    onMutated();
  };

  const handleToggleArchive = async () => {
    if (!space || !thought) return;
    const nextStatus: ThoughtStatus = thought.status === 'ARCHIVED' ? 'NEW' : 'ARCHIVED';
    const res = await api.patch<{ thought: SharedThought }>(
      `/spaces/${space.id}/thoughts/${thought.id}`,
      { status: nextStatus }
    );
    setThought(res.thought);
    onMutated();
  };

  const handleToggleAck = async () => {
    if (!space || !thought) return;
    const res = await api.post<{ thought: SharedThought }>(
      `/spaces/${space.id}/thoughts/${thought.id}/ack`
    );
    setThought(res.thought);
    onMutated();
  };

  const handleSaveResolve = async (nextStatus: 'RESOLVED' | 'DISCUSSING') => {
    if (!space || !thought || savingConclusion) return;
    try {
      setSavingConclusion(true);
      const res = await api.patch<{ thought: SharedThought }>(
        `/spaces/${space.id}/thoughts/${thought.id}`,
        {
          status: nextStatus,
          conclusion: conclusionDraft.trim(),
        }
      );
      setThought(res.thought);
      setEditingConclusion(false);
      onMutated();
    } finally {
      setSavingConclusion(false);
    }
  };

  const handleAddCheckItem = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!space || !thought || !newCheckContent.trim() || addingCheck) return;
    try {
      setAddingCheck(true);
      const res = await api.post<{ thought: SharedThought }>(
        `/spaces/${space.id}/thoughts/${thought.id}/checklist`,
        {
          content: newCheckContent.trim(),
          assignee_id: typeof newCheckAssignee === 'number' ? newCheckAssignee : null,
        }
      );
      setThought(res.thought);
      setNewCheckContent('');
      onMutated();
    } finally {
      setAddingCheck(false);
    }
  };

  const handleToggleCheckItem = async (item: ThoughtChecklistItem) => {
    if (!space || !thought) return;
    const res = await api.patch<{ thought: SharedThought; auto_archived?: boolean }>(
      `/spaces/${space.id}/thoughts/${thought.id}/checklist/${item.id}`,
      { is_done: !item.is_done }
    );
    setThought(res.thought);
    onMutated();
    if (res.auto_archived) {
      onAutoArchived?.(space.id, thought.id, item.id);
    }
  };

  const handleChangeCheckAssignee = async (item: ThoughtChecklistItem, assigneeId: number | null) => {
    if (!space || !thought) return;
    const res = await api.patch<{ thought: SharedThought }>(
      `/spaces/${space.id}/thoughts/${thought.id}/checklist/${item.id}`,
      { assignee_id: assigneeId }
    );
    setThought(res.thought);
    onMutated();
  };

  const handleSaveCheckItemText = async (item: ThoughtChecklistItem) => {
    if (!space || !thought || !editingCheckText.trim()) return;
    const res = await api.patch<{ thought: SharedThought }>(
      `/spaces/${space.id}/thoughts/${thought.id}/checklist/${item.id}`,
      { content: editingCheckText.trim() }
    );
    setThought(res.thought);
    setEditingCheckId(null);
    setEditingCheckText('');
    onMutated();
  };

  const handleDeleteCheckItem = async (item: ThoughtChecklistItem) => {
    if (!space || !thought) return;
    const res = await api.delete<{ thought: SharedThought }>(
      `/spaces/${space.id}/thoughts/${thought.id}/checklist/${item.id}`
    );
    setThought(res.thought);
    onMutated();
  };

  const handleToggleSingleComplete = async () => {
    if (!space || !thought) return;
    const nextCompleted = !thought.is_completed && thought.status !== 'ARCHIVED';
    const res = await api.patch<{ thought: SharedThought; auto_archived?: boolean }>(
      `/spaces/${space.id}/thoughts/${thought.id}`,
      { is_completed: nextCompleted }
    );
    setThought(res.thought);
    onMutated();
    if (res.auto_archived) {
      onAutoArchived?.(space.id, thought.id);
    }
  };

  const handleAttachToThought = async (uploaded: SharedAttachment[]) => {
    if (!thought || uploaded.length === 0) return;
    const updated = await attachSharedFilesToEntity(
      'THOUGHT',
      thought.id,
      uploaded.map((a) => a.id)
    );
    setThought((prev) => (prev ? { ...prev, attachments: updated } : prev));
    onMutated();
  };

  const handleDetachThoughtAttachment = async (att: SharedAttachment) => {
    if (!thought) return;
    const remaining = await detachSharedAttachmentFromEntity('THOUGHT', thought.id, att.id);
    setThought((prev) => (prev ? { ...prev, attachments: remaining } : prev));
    onMutated();
  };

  const handleDeleteComment = async (commentId: number) => {
    if (!space || !thought) return;
    if (!window.confirm(L('이 댓글을 삭제할까요?', 'このコメントを削除しますか？', 'Delete this comment?'))) {
      return;
    }
    await api.delete(`/spaces/${space.id}/thoughts/${thought.id}/comments/${commentId}`);
    setComments((prev) => prev.filter((c) => c.id !== commentId));
    onMutated();
  };

  const handleDetachCommentAttachment = async (commentId: number, att: SharedAttachment) => {
    const remaining = await detachSharedAttachmentFromEntity('THOUGHT_COMMENT', commentId, att.id);
    setComments((prev) =>
      prev.map((c) => (c.id === commentId ? { ...c, attachments: remaining } : c))
    );
    onMutated();
  };

  const handleToggleImportant = async (nextImportant: boolean) => {
    if (!space || !thought) return;
    await api.patch(`/spaces/${space.id}/thoughts/${thought.id}`, {
      is_important: nextImportant,
    });
    await fetchDetail();
    onMutated();
  };

  const handleTogglePin = async () => {
    if (!space || !thought) return;
    await api.patch(`/spaces/${space.id}/thoughts/${thought.id}`, {
      is_pinned: !thought.is_pinned,
    });
    await fetchDetail();
    onMutated();
  };

  const handleDelete = async () => {
    if (!space || !thought) return;
    if (!window.confirm(L('이 메모 카드를 삭제할까요?', 'このメモを削除しますか？', 'Delete this memo?'))) {
      return;
    }
    await api.delete(`/spaces/${space.id}/thoughts/${thought.id}`);
    onMutated();
    onClose();
  };

  const handleReact = async (stance: ThoughtStance) => {
    if (!space || !thought) return;
    await api.post(`/spaces/${space.id}/thoughts/${thought.id}/react`, { stance });
    await fetchDetail();
    onMutated();
  };

  const handleSubmitComment = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!space || !thought || (!commentInput.trim() && commentAttachments.length === 0) || submitting) return;
    try {
      setSubmitting(true);
      await api.post(`/spaces/${space.id}/thoughts/${thought.id}/comments`, {
        comment_type: commentType,
        content: commentInput.trim(),
        attachment_ids: commentAttachments.map((a) => a.id),
      });
      setCommentInput('');
      setCommentAttachments([]);
      setCommentType('COMMENT');
      await fetchDetail();
      onMutated();
    } finally {
      setSubmitting(false);
    }
  };

  const openMergePreview = (c: ThoughtComment) => {
    if (!thought) return;
    setMergingComment(c);
    if (c.comment_type === 'EDIT_PROPOSAL') {
      setMergedPreview(c.content);
    } else {
      setMergedPreview(`${thought.content.trim()}\n\n+ [${c.author_name}] ${c.content.trim()}`);
    }
  };

  const confirmMergeProposal = async () => {
    if (!space || !thought || !mergingComment) return;
    await api.post(`/spaces/${space.id}/thoughts/${thought.id}/comments/${mergingComment.id}/apply`, {
      mergedContent: mergedPreview.trim(),
    });
    setMergingComment(null);
    setMergedPreview('');
    await fetchDetail();
    onMutated();
  };

  const handleVoteEvent = async (eventId: number, vote: 'AVAILABLE' | 'UNAVAILABLE') => {
    if (!space) return;
    await api.post(`/spaces/${space.id}/events/${eventId}/vote`, { vote });
    await fetchDetail();
    onMutated();
  };

  const handleConfirmEvent = async (eventId: number, hasOtherProposals: boolean) => {
    if (!space) return;
    await api.post(`/spaces/${space.id}/events/${eventId}/confirm`, {
      cancelOtherProposals: hasOtherProposals,
    });
    await fetchDetail();
    onMutated();
  };

  const handleNotifPrefsUpdated = (_tid: number, prefs: ThoughtNotificationPrefs) => {
    setThought((prev) => (prev ? { ...prev, my_notification_prefs: prefs } : prev));
    onMutated();
  };

  const tType: ThoughtType = thought?.thought_type || 'NOTE';
  const goodList = (thought?.reactions || []).filter((r) => r.stance === 'GOOD');
  const thinkList = (thought?.reactions || []).filter((r) => r.stance === 'THINK');
  const badList = (thought?.reactions || []).filter((r) => r.stance === 'BAD');
  const myStance = (thought?.reactions || []).find((r) => r.user_id === user?.id)?.stance || null;
  const acks = thought?.acks || [];
  const ackedByMe = acks.some((a) => a.user_id === user?.id);
  const checklist = thought?.checklist_items || [];
  const doneCount = checklist.filter((ci) => ci.is_done).length;
  const hasCustomNotif = hasAnyThoughtNotificationPref(thought?.my_notification_prefs);
  const proposedLinkedCount = (thought?.linked_events || []).filter((e) => e.event_status === 'PROPOSED').length;
  const spaceMembers = space?.members || [];

  const typeMeta = (type: ThoughtType) => {
    switch (type) {
      case 'NOTE':
        return { emoji: '📝', label: L('메모·자료', 'メモ・資料', 'Note'), cls: 'bg-slate-100 text-slate-800 border-slate-200' };
      case 'IDEA':
        return { emoji: '💡', label: L('생각·토론', 'アイデア・議論', 'Idea'), cls: 'bg-amber-50 text-amber-900 border-amber-200' };
      case 'CHECKLIST':
        return { emoji: '✅', label: L('할 일·체크리스트', 'チェックリスト', 'Checklist'), cls: 'bg-emerald-50 text-emerald-900 border-emerald-200' };
      case 'SCHEDULE':
        return { emoji: '📅', label: L('일정 조율', '日程調整', 'Schedule'), cls: 'bg-sky-50 text-sky-900 border-sky-200' };
    }
  };

  const statusMeta = (status: ThoughtStatus) => {
    switch (status) {
      case 'NEW':
        return { label: L('새 생각', '新着', 'New'), cls: 'bg-sky-100 text-sky-900 border-sky-200' };
      case 'DISCUSSING':
        return { label: L('논의중', '議論中', 'Discussing'), cls: 'bg-violet-100 text-violet-900 border-violet-200' };
      case 'RESOLVED':
        return { label: L('정리됨', '整理済', 'Resolved'), cls: 'bg-teal-100 text-teal-900 border-teal-300' };
      case 'PROPOSED':
        return { label: L('일정 제안됨', '日程提案中', 'Date Proposed'), cls: 'bg-amber-100 text-amber-950 border-amber-300' };
      case 'SCHEDULED':
        return { label: L('일정 확정됨', '予定確定', 'Scheduled'), cls: 'bg-emerald-100 text-emerald-900 border-emerald-300' };
      case 'ARCHIVED':
        return { label: L('보관됨', 'アーカイブ', 'Archived'), cls: 'bg-ivory-200 text-charcoal-600 border-ivory-300' };
    }
  };

  const mainTransKey = thought ? `thought-detail-${thought.id}` : 'thought-detail-none';
  const editPreviewKey = thought ? `thought-edit-preview-${thought.id}` : 'thought-edit-none';
  const showMainTranslate = thought
    ? translator.shouldShowButton(
        thought.title,
        thought.content,
        thought.conclusion,
        ...(thought.checklist_items || []).map((ci) => ci.content)
      )
    : false;
  const displayTitle = thought ? translator.getText(mainTransKey, 'title', thought.title) : '';
  const displayContent = thought ? translator.getText(mainTransKey, 'content', thought.content) : '';
  const displayConclusion = thought ? translator.getText(mainTransKey, 'conclusion', thought.conclusion) : '';

  const buildDetailTransFields = () => {
    if (!thought) return {};
    const fields: Record<string, string> = {
      title: thought.title,
      content: thought.content,
      conclusion: thought.conclusion || '',
    };
    for (const ci of thought.checklist_items || []) {
      fields[`ci_${ci.id}`] = ci.content;
    }
    return fields;
  };

  return (
    <>
      <Modal
        isOpen={isOpen}
        onClose={onClose}
        size="4xl"
        title={
          thought ? (
            <div className="flex items-center gap-2 min-w-0 flex-wrap">
              {showSpaceBadge && <SpaceOriginBadge space={space} size="sm" />}
              {(() => {
                const tm = typeMeta(tType);
                return (
                  <span className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${tm.cls}`}>
                    <span>{tm.emoji}</span>
                    <span>{tm.label}</span>
                  </span>
                );
              })()}
              {thought.is_important && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-100 text-rose-900 border-rose-300 shrink-0">
                  <AlertCircle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                  {L('중요 메모', '重要メモ', 'Important')}
                </span>
              )}
              {(thought.status === 'ARCHIVED' || tType === 'IDEA' || tType === 'SCHEDULE') &&
                (() => {
                  const st = statusMeta(thought.status);
                  return (
                    <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border shrink-0 ${st.cls}`}>
                      {st.label}
                    </span>
                  );
                })()}
              <span className="truncate">{displayTitle || L('공유 메모', '共有メモ', 'Shared Memo')}</span>
              {thought.revision_count > 0 && (
                <span className="px-2 py-0.5 rounded-full bg-violet-100 text-violet-900 text-[10px] font-bold shrink-0">
                  {L(`진화 ${thought.revision_count}회`, `更新 ${thought.revision_count}回`, `v${thought.revision_count + 1}`)}
                </span>
              )}
            </div>
          ) : (
            L('메모 상세', 'メモ詳細', 'Memo Detail')
          )
        }
      >
        {loading || !thought ? (
          <div className="py-12 text-center text-xs text-charcoal-500">
            {L('불러오는 중...', '読み込み中...', 'Loading...')}
          </div>
        ) : (
          <div className="space-y-4">
            {/* Top Metadata & Actions */}
            <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-ivory-200 text-[11px] text-charcoal-500">
              <div>
                <span className="font-bold text-charcoal-800">{thought.author_name}</span> ·{' '}
                {getJstDateKey(thought.created_at)} {formatJstTime(thought.created_at)}
                {thought.updated_by_name && thought.updated_by !== thought.author_id && (
                  <span>
                    {' '}
                    ·{' '}
                    {L(
                      `최근 다듬기: ${thought.updated_by_name}`,
                      `最終更新: ${thought.updated_by_name}`,
                      `Edited by ${thought.updated_by_name}`
                    )}
                  </span>
                )}
              </div>
              <div className="flex flex-wrap items-center gap-1.5">
                {!isEditing && showMainTranslate && (
                  <TranslateButton
                    translated={translator.isTranslated(mainTransKey)}
                    loading={translator.isTranslating(mainTransKey)}
                    error={translator.getError(mainTransKey)}
                    onClick={() =>
                      void translator.toggleTranslate(mainTransKey, buildDetailTransFields(), 'shared_thought')
                    }
                  />
                )}
                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => setShowNotifPrefs(true)}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold transition ${
                      hasCustomNotif
                        ? 'bg-forest-50 text-forest-800 border-forest-300'
                        : 'bg-white text-charcoal-600 border-ivory-200 hover:bg-ivory-100'
                    }`}
                    title={L('이 메모의 내 푸시 알림 설정', 'このメモの個人プッシュ通知設定', 'My push alerts for this memo')}
                  >
                    {hasCustomNotif ? <BellRing className="w-3 h-3 text-forest-700" /> : <Bell className="w-3 h-3" />}
                    <span>{L('알림 설정', '通知設定', 'Alerts')}</span>
                  </button>
                )}
                {!isEditing && (
                  <button
                    type="button"
                    onClick={() => void handleToggleArchive()}
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold transition ${
                      thought.status === 'ARCHIVED'
                        ? 'bg-emerald-50 text-emerald-800 border-emerald-300 hover:bg-emerald-100'
                        : 'bg-white text-charcoal-600 border-ivory-200 hover:bg-ivory-100'
                    }`}
                  >
                    {thought.status === 'ARCHIVED' ? (
                      <>
                        <ArchiveRestore className="w-3 h-3" />
                        <span>{L('보관함 복원', '復元', 'Restore')}</span>
                      </>
                    ) : (
                      <>
                        <Archive className="w-3 h-3" />
                        <span>{L('보관함', 'アーカイブ', 'Archive')}</span>
                      </>
                    )}
                  </button>
                )}
                {!isEditing && (
                  <label
                    className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg border text-[11px] font-bold cursor-pointer select-none transition ${
                      thought.is_important
                        ? 'bg-rose-50 text-rose-800 border-rose-300'
                        : 'bg-white text-charcoal-600 border-ivory-200 hover:bg-rose-50/50 hover:border-rose-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={Boolean(thought.is_important)}
                      onChange={(e) => void handleToggleImportant(e.target.checked)}
                      className="w-3 h-3 rounded accent-rose-600 cursor-pointer"
                    />
                    <AlertCircle className={`w-3 h-3 shrink-0 ${thought.is_important ? 'text-rose-600' : 'text-charcoal-400'}`} />
                    <span>{L('중요 메모', '重要メモ', 'Important')}</span>
                  </label>
                )}
                <button
                  type="button"
                  onClick={() => void handleTogglePin()}
                  className={`p-1.5 rounded-lg border transition ${
                    thought.is_pinned
                      ? 'bg-amber-100 text-amber-900 border-amber-300'
                      : 'text-charcoal-400 hover:bg-ivory-100 border-ivory-200'
                  }`}
                  title={L('상단 고정', 'ピン留め', 'Pin')}
                >
                  <Pin className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={startEditing}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg border border-ivory-200 text-charcoal-700 hover:bg-ivory-100 font-bold transition"
                >
                  <Edit2 className="w-3 h-3" />
                  {L('수정', '編集', 'Edit')}
                </button>
                <button
                  type="button"
                  onClick={() => void handleDelete()}
                  className="p-1.5 rounded-lg text-charcoal-400 hover:text-rose-700 hover:bg-rose-50 transition"
                  title={L('삭제', '削除', 'Delete')}
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            {/* Post-Creation Quick Type Switcher */}
            {!isEditing && (
              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                <span className="font-bold text-charcoal-500 mr-0.5">
                  {L('메모 유형:', 'メモ種類:', 'Type:')}
                </span>
                {(
                  [
                    { id: 'NOTE', label: L('📝 메모·자료', '📝 メモ・資料', '📝 Note') },
                    { id: 'IDEA', label: L('💡 생각·토론', '💡 アイデア・議論', '💡 Idea') },
                    { id: 'CHECKLIST', label: L('✅ 할 일·체크리스트', '✅ チェックリスト', '✅ Checklist') },
                    { id: 'SCHEDULE', label: L('📅 일정 조율', '📅 日程調整', '📅 Schedule') },
                  ] as const
                ).map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => void handleChangeThoughtType(opt.id)}
                    className={`px-2.5 py-1 rounded-full font-bold border transition ${
                      tType === opt.id
                        ? 'bg-forest-800 text-white border-forest-900'
                        : 'bg-white text-charcoal-600 border-ivory-300 hover:bg-ivory-50'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            )}

            {/* Thought Body (View or Edit) */}
            {isEditing ? (
              <form onSubmit={handleSaveEdit} className="space-y-2.5 p-3 rounded-xl bg-ivory-50 border border-ivory-300">
                {translator.shouldShowButton(editTitle, editContent, editConclusion) && (
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-charcoal-500">
                        {L('원문 입력을 유지한 채 번역 미리보기', '原文を保持したまま翻訳プレビュー', 'Preview translation (non-destructive)')}
                      </span>
                      <TranslateButton
                        translated={translator.isTranslated(editPreviewKey)}
                        loading={translator.isTranslating(editPreviewKey)}
                        error={translator.getError(editPreviewKey)}
                        onClick={() =>
                          void translator.toggleTranslate(
                            editPreviewKey,
                            { title: editTitle, content: editContent, conclusion: editConclusion },
                            'shared_thought'
                          )
                        }
                      />
                    </div>
                    {translator.isTranslated(editPreviewKey) && (
                      <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-950 space-y-1">
                        {editTitle.trim() && (
                          <div className="font-bold">
                            {translator.getText(editPreviewKey, 'title', editTitle)}
                          </div>
                        )}
                        {editContent.trim() && (
                          <div className="whitespace-pre-wrap leading-relaxed">
                            {translator.getText(editPreviewKey, 'content', editContent)}
                          </div>
                        )}
                        {editConclusion.trim() && (
                          <div className="pt-1 border-t border-sky-200 text-teal-900 font-medium">
                            {L('결론:', '結論:', 'Conclusion:')}{' '}
                            {translator.getText(editPreviewKey, 'conclusion', editConclusion)}
                          </div>
                        )}
                      </div>
                    )}
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { id: 'NOTE', label: L('📝 메모·자료', '📝 メモ・資料', '📝 Note') },
                      { id: 'IDEA', label: L('💡 생각·토론', '💡 アイデア・議論', '💡 Idea') },
                      { id: 'CHECKLIST', label: L('✅ 할 일·체크리스트', '✅ チェックリスト', '✅ Checklist') },
                      { id: 'SCHEDULE', label: L('📅 일정 조율', '📅 日程調整', '📅 Schedule') },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setEditType(opt.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                        editType === opt.id
                          ? 'bg-forest-800 text-white border-forest-900'
                          : 'bg-white text-charcoal-600 border-ivory-300 hover:bg-ivory-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>

                <input
                  type="text"
                  value={editTitle}
                  onChange={(e) => setEditTitle(e.target.value)}
                  placeholder={L('제목 (선택)', 'タイトル（任意）', 'Title (optional)')}
                  className="w-full px-3 py-1.5 text-xs font-bold rounded-lg border border-ivory-300 bg-white"
                />
                <textarea
                  rows={4}
                  value={editContent}
                  onChange={(e) => setEditContent(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-ivory-300 bg-white"
                />
                {(editType === 'IDEA' || editConclusion.trim()) && (
                  <input
                    type="text"
                    value={editConclusion}
                    onChange={(e) => setEditConclusion(e.target.value)}
                    placeholder={L('한 줄 결론 (선택)', '一言結論（任意）', 'One-line conclusion (optional)')}
                    className="w-full px-3 py-1.5 text-xs rounded-lg border border-teal-300 bg-white"
                  />
                )}
                <div className="flex flex-wrap items-center gap-2">
                  <input
                    type="text"
                    value={editTagsText}
                    onChange={(e) => setEditTagsText(e.target.value)}
                    placeholder={L('태그 (쉼표로 구분)', 'タグ（カンマ区切り）', 'Tags (comma separated)')}
                    className="flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
                  />
                  <label
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer select-none transition ${
                      editImportant
                        ? 'bg-rose-50 border-rose-300 text-rose-800'
                        : 'bg-white border-ivory-300 text-charcoal-600 hover:bg-rose-50/50 hover:border-rose-200'
                    }`}
                  >
                    <input
                      type="checkbox"
                      checked={editImportant}
                      onChange={(e) => setEditImportant(e.target.checked)}
                      className="w-3.5 h-3.5 rounded accent-rose-600 cursor-pointer"
                    />
                    <AlertCircle className={`w-3.5 h-3.5 shrink-0 ${editImportant ? 'text-rose-600' : 'text-charcoal-400'}`} />
                    <span>{L('중요 메모', '重要メモ', 'Important')}</span>
                  </label>
                </div>
                <AttachmentPicker
                  attachments={editAttachments}
                  onChange={setEditAttachments}
                  onRemoveAttachment={async (att) => {
                    if (att.ref_count === 0) await deleteDraftSharedAttachment(att.id);
                  }}
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setIsEditing(false)}>
                    {L('취소', 'キャンセル', 'Cancel')}
                  </Button>
                  <Button type="submit" size="sm" disabled={!canSaveEdit}>
                    {L('저장', '保存', 'Save')}
                  </Button>
                </div>
              </form>
            ) : (
              <div className="p-4 rounded-xl bg-ivory-50 border border-ivory-200 space-y-2.5">
                {translator.getError(mainTransKey) && (
                  <div className="text-[11px] text-rose-700 font-bold">{translator.getError(mainTransKey)}</div>
                )}
                {displayContent && (
                  <div className="text-sm text-charcoal-900 whitespace-pre-wrap leading-relaxed">{displayContent}</div>
                )}
                <div className="pt-1 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11px] font-bold text-charcoal-500">
                      {L('첨부파일', '添付ファイル', 'Attachments')}
                      {thought.attachments && thought.attachments.length > 0 ? ` (${thought.attachments.length})` : ''}
                    </span>
                    <AttachmentPicker
                      attachments={thought.attachments || []}
                      onChange={() => {}}
                      onUploadComplete={handleAttachToThought}
                      compact
                      buttonOnly
                      label={L('파일 추가', 'ファイル追加', 'Add files')}
                    />
                  </div>
                  {thought.attachments && thought.attachments.length > 0 && (
                    <AttachmentGallery
                      attachments={thought.attachments}
                      canDelete
                      onDelete={handleDetachThoughtAttachment}
                    />
                  )}
                </div>
                {thought.tags.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {thought.tags.map((tag) => (
                      <span
                        key={tag}
                        className="px-2 py-0.5 rounded-full bg-white border border-ivory-300 text-[11px] font-bold text-forest-800"
                      >
                        #{tag}
                      </span>
                    ))}
                  </div>
                )}

                {revisions.length > 0 && (
                  <div className="pt-2 border-t border-ivory-200">
                    <button
                      type="button"
                      onClick={() => setShowRevisions((v) => !v)}
                      className="inline-flex items-center gap-1 text-[11px] font-bold text-violet-800 hover:underline"
                    >
                      <History className="w-3.5 h-3.5" />
                      {showRevisions
                        ? L('변경 이력 접기', '変更履歴を閉じる', 'Hide revision history')
                        : L(
                            `생각이 다듬어진 이력 보기 (${revisions.length}건)`,
                            `変更履歴を見る (${revisions.length}件)`,
                            `View evolution history (${revisions.length})`
                          )}
                    </button>
                    {showRevisions && (
                      <div className="mt-2 space-y-2 max-h-44 overflow-y-auto">
                        {revisions.map((rev) => (
                          <div key={rev.id} className="p-2.5 rounded-lg bg-white border border-violet-200 text-[11px] space-y-1">
                            <div className="flex items-center justify-between text-violet-900 font-bold">
                              <span>{rev.note || rev.editor_name}</span>
                              <span className="text-[10px] text-charcoal-400">
                                {getJstDateKey(rev.created_at).slice(5)} {formatJstTime(rev.created_at)}
                              </span>
                            </div>
                            <div className="text-charcoal-400 line-through line-clamp-2">{rev.previous_content}</div>
                            <div className="text-charcoal-800 whitespace-pre-wrap line-clamp-3">{rev.new_content}</div>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* TYPE 1: NOTE — "확인했어요" Acknowledge Section */}
            {tType === 'NOTE' && (
              <div className="p-3.5 rounded-xl bg-white border border-ivory-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-charcoal-800">
                    <Eye className="w-4 h-4 text-forest-700" />
                    <span>
                      {L(
                        `확인 현황 (${acks.length}명${spaceMembers.length > 0 ? ` / ${spaceMembers.length}명` : ''})`,
                        `確認状況 (${acks.length}名${spaceMembers.length > 0 ? ` / ${spaceMembers.length}名` : ''})`,
                        `Acknowledged (${acks.length}${spaceMembers.length > 0 ? ` / ${spaceMembers.length}` : ''})`
                      )}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => void handleToggleAck()}
                    className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                      ackedByMe
                        ? 'bg-forest-800 text-white border-forest-900 shadow-2xs'
                        : 'bg-ivory-50 text-charcoal-800 border-ivory-300 hover:bg-forest-50 hover:border-forest-300'
                    }`}
                  >
                    <Check className="w-3.5 h-3.5" />
                    <span>
                      {ackedByMe
                        ? L('확인했어요 완료', '確認済', 'Acknowledged')
                        : L('확인했어요 체크', '確認しました', 'Mark as Seen')}
                    </span>
                  </button>
                </div>

                {acks.length === 0 ? (
                  <p className="text-[11px] text-charcoal-500">
                    {L(
                      '아직 확인 체크한 멤버가 없습니다. 내용을 읽었다면 [확인했어요]를 눌러주세요.',
                      'まだ確認チェックしたメンバーはいません。内容を読んだら「確認しました」を押してください。',
                      'No one has acknowledged this note yet. Click above after reading.'
                    )}
                  </p>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {acks.map((a) => (
                      <span
                        key={a.user_id}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-emerald-50 text-emerald-900 border border-emerald-200 text-[11px] font-bold"
                      >
                        <Check className="w-3 h-3 text-emerald-700" />
                        <span>{a.user_name}</span>
                      </span>
                    ))}
                  </div>
                )}
              </div>
            )}

            {/* TYPE 2: IDEA — Resolve & Optional One-Line Conclusion Section */}
            {tType === 'IDEA' && (
              <div className="p-3.5 rounded-xl bg-teal-50/60 border border-teal-200 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-teal-950">
                    <Lightbulb className="w-4 h-4 text-teal-700" />
                    <span>{L('토론 정리 · 한 줄 결론', '議論の整理・一言結論', 'Resolution & Conclusion')}</span>
                  </div>
                  <div className="flex items-center gap-1.5">
                    {thought.status === 'RESOLVED' ? (
                      <>
                        <button
                          type="button"
                          onClick={() => {
                            setConclusionDraft(thought.conclusion || '');
                            setEditingConclusion((v) => !v);
                          }}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-teal-100/60 text-teal-900 border border-teal-300 text-[11px] font-bold transition"
                        >
                          <Edit2 className="w-3 h-3" />
                          {L('결론 수정', '結論編集', 'Edit Conclusion')}
                        </button>
                        <button
                          type="button"
                          onClick={() => void handleSaveResolve('DISCUSSING')}
                          disabled={savingConclusion}
                          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white hover:bg-ivory-100 text-charcoal-700 border border-ivory-300 text-[11px] font-bold transition"
                        >
                          <RotateCcw className="w-3 h-3" />
                          {L('다시 논의중으로', '議論中に戻す', 'Reopen')}
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        onClick={() => {
                          setConclusionDraft(thought.conclusion || '');
                          setEditingConclusion((v) => !v);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-teal-700 hover:bg-teal-800 text-white text-[11px] font-bold transition"
                      >
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        {L('정리됨으로 마무리', '整理済にする', 'Mark Resolved')}
                      </button>
                    )}
                  </div>
                </div>

                {thought.status === 'RESOLVED' && !editingConclusion && (
                  <div className="p-3 rounded-xl bg-white border border-teal-200 space-y-1">
                    {displayConclusion ? (
                      <div className="text-xs sm:text-sm font-bold text-teal-950 whitespace-pre-wrap leading-relaxed">
                        {displayConclusion}
                      </div>
                    ) : (
                      <div className="text-xs text-teal-800">
                        {L('한 줄 결론 없이 정리 완료되었습니다.', '一言結論なしで整理完了しました。', 'Marked as resolved without a written conclusion.')}
                      </div>
                    )}
                    {thought.resolved_by_name && (
                      <div className="text-[10px] text-charcoal-400">
                        {L(
                          `${thought.resolved_by_name}님이 정리함`,
                          `${thought.resolved_by_name}さんが整理`,
                          `Resolved by ${thought.resolved_by_name}`
                        )}
                        {thought.resolved_at ? ` · ${thought.resolved_at.slice(0, 16)}` : ''}
                      </div>
                    )}
                  </div>
                )}

                {editingConclusion && (
                  <div className="space-y-2 p-2.5 rounded-xl bg-white border border-teal-300">
                    <input
                      type="text"
                      value={conclusionDraft}
                      onChange={(e) => setConclusionDraft(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') {
                          if (e.nativeEvent.isComposing) return;
                          e.preventDefault();
                          void handleSaveResolve('RESOLVED');
                        }
                      }}
                      placeholder={L(
                        '한 줄 결론을 남겨보세요 (비워두고 정리 완료도 가능)',
                        '一言結論を入力（空欄のまま整理完了も可能）',
                        'Optional one-line conclusion...'
                      )}
                      className="w-full px-3 py-2 text-xs rounded-lg border border-teal-300 bg-ivory-50 focus:bg-white focus:outline-none focus:ring-2 focus:ring-teal-500"
                    />
                    <div className="flex justify-end gap-1.5">
                      <Button type="button" size="sm" variant="secondary" onClick={() => setEditingConclusion(false)}>
                        {L('취소', 'キャンセル', 'Cancel')}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        disabled={savingConclusion}
                        onClick={() => void handleSaveResolve('RESOLVED')}
                      >
                        <Check className="w-3.5 h-3.5 mr-1" />
                        {L('정리 완료 저장', '整理完了を保存', 'Save Resolved')}
                      </Button>
                    </div>
                  </div>
                )}

                {thought.status !== 'RESOLVED' && !editingConclusion && (
                  <p className="text-[11px] text-teal-900/75">
                    {L(
                      '의견이 모였다면 [정리됨으로 마무리]를 눌러 선택적 한 줄 결론과 함께 토론을 깔끔하게 종결할 수 있습니다.',
                      '意見がまとまったら「整理済にする」から一言結論を残して議論を締めくくれます。',
                      'Once aligned, click Mark Resolved to wrap up this discussion with an optional one-line conclusion.'
                    )}
                  </p>
                )}
              </div>
            )}

            {/* TYPE 3: CHECKLIST — Interactive Multi-Item Checklist + Assignees */}
            {tType === 'CHECKLIST' && (
              <div className="p-3.5 rounded-xl bg-emerald-50/50 border border-emerald-200 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-emerald-950">
                    <CheckSquare className="w-4 h-4 text-emerald-700" />
                    <span>
                      {checklist.length > 0
                        ? L(
                            `체크리스트 (${doneCount}/${checklist.length} 완료 · ${Math.round((doneCount / checklist.length) * 100)}%)`,
                            `チェックリスト (${doneCount}/${checklist.length} 完了 · ${Math.round((doneCount / checklist.length) * 100)}%)`,
                            `Checklist (${doneCount}/${checklist.length} done · ${Math.round((doneCount / checklist.length) * 100)}%)`
                          )
                        : L('할 일·체크리스트', 'チェックリスト', 'Checklist')}
                    </span>
                  </div>
                  <span className="text-[10px] font-bold text-emerald-800/80">
                    {L('모든 항목 완료 시 자동으로 보관함 이동', '全完了で自動アーカイブ', 'Auto-archives when all done')}
                  </span>
                </div>

                {checklist.length > 0 && (
                  <div className="w-full h-2 rounded-full bg-emerald-100 overflow-hidden">
                    <div
                      className="w-full h-full bg-emerald-600 rounded-full origin-left transition-transform duration-200"
                      style={{ transform: `scaleX(${doneCount / Math.max(1, checklist.length)})` }}
                    />
                  </div>
                )}

                {checklist.length === 0 ? (
                  <div className="p-3 rounded-xl bg-white border border-emerald-200 flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs text-charcoal-600">
                      {L(
                        '세부 체크항목이 없습니다. 아래에서 항목을 추가하거나, 단일 할 일로 바로 완료 처리할 수 있습니다.',
                        '項目がありません。下から追加するか、単一タスクとしてそのまま完了できます。',
                        'No sub-items yet. Add items below or toggle single-task completion.'
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => void handleToggleSingleComplete()}
                      className={`inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border transition ${
                        thought.status === 'ARCHIVED' || thought.is_completed
                          ? 'bg-emerald-700 text-white border-emerald-800'
                          : 'bg-emerald-50 text-emerald-900 border-emerald-300 hover:bg-emerald-100'
                      }`}
                    >
                      <CheckCircle2 className="w-3.5 h-3.5" />
                      {thought.status === 'ARCHIVED' || thought.is_completed
                        ? L('완료됨 (복원)', '完了済（復元）', 'Completed (Restore)')
                        : L('할 일 완료 처리', '完了にする', 'Mark Done')}
                    </button>
                  </div>
                ) : (
                  <div className="space-y-1.5">
                    {checklist.map((ci) => {
                      const isEditingThis = editingCheckId === ci.id;
                      const displayItemText = translator.getText(mainTransKey, `ci_${ci.id}`, ci.content);
                      return (
                        <div
                          key={ci.id}
                          className={`p-2 rounded-xl border bg-white flex flex-wrap items-center gap-2 transition ${
                            ci.is_done ? 'border-emerald-200/80 bg-emerald-50/30' : 'border-ivory-300'
                          }`}
                        >
                          <button
                            type="button"
                            onClick={() => void handleToggleCheckItem(ci)}
                            className={`w-5 h-5 rounded-md border flex items-center justify-center shrink-0 transition ${
                              ci.is_done
                                ? 'bg-emerald-600 border-emerald-700 text-white'
                                : 'bg-white border-emerald-400 hover:border-emerald-600'
                            }`}
                            aria-label={L('완료 체크', '完了チェック', 'Toggle item')}
                          >
                            {ci.is_done && <Check className="w-3.5 h-3.5" />}
                          </button>

                          {isEditingThis ? (
                            <div className="flex-1 min-w-[160px] flex items-center gap-1.5">
                              <input
                                type="text"
                                value={editingCheckText}
                                onChange={(e) => setEditingCheckText(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    if (e.nativeEvent.isComposing) return;
                                    e.preventDefault();
                                    void handleSaveCheckItemText(ci);
                                  }
                                }}
                                className="flex-1 px-2 py-1 text-xs rounded-lg border border-emerald-400 bg-white focus:outline-none focus:ring-2 focus:ring-emerald-500"
                                autoFocus
                              />
                              <button
                                type="button"
                                onClick={() => void handleSaveCheckItemText(ci)}
                                className="p-1 rounded-lg bg-emerald-700 text-white hover:bg-emerald-800"
                                title={L('저장', '保存', 'Save')}
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCheckId(null);
                                  setEditingCheckText('');
                                }}
                                className="p-1 rounded-lg text-charcoal-500 hover:bg-ivory-100"
                                title={L('취소', 'キャンセル', 'Cancel')}
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <div className="flex-1 min-w-[140px]">
                              <div
                                className={`text-xs break-words leading-snug ${
                                  ci.is_done ? 'line-through text-charcoal-400' : 'text-charcoal-900 font-medium'
                                }`}
                              >
                                {displayItemText}
                              </div>
                              {ci.is_done && ci.done_by_name && (
                                <div className="text-[10px] text-emerald-700/80">
                                  {L(`${ci.done_by_name} 완료`, `${ci.done_by_name} 完了`, `Done by ${ci.done_by_name}`)}
                                </div>
                              )}
                            </div>
                          )}

                          {!isEditingThis && (
                            <div className="flex items-center gap-1 shrink-0">
                              <div className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded-lg bg-ivory-50 border border-ivory-200">
                                <User className="w-3 h-3 text-sky-700 shrink-0" />
                                <select
                                  value={ci.assignee_id ?? ''}
                                  onChange={(e) =>
                                    void handleChangeCheckAssignee(
                                      ci,
                                      e.target.value ? Number(e.target.value) : null
                                    )
                                  }
                                  aria-label={L('담당자 지정', '担当者指定', 'Assign member')}
                                  className="text-[11px] font-bold text-charcoal-700 bg-transparent rounded focus:outline-none focus-visible:ring-2 focus-visible:ring-forest-600/35 max-w-[115px] cursor-pointer"
                                  title={L('담당자 지정', '担当者指定', 'Assign member')}
                                >
                                  <option value="">{L('미지정', '未割当', 'Unassigned')}</option>
                                  {spaceMembers.map((m) => (
                                    <option key={m.user_id} value={m.user_id}>
                                      {m.name}
                                    </option>
                                  ))}
                                </select>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingCheckId(ci.id);
                                  setEditingCheckText(ci.content);
                                }}
                                className="p-1 rounded-md text-charcoal-400 hover:text-forest-700 hover:bg-ivory-100 transition"
                                title={L('항목 수정', '項目を編集', 'Edit item')}
                              >
                                <Edit2 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleDeleteCheckItem(ci)}
                                className="p-1 rounded-md text-charcoal-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                title={L('항목 삭제', '項目を削除', 'Delete item')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}

                {/* Add Checklist Item Form */}
                <form onSubmit={handleAddCheckItem} className="flex flex-wrap items-center gap-1.5 pt-1">
                  <input
                    type="text"
                    value={newCheckContent}
                    onChange={(e) => setNewCheckContent(e.target.value)}
                    placeholder={L('새 체크항목 추가...', '新しいチェック項目を追加...', 'Add a checklist item...')}
                    className="flex-1 min-w-[160px] px-3 py-1.5 text-xs rounded-xl bg-white border border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
                  />
                  {spaceMembers.length > 0 && (
                    <select
                      value={newCheckAssignee}
                      onChange={(e) => setNewCheckAssignee(e.target.value ? Number(e.target.value) : '')}
                      className="px-2 py-1.5 text-xs rounded-xl bg-white border border-emerald-300 text-charcoal-700 focus:outline-none focus:ring-2 focus:ring-emerald-500 max-w-[140px]"
                    >
                      <option value="">{L('👤 담당자 없음', '👤 担当者なし', '👤 Unassigned')}</option>
                      {spaceMembers.map((m) => (
                        <option key={m.user_id} value={m.user_id}>
                          {m.name}
                        </option>
                      ))}
                    </select>
                  )}
                  <Button type="submit" size="sm" disabled={addingCheck || !newCheckContent.trim()}>
                    <Plus className="w-3.5 h-3.5 mr-0.5" />
                    {L('추가', '追加', 'Add')}
                  </Button>
                </form>
              </div>
            )}

            {/* 3-Stance Reaction Bar (IDEA and SCHEDULE) */}
            {(tType === 'IDEA' || tType === 'SCHEDULE') && (
              <div className="p-3 rounded-xl bg-white border border-ivory-200 space-y-2.5">
                <div className="text-xs font-bold text-charcoal-700">
                  {L('멤버들의 생각 피드백', 'メンバーのリアクション', 'Team Stance')}
                </div>
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => void handleReact('GOOD')}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold transition flex flex-col items-center gap-0.5 ${
                      myStance === 'GOOD'
                        ? 'bg-emerald-700 text-white border-emerald-800 shadow-xs'
                        : 'bg-emerald-50/50 text-emerald-900 border-emerald-200 hover:bg-emerald-50'
                    }`}
                  >
                    <span>👍 {L('좋다', 'いいね', 'Good')} ({goodList.length})</span>
                    {goodList.length > 0 && (
                      <span className={`text-[10px] truncate max-w-full ${myStance === 'GOOD' ? 'text-emerald-100' : 'text-emerald-700'}`}>
                        {goodList.map((r) => r.user_name).join(', ')}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleReact('THINK')}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold transition flex flex-col items-center gap-0.5 ${
                      myStance === 'THINK'
                        ? 'bg-amber-600 text-white border-amber-700 shadow-xs'
                        : 'bg-amber-50/60 text-amber-900 border-amber-200 hover:bg-amber-50'
                    }`}
                  >
                    <span>🤔 {L('더 생각해본다', 'もう少し考える', 'Think more')} ({thinkList.length})</span>
                    {thinkList.length > 0 && (
                      <span className={`text-[10px] truncate max-w-full ${myStance === 'THINK' ? 'text-amber-100' : 'text-amber-700'}`}>
                        {thinkList.map((r) => r.user_name).join(', ')}
                      </span>
                    )}
                  </button>

                  <button
                    type="button"
                    onClick={() => void handleReact('BAD')}
                    className={`py-2 px-2 rounded-xl border text-xs font-bold transition flex flex-col items-center gap-0.5 ${
                      myStance === 'BAD'
                        ? 'bg-rose-700 text-white border-rose-800 shadow-xs'
                        : 'bg-rose-50/50 text-rose-900 border-rose-200 hover:bg-rose-50'
                    }`}
                  >
                    <span>👎 {L('별로다', 'うーん', 'Not keen')} ({badList.length})</span>
                    {badList.length > 0 && (
                      <span className={`text-[10px] truncate max-w-full ${myStance === 'BAD' ? 'text-rose-100' : 'text-rose-700'}`}>
                        {badList.map((r) => r.user_name).join(', ')}
                      </span>
                    )}
                  </button>
                </div>
              </div>
            )}

            {/* Linked Calendar Proposals & Confirmed Events */}
            <div className="p-3.5 rounded-xl bg-amber-50/50 border border-amber-200 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="text-xs font-bold text-charcoal-900 flex items-center gap-1.5">
                  <Calendar className="w-4 h-4 text-amber-700" />
                  <span>
                    {L(
                      `캘린더 날짜 제안 · 연결된 일정 (${thought.linked_events.length})`,
                      `カレンダー日程提案・連携予定 (${thought.linked_events.length})`,
                      `Calendar Proposals & Events (${thought.linked_events.length})`
                    )}
                  </span>
                </div>
                <Button type="button" size="sm" onClick={() => onOpenProposeDate(thought)}>
                  <CalendarPlus className="w-3.5 h-3.5 mr-1" />
                  {L('날짜 제안', '日程提案', 'Propose Date')}
                </Button>
              </div>

              {thought.linked_events.length === 0 ? (
                <p className="text-[11px] text-charcoal-500">
                  {L(
                    '아직 캘린더에 연결된 날짜가 없습니다. 필요할 때 언제든 날짜를 제안해 일정으로 연결할 수 있습니다.',
                    'まだカレンダー日程はありません。必要な時にいつでも日程を提案できます。',
                    'No calendar dates proposed yet. Propose a date anytime to turn this into an event.'
                  )}
                </p>
              ) : (
                <div className="space-y-2">
                  {thought.linked_events.map((ev) => {
                    const isProposed = ev.event_status === 'PROPOSED';
                    const okVotes = ev.votes.filter((v) => v.vote === 'AVAILABLE');
                    const noVotes = ev.votes.filter((v) => v.vote === 'UNAVAILABLE');
                    const myVote = ev.votes.find((v) => v.user_id === user?.id)?.vote || null;

                    return (
                      <div
                        key={ev.id}
                        className={`p-2.5 rounded-xl border bg-white space-y-2 ${
                          isProposed ? 'border-dashed border-amber-400' : 'border-emerald-300 bg-emerald-50/30'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <div className="flex items-center gap-2 min-w-0">
                            <span
                              className={`px-2 py-0.5 rounded-full text-[10px] font-bold shrink-0 ${
                                isProposed ? 'bg-amber-100 text-amber-900' : 'bg-emerald-100 text-emerald-900'
                              }`}
                            >
                              {isProposed ? L('제안중', '提案中', 'Proposed') : L('확정됨', '確定済', 'Confirmed')}
                            </span>
                            <span className="text-xs font-bold text-charcoal-900">
                              {ev.start_date}
                              {ev.end_date !== ev.start_date ? ` ~ ${ev.end_date}` : ''}
                              {!ev.is_all_day && ev.start_time ? ` ${ev.start_time}` : ''}
                            </span>
                            <span className="text-xs text-charcoal-600 truncate">{ev.title}</span>
                          </div>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onJumpToCalendarEvent(ev.id, ev.start_date, ev.space_id);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-bold text-forest-800 hover:underline shrink-0"
                          >
                            <span>{L('캘린더에서 보기', 'カレンダーで見る', 'Open in Calendar')}</span>
                            <ArrowRight className="w-3 h-3" />
                          </button>
                        </div>

                        {isProposed && (
                          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-ivory-200">
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => void handleVoteEvent(ev.id, 'AVAILABLE')}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                                  myVote === 'AVAILABLE'
                                    ? 'bg-emerald-700 text-white border-emerald-800'
                                    : 'bg-white text-emerald-800 border-emerald-300 hover:bg-emerald-50'
                                }`}
                              >
                                <ThumbsUp className="w-3 h-3" />
                                {L('가능', 'OK', 'Yes')} ({okVotes.length})
                              </button>
                              <button
                                type="button"
                                onClick={() => void handleVoteEvent(ev.id, 'UNAVAILABLE')}
                                className={`inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                                  myVote === 'UNAVAILABLE'
                                    ? 'bg-rose-700 text-white border-rose-800'
                                    : 'bg-white text-rose-800 border-rose-300 hover:bg-rose-50'
                                }`}
                              >
                                <ThumbsDown className="w-3 h-3" />
                                {L('어려움', 'NG', 'No')} ({noVotes.length})
                              </button>
                            </div>

                            <button
                              type="button"
                              onClick={() => void handleConfirmEvent(ev.id, proposedLinkedCount > 1)}
                              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-forest-800 hover:bg-forest-900 text-white text-[11px] font-bold transition"
                            >
                              <CheckCircle2 className="w-3 h-3" />
                              {L('일정 확정', '日程確定', 'Confirm Date')}
                            </button>
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>

            {/* Mindmap 3-Way Bridge Section */}
            <div className="p-3.5 rounded-xl bg-indigo-50/60 border border-indigo-200 space-y-2">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="text-xs font-bold text-indigo-950 flex items-center gap-1.5">
                  <BookMarked className="w-4 h-4 text-indigo-700" />
                  <span>
                    {L(
                      `프로젝트 마인드맵 연동 (${thought.mindmap_links?.length || 0})`,
                      `プロジェクトマインドマップ連携 (${thought.mindmap_links?.length || 0})`,
                      `Linked Mindmap Items (${thought.mindmap_links?.length || 0})`
                    )}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => onOpenSendToMindmap(thought)}
                  className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-indigo-700 hover:bg-indigo-800 text-white text-[11px] font-bold transition"
                >
                  <BookMarked className="w-3.5 h-3.5" />
                  <span>{L('마인드맵으로 보내기', 'マインドマップへ送る', 'Send to Mindmap')}</span>
                </button>
              </div>

              {thought.mindmap_links && thought.mindmap_links.length > 0 ? (
                <div className="space-y-1.5">
                  {thought.mindmap_links.map((ml) => (
                    <button
                      key={`${ml.entity_type}-${ml.entity_id}`}
                      type="button"
                      onClick={() => {
                        if (ml.project_id) {
                          onClose();
                          onJumpToMindmapProject(ml.project_id);
                        }
                      }}
                      className="w-full px-3 py-2 rounded-xl bg-white hover:bg-indigo-100/60 border border-indigo-200 flex items-center justify-between gap-2 text-left transition"
                    >
                      <div className="min-w-0">
                        <div className="text-[10px] font-bold text-indigo-700">
                          {ml.entity_type === 'PROJECT'
                            ? L('프로젝트 · 실시간 양방향 동기화', 'プロジェクト・双方向同期', 'Project · Live Sync')
                            : ml.entity_type === 'IDEA'
                              ? L(`아이디어 (${ml.project_title || ''}) · 실시간 동기화`, `アイデア (${ml.project_title || ''})`, `Idea · Live Sync`)
                              : L(`타임라인 기록 (${ml.project_title || ''}) · 실시간 동기화`, `記録 (${ml.project_title || ''})`, `Entry · Live Sync`)}
                        </div>
                        <div className="text-xs font-bold text-indigo-950 truncate">{ml.title}</div>
                      </div>
                      <ArrowRight className="w-3.5 h-3.5 text-indigo-700 shrink-0" />
                    </button>
                  ))}
                </div>
              ) : (
                <p className="text-[11px] text-indigo-900/70">
                  {L(
                    '채택된 메모를 새 마인드맵 프로젝트로 시작하거나 기존 프로젝트의 아이디어·기록으로 바로 연결할 수 있습니다.',
                    '採用されたメモを新規プロジェクトや既存プロジェクトの枝として直接連携できます。',
                    'Promote this memo into a new Mindmap project or attach it to an existing one with live two-way sync.'
                  )}
                </p>
              )}
            </div>

            {/* Inline Merge Preview Box */}
            {mergingComment && (
              <div className="p-3.5 rounded-xl bg-violet-50 border-2 border-violet-300 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="text-xs font-bold text-violet-950 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-violet-700" />
                    <span>
                      {L(
                        `${mergingComment.author_name}님의 제안을 본문에 반영하기 (필요하면 문장을 다듬어 저장하세요)`,
                        `${mergingComment.author_name}さんの提案を本文に反映（必要に応じて調整できます）`,
                        `Preview & apply ${mergingComment.author_name}'s suggestion to body`
                      )}
                    </span>
                  </div>
                  {translator.shouldShowButton(mergedPreview) && (
                    <TranslateButton
                      translated={translator.isTranslated(`merge-preview-${mergingComment.id}`)}
                      loading={translator.isTranslating(`merge-preview-${mergingComment.id}`)}
                      error={translator.getError(`merge-preview-${mergingComment.id}`)}
                      onClick={() =>
                        void translator.toggleTranslate(
                          `merge-preview-${mergingComment.id}`,
                          { text: mergedPreview },
                          'shared_thought'
                        )
                      }
                    />
                  )}
                </div>
                {translator.isTranslated(`merge-preview-${mergingComment.id}`) && (
                  <div className="p-2.5 rounded-lg bg-sky-50 border border-sky-200 text-xs text-sky-950 whitespace-pre-wrap leading-relaxed">
                    {translator.getText(`merge-preview-${mergingComment.id}`, 'text', mergedPreview)}
                  </div>
                )}
                <textarea
                  rows={4}
                  value={mergedPreview}
                  onChange={(e) => setMergedPreview(e.target.value)}
                  className="w-full px-3 py-2 text-xs rounded-lg border border-violet-300 bg-white focus:outline-none focus:ring-2 focus:ring-violet-500"
                />
                <div className="flex justify-end gap-2">
                  <Button type="button" size="sm" variant="secondary" onClick={() => setMergingComment(null)}>
                    {L('취소', 'キャンセル', 'Cancel')}
                  </Button>
                  <Button type="button" size="sm" onClick={() => void confirmMergeProposal()}>
                    <Check className="w-3.5 h-3.5 mr-1" />
                    {L('본문에 반영 완료', '本文に反映する', 'Apply to Body')}
                  </Button>
                </div>
              </div>
            )}

            {/* Typed Proposal Thread */}
            <div className="border border-ivory-300 rounded-xl overflow-hidden bg-white">
              <div className="px-3.5 py-2.5 bg-ivory-50 border-b border-ivory-200 flex items-center justify-between">
                <div className="flex items-center gap-1.5 text-xs font-bold text-charcoal-800">
                  <MessageSquare className="w-4 h-4 text-forest-700" />
                  <span>{L('의견 · 수정 제안 · 추가 아이디어', '意見・修正提案・追加アイデア', 'Discussion & Proposals')}</span>
                </div>
                <span className="text-[11px] text-charcoal-500">{comments.length}</span>
              </div>

              <div className="p-3 space-y-2.5 max-h-72 overflow-y-auto bg-ivory-50/40">
                {comments.length === 0 ? (
                  <div className="py-6 text-center text-xs text-charcoal-400">
                    {L(
                      '첫 의견이나 수정·추가 아이디어를 남겨 함께 발전시켜 보세요.',
                      '最初の意見や修正・追加提案を残してみましょう。',
                      'Be the first to leave feedback, an edit suggestion, or an addition.'
                    )}
                  </div>
                ) : (
                  comments.map((c) => {
                    const isProposal = c.comment_type === 'EDIT_PROPOSAL' || c.comment_type === 'ADD_PROPOSAL';
                    const cTransKey = `thought-comment-${c.id}`;
                    const showCommentTrans = translator.shouldShowButton(c.content);
                    const displayCommentText = translator.getText(cTransKey, 'content', c.content);
                    const badgeClass =
                      c.comment_type === 'EDIT_PROPOSAL'
                        ? 'bg-sky-100 text-sky-900 border-sky-200'
                        : c.comment_type === 'ADD_PROPOSAL'
                          ? 'bg-violet-100 text-violet-900 border-violet-200'
                          : 'bg-ivory-200 text-charcoal-700 border-ivory-300';
                    const typeLabel =
                      c.comment_type === 'EDIT_PROPOSAL'
                        ? L('✏️ 수정 제안', '✏️ 修正提案', '✏️ Edit Proposal')
                        : c.comment_type === 'ADD_PROPOSAL'
                          ? L('➕ 추가 아이디어', '➕ 追加アイデア', '➕ Add Idea')
                          : L('💬 의견', '💬 意見', '💬 Opinion');

                    return (
                      <div
                        key={c.id}
                        className={`p-3 rounded-xl border bg-white space-y-1.5 ${
                          isProposal && !c.applied_at ? 'border-violet-200 shadow-2xs' : 'border-ivory-200'
                        }`}
                      >
                        <div className="flex flex-wrap items-center justify-between gap-1.5">
                          <div className="flex items-center gap-1.5">
                            <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${badgeClass}`}>
                              {typeLabel}
                            </span>
                            <span className="text-xs font-bold text-charcoal-800">{c.author_name}</span>
                            <span className="text-[10px] text-charcoal-400">
                              {getJstDateKey(c.created_at).slice(5)} {formatJstTime(c.created_at)}
                            </span>
                          </div>

                          <div className="flex items-center gap-1.5">
                            {showCommentTrans && (
                              <TranslateButton
                                translated={translator.isTranslated(cTransKey)}
                                loading={translator.isTranslating(cTransKey)}
                                error={translator.getError(cTransKey)}
                                onClick={() =>
                                  void translator.toggleTranslate(cTransKey, { content: c.content }, 'shared_thought_comment')
                                }
                              />
                            )}
                            {isProposal &&
                              (c.applied_at ? (
                                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-900 text-[10px] font-bold">
                                  <Check className="w-3 h-3" />
                                  {L(`반영됨 (${c.applied_by_name || ''})`, '反映済', 'Applied')}
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => openMergePreview(c)}
                                  className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-violet-700 hover:bg-violet-800 text-white text-[11px] font-bold transition"
                                >
                                  <Sparkles className="w-3 h-3" />
                                  {L('본문에 반영', '本文に反映', 'Apply to Body')}
                                </button>
                              ))}
                            {(c.author_id === user?.id || space?.my_role === 'OWNER' || user?.role === 'ADMIN') && (
                              <button
                                type="button"
                                onClick={() => void handleDeleteComment(c.id)}
                                className="p-1 rounded-md text-charcoal-400 hover:text-rose-600 hover:bg-rose-50 transition"
                                title={L('삭제', '削除', 'Delete')}
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            )}
                          </div>
                        </div>
                        {translator.getError(cTransKey) && (
                          <div className="text-[10px] text-rose-700 font-bold">{translator.getError(cTransKey)}</div>
                        )}
                        {displayCommentText && (
                          <div className="text-xs text-charcoal-800 whitespace-pre-wrap leading-relaxed">
                            {displayCommentText}
                          </div>
                        )}
                        {c.attachments && c.attachments.length > 0 && (
                          <AttachmentGallery
                            attachments={c.attachments}
                            compact
                            canDelete={c.author_id === user?.id || space?.my_role === 'OWNER' || user?.role === 'ADMIN'}
                            onDelete={(att) => handleDetachCommentAttachment(c.id, att)}
                          />
                        )}
                      </div>
                    );
                  })
                )}
              </div>

              {/* Typed Composer */}
              <form onSubmit={handleSubmitComment} className="p-3 bg-white border-t border-ivory-200 space-y-2">
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { id: 'COMMENT', label: L('💬 일반 의견', '💬 意見', '💬 Opinion') },
                      { id: 'EDIT_PROPOSAL', label: L('✏️ 수정 제안', '✏️ 修正提案', '✏️ Edit Proposal') },
                      { id: 'ADD_PROPOSAL', label: L('➕ 추가 아이디어', '➕ 追加アイデア', '➕ Add Idea') },
                    ] as const
                  ).map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      onClick={() => setCommentType(opt.id)}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                        commentType === opt.id
                          ? 'bg-forest-800 text-white border-forest-900'
                          : 'bg-ivory-50 text-charcoal-600 border-ivory-300 hover:bg-ivory-100'
                      }`}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
                {commentAttachments.length > 0 && (
                  <AttachmentGallery
                    attachments={commentAttachments}
                    compact
                    canDelete
                    confirmDelete={false}
                    onDelete={async (att) => {
                      setCommentAttachments((prev) => prev.filter((item) => item.id !== att.id));
                      if (att.ref_count === 0) await deleteDraftSharedAttachment(att.id);
                    }}
                  />
                )}
                <div className="flex items-center gap-2">
                  <AttachmentPicker
                    attachments={commentAttachments}
                    onChange={setCommentAttachments}
                    compact
                    buttonOnly
                    label={L('첨부', '添付', 'Attach')}
                  />
                  <input
                    type="text"
                    value={commentInput}
                    onChange={(e) => setCommentInput(e.target.value)}
                    placeholder={
                      commentType === 'EDIT_PROPOSAL'
                        ? L('이 내용을 이렇게 바꿔보면 어떨까요?', 'こう修正するのはどうでしょう？', 'Propose revised wording...')
                        : commentType === 'ADD_PROPOSAL'
                          ? L('여기에 이런 아이디어를 덧붙여보면 어떨까요?', 'こんなアイデアを足しませんか？', 'Propose an additional idea...')
                          : L('자유로운 의견을 남겨주세요...', '自由に意見を書いてください...', 'Share your thoughts...')
                    }
                    className="flex-1 min-w-0 px-3 py-2 text-xs rounded-xl bg-ivory-50 border border-ivory-300 focus:outline-none focus:ring-2 focus:ring-forest-600 focus:bg-white"
                  />
                  <Button type="submit" size="sm" disabled={submitting || (!commentInput.trim() && commentAttachments.length === 0)}>
                    <Send className="w-3.5 h-3.5" />
                  </Button>
                </div>
              </form>
            </div>
          </div>
        )}
      </Modal>

      <ThoughtNotificationPrefsModal
        isOpen={showNotifPrefs}
        onClose={() => setShowNotifPrefs(false)}
        thought={thought}
        onUpdated={handleNotifPrefsUpdated}
      />
    </>
  );
};
