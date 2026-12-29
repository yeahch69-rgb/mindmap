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

const VALID_CATEGORY_SET = new Set<string>(NOTIFICATION_CATEGORY_IDS);
const VALID_PRESET_SET = new Set<string>(NOTIFICATION_SOUND_PRESETS);
const VALID_STRENGTH_SET = new Set<string>(VIBRATION_STRENGTHS);

export function isValidNotificationCategory(raw: unknown): raw is NotificationCategoryId {
  return typeof raw === 'string' && VALID_CATEGORY_SET.has(raw);
}

function clampVolume(raw: unknown, fallback: number): number {
  const num = Number(raw);
  if (!Number.isFinite(num)) return fallback;
  const clamped = Math.min(1, Math.max(0.1, num));
  return Math.round(clamped * 100) / 100;
}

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

export function sanitizeNotificationPrefs(
  input: unknown,
  base?: NotificationPreferencesMap
): NotificationPreferencesMap {
  const start = base
    ? {
        todo_alarm: { ...base.todo_alarm },
        calendar_reminder: { ...base.calendar_reminder },
        calendar_activity: { ...base.calendar_activity },
        thoughts_activity: { ...base.thoughts_activity },
        mindmap_deadline: { ...base.mindmap_deadline },
        mindmap_activity: { ...base.mindmap_activity },
        membership_sync: { ...base.membership_sync },
      }
    : cloneDefaultNotificationPrefs();

  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return start;
  }

  const obj = input as Record<string, unknown>;
  for (const catId of NOTIFICATION_CATEGORY_IDS) {
    const rawCat = obj[catId];
    if (!rawCat || typeof rawCat !== 'object' || Array.isArray(rawCat)) continue;
    const rec = rawCat as Record<string, unknown>;
    const cur = start[catId];

    start[catId] = {
      enabled: typeof rec.enabled === 'boolean' ? rec.enabled : cur.enabled,
      soundPreset:
        typeof rec.soundPreset === 'string' && VALID_PRESET_SET.has(rec.soundPreset)
          ? (rec.soundPreset as NotificationSoundPreset)
          : cur.soundPreset,
      volume: rec.volume !== undefined ? clampVolume(rec.volume, cur.volume) : cur.volume,
      vibrate: typeof rec.vibrate === 'boolean' ? rec.vibrate : cur.vibrate,
      vibrationStrength:
        typeof rec.vibrationStrength === 'string' && VALID_STRENGTH_SET.has(rec.vibrationStrength)
          ? (rec.vibrationStrength as VibrationStrength)
          : cur.vibrationStrength,
    };
  }

  return start;
}

export function parseNotificationPrefs(raw: unknown): NotificationPreferencesMap {
  if (!raw) return cloneDefaultNotificationPrefs();
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return cloneDefaultNotificationPrefs();
    try {
      return sanitizeNotificationPrefs(JSON.parse(trimmed));
    } catch {
      return cloneDefaultNotificationPrefs();
    }
  }
  return sanitizeNotificationPrefs(raw);
}

export function inferNotificationCategory(input: {
  category?: NotificationCategoryId;
  channelId?: string;
  tag?: string;
  requireInteraction?: boolean;
}): NotificationCategoryId {
  if (input.category && VALID_CATEGORY_SET.has(input.category)) {
    return input.category;
  }
  const tag = String(input.tag || '').toLowerCase();

  if (
    input.channelId === 'mindsync_todo_alarm' ||
    input.requireInteraction ||
    tag.startsWith('space-todo-nag-') ||
    tag.startsWith('mindsync-test-alarm')
  ) {
    return 'todo_alarm';
  }
  if (
    tag.startsWith('space-cal-rem-') ||
    tag.startsWith('space-sub-rem-') ||
    tag.startsWith('space-anniv-')
  ) {
    return 'calendar_reminder';
  }
  if (tag.startsWith('space-thought-') || tag.startsWith('mm-to-thought-')) {
    return 'thoughts_activity';
  }
  if (
    tag.startsWith('space-ev-') ||
    tag.startsWith('space-sub-') ||
    tag.startsWith('space-todo-done-') ||
    tag.startsWith('space-prop-') ||
    tag.startsWith('mm-to-ev-')
  ) {
    return 'calendar_activity';
  }
  if (
    tag.startsWith('mindmap-due-') ||
    tag.startsWith('mindmap-stale-') ||
    tag.startsWith('mindmap-turn-wait-')
  ) {
    return 'mindmap_deadline';
  }
  if (tag.startsWith('mindmap-') || tag.startsWith('space-to-mm-')) {
    return 'mindmap_activity';
  }
  if (
    tag.startsWith('space-invite-') ||
    tag.startsWith('space-join-') ||
    tag.startsWith('space-link-') ||
    tag.startsWith('space-leave-') ||
    tag.startsWith('space-removed-') ||
    tag.startsWith('collab-') ||
    tag.startsWith('nygc-shift-sync-')
  ) {
    return 'membership_sync';
  }

  return 'calendar_activity';
}

export function getWebPushVibratePattern(
  pref: NotificationCategoryPreference,
  isAlarm: boolean
): number[] | undefined {
  if (!pref.vibrate) return [];
  if (isAlarm) {
    if (pref.vibrationStrength === 'weak') return [120, 120, 120];
    if (pref.vibrationStrength === 'medium') return [220, 110, 220, 110, 320];
    return [350, 120, 350, 120, 550, 140, 350];
  }
  if (pref.vibrationStrength === 'weak') return [65];
  if (pref.vibrationStrength === 'medium') return [150, 80, 150];
  return [260, 90, 260, 90, 320];
}
