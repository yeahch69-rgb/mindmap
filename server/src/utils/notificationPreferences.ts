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

export const NOTIFICATION_ITEM_IDS = [
  // 1. Todo Overdue Alarm
  'todo_alarm',
  // 2. Calendar & Anniversary Reminders
  'cal_rem_event',
  'cal_rem_sub_event',
  'cal_rem_anniversary',
  // 3. Shared Calendar Activity & Chat
  'cal_act_event_create',
  'cal_act_event_change',
  'cal_act_proposal',
  'cal_act_chat',
  'cal_act_todo_done',
  'cal_act_sub_event',
  // 4. Shared Notes & Checklists
  'thought_create',
  'thought_comment',
  'thought_checklist_assign',
  'thought_checklist_progress',
  'thought_complete_resolved',
  'thought_state_ack',
  // 5. Mindmap Deadlines & Idle Alerts
  'mm_due_eve',
  'mm_due_morning',
  'mm_due_timed',
  'mm_stale',
  'mm_turn_wait',
  // 6. Mindmap Collaboration & Turns
  'mm_project_turn',
  'mm_entry',
  'mm_revision',
  'mm_idea',
  'mm_structure',
  'mm_project_delete',
  // 7. Invites, Members & Shift Sync
  'member_invite_join',
  'member_approval',
  'member_leave_unlink',
  'shift_sync',
] as const;

export type NotificationItemId = (typeof NOTIFICATION_ITEM_IDS)[number];

export const NOTIFICATION_ITEM_TO_CATEGORY: Record<NotificationItemId, NotificationCategoryId> = {
  todo_alarm: 'todo_alarm',

  cal_rem_event: 'calendar_reminder',
  cal_rem_sub_event: 'calendar_reminder',
  cal_rem_anniversary: 'calendar_reminder',

  cal_act_event_create: 'calendar_activity',
  cal_act_event_change: 'calendar_activity',
  cal_act_proposal: 'calendar_activity',
  cal_act_chat: 'calendar_activity',
  cal_act_todo_done: 'calendar_activity',
  cal_act_sub_event: 'calendar_activity',

  thought_create: 'thoughts_activity',
  thought_comment: 'thoughts_activity',
  thought_checklist_assign: 'thoughts_activity',
  thought_checklist_progress: 'thoughts_activity',
  thought_complete_resolved: 'thoughts_activity',
  thought_state_ack: 'thoughts_activity',

  mm_due_eve: 'mindmap_deadline',
  mm_due_morning: 'mindmap_deadline',
  mm_due_timed: 'mindmap_deadline',
  mm_stale: 'mindmap_deadline',
  mm_turn_wait: 'mindmap_deadline',

  mm_project_turn: 'mindmap_activity',
  mm_entry: 'mindmap_activity',
  mm_revision: 'mindmap_activity',
  mm_idea: 'mindmap_activity',
  mm_structure: 'mindmap_activity',
  mm_project_delete: 'mindmap_activity',

  member_invite_join: 'membership_sync',
  member_approval: 'membership_sync',
  member_leave_unlink: 'membership_sync',
  shift_sync: 'membership_sync',
};

export const CATEGORY_DEFAULT_ITEM_ID: Record<NotificationCategoryId, NotificationItemId> = {
  todo_alarm: 'todo_alarm',
  calendar_reminder: 'cal_rem_event',
  calendar_activity: 'cal_act_event_create',
  thoughts_activity: 'thought_create',
  mindmap_deadline: 'mm_due_timed',
  mindmap_activity: 'mm_project_turn',
  membership_sync: 'member_invite_join',
};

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

export interface NotificationItemOverride {
  enabled?: boolean;
  customMode?: boolean;
  soundPreset?: NotificationSoundPreset;
  volume?: number;
  vibrate?: boolean;
  vibrationStrength?: VibrationStrength;
}

export type NotificationPreferencesMap = Record<
  NotificationCategoryId,
  NotificationCategoryPreference
> & {
  items?: Partial<Record<NotificationItemId, NotificationItemOverride>>;
};

export const DEFAULT_NOTIFICATION_PREFS: Record<
  NotificationCategoryId,
  NotificationCategoryPreference
> = {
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
const VALID_ITEM_SET = new Set<string>(NOTIFICATION_ITEM_IDS);
const VALID_PRESET_SET = new Set<string>(NOTIFICATION_SOUND_PRESETS);
const VALID_STRENGTH_SET = new Set<string>(VIBRATION_STRENGTHS);

export function isValidNotificationCategory(raw: unknown): raw is NotificationCategoryId {
  return typeof raw === 'string' && VALID_CATEGORY_SET.has(raw);
}

export function isValidNotificationItem(raw: unknown): raw is NotificationItemId {
  return typeof raw === 'string' && VALID_ITEM_SET.has(raw);
}

export function getCategoryForNotificationItem(itemId: NotificationItemId): NotificationCategoryId {
  return NOTIFICATION_ITEM_TO_CATEGORY[itemId] || 'calendar_activity';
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
    items: {},
  };
}

function sanitizeItemOverride(
  raw: unknown,
  parentPref: NotificationCategoryPreference
): NotificationItemOverride | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const rec = raw as Record<string, unknown>;
  const enabled = typeof rec.enabled === 'boolean' ? rec.enabled : true;
  const customMode = Boolean(rec.customMode);

  if (!customMode && enabled) {
    // Fully inheriting parent category & enabled -> no override entry needed
    return null;
  }

  const out: NotificationItemOverride = {};
  if (!enabled) out.enabled = false;
  if (customMode) {
    out.customMode = true;
    out.soundPreset =
      typeof rec.soundPreset === 'string' && VALID_PRESET_SET.has(rec.soundPreset)
        ? (rec.soundPreset as NotificationSoundPreset)
        : parentPref.soundPreset;
    out.volume =
      rec.volume !== undefined ? clampVolume(rec.volume, parentPref.volume) : parentPref.volume;
    out.vibrate = typeof rec.vibrate === 'boolean' ? rec.vibrate : parentPref.vibrate;
    out.vibrationStrength =
      typeof rec.vibrationStrength === 'string' && VALID_STRENGTH_SET.has(rec.vibrationStrength)
        ? (rec.vibrationStrength as VibrationStrength)
        : parentPref.vibrationStrength;
  }
  return out;
}

export function sanitizeNotificationPrefs(
  input: unknown,
  base?: NotificationPreferencesMap
): NotificationPreferencesMap {
  const start: NotificationPreferencesMap = base
    ? {
        todo_alarm: { ...base.todo_alarm },
        calendar_reminder: { ...base.calendar_reminder },
        calendar_activity: { ...base.calendar_activity },
        thoughts_activity: { ...base.thoughts_activity },
        mindmap_deadline: { ...base.mindmap_deadline },
        mindmap_activity: { ...base.mindmap_activity },
        membership_sync: { ...base.membership_sync },
        items: base.items ? { ...base.items } : {},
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

  if (obj.items !== undefined) {
    const nextItems: Partial<Record<NotificationItemId, NotificationItemOverride>> = {};
    if (obj.items && typeof obj.items === 'object' && !Array.isArray(obj.items)) {
      const rawItems = obj.items as Record<string, unknown>;
      for (const itemId of NOTIFICATION_ITEM_IDS) {
        if (itemId === 'todo_alarm') continue; // single-item category lives on start.todo_alarm
        const parentCat = getCategoryForNotificationItem(itemId);
        const sanitized = sanitizeItemOverride(rawItems[itemId], start[parentCat]);
        if (sanitized) {
          nextItems[itemId] = sanitized;
        }
      }
    }
    start.items = nextItems;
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

export function resolveEffectiveNotificationPref(
  prefs: NotificationPreferencesMap,
  itemId: NotificationItemId
): NotificationCategoryPreference {
  const catId = getCategoryForNotificationItem(itemId);
  const catPref = prefs[catId] || DEFAULT_NOTIFICATION_PREFS[catId];
  if (itemId === 'todo_alarm') {
    return { ...catPref };
  }
  const override = prefs.items?.[itemId];
  const enabled = catPref.enabled && override?.enabled !== false;
  if (!override?.customMode) {
    return {
      ...catPref,
      enabled,
    };
  }
  return {
    enabled,
    soundPreset: override.soundPreset ?? catPref.soundPreset,
    volume: override.volume ?? catPref.volume,
    vibrate: override.vibrate ?? catPref.vibrate,
    vibrationStrength: override.vibrationStrength ?? catPref.vibrationStrength,
  };
}

export function inferNotificationItem(input: {
  itemId?: NotificationItemId;
  category?: NotificationCategoryId;
  channelId?: string;
  tag?: string;
  requireInteraction?: boolean;
}): NotificationItemId {
  if (input.itemId && VALID_ITEM_SET.has(input.itemId)) {
    return input.itemId;
  }
  const tag = String(input.tag || '').toLowerCase();

  // 1. Todo Alarm
  if (
    input.channelId === 'mindsync_todo_alarm' ||
    input.requireInteraction ||
    tag.startsWith('space-todo-nag-') ||
    tag.startsWith('mindsync-test-alarm')
  ) {
    return 'todo_alarm';
  }

  // 2. Calendar & Anniversary Reminders
  if (tag.startsWith('space-cal-rem-')) return 'cal_rem_event';
  if (tag.startsWith('space-sub-rem-')) return 'cal_rem_sub_event';
  if (tag.startsWith('space-anniv-')) return 'cal_rem_anniversary';

  // 3. Shared Calendar Activity & Chat
  if (tag.startsWith('space-ev-chat-')) return 'cal_act_chat';
  if (tag.startsWith('space-prop-') || tag.startsWith('space-ev-confirm-')) {
    return 'cal_act_proposal';
  }
  if (tag.startsWith('space-todo-done-')) return 'cal_act_todo_done';
  if (tag.startsWith('space-sub-add-') || tag.startsWith('space-sub-upd-')) {
    return 'cal_act_sub_event';
  }
  if (
    tag.startsWith('space-ev-upd-') ||
    tag.startsWith('space-ev-mv-') ||
    tag.startsWith('space-ev-cp-')
  ) {
    return 'cal_act_event_change';
  }
  if (
    tag.startsWith('space-ev-add-') ||
    tag.startsWith('space-ev-') ||
    tag.startsWith('mm-to-ev-')
  ) {
    return 'cal_act_event_create';
  }

  // 4. Shared Notes & Checklists
  if (tag.startsWith('space-thought-cmt-') || tag.startsWith('space-thought-merge-')) {
    return 'thought_comment';
  }
  if (tag.startsWith('space-thought-assign-')) return 'thought_checklist_assign';
  if (tag.startsWith('space-thought-ci-add-') || tag.startsWith('space-thought-ci-toggle-')) {
    return 'thought_checklist_progress';
  }
  if (
    tag.startsWith('space-thought-res-') ||
    tag.startsWith('space-thought-done-') ||
    tag.startsWith('space-thought-all-done-')
  ) {
    return 'thought_complete_resolved';
  }
  if (tag.startsWith('space-thought-state-') || tag.startsWith('space-thought-ack-')) {
    return 'thought_state_ack';
  }
  if (tag.startsWith('space-thought-') || tag.startsWith('mm-to-thought-')) {
    return 'thought_create';
  }

  // 5. Mindmap Deadlines & Idle Alerts
  if (tag.startsWith('mindmap-due-eve-')) return 'mm_due_eve';
  if (tag.startsWith('mindmap-due-morning-')) return 'mm_due_morning';
  if (tag.startsWith('mindmap-due-1h-') || tag.startsWith('mindmap-due-now-')) {
    return 'mm_due_timed';
  }
  if (tag.startsWith('mindmap-stale-')) return 'mm_stale';
  if (tag.startsWith('mindmap-turn-wait-')) return 'mm_turn_wait';

  // 6. Mindmap Collaboration & Turns
  if (tag.startsWith('space-to-mm-idea-')) return 'mm_idea';
  if (tag.startsWith('space-to-mm-entry-')) return 'mm_entry';
  if (tag.startsWith('space-to-mm-')) return 'mm_project_turn';
  if (tag.startsWith('mindmap-')) {
    if (tag.includes('-deleted')) return 'mm_project_delete';
    if (tag.includes('-rev-req-') || tag.includes('-rev-resolve-') || tag.includes('-entry-rev-done-')) {
      return 'mm_revision';
    }
    if (tag.includes('-idea-')) return 'mm_idea';
    if (tag.includes('-mindmap-structure') || tag.includes('-inbox-')) return 'mm_structure';
    if (tag.includes('-entry-') || tag.includes('-cal-')) return 'mm_entry';
    return 'mm_project_turn';
  }

  // 7. Invites, Members & Shift Sync
  if (tag.startsWith('nygc-shift-sync-')) return 'shift_sync';
  if (tag.startsWith('collab-join-req-') || tag.startsWith('collab-join-rej-')) {
    return 'member_approval';
  }
  if (
    tag.startsWith('collab-rm-') ||
    tag.startsWith('collab-kicked-') ||
    tag.startsWith('collab-unlink-') ||
    tag.startsWith('space-leave-') ||
    tag.startsWith('space-removed-')
  ) {
    return 'member_leave_unlink';
  }
  if (
    tag.startsWith('space-invite-') ||
    tag.startsWith('space-join-') ||
    tag.startsWith('space-link-') ||
    tag.startsWith('collab-')
  ) {
    return 'member_invite_join';
  }

  if (input.category && VALID_CATEGORY_SET.has(input.category)) {
    return CATEGORY_DEFAULT_ITEM_ID[input.category];
  }
  return 'cal_act_event_create';
}

export function inferNotificationCategory(input: {
  itemId?: NotificationItemId;
  category?: NotificationCategoryId;
  channelId?: string;
  tag?: string;
  requireInteraction?: boolean;
}): NotificationCategoryId {
  if (input.category && VALID_CATEGORY_SET.has(input.category)) {
    return input.category;
  }
  return getCategoryForNotificationItem(inferNotificationItem(input));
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
