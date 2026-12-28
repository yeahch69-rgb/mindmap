import { api } from '../api/client';

export type AndroidChannelId = 'mindsync_general' | 'mindsync_todo_alarm';

const FCM_TOKEN_STORAGE_KEY = 'pj_native_fcm_token';

interface CapacitorWindow extends Window {
  Capacitor?: {
    isNativePlatform?: () => boolean;
    getPlatform?: () => string;
    Plugins?: Record<string, any>;
  };
}

function getCap() {
  if (typeof window === 'undefined') return null;
  return (window as CapacitorWindow).Capacitor || null;
}

export function isNativeAndroidApp(): boolean {
  try {
    const cap = getCap();
    return Boolean(cap?.isNativePlatform?.() && cap?.getPlatform?.() === 'android');
  } catch {
    return false;
  }
}

function getMindSyncNativePlugin(): any | null {
  return getCap()?.Plugins?.MindSyncNative || null;
}

function getPushNotificationsPlugin(): any | null {
  return getCap()?.Plugins?.PushNotifications || null;
}

let nativeListenersInstalled = false;

export function installNativePushListeners(): void {
  if (nativeListenersInstalled || !isNativeAndroidApp()) return;
  nativeListenersInstalled = true;

  const pushPlugin = getPushNotificationsPlugin();
  if (!pushPlugin || typeof pushPlugin.addListener !== 'function') return;

  try {
    void pushPlugin.addListener('registration', (tokenObj: { value?: string }) => {
      const token = String(tokenObj?.value || '').trim();
      if (!token) return;
      try {
        localStorage.setItem(FCM_TOKEN_STORAGE_KEY, token);
      } catch {
        // ignore
      }
      void api
        .post('/push/fcm/register', {
          token,
          platform: 'android',
          deviceInfo: 'MindSync Android App',
        })
        .catch(() => {});
    });

    void pushPlugin.addListener('pushNotificationActionPerformed', (action: any) => {
      const data = action?.notification?.data || {};
      const url = typeof data.url === 'string' && data.url.startsWith('/') ? data.url : '';
      if (url && typeof window !== 'undefined') {
        const target = `${window.location.origin}${url}`;
        if (window.location.href !== target) {
          window.location.assign(target);
        }
      }
    });

    void pushPlugin.addListener('pushNotificationReceived', (notification: any) => {
      const data = notification?.data || {};
      if (data.channelId === 'mindsync_todo_alarm' || String(data.tag || '').includes('todo-nag')) {
        window.dispatchEvent(new Event('pj-space-todo-refresh'));
      }
    });
  } catch {
    // ignore listener setup failures
  }
}

export async function getNativeNotificationPermission(): Promise<'granted' | 'denied' | 'default' | 'unsupported'> {
  if (!isNativeAndroidApp()) return 'unsupported';
  try {
    const pushPlugin = getPushNotificationsPlugin();
    if (pushPlugin?.checkPermissions) {
      const res = await pushPlugin.checkPermissions();
      if (res?.receive === 'granted') return 'granted';
      if (res?.receive === 'denied') return 'denied';
      return 'default';
    }
    const nativePlugin = getMindSyncNativePlugin();
    if (nativePlugin?.getNotificationPermissionStatus) {
      const res = await nativePlugin.getNotificationPermissionStatus();
      if (res?.granted) return 'granted';
      return 'default';
    }
  } catch {
    // ignore
  }
  return 'default';
}

export async function syncNativeAndroidPush(
  requestPermissionIfDefault = false
): Promise<{ ok: boolean; reason?: 'unsupported' | 'denied' | 'default' | 'error' }> {
  if (!isNativeAndroidApp()) {
    return { ok: false, reason: 'unsupported' };
  }

  installNativePushListeners();

  try {
    const pushPlugin = getPushNotificationsPlugin();
    const nativePlugin = getMindSyncNativePlugin();

    if (nativePlugin?.ensureNotificationChannels) {
      await nativePlugin.ensureNotificationChannels().catch(() => {});
    }

    let perm = await getNativeNotificationPermission();
    if (perm !== 'granted') {
      if (!requestPermissionIfDefault) {
        return { ok: false, reason: perm === 'denied' ? 'denied' : 'default' };
      }
      if (pushPlugin?.requestPermissions) {
        const req = await pushPlugin.requestPermissions();
        perm = req?.receive === 'granted' ? 'granted' : req?.receive === 'denied' ? 'denied' : 'default';
      }
    }

    if (perm !== 'granted') {
      return { ok: false, reason: perm === 'denied' ? 'denied' : 'default' };
    }

    let fcmToken = '';
    if (nativePlugin?.getFcmToken) {
      const res = await nativePlugin.getFcmToken().catch(() => null);
      if (res?.token) fcmToken = String(res.token).trim();
    }

    if (!fcmToken && pushPlugin?.register) {
      await pushPlugin.register().catch(() => {});
      // Give Capacitor registration event a moment to deliver token if direct fetch wasn't available
      await new Promise((r) => setTimeout(r, 800));
      try {
        fcmToken = localStorage.getItem(FCM_TOKEN_STORAGE_KEY) || '';
      } catch {
        fcmToken = '';
      }
    }

    if (!fcmToken) {
      return { ok: false, reason: 'error' };
    }

    try {
      localStorage.setItem(FCM_TOKEN_STORAGE_KEY, fcmToken);
    } catch {
      // ignore
    }

    await api.post('/push/fcm/register', {
      token: fcmToken,
      platform: 'android',
      deviceInfo: 'MindSync Android App',
    });

    return { ok: true };
  } catch {
    return { ok: false, reason: 'error' };
  }
}

export async function unregisterNativeAndroidPush(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  try {
    let token = '';
    try {
      token = localStorage.getItem(FCM_TOKEN_STORAGE_KEY) || '';
    } catch {
      token = '';
    }
    if (!token) {
      const nativePlugin = getMindSyncNativePlugin();
      if (nativePlugin?.getFcmToken) {
        const res = await nativePlugin.getFcmToken().catch(() => null);
        if (res?.token) token = String(res.token).trim();
      }
    }
    await api.post('/push/fcm/unregister', { token: token || undefined });
    try {
      localStorage.removeItem(FCM_TOKEN_STORAGE_KEY);
    } catch {
      // ignore
    }
  } catch {
    // ignore cleanup failures
  }
}

export async function openAndroidNotificationChannelSettings(
  channelId: AndroidChannelId
): Promise<boolean> {
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.openNotificationChannelSettings) return false;
  try {
    await nativePlugin.openNotificationChannelSettings({ channelId });
    return true;
  } catch {
    return false;
  }
}

export async function openAndroidBatteryOptimizationSettings(): Promise<boolean> {
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.openBatteryOptimizationSettings) return false;
  try {
    await nativePlugin.openBatteryOptimizationSettings();
    return true;
  } catch {
    return false;
  }
}
