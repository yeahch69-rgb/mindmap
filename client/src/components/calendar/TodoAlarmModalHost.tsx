import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  BellRing,
  Check,
  ExternalLink,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { api } from '../../api/client';
import { useAuth } from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { useContentTranslation } from '../../hooks/useContentTranslation';
import { DueTodoAlarmItem, TodoSnoozePreset } from '../../types/spaces';
import {
  installTodoAlarmAudioUnlock,
  isTodoAlarmSoundPlaying,
  startTodoAlarmSound,
  stopTodoAlarmSound,
} from '../../utils/todoAlarmAudio';
import {
  cancelNativeLocalAlarm,
  scheduleNativeLocalAlarmsSync,
  syncNativeLocalAlarmsFromServer,
} from '../../utils/nativeBridge';
import { formatTodoNagIntervalLabel, formatTodoOverdueLabel } from '../../utils/todoEventUtils';
import { Modal } from '../common/Modal';
import { Button } from '../common/Button';
import { TranslateButton } from '../common/TranslateButton';

function makeAlarmCycleKey(a: DueTodoAlarmItem): string {
  return `${a.event_id}:${a.occurrence_date}:${a.last_nag_at || a.nag_count}`;
}

interface TodoAlarmModalHostProps {
  onJumpToEvent: (spaceId: number, eventId: number, occurrenceDate: string) => void;
  onMutated?: () => void;
}

export const TodoAlarmModalHost: React.FC<TodoAlarmModalHostProps> = ({
  onJumpToEvent,
  onMutated,
}) => {
  const { user } = useAuth();
  const { L } = useLanguage();
  const translator = useContentTranslation();

  const [ringingAlarms, setRingingAlarms] = useState<DueTodoAlarmItem[]>([]);
  const [soundPlaying, setSoundPlaying] = useState(false);
  const [busyKey, setBusyKey] = useState<string | null>(null);
  const dismissedKeysRef = useRef<Set<string>>(new Set());

  useEffect(() => {
    installTodoAlarmAudioUnlock();
    return () => {
      stopTodoAlarmSound();
    };
  }, []);

  const mergeAndRing = useCallback((incoming: DueTodoAlarmItem[]) => {
    const active = incoming.filter((a) => !dismissedKeysRef.current.has(makeAlarmCycleKey(a)));
    setRingingAlarms(active);
    if (active.length > 0) {
      startTodoAlarmSound();
      setSoundPlaying(true);
    } else {
      stopTodoAlarmSound();
      setSoundPlaying(false);
    }
  }, []);

  const fetchDueAlarms = useCallback(async () => {
    if (!user) return;
    if (typeof document !== 'undefined' && document.visibilityState === 'hidden') return;
    try {
      const res = await api.get<{ alarms: DueTodoAlarmItem[] }>('/spaces/todo-alarms/due');
      mergeAndRing(res.alarms || []);
    } catch {
      // ignore transient network error
    }
  }, [user, mergeAndRing]);

  useEffect(() => {
    if (!user) {
      setRingingAlarms([]);
      stopTodoAlarmSound();
      setSoundPlaying(false);
      return;
    }

    void fetchDueAlarms();
    void syncNativeLocalAlarmsFromServer();
    const timer = window.setInterval(() => {
      void fetchDueAlarms();
    }, 30_000);
    const localSyncTimer = window.setInterval(() => {
      void syncNativeLocalAlarmsFromServer();
    }, 5 * 60_000);

    const onVisibility = () => {
      if (document.visibilityState === 'visible') {
        void fetchDueAlarms();
        scheduleNativeLocalAlarmsSync(300);
      }
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      window.clearInterval(timer);
      window.clearInterval(localSyncTimer);
      document.removeEventListener('visibilitychange', onVisibility);
    };
  }, [user, fetchDueAlarms]);

  // Listen to SSE realtime alarm & update events dispatched by App.tsx
  useEffect(() => {
    if (!user) return;

    const onTodoAlarmDue = (e: Event) => {
      const item = (e as CustomEvent<DueTodoAlarmItem>).detail;
      if (!item || !item.event_id) return;
      const key = makeAlarmCycleKey(item);
      dismissedKeysRef.current.delete(key);
      setRingingAlarms((prev) => {
        const filtered = prev.filter(
          (x) => !(x.event_id === item.event_id && x.occurrence_date === item.occurrence_date)
        );
        return [item, ...filtered];
      });
      startTodoAlarmSound();
      setSoundPlaying(true);
      scheduleNativeLocalAlarmsSync(500);
    };

    const onSpaceUpdated = () => {
      void fetchDueAlarms();
      scheduleNativeLocalAlarmsSync(500);
    };

    window.addEventListener('pj-todo-alarm-due', onTodoAlarmDue);
    window.addEventListener('pj-space-todo-refresh', onSpaceUpdated);

    const onSwMessage = (event: MessageEvent) => {
      if (event.data?.type === 'TODO_ALARM_UPDATED') {
        void fetchDueAlarms();
        scheduleNativeLocalAlarmsSync(400);
        onMutated?.();
      }
    };
    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.addEventListener('message', onSwMessage);
    }

    return () => {
      window.removeEventListener('pj-todo-alarm-due', onTodoAlarmDue);
      window.removeEventListener('pj-space-todo-refresh', onSpaceUpdated);
      if ('serviceWorker' in navigator) {
        navigator.serviceWorker.removeEventListener('message', onSwMessage);
      }
    };
  }, [user, fetchDueAlarms, onMutated]);

  const removeAlarmLocally = (eventId: number, occurrenceDate: string) => {
    setRingingAlarms((prev) => {
      const next = prev.filter(
        (x) => !(x.event_id === eventId && x.occurrence_date === occurrenceDate)
      );
      if (next.length === 0) {
        stopTodoAlarmSound();
        setSoundPlaying(false);
      }
      return next;
    });
  };

  const handleComplete = async (alarm: DueTodoAlarmItem) => {
    const key = `${alarm.event_id}:${alarm.occurrence_date}`;
    try {
      setBusyKey(key);
      await api.post(`/spaces/${alarm.space_id}/events/${alarm.event_id}/todo/complete`, {
        occurrenceDate: alarm.occurrence_date,
        completed: true,
      });
      void cancelNativeLocalAlarm(`todo:${alarm.event_id}:${alarm.occurrence_date}`);
      scheduleNativeLocalAlarmsSync(400);
      removeAlarmLocally(alarm.event_id, alarm.occurrence_date);
      onMutated?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleSnooze = async (alarm: DueTodoAlarmItem, preset: TodoSnoozePreset) => {
    const key = `${alarm.event_id}:${alarm.occurrence_date}`;
    try {
      setBusyKey(key);
      await api.post(`/spaces/${alarm.space_id}/events/${alarm.event_id}/todo/snooze`, {
        occurrenceDate: alarm.occurrence_date,
        preset,
      });
      scheduleNativeLocalAlarmsSync(300);
      removeAlarmLocally(alarm.event_id, alarm.occurrence_date);
      onMutated?.();
    } finally {
      setBusyKey(null);
    }
  };

  const handleMute = () => {
    stopTodoAlarmSound();
    setSoundPlaying(false);
  };

  const handleDismissCurrentRing = () => {
    for (const a of ringingAlarms) {
      dismissedKeysRef.current.add(makeAlarmCycleKey(a));
    }
    stopTodoAlarmSound();
    setSoundPlaying(false);
    setRingingAlarms([]);
  };

  const handleJump = (alarm: DueTodoAlarmItem) => {
    dismissedKeysRef.current.add(makeAlarmCycleKey(alarm));
    stopTodoAlarmSound();
    setSoundPlaying(false);
    setRingingAlarms([]);
    onJumpToEvent(alarm.space_id, alarm.event_id, alarm.occurrence_date);
  };

  if (!user || ringingAlarms.length === 0) return null;

  return (
    <Modal
      isOpen={ringingAlarms.length > 0}
      onClose={handleDismissCurrentRing}
      size="lg"
      title={
        <div className="flex items-center gap-2 text-rose-800">
          <BellRing className="w-5 h-5 text-rose-600 animate-bounce" />
          <span>
            {L(
              `할 일 마감 재촉 알람 (${ringingAlarms.length})`,
              `ToDo期限リマインド (${ringingAlarms.length})`,
              `Todo Overdue Alarm (${ringingAlarms.length})`
            )}
          </span>
        </div>
      }
    >
      <div className="space-y-3 pb-2 safe-bottom">
        <div className="space-y-2.5">
          {ringingAlarms.map((alarm) => {
            const rowKey = `${alarm.event_id}:${alarm.occurrence_date}`;
            const isBusy = busyKey === rowKey;
            const transKey = `pj-todo-alarm-${rowKey}`;
            const isTranslated = translator.isTranslated(transKey);
            const showTrans = translator.shouldShowButton(alarm.title, alarm.description);
            const dispTitle = translator.getText(transKey, 'title', alarm.title);
            const dispDesc = translator.getText(transKey, 'description', alarm.description);

            return (
              <div
                key={rowKey}
                className="p-3.5 rounded-xl bg-rose-50/80 border-2 border-rose-300 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="min-w-0 flex-1 space-y-1">
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className="px-2 py-0.5 rounded-full text-[10px] font-bold text-white"
                        style={{ backgroundColor: alarm.space_color }}
                      >
                        {alarm.space_name}
                      </span>
                      <span className="px-2 py-0.5 rounded-full bg-rose-600 text-white text-[10px] font-bold">
                        {formatTodoOverdueLabel(alarm.overdue_minutes, L)}
                      </span>
                      <span className="text-[10px] font-bold text-charcoal-600">
                        {formatTodoNagIntervalLabel(alarm.todo_nag_interval_minutes, L)}
                      </span>
                    </div>
                    <div className="text-sm font-bold text-charcoal-950 break-words">
                      {dispTitle}
                    </div>
                    <div className="text-[11px] text-charcoal-600">
                      {L(
                        `마감: ${alarm.deadline_date} ${alarm.deadline_time} (JST)`,
                        `期限: ${alarm.deadline_date} ${alarm.deadline_time} (JST)`,
                        `Due: ${alarm.deadline_date} ${alarm.deadline_time} JST`
                      )}
                      {' · '}
                      {alarm.todo_completion_mode === 'INDIVIDUAL'
                        ? L('각자 완료', '各自完了', 'Individual')
                        : L('공동 완료', '共同完了', 'Shared')}
                    </div>
                    {alarm.description && (
                      <p className="text-xs text-charcoal-700 whitespace-pre-wrap break-words pt-1 border-t border-rose-200/70">
                        {dispDesc}
                      </p>
                    )}
                  </div>

                  <div className="flex flex-col items-end gap-1 shrink-0">
                    <TranslateButton
                      visible={showTrans}
                      translated={isTranslated}
                      loading={translator.isTranslating(transKey)}
                      error={translator.getError(transKey)}
                      onClick={(e) => {
                        e.stopPropagation();
                        void translator.toggleTranslate(
                          transKey,
                          { title: alarm.title, description: alarm.description },
                          'shared-calendar-todo-alarm'
                        );
                      }}
                    />
                    <button
                      type="button"
                      onClick={() => handleJump(alarm)}
                      className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white hover:bg-ivory-100 border border-ivory-300 text-[11px] font-bold text-charcoal-700"
                    >
                      <ExternalLink className="w-3 h-3" />
                      {L('상세', '詳細', 'View')}
                    </button>
                  </div>
                </div>

                <div className="flex flex-wrap items-center gap-1.5 pt-2 border-t border-rose-200">
                  <button
                    type="button"
                    disabled={isBusy}
                    onClick={() => void handleComplete(alarm)}
                    className="inline-flex items-center gap-1.5 px-3.5 py-1.5 rounded-xl bg-emerald-700 hover:bg-emerald-800 text-white text-xs font-bold shadow-xs transition"
                  >
                    <Check className="w-3.5 h-3.5 stroke-[3]" />
                    {L('완료', '完了', 'Done')}
                  </button>

                  <span className="text-[11px] font-bold text-charcoal-500 inline-flex items-center gap-0.5 ml-1">
                    <AlarmClock className="w-3.5 h-3.5 text-amber-700" />
                  </span>
                  {(
                    [
                      ['10m', L('10분', '10分', '10m')],
                      ['30m', L('30분', '30分', '30m')],
                      ['60m', L('1시간', '1時間', '1h')],
                      ['tomorrow_9am', L('내일 09:00', '明日 09:00', 'Tomorrow 09:00')],
                    ] as Array<[TodoSnoozePreset, string]>
                  ).map(([preset, label]) => (
                    <button
                      key={preset}
                      type="button"
                      disabled={isBusy}
                      onClick={() => void handleSnooze(alarm, preset)}
                      className="px-2.5 py-1.5 rounded-lg bg-white hover:bg-amber-50 border border-amber-300 text-[11px] font-bold text-amber-950 transition"
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            );
          })}
        </div>

        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-ivory-200">
          <button
            type="button"
            onClick={() => {
              if (soundPlaying || isTodoAlarmSoundPlaying()) {
                handleMute();
              } else {
                startTodoAlarmSound();
                setSoundPlaying(true);
              }
            }}
            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-ivory-100 hover:bg-ivory-200 text-xs font-bold text-charcoal-800 transition"
          >
            {soundPlaying ? (
              <>
                <VolumeX className="w-4 h-4 text-rose-700" />
                <span>{L('소리 끄기', '消音', 'Mute Sound')}</span>
              </>
            ) : (
              <>
                <Volume2 className="w-4 h-4 text-forest-700" />
                <span>{L('알람음 다시 켜기', '音を鳴らす', 'Unmute')}</span>
              </>
            )}
          </button>

          <Button type="button" variant="secondary" onClick={handleDismissCurrentRing}>
            {L('닫기', '閉じる', 'Close')}
          </Button>
        </div>
      </div>
    </Modal>
  );
};
