import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  Archive,
  ArchiveRestore,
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
  FileText,
  Hash,
  History,
  Lightbulb,
  MessageSquare,
  Pin,
  Plus,
  RotateCcw,
  Search,
  Send,
  Settings,
  Sparkles,
  Square,
  Trash2,
  User,
  Users,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  CollabSpace,
  SharedThought,
  SpaceSelection,
  ThoughtChecklistItem,
  ThoughtNotificationPrefs,
  ThoughtStance,
  ThoughtStatus,
  ThoughtType,
} from '../../types/spaces';
import { formatShortDate } from '../../utils/calendarUtils';
import { formatJstTime, getJstDateKey } from '../../utils/dateTime';
import { Button } from '../common/Button';
import { TranslateButton } from '../common/TranslateButton';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import { ProposeDateModal } from './ProposeDateModal';
import { SendToMindmapModal } from './SendToMindmapModal';
import { ThoughtDetailModal } from './ThoughtDetailModal';
import {
  hasAnyThoughtNotificationPref,
  ThoughtNotificationPrefsModal,
} from './ThoughtNotificationPrefsModal';
import { LinkedProjectsHeaderControl } from '../spaces/LinkedProjectsHeaderControl';
import { SpaceOriginBadge } from '../spaces/SpaceOriginBadge';
import { AttachmentGallery, AttachmentPicker } from '../common/SharedAttachmentUI';
import { deleteDraftSharedAttachment, type SharedAttachment } from '../../utils/sharedAttachments';
import { TimelineCardActionsMenu } from '../journal/TimelineCardActionsMenu';

type MainFilter = 'ALL' | 'IMPORTANT' | 'NOTE' | 'IDEA' | 'CHECKLIST' | 'SCHEDULE' | 'ARCHIVED';
type SubStatusFilter = 'ALL' | 'NEW' | 'DISCUSSING' | 'RESOLVED' | 'PROPOSED' | 'SCHEDULED';

interface DraftChecklistItem {
  tempId: string;
  content: string;
  assignee_id: number | null;
}

interface ToastState {
  msg: string;
  undoLabel?: string;
  onUndo?: () => Promise<void>;
}

interface SharedThoughtsPageProps {
  spaces: CollabSpace[];
  activeSpace: CollabSpace | null;
  isAllSpaces: boolean;
  defaultWriteSpace: CollabSpace | null;
  onSelectSpace: (spaceId: SpaceSelection) => void;
  onOpenCreateSpace: () => void;
  onOpenSpaceSettings: (space: CollabSpace) => void;
  onOpenActivityFeed: () => void;
  onJumpToCalendarEvent: (eventId: number, startDate: string, spaceId?: number) => void;
  onJumpToMindmapProject: (projectId: number) => void;
  onSpacesNeedRefresh: () => void;
  realtimeTick: number;
  initialFocusThoughtId?: number | null;
  initialFocusSpaceId?: number | null;
  onConsumeInitialFocus?: () => void;
}

export const SharedThoughtsPage: React.FC<SharedThoughtsPageProps> = ({
  spaces,
  activeSpace,
  isAllSpaces,
  defaultWriteSpace,
  onSelectSpace,
  onOpenCreateSpace,
  onOpenSpaceSettings,
  onOpenActivityFeed,
  onJumpToCalendarEvent,
  onJumpToMindmapProject,
  onSpacesNeedRefresh,
  realtimeTick,
  initialFocusThoughtId,
  initialFocusSpaceId,
  onConsumeInitialFocus,
}) => {
  const { user } = useAuth();
  const { L } = useLanguage();
  const translator = useContentTranslation();

  const spacesById = useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);
  const totalUnread = useMemo(() => spaces.reduce((sum, s) => sum + (s.unread_count || 0), 0), [spaces]);
  const hasContext = isAllSpaces ? spaces.length > 0 : Boolean(activeSpace);

  const [thoughts, setThoughts] = useState<SharedThought[]>([]);
  const [loading, setLoading] = useState(false);

  // 1-Second Quick Drop Composer (Default: NOTE)
  const [composerSpaceId, setComposerSpaceId] = useState<number>(
    defaultWriteSpace?.id ?? spaces[0]?.id ?? 0
  );
  const [quickType, setQuickType] = useState<ThoughtType>('NOTE');
  const [quickContent, setQuickContent] = useState('');
  const [quickTitle, setQuickTitle] = useState('');
  const [quickTagsText, setQuickTagsText] = useState('');
  const [quickImportant, setQuickImportant] = useState(false);
  const [quickAttachments, setQuickAttachments] = useState<SharedAttachment[]>([]);
  const [quickChecklistItems, setQuickChecklistItems] = useState<DraftChecklistItem[]>([]);
  const [quickCheckDraft, setQuickCheckDraft] = useState('');
  const [quickCheckAssignee, setQuickCheckAssignee] = useState<number | ''>('');
  const [posting, setPosting] = useState(false);

  // Filters
  const [mainFilter, setMainFilter] = useState<MainFilter>('ALL');
  const [subStatusFilter, setSubStatusFilter] = useState<SubStatusFilter>('ALL');
  const [selectedTag, setSelectedTag] = useState<string>('');
  const [searchQuery, setSearchQuery] = useState('');

  // Modals
  const [detailThoughtId, setDetailThoughtId] = useState<number | null>(null);
  const [detailThoughtSpaceId, setDetailThoughtSpaceId] = useState<number | null>(null);
  const [detailInitialEditMode, setDetailInitialEditMode] = useState(false);
  const [proposingThought, setProposingThought] = useState<SharedThought | null>(null);
  const [sendingToMindmapThought, setSendingToMindmapThought] = useState<SharedThought | null>(null);
  const [notifPrefsThought, setNotifPrefsThought] = useState<SharedThought | null>(null);

  // Toast with optional Undo action
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    };
  }, []);

  useEffect(() => {
    if (!isAllSpaces) return;
    setComposerSpaceId((cur) => {
      if (cur && spaces.some((s) => s.id === cur)) return cur;
      return defaultWriteSpace?.id ?? spaces[0]?.id ?? 0;
    });
  }, [isAllSpaces, defaultWriteSpace?.id, spaces]);

  const effectiveComposerSpace = useMemo(() => {
    if (!isAllSpaces) return activeSpace;
    return spacesById.get(composerSpaceId) || defaultWriteSpace || spaces[0] || null;
  }, [isAllSpaces, activeSpace, spacesById, composerSpaceId, defaultWriteSpace, spaces]);

  useEffect(() => {
    if (!effectiveComposerSpace) return;
    const validIds = new Set(effectiveComposerSpace.members.map((m) => m.user_id));
    setQuickCheckAssignee((cur) => (typeof cur === 'number' && !validIds.has(cur) ? '' : cur));
    setQuickChecklistItems((prev) =>
      prev.map((item) => ({
        ...item,
        assignee_id: item.assignee_id && validIds.has(item.assignee_id) ? item.assignee_id : null,
      }))
    );
  }, [effectiveComposerSpace?.id]);

  const showToast = useCallback(
    (msg: string, options?: { undoLabel?: string; onUndo?: () => Promise<void>; durationMs?: number }) => {
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      setToast({
        msg,
        undoLabel: options?.undoLabel,
        onUndo: options?.onUndo,
      });
      const duration = options?.durationMs ?? (options?.onUndo ? 6500 : 2800);
      toastTimerRef.current = window.setTimeout(() => {
        setToast(null);
        toastTimerRef.current = null;
      }, duration);
    },
    []
  );

  const loadThoughts = useCallback(async () => {
    if (!hasContext) return;
    try {
      const endpoint = isAllSpaces ? '/spaces/all/thoughts' : `/spaces/${activeSpace!.id}/thoughts`;
      const res = await api.get<{ thoughts: SharedThought[] }>(endpoint);
      setThoughts(res.thoughts || []);
    } catch {
      // ignore transient error
    }
  }, [hasContext, isAllSpaces, activeSpace?.id]);

  useEffect(() => {
    if (!hasContext) return;
    setLoading(true);
    void loadThoughts().finally(() => setLoading(false));
  }, [hasContext, isAllSpaces, activeSpace?.id, loadThoughts]);

  useEffect(() => {
    if (hasContext && realtimeTick > 0) {
      void loadThoughts();
    }
  }, [realtimeTick, hasContext, isAllSpaces, activeSpace?.id, loadThoughts]);

  useEffect(() => {
    if (initialFocusThoughtId) {
      setDetailInitialEditMode(false);
      setDetailThoughtSpaceId(initialFocusSpaceId ?? null);
      setDetailThoughtId(initialFocusThoughtId);
      onConsumeInitialFocus?.();
    }
  }, [initialFocusThoughtId, initialFocusSpaceId, onConsumeInitialFocus]);

  const handleSelectMainFilter = (next: MainFilter) => {
    setMainFilter(next);
    setSubStatusFilter('ALL');
  };

  const allTags = useMemo(() => {
    const counts = new Map<string, number>();
    for (const t of thoughts) {
      for (const tag of t.tags) {
        counts.set(tag, (counts.get(tag) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([tag]) => tag);
  }, [thoughts]);

  const filteredThoughts = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return thoughts.filter((t) => {
      const tType: ThoughtType = t.thought_type || 'NOTE';
      if (mainFilter === 'ARCHIVED') {
        if (t.status !== 'ARCHIVED') return false;
      } else {
        if (t.status === 'ARCHIVED') return false;
        if (mainFilter === 'IMPORTANT') {
          if (!t.is_important) return false;
        } else if (mainFilter !== 'ALL') {
          if (tType !== mainFilter) return false;
          if (subStatusFilter !== 'ALL' && t.status !== subStatusFilter) return false;
        }
      }
      if (selectedTag && !t.tags.includes(selectedTag)) return false;
      if (q) {
        const checklistHay = (t.checklist_items || []).map((ci) => `${ci.content} ${ci.assignee_name}`).join(' ');
        const hay = `${t.title} ${t.content} ${t.conclusion || ''} ${checklistHay} ${t.author_name} ${t.tags.join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [thoughts, mainFilter, subStatusFilter, selectedTag, searchQuery]);

  const handleAddDraftCheckItem = () => {
    const text = quickCheckDraft.trim();
    if (!text) return;
    setQuickChecklistItems((prev) => [
      ...prev,
      {
        tempId: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
        content: text,
        assignee_id: typeof quickCheckAssignee === 'number' ? quickCheckAssignee : null,
      },
    ]);
    setQuickCheckDraft('');
  };

  const handleRemoveDraftCheckItem = (tempId: string) => {
    setQuickChecklistItems((prev) => prev.filter((item) => item.tempId !== tempId));
  };

  const canQuickSubmit = Boolean(
    quickContent.trim() ||
      quickAttachments.length > 0 ||
      (quickType === 'CHECKLIST' && (quickChecklistItems.length > 0 || quickCheckDraft.trim()))
  );

  const handleQuickPost = async (e?: React.FormEvent) => {
    e?.preventDefault();
    const targetSpace = effectiveComposerSpace;
    if (!targetSpace || !canQuickSubmit || posting) return;
    try {
      setPosting(true);
      const postedImportant = quickImportant;
      const postedType = quickType;
      const tags = quickTagsText
        .split(/[,\s]+/)
        .map((s) => s.replace(/^#/, '').trim())
        .filter(Boolean);

      const finalChecklist =
        postedType === 'CHECKLIST'
          ? [
              ...quickChecklistItems.map((ci) => ({ content: ci.content, assignee_id: ci.assignee_id })),
              ...(quickCheckDraft.trim()
                ? [
                    {
                      content: quickCheckDraft.trim(),
                      assignee_id: typeof quickCheckAssignee === 'number' ? quickCheckAssignee : null,
                    },
                  ]
                : []),
            ]
          : [];

      await api.post(`/spaces/${targetSpace.id}/thoughts`, {
        thought_type: postedType,
        title: quickTitle.trim(),
        content: quickContent.trim(),
        tags,
        is_important: postedImportant,
        attachment_ids: quickAttachments.map((a) => a.id),
        checklist_items: finalChecklist,
      });

      setQuickContent('');
      setQuickTitle('');
      setQuickTagsText('');
      setQuickImportant(false);
      setQuickAttachments([]);
      setQuickChecklistItems([]);
      setQuickCheckDraft('');
      setQuickCheckAssignee('');
      await loadThoughts();
      onSpacesNeedRefresh();
      showToast(
        postedImportant
          ? L('중요 메모를 스페이스에 공유했습니다!', '重要メモを共有しました！', 'Shared your important note!')
          : postedType === 'CHECKLIST'
            ? L('체크리스트를 등록했습니다!', 'チェックリストを登録しました！', 'Checklist created!')
            : postedType === 'NOTE'
              ? L('메모·자료를 등록했습니다!', 'メモ・資料を投稿しました！', 'Note posted!')
              : postedType === 'SCHEDULE'
                ? L('일정 조율 메모를 등록했습니다!', '日程調整メモを投稿しました！', 'Schedule memo posted!')
                : L('새 생각·토론을 공유했습니다!', '新しいアイデアを共有しました！', 'Shared your idea!')
      );
    } finally {
      setPosting(false);
    }
  };

  const handleCardReact = async (e: React.MouseEvent, thought: SharedThought, stance: ThoughtStance) => {
    e.stopPropagation();
    const targetSpaceId = thought.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    const res = await api.post<{ thought: SharedThought }>(
      `/spaces/${targetSpaceId}/thoughts/${thought.id}/react`,
      { stance }
    );
    setThoughts((prev) => prev.map((t) => (t.id === thought.id ? res.thought : t)));
    onSpacesNeedRefresh();
  };

  const handleCardAck = async (e: React.MouseEvent, thought: SharedThought) => {
    e.stopPropagation();
    const targetSpaceId = thought.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    const res = await api.post<{ thought: SharedThought; acked: boolean }>(
      `/spaces/${targetSpaceId}/thoughts/${thought.id}/ack`
    );
    setThoughts((prev) => prev.map((t) => (t.id === thought.id ? res.thought : t)));
  };

  const triggerAutoArchiveUndoToast = useCallback(
    (thoughtSpaceId: number, thoughtId: number, undoPayload: { itemId?: number }) => {
      showToast(
        L(
          '모든 항목을 완료해 보관함으로 이동했습니다.',
          'すべての項目が完了し、アーカイブへ移動しました。',
          'All items completed and moved to Archive.'
        ),
        {
          undoLabel: L('되돌리기', '元に戻す', 'Undo'),
          onUndo: async () => {
            if (undoPayload.itemId) {
              const undoRes = await api.patch<{ thought: SharedThought }>(
                `/spaces/${thoughtSpaceId}/thoughts/${thoughtId}/checklist/${undoPayload.itemId}`,
                { is_done: false }
              );
              setThoughts((prev) => prev.map((t) => (t.id === thoughtId ? undoRes.thought : t)));
            } else {
              const undoRes = await api.patch<{ thought: SharedThought }>(
                `/spaces/${thoughtSpaceId}/thoughts/${thoughtId}`,
                { is_completed: false, status: 'NEW' }
              );
              setThoughts((prev) => prev.map((t) => (t.id === thoughtId ? undoRes.thought : t)));
            }
            onSpacesNeedRefresh();
            showToast(L('보관함 이동을 되돌렸습니다.', 'アーカイブ移動を取り消しました。', 'Restored from Archive.'));
          },
        }
      );
    },
    [L, onSpacesNeedRefresh, showToast]
  );

  const handleCardToggleCheckItem = async (
    e: React.MouseEvent,
    thought: SharedThought,
    item: ThoughtChecklistItem
  ) => {
    e.stopPropagation();
    const targetSpaceId = thought.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    const nextDone = !item.is_done;
    const res = await api.patch<{ thought: SharedThought; auto_archived?: boolean }>(
      `/spaces/${targetSpaceId}/thoughts/${thought.id}/checklist/${item.id}`,
      { is_done: nextDone }
    );
    setThoughts((prev) => prev.map((t) => (t.id === thought.id ? res.thought : t)));
    if (res.auto_archived) {
      onSpacesNeedRefresh();
      triggerAutoArchiveUndoToast(targetSpaceId, thought.id, { itemId: item.id });
    }
  };

  const handleCardToggleSingleComplete = async (e: React.MouseEvent, thought: SharedThought) => {
    e.stopPropagation();
    const targetSpaceId = thought.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    const nextCompleted = !thought.is_completed && thought.status !== 'ARCHIVED';
    const res = await api.patch<{ thought: SharedThought; auto_archived?: boolean }>(
      `/spaces/${targetSpaceId}/thoughts/${thought.id}`,
      { is_completed: nextCompleted }
    );
    setThoughts((prev) => prev.map((t) => (t.id === thought.id ? res.thought : t)));
    onSpacesNeedRefresh();
    if (res.auto_archived) {
      triggerAutoArchiveUndoToast(targetSpaceId, thought.id, {});
    } else if (!nextCompleted) {
      showToast(L('보관함에서 복원했습니다.', 'アーカイブから復元しました。', 'Restored from Archive.'));
    }
  };

  const handleCardToggleArchive = async (thought: SharedThought, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const targetSpaceId = thought.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    const isArchived = thought.status === 'ARCHIVED';
    const res = await api.patch<{ thought: SharedThought }>(
      `/spaces/${targetSpaceId}/thoughts/${thought.id}`,
      { status: isArchived ? 'NEW' : 'ARCHIVED' }
    );
    setThoughts((prev) => prev.map((t) => (t.id === thought.id ? res.thought : t)));
    onSpacesNeedRefresh();
    showToast(
      isArchived
        ? L('보관함에서 복원했습니다.', 'アーカイブから復元しました。', 'Restored from Archive.')
        : L('보관함으로 이동했습니다.', 'アーカイブへ移動しました。', 'Moved to Archive.')
    );
  };

  const handleCardTogglePin = async (thought: SharedThought, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const targetSpaceId = thought.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    const res = await api.patch<{ thought: SharedThought }>(
      `/spaces/${targetSpaceId}/thoughts/${thought.id}`,
      { is_pinned: !thought.is_pinned }
    );
    setThoughts((prev) =>
      prev
        .map((t) => (t.id === thought.id ? res.thought : t))
        .sort((a, b) => Number(b.is_pinned) - Number(a.is_pinned))
    );
    showToast(
      res.thought.is_pinned
        ? L('상단에 고정했습니다.', 'ピン留めしました。', 'Pinned to top.')
        : L('고정을 해제했습니다.', 'ピン留めを解除しました。', 'Unpinned.')
    );
  };

  const handleOpenEditModal = (thought: SharedThought, e?: React.MouseEvent) => {
    e?.stopPropagation();
    setDetailInitialEditMode(true);
    setDetailThoughtSpaceId(thought.space_id);
    setDetailThoughtId(thought.id);
  };

  const handleCardDelete = async (thought: SharedThought, e?: React.MouseEvent) => {
    e?.stopPropagation();
    const targetSpaceId = thought.space_id || activeSpace?.id;
    if (!targetSpaceId) return;
    const ok = window.confirm(
      L('이 메모 카드를 삭제할까요?', 'このメモを削除しますか？', 'Delete this memo?')
    );
    if (!ok) return;
    await api.delete(`/spaces/${targetSpaceId}/thoughts/${thought.id}`);
    setThoughts((prev) => prev.filter((t) => t.id !== thought.id));
    onSpacesNeedRefresh();
    showToast(L('메모 카드를 삭제했습니다.', 'メモを削除しました。', 'Memo deleted.'));
  };

  const handleNotificationPrefsUpdated = (thoughtId: number, prefs: ThoughtNotificationPrefs) => {
    setThoughts((prev) =>
      prev.map((t) => (t.id === thoughtId ? { ...t, my_notification_prefs: prefs } : t))
    );
    setNotifPrefsThought((cur) => (cur && cur.id === thoughtId ? { ...cur, my_notification_prefs: prefs } : cur));
  };

  const typeMeta = (type: ThoughtType) => {
    switch (type) {
      case 'NOTE':
        return {
          emoji: '📝',
          label: L('메모·자료', 'メモ・資料', 'Note'),
          shortLabel: L('메모', 'メモ', 'Note'),
          cls: 'bg-slate-100 text-slate-800 border-slate-200',
        };
      case 'IDEA':
        return {
          emoji: '💡',
          label: L('생각·토론', 'アイデア・議論', 'Idea'),
          shortLabel: L('생각·토론', '議論', 'Idea'),
          cls: 'bg-amber-50 text-amber-900 border-amber-200',
        };
      case 'CHECKLIST':
        return {
          emoji: '✅',
          label: L('할 일·체크리스트', 'チェックリスト', 'Checklist'),
          shortLabel: L('체크리스트', 'チェック', 'Checklist'),
          cls: 'bg-emerald-50 text-emerald-900 border-emerald-200',
        };
      case 'SCHEDULE':
        return {
          emoji: '📅',
          label: L('일정 조율', '日程調整', 'Schedule'),
          shortLabel: L('일정', '日程', 'Schedule'),
          cls: 'bg-sky-50 text-sky-900 border-sky-200',
        };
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

  const resolvedDetailThoughtSpace = useMemo(() => {
    if (!detailThoughtId) return null;
    if (!isAllSpaces && activeSpace) return activeSpace;
    const found = thoughts.find((t) => t.id === detailThoughtId);
    const sid = found?.space_id ?? detailThoughtSpaceId;
    if (sid) return spacesById.get(sid) || defaultWriteSpace || spaces[0] || null;
    return defaultWriteSpace || spaces[0] || null;
  }, [detailThoughtId, detailThoughtSpaceId, isAllSpaces, activeSpace, thoughts, spacesById, defaultWriteSpace, spaces]);

  const proposingThoughtSpace = proposingThought
    ? spacesById.get(proposingThought.space_id) || activeSpace || defaultWriteSpace || null
    : null;
  const sendingThoughtSpace = sendingToMindmapThought
    ? spacesById.get(sendingToMindmapThought.space_id) || activeSpace || defaultWriteSpace || null
    : null;

  const unreadFeedCount = isAllSpaces ? totalUnread : activeSpace?.unread_count || 0;

  if (!hasContext) {
    return (
      <div className="py-16 text-center text-xs text-charcoal-500">
        {L('공유 스페이스를 불러오는 중...', '共有スペースを読み込み中...', 'Loading shared space...')}
      </div>
    );
  }

  const activeThoughts = thoughts.filter((t) => t.status !== 'ARCHIVED');
  const counts = {
    ALL: activeThoughts.length,
    IMPORTANT: activeThoughts.filter((t) => t.is_important).length,
    NOTE: activeThoughts.filter((t) => (t.thought_type || 'NOTE') === 'NOTE').length,
    IDEA: activeThoughts.filter((t) => t.thought_type === 'IDEA').length,
    CHECKLIST: activeThoughts.filter((t) => t.thought_type === 'CHECKLIST').length,
    SCHEDULE: activeThoughts.filter((t) => t.thought_type === 'SCHEDULE').length,
    ARCHIVED: thoughts.filter((t) => t.status === 'ARCHIVED').length,
  };

  const ideaSubCounts = {
    ALL: counts.IDEA,
    NEW: activeThoughts.filter((t) => t.thought_type === 'IDEA' && t.status === 'NEW').length,
    DISCUSSING: activeThoughts.filter((t) => t.thought_type === 'IDEA' && t.status === 'DISCUSSING').length,
    RESOLVED: activeThoughts.filter((t) => t.thought_type === 'IDEA' && t.status === 'RESOLVED').length,
  };

  const scheduleSubCounts = {
    ALL: counts.SCHEDULE,
    PROPOSED: activeThoughts.filter((t) => t.thought_type === 'SCHEDULE' && t.status === 'PROPOSED').length,
    SCHEDULED: activeThoughts.filter((t) => t.thought_type === 'SCHEDULE' && t.status === 'SCHEDULED').length,
  };

  const composerMembers = effectiveComposerSpace?.members || [];

  const composerPlaceholder =
    quickType === 'NOTE'
      ? L(
          '공유할 메모나 자료, 참고 링크 등을 가볍게 적어보세요... (Ctrl+Enter로 즉시 등록)',
          '共有したいメモや資料、参考リンクなどを気軽に書いてみましょう... (Ctrl+Enterで投稿)',
          'Jot down a note, reference, or link to share with the space... (Ctrl+Enter)'
        )
      : quickType === 'IDEA'
        ? L(
            '함께 논의해보고 싶은 생각이나 아이디어를 툭 던져보세요... (Ctrl+Enter로 즉시 공유)',
            'みんなで話し合いたいアイデアや考えを気軽に投げてみましょう... (Ctrl+Enterで投稿)',
            'Drop a raw idea or topic for the team to react and refine... (Ctrl+Enter)'
          )
        : quickType === 'CHECKLIST'
          ? L(
              '간단한 설명(선택) — 아래에서 체크항목과 담당자를 바로 추가할 수 있어요',
              '簡単なメモ（任意）— 下からチェック項目と担当者をすぐ追加できます',
              'Optional description — add checklist items & assignees below...'
            )
          : L(
              '조율하고 싶은 일정 배경이나 후보 날짜 메모를 적어보세요... (Ctrl+Enter)',
              '調整したい予定の背景や候補日メモを書いてみましょう... (Ctrl+Enter)',
              'Describe the schedule to coordinate or tentative dates... (Ctrl+Enter)'
            );

  return (
    <div className="space-y-3.5 pb-20 lg:pb-6">
      {toast && (
        <div
          role="status"
          aria-live="polite"
          className="ms-toast fixed bottom-20 lg:bottom-6 left-4 right-4 sm:left-auto sm:max-w-md z-50 px-4 py-2.5 rounded-xl bg-charcoal-900 text-white text-xs font-bold shadow-ms-modal flex items-center justify-between gap-3"
        >
          <span className="break-words">{toast.msg}</span>
          {toast.onUndo && (
            <button
              type="button"
              onClick={() => {
                const fn = toast.onUndo;
                setToast(null);
                if (toastTimerRef.current) {
                  window.clearTimeout(toastTimerRef.current);
                  toastTimerRef.current = null;
                }
                if (fn) void fn();
              }}
              className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-amber-400 hover:bg-amber-300 text-charcoal-950 text-[11px] font-extrabold shrink-0 transition"
            >
              <RotateCcw className="w-3 h-3" />
              {toast.undoLabel || L('되돌리기', '元に戻す', 'Undo')}
            </button>
          )}
        </div>
      )}

      {/* Top Space Header Bar */}
      <div
        data-tour="thoughts-space-bar"
        className="bg-white rounded-xl border border-ivory-300 px-3 sm:px-4 py-2.5 flex flex-wrap items-center justify-between gap-2 shadow-ms-sheet"
      >
        <div className="flex items-center gap-2 min-w-0">
          {isAllSpaces ? (
            <span className="w-3 h-3 rounded-full shrink-0 bg-forest-700" />
          ) : (
            <span className="w-3 h-3 rounded-full shrink-0" style={{ backgroundColor: activeSpace!.color }} />
          )}
          <select
            aria-label={L('공유 스페이스 선택', '共有スペース選択', 'Select shared space')}
            value={isAllSpaces ? '__ALL__' : activeSpace!.id}
            onChange={(e) => {
              if (e.target.value === '__ALL__') {
                onSelectSpace('all');
                return;
              }
              if (e.target.value === '__NEW__') {
                onOpenCreateSpace();
                return;
              }
              onSelectSpace(Number(e.target.value));
            }}
            className="text-xs sm:text-sm font-bold text-charcoal-900 bg-ivory-50 border border-ivory-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-forest-600 max-w-[200px] sm:max-w-[260px]"
          >
            {spaces.length >= 2 && (
              <option value="__ALL__">
                {L(`전체 (${spaces.length}개 스페이스)`, `すべて (${spaces.length}スペース)`, `All (${spaces.length} spaces)`)}
              </option>
            )}
            {spaces.map((s) => (
              <option key={s.id} value={s.id}>
                {(s.linked_project_count || 0) > 0 || s.linked_project ? '🔗 ' : ''}{s.name} ({s.members.length})
              </option>
            ))}
            <option value="__NEW__">+ {L('새 공유 스페이스 만들기', '新しいスペース作成', 'New Space')}</option>
          </select>

          <span className="hidden md:inline-flex items-center gap-1 text-xs text-charcoal-500">
            <Lightbulb className="w-3.5 h-3.5 text-amber-600" />
            {L('메모·토론·체크리스트·일정 조율을 한곳에서', 'メモ・議論・チェックリスト・日程調整をひとつに', 'Notes, ideas, checklists & schedules in one pad')}
          </span>
        </div>

        <div className="flex items-center gap-1.5 flex-wrap">
          {!isAllSpaces && activeSpace && (
            <LinkedProjectsHeaderControl
              space={activeSpace}
              onJumpToMindmapProject={onJumpToMindmapProject}
            />
          )}

          <button
            type="button"
            onClick={onOpenActivityFeed}
            className="relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-ivory-100 hover:bg-ivory-200 text-charcoal-800 text-xs font-bold transition"
          >
            <Bell className="w-4 h-4 text-forest-800" />
            <span className="hidden sm:inline">{L('새 소식', '新着', 'Feed')}</span>
            {unreadFeedCount > 0 && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-600 text-white text-[10px] font-bold flex items-center justify-center">
                {unreadFeedCount > 99 ? '99+' : unreadFeedCount}
              </span>
            )}
          </button>

          {!isAllSpaces && activeSpace && (
            <button
              type="button"
              onClick={() => onOpenSpaceSettings(activeSpace)}
              className="relative inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-ivory-100 hover:bg-ivory-200 text-charcoal-800 text-xs font-bold transition"
              title={L('멤버 초대 · 스페이스 설정', 'メンバー招待・設定', 'Invite & Settings')}
            >
              <Users className="w-4 h-4 text-forest-700" />
              <span className="hidden sm:inline">{activeSpace.members.length}</span>
              {(activeSpace.pending_join_request_count || 0) > 0 && (
                <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-amber-500 text-white text-[10px] font-bold flex items-center justify-center">
                  {activeSpace.pending_join_request_count}
                </span>
              )}
              <Settings className="w-3.5 h-3.5 text-charcoal-500" />
            </button>
          )}
        </div>
      </div>

      {/* 1-Second Quick Drop Composer */}
      <form
        data-tour="thoughts-composer"
        onSubmit={handleQuickPost}
        className={`bg-white rounded-2xl border shadow-ms-card p-4 space-y-3 transition-[border-color,box-shadow] ${
          quickImportant
            ? 'border-rose-300 focus-within:border-rose-500 focus-within:ring-2 focus-within:ring-rose-500/15'
            : 'border-ivory-300 focus-within:border-forest-600 focus-within:ring-2 focus-within:ring-forest-600/15'
        }`}
      >
        {/* Top Row: Type Selector + Optional Space Selector */}
        <div className="flex flex-wrap items-center justify-between gap-2 pb-2 border-b border-ivory-200">
          <div data-tour="thoughts-type-selector" className="flex flex-wrap items-center gap-1 bg-ivory-200/75 p-0.5 rounded-lg">
            {(
              [
                { id: 'NOTE', icon: FileText, label: L('메모·자료', 'メモ・資料', 'Note') },
                { id: 'IDEA', icon: Lightbulb, label: L('생각·토론', 'アイデア・議論', 'Idea') },
                { id: 'CHECKLIST', icon: CheckSquare, label: L('할 일·체크리스트', 'チェックリスト', 'Checklist') },
                { id: 'SCHEDULE', icon: Calendar, label: L('일정 조율', '日程調整', 'Schedule') },
              ] as const
            ).map((opt) => {
              const active = quickType === opt.id;
              const OptIcon = opt.icon;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setQuickType(opt.id)}
                  className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-md text-xs font-semibold transition-colors ${
                    active
                      ? 'bg-white text-charcoal-900 font-bold shadow-ms-pill'
                      : 'text-charcoal-600 hover:text-charcoal-900'
                  }`}
                >
                  <OptIcon className={`w-3.5 h-3.5 shrink-0 ${active ? 'text-forest-700' : 'text-charcoal-400'}`} />
                  <span>{opt.label}</span>
                </button>
              );
            })}
          </div>

          {isAllSpaces && spaces.length > 1 && effectiveComposerSpace && (
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: effectiveComposerSpace.color }}
              />
              <select
                aria-label={L('작성할 스페이스 선택', '投稿先スペース選択', 'Select target space')}
                value={effectiveComposerSpace.id}
                onChange={(e) => setComposerSpaceId(Number(e.target.value))}
                className="text-xs font-bold text-charcoal-900 bg-ivory-50 border border-ivory-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-forest-600 max-w-[200px]"
              >
                {spaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.members.length})
                  </option>
                ))}
              </select>
            </div>
          )}
        </div>

        <input
          type="text"
          name="thoughtTitle"
          autoComplete="off"
          aria-label={L('메모 제목 (선택)', 'メモタイトル（任意）', 'Note title (optional)')}
          value={quickTitle}
          onChange={(e) => setQuickTitle(e.target.value)}
          placeholder={L('제목 (비워두어도 괜찮아요)…', 'タイトル（省略可）…', 'Optional title…')}
          className="w-full px-3 py-1.5 text-xs font-bold rounded-lg bg-ivory-50 border border-ivory-200 focus:outline-none focus:ring-2 focus:ring-forest-500"
        />

        <textarea
          name="thoughtContent"
          aria-label={L('메모 내용', 'メモ内容', 'Note content')}
          rows={quickType === 'CHECKLIST' ? 1 : 2}
          value={quickContent}
          onChange={(e) => setQuickContent(e.target.value)}
          onKeyDown={(e) => {
            if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
              if (e.nativeEvent.isComposing) return;
              e.preventDefault();
              void handleQuickPost();
            }
          }}
          placeholder={composerPlaceholder}
          className="w-full px-3 py-2 text-xs sm:text-sm rounded-xl bg-ivory-50/70 border border-ivory-200 focus:outline-none focus:bg-white focus:border-forest-400 resize-none leading-relaxed"
        />

        {/* Conditional Checklist Builder */}
        {quickType === 'CHECKLIST' && (
          <div className="p-2.5 rounded-xl bg-emerald-50/60 border border-emerald-200 space-y-2">
            <div className="flex flex-wrap items-center gap-1.5">
              <input
                type="text"
                value={quickCheckDraft}
                onChange={(e) => setQuickCheckDraft(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' && !e.ctrlKey && !e.metaKey) {
                    if (e.nativeEvent.isComposing) return;
                    e.preventDefault();
                    handleAddDraftCheckItem();
                  }
                }}
                placeholder={L(
                  '체크항목 입력 후 Enter 또는 추가 클릭...',
                  'チェック項目を入力してEnter...',
                  'Type a checklist item and press Enter...'
                )}
                className="flex-1 min-w-[170px] px-2.5 py-1.5 text-xs rounded-lg bg-white border border-emerald-300 focus:outline-none focus:ring-2 focus:ring-emerald-500"
              />
              {composerMembers.length > 0 && (
                <select
                  value={quickCheckAssignee}
                  onChange={(e) => setQuickCheckAssignee(e.target.value ? Number(e.target.value) : '')}
                  className="px-2 py-1.5 text-xs rounded-lg bg-white border border-emerald-300 text-charcoal-800 focus:outline-none focus:ring-2 focus:ring-emerald-500 max-w-[140px]"
                  title={L('담당자 선택', '担当者を選択', 'Select assignee')}
                >
                  <option value="">{L('👤 담당자 없음', '👤 担当者なし', '👤 Unassigned')}</option>
                  {composerMembers.map((m) => (
                    <option key={m.user_id} value={m.user_id}>
                      {m.name}
                    </option>
                  ))}
                </select>
              )}
              <button
                type="button"
                onClick={handleAddDraftCheckItem}
                disabled={!quickCheckDraft.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-emerald-700 hover:bg-emerald-800 disabled:opacity-40 text-white text-xs font-bold transition"
              >
                <Plus className="w-3.5 h-3.5" />
                {L('추가', '追加', 'Add')}
              </button>
            </div>

            {quickChecklistItems.length > 0 && (
              <div className="space-y-1">
                {quickChecklistItems.map((ci) => {
                  const assigneeName = ci.assignee_id
                    ? composerMembers.find((m) => m.user_id === ci.assignee_id)?.name || ''
                    : '';
                  return (
                    <div
                      key={ci.tempId}
                      className="flex items-center justify-between gap-2 px-2.5 py-1.5 rounded-lg bg-white border border-emerald-200 text-xs"
                    >
                      <div className="flex items-center gap-1.5 min-w-0">
                        <Square className="w-3.5 h-3.5 text-emerald-600 shrink-0" />
                        <span className="text-charcoal-800 break-words">{ci.content}</span>
                        {assigneeName && (
                          <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold shrink-0">
                            <User className="w-2.5 h-2.5" />
                            {assigneeName}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => handleRemoveDraftCheckItem(ci.tempId)}
                        className="p-0.5 rounded text-charcoal-400 hover:text-rose-600 hover:bg-rose-50 transition shrink-0"
                        title={L('제거', '削除', 'Remove')}
                      >
                        <X className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        <AttachmentPicker
          attachments={quickAttachments}
          onChange={setQuickAttachments}
          onRemoveAttachment={async (att) => {
            if (att.ref_count === 0) await deleteDraftSharedAttachment(att.id);
          }}
          compact
        />

        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-2 flex-1 min-w-[200px]">
            <div className="relative flex-1 min-w-[150px] max-w-xs">
              <Hash className="w-3.5 h-3.5 text-charcoal-400 absolute left-2.5 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                name="thoughtTags"
                autoComplete="off"
                aria-label={L('태그 입력', 'タグ入力', 'Tags')}
                value={quickTagsText}
                onChange={(e) => setQuickTagsText(e.target.value)}
                placeholder={L('태그 (쉼표로 구분)…', 'タグ（カンマ区切り）…', 'tags (comma separated)…')}
                className="w-full pl-7 pr-2.5 py-1.5 text-xs rounded-lg bg-ivory-50 border border-ivory-200 focus:outline-none focus:ring-1 focus:ring-forest-500"
              />
            </div>

            <label
              className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-xs font-bold cursor-pointer select-none transition ${
                quickImportant
                  ? 'bg-rose-50 border-rose-300 text-rose-800'
                  : 'bg-ivory-50 border-ivory-200 text-charcoal-600 hover:bg-rose-50/50 hover:border-rose-200'
              }`}
            >
              <input
                type="checkbox"
                checked={quickImportant}
                onChange={(e) => setQuickImportant(e.target.checked)}
                className="w-3.5 h-3.5 rounded accent-rose-600 cursor-pointer"
              />
              <AlertCircle className={`w-3.5 h-3.5 shrink-0 ${quickImportant ? 'text-rose-600' : 'text-charcoal-400'}`} />
              <span>{L('중요 메모', '重要メモ', 'Important')}</span>
            </label>
          </div>

          <div className="flex items-center gap-1.5">
            <Button type="submit" size="sm" disabled={posting || !canQuickSubmit}>
              <Send className="w-3.5 h-3.5 mr-1" />
              {quickType === 'CHECKLIST'
                ? L('체크리스트 등록', 'リスト登録', 'Add Checklist')
                : quickType === 'NOTE'
                  ? L('메모 등록', 'メモ登録', 'Post Note')
                  : quickType === 'SCHEDULE'
                    ? L('일정 메모 등록', '日程メモ登録', 'Post Schedule')
                    : L('생각 등록', 'アイデア登録', 'Post Idea')}
            </Button>
          </div>
        </div>
      </form>

      {/* Main 1-Line Filter Bar & Search */}
      <div data-tour="thoughts-filter-bar" className="space-y-2">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex flex-wrap items-center gap-1.5">
            {(
              [
                { id: 'ALL', icon: null, label: L('전체', 'すべて', 'All'), count: counts.ALL },
                { id: 'IMPORTANT', icon: AlertCircle, label: L('중요', '重要', 'Important'), count: counts.IMPORTANT },
                { id: 'NOTE', icon: FileText, label: L('메모', 'メモ', 'Notes'), count: counts.NOTE },
                { id: 'IDEA', icon: Lightbulb, label: L('생각·토론', '議論', 'Ideas'), count: counts.IDEA },
                { id: 'CHECKLIST', icon: CheckSquare, label: L('체크리스트', 'リスト', 'Checklists'), count: counts.CHECKLIST },
                { id: 'SCHEDULE', icon: Calendar, label: L('일정', '日程', 'Schedule'), count: counts.SCHEDULE },
                { id: 'ARCHIVED', icon: Archive, label: L('보관함', 'アーカイブ', 'Archive'), count: counts.ARCHIVED },
              ] as const
            ).map((tab) => {
              const isActive = mainFilter === tab.id;
              const isImportantTab = tab.id === 'IMPORTANT';
              const isArchiveTab = tab.id === 'ARCHIVED';
              const TabIcon = tab.icon;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => handleSelectMainFilter(tab.id)}
                  className={`px-2.5 py-1.5 rounded-lg text-xs font-semibold border transition-colors inline-flex items-center gap-1.5 ${
                    isActive
                      ? isImportantTab
                        ? 'bg-rose-700 text-white border-rose-800 shadow-xs'
                        : isArchiveTab
                          ? 'bg-charcoal-800 text-white border-charcoal-900 shadow-xs'
                          : 'bg-forest-700 text-white border-forest-800 shadow-xs'
                      : isImportantTab
                        ? 'bg-rose-50/70 text-rose-800 border-rose-200 hover:bg-rose-100/70'
                        : isArchiveTab
                          ? 'bg-ivory-200/70 text-charcoal-600 border-ivory-300 hover:bg-ivory-200'
                          : 'bg-white text-charcoal-700 border-ivory-300 hover:bg-ivory-50'
                  }`}
                >
                  {TabIcon && (
                    <TabIcon
                      className={`w-3.5 h-3.5 shrink-0 ${
                        isActive ? 'text-white/90' : isImportantTab ? 'text-rose-600' : 'text-charcoal-400'
                      }`}
                    />
                  )}
                  <span>{tab.label}</span>
                  <span
                    className={`text-[10px] tabular-nums ${
                      isActive
                        ? isImportantTab
                          ? 'text-rose-200'
                          : isArchiveTab
                            ? 'text-ivory-200'
                            : 'text-forest-200'
                        : isImportantTab
                          ? 'text-rose-500'
                          : 'text-charcoal-400'
                    }`}
                  >
                    {tab.count}
                  </span>
                </button>
              );
            })}
          </div>

          <div className="relative w-full sm:w-56">
            <Search className="w-3.5 h-3.5 text-charcoal-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="search"
              name="thoughtsSearch"
              autoComplete="off"
              aria-label={L('메모 검색', 'メモ検索', 'Search memos')}
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={L('메모·체크항목·태그 검색…', 'メモ・項目・タグ検索…', 'Search memos & items…')}
              className="w-full pl-8 pr-3 py-1.5 text-xs rounded-xl bg-white border border-ivory-300 focus:outline-none focus:ring-2 focus:ring-forest-500"
            />
          </div>
        </div>

        {/* Conditional Sub-Status Chips (only for IDEA or SCHEDULE) */}
        {mainFilter === 'IDEA' && (
          <div className="flex flex-wrap items-center gap-1.5 pl-1">
            <span className="text-[11px] font-bold text-charcoal-400 mr-0.5">
              {L('진행 상태:', 'ステータス:', 'Status:')}
            </span>
            {(
              [
                { id: 'ALL', label: L('전체', 'すべて', 'All'), count: ideaSubCounts.ALL },
                { id: 'NEW', label: L('✨ 새 생각', '✨ 新着', '✨ New'), count: ideaSubCounts.NEW },
                { id: 'DISCUSSING', label: L('💬 논의중', '💬 議論中', '💬 Discussing'), count: ideaSubCounts.DISCUSSING },
                { id: 'RESOLVED', label: L('✅ 정리됨', '✅ 整理済', '✅ Resolved'), count: ideaSubCounts.RESOLVED },
              ] as const
            ).map((chip) => {
              const active = subStatusFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSubStatusFilter(chip.id)}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition inline-flex items-center gap-1 ${
                    active
                      ? 'bg-amber-600 text-white border-amber-700'
                      : 'bg-amber-50/70 text-amber-950 border-amber-200 hover:bg-amber-100'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className={`text-[10px] ${active ? 'text-amber-100' : 'text-amber-700/70'}`}>{chip.count}</span>
                </button>
              );
            })}
          </div>
        )}

        {mainFilter === 'SCHEDULE' && (
          <div className="flex flex-wrap items-center gap-1.5 pl-1">
            <span className="text-[11px] font-bold text-charcoal-400 mr-0.5">
              {L('일정 상태:', '日程状態:', 'Schedule:')}
            </span>
            {(
              [
                { id: 'ALL', label: L('전체', 'すべて', 'All'), count: scheduleSubCounts.ALL },
                { id: 'PROPOSED', label: L('📅 제안됨', '📅 提案中', '📅 Proposed'), count: scheduleSubCounts.PROPOSED },
                { id: 'SCHEDULED', label: L('✅ 확정됨', '✅ 確定済', '✅ Confirmed'), count: scheduleSubCounts.SCHEDULED },
              ] as const
            ).map((chip) => {
              const active = subStatusFilter === chip.id;
              return (
                <button
                  key={chip.id}
                  type="button"
                  onClick={() => setSubStatusFilter(chip.id)}
                  className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition inline-flex items-center gap-1 ${
                    active
                      ? 'bg-sky-700 text-white border-sky-800'
                      : 'bg-sky-50/70 text-sky-950 border-sky-200 hover:bg-sky-100'
                  }`}
                >
                  <span>{chip.label}</span>
                  <span className={`text-[10px] ${active ? 'text-sky-100' : 'text-sky-700/70'}`}>{chip.count}</span>
                </button>
              );
            })}
          </div>
        )}
      </div>

      {/* Tag Strip */}
      {allTags.length > 0 && (
        <div className="flex flex-wrap items-center gap-1.5">
          {selectedTag && (
            <button
              type="button"
              onClick={() => setSelectedTag('')}
              className="px-2 py-0.5 rounded-full bg-charcoal-800 text-white text-[11px] font-bold"
            >
              ✕ #{selectedTag}
            </button>
          )}
          {allTags.map((tag) => (
            <button
              key={tag}
              type="button"
              onClick={() => setSelectedTag((cur) => (cur === tag ? '' : tag))}
              className={`px-2 py-0.5 rounded-full text-[11px] font-bold border transition ${
                selectedTag === tag
                  ? 'bg-forest-800 text-white border-forest-900'
                  : 'bg-white text-forest-800 border-ivory-300 hover:bg-forest-50'
              }`}
            >
              #{tag}
            </button>
          ))}
        </div>
      )}

      {/* Thoughts Card Grid */}
      {loading && thoughts.length === 0 ? (
        <div role="status" aria-live="polite" className="py-16 text-center text-xs text-charcoal-500">
          {L('공유 메모를 불러오는 중…', '読み込み中…', 'Loading shared memos…')}
        </div>
      ) : filteredThoughts.length === 0 ? (
        <div
          data-tour="thoughts-empty-state"
          className="bg-white rounded-2xl border border-dashed border-ivory-300 py-14 px-6 text-center space-y-2"
        >
          {mainFilter === 'IMPORTANT' ? (
            <AlertCircle className="w-8 h-8 text-rose-500 mx-auto" />
          ) : mainFilter === 'ARCHIVED' ? (
            <Archive className="w-8 h-8 text-charcoal-400 mx-auto" />
          ) : mainFilter === 'CHECKLIST' ? (
            <CheckSquare className="w-8 h-8 text-emerald-600 mx-auto" />
          ) : mainFilter === 'NOTE' ? (
            <FileText className="w-8 h-8 text-slate-500 mx-auto" />
          ) : (
            <Lightbulb className="w-8 h-8 text-amber-500 mx-auto" />
          )}
          <div className="text-sm font-bold text-charcoal-800">
            {mainFilter === 'IMPORTANT'
              ? L('아직 등록된 중요 메모가 없습니다', '重要メモはまだありません', 'No important notes yet')
              : mainFilter === 'ARCHIVED'
                ? L('보관함이 비어 있습니다', 'アーカイブは空です', 'Archive is empty')
                : mainFilter === 'CHECKLIST'
                  ? L('등록된 체크리스트가 없습니다', 'チェックリストはまだありません', 'No checklists yet')
                  : mainFilter === 'NOTE'
                    ? L('등록된 메모·자료가 없습니다', 'メモ・資料はまだありません', 'No notes yet')
                    : L('조건에 맞는 공유 메모가 없습니다', '該当する共有メモはありません', 'No matching memos')}
          </div>
          <p className="text-xs text-charcoal-500 max-w-md mx-auto">
            {mainFilter === 'ARCHIVED'
              ? L(
                  '완료된 체크리스트나 보관 처리한 메모가 여기에 차곡차곡 정리됩니다. 필요하면 언제든 다시 복원할 수 있습니다.',
                  '完了したチェックリストやアーカイブしたメモがここに整理されます。いつでも復元できます。',
                  'Completed checklists and archived memos appear here. You can restore them anytime.'
                )
              : L(
                  '위 입력창에서 메모·자료, 생각·토론, 할 일·체크리스트, 일정 조율 중 목적에 맞는 유형을 골라 가볍게 등록해 보세요.',
                  '上の入力欄からメモ・資料、アイデア・議論、チェックリスト、日程調整を選んで気軽に投稿してみましょう。',
                  'Pick Note, Idea, Checklist, or Schedule above to share with your space.'
                )}
          </p>
        </div>
      ) : (
        <div
          data-tour="thoughts-card-grid"
          className="grid grid-cols-1 md:grid-cols-2 xl:grid-cols-3 2xl:grid-cols-4 gap-3.5"
        >
          {filteredThoughts.map((t, cardIndex) => {
            const tType: ThoughtType = t.thought_type || 'NOTE';
            const tm = typeMeta(tType);
            const st = statusMeta(t.status);
            const isArchived = t.status === 'ARCHIVED';
            const good = (t.reactions || []).filter((r) => r.stance === 'GOOD');
            const think = (t.reactions || []).filter((r) => r.stance === 'THINK');
            const bad = (t.reactions || []).filter((r) => r.stance === 'BAD');
            const myStance = (t.reactions || []).find((r) => r.user_id === user?.id)?.stance || null;
            const acks = t.acks || [];
            const ackedByMe = acks.some((a) => a.user_id === user?.id);
            const checklist = t.checklist_items || [];
            const doneCount = checklist.filter((ci) => ci.is_done).length;
            const hasCustomNotif = hasAnyThoughtNotificationPref(t.my_notification_prefs);

            const tKey = `thought-card-${t.id}`;
            const isTrans = translator.isTranslated(tKey);
            const checklistTexts = checklist.map((ci) => ci.content);
            const showTransBtn = translator.shouldShowButton(t.title, t.content, t.conclusion, ...checklistTexts);
            const displayTitle = translator.getText(tKey, 'title', t.title);
            const displayContent = translator.getText(tKey, 'content', t.content);
            const displayConclusion = translator.getText(tKey, 'conclusion', t.conclusion);
            const visibleChecklist = isTrans ? checklist : checklist.slice(0, 6);
            const hiddenCheckCount = checklist.length - visibleChecklist.length;

            const buildCardTransFields = () => {
              const fields: Record<string, string> = {
                title: t.title,
                content: t.content,
                conclusion: t.conclusion || '',
              };
              for (const ci of checklist) {
                fields[`ci_${ci.id}`] = ci.content;
              }
              return fields;
            };

            return (
              <article
                key={t.id}
                role="button"
                tabIndex={0}
                onClick={() => {
                  setDetailInitialEditMode(false);
                  setDetailThoughtSpaceId(t.space_id);
                  setDetailThoughtId(t.id);
                }}
                onKeyDown={(e) => {
                  if (e.target !== e.currentTarget) return;
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setDetailInitialEditMode(false);
                    setDetailThoughtSpaceId(t.space_id);
                    setDetailThoughtId(t.id);
                  }
                }}
                className={`ms-card-interactive rounded-xl border p-4 flex flex-col justify-between gap-3 cursor-pointer shadow-ms-sheet ${
                  isArchived
                    ? 'bg-ivory-50/75 border-ivory-300 opacity-90 hover:border-charcoal-400'
                    : t.is_important && t.is_pinned
                      ? 'bg-rose-50/25 border-rose-300 ring-1 ring-gold-300/80 hover:border-rose-400'
                      : t.is_important
                        ? 'bg-rose-50/25 border-rose-300 hover:border-rose-400'
                        : t.is_pinned
                          ? 'bg-white border-gold-300 ring-1 ring-gold-200/70 hover:border-forest-400'
                          : 'bg-white border-ivory-300 hover:border-forest-400'
                }`}
              >
                <div className="space-y-2.5">
                  {/* Card Header */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                      {isAllSpaces && <SpaceOriginBadge space={spacesById.get(t.space_id)} />}
                      <span className={`inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold border ${tm.cls}`}>
                        <span>{tm.emoji}</span>
                        <span>{tm.shortLabel}</span>
                      </span>
                      {t.is_important && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-rose-100 text-rose-900 border-rose-300">
                          <AlertCircle className="w-2.5 h-2.5 text-rose-600 shrink-0" />
                          {L('중요', '重要', 'Important')}
                        </span>
                      )}
                      {t.is_pinned && (
                        <span className="inline-flex items-center gap-0.5 px-2 py-0.5 rounded-full text-[10px] font-bold border bg-amber-100 text-amber-900 border-amber-300">
                          <Pin className="w-2.5 h-2.5 text-amber-700 shrink-0" />
                          {L('고정', '固定', 'Pinned')}
                        </span>
                      )}
                      {hasCustomNotif && (
                        <span
                          className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full text-[10px] font-bold border bg-forest-50 text-forest-800 border-forest-200"
                          title={L('개인 푸시 알림 켜짐', '個人プッシュ通知オン', 'Custom alerts on')}
                        >
                          <BellRing className="w-2.5 h-2.5 shrink-0" />
                        </span>
                      )}
                      {isArchived ? (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.cls}`}>
                          {st.label}
                        </span>
                      ) : tType === 'CHECKLIST' ? (
                        checklist.length > 0 ? (
                          <span className="px-2 py-0.5 rounded-full text-[10px] font-bold border bg-emerald-100 text-emerald-900 border-emerald-200">
                            {doneCount}/{checklist.length}
                          </span>
                        ) : null
                      ) : tType === 'IDEA' || tType === 'SCHEDULE' ? (
                        <span className={`px-2 py-0.5 rounded-full text-[10px] font-bold border ${st.cls}`}>
                          {st.label}
                        </span>
                      ) : null}
                      {t.revision_count > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-violet-50 text-violet-800 border border-violet-200 text-[10px] font-bold">
                          <History className="w-2.5 h-2.5" />
                          {L(`진화 ${t.revision_count}`, `v${t.revision_count + 1}`, `v${t.revision_count + 1}`)}
                        </span>
                      )}
                      <span className="text-[10px] text-charcoal-400">
                        {t.author_name} · {getJstDateKey(t.created_at).slice(5)} {formatJstTime(t.created_at)}
                      </span>
                    </div>

                    <div className="shrink-0">
                      <TimelineCardActionsMenu
                        items={[
                          {
                            key: 'notif',
                            label: L('개인 푸시 알림 설정', '個人プッシュ通知設定', 'Push Alert Settings'),
                            icon: hasCustomNotif ? (
                              <BellRing className="w-4 h-4 text-forest-700" />
                            ) : (
                              <Bell className="w-4 h-4" />
                            ),
                            active: hasCustomNotif,
                            tone: 'emerald',
                            onClick: () => setNotifPrefsThought(t),
                          },
                          {
                            key: 'pin',
                            label: t.is_pinned
                              ? L('상단 고정 해제', 'ピン留め解除', 'Unpin')
                              : L('상단 고정', 'ピン留め', 'Pin to Top'),
                            icon: <Pin className="w-4 h-4" />,
                            active: t.is_pinned,
                            tone: 'amber',
                            onClick: () => void handleCardTogglePin(t),
                          },
                          {
                            key: 'archive',
                            label: isArchived
                              ? L('보관함에서 복원', 'アーカイブから復元', 'Restore from Archive')
                              : L('보관함으로 이동', 'アーカイブへ移動', 'Move to Archive'),
                            icon: isArchived ? (
                              <ArchiveRestore className="w-4 h-4" />
                            ) : (
                              <Archive className="w-4 h-4" />
                            ),
                            active: isArchived,
                            tone: 'emerald',
                            onClick: () => void handleCardToggleArchive(t),
                          },
                          {
                            key: 'edit',
                            label: L('수정', '編集', 'Edit'),
                            icon: <Edit2 className="w-4 h-4" />,
                            onClick: () => handleOpenEditModal(t),
                          },
                          {
                            key: 'delete',
                            label: L('삭제', '削除', 'Delete'),
                            icon: <Trash2 className="w-4 h-4" />,
                            tone: 'danger',
                            dividerBefore: true,
                            onClick: () => void handleCardDelete(t),
                          },
                        ]}
                      />
                    </div>
                  </div>

                  {/* Title & Content */}
                  <div className="space-y-1">
                    {displayTitle && <h3 className="text-sm font-bold text-charcoal-900 leading-snug">{displayTitle}</h3>}
                    {displayContent && (
                      <p
                        className={`text-xs text-charcoal-700 whitespace-pre-wrap leading-relaxed ${
                          isTrans ? '' : 'line-clamp-4'
                        }`}
                      >
                        {displayContent}
                      </p>
                    )}
                    {showTransBtn && (
                      <div className="pt-1 flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                        <TranslateButton
                          translated={isTrans}
                          loading={translator.isTranslating(tKey)}
                          error={translator.getError(tKey)}
                          onClick={() =>
                            void translator.toggleTranslate(tKey, buildCardTransFields(), 'shared_thought')
                          }
                        />
                      </div>
                    )}
                  </div>

                  {/* IDEA Conclusion Callout */}
                  {tType === 'IDEA' && displayConclusion && (
                    <div className="p-2.5 rounded-xl bg-teal-50 border border-teal-200 space-y-0.5">
                      <div className="text-[10px] font-extrabold text-teal-800 flex items-center gap-1">
                        <CheckCircle2 className="w-3 h-3 shrink-0" />
                        <span>{L('한 줄 결론', '一言結論', 'Conclusion')}</span>
                      </div>
                      <p className="text-xs font-medium text-teal-950 whitespace-pre-wrap leading-snug">
                        {displayConclusion}
                      </p>
                    </div>
                  )}

                  {/* CHECKLIST Direct Interactive Items on Card */}
                  {tType === 'CHECKLIST' && (
                    <div
                      className="p-2.5 rounded-xl bg-emerald-50/50 border border-emerald-200/80 space-y-2"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {checklist.length > 0 ? (
                        <>
                          <div className="flex items-center justify-between gap-2 text-[10px] font-bold text-emerald-900">
                            <span>
                              {L(`진행률 ${doneCount}/${checklist.length}`, `進捗 ${doneCount}/${checklist.length}`, `Progress ${doneCount}/${checklist.length}`)}
                            </span>
                            <span>{Math.round((doneCount / checklist.length) * 100)}%</span>
                          </div>
                          <div className="w-full h-1.5 rounded-full bg-emerald-100 overflow-hidden">
                            <div
                              className="w-full h-full bg-emerald-600 rounded-full origin-left transition-transform duration-200"
                              style={{ transform: `scaleX(${doneCount / Math.max(1, checklist.length)})` }}
                            />
                          </div>
                          <div className="space-y-1">
                            {visibleChecklist.map((ci) => {
                              const itemText = translator.getText(tKey, `ci_${ci.id}`, ci.content);
                              return (
                                <button
                                  key={ci.id}
                                  type="button"
                                  onClick={(e) => void handleCardToggleCheckItem(e, t, ci)}
                                  className="w-full flex items-start gap-2 px-2 py-1 rounded-lg hover:bg-white/80 text-left transition group"
                                >
                                  <span
                                    className={`mt-0.5 w-4 h-4 rounded border flex items-center justify-center shrink-0 transition ${
                                      ci.is_done
                                        ? 'bg-emerald-600 border-emerald-700 text-white'
                                        : 'bg-white border-emerald-400 group-hover:border-emerald-600'
                                    }`}
                                  >
                                    {ci.is_done && <Check className="w-3 h-3" />}
                                  </span>
                                  <span
                                    className={`text-xs flex-1 min-w-0 break-words leading-snug ${
                                      ci.is_done ? 'line-through text-charcoal-400' : 'text-charcoal-800'
                                    }`}
                                  >
                                    {itemText}
                                  </span>
                                  {ci.assignee_name && (
                                    <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded-full bg-sky-50 text-sky-800 border border-sky-200 text-[10px] font-bold shrink-0">
                                      <User className="w-2.5 h-2.5" />
                                      {ci.assignee_name}
                                    </span>
                                  )}
                                </button>
                              );
                            })}
                          </div>
                          {hiddenCheckCount > 0 && (
                            <button
                              type="button"
                              onClick={() => {
                                setDetailInitialEditMode(false);
                                setDetailThoughtSpaceId(t.space_id);
                                setDetailThoughtId(t.id);
                              }}
                              className="text-[11px] font-bold text-emerald-800 hover:underline pl-2"
                            >
                              {L(`+${hiddenCheckCount}개 항목 더 보기`, `+他${hiddenCheckCount}件を見る`, `+${hiddenCheckCount} more items`)}
                            </button>
                          )}
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={(e) => void handleCardToggleSingleComplete(e, t)}
                          className={`w-full py-2 px-3 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
                            isArchived || t.is_completed
                              ? 'bg-emerald-700 text-white border-emerald-800 hover:bg-emerald-800'
                              : 'bg-white text-emerald-900 border-emerald-300 hover:bg-emerald-100/70'
                          }`}
                        >
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>
                            {isArchived || t.is_completed
                              ? L('완료됨 (클릭해 복원)', '完了済（クリックで復元）', 'Completed (click to restore)')
                              : L('완료 처리 (보관함 이동)', '完了にする（アーカイブ移動）', 'Mark Done (Archive)')}
                          </span>
                        </button>
                      )}
                    </div>
                  )}

                  {/* Attachments Preview */}
                  {t.attachments && t.attachments.length > 0 && (
                    <AttachmentGallery attachments={t.attachments} compact />
                  )}

                  {/* Tags */}
                  {t.tags.length > 0 && (
                    <div className="flex flex-wrap gap-1">
                      {t.tags.map((tag) => (
                        <span
                          key={tag}
                          className="px-2 py-0.5 rounded-full bg-ivory-100 text-forest-800 text-[10px] font-bold"
                        >
                          #{tag}
                        </span>
                      ))}
                    </div>
                  )}

                  {/* Linked Calendar Dates & Linked Mindmap Projects */}
                  {(t.linked_events.length > 0 || (t.mindmap_links && t.mindmap_links.length > 0)) && (
                    <div className="flex flex-wrap gap-1.5 pt-1">
                      {t.linked_events.map((ev) => {
                        const isProposed = ev.event_status === 'PROPOSED';
                        const okCnt = ev.votes.filter((v) => v.vote === 'AVAILABLE').length;
                        return (
                          <button
                            key={ev.id}
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onJumpToCalendarEvent(ev.id, ev.start_date, ev.space_id);
                            }}
                            className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                              isProposed
                                ? 'bg-amber-50 hover:bg-amber-100 text-amber-950 border-dashed border-amber-400'
                                : 'bg-emerald-50 hover:bg-emerald-100 text-emerald-950 border-emerald-300'
                            }`}
                          >
                            {isProposed ? (
                              <Calendar className="w-3 h-3 text-amber-700 shrink-0" />
                            ) : (
                              <CheckCircle2 className="w-3 h-3 text-emerald-700 shrink-0" />
                            )}
                            <span>{formatShortDate(ev.start_date)}</span>
                            <span>
                              {isProposed
                                ? L(`제안 · 👍${okCnt}`, `提案 · 👍${okCnt}`, `Prop · 👍${okCnt}`)
                                : L('확정됨', '確定', 'Confirmed')}
                            </span>
                          </button>
                        );
                      })}
                      {(t.mindmap_links || []).map((ml) => (
                        <button
                          key={`${ml.entity_type}-${ml.entity_id}`}
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            if (ml.project_id) onJumpToMindmapProject(ml.project_id);
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold border bg-indigo-50 hover:bg-indigo-100 text-indigo-950 border-indigo-200 transition max-w-full"
                        >
                          <BookMarked className="w-3 h-3 text-indigo-700 shrink-0" />
                          <span className="truncate max-w-[140px]">
                            {ml.project_title || ml.title}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>

                {/* Bottom Type-Specific Interaction & Organic Bridge Actions */}
                <div className="space-y-2.5 pt-2 border-t border-ivory-200">
                  {tType === 'NOTE' && (
                    <div className="space-y-1.5">
                      <button
                        type="button"
                        onClick={(e) => void handleCardAck(e, t)}
                        className={`w-full py-1.5 px-2.5 rounded-xl text-xs font-bold border transition flex items-center justify-center gap-1.5 ${
                          ackedByMe
                            ? 'bg-forest-800 text-white border-forest-900 shadow-2xs'
                            : 'bg-ivory-50 text-charcoal-700 border-ivory-300 hover:bg-forest-50 hover:border-forest-300'
                        }`}
                      >
                        <Eye className="w-3.5 h-3.5 shrink-0" />
                        <span>
                          {ackedByMe
                            ? L('확인했어요 ✓', '確認しました ✓', 'Acknowledged ✓')
                            : L('확인했어요', '確認しました', 'Acknowledge')}
                        </span>
                        {acks.length > 0 && (
                          <span
                            className={`px-1.5 py-0.2 rounded-full text-[10px] ${
                              ackedByMe ? 'bg-forest-700 text-forest-100' : 'bg-ivory-200 text-charcoal-700'
                            }`}
                          >
                            {acks.length}
                          </span>
                        )}
                      </button>
                      {acks.length > 0 && (
                        <div className="text-[10px] text-charcoal-500 truncate">
                          👀 {L('확인:', '確認:', 'Seen by:')} {acks.map((a) => a.user_name).join(', ')}
                        </div>
                      )}
                    </div>
                  )}

                  {(tType === 'IDEA' || tType === 'SCHEDULE') && (
                    <>
                      <div className="grid grid-cols-3 gap-1.5">
                        <button
                          type="button"
                          onClick={(e) => void handleCardReact(e, t, 'GOOD')}
                          className={`py-1.5 px-1.5 rounded-lg text-[11px] font-bold border transition text-center ${
                            myStance === 'GOOD'
                              ? 'bg-emerald-700 text-white border-emerald-800'
                              : 'bg-ivory-50 text-charcoal-700 border-ivory-200 hover:bg-emerald-50 hover:border-emerald-300'
                          }`}
                        >
                          👍 {L('좋다', 'いい', 'Good')} {good.length > 0 ? good.length : ''}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => void handleCardReact(e, t, 'THINK')}
                          className={`py-1.5 px-1.5 rounded-lg text-[11px] font-bold border transition text-center ${
                            myStance === 'THINK'
                              ? 'bg-amber-600 text-white border-amber-700'
                              : 'bg-ivory-50 text-charcoal-700 border-ivory-200 hover:bg-amber-50 hover:border-amber-300'
                          }`}
                        >
                          🤔 {L('고민', '検討', 'Think')} {think.length > 0 ? think.length : ''}
                        </button>
                        <button
                          type="button"
                          onClick={(e) => void handleCardReact(e, t, 'BAD')}
                          className={`py-1.5 px-1.5 rounded-lg text-[11px] font-bold border transition text-center ${
                            myStance === 'BAD'
                              ? 'bg-rose-700 text-white border-rose-800'
                              : 'bg-ivory-50 text-charcoal-700 border-ivory-200 hover:bg-rose-50 hover:border-rose-300'
                          }`}
                        >
                          👎 {L('별로', '微妙', 'No')} {bad.length > 0 ? bad.length : ''}
                        </button>
                      </div>

                      {t.reactions.length > 0 && (
                        <div className="text-[10px] text-charcoal-500 flex flex-wrap gap-x-2 gap-y-0.5">
                          {good.length > 0 && <span>👍 {good.map((r) => r.user_name).join(', ')}</span>}
                          {think.length > 0 && <span>🤔 {think.map((r) => r.user_name).join(', ')}</span>}
                          {bad.length > 0 && <span>👎 {bad.map((r) => r.user_name).join(', ')}</span>}
                        </div>
                      )}
                    </>
                  )}

                  {/* Bridge Actions */}
                  <div
                    data-tour={cardIndex === 0 ? 'thoughts-bridge-actions' : undefined}
                    className="flex flex-wrap items-center justify-between gap-1.5 pt-1"
                  >
                    <div className="flex items-center gap-1.5">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setProposingThought(t);
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-amber-100 hover:bg-amber-200 text-amber-950 text-[11px] font-bold transition"
                      >
                        <CalendarPlus className="w-3.5 h-3.5 text-amber-800" />
                        <span>{L('날짜 제안', '日程提案', 'Propose Date')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setSendingToMindmapThought(t);
                        }}
                        className="inline-flex items-center gap-1 px-2 py-1.5 rounded-xl bg-indigo-50 hover:bg-indigo-100 text-indigo-900 border border-indigo-200 text-[11px] font-bold transition"
                        title={L('프로젝트 마인드맵으로 보내기', 'マインドマップへ送る', 'Send to Mindmap')}
                      >
                        <BookMarked className="w-3.5 h-3.5 text-indigo-700" />
                        <span>{L('마인드맵', 'マップへ', 'Mindmap')}</span>
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        setDetailInitialEditMode(false);
                        setDetailThoughtSpaceId(t.space_id);
                        setDetailThoughtId(t.id);
                      }}
                      className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-xl bg-ivory-100 hover:bg-ivory-200 text-charcoal-800 text-[11px] font-bold transition"
                    >
                      <MessageSquare className="w-3.5 h-3.5 text-forest-700" />
                      <span>{L(`의견·제안 ${t.comment_count}`, `意見・提案 ${t.comment_count}`, `Thread ${t.comment_count}`)}</span>
                      {t.open_proposal_count > 0 && (
                        <span className="inline-flex items-center gap-0.5 px-1.5 py-0.2 rounded-full bg-violet-700 text-white text-[9px]">
                          <Sparkles className="w-2.5 h-2.5" />
                          {t.open_proposal_count}
                        </span>
                      )}
                    </button>
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      {/* Per-Thought Push Notification Preferences Modal */}
      <ThoughtNotificationPrefsModal
        isOpen={Boolean(notifPrefsThought)}
        onClose={() => setNotifPrefsThought(null)}
        thought={notifPrefsThought}
        onUpdated={handleNotificationPrefsUpdated}
      />

      {/* Propose Date -> Calendar Modal */}
      {proposingThoughtSpace && (
        <ProposeDateModal
          isOpen={Boolean(proposingThought)}
          onClose={() => setProposingThought(null)}
          space={proposingThoughtSpace}
          thought={proposingThought}
          onProposed={(ev) => {
            void loadThoughts();
            onSpacesNeedRefresh();
            showToast(
              ev.is_todo
                ? L(`${ev.start_date} 할 일 일정으로 등록했습니다!`, `${ev.start_date} にToDo予定として登録しました！`, `Added as Todo event on ${ev.start_date}!`)
                : ev.event_status === 'CONFIRMED'
                  ? L(`${ev.start_date} 정식 일정으로 등록했습니다!`, `${ev.start_date} に確定予定として登録しました！`, `Confirmed on ${ev.start_date}!`)
                  : L(`${ev.start_date} 날짜 제안을 캘린더에 올렸습니다!`, `${ev.start_date} の日程提案をカレンダーに追加しました！`, `Proposed ${ev.start_date} on Calendar!`)
            );
          }}
        />
      )}

      {/* Send Thought -> Project Mindmap Modal */}
      {sendingThoughtSpace && (
        <SendToMindmapModal
          isOpen={Boolean(sendingToMindmapThought)}
          onClose={() => setSendingToMindmapThought(null)}
          space={sendingThoughtSpace}
          thought={sendingToMindmapThought}
          onSent={(res) => {
            void loadThoughts();
            onSpacesNeedRefresh();
            showToast(
              res.mode === 'NEW_PROJECT'
                ? L('새 마인드맵 프로젝트로 연결되었습니다! (실시간 양방향 동기화)', '新規マインドマッププロジェクトに連携しました！', 'Linked to new Mindmap project (live sync)!')
                : L('기존 마인드맵 프로젝트에 연결되었습니다! (실시간 양방향 동기화)', '既存マインドマップに連携しました！', 'Linked to Mindmap project (live sync)!')
            );
          }}
        />
      )}

      {/* Thought Detail Modal */}
      <ThoughtDetailModal
        isOpen={Boolean(detailThoughtId && resolvedDetailThoughtSpace)}
        onClose={() => {
          setDetailThoughtId(null);
          setDetailThoughtSpaceId(null);
          setDetailInitialEditMode(false);
        }}
        space={resolvedDetailThoughtSpace}
        showSpaceBadge={isAllSpaces}
        thoughtId={detailThoughtId}
        initialEditMode={detailInitialEditMode}
        realtimeTick={realtimeTick}
        onOpenProposeDate={(th) => {
          setDetailThoughtId(null);
          setProposingThought(th);
        }}
        onOpenSendToMindmap={(th) => {
          setDetailThoughtId(null);
          setSendingToMindmapThought(th);
        }}
        onJumpToCalendarEvent={onJumpToCalendarEvent}
        onJumpToMindmapProject={onJumpToMindmapProject}
        onAutoArchived={(spaceId, thoughtId, itemId) => {
          triggerAutoArchiveUndoToast(spaceId, thoughtId, { itemId });
        }}
        onMutated={() => {
          void loadThoughts();
          onSpacesNeedRefresh();
        }}
      />
    </div>
  );
};
