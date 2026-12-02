import React, { useEffect, useState } from 'react';
import {
  AlertCircle,
  Bell,
  Cake,
  CalendarDays,
  CheckCheck,
  Lightbulb,
  MessageSquare,
  Sparkles,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { CollabSpace, SpaceActivity } from '../../types/spaces';
import { formatJstTime, getJstDateKey } from '../../utils/dateTime';
import { Modal } from '../common/Modal';
import { SpaceOriginBadge } from './SpaceOriginBadge';

interface ActivityFeedModalProps {
  isOpen: boolean;
  onClose: () => void;
  space: CollabSpace | null;
  spaces?: CollabSpace[];
  isAllSpaces?: boolean;
  onJumpToEvent: (eventId: number, startDate?: string, spaceId?: number) => void;
  onJumpToThought: (thoughtId: number, spaceId?: number) => void;
  onMarkedRead: () => void;
}

export const ActivityFeedModal: React.FC<ActivityFeedModalProps> = ({
  isOpen,
  onClose,
  space,
  spaces = [],
  isAllSpaces = false,
  onJumpToEvent,
  onJumpToThought,
  onMarkedRead,
}) => {
  const { L } = useLanguage();
  const [activities, setActivities] = useState<SpaceActivity[]>([]);
  const [loading, setLoading] = useState(false);

  const spacesById = React.useMemo(() => new Map(spaces.map((s) => [s.id, s])), [spaces]);

  useEffect(() => {
    if (!isOpen) return;
    if (!isAllSpaces && !space) return;
    let active = true;
    const load = async () => {
      setLoading(true);
      try {
        const endpoint = isAllSpaces ? '/spaces/all/activities' : `/spaces/${space!.id}/activities`;
        const readEndpoint = isAllSpaces ? '/spaces/all/activities/read' : `/spaces/${space!.id}/activities/read`;
        const res = await api.get<{ activities: SpaceActivity[] }>(endpoint);
        if (active) setActivities(res.activities || []);
        await api.post(readEndpoint);
        onMarkedRead();
      } catch {
        // ignore
      } finally {
        if (active) setLoading(false);
      }
    };
    void load();
    return () => {
      active = false;
    };
  }, [isOpen, isAllSpaces, space?.id]);

  const renderIcon = (act: SpaceActivity) => {
    if (act.activity_type.startsWith('ANNIVERSARY_')) return <Cake className="w-4 h-4 text-rose-600" />;
    if (act.activity_type === 'EVENT_COMMENT') return <MessageSquare className="w-4 h-4 text-sky-700" />;
    if (act.activity_type === 'EVENT_PROPOSED' || act.activity_type === 'EVENT_CONFIRMED')
      return <Sparkles className="w-4 h-4 text-amber-700" />;
    if (act.target_type === 'EVENT') return <CalendarDays className="w-4 h-4 text-forest-700" />;
    if (act.target_type === 'THOUGHT') {
      if (act.meta?.isImportant) return <AlertCircle className="w-4 h-4 text-rose-600" />;
      return <Lightbulb className="w-4 h-4 text-amber-600" />;
    }
    return <Users className="w-4 h-4 text-charcoal-600" />;
  };

  const formatActivitySummary = (act: SpaceActivity) => {
    if (act.activity_type.startsWith('ANNIVERSARY_') && act.meta && typeof act.meta.title === 'string') {
      const actor = String(act.meta.actorName || act.actor_name || '');
      const title = act.meta.title;
      if (act.activity_type === 'ANNIVERSARY_CREATED') {
        return L(
          `${actor}님이 기념일 '${title}'을 등록했습니다.`,
          `${actor}さんが記念日「${title}」を登録しました。`,
          `${actor} added anniversary '${title}'.`
        );
      }
      if (act.activity_type === 'ANNIVERSARY_UPDATED') {
        return L(
          `${actor}님이 기념일 '${title}'을 수정했습니다.`,
          `${actor}さんが記念日「${title}」を更新しました。`,
          `${actor} updated anniversary '${title}'.`
        );
      }
      if (act.activity_type === 'ANNIVERSARY_DELETED') {
        return L(
          `${actor}님이 기념일 '${title}'을 삭제했습니다.`,
          `${actor}さんが記念日「${title}」を削除しました。`,
          `${actor} deleted anniversary '${title}'.`
        );
      }
    }
    if (act.activity_type === 'THOUGHT_CREATED' && act.meta && typeof act.meta.title === 'string') {
      const actor = String(act.meta.actorName || act.actor_name || '');
      const title = act.meta.title;
      if (act.meta.isImportant) {
        return L(
          `[중요 메모] ${actor}님이 중요 메모를 등록했습니다: "${title}"`,
          `[重要メモ] ${actor}さんが重要メモを投稿しました：「${title}」`,
          `[Important] ${actor} posted an important note: "${title}"`
        );
      }
      const tType = String(act.meta.thoughtType || '');
      if (tType === 'NOTE') {
        return L(
          `${actor}님이 새 메모·자료를 등록했습니다: "${title}"`,
          `${actor}さんが新しいメモ・資料を投稿しました：「${title}」`,
          `${actor} posted a new note: "${title}"`
        );
      }
      if (tType === 'CHECKLIST') {
        return L(
          `${actor}님이 새 체크리스트를 등록했습니다: "${title}"`,
          `${actor}さんが新しいチェックリストを投稿しました：「${title}」`,
          `${actor} posted a new checklist: "${title}"`
        );
      }
      if (tType === 'SCHEDULE') {
        return L(
          `${actor}님이 새 일정 조율 메모를 등록했습니다: "${title}"`,
          `${actor}さんが新しい日程調整メモを投稿しました：「${title}」`,
          `${actor} posted a new schedule note: "${title}"`
        );
      }
      return L(
        `${actor}님이 새 생각을 등록했습니다: "${title}"`,
        `${actor}さんが新しいメモを投稿しました：「${title}」`,
        `${actor} dropped a new thought: "${title}"`
      );
    }
    if (act.activity_type === 'THOUGHT_RESOLVED' && act.meta && typeof act.meta.title === 'string') {
      const actor = String(act.meta.actorName || act.actor_name || '');
      const title = act.meta.title;
      const conclusion = typeof act.meta.conclusion === 'string' ? act.meta.conclusion : '';
      if (conclusion) {
        return L(
          `${actor}님이 '${title}'을(를) 정리 완료했습니다: "${conclusion}"`,
          `${actor}さんが「${title}」を整理完了しました：「${conclusion}」`,
          `${actor} resolved '${title}': "${conclusion}"`
        );
      }
      return L(
        `${actor}님이 '${title}'을(를) 정리 완료했습니다.`,
        `${actor}さんが「${title}」を整理完了しました。`,
        `${actor} marked '${title}' as resolved.`
      );
    }
    if (act.activity_type === 'THOUGHT_CHECKLIST_COMPLETED' && act.meta && typeof act.meta.title === 'string') {
      const actor = String(act.meta.actorName || act.actor_name || '');
      const title = act.meta.title;
      const totalCount = Number(act.meta.totalCount || 0);
      if (totalCount > 0) {
        return L(
          `${actor}님이 '${title}' 체크리스트(${totalCount}/${totalCount})를 모두 완료해 보관함으로 이동했습니다.`,
          `${actor}さんが「${title}」(${totalCount}/${totalCount})をすべて完了し、アーカイブへ移動しました。`,
          `${actor} completed all items (${totalCount}/${totalCount}) in '${title}' and archived it.`
        );
      }
      return L(
        `${actor}님이 '${title}' 할 일을 완료해 보관함으로 이동했습니다.`,
        `${actor}さんが「${title}」を完了し、アーカイブへ移動しました。`,
        `${actor} completed '${title}' and archived it.`
      );
    }
    return act.summary;
  };

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="2xl"
      title={
        <div className="flex items-center gap-2">
          <Bell className="w-4 h-4 text-forest-700" />
          <span>
            {isAllSpaces ? L('전체 스페이스', 'すべてのスペース', 'All Spaces') : space?.name} ·{' '}
            {L('새 소식 (활동 피드)', '新着フィード', 'Activity Feed')}
          </span>
        </div>
      }
    >
      <div className="space-y-3">
        <div className="flex items-center justify-between text-[11px] text-charcoal-500">
          <span>
            {L(
              '스페이스의 일정 변경·채팅·생각·날짜 제안 이력을 최신순으로 확인합니다.',
              'スペースの予定変更・チャット・メモ・日程提案の履歴を表示します。',
              'Recent events, chats, thoughts, and date proposals in this space.'
            )}
          </span>
          <span className="inline-flex items-center gap-1 text-emerald-700 font-bold shrink-0">
            <CheckCheck className="w-3.5 h-3.5" />
            {L('읽음 처리됨', '既読', 'Read')}
          </span>
        </div>

        {loading ? (
          <div className="py-10 text-center text-xs text-charcoal-500">
            {L('불러오는 중...', '読み込み中...', 'Loading...')}
          </div>
        ) : activities.length === 0 ? (
          <div className="py-12 text-center text-xs text-charcoal-400">
            {L('아직 기록된 활동이 없습니다.', 'まだアクティビティはありません。', 'No activity yet.')}
          </div>
        ) : (
          <div className="divide-y divide-ivory-200 border border-ivory-200 rounded-xl overflow-hidden bg-white">
            {activities.map((act) => {
              const clickable = (act.target_type === 'EVENT' || act.target_type === 'THOUGHT') && act.target_id;
              return (
                <button
                  key={act.id}
                  type="button"
                  disabled={!clickable}
                  onClick={() => {
                    if (!act.target_id) return;
                    if (act.target_type === 'EVENT') {
                      onJumpToEvent(
                        act.target_id,
                        typeof act.meta?.startDate === 'string' ? act.meta.startDate : undefined,
                        act.space_id
                      );
                      onClose();
                    } else if (act.target_type === 'THOUGHT') {
                      onJumpToThought(act.target_id, act.space_id);
                      onClose();
                    }
                  }}
                  className={`w-full flex items-start gap-3 px-3.5 py-3 text-left transition ${
                    act.is_unread ? 'bg-amber-50/60' : 'bg-white'
                  } ${clickable ? 'hover:bg-ivory-50 cursor-pointer' : 'cursor-default'}`}
                >
                  <div className="w-8 h-8 rounded-full bg-ivory-100 border border-ivory-200 flex items-center justify-center shrink-0 mt-0.5">
                    {renderIcon(act)}
                  </div>
                  <div className="min-w-0 flex-1">
                    {isAllSpaces && (
                      <div className="mb-1">
                        <SpaceOriginBadge space={spacesById.get(act.space_id)} />
                      </div>
                    )}
                    <div className="text-xs text-charcoal-900 font-medium leading-snug break-words">
                      {act.is_unread && (
                        <span className="inline-block w-1.5 h-1.5 rounded-full bg-rose-600 mr-1.5 align-middle" />
                      )}
                      {formatActivitySummary(act)}
                    </div>
                    <div className="text-[10px] text-charcoal-400 mt-1">
                      {getJstDateKey(act.created_at)} {formatJstTime(act.created_at)}
                    </div>
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </Modal>
  );
};
