import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  ArrowDown,
  ArrowUp,
  Bell,
  Calendar,
  Check,
  Clock,
  Edit2,
  ExternalLink,
  Link2,
  ListChecks,
  MapPin,
  Plus,
  Trash2,
  X,
} from 'lucide-react';
import { api } from '../../api/client';
import { useLanguage } from '../../context/LanguageContext';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import {
  CalendarEventItem,
  CalendarSubEventItem,
  SharedEventReminder,
} from '../../types/spaces';
import { addDaysYmd, diffDaysYmd, formatShortDate } from '../../utils/calendarUtils';
import {
  attachSharedFilesToEntity,
  deleteDraftSharedAttachment,
  detachSharedAttachmentFromEntity,
  type SharedAttachment,
} from '../../utils/sharedAttachments';
import { Button } from '../common/Button';
import { Modal } from '../common/Modal';
import { TranslateButton } from '../common/TranslateButton';
import { AttachmentGallery, AttachmentPicker } from '../common/SharedAttachmentUI';
import {
  EventReminderPicker,
  formatSharedReminderLabel,
  getRecurrenceShortLabel,
  getSharedReminderKey,
} from './EventReminderPicker';

interface EventSubEventsSectionProps {
  spaceId: number;
  event: CalendarEventItem;
  autoOpenAdd?: boolean;
  onConsumedAutoOpenAdd?: () => void;
  onSubEventsChanged: (nextSubEvents: CalendarSubEventItem[]) => void;
}

const MAX_INLINE_DAY_TABS = 31;

function sortSubEventsCanonical(list: CalendarSubEventItem[]): CalendarSubEventItem[] {
  return [...list].sort((a, b) => {
    if (a.sub_date !== b.sub_date) return a.sub_date.localeCompare(b.sub_date);
    const aUntimed = !a.start_time || !a.start_time.trim();
    const bUntimed = !b.start_time || !b.start_time.trim();
    if (aUntimed !== bUntimed) return aUntimed ? 1 : -1;
    if (!aUntimed && !bUntimed && a.start_time !== b.start_time) {
      return (a.start_time || '').localeCompare(b.start_time || '');
    }
    if (a.sort_order !== b.sort_order) return a.sort_order - b.sort_order;
    return a.id - b.id;
  });
}

export const EventSubEventsSection: React.FC<EventSubEventsSectionProps> = ({
  spaceId,
  event,
  autoOpenAdd = false,
  onConsumedAutoOpenAdd,
  onSubEventsChanged,
}) => {
  const { L } = useLanguage();
  const translator = useContentTranslation();

  const subEvents = useMemo(
    () => sortSubEventsCanonical(event.sub_events || []),
    [event.sub_events]
  );

  // Filter: 'ALL' | 'OUT_OF_RANGE' | YYYY-MM-DD
  const [activeFilter, setActiveFilter] = useState<string>('ALL');

  // Inline Add / Edit Form state
  const [formOpen, setFormOpen] = useState(false);
  const [editingSub, setEditingSub] = useState<CalendarSubEventItem | null>(null);
  const [subDate, setSubDate] = useState(event.start_date);
  const [isUntimed, setIsUntimed] = useState(false);
  const [startTime, setStartTime] = useState('09:00');
  const [endTime, setEndTime] = useState('');
  const [title, setTitle] = useState('');
  const [location, setLocation] = useState('');
  const [url, setUrl] = useState('');
  const [memo, setMemo] = useState('');
  const [reminders, setReminders] = useState<SharedEventReminder[]>([]);
  const [attachments, setAttachments] = useState<SharedAttachment[]>([]);
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');
  const [togglingId, setTogglingId] = useState<number | null>(null);
  const [reorderingId, setReorderingId] = useState<number | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<CalendarSubEventItem | null>(null);
  const [deleting, setDeleting] = useState(false);

  const sectionRef = useRef<HTMLDivElement | null>(null);
  const titleInputRef = useRef<HTMLInputElement | null>(null);

  const spanDays = useMemo(
    () => Math.max(0, diffDaysYmd(event.start_date, event.end_date)),
    [event.start_date, event.end_date]
  );

  const dayTabs = useMemo(() => {
    const tabs: Array<{ ymd: string; dayNumber: number; label: string }> = [];
    if (spanDays < MAX_INLINE_DAY_TABS) {
      for (let i = 0; i <= spanDays; i++) {
        const ymd = addDaysYmd(event.start_date, i);
        tabs.push({
          ymd,
          dayNumber: i + 1,
          label: `Day ${i + 1}`,
        });
      }
    } else {
      const dateSet = new Set<string>([event.start_date]);
      for (const s of subEvents) {
        if (s.sub_date >= event.start_date && s.sub_date <= event.end_date) {
          dateSet.add(s.sub_date);
        }
      }
      const sorted = Array.from(dateSet).sort();
      for (const ymd of sorted) {
        const dayNum = diffDaysYmd(event.start_date, ymd) + 1;
        tabs.push({ ymd, dayNumber: dayNum, label: `Day ${dayNum}` });
      }
    }
    return tabs;
  }, [event.start_date, event.end_date, spanDays, subEvents]);

  const isOutOfRange = (ymd: string) => ymd < event.start_date || ymd > event.end_date;

  const outOfRangeSubEvents = useMemo(
    () => subEvents.filter((s) => isOutOfRange(s.sub_date)),
    [subEvents, event.start_date, event.end_date]
  );

  const countByDate = useMemo(() => {
    const map = new Map<string, number>();
    for (const s of subEvents) {
      map.set(s.sub_date, (map.get(s.sub_date) || 0) + 1);
    }
    return map;
  }, [subEvents]);

  useEffect(() => {
    if (activeFilter === 'OUT_OF_RANGE' && outOfRangeSubEvents.length === 0) {
      setActiveFilter('ALL');
    }
  }, [activeFilter, outOfRangeSubEvents.length]);

  const openAddForm = (defaultDate?: string) => {
    setEditingSub(null);
    const chosenDate =
      defaultDate ||
      (activeFilter !== 'ALL' && activeFilter !== 'OUT_OF_RANGE' ? activeFilter : event.start_date);
    setSubDate(chosenDate);
    setIsUntimed(false);
    setStartTime('09:00');
    setEndTime('');
    setTitle('');
    setLocation('');
    setUrl('');
    setMemo('');
    setReminders([]);
    setAttachments([]);
    setFormError('');
    setFormOpen(true);
    window.setTimeout(() => {
      titleInputRef.current?.focus();
    }, 60);
  };

  const openEditForm = (sub: CalendarSubEventItem) => {
    setEditingSub(sub);
    setSubDate(sub.sub_date);
    const untimed = !sub.start_time;
    setIsUntimed(untimed);
    setStartTime(sub.start_time || '09:00');
    setEndTime(sub.end_time || '');
    setTitle(sub.title);
    setLocation(sub.location || '');
    setUrl(sub.url || '');
    setMemo(sub.memo || '');
    setReminders(sub.reminders || []);
    setAttachments(sub.attachments || []);
    setFormError('');
    setFormOpen(true);
    window.setTimeout(() => {
      sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
      titleInputRef.current?.focus();
    }, 60);
  };

  const closeForm = () => {
    setFormOpen(false);
    setEditingSub(null);
    setFormError('');
  };

  useEffect(() => {
    if (autoOpenAdd && event.id) {
      openAddForm(event.start_date);
      onConsumedAutoOpenAdd?.();
      window.setTimeout(() => {
        sectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      }, 100);
    }
  }, [autoOpenAdd, event.id]);

  const filteredSubEvents = useMemo(() => {
    if (activeFilter === 'ALL') return subEvents;
    if (activeFilter === 'OUT_OF_RANGE') return outOfRangeSubEvents;
    return subEvents.filter((s) => s.sub_date === activeFilter);
  }, [subEvents, outOfRangeSubEvents, activeFilter]);

  const groupedByDate = useMemo(() => {
    const groups: Array<{ date: string; items: CalendarSubEventItem[] }> = [];
    for (const item of filteredSubEvents) {
      const last = groups[groups.length - 1];
      if (last && last.date === item.sub_date) {
        last.items.push(item);
      } else {
        groups.push({ date: item.sub_date, items: [item] });
      }
    }
    return groups;
  }, [filteredSubEvents]);

  const slotPeersBySubId = useMemo(() => {
    const buckets = new Map<string, CalendarSubEventItem[]>();
    for (const s of subEvents) {
      const key = `${s.sub_date}|${s.start_time || ''}`;
      const arr = buckets.get(key) || [];
      arr.push(s);
      buckets.set(key, arr);
    }
    const map = new Map<number, { peers: CalendarSubEventItem[]; index: number }>();
    for (const peers of buckets.values()) {
      peers.forEach((p, idx) => {
        map.set(p.id, { peers, index: idx });
      });
    }
    return map;
  }, [subEvents]);

  const handleSaveSubEvent = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setFormError(L('소일정 제목을 입력해 주세요.', '詳細予定のタイトルを入力してください。', 'Please enter a sub-event title.'));
      return;
    }
    if (!/^\d{4}-\d{2}-\d{2}$/.test(subDate)) {
      setFormError(L('유효한 날짜를 선택해 주세요.', '有効な日付を選択してください。', 'Please choose a valid date.'));
      return;
    }
    setFormError('');
    try {
      setSaving(true);
      const payload = {
        sub_date: subDate,
        start_time: isUntimed ? null : startTime || null,
        end_time: isUntimed ? null : endTime || null,
        title: title.trim(),
        location: location.trim(),
        url: url.trim(),
        memo: memo.trim(),
        reminders,
        attachment_ids: attachments.map((a) => a.id),
      };

      if (editingSub) {
        const res = await api.patch<{ sub_events: CalendarSubEventItem[] }>(
          `/spaces/${spaceId}/events/${event.id}/sub-events/${editingSub.id}`,
          payload
        );
        onSubEventsChanged(res.sub_events || []);
      } else {
        const res = await api.post<{ sub_events: CalendarSubEventItem[] }>(
          `/spaces/${spaceId}/events/${event.id}/sub-events`,
          payload
        );
        onSubEventsChanged(res.sub_events || []);
      }
      closeForm();
    } catch (err: any) {
      setFormError(err?.message || L('소일정 저장에 실패했습니다.', '詳細予定の保存に失敗しました。', 'Failed to save sub-event.'));
    } finally {
      setSaving(false);
    }
  };

  const handleToggleDone = async (sub: CalendarSubEventItem) => {
    if (togglingId === sub.id) return;
    setTogglingId(sub.id);
    const optimistic = subEvents.map((s) => (s.id === sub.id ? { ...s, is_done: !s.is_done } : s));
    onSubEventsChanged(optimistic);
    try {
      const res = await api.patch<{ sub_events: CalendarSubEventItem[] }>(
        `/spaces/${spaceId}/events/${event.id}/sub-events/${sub.id}`,
        { is_done: !sub.is_done }
      );
      if (res.sub_events) {
        onSubEventsChanged(res.sub_events);
      }
    } catch {
      onSubEventsChanged(subEvents);
    } finally {
      setTogglingId(null);
    }
  };

  const handleConfirmDeleteSubEvent = async () => {
    if (!deleteTarget || deleting) return;
    const sub = deleteTarget;
    try {
      setDeleting(true);
      const res = await api.delete<{ sub_events: CalendarSubEventItem[] }>(
        `/spaces/${spaceId}/events/${event.id}/sub-events/${sub.id}`
      );
      onSubEventsChanged(res.sub_events || subEvents.filter((s) => s.id !== sub.id));
      if (editingSub?.id === sub.id) {
        closeForm();
      }
      setDeleteTarget(null);
    } finally {
      setDeleting(false);
    }
  };

  const handleMoveSlotOrder = async (sub: CalendarSubEventItem, direction: -1 | 1) => {
    const info = slotPeersBySubId.get(sub.id);
    if (!info || info.peers.length < 2) return;
    const targetIdx = info.index + direction;
    if (targetIdx < 0 || targetIdx >= info.peers.length) return;

    const nextPeers = [...info.peers];
    const [moved] = nextPeers.splice(info.index, 1);
    nextPeers.splice(targetIdx, 0, moved);

    const peerIdSet = new Set(nextPeers.map((p) => p.id));
    const dayItems = subEvents.filter((s) => s.sub_date === sub.sub_date);
    let inserted = false;
    const reorderedDayIds: number[] = [];
    for (const item of dayItems) {
      if (peerIdSet.has(item.id)) {
        if (!inserted) {
          reorderedDayIds.push(...nextPeers.map((p) => p.id));
          inserted = true;
        }
      } else {
        reorderedDayIds.push(item.id);
      }
    }

    setReorderingId(sub.id);
    try {
      const res = await api.post<{ sub_events: CalendarSubEventItem[] }>(
        `/spaces/${spaceId}/events/${event.id}/sub-events/reorder`,
        { ordered_ids: reorderedDayIds }
      );
      if (res.sub_events) {
        onSubEventsChanged(res.sub_events);
      }
    } finally {
      setReorderingId(null);
    }
  };

  const handleQuickAttachSub = async (sub: CalendarSubEventItem, uploaded: SharedAttachment[]) => {
    if (uploaded.length === 0) return;
    const updatedAtts = await attachSharedFilesToEntity(
      'EVENT_SUB_EVENT',
      sub.id,
      uploaded.map((a) => a.id)
    );
    onSubEventsChanged(
      subEvents.map((s) => (s.id === sub.id ? { ...s, attachments: updatedAtts } : s))
    );
  };

  const handleDetachSubAttachment = async (sub: CalendarSubEventItem, att: SharedAttachment) => {
    const remaining = await detachSharedAttachmentFromEntity('EVENT_SUB_EVENT', sub.id, att.id);
    onSubEventsChanged(
      subEvents.map((s) => (s.id === sub.id ? { ...s, attachments: remaining } : s))
    );
  };

  const doneCount = subEvents.filter((s) => s.is_done).length;
  const editPreviewId = editingSub ? `sub-ev-edit-preview-${editingSub.id}` : 'sub-ev-edit-preview-new';
  const canTranslateEditPreview = Boolean(
    editingSub && translator.shouldShowButton(title, location, memo)
  );
  const editPreviewTranslated = translator.isTranslated(editPreviewId);

  const getDayLabelForDate = (ymd: string): string => {
    if (isOutOfRange(ymd)) {
      return L('기간 외', '期間外', 'Out of range');
    }
    const dayNum = diffDaysYmd(event.start_date, ymd) + 1;
    return `Day ${dayNum}`;
  };

  return (
    <div ref={sectionRef} className="border border-ivory-300 rounded-xl overflow-hidden bg-white">
      {/* Section Header */}
      <div className="px-3.5 py-2.5 bg-ivory-50 border-b border-ivory-200 flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          <ListChecks className="w-4 h-4 text-forest-700 shrink-0" />
          <span className="text-xs font-bold text-charcoal-900">
            {L('세부 일정 타임라인', '詳細スケジュール', 'Sub-events Timeline')}
          </span>
          <span className="px-2 py-0.5 rounded-full bg-white border border-ivory-300 text-[11px] font-bold text-forest-800 tabular-nums">
            {doneCount}/{subEvents.length}
          </span>
        </div>

        <button
          type="button"
          onClick={() => (formOpen && !editingSub ? closeForm() : openAddForm())}
          className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-forest-800 hover:bg-forest-900 text-white text-[11px] font-bold transition shrink-0"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>{L('소일정 추가', '詳細予定を追加', 'Add Sub-event')}</span>
        </button>
      </div>

      {/* Day Filter Strip */}
      <div className="px-3 py-2 bg-ivory-50/50 border-b border-ivory-200 flex items-center gap-1.5 overflow-x-auto">
        <button
          type="button"
          onClick={() => setActiveFilter('ALL')}
          className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
            activeFilter === 'ALL'
              ? 'bg-forest-800 text-white border-forest-800'
              : 'bg-white text-charcoal-700 border-ivory-300 hover:bg-ivory-100'
          }`}
        >
          {L(`전체 (${subEvents.length})`, `すべて (${subEvents.length})`, `All (${subEvents.length})`)}
        </button>

        {dayTabs.map((tab) => {
          const cnt = countByDate.get(tab.ymd) || 0;
          const active = activeFilter === tab.ymd;
          return (
            <button
              key={tab.ymd}
              type="button"
              onClick={() => setActiveFilter(tab.ymd)}
              className={`shrink-0 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
                active
                  ? 'bg-forest-800 text-white border-forest-800'
                  : 'bg-white text-charcoal-700 border-ivory-300 hover:bg-ivory-100'
              }`}
            >
              {tab.label} ({formatShortDate(tab.ymd)}){cnt > 0 ? ` · ${cnt}` : ''}
            </button>
          );
        })}

        {outOfRangeSubEvents.length > 0 && (
          <button
            type="button"
            onClick={() => setActiveFilter('OUT_OF_RANGE')}
            className={`shrink-0 inline-flex items-center gap-1 px-2.5 py-1 rounded-full text-[11px] font-bold border transition ${
              activeFilter === 'OUT_OF_RANGE'
                ? 'bg-amber-600 text-white border-amber-700'
                : 'bg-amber-50 text-amber-900 border-amber-300 hover:bg-amber-100'
            }`}
          >
            <AlertTriangle className="w-3 h-3 shrink-0" />
            <span>
              {L(
                `기간 외 (${outOfRangeSubEvents.length})`,
                `期間外 (${outOfRangeSubEvents.length})`,
                `Out of range (${outOfRangeSubEvents.length})`
              )}
            </span>
          </button>
        )}
      </div>

      {/* Out-of-range preservation warning banner */}
      {outOfRangeSubEvents.length > 0 && (
        <div className="px-3.5 py-2 bg-amber-50/90 border-b border-amber-200 flex items-start gap-2 text-[11px] text-amber-900">
          <AlertTriangle className="w-3.5 h-3.5 text-amber-600 shrink-0 mt-0.5" />
          <span>
            {L(
              `부모 일정 기간(${event.start_date} ~ ${event.end_date})을 벗어난 소일정이 ${outOfRangeSubEvents.length}건 있습니다. 데이터는 삭제되지 않으며 날짜를 수정해 정리할 수 있습니다.`,
              `親予定の期間(${event.start_date}〜${event.end_date})外の詳細予定が${outOfRangeSubEvents.length}件あります。削除されず保持されているため、必要に応じて日付を変更してください。`,
              `${outOfRangeSubEvents.length} sub-event(s) fall outside the parent range (${event.start_date} – ${event.end_date}). They are preserved and can be edited anytime.`
            )}
          </span>
        </div>
      )}

      {/* Inline Add / Edit Form */}
      {formOpen && (
        <form onSubmit={handleSaveSubEvent} className="p-3.5 bg-forest-50/40 border-b border-forest-200 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold text-forest-900">
              {editingSub
                ? L('소일정 수정', '詳細予定を編集', 'Edit Sub-event')
                : L('새 소일정 추가', '新しい詳細予定を追加', 'Add Sub-event')}
            </span>
            <button
              type="button"
              onClick={closeForm}
              className="p-1 rounded-lg text-charcoal-500 hover:bg-white transition"
              title={L('닫기', '閉じる', 'Close')}
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          {formError && (
            <div className="p-2 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-[11px] font-bold">
              {formError}
            </div>
          )}

          {/* Non-destructive Translation Preview when Editing */}
          {editingSub && canTranslateEditPreview && (
            <div className="p-2.5 rounded-xl bg-emerald-50/80 border border-emerald-200 space-y-2">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <span className="text-[11px] font-bold text-emerald-900">
                  {L(
                    '원문 입력을 덮어쓰지 않고 번역 미리보기',
                    '原文を保持したまま翻訳プレビュー',
                    'Non-destructive translation preview'
                  )}
                </span>
                <TranslateButton
                  visible={canTranslateEditPreview}
                  translated={editPreviewTranslated}
                  loading={translator.isTranslating(editPreviewId)}
                  error={translator.getError(editPreviewId)}
                  onClick={(e) => {
                    e.preventDefault();
                    void translator.toggleTranslate(
                      editPreviewId,
                      { title, location, memo },
                      'shared-calendar-sub-event-edit'
                    );
                  }}
                />
              </div>
              {editPreviewTranslated && (
                <div className="p-2 rounded-lg bg-white border border-emerald-200 text-xs space-y-1 text-charcoal-800">
                  <div className="font-bold">{translator.getText(editPreviewId, 'title', title)}</div>
                  {location && (
                    <div className="text-[11px] text-charcoal-600">
                      📍 {translator.getText(editPreviewId, 'location', location)}
                    </div>
                  )}
                  {memo && (
                    <div className="whitespace-pre-wrap text-charcoal-700 pt-1 border-t border-ivory-200">
                      {translator.getText(editPreviewId, 'memo', memo)}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}

          <div>
            <input
              ref={titleInputRef}
              type="text"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder={L('소일정 제목 (예: 공항 리무진 탑승, 호텔 체크인)', '詳細予定のタイトル（例：ホテルチェックイン）', 'Sub-event title (e.g. Hotel check-in)')}
              className="w-full px-3 py-2 text-xs font-bold rounded-lg border border-ivory-300 bg-white focus:outline-none focus:ring-2 focus:ring-forest-600"
            />
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-charcoal-600 mb-1 flex items-center gap-1">
                <Calendar className="w-3 h-3 text-forest-700" />
                <span>{L('날짜', '日付', 'Date')}</span>
              </label>
              <input
                type="date"
                value={subDate}
                onChange={(e) => setSubDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
              />
              {isOutOfRange(subDate) && (
                <p className="mt-1 text-[10px] font-bold text-amber-700">
                  ⚠️ {L('부모 일정 기간 외의 날짜입니다.', '親予定の期間外の日付です。', 'Date is outside parent range.')}
                </p>
              )}
            </div>

            <div>
              <div className="flex items-center justify-between mb-1">
                <label className="text-[11px] font-bold text-charcoal-600 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-forest-700" />
                  <span>{L('시간', '時刻', 'Time')}</span>
                </label>
                <label className="inline-flex items-center gap-1 text-[11px] font-bold text-charcoal-700 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={isUntimed}
                    onChange={(e) => setIsUntimed(e.target.checked)}
                    className="rounded text-forest-700"
                  />
                  <span>{L('시간 미정 / 종일', '時間未定・終日', 'Time TBD / All day')}</span>
                </label>
              </div>

              {!isUntimed ? (
                <div className="grid grid-cols-2 gap-1.5">
                  <input
                    type="time"
                    value={startTime}
                    onChange={(e) => setStartTime(e.target.value)}
                    aria-label={L('시작 시간', '開始時刻', 'Start time')}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
                  />
                  <input
                    type="time"
                    value={endTime}
                    onChange={(e) => setEndTime(e.target.value)}
                    aria-label={L('종료 시간 (선택)', '終了時刻（任意）', 'End time (optional)')}
                    className="w-full px-2 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
                  />
                </div>
              ) : (
                <div className="px-2.5 py-1.5 text-[11px] text-charcoal-500 rounded-lg border border-dashed border-ivory-300 bg-white/70">
                  {L('시간 미정 항목으로 저장됩니다.', '時間未定として保存されます。', 'Saved without a specific time.')}
                </div>
              )}
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-charcoal-600 mb-1 flex items-center gap-1">
                <MapPin className="w-3 h-3 text-forest-700" />
                <span>{L('장소', '場所', 'Location')}</span>
              </label>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder={L('장소 입력 (선택)', '場所を入力（任意）', 'Location (optional)')}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-charcoal-600 mb-1 flex items-center gap-1">
                <Link2 className="w-3 h-3 text-forest-700" />
                <span>{L('링크 (URL)', 'リンク (URL)', 'Link (URL)')}</span>
              </label>
              <input
                type="url"
                value={url}
                onChange={(e) => setUrl(e.target.value)}
                placeholder={L('예약·지도 링크 URL (선택)', '予約・地図URL（任意）', 'Booking or map URL (optional)')}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
              />
            </div>
          </div>

          <div>
            <label className="block text-[11px] font-bold text-charcoal-600 mb-1">
              {L('메모', 'メモ', 'Memo')}
            </label>
            <textarea
              rows={2}
              value={memo}
              onChange={(e) => setMemo(e.target.value)}
              placeholder={L('예약번호, 준비물, 동선 메모 등을 입력해 주세요', '予約番号・持ち物・メモを入力', 'Booking ref, packing notes, etc.')}
              className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white focus:outline-none focus:ring-2 focus:ring-forest-500"
            />
          </div>

          <div>
            <label className="block text-[11px] font-bold text-charcoal-600 mb-1">
              {L('개별 첨부파일 (예약표·지도 이미지 등)', '個別添付ファイル（予約表・地図など）', 'Sub-event Attachments (Tickets, Maps)')}
            </label>
            <AttachmentPicker
              attachments={attachments}
              onChange={setAttachments}
              compact
              onRemoveAttachment={async (att) => {
                if (att.ref_count === 0) {
                  await deleteDraftSharedAttachment(att.id);
                }
              }}
            />
          </div>

          <EventReminderPicker
            reminders={reminders}
            onChange={setReminders}
            startDate={subDate}
            startTime={isUntimed ? '09:00' : startTime || '09:00'}
            isAllDay={isUntimed}
            recurrenceType={event.recurrence_type}
            isSubEvent
          />

          <div className="flex justify-end gap-2 pt-1">
            <Button type="button" size="sm" variant="secondary" onClick={closeForm}>
              {L('취소', 'キャンセル', 'Cancel')}
            </Button>
            <Button type="submit" size="sm" disabled={saving}>
              {editingSub
                ? L('소일정 수정 저장', '変更を保存', 'Save Changes')
                : L('소일정 등록', '追加する', 'Add Sub-event')}
            </Button>
          </div>
        </form>
      )}

      {/* Timeline Content */}
      <div className="p-3 space-y-3 bg-white">
        {filteredSubEvents.length === 0 ? (
          <div className="py-6 text-center space-y-2">
            <p className="text-xs text-charcoal-400">
              {activeFilter === 'ALL'
                ? L(
                    '등록된 세부 일정이 없습니다. 시간대별 세부 동선·예약·알림을 타임라인으로 정리해 보세요.',
                    '詳細予定はまだありません。時間別のスケジュールや予約・通知をタイムラインで整理できます。',
                    'No sub-events yet. Organize itinerary steps, bookings, and reminders on a timeline.'
                  )
                : L(
                    '선택한 날짜에 등록된 세부 일정이 없습니다.',
                    '選択した日に登録された詳細予定はありません。',
                    'No sub-events scheduled for this day.'
                  )}
            </p>
            {!formOpen && (
              <button
                type="button"
                onClick={() => openAddForm()}
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-ivory-100 hover:bg-ivory-200 text-charcoal-800 text-[11px] font-bold transition"
              >
                <Plus className="w-3.5 h-3.5 text-forest-700" />
                <span>{L('이 날짜에 소일정 추가', 'この日に詳細予定を追加', 'Add sub-event here')}</span>
              </button>
            )}
          </div>
        ) : (
          groupedByDate.map((group) => {
            const outOfRangeDay = isOutOfRange(group.date);
            return (
              <div key={group.date} className="space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    <span
                      className={`px-2 py-0.5 rounded-full text-[10px] font-bold ${
                        outOfRangeDay
                          ? 'bg-amber-100 text-amber-900 border border-amber-300'
                          : 'bg-forest-50 text-forest-900 border border-forest-200'
                      }`}
                    >
                      {getDayLabelForDate(group.date)}
                    </span>
                    <span className="text-[11px] font-bold text-charcoal-700 tabular-nums">
                      {group.date}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={() => openAddForm(group.date)}
                    className="inline-flex items-center gap-0.5 text-[10px] font-bold text-forest-700 hover:text-forest-900"
                  >
                    <Plus className="w-3 h-3" />
                    <span>{L('추가', '追加', 'Add')}</span>
                  </button>
                </div>

                <div className="relative pl-4 border-l-2 border-ivory-200 space-y-2 ml-2">
                  {group.items.map((sub) => {
                    const outRange = isOutOfRange(sub.sub_date);
                    const subKey = `sub-ev-detail-${sub.id}`;
                    const showSubTrans = translator.shouldShowButton(sub.title, sub.location, sub.memo);
                    const subTranslated = translator.isTranslated(subKey);
                    const dispTitle = translator.getText(subKey, 'title', sub.title);
                    const dispLocation = translator.getText(subKey, 'location', sub.location);
                    const dispMemo = translator.getText(subKey, 'memo', sub.memo);
                    const peerInfo = slotPeersBySubId.get(sub.id);
                    const canReorder = Boolean(peerInfo && peerInfo.peers.length > 1);
                    const canMoveUp = Boolean(canReorder && peerInfo && peerInfo.index > 0);
                    const canMoveDown = Boolean(
                      canReorder && peerInfo && peerInfo.index < peerInfo.peers.length - 1
                    );

                    return (
                      <div
                        key={sub.id}
                        className={`relative p-2.5 rounded-xl border transition ${
                          sub.is_done
                            ? 'bg-ivory-50/70 border-ivory-200 opacity-80'
                            : outRange
                              ? 'bg-amber-50/40 border-amber-200'
                              : 'bg-white border-ivory-200 hover:border-forest-300'
                        }`}
                      >
                        <span
                          className={`absolute -left-[22px] top-3.5 w-2.5 h-2.5 rounded-full border-2 border-white shadow-2xs ${
                            sub.is_done
                              ? 'bg-emerald-600'
                              : outRange
                                ? 'bg-amber-500'
                                : 'bg-forest-700'
                          }`}
                        />

                        <div className="flex items-start gap-2">
                          <button
                            type="button"
                            disabled={togglingId === sub.id}
                            onClick={() => void handleToggleDone(sub)}
                            aria-label={
                              sub.is_done
                                ? L('완료 해제', '完了を解除', 'Mark incomplete')
                                : L('완료 표시', '完了にする', 'Mark complete')
                            }
                            className={`mt-0.5 w-4.5 h-4.5 rounded-md border flex items-center justify-center shrink-0 transition ${
                              sub.is_done
                                ? 'bg-emerald-600 border-emerald-700 text-white'
                                : 'bg-white border-charcoal-300 hover:border-forest-600 text-transparent'
                            }`}
                          >
                            <Check className="w-3 h-3 stroke-[3]" />
                          </button>

                          <div className="min-w-0 flex-1 space-y-1.5">
                            <div className="flex items-start justify-between gap-2">
                              <div className="min-w-0 flex-1 flex flex-wrap items-center gap-1.5">
                                <span
                                  className={`px-1.5 py-0.5 rounded text-[10px] font-bold tabular-nums shrink-0 ${
                                    sub.start_time
                                      ? 'bg-forest-50 text-forest-800 border border-forest-200'
                                      : 'bg-ivory-100 text-charcoal-600 border border-ivory-300'
                                  }`}
                                >
                                  {sub.start_time
                                    ? `${sub.start_time}${sub.end_time ? ` ~ ${sub.end_time}` : ''}`
                                    : L('시간 미정', '時間未定', 'Time TBD')}
                                </span>

                                {outRange && (
                                  <span className="inline-flex items-center gap-0.5 px-1.5 py-0.5 rounded bg-amber-100 text-amber-900 border border-amber-300 text-[10px] font-bold shrink-0">
                                    <AlertTriangle className="w-2.5 h-2.5" />
                                    {L('기간 외', '期間外', 'Out of range')}
                                  </span>
                                )}

                                <span
                                  className={`text-xs font-bold break-words ${
                                    sub.is_done ? 'line-through text-charcoal-400' : 'text-charcoal-900'
                                  }`}
                                >
                                  {dispTitle}
                                </span>
                              </div>

                              <div className="flex items-center gap-0.5 shrink-0">
                                {canReorder && (
                                  <>
                                    <button
                                      type="button"
                                      disabled={!canMoveUp || reorderingId === sub.id}
                                      onClick={() => void handleMoveSlotOrder(sub, -1)}
                                      className="p-1 rounded hover:bg-ivory-100 text-charcoal-500 disabled:opacity-30 transition"
                                      title={L('위로 순서 변경', '上へ移動', 'Move up')}
                                    >
                                      <ArrowUp className="w-3 h-3" />
                                    </button>
                                    <button
                                      type="button"
                                      disabled={!canMoveDown || reorderingId === sub.id}
                                      onClick={() => void handleMoveSlotOrder(sub, 1)}
                                      className="p-1 rounded hover:bg-ivory-100 text-charcoal-500 disabled:opacity-30 transition"
                                      title={L('아래로 순서 변경', '下へ移動', 'Move down')}
                                    >
                                      <ArrowDown className="w-3 h-3" />
                                    </button>
                                  </>
                                )}
                                <button
                                  type="button"
                                  onClick={() => openEditForm(sub)}
                                  className="p-1 rounded hover:bg-forest-50 text-charcoal-500 hover:text-forest-800 transition"
                                  title={L('소일정 수정', '編集', 'Edit')}
                                >
                                  <Edit2 className="w-3 h-3" />
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setDeleteTarget(sub)}
                                  className="p-1 rounded hover:bg-rose-50 text-charcoal-500 hover:text-rose-700 transition"
                                  title={L('소일정 삭제', '削除', 'Delete')}
                                >
                                  <Trash2 className="w-3 h-3" />
                                </button>
                              </div>
                            </div>

                            {(sub.location || sub.url) && (
                              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-charcoal-600">
                                {sub.location && (
                                  <span className="inline-flex items-center gap-1 break-words">
                                    <MapPin className="w-3 h-3 text-forest-700 shrink-0" />
                                    <span>{dispLocation}</span>
                                  </span>
                                )}
                                {sub.url && (
                                  <a
                                    href={sub.url}
                                    target="_blank"
                                    rel="noreferrer"
                                    className="inline-flex items-center gap-1 text-sky-700 hover:underline break-all"
                                  >
                                    <ExternalLink className="w-3 h-3 shrink-0" />
                                    <span className="max-w-[240px] truncate">{sub.url}</span>
                                  </a>
                                )}
                              </div>
                            )}

                            {sub.memo && (
                              <div className="text-[11px] text-charcoal-700 whitespace-pre-wrap break-words leading-relaxed bg-ivory-50/70 rounded-lg px-2.5 py-1.5 border border-ivory-200/80">
                                {dispMemo}
                              </div>
                            )}

                            <div className="flex flex-wrap items-center gap-1.5">
                              {sub.reminders && sub.reminders.length > 0 && (
                                <div className="flex flex-wrap items-center gap-1">
                                  {sub.reminders.map((rem, rIdx) => {
                                    const isRecurringParent = event.recurrence_type !== 'NONE';
                                    const isOneTimeOnRecurring = isRecurringParent && rem.type === 'ABSOLUTE';
                                    const recLabel = getRecurrenceShortLabel(event.recurrence_type, L);
                                    return (
                                      <span
                                        key={`s-${getSharedReminderKey(rem)}-${rIdx}`}
                                        className={`inline-flex items-center gap-1 px-1.5 py-0.5 rounded-full border text-[10px] font-semibold ${
                                          isOneTimeOnRecurring
                                            ? 'bg-amber-50 border-amber-300 text-amber-900'
                                            : 'bg-forest-50 border-forest-200 text-forest-900'
                                        }`}
                                      >
                                        <Bell
                                          className={`w-2.5 h-2.5 shrink-0 ${
                                            isOneTimeOnRecurring ? 'text-amber-700' : 'text-forest-700'
                                          }`}
                                        />
                                        <span>{formatSharedReminderLabel(rem, L)}</span>
                                        {isRecurringParent && rem.type !== 'ABSOLUTE' && (
                                          <span className="text-[9px] font-bold text-emerald-700">
                                            · {recLabel}
                                          </span>
                                        )}
                                        {isOneTimeOnRecurring && (
                                          <span className="text-[9px] font-bold text-amber-800">
                                            · {L('1회만', '1回のみ', '1x')}
                                          </span>
                                        )}
                                      </span>
                                    );
                                  })}
                                </div>
                              )}

                              <TranslateButton
                                visible={showSubTrans}
                                translated={subTranslated}
                                loading={translator.isTranslating(subKey)}
                                error={translator.getError(subKey)}
                                onClick={(e) => {
                                  e.stopPropagation();
                                  void translator.toggleTranslate(
                                    subKey,
                                    { title: sub.title, location: sub.location, memo: sub.memo },
                                    'shared-calendar-sub-event'
                                  );
                                }}
                              />

                              <AttachmentPicker
                                attachments={sub.attachments || []}
                                onChange={() => {}}
                                onUploadComplete={(uploaded) => void handleQuickAttachSub(sub, uploaded)}
                                compact
                                buttonOnly
                                label={L('파일', '添付', 'File')}
                              />
                            </div>

                            {sub.attachments && sub.attachments.length > 0 && (
                              <div className="pt-1">
                                <AttachmentGallery
                                  attachments={sub.attachments}
                                  compact
                                  canDelete
                                  onDelete={(att) => handleDetachSubAttachment(sub, att)}
                                />
                              </div>
                            )}
                          </div>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            );
          })
        )}
      </div>

      {/* In-app Delete Confirmation Modal (no native browser confirm) */}
      <Modal
        isOpen={Boolean(deleteTarget)}
        onClose={() => !deleting && setDeleteTarget(null)}
        size="sm"
        title={L('소일정 삭제', '詳細予定を削除', 'Delete Sub-event')}
      >
        {deleteTarget && (
          <div className="space-y-4">
            <p className="text-xs text-charcoal-700 leading-relaxed break-words">
              {L(
                `소일정 '${deleteTarget.title}'을(를) 삭제할까요?`,
                `詳細予定「${deleteTarget.title}」を削除しますか？`,
                `Delete sub-event '${deleteTarget.title}'?`
              )}
            </p>
            <div className="flex justify-end gap-2">
              <Button
                type="button"
                size="sm"
                variant="secondary"
                disabled={deleting}
                onClick={() => setDeleteTarget(null)}
              >
                {L('취소', 'キャンセル', 'Cancel')}
              </Button>
              <Button
                type="button"
                size="sm"
                variant="danger"
                disabled={deleting}
                onClick={() => void handleConfirmDeleteSubEvent()}
              >
                {L('삭제', '削除', 'Delete')}
              </Button>
            </div>
          </div>
        )}
      </Modal>
    </div>
  );
};
