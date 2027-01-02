import https from 'node:https';
import webpush from 'web-push';
import { db } from '../db/database.js';
import { scheduleCloudBackup } from '../db/cloudSync.js';
import {
  AndroidNotificationChannelId,
  sendFcmPushToUsersDetailed,
} from './fcmPush.js';
import {
  getCategoryForNotificationItem,
  getWebPushVibratePattern,
  inferNotificationItem,
  NotificationCategoryId,
  NotificationItemId,
  parseNotificationPrefs,
  resolveEffectiveNotificationPref,
} from './notificationPreferences.js';
import {
  getJstDateStr,
  getJstDateStrWithDayOffset,
  getJstDateTimeShortStr,
  getJstDateTimeStr,
  getJstTimeStr,
} from './jstTime.js';
import {
  addDaysYmd,
  diffDaysYmd as diffSignedDaysYmd,
  expandAnniversariesForRange,
  normalizeReminderDays,
  SpaceAnniversaryRecord,
} from './anniversaryLunar.js';
import {
  addDaysYmdCalendar,
  eventOccursOnDate,
  findDueEventReminders,
  findDueSubEventReminders,
  formatOffsetTimeReminderLocalized,
  formatRelativeReminderLocalized,
  parseReminderTimeMinutes,
  resolveStoredEventReminders,
  ymdToEpochMinutes,
} from './sharedEventReminders.js';
import {
  computeOccurrenceDeadline,
  findActiveOverdueOccurrence,
  formatOverdueDurationLocalized,
  isInTodoQuietHours,
  normalizeTodoCompletionMode,
  normalizeTodoNagInterval,
  parseJstDateTimeToEpochMin,
  signTodoActionToken,
  TODO_QUIET_END_MIN,
  TODO_QUIET_START_MIN,
} from './sharedTodoAlarm.js';
import { broadcastTodoAlarmToUser } from './spaceRealtime.js';
import { JWT_SECRET } from '../middleware/auth.js';

const pushHttpsAgent = new https.Agent({
  keepAlive: true,
  keepAliveMsecs: 30000,
  maxSockets: 20,
  maxFreeSockets: 10,
});

const PUSH_REQUEST_OPTIONS: webpush.RequestOptions = {
  urgency: 'high',
  TTL: 86400,
  timeout: 10000,
  agent: pushHttpsAgent,
};

let cachedPublicKey = '';
let pushInitialized = false;

export function initWebPush() {
  let publicKey = process.env.VAPID_PUBLIC_KEY?.trim() || '';
  let privateKey = process.env.VAPID_PRIVATE_KEY?.trim() || '';

  if (!publicKey || !privateKey) {
    const pubRow = db.prepare("SELECT value FROM app_settings WHERE key = 'vapid_public_key'").get() as { value: string } | undefined;
    const privRow = db.prepare("SELECT value FROM app_settings WHERE key = 'vapid_private_key'").get() as { value: string } | undefined;
    if (pubRow?.value && privRow?.value) {
      publicKey = pubRow.value;
      privateKey = privRow.value;
    } else {
      const generated = webpush.generateVAPIDKeys();
      publicKey = generated.publicKey;
      privateKey = generated.privateKey;
      db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('vapid_public_key', ?)").run(publicKey);
      db.prepare("INSERT OR REPLACE INTO app_settings (key, value) VALUES ('vapid_private_key', ?)").run(privateKey);
    }
  }

  cachedPublicKey = publicKey;
  try {
    webpush.setVapidDetails(
      process.env.VAPID_SUBJECT || 'mailto:noreply@project-mindmap.local',
      publicKey,
      privateKey
    );
    pushInitialized = true;
  } catch (err: any) {
    console.warn('Web Push VAPID setup warning:', err?.message || err);
  }
}

export function getPublicVapidKey(): string {
  if (!cachedPublicKey) {
    initWebPush();
  }
  return cachedPublicKey;
}

export interface PushNotificationAction {
  action: string;
  titleKo: string;
  titleJa: string;
  titleEn: string;
}

export interface PushNotificationPayload {
  category?: NotificationCategoryId;
  itemId?: NotificationItemId;
  fcmCategoryKey?: string;
  bypassItemFilter?: boolean;
  title?: string;
  body?: string;
  titleKo?: string;
  bodyKo?: string;
  titleJa?: string;
  bodyJa?: string;
  titleEn?: string;
  bodyEn?: string;
  url?: string;
  tag?: string;
  projectId?: number;
  vibrate?: number[];
  requireInteraction?: boolean;
  renotify?: boolean;
  actions?: PushNotificationAction[];
  extraData?: Record<string, unknown>;
  resolveExtraDataForLanguage?: (lang: string) => Record<string, unknown>;
  channelId?: AndroidNotificationChannelId;
}

export interface PushDispatchResult {
  totalSent: number;
  webSent: number;
  fcmSent: number;
  fcmAttempted: number;
  fcmErrors: string[];
  fcmConfigured: boolean;
  fcmProjectId: string | null;
}

export function getTodoActionSecret(): string {
  return process.env.JWT_SECRET || JWT_SECRET || 'project-journal-todo-action-secret';
}

function resolveLocalizedPush(payload: PushNotificationPayload, lang?: string | null): { title: string; body: string } {
  if (lang === 'ja') {
    return {
      title: payload.titleJa || payload.titleKo || payload.title || '',
      body: payload.bodyJa || payload.bodyKo || payload.body || '',
    };
  }
  if (lang === 'en') {
    return {
      title: payload.titleEn || payload.titleKo || payload.title || '',
      body: payload.bodyEn || payload.bodyKo || payload.body || '',
    };
  }
  return {
    title: payload.titleKo || payload.title || payload.titleEn || payload.titleJa || '',
    body: payload.bodyKo || payload.body || payload.bodyEn || payload.bodyJa || '',
  };
}

export async function sendPushToUsersDetailed(
  userIds: number[],
  payload: PushNotificationPayload
): Promise<PushDispatchResult> {
  if (!pushInitialized) initWebPush();
  const uniqueIds = Array.from(new Set(userIds.map(Number).filter((id) => Number.isInteger(id) && id > 0)));
  if (uniqueIds.length === 0) {
    return {
      totalSent: 0,
      webSent: 0,
      fcmSent: 0,
      fcmAttempted: 0,
      fcmErrors: [],
      fcmConfigured: false,
      fcmProjectId: null,
    };
  }

  const targetUrl = payload.url || (payload.projectId ? `/?project=${payload.projectId}` : '/');
  const tag = payload.tag || 'mindsync-alert';
  const channelId: AndroidNotificationChannelId =
    payload.channelId ||
    (payload.requireInteraction || tag.includes('todo-nag')
      ? 'mindsync_todo_alarm'
      : 'mindsync_general');
  const itemId = inferNotificationItem({
    itemId: payload.itemId,
    category: payload.category,
    channelId,
    tag,
    requireInteraction: payload.requireInteraction,
  });
  const category = payload.category || getCategoryForNotificationItem(itemId);
  const isAlarm =
    channelId === 'mindsync_todo_alarm' || category === 'todo_alarm' || itemId === 'todo_alarm';

  const placeholders = uniqueIds.map(() => '?').join(',');
  const rawSubs = db
    .prepare(`
      SELECT s.id, s.endpoint, s.p256dh, s.auth, COALESCE(u.language, 'ko') as language, u.notification_prefs_json
      FROM push_subscriptions s
      INNER JOIN users u ON u.id = s.user_id
      WHERE s.user_id IN (${placeholders}) AND COALESCE(u.push_enabled, 1) = 1
    `)
    .all(...uniqueIds) as Array<{
      id: number;
      endpoint: string;
      p256dh: string;
      auth: string;
      language: string;
      notification_prefs_json: string | null;
    }>;

  const subs = rawSubs
    .map((sub) => {
      const parsed = parseNotificationPrefs(sub.notification_prefs_json);
      const effectivePref = payload.bypassItemFilter
        ? parsed[category]
        : resolveEffectiveNotificationPref(parsed, itemId);
      return { ...sub, effectivePref };
    })
    .filter((sub) => sub.effectivePref.enabled);

  let webSentCount = 0;
  const webPushTask =
    subs.length > 0
      ? Promise.all(
          subs.map(async (sub) => {
            const resolved = resolveLocalizedPush(payload, sub.language);
            const resolvedActions =
              Array.isArray(payload.actions) && payload.actions.length > 0
                ? payload.actions.map((a) => ({
                    action: a.action,
                    title:
                      sub.language === 'ja'
                        ? a.titleJa
                        : sub.language === 'en'
                          ? a.titleEn
                          : a.titleKo,
                  }))
                : undefined;
            const vibrate = getWebPushVibratePattern(sub.effectivePref, isAlarm);
            const silent = sub.effectivePref.soundPreset === 'silent' && !sub.effectivePref.vibrate;
            const bodyStr = JSON.stringify({
              title: resolved.title,
              body: resolved.body,
              icon: '/icons/icon-192.png',
              badge: '/icons/icon-192.png',
              vibrate,
              silent,
              requireInteraction: payload.requireInteraction,
              renotify: payload.renotify,
              actions: resolvedActions,
              data: {
                url: targetUrl,
                projectId: payload.projectId,
                tag,
                category,
                itemId,
                ...(payload.extraData || {}),
              },
            });
            try {
              await webpush.sendNotification(
                {
                  endpoint: sub.endpoint,
                  keys: { p256dh: sub.p256dh, auth: sub.auth },
                },
                bodyStr,
                PUSH_REQUEST_OPTIONS
              );
              webSentCount += 1;
            } catch (err: any) {
              const statusCode = err?.statusCode;
              if (statusCode === 404 || statusCode === 410) {
                db.prepare('DELETE FROM push_subscriptions WHERE id = ?').run(sub.id);
              }
            }
          })
        )
      : Promise.resolve();

  const fcmTask = sendFcmPushToUsersDetailed(uniqueIds, {
    category,
    itemId,
    fcmCategoryKey: payload.fcmCategoryKey,
    bypassItemFilter: payload.bypassItemFilter,
    channelId,
    url: targetUrl,
    tag,
    extraData: {
      ...(payload.projectId ? { projectId: payload.projectId } : {}),
      ...(payload.extraData || {}),
    },
    resolveForLanguage: (lang) => resolveLocalizedPush(payload, lang),
    resolveExtraDataForLanguage: payload.resolveExtraDataForLanguage,
  });

  const [, fcmRes] = await Promise.all([webPushTask, fcmTask]);
  return {
    totalSent: webSentCount + fcmRes.sent,
    webSent: webSentCount,
    fcmSent: fcmRes.sent,
    fcmAttempted: fcmRes.attempted,
    fcmErrors: fcmRes.errors,
    fcmConfigured: fcmRes.fcmConfigured,
    fcmProjectId: fcmRes.projectId,
  };
}

export async function sendPushToUsers(userIds: number[], payload: PushNotificationPayload): Promise<number> {
  const res = await sendPushToUsersDetailed(userIds, payload);
  return res.totalSent;
}

function diffJstDays(fromYmd: string, toYmd: string): number {
  const [fy, fm, fd] = String(fromYmd || '').slice(0, 10).split('-').map(Number);
  const [ty, tm, td] = String(toYmd || '').slice(0, 10).split('-').map(Number);
  if (!fy || !fm || !fd || !ty || !tm || !td) return 0;
  const fromMs = Date.UTC(fy, fm - 1, fd);
  const toMs = Date.UTC(ty, tm - 1, td);
  return Math.max(0, Math.floor((toMs - fromMs) / (24 * 60 * 60 * 1000)));
}

function parseMinutes(hhmm: string | null | undefined): number | null {
  const m = String(hhmm || '').trim().match(/^(\d{1,2}):(\d{2})$/);
  if (!m) return null;
  const h = Number(m[1]);
  const min = Number(m[2]);
  if (h < 0 || h > 23 || min < 0 || min > 59) return null;
  return h * 60 + min;
}

function hasPushLog(dedupKey: string): boolean {
  const row = db
    .prepare('SELECT 1 FROM journal_push_sent_log WHERE dedup_key = ?')
    .get(dedupKey);
  return Boolean(row);
}

function recordPushLog(dedupKey: string, nowJst: string): void {
  db.prepare(
    'INSERT OR IGNORE INTO journal_push_sent_log (dedup_key, sent_at) VALUES (?, ?)'
  ).run(dedupKey, nowJst);
}

function pruneOldPushLogs(): void {
  const cutoff = `${getJstDateStrWithDayOffset(-7)} 00:00:00`;
  db.prepare('DELETE FROM journal_push_sent_log WHERE sent_at < ?').run(cutoff);
}

function truncateText(text: string, maxLen = 36): string {
  const clean = String(text || '').replace(/\s+/g, ' ').trim();
  if (clean.length <= maxLen) return clean;
  return `${clean.slice(0, maxLen - 1)}…`;
}

function getProjectParticipants(project: any): number[] {
  const memberRows =
    project.mode === 'COLLAB'
      ? (db
          .prepare('SELECT user_id FROM journal_project_members WHERE project_id = ?')
          .all(Number(project.id)) as Array<{ user_id: number }>)
      : [];
  return Array.from(
    new Set([Number(project.created_by), ...memberRows.map((m) => Number(m.user_id))])
  ).filter((id) => id > 0);
}

function getTurnHolderUserIds(project: any): number[] {
  if (project.mode !== 'COLLAB') {
    return [Number(project.created_by)].filter((id) => id > 0);
  }
  const memberRows = db
    .prepare('SELECT user_id FROM journal_project_members WHERE project_id = ?')
    .all(Number(project.id)) as Array<{ user_id: number }>;
  const memberIds = memberRows.map((m) => Number(m.user_id)).filter((id) => id > 0);

  if (project.active_turn_user_id) {
    const activeId = Number(project.active_turn_user_id);
    if (activeId === Number(project.created_by) || memberIds.includes(activeId)) {
      return [activeId];
    }
  }
  if (project.turn_state === 'THEIR_TURN') {
    const others = memberIds.filter((id) => id !== Number(project.created_by));
    if (others.length > 0) return Array.from(new Set(others));
  }
  return [Number(project.created_by)].filter((id) => id > 0);
}

async function sendBatchedDeadlinePush(
  project: any,
  targetUserIds: number[],
  entries: any[],
  targetDate: string,
  kind: 'eve' | 'morning',
  nowJst: string
) {
  const dedupKey = `due:${kind}:${project.id}:${targetDate}`;
  if (hasPushLog(dedupKey)) return;

  const items: string[] = [];
  if (
    project.next_action &&
    project.next_action_date &&
    String(project.next_action_date).slice(0, 10) === targetDate
  ) {
    items.push(`다음 할 일: ${truncateText(project.next_action, 28)}`);
  }
  for (const entry of entries) {
    if (String(entry.due_date || '').slice(0, 10) !== targetDate) continue;
    const timeLabel = entry.due_time ? ` (${entry.due_time})` : '';
    items.push(`${truncateText(entry.content, 28)}${timeLabel}`);
  }
  if (items.length === 0) return;

  const dayPrefix = kind === 'eve' ? `🌙 내일(${targetDate}) 마감` : `☀️ 오늘(${targetDate}) 마감`;
  const summary =
    items.length === 1
      ? `${dayPrefix} · ${items[0]}`
      : `${dayPrefix} (${items.length}건) · ${items[0]} 외 ${items.length - 1}건`;

  const sent = await sendPushToUsers(targetUserIds, {
    title: `📌 ${project.title}`,
    body: summary,
    projectId: Number(project.id),
    tag: `mindmap-due-${kind}-${project.id}-${targetDate}`,
  });
  if (sent > 0) {
    recordPushLog(dedupKey, nowJst);
  }
}

async function sendTimedEntryReminders(
  project: any,
  targetUserIds: number[],
  entries: any[],
  todayJst: string,
  nowMin: number,
  nowJst: string
) {
  for (const entry of entries) {
    if (String(entry.due_date || '').slice(0, 10) !== todayJst || !entry.due_time) continue;
    const dueMin = parseMinutes(entry.due_time);
    if (dueMin === null) continue;
    const diffMin = dueMin - nowMin;

    if (diffMin > 0 && diffMin <= 60) {
      const key = `due-1h:entry:${entry.id}:${todayJst}:${entry.due_time}`;
      if (!hasPushLog(key)) {
        const sent = await sendPushToUsers(targetUserIds, {
          title: `📌 ${project.title}`,
          body: `⏳ 마감 1시간 전 (${entry.due_time}): ${truncateText(entry.content, 40)}`,
          projectId: Number(project.id),
          tag: `mindmap-due-1h-${entry.id}`,
        });
        if (sent > 0) recordPushLog(key, nowJst);
      }
    } else if (diffMin <= 0 && diffMin >= -15) {
      const key = `due-now:entry:${entry.id}:${todayJst}:${entry.due_time}`;
      if (!hasPushLog(key)) {
        const sent = await sendPushToUsers(targetUserIds, {
          title: `📌 ${project.title}`,
          body: `⏰ 마감 시각 (${entry.due_time}): ${truncateText(entry.content, 40)}`,
          projectId: Number(project.id),
          tag: `mindmap-due-now-${entry.id}`,
        });
        if (sent > 0) recordPushLog(key, nowJst);
      }
    }
  }
}

async function sendTurnWaitOverdueReminders(todayJst: string, nowJst: string) {
  const overdueWaits = db
    .prepare(`
      SELECT w.id, w.project_id, w.watcher_user_id, w.wait_days, w.started_at, w.target_date, w.target_name,
             p.title, p.mode, p.turn_state, p.active_turn_user_id, p.partner_name, p.created_by,
             (SELECT COUNT(*) FROM journal_project_members m WHERE m.project_id = p.id) as member_count
      FROM journal_turn_waits w
      INNER JOIN journal_projects p ON p.id = w.project_id
      WHERE w.notified_at IS NULL
        AND p.turn_state NOT IN ('DONE', 'HOLD')
        AND w.target_date <= ?
    `)
    .all(todayJst) as any[];

  for (const w of overdueWaits) {
    const watcherId = Number(w.watcher_user_id);
    if (!watcherId || watcherId <= 0) continue;

    const hasAppMembers = w.mode === 'COLLAB' && Number(w.member_count) > 0;
    const activeTurnId = w.active_turn_user_id ? Number(w.active_turn_user_id) : Number(w.created_by);
    const isStillWaiting = hasAppMembers
      ? activeTurnId !== watcherId
      : w.turn_state === 'THEIR_TURN';

    if (!isStillWaiting) {
      db.prepare('DELETE FROM journal_turn_waits WHERE id = ?').run(w.id);
      continue;
    }

    const dedupKey = `turn-wait:${w.id}:${todayJst}`;
    if (hasPushLog(dedupKey)) continue;

    const elapsedDays = diffJstDays(String(w.started_at), todayJst);
    const targetName = String(w.target_name || w.partner_name || '').trim();
    const targetSuffix = targetName ? ` (${targetName}님 대기)` : '';

    const sent = await sendPushToUsers([watcherId], {
      title: `📌 ${w.title}`,
      body: `⏰ 설정한 대기 기간(${w.wait_days}일)이 지났습니다${targetSuffix}. 현재 ${elapsedDays}일 경과 · 확인해 주세요.`,
      projectId: Number(w.project_id),
      tag: `mindmap-turn-wait-${w.project_id}-${w.id}`,
    });
    if (sent > 0) {
      recordPushLog(dedupKey, nowJst);
      db.prepare('UPDATE journal_turn_waits SET notified_at = ?, updated_at = CURRENT_TIMESTAMP WHERE id = ?').run(
        nowJst,
        w.id
      );
    }
  }
}

let isReminderCheckRunning = false;

async function runJournalReminderChecks() {
  if (isReminderCheckRunning) {
    console.warn('[WebPush] Skipping overlapping reminder check because previous run is still active.');
    return;
  }
  isReminderCheckRunning = true;

  const todayJst = getJstDateStr();
  const tomorrowJst = getJstDateStrWithDayOffset(1);
  const nowHHMM = getJstTimeStr();
  const nowJst = getJstDateTimeStr();
  const nowMin = parseMinutes(nowHHMM);

  try {
    pruneOldPushLogs();

    const activeProjects = db
      .prepare(`
        SELECT id, title, mode, turn_state, active_turn_user_id, next_action, next_action_date,
               stale_threshold_days, last_activity_at, stale_push_last_sent_at, created_by
        FROM journal_projects
        WHERE turn_state NOT IN ('DONE', 'HOLD')
      `)
      .all() as any[];

    const openDueEntries = db
      .prepare(`
        SELECT e.id, e.project_id, e.content, e.due_date, e.due_time
        FROM journal_entries e
        INNER JOIN journal_projects jp ON jp.id = e.project_id
        WHERE jp.turn_state NOT IN ('DONE', 'HOLD')
          AND e.due_date IS NOT NULL
          AND TRIM(e.due_date) != ''
          AND e.entry_type != 'PROGRESS'
          AND NOT EXISTS (
            SELECT 1 FROM journal_entries p
            WHERE p.project_id = e.project_id
              AND p.entry_type = 'PROGRESS'
              AND p.completed_target_type = 'ENTRY'
              AND p.completed_target_id = e.id
          )
      `)
      .all() as any[];

    const entriesByProject = new Map<number, any[]>();
    for (const row of openDueEntries) {
      const pid = Number(row.project_id);
      const list = entriesByProject.get(pid) || [];
      list.push(row);
      entriesByProject.set(pid, list);
    }

    for (const p of activeProjects) {
      const targetUserIds = getProjectParticipants(p);
      if (targetUserIds.length === 0) continue;

      const projectEntries = entriesByProject.get(Number(p.id)) || [];

      if (nowHHMM >= '20:00') {
        await sendBatchedDeadlinePush(p, targetUserIds, projectEntries, tomorrowJst, 'eve', nowJst);
      }
      if (nowHHMM >= '08:00') {
        await sendBatchedDeadlinePush(p, targetUserIds, projectEntries, todayJst, 'morning', nowJst);
      }
      if (nowMin !== null) {
        await sendTimedEntryReminders(p, targetUserIds, projectEntries, todayJst, nowMin, nowJst);
      }

      if (nowHHMM >= '09:00') {
        const staleKey = `stale:${p.id}:${todayJst}`;
        if (!hasPushLog(staleKey)) {
          const lastYmd = String(p.last_activity_at || todayJst).slice(0, 10);
          const daysSinceUpdate = diffJstDays(lastYmd, todayJst);
          const threshold = Math.max(1, Number(p.stale_threshold_days) || 7);
          if (daysSinceUpdate >= threshold) {
            const turnHolders = getTurnHolderUserIds(p);
            const sent = await sendPushToUsers(turnHolders, {
              title: `📌 ${p.title}`,
              body: `⏳ D+${daysSinceUpdate}일째 응답·업데이트가 없습니다. 현재 내 턴을 확인해 주세요.`,
              projectId: Number(p.id),
              tag: `mindmap-stale-${p.id}-${todayJst}`,
            });
            if (sent > 0) {
              recordPushLog(staleKey, nowJst);
              db.prepare('UPDATE journal_projects SET stale_push_last_sent_at = ? WHERE id = ?').run(
                todayJst,
                Number(p.id)
              );
            }
          }
        }
      }
    }

    if (nowHHMM >= '07:00' && nowHHMM < '21:00') {
      await sendTurnWaitOverdueReminders(todayJst, nowJst);
    }

    await sendCalendarEventReminders(todayJst, tomorrowJst, nowMin, nowJst);
    await sendCalendarSubEventReminders(todayJst, nowMin, nowJst);
    await sendCalendarTodoNagAlarms(todayJst, nowMin, getJstDateTimeShortStr());
    await sendAnniversaryReminders(todayJst, nowHHMM, nowJst);
  } catch (err: any) {
    console.warn('Mindmap push reminder check error:', err?.message || err);
  } finally {
    isReminderCheckRunning = false;
  }
}

async function sendCalendarEventReminders(
  todayJst: string,
  _tomorrowJst: string,
  nowMin: number | null,
  nowJst: string
) {
  if (nowMin === null) return;
  const todayBaseMin = ymdToEpochMinutes(todayJst);
  if (todayBaseMin === null) return;
  const nowEpochMin = todayBaseMin + nowMin;

  const events = db
    .prepare(`
      SELECT e.id, e.space_id, e.title, e.start_date, e.start_time, e.is_all_day,
             e.attendee_ids_json, e.recurrence_type, e.recurrence_until,
             e.reminder_minutes, e.reminders_json,
             s.name as space_name
      FROM calendar_events e
      INNER JOIN collab_spaces s ON s.id = e.space_id
      WHERE e.event_status = 'CONFIRMED'
        AND (
          (e.reminders_json IS NOT NULL AND trim(e.reminders_json) NOT IN ('', '[]'))
          OR e.reminder_minutes IS NOT NULL
        )
    `)
    .all() as any[];

  for (const ev of events) {
    const reminders = resolveStoredEventReminders(ev.reminders_json, ev.reminder_minutes);
    if (reminders.length === 0) continue;

    const eventTimeMin = ev.is_all_day ? 9 * 60 : (parseMinutes(ev.start_time) ?? 9 * 60);
    const dueReminders = findDueEventReminders({
      event: ev,
      reminders,
      eventTimeMin,
      nowEpochMin,
    });
    if (dueReminders.length === 0) continue;

    const timeKo = ev.is_all_day ? '종일' : (ev.start_time || '09:00');
    const timeJa = ev.is_all_day ? '終日' : (ev.start_time || '09:00');
    const timeEn = ev.is_all_day ? 'All Day' : (ev.start_time || '09:00');
    const shortTitle = truncateText(ev.title, 36);
    const spaceName = ev.space_name || 'Shared Space';

    let cachedTargetIds: number[] | null = null;
    const resolveTargets = () => {
      if (cachedTargetIds !== null) return cachedTargetIds;
      let attendeeIds: number[] = [];
      try {
        const parsed = JSON.parse(ev.attendee_ids_json || '[]');
        if (Array.isArray(parsed)) {
          attendeeIds = Array.from(
            new Set(parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0))
          );
        }
      } catch {}

      if (attendeeIds.length === 0) {
        cachedTargetIds = [];
        return cachedTargetIds;
      }

      const memberRows = db
        .prepare('SELECT user_id FROM collab_space_members WHERE space_id = ?')
        .all(Number(ev.space_id)) as Array<{ user_id: number }>;
      const memberSet = new Set(memberRows.map((m) => Number(m.user_id)));
      cachedTargetIds = attendeeIds.filter((id) => memberSet.has(id));
      return cachedTargetIds;
    };

    for (const due of dueReminders) {
      const dedupKey = `cal-rem:${ev.id}:${due.dedupSuffix}`;
      if (hasPushLog(dedupKey)) continue;

      const targetUserIds = resolveTargets();
      if (targetUserIds.length === 0) continue;

      const label =
        due.kind === 'ABSOLUTE'
          ? { ko: '지정 알림', ja: '指定通知', en: 'Reminder' }
          : due.kind === 'OFFSET_TIME'
            ? formatOffsetTimeReminderLocalized(due.reminder.daysBefore, due.reminder.time)
            : formatRelativeReminderLocalized(due.reminder.minutes);

      const sent = await sendPushToUsers(targetUserIds, {
        titleKo: `📅 ${spaceName}`,
        bodyKo: `⏰ [${label.ko}] ${shortTitle} (${due.occurrenceDate} ${timeKo})`,
        titleJa: `📅 ${spaceName}`,
        bodyJa: `⏰ [${label.ja}] ${shortTitle} (${due.occurrenceDate} ${timeJa})`,
        titleEn: `📅 ${spaceName}`,
        bodyEn: `⏰ [${label.en}] ${shortTitle} (${due.occurrenceDate} ${timeEn})`,
        url: `/?tab=calendar&space=${ev.space_id}&event=${ev.id}`,
        tag: `space-cal-rem-${ev.id}-${due.tagSuffix}`,
      });
      if (sent > 0) {
        recordPushLog(dedupKey, nowJst);
      }
    }
  }
}

async function sendCalendarSubEventReminders(
  todayJst: string,
  nowMin: number | null,
  nowJst: string
) {
  if (nowMin === null) return;
  const todayBaseMin = ymdToEpochMinutes(todayJst);
  if (todayBaseMin === null) return;
  const nowEpochMin = todayBaseMin + nowMin;

  const subEvents = db
    .prepare(`
      SELECT se.id, se.event_id, se.sub_date, se.start_time, se.title, se.location, se.reminders_json,
             e.space_id, e.title as event_title, e.start_date as event_start_date,
             e.recurrence_type, e.recurrence_until, e.attendee_ids_json,
             s.name as space_name
      FROM calendar_sub_events se
      INNER JOIN calendar_events e ON e.id = se.event_id
      INNER JOIN collab_spaces s ON s.id = e.space_id
      WHERE e.event_status = 'CONFIRMED'
        AND se.is_done = 0
        AND se.reminders_json IS NOT NULL
        AND trim(se.reminders_json) NOT IN ('', '[]')
    `)
    .all() as any[];

  for (const se of subEvents) {
    const reminders = resolveStoredEventReminders(se.reminders_json, null);
    if (reminders.length === 0) continue;

    const parsedStartMin = parseMinutes(se.start_time);
    const hasTime = parsedStartMin !== null;
    const subTimeMin = hasTime ? parsedStartMin! : 9 * 60;
    const subDate = String(se.sub_date || '').slice(0, 10);

    const dueReminders = findDueSubEventReminders({
      parentEvent: {
        start_date: se.event_start_date,
        recurrence_type: se.recurrence_type,
        recurrence_until: se.recurrence_until,
      },
      subDate,
      reminders,
      subTimeMin,
      nowEpochMin,
    });
    if (dueReminders.length === 0) continue;

    const timeKo = hasTime ? String(se.start_time) : '시간 미정';
    const timeJa = hasTime ? String(se.start_time) : '時間未定';
    const timeEn = hasTime ? String(se.start_time) : 'Time TBD';
    const shortParent = truncateText(se.event_title, 24);
    const shortSub = truncateText(se.title, 30);
    const spaceName = se.space_name || 'Shared Space';

    let cachedTargetIds: number[] | null = null;
    const resolveTargets = () => {
      if (cachedTargetIds !== null) return cachedTargetIds;
      let attendeeIds: number[] = [];
      try {
        const parsed = JSON.parse(se.attendee_ids_json || '[]');
        if (Array.isArray(parsed)) {
          attendeeIds = Array.from(
            new Set(parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0))
          );
        }
      } catch {}

      const memberRows = db
        .prepare('SELECT user_id FROM collab_space_members WHERE space_id = ?')
        .all(Number(se.space_id)) as Array<{ user_id: number }>;
      const memberIds = memberRows.map((m) => Number(m.user_id)).filter((id) => id > 0);
      const memberSet = new Set(memberIds);
      const valid = attendeeIds.filter((id) => memberSet.has(id));
      cachedTargetIds = valid.length > 0 ? valid : memberIds;
      return cachedTargetIds;
    };

    for (const due of dueReminders) {
      const dedupKey = `cal-sub-rem:${se.id}:${due.dedupSuffix}`;
      if (hasPushLog(dedupKey)) continue;

      const targetUserIds = resolveTargets();
      if (targetUserIds.length === 0) continue;

      const label =
        due.kind === 'ABSOLUTE'
          ? { ko: '지정 알림', ja: '指定通知', en: 'Reminder' }
          : due.kind === 'OFFSET_TIME'
            ? formatOffsetTimeReminderLocalized(due.reminder.daysBefore, due.reminder.time)
            : formatRelativeReminderLocalized(due.reminder.minutes);

      const sent = await sendPushToUsers(targetUserIds, {
        titleKo: `📅 ${spaceName} · ${shortParent}`,
        bodyKo: `⏰ [${label.ko}] ${shortSub} (${due.occurrenceDate} ${timeKo})`,
        titleJa: `📅 ${spaceName}・${shortParent}`,
        bodyJa: `⏰ [${label.ja}] ${shortSub} (${due.occurrenceDate} ${timeJa})`,
        titleEn: `📅 ${spaceName} · ${shortParent}`,
        bodyEn: `⏰ [${label.en}] ${shortSub} (${due.occurrenceDate} ${timeEn})`,
        url: `/?tab=calendar&space=${se.space_id}&event=${se.event_id}`,
        tag: `space-sub-rem-${se.id}-${due.tagSuffix}`,
      });
      if (sent > 0) {
        recordPushLog(dedupKey, nowJst);
      }
    }
  }
}

export interface DueTodoAlarmItem {
  event_id: number;
  space_id: number;
  space_name: string;
  space_color: string;
  title: string;
  description: string;
  color: string;
  occurrence_date: string;
  deadline_date: string;
  deadline_time: string;
  overdue_minutes: number;
  recurrence_type: string;
  todo_completion_mode: 'SHARED' | 'INDIVIDUAL';
  todo_nag_interval_minutes: number;
  todo_nag_ignore_quiet_hours: boolean;
  nag_count: number;
  last_nag_at: string | null;
}

function getTodoTargetUserIds(ev: any): number[] {
  let attendeeIds: number[] = [];
  try {
    const parsed = JSON.parse(ev.attendee_ids_json || '[]');
    if (Array.isArray(parsed)) {
      attendeeIds = Array.from(
        new Set(parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0))
      );
    }
  } catch {}

  const memberRows = db
    .prepare('SELECT user_id FROM collab_space_members WHERE space_id = ?')
    .all(Number(ev.space_id)) as Array<{ user_id: number }>;
  const memberIds = memberRows.map((m) => Number(m.user_id)).filter((id) => id > 0);
  const memberSet = new Set(memberIds);
  const valid = attendeeIds.filter((id) => memberSet.has(id));
  if (valid.length > 0) return valid;
  const creatorId = ev.created_by ? Number(ev.created_by) : 0;
  if (creatorId > 0 && memberSet.has(creatorId)) return [creatorId];
  return memberIds;
}

export function getDueTodoAlarmsForUser(userId: number): DueTodoAlarmItem[] {
  const userPrefRow = db
    .prepare('SELECT COALESCE(push_enabled, 1) as push_enabled, notification_prefs_json FROM users WHERE id = ?')
    .get(userId) as { push_enabled?: number; notification_prefs_json?: string | null } | undefined;
  if (!userPrefRow || !userPrefRow.push_enabled) return [];
  const userPrefs = parseNotificationPrefs(userPrefRow.notification_prefs_json);
  if (!userPrefs.todo_alarm.enabled) return [];

  const now = new Date();
  const todayJst = getJstDateStr(now);
  const nowHHMM = getJstTimeStr(now);
  const nowJstShort = getJstDateTimeShortStr(now);
  const todayBaseMin = ymdToEpochMinutes(todayJst);
  const nowMinOfDay = parseMinutes(nowHHMM);
  if (todayBaseMin === null || nowMinOfDay === null) return [];
  const nowEpochMin = todayBaseMin + nowMinOfDay;
  const inQuiet = isInTodoQuietHours(nowMinOfDay);

  const rows = db
    .prepare(`
      SELECT e.*, s.name as space_name, s.color as space_color
      FROM calendar_events e
      INNER JOIN collab_spaces s ON s.id = e.space_id
      INNER JOIN collab_space_members m ON m.space_id = e.space_id AND m.user_id = ?
      WHERE e.event_status = 'CONFIRMED'
        AND COALESCE(e.is_todo, 0) = 1
        AND COALESCE(e.todo_nag_interval_minutes, 0) > 0
    `)
    .all(userId) as any[];

  const results: DueTodoAlarmItem[] = [];
  for (const ev of rows) {
    const intervalMin = normalizeTodoNagInterval(ev.todo_nag_interval_minutes);
    if (!intervalMin) continue;
    const ignoreQuiet = Boolean(ev.todo_nag_ignore_quiet_hours);
    if (inQuiet && !ignoreQuiet) continue;

    const targetIds = getTodoTargetUserIds(ev);
    if (!targetIds.includes(userId)) continue;

    const maxSnoozeRow = db
      .prepare('SELECT MAX(snoozed_until) as max_snooze FROM calendar_todo_snoozes WHERE event_id = ? AND user_id = ?')
      .get(Number(ev.id), userId) as { max_snooze?: string | null } | undefined;
    const activeOcc = findActiveOverdueOccurrence(
      ev,
      nowEpochMin,
      todayJst,
      parseJstDateTimeToEpochMin(maxSnoozeRow?.max_snooze)
    );
    if (!activeOcc) continue;

    const mode = normalizeTodoCompletionMode(ev.todo_completion_mode);
    const completed =
      mode === 'SHARED'
        ? Boolean(
            db
              .prepare(
                'SELECT 1 FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ? LIMIT 1'
              )
              .get(Number(ev.id), activeOcc.occurrenceDate)
          )
        : Boolean(
            db
              .prepare(
                'SELECT 1 FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ? AND user_id = ? LIMIT 1'
              )
              .get(Number(ev.id), activeOcc.occurrenceDate, userId)
          );
    if (completed) continue;

    const snoozeRow = db
      .prepare(
        'SELECT snoozed_until FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
      )
      .get(Number(ev.id), activeOcc.occurrenceDate, userId) as { snoozed_until?: string } | undefined;
    if (snoozeRow?.snoozed_until && nowJstShort < snoozeRow.snoozed_until) {
      continue;
    }

    const logRow = db
      .prepare(
        'SELECT last_sent_at, nag_count FROM calendar_todo_nag_logs WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
      )
      .get(Number(ev.id), activeOcc.occurrenceDate, userId) as
      | { last_sent_at?: string; nag_count?: number }
      | undefined;

    results.push({
      event_id: Number(ev.id),
      space_id: Number(ev.space_id),
      space_name: String(ev.space_name || 'Shared Space'),
      space_color: String(ev.space_color || '#1B4D3E'),
      title: String(ev.title || ''),
      description: String(ev.description || ''),
      color: String(ev.color || '#1B4D3E'),
      occurrence_date: activeOcc.occurrenceDate,
      deadline_date: activeOcc.deadlineDate,
      deadline_time: activeOcc.deadlineTime,
      overdue_minutes: activeOcc.overdueMinutes,
      recurrence_type: String(ev.recurrence_type || 'NONE'),
      todo_completion_mode: mode,
      todo_nag_interval_minutes: intervalMin,
      todo_nag_ignore_quiet_hours: ignoreQuiet,
      nag_count: Number(logRow?.nag_count || 1),
      last_nag_at: logRow?.last_sent_at || null,
    });
  }

  results.sort((a, b) => b.overdue_minutes - a.overdue_minutes || a.event_id - b.event_id);
  return results;
}

async function sendCalendarTodoNagAlarms(
  todayJst: string,
  nowMin: number | null,
  nowJstShort: string
) {
  if (nowMin === null) return;
  const todayBaseMin = ymdToEpochMinutes(todayJst);
  if (todayBaseMin === null) return;
  const nowEpochMin = todayBaseMin + nowMin;
  const inQuiet = isInTodoQuietHours(nowMin);

  const events = db
    .prepare(`
      SELECT e.*, s.name as space_name, s.color as space_color
      FROM calendar_events e
      INNER JOIN collab_spaces s ON s.id = e.space_id
      WHERE e.event_status = 'CONFIRMED'
        AND COALESCE(e.is_todo, 0) = 1
        AND COALESCE(e.todo_nag_interval_minutes, 0) > 0
    `)
    .all() as any[];

  if (events.length === 0) return;

  const secret = getTodoActionSecret();

  for (const ev of events) {
    const intervalMin = normalizeTodoNagInterval(ev.todo_nag_interval_minutes);
    if (!intervalMin) continue;

    const ignoreQuiet = Boolean(ev.todo_nag_ignore_quiet_hours);
    if (inQuiet && !ignoreQuiet) continue;

    const maxSnoozeRow = db
      .prepare('SELECT MAX(snoozed_until) as max_snooze FROM calendar_todo_snoozes WHERE event_id = ?')
      .get(Number(ev.id)) as { max_snooze?: string | null } | undefined;
    const activeOcc = findActiveOverdueOccurrence(
      ev,
      nowEpochMin,
      todayJst,
      parseJstDateTimeToEpochMin(maxSnoozeRow?.max_snooze)
    );
    if (!activeOcc) continue;

    const targetIds = getTodoTargetUserIds(ev);
    if (targetIds.length === 0) continue;

    const mode = normalizeTodoCompletionMode(ev.todo_completion_mode);
    const completionRows = db
      .prepare('SELECT user_id FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ?')
      .all(Number(ev.id), activeOcc.occurrenceDate) as Array<{ user_id: number }>;

    if (mode === 'SHARED' && completionRows.length > 0) {
      continue;
    }
    const completedUserSet = new Set(completionRows.map((r) => Number(r.user_id)));

    const overdueLabel = formatOverdueDurationLocalized(activeOcc.overdueMinutes);
    const shortTitle = truncateText(ev.title, 34);
    const spaceName = String(ev.space_name || 'Shared Space');
    const deadlineDisplay = `${activeOcc.deadlineDate} ${activeOcc.deadlineTime}`;

    for (const uid of targetIds) {
      if (mode === 'INDIVIDUAL' && completedUserSet.has(uid)) continue;

      const userPrefRow = db
        .prepare('SELECT COALESCE(push_enabled, 1) as push_enabled, notification_prefs_json FROM users WHERE id = ?')
        .get(uid) as { push_enabled?: number; notification_prefs_json?: string | null } | undefined;
      if (!userPrefRow || !userPrefRow.push_enabled) continue;
      if (!parseNotificationPrefs(userPrefRow.notification_prefs_json).todo_alarm.enabled) continue;

      const snoozeRow = db
        .prepare(
          'SELECT snoozed_until FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
        )
        .get(Number(ev.id), activeOcc.occurrenceDate, uid) as { snoozed_until?: string } | undefined;
      if (snoozeRow?.snoozed_until && nowJstShort < snoozeRow.snoozed_until) {
        continue;
      }

      const logRow = db
        .prepare(
          'SELECT last_sent_at, nag_count FROM calendar_todo_nag_logs WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
        )
        .get(Number(ev.id), activeOcc.occurrenceDate, uid) as
        | { last_sent_at?: string; nag_count?: number }
        | undefined;

      let shouldFire = false;
      if (!logRow?.last_sent_at) {
        shouldFire = true;
      } else {
        const snoozeJustExpired =
          Boolean(snoozeRow?.snoozed_until) &&
          snoozeRow!.snoozed_until! <= nowJstShort &&
          logRow.last_sent_at < snoozeRow!.snoozed_until!;
        if (snoozeJustExpired) {
          shouldFire = true;
        } else {
          const lastEpoch = parseJstDateTimeToEpochMin(logRow.last_sent_at);
          if (lastEpoch === null || nowEpochMin - lastEpoch >= intervalMin) {
            shouldFire = true;
          }
        }
      }

      if (!shouldFire) continue;

      const nextNagCount = Number(logRow?.nag_count || 0) + 1;
      db.prepare(`
        INSERT INTO calendar_todo_nag_logs (event_id, occurrence_date, user_id, last_sent_at, nag_count)
        VALUES (?, ?, ?, ?, ?)
        ON CONFLICT(event_id, occurrence_date, user_id)
        DO UPDATE SET last_sent_at = excluded.last_sent_at, nag_count = excluded.nag_count
      `).run(Number(ev.id), activeOcc.occurrenceDate, uid, nowJstShort, nextNagCount);

      if (snoozeRow?.snoozed_until && snoozeRow.snoozed_until <= nowJstShort) {
        db.prepare(
          'DELETE FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ? AND user_id = ?'
        ).run(Number(ev.id), activeOcc.occurrenceDate, uid);
      }

      const actionToken = signTodoActionToken(
        { uid, sid: Number(ev.space_id), eid: Number(ev.id), occ: activeOcc.occurrenceDate },
        secret
      );

      await sendPushToUsers([uid], {
        titleKo: `🔔 [할 일 재촉] ${spaceName}`,
        bodyKo: `☑️ ${shortTitle} · ${overdueLabel.ko} (마감 ${deadlineDisplay})`,
        titleJa: `🔔 [ToDoリマインド] ${spaceName}`,
        bodyJa: `☑️ ${shortTitle}・${overdueLabel.ja}（期限 ${deadlineDisplay}）`,
        titleEn: `🔔 [Todo Reminder] ${spaceName}`,
        bodyEn: `☑️ ${shortTitle} · ${overdueLabel.en} (Due ${deadlineDisplay})`,
        url: `/?tab=calendar&space=${ev.space_id}&event=${ev.id}&date=${activeOcc.occurrenceDate}`,
        tag: `space-todo-nag-${ev.id}-${activeOcc.occurrenceDate}`,
        channelId: 'mindsync_todo_alarm',
        vibrate: [300, 120, 300, 120, 500, 150, 300],
        requireInteraction: true,
        renotify: true,
        actions: [
          { action: 'todo_complete', titleKo: '✅ 완료', titleJa: '✅ 完了', titleEn: '✅ Done' },
          { action: 'todo_snooze_10m', titleKo: '⏰ 10분 미루기', titleJa: '⏰ 10分延期', titleEn: '⏰ Snooze 10m' },
        ],
        extraData: {
          alarmKey: `todo:${Number(ev.id)}:${activeOcc.occurrenceDate}`,
          todoActionToken: actionToken,
          spaceId: Number(ev.space_id),
          eventId: Number(ev.id),
          occurrenceDate: activeOcc.occurrenceDate,
          spaceName,
          spaceColor: String(ev.space_color || '#1B4D3E'),
          todoTitle: String(ev.title || '').slice(0, 140),
          todoDescription: String(ev.description || '').slice(0, 300),
          deadlineDisplay,
          nagIntervalMinutes: intervalMin,
          ignoreQuietHours: ignoreQuiet ? '1' : '0',
          nagCount: nextNagCount,
        },
        resolveExtraDataForLanguage: (lang) => ({
          overdueLabel: lang === 'ja' ? overdueLabel.ja : lang === 'en' ? overdueLabel.en : overdueLabel.ko,
        }),
      });

      broadcastTodoAlarmToUser(Number(ev.space_id), uid, {
        event_id: Number(ev.id),
        space_id: Number(ev.space_id),
        space_name: spaceName,
        space_color: String(ev.space_color || '#1B4D3E'),
        title: String(ev.title || ''),
        description: String(ev.description || ''),
        color: String(ev.color || '#1B4D3E'),
        occurrence_date: activeOcc.occurrenceDate,
        deadline_date: activeOcc.deadlineDate,
        deadline_time: activeOcc.deadlineTime,
        overdue_minutes: activeOcc.overdueMinutes,
        recurrence_type: String(ev.recurrence_type || 'NONE'),
        todo_completion_mode: mode,
        todo_nag_interval_minutes: intervalMin,
        todo_nag_ignore_quiet_hours: ignoreQuiet,
        nag_count: nextNagCount,
        last_nag_at: nowJstShort,
      });
    }
  }
}

export interface UpcomingLocalAlarmItem {
  id: string;
  alarmKey: string;
  kind: 'todo_alarm' | 'event_reminder';
  category: 'todo_alarm' | 'cal_rem_event';
  fireAtMs: number;
  nagIntervalMinutes: number;
  ignoreQuietHours: boolean;
  title: string;
  body: string;
  spaceId: number;
  eventId: number;
  occurrenceDate: string;
  spaceName: string;
  spaceColor: string;
  todoTitle: string;
  todoDescription: string;
  deadlineDisplay: string;
  overdueLabel: string;
  url: string;
  todoActionToken?: string;
  lang: string;
}

function adjustEpochMinOutOfQuietHours(epochMin: number, ignoreQuietHours: boolean): number {
  if (ignoreQuietHours) return epochMin;
  const dayBase = Math.floor(epochMin / 1440) * 1440;
  const minOfDay = ((epochMin % 1440) + 1440) % 1440;
  if (minOfDay >= TODO_QUIET_START_MIN) {
    return dayBase + 1440 + TODO_QUIET_END_MIN;
  }
  if (minOfDay < TODO_QUIET_END_MIN) {
    return dayBase + TODO_QUIET_END_MIN;
  }
  return epochMin;
}

function jstEpochMinToUtcMs(jstEpochMin: number): number {
  return (jstEpochMin - 9 * 60) * 60_000;
}

export function getUpcomingLocalAlarmsForUser(
  userId: number,
  daysAhead = 14
): UpcomingLocalAlarmItem[] {
  const userRow = db
    .prepare("SELECT COALESCE(language, 'ko') as language, COALESCE(push_enabled, 1) as push_enabled, notification_prefs_json FROM users WHERE id = ?")
    .get(userId) as { language?: string; push_enabled?: number; notification_prefs_json?: string | null } | undefined;
  if (!userRow || !userRow.push_enabled) return [];

  const notifPrefs = parseNotificationPrefs(userRow.notification_prefs_json);
  const todoAlarmEnabled = resolveEffectiveNotificationPref(notifPrefs, 'todo_alarm').enabled;
  const calendarReminderEnabled = resolveEffectiveNotificationPref(notifPrefs, 'cal_rem_event').enabled;
  if (!todoAlarmEnabled && !calendarReminderEnabled) return [];

  const lang = userRow.language === 'ja' || userRow.language === 'en' ? userRow.language : 'ko';
  const now = new Date();
  const todayJst = getJstDateStr(now);
  const nowHHMM = getJstTimeStr(now);
  const todayBaseMin = ymdToEpochMinutes(todayJst);
  const nowMinOfDay = parseMinutes(nowHHMM);
  if (todayBaseMin === null || nowMinOfDay === null) return [];

  const nowEpochMin = todayBaseMin + nowMinOfDay;
  const horizonEpochMin = nowEpochMin + Math.max(1, Math.min(30, daysAhead)) * 1440;
  const secret = getTodoActionSecret();
  const byId = new Map<string, UpcomingLocalAlarmItem>();

  const putAlarm = (item: UpcomingLocalAlarmItem) => {
    const existing = byId.get(item.id);
    if (!existing || item.fireAtMs < existing.fireAtMs) {
      byId.set(item.id, item);
    }
  };

  // 1. Upcoming & currently overdue incomplete Todo alarms
  const todoEvents = todoAlarmEnabled
    ? (db
        .prepare(`
          SELECT e.*, s.name as space_name, s.color as space_color
          FROM calendar_events e
          INNER JOIN collab_spaces s ON s.id = e.space_id
          INNER JOIN collab_space_members m ON m.space_id = e.space_id AND m.user_id = ?
          WHERE e.event_status = 'CONFIRMED'
            AND COALESCE(e.is_todo, 0) = 1
            AND COALESCE(e.todo_nag_interval_minutes, 0) > 0
        `)
        .all(userId) as any[])
    : [];

  const isTodoCompletedForOccurrence = (ev: any, occDate: string): boolean => {
    const mode = normalizeTodoCompletionMode(ev.todo_completion_mode);
    if (mode === 'SHARED') {
      return Boolean(
        db
          .prepare('SELECT 1 FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ? LIMIT 1')
          .get(Number(ev.id), occDate)
      );
    }
    return Boolean(
      db
        .prepare('SELECT 1 FROM calendar_todo_completions WHERE event_id = ? AND occurrence_date = ? AND user_id = ? LIMIT 1')
        .get(Number(ev.id), occDate, userId)
    );
  };

  for (const ev of todoEvents) {
    const intervalMin = normalizeTodoNagInterval(ev.todo_nag_interval_minutes);
    if (!intervalMin) continue;
    const targetIds = getTodoTargetUserIds(ev);
    if (!targetIds.includes(userId)) continue;

    const ignoreQuiet = Boolean(ev.todo_nag_ignore_quiet_hours);
    const spaceName = String(ev.space_name || 'Shared Space');
    const spaceColor = String(ev.space_color || '#1B4D3E');
    const todoTitle = String(ev.title || '').slice(0, 140);
    const shortTitle = truncateText(ev.title, 34);
    const todoDescription = String(ev.description || '').slice(0, 300);

    const buildTodoItem = (
      occDate: string,
      deadlineDisplay: string,
      fireEpochMin: number,
      overdueMinsAtFire: number
    ): UpcomingLocalAlarmItem => {
      const alarmKey = `todo:${Number(ev.id)}:${occDate}`;
      const overdue = formatOverdueDurationLocalized(Math.max(0, overdueMinsAtFire));
      const overdueLabel = lang === 'ja' ? overdue.ja : lang === 'en' ? overdue.en : overdue.ko;
      const title =
        lang === 'ja'
          ? `🔔 [ToDoリマインド] ${spaceName}`
          : lang === 'en'
            ? `🔔 [Todo Reminder] ${spaceName}`
            : `🔔 [할 일 재촉] ${spaceName}`;
      const body =
        lang === 'ja'
          ? `☑️ ${shortTitle}・${overdueLabel}（期限 ${deadlineDisplay}）`
          : lang === 'en'
            ? `☑️ ${shortTitle} · ${overdueLabel} (Due ${deadlineDisplay})`
            : `☑️ ${shortTitle} · ${overdueLabel} (마감 ${deadlineDisplay})`;
      const actionToken = signTodoActionToken(
        { uid: userId, sid: Number(ev.space_id), eid: Number(ev.id), occ: occDate },
        secret,
        21 * 24 * 3600
      );
      return {
        id: alarmKey,
        alarmKey,
        kind: 'todo_alarm',
        category: 'todo_alarm',
        fireAtMs: jstEpochMinToUtcMs(fireEpochMin),
        nagIntervalMinutes: intervalMin,
        ignoreQuietHours: ignoreQuiet,
        title,
        body,
        spaceId: Number(ev.space_id),
        eventId: Number(ev.id),
        occurrenceDate: occDate,
        spaceName,
        spaceColor,
        todoTitle,
        todoDescription,
        deadlineDisplay,
        overdueLabel,
        url: `/?tab=calendar&space=${ev.space_id}&event=${ev.id}&date=${occDate}`,
        todoActionToken: actionToken,
        lang,
      };
    };

    // 1a. Active overdue occurrence (if any) -> schedule next nag or snooze expiry
    const maxSnoozeRow = db
      .prepare('SELECT MAX(snoozed_until) as max_snooze FROM calendar_todo_snoozes WHERE event_id = ? AND user_id = ?')
      .get(Number(ev.id), userId) as { max_snooze?: string | null } | undefined;
    const activeOcc = findActiveOverdueOccurrence(
      ev,
      nowEpochMin,
      todayJst,
      parseJstDateTimeToEpochMin(maxSnoozeRow?.max_snooze)
    );
    if (activeOcc && !isTodoCompletedForOccurrence(ev, activeOcc.occurrenceDate)) {
      const snoozeRow = db
        .prepare('SELECT snoozed_until FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ? AND user_id = ?')
        .get(Number(ev.id), activeOcc.occurrenceDate, userId) as { snoozed_until?: string } | undefined;
      const logRow = db
        .prepare('SELECT last_sent_at FROM calendar_todo_nag_logs WHERE event_id = ? AND occurrence_date = ? AND user_id = ?')
        .get(Number(ev.id), activeOcc.occurrenceDate, userId) as { last_sent_at?: string } | undefined;

      const snoozeEpoch = parseJstDateTimeToEpochMin(snoozeRow?.snoozed_until);
      const lastEpoch = parseJstDateTimeToEpochMin(logRow?.last_sent_at);

      let nextFireMin: number;
      if (snoozeEpoch !== null && snoozeEpoch > nowEpochMin) {
        nextFireMin = adjustEpochMinOutOfQuietHours(snoozeEpoch, ignoreQuiet);
      } else if (lastEpoch !== null) {
        nextFireMin = adjustEpochMinOutOfQuietHours(Math.max(nowEpochMin + 1, lastEpoch + intervalMin), ignoreQuiet);
      } else {
        nextFireMin = adjustEpochMinOutOfQuietHours(nowEpochMin + 1, ignoreQuiet);
      }

      if (nextFireMin <= horizonEpochMin) {
        const deadlineDisplay = `${activeOcc.deadlineDate} ${activeOcc.deadlineTime}`;
        const overdueAtFire = Math.max(0, nextFireMin - activeOcc.deadlineEpochMin);
        putAlarm(buildTodoItem(activeOcc.occurrenceDate, deadlineDisplay, nextFireMin, overdueAtFire));
      }
    }

    // 1b. Upcoming occurrences within daysAhead
    for (let d = 0; d <= daysAhead; d++) {
      const occDate = addDaysYmdCalendar(todayJst, d);
      if (!occDate || !eventOccursOnDate(ev, occDate)) continue;
      const deadline = computeOccurrenceDeadline(ev, occDate);
      if (!deadline) continue;
      if (deadline.deadlineEpochMin <= nowEpochMin || deadline.deadlineEpochMin > horizonEpochMin) continue;
      if (isTodoCompletedForOccurrence(ev, occDate)) continue;

      const snoozeRow = db
        .prepare('SELECT snoozed_until FROM calendar_todo_snoozes WHERE event_id = ? AND occurrence_date = ? AND user_id = ?')
        .get(Number(ev.id), occDate, userId) as { snoozed_until?: string } | undefined;
      const snoozeEpoch = parseJstDateTimeToEpochMin(snoozeRow?.snoozed_until);
      const baseFireMin =
        snoozeEpoch !== null && snoozeEpoch > deadline.deadlineEpochMin
          ? snoozeEpoch
          : deadline.deadlineEpochMin;

      const fireEpochMin = adjustEpochMinOutOfQuietHours(baseFireMin, ignoreQuiet);
      if (fireEpochMin > horizonEpochMin) continue;
      const deadlineDisplay = `${deadline.deadlineDate} ${deadline.deadlineTime}`;
      const overdueAtFire = Math.max(0, fireEpochMin - deadline.deadlineEpochMin);
      putAlarm(buildTodoItem(occDate, deadlineDisplay, fireEpochMin, overdueAtFire));
    }
  }

  // 2. Upcoming confirmed calendar event reminders within daysAhead
  const reminderEvents = calendarReminderEnabled
    ? (db
        .prepare(`
          SELECT e.id, e.space_id, e.title, e.start_date, e.start_time, e.is_all_day,
                 e.attendee_ids_json, e.recurrence_type, e.recurrence_until,
                 e.reminder_minutes, e.reminders_json,
                 s.name as space_name, s.color as space_color
          FROM calendar_events e
          INNER JOIN collab_spaces s ON s.id = e.space_id
          INNER JOIN collab_space_members m ON m.space_id = e.space_id AND m.user_id = ?
          WHERE e.event_status = 'CONFIRMED'
            AND (
              (e.reminders_json IS NOT NULL AND trim(e.reminders_json) NOT IN ('', '[]'))
              OR e.reminder_minutes IS NOT NULL
            )
        `)
        .all(userId) as any[])
    : [];

  for (const ev of reminderEvents) {
    const reminders = resolveStoredEventReminders(ev.reminders_json, ev.reminder_minutes);
    if (reminders.length === 0) continue;

    let attendeeIds: number[] = [];
    try {
      const parsed = JSON.parse(ev.attendee_ids_json || '[]');
      if (Array.isArray(parsed)) {
        attendeeIds = parsed.map(Number).filter((id) => Number.isInteger(id) && id > 0);
      }
    } catch {}
    if (!attendeeIds.includes(userId)) continue;

    const eventTimeMin = ev.is_all_day ? 9 * 60 : (parseMinutes(ev.start_time) ?? 9 * 60);
    const spaceName = String(ev.space_name || 'Shared Space');
    const spaceColor = String(ev.space_color || '#1B4D3E');
    const shortTitle = truncateText(ev.title, 36);
    const timeLabel = ev.is_all_day
      ? lang === 'ja' ? '終日' : lang === 'en' ? 'All Day' : '종일'
      : (ev.start_time || '09:00');

    for (const r of reminders) {
      if (r.type === 'ABSOLUTE') {
        const absBase = ymdToEpochMinutes(r.date);
        const absTime = parseReminderTimeMinutes(r.time);
        if (absBase === null || absTime === null) continue;
        const fireMin = absBase + absTime;
        if (fireMin <= nowEpochMin || fireMin > horizonEpochMin) continue;
        const label = lang === 'ja' ? '指定通知' : lang === 'en' ? 'Reminder' : '지정 알림';
        const id = `evrem:${Number(ev.id)}:abs:${r.date}:${r.time}`;
        putAlarm({
          id,
          alarmKey: id,
          kind: 'event_reminder',
          category: 'cal_rem_event',
          fireAtMs: jstEpochMinToUtcMs(fireMin),
          nagIntervalMinutes: 0,
          ignoreQuietHours: true,
          title: `📅 ${spaceName}`,
          body: `⏰ [${label}] ${shortTitle} (${r.date} ${timeLabel})`,
          spaceId: Number(ev.space_id),
          eventId: Number(ev.id),
          occurrenceDate: r.date,
          spaceName,
          spaceColor,
          todoTitle: shortTitle,
          todoDescription: '',
          deadlineDisplay: `${r.date} ${timeLabel}`,
          overdueLabel: label,
          url: `/?tab=calendar&space=${ev.space_id}&event=${ev.id}`,
          lang,
        });
        continue;
      }

      const maxScanDays = r.type === 'OFFSET_TIME' ? daysAhead + Math.min(30, r.daysBefore) : daysAhead + 2;
      for (let d = 0; d <= maxScanDays; d++) {
        const occDate = addDaysYmdCalendar(todayJst, d);
        if (!occDate || !eventOccursOnDate(ev, occDate)) continue;
        const occBase = ymdToEpochMinutes(occDate);
        if (occBase === null) continue;

        let fireMin: number;
        let labelObj: { ko: string; ja: string; en: string };
        let keySuffix: string;
        if (r.type === 'RELATIVE') {
          fireMin = occBase + eventTimeMin - r.minutes;
          labelObj = formatRelativeReminderLocalized(r.minutes);
          keySuffix = `R${r.minutes}`;
        } else {
          const tMin = parseReminderTimeMinutes(r.time);
          if (tMin === null) continue;
          fireMin = occBase - r.daysBefore * 1440 + tMin;
          labelObj = formatOffsetTimeReminderLocalized(r.daysBefore, r.time);
          keySuffix = `O${r.daysBefore}T${r.time}`;
        }

        if (fireMin <= nowEpochMin || fireMin > horizonEpochMin) continue;
        const label = lang === 'ja' ? labelObj.ja : lang === 'en' ? labelObj.en : labelObj.ko;
        const id = `evrem:${Number(ev.id)}:${occDate}:${keySuffix}`;
        putAlarm({
          id,
          alarmKey: id,
          kind: 'event_reminder',
          category: 'cal_rem_event',
          fireAtMs: jstEpochMinToUtcMs(fireMin),
          nagIntervalMinutes: 0,
          ignoreQuietHours: true,
          title: `📅 ${spaceName}`,
          body: `⏰ [${label}] ${shortTitle} (${occDate} ${timeLabel})`,
          spaceId: Number(ev.space_id),
          eventId: Number(ev.id),
          occurrenceDate: occDate,
          spaceName,
          spaceColor,
          todoTitle: shortTitle,
          todoDescription: '',
          deadlineDisplay: `${occDate} ${timeLabel}`,
          overdueLabel: label,
          url: `/?tab=calendar&space=${ev.space_id}&event=${ev.id}`,
          lang,
        });
      }
    }
  }

  return Array.from(byId.values())
    .sort((a, b) => a.fireAtMs - b.fireAtMs)
    .slice(0, 60);
}

export function buildAnniversaryPushPayload(params: {
  spaceId: number;
  spaceName: string;
  anniversaryId: number;
  title: string;
  occurrenceDate: string;
  daysBefore: number;
  calendarType: 'SOLAR' | 'LUNAR';
  lunarMonth: number | null;
  lunarDay: number | null;
  isLeapMonth: boolean;
  adjustedFromLeapToNormal: boolean;
  adjustedFrom30To29: boolean;
}): PushNotificationPayload {
  const shortTitle = truncateText(params.title, 36);
  const spaceName = params.spaceName || 'Shared Space';

  const timingKo =
    params.daysBefore === 0
      ? '오늘 D-Day'
      : `D-${params.daysBefore} (${params.daysBefore}일 전)`;
  const timingJa =
    params.daysBefore === 0
      ? '今日 D-Day'
      : `D-${params.daysBefore} (${params.daysBefore}日前)`;
  const timingEn =
    params.daysBefore === 0
      ? 'Today (D-Day)'
      : `D-${params.daysBefore} (${params.daysBefore} day${params.daysBefore === 1 ? '' : 's'} left)`;

  let lunarSuffixKo = '';
  let lunarSuffixJa = '';
  let lunarSuffixEn = '';

  if (params.calendarType === 'LUNAR' && params.lunarMonth && params.lunarDay) {
    const leapKo = params.isLeapMonth ? '윤' : '';
    const leapJa = params.isLeapMonth ? '閏' : '';
    const leapEn = params.isLeapMonth ? 'Leap ' : '';

    const adjPartsKo: string[] = [];
    const adjPartsJa: string[] = [];
    const adjPartsEn: string[] = [];
    if (params.adjustedFromLeapToNormal) {
      adjPartsKo.push('평달 보정');
      adjPartsJa.push('平月補正');
      adjPartsEn.push('normal month');
    }
    if (params.adjustedFrom30To29) {
      adjPartsKo.push('29일 보정');
      adjPartsJa.push('29日補正');
      adjPartsEn.push('day 29');
    }

    const adjKo = adjPartsKo.length > 0 ? `, ${adjPartsKo.join('·')}` : '';
    const adjJa = adjPartsJa.length > 0 ? `・${adjPartsJa.join('・')}` : '';
    const adjEn = adjPartsEn.length > 0 ? `, adjusted: ${adjPartsEn.join(', ')}` : '';

    lunarSuffixKo = ` · 음력 ${leapKo}${params.lunarMonth}.${params.lunarDay}${adjKo}`;
    lunarSuffixJa = ` · 韓国旧暦 ${leapJa}${params.lunarMonth}/${params.lunarDay}${adjJa}`;
    lunarSuffixEn = ` · Korean Lunar ${leapEn}${params.lunarMonth}/${params.lunarDay}${adjEn}`;
  }

  return {
    titleKo: `🎂 ${spaceName} · 기념일 알림`,
    bodyKo: `[${timingKo}] ${shortTitle} (${params.occurrenceDate}${lunarSuffixKo})`,
    titleJa: `🎂 ${spaceName} · 記念日リマインド`,
    bodyJa: `[${timingJa}] ${shortTitle} (${params.occurrenceDate}${lunarSuffixJa})`,
    titleEn: `🎂 ${spaceName} · Anniversary Reminder`,
    bodyEn: `[${timingEn}] ${shortTitle} (${params.occurrenceDate}${lunarSuffixEn})`,
    url: `/?tab=calendar&space=${params.spaceId}&date=${params.occurrenceDate}`,
    tag: `space-anniv-${params.anniversaryId}-${params.occurrenceDate}-d${params.daysBefore}`,
  };
}

export async function sendAnniversaryReminders(
  todayJst: string,
  nowHHMM: string,
  nowJst: string,
  sender: (userIds: number[], payload: PushNotificationPayload) => Promise<number> = sendPushToUsers
): Promise<number> {
  // Deliver anniversary reminders from 09:00 JST onward (idempotent across restarts via DB log)
  if (nowHHMM < '09:00') return 0;

  // Prune anniversary push logs older than 400 days (JST)
  const pruneCutoff = `${getJstDateStrWithDayOffset(-400)} 00:00:00`;
  db.prepare('DELETE FROM space_anniversary_push_logs WHERE sent_at < ?').run(pruneCutoff);

  const rows = db
    .prepare(`
      SELECT a.*, s.name as space_name
      FROM space_anniversaries a
      INNER JOIN collab_spaces s ON s.id = a.space_id
      WHERE a.reminder_days_json IS NOT NULL
        AND TRIM(a.reminder_days_json) != ''
        AND TRIM(a.reminder_days_json) != '[]'
    `)
    .all() as any[];

  if (rows.length === 0) return 0;

  let totalSentLogs = 0;

  for (const row of rows) {
    const reminderDays = normalizeReminderDays(row.reminder_days_json);
    if (reminderDays.length === 0) continue;

    const maxOffset = Math.max(...reminderDays);
    const rangeEnd = addDaysYmd(todayJst, maxOffset);

    const record: SpaceAnniversaryRecord = {
      id: Number(row.id),
      space_id: Number(row.space_id),
      title: String(row.title || ''),
      memo: String(row.memo || ''),
      calendar_type: row.calendar_type === 'LUNAR' ? 'LUNAR' : 'SOLAR',
      base_date: String(row.base_date || ''),
      is_leap_month: Boolean(row.is_leap_month),
      is_recurring: Boolean(row.is_recurring),
      reminder_days: reminderDays,
      created_by: Number(row.created_by),
      creator_name: '',
      updated_by: row.updated_by ? Number(row.updated_by) : null,
      created_at: row.created_at,
      updated_at: row.updated_at,
    };

    const occurrences = expandAnniversariesForRange([record], todayJst, rangeEnd);
    if (occurrences.length === 0) continue;

    let cachedMemberIds: number[] | null = null;

    for (const occ of occurrences) {
      const daysBefore = diffSignedDaysYmd(todayJst, occ.solarDate);
      if (!reminderDays.includes(daysBefore)) continue;

      const alreadySent = db
        .prepare(`
          SELECT 1
          FROM space_anniversary_push_logs
          WHERE anniversary_id = ? AND occurrence_date = ? AND reminder_day = ?
        `)
        .get(record.id, occ.solarDate, daysBefore);
      if (alreadySent) continue;

      if (cachedMemberIds === null) {
        const memberRows = db
          .prepare('SELECT user_id FROM collab_space_members WHERE space_id = ?')
          .all(record.space_id) as Array<{ user_id: number }>;
        cachedMemberIds = Array.from(
          new Set(memberRows.map((m) => Number(m.user_id)).filter((id) => Number.isInteger(id) && id > 0))
        );
      }
      if (cachedMemberIds.length === 0) continue;

      const payload = buildAnniversaryPushPayload({
        spaceId: record.space_id,
        spaceName: String(row.space_name || 'Shared Space'),
        anniversaryId: record.id,
        title: record.title,
        occurrenceDate: occ.solarDate,
        daysBefore,
        calendarType: record.calendar_type,
        lunarMonth: occ.lunarMonth,
        lunarDay: occ.lunarDay,
        isLeapMonth: occ.isLeapMonth,
        adjustedFromLeapToNormal: occ.adjustedFromLeapToNormal,
        adjustedFrom30To29: occ.adjustedFrom30To29,
      });

      const sent = await sender(cachedMemberIds, payload);
      if (sent > 0) {
        db.prepare(`
          INSERT OR IGNORE INTO space_anniversary_push_logs (anniversary_id, occurrence_date, reminder_day, sent_at)
          VALUES (?, ?, ?, ?)
        `).run(record.id, occ.solarDate, daysBefore, nowJst);
        totalSentLogs += 1;
      }
    }
  }

  if (totalSentLogs > 0) {
    scheduleCloudBackup('anniversary_push_log', 2000);
  }

  return totalSentLogs;
}

export function startPushScheduler() {
  setTimeout(() => {
    void runJournalReminderChecks();
  }, 20_000);
  setInterval(() => {
    void runJournalReminderChecks();
  }, 60 * 1000);
}
