import { Router, Request, Response } from 'express';
import { db } from '../db/database.js';
import { authenticateToken } from '../middleware/auth.js';
import { isFcmConfigured } from '../utils/fcmPush.js';
import {
  CATEGORY_DEFAULT_ITEM_ID,
  getCategoryForNotificationItem,
  isValidNotificationCategory,
  isValidNotificationItem,
  NotificationCategoryId,
  NotificationItemId,
  parseNotificationPrefs,
  resolveEffectiveNotificationPref,
} from '../utils/notificationPreferences.js';
import { getPublicVapidKey, sendPushToUsersDetailed } from '../utils/webPush.js';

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

const CATEGORY_TEST_LABELS: Record<
  NotificationCategoryId,
  { ko: string; ja: string; en: string; url: string }
> = {
  todo_alarm: {
    ko: '할 일 마감 재촉 알람',
    ja: 'ToDo期限リマインド',
    en: 'Todo Overdue Alarm',
    url: '/?tab=calendar',
  },
  calendar_reminder: {
    ko: '일정 · 소일정 · 기념일 리마인더',
    ja: '予定・小予定・記念日リマインダー',
    en: 'Calendar & Anniversary Reminders',
    url: '/?tab=calendar',
  },
  calendar_activity: {
    ko: '공유 캘린더 활동 · 대화',
    ja: '共有カレンダーの活動・チャット',
    en: 'Shared Calendar Activity',
    url: '/?tab=calendar',
  },
  thoughts_activity: {
    ko: '공유 메모장 · 체크리스트',
    ja: '共有メモ・チェックリスト',
    en: 'Shared Notes & Checklists',
    url: '/?tab=thoughts',
  },
  mindmap_deadline: {
    ko: '마인드맵 마감 · 방치 · 대기 알림',
    ja: 'マインドマップ期限・放置・待機通知',
    en: 'Mindmap Deadlines & Alerts',
    url: '/?tab=mindmap',
  },
  mindmap_activity: {
    ko: '마인드맵 협업 · 턴 · 기록',
    ja: 'マインドマップ共同作業・ターン',
    en: 'Mindmap Collaboration',
    url: '/?tab=mindmap',
  },
  membership_sync: {
    ko: '초대 · 멤버 변동 · 시프트 연동',
    ja: '招待・メンバー変更・シフト連携',
    en: 'Invites, Members & Shift Sync',
    url: '/',
  },
};

router.post('/test', authenticateToken, async (req: Request, res: Response) => {
  const userId = Number(req.user!.id);
  const rawItemId = req.body?.itemId;
  const rawCategory = req.body?.category;
  const customLabel =
    typeof req.body?.label === 'string' ? req.body.label.trim().slice(0, 60) : '';

  let category: NotificationCategoryId;
  let itemId: NotificationItemId;
  let isCategoryLevelTest = false;

  if (isValidNotificationItem(rawItemId)) {
    itemId = rawItemId;
    category = getCategoryForNotificationItem(itemId);
  } else if (isValidNotificationCategory(rawCategory)) {
    category = rawCategory;
    itemId = CATEGORY_DEFAULT_ITEM_ID[category];
    isCategoryLevelTest = category !== 'todo_alarm';
  } else if (req.body?.channel === 'alarm') {
    category = 'todo_alarm';
    itemId = 'todo_alarm';
  } else {
    category = 'calendar_activity';
    itemId = 'cal_act_event_create';
    isCategoryLevelTest = true;
  }

  const userRow = db
    .prepare('SELECT COALESCE(push_enabled, 1) as push_enabled, notification_prefs_json FROM users WHERE id = ?')
    .get(userId) as { push_enabled?: number; notification_prefs_json?: string | null } | undefined;

  if (!userRow || !userRow.push_enabled) {
    res.status(400).json({
      error: '전체 푸시 알림이 꺼져 있습니다. 먼저 푸시 알림을 켜주세요.',
    });
    return;
  }

  const prefs = parseNotificationPrefs(userRow.notification_prefs_json);
  const isEnabled = isCategoryLevelTest
    ? prefs[category]?.enabled !== false
    : resolveEffectiveNotificationPref(prefs, itemId).enabled;
  if (!isEnabled) {
    res.status(400).json({
      error: '선택한 알림(또는 상위 카테고리)이 꺼져 있습니다. 스위치를 켠 뒤 테스트해 주세요.',
    });
    return;
  }

  const isAlarmTest = itemId === 'todo_alarm';
  const meta = CATEGORY_TEST_LABELS[category];
  const labelKo = customLabel || meta.ko;
  const labelJa = customLabel || meta.ja;
  const labelEn = customLabel || meta.en;

  const result = await sendPushToUsersDetailed(
    [userId],
    isAlarmTest
      ? {
          category: 'todo_alarm',
          itemId: 'todo_alarm',
          fcmCategoryKey: 'todo_alarm',
          titleKo: '🔔 [할 일 재촉 테스트] MindSync',
          bodyKo: `${req.user!.name}님, 잠금화면 전체화면 알람·알림음·진동 테스트입니다!`,
          titleJa: '🔔 [ToDoリマインドテスト] MindSync',
          bodyJa: `${req.user!.name}さん、ロック画面フルスクリーンアラーム・通知音・振動のテストです！`,
          titleEn: '🔔 [Todo Alarm Test] MindSync',
          bodyEn: `${req.user!.name}, testing full-screen lockscreen Todo Alarm, sound, and vibration!`,
          url: '/?tab=calendar',
          tag: `mindsync-test-alarm-${Date.now()}`,
          channelId: 'mindsync_todo_alarm',
          vibrate: [300, 120, 300, 120, 500, 150, 300],
          requireInteraction: true,
          renotify: true,
          extraData: {
            isTest: '1',
            alarmKey: `test-alarm-${Date.now()}`,
            spaceName: 'MindSync',
            spaceColor: '#2D6A4F',
            nagIntervalMinutes: 10,
            nagCount: 1,
          },
          resolveExtraDataForLanguage: (lang) =>
            lang === 'ja'
              ? {
                  todoTitle: 'ToDoリマインドテスト',
                  todoDescription: `${req.user!.name}さん、バックグラウンド反復アラーム音・振動・ロック画面フルスクリーン表示が正常に動作しています。`,
                  deadlineDisplay: 'テストアラーム',
                  overdueLabel: 'テスト実行',
                }
              : lang === 'en'
                ? {
                    todoTitle: 'Todo Overdue Alarm Test',
                    todoDescription: `${req.user!.name}, background repeating sound, vibration, and full-screen lockscreen alarm are working properly.`,
                    deadlineDisplay: 'Test Alarm',
                    overdueLabel: 'Test Mode',
                  }
                : {
                    todoTitle: '할 일 재촉 알람 테스트',
                    todoDescription: `${req.user!.name}님, 백그라운드 반복 알람음·진동 및 잠금화면 전체화면 알람이 정상 동작합니다.`,
                    deadlineDisplay: '테스트 알람',
                    overdueLabel: '알람 테스트',
                  },
        }
      : {
          category,
          itemId,
          fcmCategoryKey: isCategoryLevelTest ? category : itemId,
          bypassItemFilter: isCategoryLevelTest,
          titleKo: `🔔 [${labelKo}] 테스트`,
          bodyKo: `${req.user!.name}님, 설정한 알림음·크기·진동이 정상 적용됩니다.`,
          titleJa: `🔔 [${labelJa}] テスト`,
          bodyJa: `${req.user!.name}さん、設定した通知音・音量・振動が正常に適用されます。`,
          titleEn: `🔔 [${labelEn}] Test`,
          bodyEn: `${req.user!.name}, your custom sound, volume, and vibration are working!`,
          url: meta.url,
          tag: `mindsync-test-${isCategoryLevelTest ? category : itemId}-${Date.now()}`,
          channelId: 'mindsync_general',
          extraData: {
            isTest: '1',
          },
        }
  );

  if (result.totalSent === 0) {
    const detailedErr =
      result.fcmErrors.length > 0
        ? `Android FCM 전송 실패: ${result.fcmErrors[0]}`
        : result.fcmAttempted > 0 && !result.fcmConfigured
          ? '서버에 Firebase 서비스 계정(FIREBASE_SERVICE_ACCOUNT_JSON)이 설정되지 않았습니다.'
          : '현재 계정에 등록된 활성 푸시 기기가 없습니다. 먼저 알림 허용을 켜주세요.';
    res.status(400).json({
      error: detailedErr,
      ...result,
    });
    return;
  }

  res.json({
    success: true,
    sent: result.totalSent,
    webSent: result.webSent,
    fcmSent: result.fcmSent,
    fcmAttempted: result.fcmAttempted,
    fcmErrors: result.fcmErrors,
    fcmConfigured: result.fcmConfigured,
    fcmProjectId: result.fcmProjectId,
    category,
    itemId: isCategoryLevelTest ? undefined : itemId,
  });
});

export default router;
