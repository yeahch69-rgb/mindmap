import { Router, Request, Response } from 'express';
import { db } from '../db/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { isFcmConfigured } from '../utils/fcmPush.js';
import { getPublicVapidKey, sendPushToUsers } from '../utils/webPush.js';

const router = Router();

router.get('/vapid-public-key', (_req: Request, res: Response) => {
  res.json({ publicKey: getPublicVapidKey() });
});

router.get('/status', authenticateToken, (req: Request, res: Response) => {
  const userId = Number(req.user!.id);
  const webRow = db
    .prepare('SELECT COUNT(*) as cnt FROM push_subscriptions WHERE user_id = ?')
    .get(userId) as { cnt: number };
  const nativeRow = db
    .prepare('SELECT COUNT(*) as cnt FROM fcm_device_tokens WHERE user_id = ?')
    .get(userId) as { cnt: number };
  const userRow = db
    .prepare('SELECT COALESCE(push_enabled, 1) as push_enabled FROM users WHERE id = ?')
    .get(userId) as { push_enabled: number } | undefined;

  const webCount = Number(webRow?.cnt || 0);
  const nativeCount = Number(nativeRow?.cnt || 0);

  res.json({
    subscribedCount: webCount + nativeCount,
    webCount,
    nativeCount,
    fcmConfigured: isFcmConfigured(),
    pushEnabled: Boolean(userRow?.push_enabled ?? 1),
  });
});

router.post('/subscribe', authenticateToken, (req: Request, res: Response) => {
  const userId = Number(req.user!.id);
  const { subscription, deviceInfo, language } = req.body || {};

  if (!subscription?.endpoint || !subscription?.keys?.p256dh || !subscription?.keys?.auth) {
    res.status(400).json({ error: '유효한 푸시 구독 정보가 필요합니다.' });
    return;
  }

  const reqLang = String(language || req.headers['x-language'] || '').toLowerCase();
  if (reqLang === 'ko' || reqLang === 'ja' || reqLang === 'en') {
    db.prepare('UPDATE users SET language = ? WHERE id = ?').run(reqLang, userId);
  }

  db.prepare(`
    INSERT INTO push_subscriptions (user_id, endpoint, p256dh, auth, device_info, updated_at)
    VALUES (?, ?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(endpoint) DO UPDATE SET
      user_id = excluded.user_id,
      p256dh = excluded.p256dh,
      auth = excluded.auth,
      device_info = excluded.device_info,
      updated_at = CURRENT_TIMESTAMP
  `).run(
    userId,
    String(subscription.endpoint),
    String(subscription.keys.p256dh),
    String(subscription.keys.auth),
    typeof deviceInfo === 'string' ? deviceInfo.slice(0, 300) : req.headers['user-agent'] || 'Web Browser'
  );

  res.json({ success: true });
});

router.post('/unsubscribe', authenticateToken, (req: Request, res: Response) => {
  const userId = Number(req.user!.id);
  const endpoint = typeof req.body?.endpoint === 'string' ? req.body.endpoint : '';
  if (endpoint) {
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ? AND endpoint = ?').run(userId, endpoint);
  } else {
    db.prepare('DELETE FROM push_subscriptions WHERE user_id = ?').run(userId);
  }
  res.json({ success: true });
});

router.post('/fcm/register', authenticateToken, (req: Request, res: Response) => {
  const userId = Number(req.user!.id);
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  const platform =
    req.body?.platform === 'ios' || req.body?.platform === 'android' ? req.body.platform : 'android';
  const deviceInfo =
    typeof req.body?.deviceInfo === 'string'
      ? req.body.deviceInfo.slice(0, 300)
      : String(req.headers['user-agent'] || 'MindSync Android').slice(0, 300);

  if (!token || token.length < 20) {
    res.status(400).json({ error: '유효한 FCM 기기 토큰이 필요합니다.' });
    return;
  }

  const reqLang = String(req.body?.language || req.headers['x-language'] || '').toLowerCase();
  if (reqLang === 'ko' || reqLang === 'ja' || reqLang === 'en') {
    db.prepare('UPDATE users SET language = ? WHERE id = ?').run(reqLang, userId);
  }

  db.prepare(`
    INSERT INTO fcm_device_tokens (user_id, token, platform, device_info, updated_at)
    VALUES (?, ?, ?, ?, CURRENT_TIMESTAMP)
    ON CONFLICT(token) DO UPDATE SET
      user_id = excluded.user_id,
      platform = excluded.platform,
      device_info = excluded.device_info,
      updated_at = CURRENT_TIMESTAMP
  `).run(userId, token, platform, deviceInfo);

  res.json({ success: true });
});

router.post('/fcm/unregister', authenticateToken, (req: Request, res: Response) => {
  const userId = Number(req.user!.id);
  const token = typeof req.body?.token === 'string' ? req.body.token.trim() : '';
  if (token) {
    db.prepare('DELETE FROM fcm_device_tokens WHERE user_id = ? AND token = ?').run(userId, token);
  } else {
    db.prepare('DELETE FROM fcm_device_tokens WHERE user_id = ?').run(userId);
  }
  res.json({ success: true });
});

router.post('/test', authenticateToken, async (req: Request, res: Response) => {
  const userId = Number(req.user!.id);
  const isAlarmTest = req.body?.channel === 'alarm';

  const sent = await sendPushToUsers(
    [userId],
    isAlarmTest
      ? {
          titleKo: '🔔 [할 일 재촉 테스트] MindSync',
          bodyKo: `${req.user!.name}님, 할 일 마감 재촉 알람 채널(알림음·진동) 테스트입니다!`,
          titleJa: '🔔 [ToDoリマインドテスト] MindSync',
          bodyJa: `${req.user!.name}さん、ToDo期限リマインド通知チャネルのテストです！`,
          titleEn: '🔔 [Todo Alarm Test] MindSync',
          bodyEn: `${req.user!.name}, testing the Todo Overdue Alarm channel!`,
          url: '/?tab=calendar',
          tag: `mindsync-test-alarm-${Date.now()}`,
          channelId: 'mindsync_todo_alarm',
          vibrate: [300, 120, 300, 120, 500, 150, 300],
          requireInteraction: true,
          renotify: true,
        }
      : {
          titleKo: '🔔 MindSync 알림 테스트',
          bodyKo: `${req.user!.name}님, 푸시 알림이 정상적으로 연결되었습니다!`,
          titleJa: '🔔 MindSync 通知テスト',
          bodyJa: `${req.user!.name}さん、プッシュ通知が正常に接続されました！`,
          titleEn: '🔔 MindSync Notification Test',
          bodyEn: `${req.user!.name}, push notifications are connected!`,
          url: '/',
          tag: 'mindsync-test',
          channelId: 'mindsync_general',
        }
  );

  if (sent === 0) {
    res.status(400).json({
      error: '현재 계정에 등록된 활성 푸시 기기가 없습니다. 먼저 알림 허용을 켜주세요.',
    });
    return;
  }
  res.json({ success: true, sent });
});

export default router;
