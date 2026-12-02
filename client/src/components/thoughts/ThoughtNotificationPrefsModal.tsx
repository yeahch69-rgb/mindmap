import React, { useEffect, useState } from 'react';
import { Bell, BellOff, BellRing, Check, CheckCircle2, Lightbulb, UserCheck } from 'lucide-react';
import { api } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { SharedThought, ThoughtNotificationPrefs } from '../../types/spaces';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';

interface ThoughtNotificationPrefsModalProps {
  isOpen: boolean;
  onClose: () => void;
  thought: SharedThought | null;
  onUpdated: (thoughtId: number, prefs: ThoughtNotificationPrefs) => void;
}

const DEFAULT_PREFS: ThoughtNotificationPrefs = {
  notify_assigned: false,
  notify_all_done: false,
  notify_resolved: false,
  notify_all_changes: false,
};

export function hasAnyThoughtNotificationPref(prefs?: ThoughtNotificationPrefs | null): boolean {
  if (!prefs) return false;
  return Boolean(
    prefs.notify_assigned || prefs.notify_all_done || prefs.notify_resolved || prefs.notify_all_changes
  );
}

export const ThoughtNotificationPrefsModal: React.FC<ThoughtNotificationPrefsModalProps> = ({
  isOpen,
  onClose,
  thought,
  onUpdated,
}) => {
  const { L } = useLanguage();
  const [prefs, setPrefs] = useState<ThoughtNotificationPrefs>(DEFAULT_PREFS);
  const [saving, setSaving] = useState(false);
  const [savedFlag, setSavedFlag] = useState(false);

  useEffect(() => {
    if (!isOpen || !thought) return;
    setPrefs(thought.my_notification_prefs || DEFAULT_PREFS);
    setSavedFlag(false);
  }, [isOpen, thought?.id, thought?.my_notification_prefs]);

  const persistPrefs = async (next: ThoughtNotificationPrefs) => {
    if (!thought) return;
    setPrefs(next);
    setSaving(true);
    setSavedFlag(false);
    try {
      const res = await api.put<{ notification_prefs: ThoughtNotificationPrefs }>(
        `/spaces/${thought.space_id}/thoughts/${thought.id}/notification-prefs`,
        next
      );
      const confirmed = res.notification_prefs || next;
      setPrefs(confirmed);
      onUpdated(thought.id, confirmed);
      setSavedFlag(true);
    } catch {
      setPrefs(thought.my_notification_prefs || DEFAULT_PREFS);
    } finally {
      setSaving(false);
    }
  };

  const toggleKey = (key: keyof ThoughtNotificationPrefs) => {
    const next: ThoughtNotificationPrefs = {
      ...prefs,
      [key]: !prefs[key],
    };
    void persistPrefs(next);
  };

  const turnAllOff = () => {
    void persistPrefs({ ...DEFAULT_PREFS });
  };

  const anyOn = hasAnyThoughtNotificationPref(prefs);
  const labelTitle =
    thought?.title ||
    (thought?.content ? (thought.content.length > 42 ? `${thought.content.slice(0, 41)}…` : thought.content) : '') ||
    L('공유 메모', '共有メモ', 'Shared Memo');

  const options: Array<{
    key: keyof ThoughtNotificationPrefs;
    icon: React.ReactNode;
    title: string;
    desc: string;
    includedInAll?: boolean;
  }> = [
    {
      key: 'notify_assigned',
      icon: <UserCheck className="w-4 h-4 text-sky-700 shrink-0" />,
      title: L('담당자 배정 시', '担当者が割り当てられた時', 'When an assignee is set'),
      desc: L(
        '체크리스트 항목에 담당자가 지정되거나 변경될 때 푸시 알림을 받습니다.',
        'チェックリスト項目に担当者が指定・変更された時にプッシュ通知を受け取ります。',
        'Receive push when a checklist item is assigned to a member.'
      ),
      includedInAll: true,
    },
    {
      key: 'notify_all_done',
      icon: <CheckCircle2 className="w-4 h-4 text-emerald-700 shrink-0" />,
      title: L('체크리스트 전체 완료 시', 'チェックリストがすべて完了した時', 'When checklist is all done'),
      desc: L(
        '체크리스트의 모든 항목이 완료되어 보관함으로 이동할 때 푸시 알림을 받습니다.',
        'すべてのチェック項目が完了しアーカイブへ移動した時にプッシュ通知を受け取ります。',
        'Receive push when all checklist items are completed and archived.'
      ),
      includedInAll: true,
    },
    {
      key: 'notify_resolved',
      icon: <Lightbulb className="w-4 h-4 text-amber-600 shrink-0" />,
      title: L('결론·정리됨 시', '結論・整理済になった時', 'When resolved / concluded'),
      desc: L(
        '생각·토론이 정리됨으로 전환되거나 한 줄 결론이 기록될 때 푸시 알림을 받습니다.',
        'アイデア・議論が整理済になるか一言結論が記録された時にプッシュ通知を受け取ります。',
        'Receive push when a discussion is marked resolved or a conclusion is added.'
      ),
      includedInAll: true,
    },
    {
      key: 'notify_all_changes',
      icon: <BellRing className="w-4 h-4 text-violet-700 shrink-0" />,
      title: L('개별 체크 포함 모든 상태 변화', '個別チェックを含むすべての状態変化', 'All state changes (incl. every check)'),
      desc: L(
        '개별 체크항목 체크/해제, 확인했어요, 상태·유형 변경 및 위 이벤트를 모두 푸시로 받습니다.',
        '個別チェックのON/OFF、確認しました、状態・種類の変更および上記イベントをすべて通知します。',
        'Receive push for every item check/uncheck, acknowledgment, status/type change, and all events above.'
      ),
    },
  ];

  return (
    <Modal
      isOpen={isOpen && Boolean(thought)}
      onClose={onClose}
      size="md"
      title={
        <div className="flex items-center gap-2">
          {anyOn ? (
            <BellRing className="w-4 h-4 text-forest-700 shrink-0" />
          ) : (
            <Bell className="w-4 h-4 text-charcoal-500 shrink-0" />
          )}
          <span>{L('이 메모의 내 푸시 알림 설정', 'このメモの個人プッシュ通知設定', 'My Push Alerts for This Memo')}</span>
        </div>
      }
    >
      <div className="space-y-3.5">
        <div className="p-3 rounded-xl bg-ivory-50 border border-ivory-200 space-y-1">
          <div className="text-xs font-bold text-charcoal-900 truncate">{labelTitle}</div>
          <p className="text-[11px] text-charcoal-600 leading-relaxed">
            {L(
              '기본적으로는 기존 푸시(새 메모·댓글·일정 제안/확정)만 유지됩니다. 이 메모에서만 추가로 받고 싶은 알림을 개인별로 자유롭게 ON/OFF 할 수 있습니다.',
              '標準では既存のプッシュ（新規メモ・コメント・日程提案/確定）のみ通知されます。このメモで追加受信したい通知を個人別にON/OFFできます。',
              'By default, only existing pushes (new memo, comments, date proposals/confirmations) are sent. Customize extra alerts for this memo just for you.'
            )}
          </p>
        </div>

        <div className="space-y-2">
          {options.map((opt) => {
            const checked = prefs[opt.key];
            const coveredByAll = Boolean(opt.includedInAll && prefs.notify_all_changes && !checked);
            return (
              <button
                key={opt.key}
                type="button"
                disabled={saving}
                onClick={() => toggleKey(opt.key)}
                className={`w-full p-3 rounded-xl border text-left transition flex items-start justify-between gap-3 ${
                  checked
                    ? 'bg-forest-50/70 border-forest-300 shadow-2xs'
                    : coveredByAll
                      ? 'bg-violet-50/40 border-violet-200'
                      : 'bg-white border-ivory-200 hover:bg-ivory-50'
                }`}
              >
                <div className="flex items-start gap-2.5 min-w-0">
                  <div className="mt-0.5">{opt.icon}</div>
                  <div className="min-w-0 space-y-0.5">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span className="text-xs font-bold text-charcoal-900">{opt.title}</span>
                      {coveredByAll && (
                        <span className="px-1.5 py-0.5 rounded-full bg-violet-100 text-violet-800 text-[10px] font-bold">
                          {L('전체 변화에 포함됨', 'すべてに含む', 'Included in All')}
                        </span>
                      )}
                    </div>
                    <p className="text-[11px] text-charcoal-500 leading-snug">{opt.desc}</p>
                  </div>
                </div>
                <span
                  className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition mt-0.5 ${
                    checked ? 'bg-forest-700' : 'bg-ivory-300'
                  }`}
                >
                  <span
                    className={`inline-block h-3.5 w-3.5 transform rounded-full bg-white shadow-xs transition ${
                      checked ? 'translate-x-4.5' : 'translate-x-0.5'
                    }`}
                  />
                </span>
              </button>
            );
          })}
        </div>

        <div className="flex items-center justify-between gap-2 pt-2 border-t border-ivory-200">
          <div className="flex items-center gap-2">
            {anyOn && (
              <button
                type="button"
                disabled={saving}
                onClick={turnAllOff}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg text-[11px] font-bold text-charcoal-600 hover:bg-ivory-100 border border-ivory-300 transition"
              >
                <BellOff className="w-3.5 h-3.5" />
                {L('추가 알림 모두 끄기', '追加通知をすべてOFF', 'Turn All Off')}
              </button>
            )}
            {savedFlag && !saving && (
              <span className="inline-flex items-center gap-1 text-[11px] font-bold text-emerald-700">
                <Check className="w-3.5 h-3.5" />
                {L('저장됨', '保存済', 'Saved')}
              </span>
            )}
          </div>
          <Button type="button" size="sm" onClick={onClose}>
            {L('닫기', '閉じる', 'Close')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
