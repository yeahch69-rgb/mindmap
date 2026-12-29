import { api } from '../api/client';
import { closeTopModal } from './modalHistory';

export type AndroidChannelId = 'mindsync_general' | 'mindsync_todo_alarm';

export interface AndroidAlarmPermissionsStatus {
  notificationsGranted: boolean;
  exactAlarmGranted: boolean;
  fullScreenIntentGranted: boolean;
  batteryOptimizationIgnored: boolean;
  sdkInt: number;
}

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

function getAppPlugin(): any | null {
  return getCap()?.Plugins?.App || null;
}

function navigateToRelativeUrl(url: string): void {
  if (!url || !url.startsWith('/') || typeof window === 'undefined') return;
  const ev = new CustomEvent('pj-native-navigate', {
    detail: { url },
    cancelable: true,
  });
  const notHandled = window.dispatchEvent(ev);
  if (notHandled) {
    const target = `${window.location.origin}${url}`;
    if (window.location.href !== target) {
      window.location.assign(target);
    }
  }
}

let externalLinkInterceptorInstalled = false;

export function installNativeExternalLinkInterceptor(): void {
  if (externalLinkInterceptorInstalled || !isNativeAndroidApp() || typeof document === 'undefined') {
    return;
  }
  externalLinkInterceptorInstalled = true;
  document.addEventListener(
    'click',
    (e) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      const anchor = target?.closest?.('a[href]') as HTMLAnchorElement | null;
      if (!anchor) return;
      if (anchor.hasAttribute('download')) return;

      const rawHref = anchor.getAttribute('href') || '';
      if (!rawHref || rawHref.startsWith('#') || rawHref.startsWith('javascript:')) return;

      const isBlank = (anchor.getAttribute('target') || '').toLowerCase() === '_blank';
      let isExternal = false;
      let resolvedHref = rawHref;

      if (/^(mailto:|tel:)/i.test(rawHref)) {
        isExternal = true;
      } else {
        try {
          const parsed = new URL(rawHref, window.location.href);
          resolvedHref = parsed.href;
          if (parsed.protocol === 'http:' || parsed.protocol === 'https:') {
            isExternal = parsed.origin !== window.location.origin;
          }
        } catch {
          return;
        }
      }

      if (isExternal || (isBlank && /^https?:\/\//i.test(resolvedHref))) {
        e.preventDefault();
        void openNativeExternalUrl(resolvedHref);
      }
    },
    false
  );
}

let nativeListenersInstalled = false;

export function installNativePushListeners(): void {
  if (nativeListenersInstalled || !isNativeAndroidApp()) return;
  nativeListenersInstalled = true;

  installNativeExternalLinkInterceptor();

  const pushPlugin = getPushNotificationsPlugin();
  const nativePlugin = getMindSyncNativePlugin();

  try {
    if (pushPlugin && typeof pushPlugin.addListener === 'function') {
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
        if (url) navigateToRelativeUrl(url);
      });

      void pushPlugin.addListener('pushNotificationReceived', (notification: any) => {
        const data = notification?.data || {};
        if (
          data.type === 'todo_alarm' ||
          data.channelId === 'mindsync_todo_alarm' ||
          String(data.tag || '').includes('todo-nag')
        ) {
          window.dispatchEvent(new Event('pj-space-todo-refresh'));
        }
      });
    }

    if (nativePlugin && typeof nativePlugin.addListener === 'function') {
      void nativePlugin.addListener('nativeAlarmAction', () => {
        window.dispatchEvent(new Event('pj-space-todo-refresh'));
        void syncNativeLocalAlarmsFromServer();
      });

      void nativePlugin.addListener('nativeOpenUrl', (payload: { url?: string }) => {
        const url = typeof payload?.url === 'string' ? payload.url : '';
        if (url) navigateToRelativeUrl(url);
      });

      void nativePlugin.addListener('nativeShareReceived', (payload: NativeSharePayload) => {
        if (!payload) return;
        window.dispatchEvent(new CustomEvent('pj-native-share-received', { detail: payload }));
      });
    }
  } catch {
    // ignore listener setup failures
  }
}

export async function consumePendingNativeOpenUrl(): Promise<string> {
  if (!isNativeAndroidApp()) return '';
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.consumePendingOpenUrl) return '';
  try {
    const res = await nativePlugin.consumePendingOpenUrl();
    return typeof res?.url === 'string' ? res.url : '';
  } catch {
    return '';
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

export async function getAndroidAlarmPermissionsStatus(): Promise<AndroidAlarmPermissionsStatus | null> {
  if (!isNativeAndroidApp()) return null;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.getAlarmPermissionsStatus) return null;
  try {
    const res = await nativePlugin.getAlarmPermissionsStatus();
    return {
      notificationsGranted: Boolean(res?.notificationsGranted),
      exactAlarmGranted: Boolean(res?.exactAlarmGranted),
      fullScreenIntentGranted: Boolean(res?.fullScreenIntentGranted),
      batteryOptimizationIgnored: Boolean(res?.batteryOptimizationIgnored),
      sdkInt: Number(res?.sdkInt || 0),
    };
  } catch {
    return null;
  }
}

export async function syncNativeAndroidPush(
  requestPermissionIfDefault = false
): Promise<{
  ok: boolean;
  reason?: 'unsupported' | 'denied' | 'default' | 'error';
  detail?: string;
}> {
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
    let tokenErr = '';
    if (nativePlugin?.getFcmToken) {
      try {
        const res = await nativePlugin.getFcmToken();
        if (res?.token) fcmToken = String(res.token).trim();
      } catch (e: any) {
        tokenErr = e?.message || String(e || '');
      }
    }

    if (!fcmToken && pushPlugin?.register) {
      await pushPlugin.register().catch(() => {});
      await new Promise((r) => setTimeout(r, 900));
      try {
        fcmToken = localStorage.getItem(FCM_TOKEN_STORAGE_KEY) || '';
      } catch {
        fcmToken = '';
      }
    }

    if (!fcmToken) {
      return {
        ok: false,
        reason: 'error',
        detail: tokenErr || 'FCM 기기 토큰을 발급받지 못했습니다.',
      };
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

    void syncNativeLocalAlarmsFromServer();
    return { ok: true };
  } catch (err: any) {
    return { ok: false, reason: 'error', detail: err?.message || String(err || '') };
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
    await clearNativeLocalAlarms();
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

export async function openAndroidExactAlarmSettings(): Promise<boolean> {
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.openExactAlarmSettings) return false;
  try {
    await nativePlugin.openExactAlarmSettings();
    return true;
  } catch {
    return false;
  }
}

export async function openAndroidFullScreenIntentSettings(): Promise<boolean> {
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.openFullScreenIntentSettings) return false;
  try {
    await nativePlugin.openFullScreenIntentSettings();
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

// --- P0-3: Native Audio Controls ---

export function syncNativeAlarmSoundPrefs(preset: string, volume: number): void {
  if (!isNativeAndroidApp()) return;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.setAlarmSoundPrefs) return;
  try {
    void nativePlugin.setAlarmSoundPrefs({ preset, volume }).catch(() => {});
  } catch {
    // ignore
  }
}

export function playNativeForegroundAlarm(
  preset: string,
  volume: number,
  maxDurationMs = 60_000
): boolean {
  if (!isNativeAndroidApp()) return false;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.playForegroundAlarm) return false;
  try {
    void nativePlugin.playForegroundAlarm({ preset, volume, maxDurationMs }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function previewNativeAlarmSound(preset: string, volume: number): boolean {
  if (!isNativeAndroidApp()) return false;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.previewAlarmSound) return false;
  try {
    void nativePlugin.previewAlarmSound({ preset, volume }).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function syncNativeNotificationPrefs(prefs: unknown): void {
  if (!isNativeAndroidApp() || !prefs || typeof prefs !== 'object') return;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.setNotificationPrefs) return;
  try {
    void nativePlugin.setNotificationPrefs({ prefs }).catch(() => {});
  } catch {
    // ignore
  }
}

export function previewNativeNotificationAlert(params: {
  category: string;
  soundPreset?: string;
  volume?: number;
  vibrate?: boolean;
  vibrationStrength?: string;
}): boolean {
  if (!isNativeAndroidApp()) return false;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.previewNotificationAlert) return false;
  try {
    void nativePlugin.previewNotificationAlert(params).catch(() => {});
    return true;
  } catch {
    return false;
  }
}

export function stopNativeForegroundAlarm(): void {
  if (!isNativeAndroidApp()) return;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.stopForegroundAlarm) return;
  try {
    void nativePlugin.stopForegroundAlarm().catch(() => {});
  } catch {
    // ignore
  }
}

// --- P0-2: Android AlarmManager Dual-Layer Sync ---

let localAlarmSyncTimer: number | null = null;
let localAlarmSyncInFlight = false;

export async function syncNativeLocalAlarmsFromServer(): Promise<number> {
  if (!isNativeAndroidApp()) return 0;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.syncLocalAlarms) return 0;
  if (localAlarmSyncInFlight) return 0;

  localAlarmSyncInFlight = true;
  try {
    const res = await api.get<{ serverNowMs: number; alarms: any[] }>('/spaces/todo-alarms/upcoming?days=14');
    const alarms = Array.isArray(res?.alarms) ? res.alarms : [];
    const serverBaseUrl =
      typeof window !== 'undefined' && window.location?.origin
        ? window.location.origin
        : 'https://project-mindmap.onrender.com';
    await nativePlugin.syncLocalAlarms({ alarms, serverBaseUrl });
    return alarms.length;
  } catch {
    return 0;
  } finally {
    localAlarmSyncInFlight = false;
  }
}

export function scheduleNativeLocalAlarmsSync(delayMs = 450): void {
  if (!isNativeAndroidApp() || typeof window === 'undefined') return;
  if (localAlarmSyncTimer !== null) {
    window.clearTimeout(localAlarmSyncTimer);
  }
  localAlarmSyncTimer = window.setTimeout(() => {
    localAlarmSyncTimer = null;
    void syncNativeLocalAlarmsFromServer();
  }, delayMs);
}

export async function cancelNativeLocalAlarm(alarmKey: string): Promise<void> {
  if (!isNativeAndroidApp() || !alarmKey) return;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.cancelLocalAlarm) return;
  try {
    await nativePlugin.cancelLocalAlarm({ alarmKey });
  } catch {
    // ignore
  }
}

export async function clearNativeLocalAlarms(): Promise<void> {
  if (!isNativeAndroidApp()) return;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.clearAllLocalAlarms) return;
  try {
    await nativePlugin.clearAllLocalAlarms();
  } catch {
    // ignore
  }
}

export async function triggerAndroidLocalTestAlarm(params?: {
  lang?: string;
  userName?: string;
}): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.triggerLocalTestAlarm) return false;
  const lang = params?.lang === 'ja' || params?.lang === 'en' ? params.lang : 'ko';
  const name = params?.userName || 'MindSync';
  try {
    await nativePlugin.triggerLocalTestAlarm({
      lang,
      spaceName: 'MindSync',
      spaceColor: '#2D6A4F',
      title:
        lang === 'ja'
          ? '🔔 [ToDoリマインドテスト] MindSync'
          : lang === 'en'
            ? '🔔 [Todo Alarm Test] MindSync'
            : '🔔 [할 일 재촉 테스트] MindSync',
      body:
        lang === 'ja'
          ? `${name}さん、フルスクリーンアラームのテストです。`
          : lang === 'en'
            ? `${name}, testing full-screen Todo Alarm.`
            : `${name}님, 잠금화면 전체화면 알람 테스트입니다.`,
      todoTitle:
        lang === 'ja'
          ? 'フルスクリーンToDoアラームテスト'
          : lang === 'en'
            ? 'Full-Screen Todo Alarm Test'
            : '잠금화면 전체화면 알람 미리보기',
      todoDescription:
        lang === 'ja'
          ? '画面オフ・ロック状態でもモーニングコールのように全画面表示と反復アラーム音が鳴ります。'
          : lang === 'en'
            ? 'Even when locked or closed, overdue todos ring continuously with this full-screen alarm.'
            : '화면이 꺼지거나 앱이 종료된 상태에서도 모닝콜처럼 전체화면 알람과 반복 소리·진동이 울립니다.',
      deadlineDisplay:
        lang === 'ja' ? 'ローカルテスト' : lang === 'en' ? 'Local Preview' : '로컬 미리보기',
      overdueLabel:
        lang === 'ja' ? 'テスト' : lang === 'en' ? 'Preview' : '미리보기',
    });
    return true;
  } catch {
    return false;
  }
}

// --- P1-1: Native Toast & Hardware Back Button Handler ---

export function showNativeToast(message: string): void {
  if (!isNativeAndroidApp() || !message) return;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.showToast) return;
  try {
    void nativePlugin.showToast({ message }).catch(() => {});
  } catch {
    // ignore
  }
}

let backButtonHandle: { remove?: () => Promise<void> | void } | null = null;
let lastBackPressAt = 0;

export function installNativeBackButtonHandler(options: {
  getExitToastMessage: () => string;
}): () => void {
  if (!isNativeAndroidApp()) return () => {};
  const appPlugin = getAppPlugin();
  if (!appPlugin || typeof appPlugin.addListener !== 'function') return () => {};

  let disposed = false;
  const register = async () => {
    try {
      if (backButtonHandle?.remove) {
        await backButtonHandle.remove();
        backButtonHandle = null;
      }
      if (disposed) return;
      backButtonHandle = await appPlugin.addListener('backButton', () => {
        // 1. Close topmost open modal / bottom sheet / lightbox first
        if (closeTopModal()) {
          lastBackPressAt = 0;
          return;
        }

        // 2. If inside a Mindmap project detail, go back to the project list
        try {
          const params = new URLSearchParams(window.location.search);
          const hasProjectQuery = Boolean(params.get('project'));
          const hasProjectState = Boolean(
            window.history.state &&
              typeof window.history.state === 'object' &&
              Number((window.history.state as Record<string, unknown>).journalProjectId || 0) > 0
          );
          if (hasProjectQuery || hasProjectState) {
            lastBackPressAt = 0;
            window.history.back();
            return;
          }
        } catch {
          // ignore URL/history check error
        }

        // 3. At root screen: require double back press within 2s to exit cleanly
        const now = Date.now();
        if (now - lastBackPressAt < 2000) {
          lastBackPressAt = 0;
          if (typeof appPlugin.exitApp === 'function') {
            void appPlugin.exitApp();
          }
        } else {
          lastBackPressAt = now;
          showNativeToast(options.getExitToastMessage());
        }
      });
    } catch {
      // ignore backButton listener setup errors
    }
  };

  void register();

  return () => {
    disposed = true;
    if (backButtonHandle?.remove) {
      void backButtonHandle.remove();
      backButtonHandle = null;
    }
  };
}

// --- P1-4: Android System Status & Navigation Bar Dark Mode Sync ---

export function syncNativeSystemBars(isDark: boolean): void {
  if (!isNativeAndroidApp()) return;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.setSystemBars) return;
  try {
    void nativePlugin.setSystemBars({ isDark: Boolean(isDark) }).catch(() => {});
  } catch {
    // ignore
  }
}

// --- P1-3: External Browser Link Opener ---

export async function openNativeExternalUrl(url: string): Promise<boolean> {
  if (!isNativeAndroidApp() || !url) return false;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.openExternalUrl) return false;
  try {
    await nativePlugin.openExternalUrl({ url });
    return true;
  } catch {
    return false;
  }
}

// --- P1-2: Native Gallery PNG Save & DownloadManager File Download ---

function detectUiLang(): 'ko' | 'ja' | 'en' {
  try {
    const saved = localStorage.getItem('pj_language') || document.documentElement.lang || 'ko';
    if (saved.startsWith('ja')) return 'ja';
    if (saved.startsWith('en')) return 'en';
  } catch {
    // ignore
  }
  return 'ko';
}

export async function saveNativeDataUrlImage(
  dataUrl: string,
  filename: string,
  toastMessage?: string
): Promise<boolean> {
  if (!isNativeAndroidApp()) return false;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.saveDataUrlImage) return false;
  const lang = detectUiLang();
  const defaultToast =
    lang === 'ja'
      ? `ギャラリー(Pictures/MindSync)に保存しました`
      : lang === 'en'
        ? `Saved to Gallery (Pictures/MindSync)`
        : `갤러리(Pictures/MindSync)에 저장되었습니다`;
  try {
    await nativePlugin.saveDataUrlImage({
      dataUrl,
      filename,
      toastMessage: toastMessage || defaultToast,
    });
    return true;
  } catch {
    return false;
  }
}

export async function downloadNativeFile(
  url: string,
  filename: string,
  mimeType?: string,
  authToken?: string | null,
  toastMessage?: string
): Promise<boolean> {
  if (!isNativeAndroidApp() || !url) return false;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.downloadFile) return false;

  let absoluteUrl = url;
  try {
    absoluteUrl = new URL(url, window.location.origin).href;
  } catch {
    // keep raw url
  }

  const lang = detectUiLang();
  const defaultToast =
    lang === 'ja'
      ? `ダウンロードを開始しました: ${filename}`
      : lang === 'en'
        ? `Downloading: ${filename}`
        : `다운로드를 시작했습니다: ${filename}`;
  try {
    await nativePlugin.downloadFile({
      url: absoluteUrl,
      filename,
      mimeType: mimeType || '',
      authToken: authToken || '',
      toastMessage: toastMessage || defaultToast,
    });
    return true;
  } catch {
    return false;
  }
}

// --- P2-1: Android Share Target (ACTION_SEND / ACTION_SEND_MULTIPLE) ---

export interface NativeSharedImage {
  name: string;
  mimeType: string;
  base64: string;
}

export interface NativeSharePayload {
  subject: string;
  text: string;
  images: NativeSharedImage[];
}

export async function consumePendingNativeShare(): Promise<NativeSharePayload | null> {
  if (!isNativeAndroidApp()) return null;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.consumePendingShare) return null;
  try {
    const res = await nativePlugin.consumePendingShare();
    if (res?.hasShare && res?.payload) {
      return res.payload as NativeSharePayload;
    }
    return null;
  } catch {
    return null;
  }
}

// --- P2-2: Precision Native Haptic Feedback ---

export type NativeHapticStyle = 'light' | 'medium' | 'heavy' | 'success';

export function triggerHaptic(style: NativeHapticStyle = 'light'): void {
  if (isNativeAndroidApp()) {
    const nativePlugin = getMindSyncNativePlugin();
    if (nativePlugin?.hapticFeedback) {
      try {
        void nativePlugin.hapticFeedback({ style }).catch(() => {});
        return;
      } catch {
        // fall through to navigator.vibrate
      }
    }
  }
  try {
    const pattern =
      style === 'success'
        ? [18, 45, 24]
        : style === 'heavy'
          ? 35
          : style === 'medium'
            ? 25
            : 12;
    navigator.vibrate?.(pattern);
  } catch {
    // ignore unsupported vibration API
  }
}

// --- In-App Android APK Self-Updater ---

export interface AndroidAppVersionInfo {
  versionCode: number;
  versionName: string;
  packageName: string;
  canInstallPackages: boolean;
}

export interface RemoteApkReleaseInfo {
  versionCode: number;
  versionName: string;
  apkUrl: string;
  sha256?: string;
  sizeBytes?: number;
  releasedAt?: string;
  notesKo?: string;
  notesJa?: string;
  notesEn?: string;
}

export interface NativeApkUpdateProgress {
  stage: 'downloading' | 'verifying' | 'installing' | 'error';
  percent: number;
  downloadedBytes: number;
  totalBytes: number;
  error?: string;
}

export async function getAndroidAppVersion(): Promise<AndroidAppVersionInfo | null> {
  if (!isNativeAndroidApp()) return null;
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.getAppVersion) return null;
  try {
    const res = await nativePlugin.getAppVersion();
    return {
      versionCode: Number(res?.versionCode || 0),
      versionName: String(res?.versionName || '1.0'),
      packageName: String(res?.packageName || 'com.myupdate.mind'),
      canInstallPackages: Boolean(res?.canInstallPackages),
    };
  } catch {
    return null;
  }
}

export async function fetchLatestAndroidApkRelease(): Promise<RemoteApkReleaseInfo | null> {
  try {
    const res = await fetch(`/downloads/latest.json?t=${Date.now()}`, {
      cache: 'no-store',
    });
    if (!res.ok) return null;
    const data = await res.json();
    if (!data || !Number.isFinite(Number(data.versionCode)) || !data.apkUrl) {
      return null;
    }
    return {
      versionCode: Number(data.versionCode),
      versionName: String(data.versionName || ''),
      apkUrl: String(data.apkUrl),
      sha256: typeof data.sha256 === 'string' ? data.sha256 : undefined,
      sizeBytes: Number.isFinite(Number(data.sizeBytes)) ? Number(data.sizeBytes) : undefined,
      releasedAt: typeof data.releasedAt === 'string' ? data.releasedAt : undefined,
      notesKo: typeof data.notesKo === 'string' ? data.notesKo : undefined,
      notesJa: typeof data.notesJa === 'string' ? data.notesJa : undefined,
      notesEn: typeof data.notesEn === 'string' ? data.notesEn : undefined,
    };
  } catch {
    return null;
  }
}

export async function openAndroidInstallUnknownAppsSettings(): Promise<boolean> {
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.openInstallUnknownAppsSettings) return false;
  try {
    await nativePlugin.openInstallUnknownAppsSettings();
    return true;
  } catch {
    return false;
  }
}

export async function downloadAndInstallAndroidApk(
  rawUrl: string,
  expectedSha256?: string
): Promise<{ ok: boolean; needsInstallPermission?: boolean; error?: string }> {
  if (!isNativeAndroidApp()) {
    return { ok: false, error: 'Android APK 환경에서만 사용할 수 있습니다.' };
  }
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin?.downloadAndInstallApk) {
    return { ok: false, error: 'UNSUPPORTED_OLD_APK' };
  }
  let absoluteUrl = rawUrl;
  try {
    absoluteUrl = new URL(rawUrl, window.location.origin).href;
  } catch {
    // keep rawUrl
  }
  try {
    const res = await nativePlugin.downloadAndInstallApk({
      url: absoluteUrl,
      expectedSha256: expectedSha256 || '',
    });
    if (res?.needsInstallPermission) {
      return { ok: false, needsInstallPermission: true };
    }
    return { ok: Boolean(res?.ok) };
  } catch (err: any) {
    return {
      ok: false,
      error: err?.message || 'APK 업데이트 다운로드에 실패했습니다.',
    };
  }
}

export function subscribeAndroidApkUpdateProgress(
  handler: (progress: NativeApkUpdateProgress) => void
): () => void {
  if (!isNativeAndroidApp()) return () => {};
  const nativePlugin = getMindSyncNativePlugin();
  if (!nativePlugin || typeof nativePlugin.addListener !== 'function') return () => {};

  let handle: { remove?: () => Promise<void> | void } | null = null;
  let disposed = false;

  void Promise.resolve(
    nativePlugin.addListener('nativeUpdateProgress', (data: any) => {
      if (disposed || !data) return;
      handler({
        stage: data.stage || 'downloading',
        percent: Number(data.percent ?? -1),
        downloadedBytes: Number(data.downloadedBytes || 0),
        totalBytes: Number(data.totalBytes ?? -1),
        error: typeof data.error === 'string' ? data.error : undefined,
      });
    })
  )
    .then((h) => {
      if (disposed) {
        void h?.remove?.();
      } else {
        handle = h;
      }
    })
    .catch(() => {});

  return () => {
    disposed = true;
    void handle?.remove?.();
    handle = null;
  };
}
