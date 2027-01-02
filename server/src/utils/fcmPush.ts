import { db } from '../db/database.js';
import { getFirebaseOAuthAccessToken, getFirebaseServiceAccountConfig } from '../db/cloudSync.js';
import {
  NotificationCategoryId,
  NotificationItemId,
  parseNotificationPrefs,
  resolveEffectiveNotificationPref,
} from './notificationPreferences.js';

export type AndroidNotificationChannelId = 'mindsync_general' | 'mindsync_todo_alarm';

const FCM_FETCH_TIMEOUT_MS = 15_000;

export interface FcmPushDispatchInput {
  category: NotificationCategoryId;
  itemId: NotificationItemId;
  /** Optional explicit preference key sent in FCM `data.category` (defaults to `itemId`). */
  fcmCategoryKey?: string;
  /** When true (e.g. category-level manual test), gate by parent category enabled instead of a single sub-item. */
  bypassItemFilter?: boolean;
  channelId: AndroidNotificationChannelId;
  url: string;
  tag: string;
  extraData?: Record<string, unknown>;
  resolveForLanguage: (lang: string) => { title: string; body: string };
  resolveExtraDataForLanguage?: (lang: string) => Record<string, unknown>;
}

export interface FcmDispatchResult {
  sent: number;
  attempted: number;
  errors: string[];
  fcmConfigured: boolean;
  projectId: string | null;
}

export function isFcmConfigured(): boolean {
  return Boolean(getFirebaseServiceAccountConfig());
}

function stringifyDataMap(input: Record<string, unknown>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(input)) {
    if (v === undefined || v === null) continue;
    out[k] = typeof v === 'string' ? v : String(v);
  }
  return out;
}

export async function sendFcmPushToUsersDetailed(
  userIds: number[],
  input: FcmPushDispatchInput
): Promise<FcmDispatchResult> {
  const saConfig = getFirebaseServiceAccountConfig();
  const baseResult: FcmDispatchResult = {
    sent: 0,
    attempted: 0,
    errors: [],
    fcmConfigured: Boolean(saConfig),
    projectId: saConfig?.projectId || null,
  };
  if (userIds.length === 0) return baseResult;

  const placeholders = userIds.map(() => '?').join(',');
  const rawRows = db
    .prepare(`
      SELECT t.id, t.token, t.platform, COALESCE(u.language, 'ko') as language, u.notification_prefs_json
      FROM fcm_device_tokens t
      INNER JOIN users u ON u.id = t.user_id
      WHERE t.user_id IN (${placeholders}) AND COALESCE(u.push_enabled, 1) = 1
    `)
    .all(...userIds) as Array<{
      id: number;
      token: string;
      platform: string;
      language: string;
      notification_prefs_json: string | null;
    }>;

  const rows = rawRows.filter((row) => {
    const prefs = parseNotificationPrefs(row.notification_prefs_json);
    if (input.bypassItemFilter) {
      return prefs[input.category]?.enabled !== false;
    }
    return resolveEffectiveNotificationPref(prefs, input.itemId).enabled;
  });

  if (rows.length === 0) return baseResult;
  baseResult.attempted = rows.length;

  let creds: { projectId: string; accessToken: string } | null = null;
  try {
    creds = await getFirebaseOAuthAccessToken();
  } catch (err: any) {
    const msg = `Firebase OAuth 오류: ${err?.message || String(err)}`;
    console.warn('[FCM] Failed to acquire Firebase OAuth token:', msg);
    baseResult.errors.push(msg.slice(0, 240));
    return baseResult;
  }
  if (!creds) {
    baseResult.errors.push('서버에 FIREBASE_SERVICE_ACCOUNT_JSON 환경변수가 설정되지 않았습니다.');
    return baseResult;
  }

  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
    creds.projectId
  )}/messages:send`;
  const isAlarm =
    input.channelId === 'mindsync_todo_alarm' ||
    input.category === 'todo_alarm' ||
    input.itemId === 'todo_alarm';
  const fcmCategoryKey = input.fcmCategoryKey || input.itemId;

  await Promise.all(
    rows.map(async (row) => {
      const lang = row.language === 'ja' || row.language === 'en' ? row.language : 'ko';
      const resolved = input.resolveForLanguage(lang);
      const localizedExtra = input.resolveExtraDataForLanguage
        ? input.resolveExtraDataForLanguage(lang)
        : {};
      // Pass granular itemId (or category key) in `category` so Android AlarmAudioPlayer looks up
      // the pre-resolved per-item sound/volume/vibration preference directly.
      const dataPayload = stringifyDataMap({
        type: isAlarm ? 'todo_alarm' : 'general',
        category: fcmCategoryKey,
        parentCategory: input.category,
        title: resolved.title || 'MindSync',
        body: resolved.body || '',
        lang,
        url: input.url,
        tag: input.tag,
        channelId: input.channelId,
        ...(input.extraData || {}),
        ...localizedExtra,
      });

      // Send Data-Only HIGH-priority FCM payload for all Android categories so
      // MindSyncMessagingService.onMessageReceived() ALWAYS runs (even when backgrounded
      // or killed), applying per-category ON/OFF, sound preset, volume, and vibration strength.
      const fcmMessage = {
        message: {
          token: row.token,
          data: dataPayload,
          android: {
            priority: 'HIGH',
            ttl: isAlarm ? '1800s' : '86400s',
          },
        },
      };

      try {
        const res = await fetch(endpoint, {
          method: 'POST',
          headers: {
            Authorization: `Bearer ${creds!.accessToken}`,
            'Content-Type': 'application/json',
          },
          body: JSON.stringify(fcmMessage),
          signal: AbortSignal.timeout(FCM_FETCH_TIMEOUT_MS),
        });

        if (res.ok) {
          baseResult.sent += 1;
          return;
        }

        const errText = await res.text().catch(() => '');
        const shouldRemove =
          res.status === 404 ||
          errText.includes('UNREGISTERED') ||
          errText.includes('NOT_FOUND') ||
          (res.status === 400 && errText.includes('not a valid FCM registration token'));
        if (shouldRemove) {
          db.prepare('DELETE FROM fcm_device_tokens WHERE id = ?').run(row.id);
        }
        const summary = `FCM HTTP ${res.status}: ${errText.slice(0, 200)}`;
        baseResult.errors.push(summary);
        console.warn(`[FCM] Send failed (${res.status}):`, errText.slice(0, 300));
      } catch (err: any) {
        const summary = `FCM 네트워크 오류: ${err?.message || String(err)}`;
        baseResult.errors.push(summary.slice(0, 200));
        console.warn('[FCM] Network error:', err?.message || err);
      }
    })
  );

  return baseResult;
}

export async function sendFcmPushToUsers(
  userIds: number[],
  input: FcmPushDispatchInput
): Promise<number> {
  const res = await sendFcmPushToUsersDetailed(userIds, input);
  return res.sent;
}
