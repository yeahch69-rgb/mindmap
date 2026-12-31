import React, { useEffect, useState } from 'react';
import {
  ArrowDown,
  ArrowUp,
  BellRing,
  Calendar,
  CheckSquare,
  Clock,
  Link2,
  ListChecks,
  MapPin,
  Moon,
  Plus,
  Repeat,
  Sparkles,
  Trash2,
  Users,
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import {
  CalendarEventItem,
  CollabSpace,
  EventStatus,
  RecurrenceType,
  SharedEventReminder,
  TodoCompletionMode,
} from '../../types/spaces';
import { TODO_NAG_PRESET_MINUTES } from '../../utils/todoEventUtils';
import { EventReminderPicker, resolveEventRemindersList } from './EventReminderPicker';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { TranslateButton } from '../common/TranslateButton';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import { EventColorControls } from './EventColorControls';
import { SpaceMemberPicker } from '../spaces/SpaceMemberPicker';
import { SpaceOriginBadge } from '../spaces/SpaceOriginBadge';
import { AttachmentPicker } from '../common/SharedAttachmentUI';
import { deleteDraftSharedAttachment, type SharedAttachment } from '../../utils/sharedAttachments';

interface EventEditorModalProps {
  isOpen: boolean;
  onClose: () => void;
  space: CollabSpace | null;
  availableSpaces?: CollabSpace[];
  showSpaceSelector?: boolean;
  showSpaceBadge?: boolean;
  initialDate: string;
  editingEvent?: CalendarEventItem | null;
  onSaved: (event: CalendarEventItem, options?: { openSubEvents?: boolean }) => void;
}

export const EventEditorModal: React.FC<EventEditorModalProps> = ({
  isOpen,
  onClose,
  space,
  availableSpaces = [],
  showSpaceSelector = false,
  showSpaceBadge = false,
  initialDate,
  editingEvent,
  onSaved,
}) => {
  const { user } = useAuth();
  const { L } = useLanguage();
  const translator = useContentTranslation();

  const [selectedSpaceId, setSelectedSpaceId] = useState<number>(
    space?.id ?? availableSpaces[0]?.id ?? 0
  );

  const effectiveSpace =
    (!editingEvent && showSpaceSelector
      ? availableSpaces.find((s) => s.id === selectedSpaceId) || space || availableSpaces[0]
      : space || availableSpaces.find((s) => s.id === editingEvent?.space_id) || availableSpaces[0]) || null;

  const defaultLabel = effectiveSpace?.labels?.[0] || { key: 'emerald', color: '#1B4D3E', name: '기본 일정' };

  const [title, setTitle] = useState('');
  const [startDate, setStartDate] = useState(initialDate);
  const [endDate, setEndDate] = useState(initialDate);
  const [isAllDay, setIsAllDay] = useState(true);
  const [startTime, setStartTime] = useState('10:00');
  const [endTime, setEndTime] = useState('11:00');
  const [labelKey, setLabelKey] = useState(defaultLabel.key);
  const [color, setColor] = useState(defaultLabel.color);
  const [textColor, setTextColor] = useState('#FFFFFF');
  const [location, setLocation] = useState('');
  const [url, setUrl] = useState('');
  const [description, setDescription] = useState('');
  const [attendeeIds, setAttendeeIds] = useState<number[]>([]);
  const [recurrenceType, setRecurrenceType] = useState<RecurrenceType>('NONE');
  const [recurrenceUntil, setRecurrenceUntil] = useState('');
  const [reminders, setReminders] = useState<SharedEventReminder[]>([]);
  const [eventStatus, setEventStatus] = useState<EventStatus>('CONFIRMED');
  const [isTodo, setIsTodo] = useState(false);
  const [todoCompletionMode, setTodoCompletionMode] = useState<TodoCompletionMode>('SHARED');
  const [todoNagInterval, setTodoNagInterval] = useState<number | null>(15);
  const [customNagMode, setCustomNagMode] = useState(false);
  const [customNagValue, setCustomNagValue] = useState('20');
  const [customNagUnit, setCustomNagUnit] = useState<'min' | 'hour'>('min');
  const [todoNagIgnoreQuietHours, setTodoNagIgnoreQuietHours] = useState(false);
  const [checklistDrafts, setChecklistDrafts] = useState<Array<{ key: string; id?: number; title: string }>>([]);
  const [checklistInput, setChecklistInput] = useState('');
  const [attachments, setAttachments] = useState<SharedAttachment[]>([]);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');

  const addChecklistDraft = () => {
    const trimmed = checklistInput.trim();
    if (!trimmed) return;
    setChecklistDrafts((prev) => [
      ...prev,
      { key: `new-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, title: trimmed },
    ]);
    setChecklistInput('');
  };

  const moveChecklistDraft = (index: number, dir: -1 | 1) => {
    const target = index + dir;
    setChecklistDrafts((prev) => {
      if (target < 0 || target >= prev.length) return prev;
      const next = [...prev];
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });
  };

  useEffect(() => {
    if (!isOpen) return;
    setError('');
    setChecklistInput('');
    const initSpace = editingEvent
      ? availableSpaces.find((s) => s.id === editingEvent.space_id) || space || availableSpaces[0]
      : space || availableSpaces[0];
    if (initSpace) {
      setSelectedSpaceId(initSpace.id);
    }
    const initDefaultLabel = initSpace?.labels?.[0] || { key: 'emerald', color: '#1B4D3E', name: '기본 일정' };
    if (editingEvent) {
      setTitle(editingEvent.title);
      setStartDate(editingEvent.start_date);
      setEndDate(editingEvent.end_date);
      setIsAllDay(editingEvent.is_all_day);
      setStartTime(editingEvent.start_time || '10:00');
      setEndTime(editingEvent.end_time || '11:00');
      setLabelKey(editingEvent.label_key || initDefaultLabel.key);
      setColor(editingEvent.color || initDefaultLabel.color);
      setTextColor(editingEvent.text_color || '#FFFFFF');
      setLocation(editingEvent.location || '');
      setUrl(editingEvent.url || '');
      setDescription(editingEvent.description || '');
      setAttendeeIds(editingEvent.attendee_ids || []);
      setRecurrenceType(editingEvent.recurrence_type || 'NONE');
      setRecurrenceUntil(editingEvent.recurrence_until || '');
      setReminders(resolveEventRemindersList(editingEvent));
      setEventStatus(editingEvent.event_status || 'CONFIRMED');
      const editIsTodo = Boolean(editingEvent.is_todo);
      setIsTodo(editIsTodo);
      setTodoCompletionMode(
        editingEvent.todo_completion_mode === 'INDIVIDUAL' ? 'INDIVIDUAL' : 'SHARED'
      );
      const storedNag =
        editingEvent.todo_nag_interval_minutes !== undefined && editingEvent.todo_nag_interval_minutes !== null
          ? Number(editingEvent.todo_nag_interval_minutes)
          : editIsTodo
            ? null
            : 15;
      setTodoNagInterval(storedNag && storedNag > 0 ? storedNag : null);
      const isPreset =
        storedNag === null ||
        storedNag === 0 ||
        (TODO_NAG_PRESET_MINUTES as readonly number[]).includes(storedNag);
      setCustomNagMode(Boolean(editIsTodo && storedNag && !isPreset));
      if (storedNag && !isPreset) {
        if (storedNag % 60 === 0 && storedNag >= 60) {
          setCustomNagUnit('hour');
          setCustomNagValue(String(storedNag / 60));
        } else {
          setCustomNagUnit('min');
          setCustomNagValue(String(storedNag));
        }
      } else {
        setCustomNagUnit('min');
        setCustomNagValue('20');
      }
      setTodoNagIgnoreQuietHours(Boolean(editingEvent.todo_nag_ignore_quiet_hours));
      setChecklistDrafts(
        [...(editingEvent.todo_checklist_items || [])]
          .sort((a, b) => a.sort_order - b.sort_order || a.id - b.id)
          .map((item) => ({
            key: `existing-${item.id}`,
            id: item.id,
            title: item.title,
          }))
      );
      setAttachments(editingEvent.attachments || []);
    } else {
      setTitle('');
      setStartDate(initialDate);
      setEndDate(initialDate);
      setIsAllDay(true);
      setStartTime('10:00');
      setEndTime('11:00');
      setLabelKey(initDefaultLabel.key);
      setColor(initDefaultLabel.color);
      setTextColor('#FFFFFF');
      setLocation('');
      setUrl('');
      setDescription('');
      setAttendeeIds((initSpace?.members || []).map((m) => m.user_id));
      setRecurrenceType('NONE');
      setRecurrenceUntil('');
      setReminders([]);
      setEventStatus('CONFIRMED');
      setIsTodo(false);
      setTodoCompletionMode('SHARED');
      setTodoNagInterval(15);
      setCustomNagMode(false);
      setCustomNagUnit('min');
      setCustomNagValue('20');
      setTodoNagIgnoreQuietHours(false);
      setChecklistDrafts([]);
      setAttachments([]);
    }
  }, [isOpen, editingEvent, initialDate, space?.id]);

  const handleChangeTargetSpace = (nextSpaceId: number) => {
    setSelectedSpaceId(nextSpaceId);
    const nextSp = availableSpaces.find((s) => s.id === nextSpaceId);
    if (!nextSp) return;
    const nextLabel = nextSp.labels?.[0] || { key: 'emerald', color: '#1B4D3E', name: '기본 일정' };
    setLabelKey(nextLabel.key);
    setColor(nextLabel.color);
    setAttendeeIds(nextSp.members.map((m) => m.user_id));
  };

  const saveEvent = async (openSubEventsAfter = false) => {
    if (!effectiveSpace) return;
    if (!title.trim()) {
      setError(L('일정 제목을 입력해 주세요.', '予定タイトルを入力してください。', 'Please enter a title.'));
      return;
    }
    setError('');
    try {
      setSaving(true);
      const pendingDraft = checklistInput.trim();
      const finalChecklistItems = [
        ...checklistDrafts
          .map((d) => ({ ...(d.id ? { id: d.id } : {}), title: d.title.trim() }))
          .filter((d) => d.title.length > 0),
        ...(pendingDraft ? [{ title: pendingDraft }] : []),
      ];

      const payload = {
        title: title.trim(),
        start_date: startDate,
        end_date: endDate < startDate ? startDate : endDate,
        is_all_day: isAllDay,
        start_time: isAllDay ? null : startTime,
        end_time: isAllDay ? null : endTime,
        label_key: labelKey,
        color,
        text_color: textColor,
        location: location.trim(),
        url: url.trim(),
        description: description.trim(),
        attendee_ids: attendeeIds,
        recurrence_type: recurrenceType,
        recurrence_until: recurrenceType !== 'NONE' && recurrenceUntil ? recurrenceUntil : null,
        reminders,
        reminder_minutes:
          reminders.find((r): r is { type: 'RELATIVE'; minutes: number } => r.type === 'RELATIVE')?.minutes ?? null,
        event_status: isTodo ? 'CONFIRMED' : eventStatus,
        is_todo: isTodo,
        todo_completion_mode: todoCompletionMode,
        todo_nag_interval_minutes: isTodo ? todoNagInterval : null,
        todo_nag_ignore_quiet_hours: isTodo ? todoNagIgnoreQuietHours : false,
        ...(isTodo ? { todo_checklist_items: finalChecklistItems } : {}),
        attachment_ids: attachments.map((a) => a.id),
      };

      if (editingEvent) {
        const res = await api.patch<{ event: CalendarEventItem }>(
          `/spaces/${effectiveSpace.id}/events/${editingEvent.id}`,
          payload
        );
        onSaved(res.event, { openSubEvents: openSubEventsAfter });
      } else {
        const res = await api.post<{ event: CalendarEventItem }>(`/spaces/${effectiveSpace.id}/events`, payload);
        onSaved(res.event, { openSubEvents: openSubEventsAfter });
      }
      onClose();
    } catch (err: any) {
      setError(err.message || L('저장에 실패했습니다.', '保存に失敗しました。', 'Failed to save event.'));
    } finally {
      setSaving(false);
    }
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    await saveEvent(false);
  };

  if (!effectiveSpace) return null;

  return (
    <Modal
      isOpen={isOpen}
      onClose={onClose}
      size="3xl"
      title={
        <div className="flex items-center gap-2 min-w-0 flex-wrap">
          <span>
            {editingEvent
              ? L('일정 수정', '予定を編集', 'Edit Event')
              : L('새 일정 추가', '新しい予定を追加', 'New Event')}
          </span>
          {editingEvent && showSpaceBadge && <SpaceOriginBadge space={effectiveSpace} size="sm" />}
        </div>
      }
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div className="p-2.5 rounded-lg bg-rose-50 border border-rose-200 text-rose-800 text-xs font-bold">
            {error}
          </div>
        )}

        {/* Target Space Selector when creating in All Spaces mode */}
        {!editingEvent && showSpaceSelector && availableSpaces.length > 1 && (
          <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-ivory-50 border border-ivory-200">
            <span className="text-xs font-bold text-charcoal-700 shrink-0">
              {L('저장할 스페이스', '保存先スペース', 'Target Space')}
            </span>
            <div className="flex items-center gap-1.5 min-w-0">
              <span
                className="w-2.5 h-2.5 rounded-full shrink-0"
                style={{ backgroundColor: effectiveSpace.color }}
              />
              <select
                value={effectiveSpace.id}
                onChange={(e) => handleChangeTargetSpace(Number(e.target.value))}
                className="text-xs font-bold text-charcoal-900 bg-white border border-ivory-300 rounded-lg px-2 py-1 focus:outline-none focus:ring-2 focus:ring-forest-600 max-w-[240px]"
              >
                {availableSpaces.map((s) => (
                  <option key={s.id} value={s.id}>
                    {s.name} ({s.members.length})
                  </option>
                ))}
              </select>
            </div>
          </div>
        )}

        {/* Non-destructive Translation Preview when Editing */}
        {editingEvent && (() => {
          const editPreviewId = `cal-ev-edit-${editingEvent.id}`;
          const canTranslatePreview = translator.shouldShowButton(title, location, description);
          const previewTranslated = translator.isTranslated(editPreviewId);
          if (!canTranslatePreview) return null;
          return (
            <div className="p-3 rounded-xl bg-emerald-50/70 border border-emerald-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] font-bold text-emerald-900">
                  {L('원문 입력을 덮어쓰지 않고 번역 미리보기', '原文を保持したまま翻訳プレビュー', 'Non-destructive translation preview')}
                </span>
                <TranslateButton
                  visible={canTranslatePreview}
                  translated={previewTranslated}
                  loading={translator.isTranslating(editPreviewId)}
                  error={translator.getError(editPreviewId)}
                  onClick={(e) => {
                    e.preventDefault();
                    void translator.toggleTranslate(
                      editPreviewId,
                      { title, location, description },
                      'shared-calendar-event-edit'
                    );
                  }}
                />
              </div>
              {previewTranslated && (
                <div className="p-2.5 rounded-lg bg-white border border-emerald-200 text-xs space-y-1 text-charcoal-800">
                  <div className="font-bold">{translator.getText(editPreviewId, 'title', title)}</div>
                  {location && (
                    <div className="text-[11px] text-charcoal-600">
                      📍 {translator.getText(editPreviewId, 'location', location)}
                    </div>
                  )}
                  {description && (
                    <div className="whitespace-pre-wrap text-charcoal-700 pt-1 border-t border-ivory-200">
                      {translator.getText(editPreviewId, 'description', description)}
                    </div>
                  )}
                </div>
              )}
            </div>
          );
        })()}

        {/* Title */}
        <div>
          <input
            type="text"
            autoFocus
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder={L('일정 제목을 입력하세요', 'タイトルを入力', 'Event title')}
            className="w-full px-3.5 py-2.5 text-sm font-bold rounded-xl border border-ivory-300 focus:outline-none focus:ring-2 focus:ring-forest-600"
          />
        </div>

        {/* Event Type Selector: Create (3-way: Confirmed / Proposed / Todo) or Edit (Confirmed <-> Todo) */}
        {!editingEvent ? (
          <div className="grid grid-cols-3 gap-2">
            <button
              type="button"
              onClick={() => {
                setEventStatus('CONFIRMED');
                setIsTodo(false);
              }}
              className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition ${
                eventStatus === 'CONFIRMED' && !isTodo
                  ? 'bg-forest-800 text-white border-forest-900'
                  : 'bg-white text-charcoal-600 border-ivory-300 hover:bg-ivory-50'
              }`}
            >
              {L('정식 일정', '確定予定', 'Confirmed')}
            </button>
            <button
              type="button"
              onClick={() => {
                setEventStatus('PROPOSED');
                setIsTodo(false);
              }}
              className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition inline-flex items-center justify-center gap-1 ${
                eventStatus === 'PROPOSED' && !isTodo
                  ? 'bg-amber-600 text-white border-amber-700'
                  : 'bg-white text-charcoal-600 border-ivory-300 hover:bg-ivory-50'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5" />
              {L('제안 일정', '提案予定', 'Proposed')}
            </button>
            <button
              type="button"
              onClick={() => {
                setEventStatus('CONFIRMED');
                if (!isTodo) {
                  setIsTodo(true);
                  setIsAllDay(false);
                  if (todoNagInterval === null) setTodoNagInterval(15);
                }
              }}
              className={`py-2 px-2.5 rounded-xl text-xs font-bold border transition inline-flex items-center justify-center gap-1 ${
                isTodo
                  ? 'bg-rose-700 text-white border-rose-800'
                  : 'bg-white text-charcoal-600 border-ivory-300 hover:bg-ivory-50'
              }`}
            >
              <CheckSquare className="w-3.5 h-3.5" />
              {L('할 일 일정', 'ToDo予定', 'Todo Event')}
            </button>
          </div>
        ) : (
          editingEvent.event_status !== 'PROPOSED' && (
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setIsTodo(false)}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition ${
                  !isTodo
                    ? 'bg-forest-800 text-white border-forest-900'
                    : 'bg-white text-charcoal-600 border-ivory-300 hover:bg-ivory-50'
                }`}
              >
                {L('정식 일정', '確定予定', 'Confirmed Event')}
              </button>
              <button
                type="button"
                onClick={() => {
                  setIsTodo(true);
                  if (todoNagInterval === null && !editingEvent.is_todo) {
                    setTodoNagInterval(15);
                  }
                }}
                className={`py-2 px-3 rounded-xl text-xs font-bold border transition inline-flex items-center justify-center gap-1 ${
                  isTodo
                    ? 'bg-rose-700 text-white border-rose-800'
                    : 'bg-white text-charcoal-600 border-ivory-300 hover:bg-ivory-50'
                }`}
              >
                <CheckSquare className="w-3.5 h-3.5" />
                {L('할 일 일정', 'ToDo予定', 'Todo Event')}
              </button>
            </div>
          )
        )}

        {/* Todo Event Settings */}
        {isTodo && (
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
                  onClick={() => setTodoCompletionMode('SHARED')}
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
                  onClick={() => setTodoCompletionMode('INDIVIDUAL')}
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
                    setTodoNagInterval(null);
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
                        setTodoNagInterval(mins);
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
                    setTodoNagInterval(customNagUnit === 'hour' ? Math.min(10080, n * 60) : Math.min(10080, n));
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
                        setTodoNagInterval(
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
                        setTodoNagInterval(Math.min(10080, num));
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
                        setTodoNagInterval(Math.min(10080, num * 60));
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
                    onChange={(e) => setTodoNagIgnoreQuietHours(e.target.checked)}
                    className="rounded text-rose-700 focus:ring-rose-500"
                  />
                  <Moon className="w-3.5 h-3.5 text-indigo-700" />
                  <span>{L('야간에도 울림 (23:00~08:00 JST 방해금지 예외)', '夜間も通知する（23:00〜08:00 JST例外）', 'Ring during quiet hours (23:00–08:00 JST)')}</span>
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
        )}

        {/* Todo Checklist Authoring (Create & Edit) */}
        {isTodo && (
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
                {L(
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
                onChange={(e) => setChecklistInput(e.target.value)}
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
                className="flex-1 min-w-0 px-3 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white focus:outline-none focus:ring-2 focus:ring-forest-500"
              />
              <button
                type="button"
                onClick={addChecklistDraft}
                disabled={!checklistInput.trim()}
                className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-forest-800 hover:bg-forest-900 disabled:opacity-45 text-white text-xs font-bold shrink-0 transition"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>{L('추가', '追加', 'Add')}</span>
              </button>
            </div>

            {checklistDrafts.length > 0 && (
              <div className="space-y-1.5">
                {checklistDrafts.map((item, idx) => (
                  <div
                    key={item.key}
                    className="flex items-center gap-1.5 px-2 py-1.5 rounded-lg bg-white border border-ivory-200"
                  >
                    <span className="w-4 h-4 rounded border border-charcoal-300 shrink-0" />
                    <input
                      type="text"
                      value={item.title}
                      onChange={(e) => {
                        const val = e.target.value;
                        setChecklistDrafts((prev) =>
                          prev.map((d) => (d.key === item.key ? { ...d, title: val } : d))
                        );
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter') e.preventDefault();
                      }}
                      maxLength={200}
                      className="flex-1 min-w-0 px-1.5 py-0.5 text-xs font-medium text-charcoal-900 bg-transparent rounded focus:outline-none focus:bg-ivory-50 focus-visible:ring-2 focus-visible:ring-forest-600/35"
                    />
                    <div className="flex items-center gap-0.5 shrink-0">
                      {checklistDrafts.length > 1 && (
                        <>
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => moveChecklistDraft(idx, -1)}
                            className="p-1 rounded text-charcoal-400 hover:text-charcoal-800 hover:bg-ivory-100 disabled:opacity-30"
                            title={L('위로', '上へ', 'Move up')}
                          >
                            <ArrowUp className="w-3 h-3" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === checklistDrafts.length - 1}
                            onClick={() => moveChecklistDraft(idx, 1)}
                            className="p-1 rounded text-charcoal-400 hover:text-charcoal-800 hover:bg-ivory-100 disabled:opacity-30"
                            title={L('아래로', '下へ', 'Move down')}
                          >
                            <ArrowDown className="w-3 h-3" />
                          </button>
                        </>
                      )}
                      <button
                        type="button"
                        onClick={() =>
                          setChecklistDrafts((prev) => prev.filter((d) => d.key !== item.key))
                        }
                        className="p-1 rounded text-charcoal-400 hover:text-rose-600 hover:bg-rose-50"
                        title={L('삭제', '削除', 'Remove')}
                      >
                        <Trash2 className="w-3 h-3" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Category + Independent Label Color & Text Color Pickers */}
        <EventColorControls
          categories={effectiveSpace.labels}
          categoryKey={labelKey}
          onSelectCategory={(cat) => {
            setLabelKey(cat.key);
            setColor(cat.color);
          }}
          bgColor={color}
          onChangeBgColor={setColor}
          textColor={textColor}
          onChangeTextColor={setTextColor}
          previewTitle={title}
        />

        {/* Date & Time */}
        <div className="p-3 rounded-xl bg-ivory-50 border border-ivory-200 space-y-3">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold text-charcoal-800 flex items-center gap-1.5">
              <Calendar className="w-3.5 h-3.5 text-forest-700" />
              {L('날짜 및 시간', '日時', 'Date & Time')}
            </span>
            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-charcoal-700 cursor-pointer">
              <input
                type="checkbox"
                checked={isAllDay}
                onChange={(e) => setIsAllDay(e.target.checked)}
                className="rounded text-forest-700 focus:ring-forest-600"
              />
              <span>{L('하루 종일', '終日', 'All Day')}</span>
            </label>
          </div>

          <div className="grid grid-cols-2 gap-2.5">
            <div>
              <label className="block text-[11px] font-bold text-charcoal-500 mb-1">
                {L('시작일', '開始日', 'Start Date')}
              </label>
              <input
                type="date"
                value={startDate}
                onChange={(e) => {
                  const val = e.target.value;
                  setStartDate(val);
                  if (endDate < val) setEndDate(val);
                }}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
              />
            </div>
            <div>
              <label className="block text-[11px] font-bold text-charcoal-500 mb-1">
                {L('종료일', '終了日', 'End Date')}
              </label>
              <input
                type="date"
                value={endDate}
                min={startDate}
                onChange={(e) => setEndDate(e.target.value)}
                className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
              />
            </div>
          </div>

          {!isAllDay && (
            <div className="grid grid-cols-2 gap-2.5">
              <div>
                <label className="block text-[11px] font-bold text-charcoal-500 mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {L('시작 시간', '開始時刻', 'Start Time')}
                </label>
                <input
                  type="time"
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
                />
              </div>
              <div>
                <label className="block text-[11px] font-bold text-charcoal-500 mb-1 flex items-center gap-1">
                  <Clock className="w-3 h-3" />
                  {L('종료 시간', '終了時刻', 'End Time')}
                </label>
                <input
                  type="time"
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="w-full px-2.5 py-1.5 text-xs rounded-lg border border-ivory-300 bg-white"
                />
              </div>
            </div>
          )}
        </div>

        {/* Recurrence */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-charcoal-700 mb-1 flex items-center gap-1">
              <Repeat className="w-3.5 h-3.5 text-forest-700" />
              {L('반복 설정', '繰り返し', 'Repeat')}
            </label>
            <select
              value={recurrenceType}
              onChange={(e) => setRecurrenceType(e.target.value as RecurrenceType)}
              className="w-full px-2.5 py-2 text-xs rounded-lg border border-ivory-300 bg-white"
            >
              <option value="NONE">{L('반복 안 함', '繰り返しなし', 'Does not repeat')}</option>
              <option value="DAILY">{L('매일', '毎日', 'Daily')}</option>
              <option value="WEEKLY">{L('매주', '毎週', 'Weekly')}</option>
              <option value="MONTHLY">{L('매월', '毎月', 'Monthly')}</option>
              <option value="YEARLY">{L('매년', '毎年', 'Yearly')}</option>
            </select>
          </div>

          {recurrenceType !== 'NONE' && (
            <div>
              <label className="block text-xs font-bold text-charcoal-700 mb-1">
                {L('반복 종료일 (선택)', '終了日（任意）', 'Repeat until (optional)')}
              </label>
              <input
                type="date"
                value={recurrenceUntil}
                min={startDate}
                onChange={(e) => setRecurrenceUntil(e.target.value)}
                className="w-full px-2.5 py-2 text-xs rounded-lg border border-ivory-300 bg-white"
              />
            </div>
          )}
        </div>

        {/* Multi Push Notification Reminders */}
        <EventReminderPicker
          reminders={reminders}
          onChange={setReminders}
          startDate={startDate}
          startTime={startTime}
          isAllDay={isAllDay}
          recurrenceType={recurrenceType}
        />

        {/* Attendees */}
        <SpaceMemberPicker
          members={effectiveSpace.members}
          selectedIds={attendeeIds}
          onChange={setAttendeeIds}
          currentUserId={user?.id}
          hint={L(
            '선택된 참여자에게만 일정 등록·수정·댓글·리마인더 푸시 알림이 발송됩니다.',
            '選択された参加者にのみ予定・コメント・リマインダー通知が送信されます。',
            'Only selected attendees receive event, comment, and reminder push notifications.'
          )}
        />

        {/* Location & URL */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div>
            <label className="block text-xs font-bold text-charcoal-700 mb-1 flex items-center gap-1">
              <MapPin className="w-3.5 h-3.5 text-forest-700" />
              {L('장소', '場所', 'Location')}
            </label>
            <input
              type="text"
              value={location}
              onChange={(e) => setLocation(e.target.value)}
              placeholder={L('장소를 입력하세요', '場所を入力', 'Location')}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-ivory-300"
            />
          </div>
          <div>
            <label className="block text-xs font-bold text-charcoal-700 mb-1 flex items-center gap-1">
              <Link2 className="w-3.5 h-3.5 text-forest-700" />
              URL
            </label>
            <input
              type="url"
              value={url}
              onChange={(e) => setUrl(e.target.value)}
              placeholder={L('URL을 입력하세요', 'URLを入力', 'Enter URL')}
              className="w-full px-3 py-1.5 text-xs rounded-lg border border-ivory-300"
            />
          </div>
        </div>

        {/* Description */}
        <div>
          <label className="block text-xs font-bold text-charcoal-700 mb-1">
            {L('메모', 'メモ', 'Notes')}
          </label>
          <textarea
            rows={3}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder={L('일정에 대한 상세 메모나 준비물을 적어주세요', '詳細メモを入力', 'Event notes...')}
            className="w-full px-3 py-2 text-xs rounded-lg border border-ivory-300 focus:outline-none focus:ring-2 focus:ring-forest-500"
          />
        </div>

        {/* Attachments */}
        <div>
          <label className="block text-xs font-bold text-charcoal-700 mb-1.5">
            {L('첨부 사진 · 문서', '添付写真・書類', 'Photos & Documents')}
          </label>
          <AttachmentPicker
            attachments={attachments}
            onChange={setAttachments}
            onRemoveAttachment={async (att) => {
              const isExisting = editingEvent?.attachments?.some((a) => a.id === att.id);
              if (!isExisting) {
                await deleteDraftSharedAttachment(att.id);
              }
            }}
          />
        </div>

        <div className="flex flex-wrap justify-end gap-2 pt-2 border-t border-ivory-200">
          <Button type="button" variant="secondary" onClick={onClose}>
            {L('취소', 'キャンセル', 'Cancel')}
          </Button>
          {!editingEvent && !isTodo && (
            <Button
              type="button"
              variant="secondary"
              disabled={saving}
              onClick={() => void saveEvent(true)}
            >
              <ListChecks className="w-3.5 h-3.5 mr-1 text-forest-700" />
              {L('저장 후 소일정 추가', '保存して詳細予定を追加', 'Save & Add Sub-events')}
            </Button>
          )}
          <Button type="submit" disabled={saving}>
            {editingEvent ? L('수정 저장', '変更を保存', 'Save') : L('일정 등록', '予定を追加', 'Create')}
          </Button>
        </div>
      </form>
    </Modal>
  );
};
