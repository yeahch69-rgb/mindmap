import { db } from '../db/database.js';
import { getFirebaseOAuthAccessToken, getFirebaseServiceAccountConfig } from '../db/cloudSync.js';

export type AndroidNotificationChannelId = 'mindsync_general' | 'mindsync_todo_alarm';

export interface FcmPushDispatchInput {
  channelId: AndroidNotificationChannelId;
  url: string;
  tag: string;
  extraData?: Record<string, unknown>;
  resolveForLanguage: (lang: string) => { title: string; body: string };
  resolveExtraDataForLanguage?: (lang: string) => Record<string, unknown>;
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

export async function sendFcmPushToUsers(
  userIds: number[],
  input: FcmPushDispatchInput
): Promise<number> {
  if (userIds.length === 0) return 0;

  const placeholders = userIds.map(() => '?').join(',');
  const rows = db
    .prepare(`
      SELECT t.id, t.token, t.platform, COALESCE(u.language, 'ko') as language
      FROM fcm_device_tokens t
      INNER JOIN users u ON u.id = t.user_id
      WHERE t.user_id IN (${placeholders}) AND COALESCE(u.push_enabled, 1) = 1
    `)
    .all(...userIds) as Array<{ id: number; token: string; platform: string; language: string }>;

  if (rows.length === 0) return 0;

  let creds: { projectId: string; accessToken: string } | null = null;
  try {
    creds = await getFirebaseOAuthAccessToken();
  } catch (err: any) {
    console.warn('[FCM] Failed to acquire Firebase OAuth token:', err?.message || err);
    return 0;
  }
  if (!creds) return 0;

  const endpoint = `https://fcm.googleapis.com/v1/projects/${encodeURIComponent(
    creds.projectId
  )}/messages:send`;
  const isAlarm = input.channelId === 'mindsync_todo_alarm';
  let sentCount = 0;

  await Promise.all(
    rows.map(async (row) => {
      const lang = row.language === 'ja' || row.language === 'en' ? row.language : 'ko';
      const resolved = input.resolveForLanguage(lang);
      const localizedExtra = input.resolveExtraDataForLanguage
        ? input.resolveExtraDataForLanguage(lang)
        : {};
      const dataPayload = stringifyDataMap({
        type: isAlarm ? 'todo_alarm' : 'general',
        title: resolved.title || 'MindSync',
        body: resolved.body || '',
        lang,
        url: input.url,
        tag: input.tag,
        channelId: input.channelId,
        ...(input.extraData || {}),
        ...localizedExtra,
      });

      // For todo alarms on Android, send a Data-Only high-priority FCM payload so
      // MindSyncMessagingService.onMessageReceived() ALWAYS runs even when the app
      // is killed or screen is locked, enabling looping sound + FullScreenIntent UI + quick actions.
      const fcmMessage = isAlarm
        ? {
            message: {
              token: row.token,
              data: dataPayload,
              android: {
                priority: 'HIGH',
                ttl: '1800s',
              },
            },
          }
        : {
            message: {
              token: row.token,
              notification: {
                title: resolved.title || 'MindSync',
                body: resolved.body || '',
              },
              data: dataPayload,
              android: {
                priority: 'HIGH',
                ttl: '86400s',
                notification: {
                  channel_id: input.channelId,
                  sound: 'general_chime',
                  tag: input.tag,
                  notification_priority: 'PRIORITY_HIGH',
                  visibility: 'PUBLIC',
                  default_vibrate_timings: false,
                  vibrate_timings: ['0s', '0.14s', '0.08s', '0.14s'],
                },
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
        });

        if (res.ok) {
          sentCount += 1;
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
        } else {
          console.warn(`[FCM] Send failed (${res.status}):`, errText.slice(0, 300));
        }
      } catch (err: any) {
        console.warn('[FCM] Network error:', err?.message || err);
      }
    })
  );

  return sentCount;
}
