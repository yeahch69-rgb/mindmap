export const NOTIFICATION_CATEGORY_IDS = [
  'todo_alarm',
  'calendar_reminder',
  'calendar_activity',
  'thoughts_activity',
  'mindmap_deadline',
  'mindmap_activity',
  'membership_sync',
] as const;

export type NotificationCategoryId = (typeof NOTIFICATION_CATEGORY_IDS)[number];

export const NOTIFICATION_SOUND_PRESETS = [
  'default',
  'chime',
  'classic',
  'digital',
  'marimba',
  'urgent',
  'os_custom',
  'silent',
] as const;

export type NotificationSoundPreset = (typeof NOTIFICATION_SOUND_PRESETS)[number];

export const VIBRATION_STRENGTHS = ['weak', 'medium', 'strong'] as const;
export type VibrationStrength = (typeof VIBRATION_STRENGTHS)[number];

export interface NotificationCategoryPreference {
  enabled: boolean;
  soundPreset: NotificationSoundPreset;
  volume: number; // 0.1 .. 1.0
  vibrate: boolean;
  vibrationStrength: VibrationStrength;
}

export type NotificationPreferencesMap = Record<
  NotificationCategoryId,
  NotificationCategoryPreference
>;

export const DEFAULT_NOTIFICATION_PREFS: NotificationPreferencesMap = {
  todo_alarm: {
    enabled: true,
    soundPreset: 'chime',
    volume: 0.85,
    vibrate: true,
    vibrationStrength: 'strong',
  },
  calendar_reminder: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.8,
    vibrate: true,
    vibrationStrength: 'medium',
  },
  calendar_activity: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.75,
    vibrate: true,
    vibrationStrength: 'medium',
  },
  thoughts_activity: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.75,
    vibrate: true,
    vibrationStrength: 'medium',
  },
  mindmap_deadline: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.8,
    vibrate: true,
    vibrationStrength: 'medium',
  },
  mindmap_activity: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.75,
    vibrate: true,
    vibrationStrength: 'weak',
  },
  membership_sync: {
    enabled: true,
    soundPreset: 'default',
    volume: 0.75,
    vibrate: true,
    vibrationStrength: 'weak',
  },
};

export interface NotificationCategoryMeta {
  id: NotificationCategoryId;
  titleKo: string;
  titleJa: string;
  titleEn: string;
  descKo: string;
  descJa: string;
  descEn: string;
  accent: 'rose' | 'forest' | 'amber' | 'sky' | 'violet';
}

export const NOTIFICATION_CATEGORY_META: NotificationCategoryMeta[] = [
  {
    id: 'todo_alarm',
    titleKo: '할 일 마감 재촉 알람',
    titleJa: 'ToDo期限リマインド',
    titleEn: 'Todo Overdue Alarm',
    descKo: '마감 초과 할 일의 백그라운드·잠금화면 반복 재촉 알람 (앱 실행 중엔 무음 팝업)',
    descJa: '期限超過ToDoのバックグラウンド・ロック画面反復アラーム（アプリ起動中は無音）',
    descEn: 'Background & lockscreen repeating alarms for overdue todos (silent while in-app)',
    accent: 'rose',
  },
  {
    id: 'calendar_reminder',
    titleKo: '일정 · 소일정 · 기념일 리마인더',
    titleJa: '予定・小予定・記念日リマインダー',
    titleEn: 'Calendar & Anniversary Reminders',
    descKo: '일정 사전/지정 알림, 소일정 리마인더, 기념일 D-N / D-Day 오전 알림',
    descJa: '予定の事前/指定通知、小予定リマインダー、記念日 D-N / 当日通知',
    descEn: 'Scheduled event alerts, sub-event reminders, and anniversary D-Day notices',
    accent: 'amber',
  },
  {
    id: 'calendar_activity',
    titleKo: '공유 캘린더 활동 · 대화',
    titleJa: '共有カレンダーの活動・チャット',
    titleEn: 'Shared Calendar Activity & Chat',
    descKo: '일정·소일정 등록/수정/이동/복사/확정, 할 일 완료, 일정 대화, 일정 제안',
    descJa: '予定・小予定の追加/変更/確定、ToDo完了、予定チャット、日程提案',
    descEn: 'Event & sub-event updates, todo completions, event chat, and proposals',
    accent: 'forest',
  },
  {
    id: 'thoughts_activity',
    titleKo: '공유 메모장 · 체크리스트',
    titleJa: '共有メモ・チェックリスト',
    titleEn: 'Shared Notes & Checklists',
    descKo: '새 메모, 댓글, 확인했어요, 체크리스트 담당 배정·완료, 상태 변경·병합',
    descJa: '新規メモ、コメント、確認済み、チェックリスト担当・完了、状態変更・統合',
    descEn: 'New notes, comments, acknowledgements, checklist assignments & completions',
    accent: 'sky',
  },
  {
    id: 'mindmap_deadline',
    titleKo: '마인드맵 마감 · 방치 · 대기 알림',
    titleJa: 'マインドマップ期限・放置・待機通知',
    titleEn: 'Mindmap Deadlines & Idle Alerts',
    descKo: '마감 전날(20시)/당일(08시)/1시간 전/정시, 장기 방치(D+N), 턴 대기 기한 초과',
    descJa: '期限前日(20時)/当日(08時)/1時間前/定時、長期放置、ターン待機超過',
    descEn: 'Eve/morning/1h/exact due dates, stale project alerts, and turn-wait expiry',
    accent: 'amber',
  },
  {
    id: 'mindmap_activity',
    titleKo: '마인드맵 협업 · 턴 · 기록',
    titleJa: 'マインドマップ共同作業・ターン',
    titleEn: 'Mindmap Collaboration & Turns',
    descKo: '턴 넘김, 기록·진행상황·아이디어 추가, 수정 요청/해결, 보류·재개·완료·삭제',
    descJa: 'ターン引継ぎ、記録・進捗・アイデア追加、修正依頼/解決、保留・再開・完了',
    descEn: 'Turn passes, new logs/ideas, revision requests, and project status changes',
    accent: 'violet',
  },
  {
    id: 'membership_sync',
    titleKo: '초대 · 멤버 변동 · 시프트 연동',
    titleJa: '招待・メンバー変更・シフト連携',
    titleEn: 'Invites, Members & Shift Sync',
    descKo: '스페이스·프로젝트 초대/승인/거절/합류/탈퇴·연결 해제, NYGC 시프트 자동 동기화',
    descJa: 'スペース・プロジェクト招待/承認/拒否/参加/退室、NYGCシフト自動同期',
    descEn: 'Space & project invitations, join approvals, removals, and NYGC shift sync',
    accent: 'forest',
  },
];

export interface SoundPresetOption {
  id: NotificationSoundPreset;
  labelKo: string;
  labelJa: string;
  labelEn: string;
  androidOnly?: boolean;
}

export const NOTIFICATION_SOUND_PRESET_OPTIONS: SoundPresetOption[] = [
  { id: 'default', labelKo: '기본 알림음', labelJa: '標準通知音', labelEn: 'Default Chime' },
  { id: 'chime', labelKo: '부드러운 차임', labelJa: 'ソフトチャイム', labelEn: 'Soft Chime' },
  { id: 'classic', labelKo: '클래식 벨', labelJa: 'クラシックベル', labelEn: 'Classic Bell' },
  { id: 'digital', labelKo: '디지털 비프', labelJa: 'デジタルビープ', labelEn: 'Digital Beep' },
  { id: 'marimba', labelKo: '경쾌한 마림바', labelJa: 'マリンバ', labelEn: 'Marimba' },
  { id: 'urgent', labelKo: '강한 재촉음', labelJa: '強調アラーム', labelEn: 'Urgent Alert' },
  {
    id: 'os_custom',
    labelKo: '기기 커스텀음(MP3)',
    labelJa: '端末カスタム音',
    labelEn: 'Device Custom',
    androidOnly: true,
  },
  { id: 'silent', labelKo: '무음', labelJa: '無音', labelEn: 'Silent' },
];

export const VIBRATION_STRENGTH_OPTIONS: Array<{
  id: VibrationStrength;
  labelKo: string;
  labelJa: string;
  labelEn: string;
}> = [
  { id: 'weak', labelKo: '약', labelJa: '弱', labelEn: 'Weak' },
  { id: 'medium', labelKo: '중', labelJa: '中', labelEn: 'Medium' },
  { id: 'strong', labelKo: '강', labelJa: '強', labelEn: 'Strong' },
];

const VALID_PRESET_SET = new Set<string>(NOTIFICATION_SOUND_PRESETS);
const VALID_STRENGTH_SET = new Set<string>(VIBRATION_STRENGTHS);

export function cloneDefaultNotificationPrefs(): NotificationPreferencesMap {
  return {
    todo_alarm: { ...DEFAULT_NOTIFICATION_PREFS.todo_alarm },
    calendar_reminder: { ...DEFAULT_NOTIFICATION_PREFS.calendar_reminder },
    calendar_activity: { ...DEFAULT_NOTIFICATION_PREFS.calendar_activity },
    thoughts_activity: { ...DEFAULT_NOTIFICATION_PREFS.thoughts_activity },
    mindmap_deadline: { ...DEFAULT_NOTIFICATION_PREFS.mindmap_deadline },
    mindmap_activity: { ...DEFAULT_NOTIFICATION_PREFS.mindmap_activity },
    membership_sync: { ...DEFAULT_NOTIFICATION_PREFS.membership_sync },
  };
}

export function sanitizeNotificationPrefs(input?: unknown): NotificationPreferencesMap {
  const out = cloneDefaultNotificationPrefs();
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return out;
  }
  const obj = input as Record<string, unknown>;
  for (const id of NOTIFICATION_CATEGORY_IDS) {
    const raw = obj[id];
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) continue;
    const rec = raw as Record<string, unknown>;
    const def = out[id];
    const numVol = Number(rec.volume);
    out[id] = {
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : def.enabled,
      soundPreset:
        typeof rec.soundPreset === 'string' && VALID_PRESET_SET.has(rec.soundPreset)
          ? (rec.soundPreset as NotificationSoundPreset)
          : def.soundPreset,
      volume: Number.isFinite(numVol)
        ? Math.round(Math.min(1, Math.max(0.1, numVol)) * 100) / 100
        : def.volume,
      vibrate: typeof rec.vibrate === 'boolean' ? rec.vibrate : def.vibrate,
      vibrationStrength:
        typeof rec.vibrationStrength === 'string' && VALID_STRENGTH_SET.has(rec.vibrationStrength)
          ? (rec.vibrationStrength as VibrationStrength)
          : def.vibrationStrength,
    };
  }
  return out;
}

export function getSoundPresetLabel(
  preset: NotificationSoundPreset,
  L: (ko: string, ja: string, en: string) => string
): string {
  const found = NOTIFICATION_SOUND_PRESET_OPTIONS.find((o) => o.id === preset);
  if (!found) return preset;
  return L(found.labelKo, found.labelJa, found.labelEn);
}

export function getVibrationStrengthLabel(
  strength: VibrationStrength,
  L: (ko: string, ja: string, en: string) => string
): string {
  const found = VIBRATION_STRENGTH_OPTIONS.find((o) => o.id === strength);
  if (!found) return strength;
  return L(found.labelKo, found.labelJa, found.labelEn);
}
