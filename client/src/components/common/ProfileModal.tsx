import React, { useEffect, useRef, useState } from 'react';
import {
  AlarmClock,
  AlertCircle,
  BatteryCharging,
  Bell,
  BellOff,
  BellRing,
  CalendarDays,
  Check,
  ChevronDown,
  ChevronUp,
  Cloud,
  Download,
  Globe,
  Maximize2,
  Minus,
  Monitor,
  Moon,
  Plus,
  RefreshCw,
  RotateCcw,
  Send,
  Shield,
  Smartphone,
  Sun,
  Upload,
  User,
  Vibrate,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { api, getStoredToken } from '../../api/client';
import {
  applyFontScale,
  FONT_SCALE_MOBILE_BREAKPOINT,
  parseFontScalePercent,
  useAuth,
} from '../../context/AuthContext';
import { useLanguage } from '../../context/LanguageContext';
import { ThemeMode, useTheme } from '../../context/ThemeContext';
import {
  ensurePushSubscriptionSynced,
  getCurrentPushPermissionState,
  isPushSupported,
  unsubscribeCurrentPush,
} from '../../utils/pushSync';
import {
  AndroidAlarmPermissionsStatus,
  AndroidAppVersionInfo,
  downloadAndInstallAndroidApk,
  fetchLatestAndroidApkRelease,
  getAndroidAlarmPermissionsStatus,
  getAndroidAppVersion,
  isNativeAndroidApp,
  NativeApkUpdateProgress,
  openAndroidBatteryOptimizationSettings,
  openAndroidExactAlarmSettings,
  openAndroidFullScreenIntentSettings,
  openAndroidInstallUnknownAppsSettings,
  openAndroidNotificationChannelSettings,
  RemoteApkReleaseInfo,
  subscribeAndroidApkUpdateProgress,
  syncNativeNotificationPrefs,
  triggerAndroidLocalTestAlarm,
} from '../../utils/nativeBridge';
import {
  buildNativeNotificationPrefsPayload,
  cloneDefaultNotificationPrefs,
  getItemsForCategory,
  getSoundPresetLabel,
  getVibrationStrengthLabel,
  NOTIFICATION_CATEGORY_META,
  NOTIFICATION_ITEM_TO_CATEGORY,
  NOTIFICATION_SOUND_PRESET_OPTIONS,
  NotificationCategoryId,
  NotificationCategoryPreference,
  NotificationItemId,
  NotificationItemOverride,
  NotificationPreferencesMap,
  resolveEffectiveNotificationPref,
  sanitizeNotificationPrefs,
  VIBRATION_STRENGTH_OPTIONS,
} from '../../utils/notificationPreferences';
import { previewNotificationAlert } from '../../utils/todoAlarmAudio';
import { useModalBackHandler } from '../../utils/modalHistory';

export interface BeforeInstallPromptEvent extends Event {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed'; platform: string }>;
}

interface ProfileModalProps {
  isOpen: boolean;
  onClose: () => void;
  deferredInstallPrompt: BeforeInstallPromptEvent | null;
  onInstallPwa: () => Promise<boolean>;
  onOpenAdminUsers?: () => void;
  onOpenAdminShiftSync?: () => void;
}

export const ProfileModal: React.FC<ProfileModalProps> = ({
  isOpen,
  onClose,
  deferredInstallPrompt,
  onInstallPwa,
  onOpenAdminUsers,
  onOpenAdminShiftSync,
}) => {
  const { user, updatePreferences } = useAuth();
  const { L, language, setLanguage } = useLanguage();
  const { themeMode, systemTheme, setThemeMode } = useTheme();
  useModalBackHandler(isOpen && Boolean(user), onClose);

  const [name, setName] = useState(user?.name || '');
  const [desktopPercent, setDesktopPercent] = useState<number>(() =>
    parseFontScalePercent(user?.fontSize)
  );
  const [mobilePercent, setMobilePercent] = useState<number>(() =>
    parseFontScalePercent(user?.mobileFontSize || user?.fontSize)
  );
  const [isSaving, setIsSaving] = useState(false);
  const [saveMessage, setSaveMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  // Push states
  const [pushEnabled, setPushEnabled] = useState<boolean>(user?.pushEnabled !== false);
  const [subscribedCount, setSubscribedCount] = useState<number>(0);
  const [permissionState, setPermissionState] = useState<string>('default');
  const [isPushBusy, setIsPushBusy] = useState(false);
  const [pushFeedback, setPushFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );

  // Per-category & per-item notification customization states
  const [notifPrefs, setNotifPrefs] = useState<NotificationPreferencesMap>(() =>
    sanitizeNotificationPrefs(user?.notificationPrefs)
  );
  const [expandedCategory, setExpandedCategory] = useState<NotificationCategoryId | null>(null);
  const [expandedItemId, setExpandedItemId] = useState<NotificationItemId | null>(null);
  const [notifSaveStatus, setNotifSaveStatus] = useState<'idle' | 'saving' | 'saved'>('idle');
  const notifSaveTimerRef = useRef<number | null>(null);
  const notifSavedClearRef = useRef<number | null>(null);
  const latestNotifPrefsRef = useRef<NotificationPreferencesMap>(notifPrefs);

  const isNativeAndroid = isNativeAndroidApp();
  const [androidAlarmPerms, setAndroidAlarmPerms] =
    useState<AndroidAlarmPermissionsStatus | null>(null);

  // In-App Android APK Self-Updater states
  const [appVersion, setAppVersion] = useState<AndroidAppVersionInfo | null>(null);
  const [latestApk, setLatestApk] = useState<RemoteApkReleaseInfo | null>(null);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState(false);
  const [isUpdatingApk, setIsUpdatingApk] = useState(false);
  const [updateProgress, setUpdateProgress] = useState<NativeApkUpdateProgress | null>(null);
  const [updateFeedback, setUpdateFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null
  );
  const [needsInstallPerm, setNeedsInstallPerm] = useState(false);

  // Cloud sync states
  const [cloudSync, setCloudSync] = useState<{
    enabled: boolean;
    status: string;
    restoreStatus?: string;
    projectId: string | null;
    lastSyncedAt: string | null;
    snapshotGenerationCount?: number;
    recentSnapshotCount?: number;
    dailySnapshotCount?: number;
    rtdbMirrorEnabled?: boolean;
    rtdbMirrorStatus?: 'ACTIVE' | 'UNCONFIGURED' | 'ERROR';
    rtdbMirrorMessage?: string;
    message: string;
  } | null>(null);
  const [isSyncBusy, setIsSyncBusy] = useState(false);
  const [isDbFileBusy, setIsDbFileBusy] = useState(false);
  const dbRestoreInputRef = useRef<HTMLInputElement | null>(null);
  const [pitrOpen, setPitrOpen] = useState(false);
  const [pitrTab, setPitrTab] = useState<'daily' | 'recent'>('daily');
  const [pitrLoading, setPitrLoading] = useState(false);
  const [pitrRestoringId, setPitrRestoringId] = useState<string | null>(null);
  const [pitrSnapshots, setPitrSnapshots] = useState<{
    activeGenerationId: string | null;
    source: string;
    recent: Array<{
      generationId: string;
      updatedAt: string;
      dayKey: string;
      userCount: number;
      projectCount: number;
      eventCount: number;
      thoughtCount: number;
      compressedSizeBytes: number;
      reason: string;
    }>;
    daily: Array<{
      generationId: string;
      updatedAt: string;
      dayKey: string;
      userCount: number;
      projectCount: number;
      eventCount: number;
      thoughtCount: number;
      compressedSizeBytes: number;
      reason: string;
    }>;
  } | null>(null);

  // PWA standalone check
  const [isStandalone, setIsStandalone] = useState(false);
  const [viewportWidth, setViewportWidth] = useState<number>(() =>
    typeof window !== 'undefined' ? window.innerWidth : 1280
  );
  const isIos =
    typeof navigator !== 'undefined' && /iPhone|iPad|iPod/i.test(navigator.userAgent || '');
  const isAndroidBrowser =
    !isNativeAndroid &&
    typeof navigator !== 'undefined' &&
    /Android/i.test(navigator.userAgent || '');
  const isMobileViewport = viewportWidth < FONT_SCALE_MOBILE_BREAKPOINT;

  useEffect(() => {
    const onResize = () => setViewportWidth(window.innerWidth);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  useEffect(() => {
    if (!isOpen) return;
    let active = true;
    const refreshNativeStatus = () => {
      if (isNativeAndroid) {
        void getAndroidAlarmPermissionsStatus().then((st) => {
          if (active && st) setAndroidAlarmPerms(st);
        });
        void getAndroidAppVersion().then((ver) => {
          if (active) {
            setAppVersion(ver);
            if (ver) setNeedsInstallPerm(!ver.canInstallPackages);
          }
        });
      }
    };
    const refreshLatestRelease = () => {
      if (isNativeAndroid || isAndroidBrowser) {
        setIsCheckingUpdate(true);
        void fetchLatestAndroidApkRelease()
          .then((rel) => {
            if (active) setLatestApk(rel);
          })
          .finally(() => {
            if (active) setIsCheckingUpdate(false);
          });
      }
    };

    refreshNativeStatus();
    refreshLatestRelease();

    const unsubProgress = isNativeAndroid
      ? subscribeAndroidApkUpdateProgress((prog) => {
          if (!active) return;
          setUpdateProgress(prog);
          if (prog.stage === 'installing') {
            setIsUpdatingApk(false);
            setUpdateFeedback({
              type: 'ok',
              text: L(
                '설치 화면이 열렸습니다. [업데이트]를 누르면 설치 완료 후 앱이 자동으로 재기동됩니다.',
                'インストール画面が開きました。「アップデート」を押すと完了後に自動再起動します。',
                'Installer opened. Tap Update — the app will relaunch automatically once installed.'
              ),
            });
          } else if (prog.stage === 'error') {
            setIsUpdatingApk(false);
            setUpdateFeedback({
              type: 'err',
              text:
                prog.error ||
                L(
                  'APK 다운로드 중 오류가 발생했습니다.',
                  'APKのダウンロードに失敗しました。',
                  'Failed to download APK update.'
                ),
            });
          }
        })
      : () => {};

    const onFocus = () => refreshNativeStatus();
    const onVis = () => {
      if (document.visibilityState === 'visible') refreshNativeStatus();
    };
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onVis);
    return () => {
      active = false;
      unsubProgress();
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [isOpen, isNativeAndroid, isAndroidBrowser, L]);

  const handleCheckApkUpdate = async () => {
    setIsCheckingUpdate(true);
    setUpdateFeedback(null);
    try {
      const [ver, rel] = await Promise.all([
        isNativeAndroid ? getAndroidAppVersion() : Promise.resolve(null),
        fetchLatestAndroidApkRelease(),
      ]);
      if (isNativeAndroid) {
        setAppVersion(ver);
        if (ver) setNeedsInstallPerm(!ver.canInstallPackages);
      }
      setLatestApk(rel);
      if (!rel) {
        setUpdateFeedback({
          type: 'err',
          text: L(
            '서버에서 최신 APK 버전 정보를 불러오지 못했습니다.',
            '最新APK情報の取得に失敗しました。',
            'Could not fetch latest APK version info.'
          ),
        });
      } else if (ver && rel.versionCode <= ver.versionCode) {
        setUpdateFeedback({
          type: 'ok',
          text: L(
            `현재 최신 버전(v${ver.versionName})을 사용 중입니다.`,
            `現在最新バージョン(v${ver.versionName})です。`,
            `You are on the latest version (v${ver.versionName}).`
          ),
        });
      }
    } finally {
      setIsCheckingUpdate(false);
    }
  };

  const handleStartApkUpdate = async () => {
    if (!latestApk?.apkUrl || isUpdatingApk) return;
    setUpdateFeedback(null);
    setUpdateProgress(null);

    // Fallback for older v1.0 APK that predates the native in-app installer
    if (!appVersion) {
      window.open(latestApk.apkUrl, '_blank', 'noopener');
      return;
    }

    setIsUpdatingApk(true);
    const res = await downloadAndInstallAndroidApk(latestApk.apkUrl, latestApk.sha256);
    if (res.needsInstallPermission) {
      setIsUpdatingApk(false);
      setNeedsInstallPerm(true);
      setUpdateFeedback({
        type: 'err',
        text: L(
          '먼저 [앱 설치 권한 허용하기]를 켜고 돌아온 뒤 다시 눌러주세요.',
          '先に「アプリインストール許可」をONにして戻ってから再度お試しください。',
          'Please enable "Install unknown apps" permission first, then tap Update again.'
        ),
      });
      return;
    }
    if (!res.ok) {
      setIsUpdatingApk(false);
      if (res.error === 'UNSUPPORTED_OLD_APK') {
        window.open(latestApk.apkUrl, '_blank', 'noopener');
        return;
      }
      setUpdateFeedback({
        type: 'err',
        text:
          res.error ||
          L(
            'APK 업데이트를 시작하지 못했습니다.',
            'APKアップデートを開始できませんでした。',
            'Failed to start APK update.'
          ),
      });
    }
  };

  useEffect(() => {
    if (!isOpen || !user) return;
    setName(user.name);
    setDesktopPercent(parseFontScalePercent(user.fontSize));
    setMobilePercent(parseFontScalePercent(user.mobileFontSize || user.fontSize));
    setPushEnabled(user.pushEnabled !== false);
    const hydratedPrefs = sanitizeNotificationPrefs(user.notificationPrefs);
    setNotifPrefs(hydratedPrefs);
    latestNotifPrefsRef.current = hydratedPrefs;
    setNotifSaveStatus('idle');
    setSaveMessage(null);
    setPushFeedback(null);

    const standalone =
      isNativeAndroid ||
      window.matchMedia('(display-mode: standalone)').matches ||
      Boolean((navigator as unknown as { standalone?: boolean }).standalone);
    setIsStandalone(standalone);

    void getCurrentPushPermissionState().then((perm) => setPermissionState(perm));

    api
      .get<{ subscribedCount: number; pushEnabled: boolean }>('/push/status')
      .then((res) => {
        setSubscribedCount(res.subscribedCount || 0);
        setPushEnabled(res.pushEnabled);
      })
      .catch(() => {
        // ignore status error
      });

    if (user.role === 'ADMIN') {
      api
        .get<{ status: any }>('/system/cloud-sync')
        .then((res) => {
          if (res?.status) setCloudSync(res.status);
        })
        .catch(() => {
          // ignore cloud sync status error
        });
    } else {
      setCloudSync(null);
    }
    // Only re-initialize when modal opens (do not wipe saveMessage when user updates)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, user?.id]);

  // Live preview of font scale while editing
  const handleDesktopPercentChange = (next: number) => {
    const clamped = Math.min(150, Math.max(80, Math.round(next / 5) * 5));
    setDesktopPercent(clamped);
    applyFontScale(`${clamped}%`, 'desktop');
  };

  const handleMobilePercentChange = (next: number) => {
    const clamped = Math.min(150, Math.max(80, Math.round(next / 5) * 5));
    setMobilePercent(clamped);
    applyFontScale(`${clamped}%`, 'mobile');
  };

  const handleClose = () => {
    // Revert any unsaved font scale preview back to user's saved values
    if (user) {
      applyFontScale(user.fontSize || '100%', 'desktop');
      applyFontScale(user.mobileFontSize || user.fontSize || '100%', 'mobile');
    }
    onClose();
  };

  const handleSaveProfile = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!name.trim()) return;
    setIsSaving(true);
    setSaveMessage(null);
    try {
      await updatePreferences({
        name: name.trim(),
        fontSize: `${desktopPercent}%`,
        mobileFontSize: `${mobilePercent}%`,
      });
      setSaveMessage({
        type: 'ok',
        text: L('설정이 저장되었습니다.', '設定を保存しました。', 'Settings saved.'),
      });
    } catch (err: any) {
      setSaveMessage({
        type: 'err',
        text:
          err?.message ||
          L('저장에 실패했습니다.', '保存に失敗しました。', 'Failed to save settings.'),
      });
    } finally {
      setIsSaving(false);
    }
  };

  const handleEnablePush = async () => {
    setIsPushBusy(true);
    setPushFeedback(null);
    try {
      const result = await ensurePushSubscriptionSynced(true);
      setPermissionState(await getCurrentPushPermissionState());
      if (!result.ok) {
        const msg =
          result.reason === 'denied'
            ? isNativeAndroid
              ? L(
                  '안드로이드 앱 알림 권한이 차단되어 있습니다. 기기 설정에서 MindSync 알림을 허용해주세요.',
                  'Androidの通知権限がブロックされています。端末設定でMindSyncの通知を許可してください。',
                  'Android notification permission is blocked. Enable MindSync notifications in system settings.'
                )
              : L(
                  '브라우저 알림 권한이 차단되어 있습니다. 주소창 왼쪽 자물쇠 아이콘에서 알림을 허용해주세요.',
                  'ブラウザの通知権限がブロックされています。URLバー左側のアイコンから通知を許可してください。',
                  'Browser notifications are blocked. Allow notifications from your browser site settings.'
                )
            : result.reason === 'unsupported'
              ? L(
                  '현재 환경에서는 웹 푸시를 지원하지 않습니다. (iOS는 "홈 화면에 추가" 후 앱에서 실행해주세요)',
                  'この環境ではWebプッシュが利用できません。(iOSは「ホーム画面に追加」後にアプリから開いてください)',
                  'Web Push is not supported in this context. On iOS, add to Home Screen first.'
                )
              : L(
                  '알림 권한이 허용되지 않았습니다.',
                  '通知が許可されませんでした。',
                  'Notification permission was not granted.'
                );
        setPushFeedback({ type: 'err', text: msg });
        return;
      }

      await updatePreferences({ pushEnabled: true });
      setPushEnabled(true);
      const status = await api
        .get<{ subscribedCount: number; pushEnabled: boolean }>('/push/status')
        .catch(() => null);
      if (status) setSubscribedCount(status.subscribedCount);

      setPushFeedback({
        type: 'ok',
        text: L(
          '이 기기에 푸시 알림이 활성화되었습니다.',
          'この端末でプッシュ通知が有効になりました。',
          'Push notifications enabled on this device.'
        ),
      });
    } finally {
      setIsPushBusy(false);
    }
  };

  const handleDisablePush = async () => {
    setIsPushBusy(true);
    setPushFeedback(null);
    try {
      await unsubscribeCurrentPush();
      await updatePreferences({ pushEnabled: false });
      setPushEnabled(false);
      const status = await api
        .get<{ subscribedCount: number; pushEnabled: boolean }>('/push/status')
        .catch(() => null);
      if (status) setSubscribedCount(status.subscribedCount);

      setPushFeedback({
        type: 'ok',
        text: L(
          '푸시 알림이 비활성화되었습니다.',
          'プッシュ通知を無効にしました。',
          'Push notifications disabled.'
        ),
      });
    } finally {
      setIsPushBusy(false);
    }
  };

  useEffect(() => {
    return () => {
      if (notifSaveTimerRef.current !== null) {
        window.clearTimeout(notifSaveTimerRef.current);
      }
      if (notifSavedClearRef.current !== null) {
        window.clearTimeout(notifSavedClearRef.current);
      }
    };
  }, []);

  const commitNotificationPrefsNow = async (next: NotificationPreferencesMap) => {
    if (notifSaveTimerRef.current !== null) {
      window.clearTimeout(notifSaveTimerRef.current);
      notifSaveTimerRef.current = null;
    }
    setNotifSaveStatus('saving');
    try {
      await updatePreferences({ notificationPrefs: next });
      setNotifSaveStatus('saved');
      if (notifSavedClearRef.current !== null) {
        window.clearTimeout(notifSavedClearRef.current);
      }
      notifSavedClearRef.current = window.setTimeout(() => {
        setNotifSaveStatus('idle');
      }, 1800);
    } catch {
      setNotifSaveStatus('idle');
    }
  };

  const persistNotificationPrefs = (next: NotificationPreferencesMap, immediate = false) => {
    setNotifPrefs(next);
    latestNotifPrefsRef.current = next;
    syncNativeNotificationPrefs(buildNativeNotificationPrefsPayload(next));
    if (immediate) {
      void commitNotificationPrefsNow(next);
      return;
    }
    setNotifSaveStatus('saving');
    if (notifSaveTimerRef.current !== null) {
      window.clearTimeout(notifSaveTimerRef.current);
    }
    notifSaveTimerRef.current = window.setTimeout(() => {
      notifSaveTimerRef.current = null;
      void commitNotificationPrefsNow(latestNotifPrefsRef.current);
    }, 350);
  };

  const updateCategoryPref = (
    categoryId: NotificationCategoryId,
    patch: Partial<NotificationCategoryPreference>,
    immediate = false
  ) => {
    const prev = latestNotifPrefsRef.current;
    const next: NotificationPreferencesMap = {
      ...prev,
      [categoryId]: {
        ...prev[categoryId],
        ...patch,
      },
    };
    persistNotificationPrefs(next, immediate);
  };

  const updateItemPref = (
    itemId: NotificationItemId,
    patch: Partial<NotificationItemOverride>,
    immediate = false
  ) => {
    const prev = latestNotifPrefsRef.current;
    const parentCat = NOTIFICATION_ITEM_TO_CATEGORY[itemId];
    const parentPref = prev[parentCat];
    const curOverride = prev.items?.[itemId] || {};
    const touchesAudioOrVibe =
      patch.soundPreset !== undefined ||
      patch.volume !== undefined ||
      patch.vibrate !== undefined ||
      patch.vibrationStrength !== undefined;

    const nextEnabled =
      patch.enabled !== undefined ? patch.enabled : curOverride.enabled !== false;
    const nextCustomMode =
      patch.customMode !== undefined
        ? patch.customMode
        : touchesAudioOrVibe
          ? true
          : Boolean(curOverride.customMode);

    const nextItems: Partial<Record<NotificationItemId, NotificationItemOverride>> = {
      ...(prev.items || {}),
    };

    if (!nextCustomMode && nextEnabled) {
      delete nextItems[itemId];
    } else if (!nextCustomMode) {
      nextItems[itemId] = { enabled: false };
    } else {
      const merged: NotificationItemOverride = {
        ...(nextEnabled ? {} : { enabled: false }),
        customMode: true,
        soundPreset: patch.soundPreset ?? curOverride.soundPreset ?? parentPref.soundPreset,
        volume: patch.volume ?? curOverride.volume ?? parentPref.volume,
        vibrate: patch.vibrate ?? curOverride.vibrate ?? parentPref.vibrate,
        vibrationStrength:
          patch.vibrationStrength ??
          curOverride.vibrationStrength ??
          parentPref.vibrationStrength,
      };
      nextItems[itemId] = merged;
    }

    persistNotificationPrefs({ ...prev, items: nextItems }, immediate);
  };

  const handleResetNotificationPrefs = () => {
    const defaults = cloneDefaultNotificationPrefs();
    persistNotificationPrefs(defaults, true);
  };

  const handleSendTestPush = async (
    category: NotificationCategoryId = 'calendar_activity',
    itemId?: NotificationItemId,
    itemLabel?: string
  ) => {
    setIsPushBusy(true);
    setPushFeedback(null);
    try {
      const synced = await ensurePushSubscriptionSynced(true);
      setPermissionState(await getCurrentPushPermissionState());
      if (!synced.ok) {
        setPushFeedback({
          type: 'err',
          text:
            synced.reason === 'error' && synced.detail
              ? L(
                  `푸시 기기 등록 실패: ${synced.detail}`,
                  `プッシュ端末登録に失敗: ${synced.detail}`,
                  `Push device registration failed: ${synced.detail}`
                )
              : L(
                  '먼저 알림 권한을 허용해야 테스트 알림을 보낼 수 있습니다.',
                  '先に通知許可が必要です。',
                  'Please allow notifications first.'
                ),
        });
        return;
      }

      if (!pushEnabled) {
        await updatePreferences({ pushEnabled: true });
        setPushEnabled(true);
      }

      // Ensure latest category/item settings are flushed before testing
      if (notifSaveTimerRef.current !== null) {
        await commitNotificationPrefsNow(latestNotifPrefsRef.current);
      }

      const res = await api.post<{
        success: boolean;
        sent: number;
        webSent?: number;
        fcmSent?: number;
        fcmAttempted?: number;
        fcmErrors?: string[];
        fcmConfigured?: boolean;
      }>('/push/test', {
        category,
        ...(itemId ? { itemId } : {}),
        ...(itemLabel ? { label: itemLabel } : {}),
        channel: category === 'todo_alarm' ? 'alarm' : 'general',
      });
      const status = await api
        .get<{ subscribedCount: number; pushEnabled: boolean }>('/push/status')
        .catch(() => null);
      if (status) setSubscribedCount(status.subscribedCount);

      const catMeta = NOTIFICATION_CATEGORY_META.find((m) => m.id === category);
      const displayLabel =
        itemLabel || (catMeta ? L(catMeta.titleKo, catMeta.titleJa, catMeta.titleEn) : category);

      if (isNativeAndroid && (res.fcmSent ?? 0) === 0) {
        const fcmErr =
          res.fcmErrors && res.fcmErrors.length > 0
            ? res.fcmErrors[0]
            : res.fcmConfigured === false
              ? L(
                  '서버에 Firebase 서비스 계정이 설정되지 않았습니다.',
                  'サーバーにFirebaseサービスアカウントが設定されていません。',
                  'Firebase service account is not configured on the server.'
                )
              : L(
                  'Android 기기 토큰이 서버에 등록되지 않았습니다.',
                  'Android端末トークンがサーバーに登録されていません。',
                  'Android device token is not registered on the server.'
                );
        setPushFeedback({
          type: 'err',
          text: L(
            `[${displayLabel}] Android 푸시 전송 실패: ${fcmErr}`,
            `[${displayLabel}] Androidプッシュ送信失敗: ${fcmErr}`,
            `[${displayLabel}] Android push failed: ${fcmErr}`
          ),
        });
        return;
      }

      if (res.sent > 0) {
        setPushFeedback({
          type: 'ok',
          text: L(
            `[${displayLabel}] 테스트 푸시를 ${res.sent}개 기기로 전송했습니다.`,
            `[${displayLabel}] テスト通知を ${res.sent} 台の端末に送信しました。`,
            `Sent [${displayLabel}] test push to ${res.sent} device(s).`
          ),
        });
      } else {
        setPushFeedback({
          type: 'err',
          text: L(
            '등록된 활성 푸시 기기가 없습니다. 알림을 다시 활성화해주세요.',
            '有効な登録端末がありません。再度有効にしてください。',
            'No active push subscription found. Please re-enable notifications.'
          ),
        });
      }
    } catch (err: any) {
      setPushFeedback({
        type: 'err',
        text:
          err?.message ||
          L(
            '테스트 알림 전송에 실패했습니다.',
            'テスト通知の送信に失敗しました。',
            'Failed to send test notification.'
          ),
      });
    } finally {
      setIsPushBusy(false);
    }
  };

  if (!isOpen || !user) return null;

  const pushSupported = isPushSupported();

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 backdrop-blur-xs p-3 sm:p-4">
      <div className="bg-white rounded-2xl border border-ivory-300 shadow-2xl w-full max-w-lg max-h-[90vh] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="px-5 py-3.5 border-b border-ivory-200 flex items-center justify-between bg-ivory-50/70">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-forest-800 text-white flex items-center justify-center shrink-0">
              <User className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="font-bold text-sm text-charcoal-900 truncate">
                {L('프로필 및 환경 설정', 'プロフィール・環境設定', 'Profile & Preferences')}
              </h2>
              <p className="text-[11px] text-charcoal-500 truncate">{user.email}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={handleClose}
            className="p-1.5 rounded-lg text-charcoal-500 hover:text-charcoal-900 hover:bg-ivory-200 transition"
            aria-label={L('닫기', '閉じる', 'Close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 overflow-y-auto p-5 space-y-5">
          {/* Section 1: Profile & Font Scale */}
          <form onSubmit={handleSaveProfile} className="space-y-4">
            <div>
              <label className="block text-xs font-bold text-charcoal-700 mb-1">
                {L('표시 이름', '表示名', 'Display Name')}
              </label>
              <input
                type="text"
                value={name}
                onChange={(e) => setName(e.target.value)}
                required
                className="w-full px-3 py-2 text-sm border border-ivory-300 rounded-xl bg-white focus:outline-none focus:border-forest-600"
                placeholder={L('이름 입력', '名前を入力', 'Your name')}
              />
            </div>

            {/* Language Selector (especially helpful on mobile where top switcher is compact) */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold text-charcoal-700 mb-1.5">
                <Globe className="w-3.5 h-3.5 text-forest-700" />
                {L('언어 설정', '言語設定', 'Language')}
              </label>
              <div className="grid grid-cols-3 gap-1.5 bg-ivory-100 p-1 rounded-xl border border-ivory-200">
                {(['ko', 'ja', 'en'] as const).map((lang) => (
                  <button
                    key={lang}
                    type="button"
                    onClick={() => setLanguage(lang)}
                    className={`py-1.5 rounded-lg text-xs font-bold transition ${
                      language === lang
                        ? 'bg-forest-800 text-white shadow-xs'
                        : 'text-charcoal-600 hover:text-charcoal-900'
                    }`}
                  >
                    {lang === 'ko' ? '한국어' : lang === 'ja' ? '日本語' : 'English'}
                  </button>
                ))}
              </div>
            </div>

            {/* Theme Selector (Light / Dark / System) */}
            <div>
              <label className="flex items-center gap-1.5 text-xs font-bold text-charcoal-700 mb-1.5">
                {themeMode === 'dark' ? (
                  <Moon className="w-3.5 h-3.5 text-forest-700" />
                ) : themeMode === 'light' ? (
                  <Sun className="w-3.5 h-3.5 text-forest-700" />
                ) : (
                  <Monitor className="w-3.5 h-3.5 text-forest-700" />
                )}
                {L('화면 테마', 'テーマ設定', 'Appearance')}
              </label>
              <div
                role="radiogroup"
                aria-label={L('화면 테마', 'テーマ設定', 'Appearance')}
                className="grid grid-cols-3 gap-1.5 bg-ivory-100 p-1 rounded-xl border border-ivory-200"
              >
                {(
                  [
                    {
                      mode: 'light',
                      icon: Sun,
                      label: L('라이트모드', 'ライト', 'Light'),
                    },
                    {
                      mode: 'dark',
                      icon: Moon,
                      label: L('다크모드', 'ダーク', 'Dark'),
                    },
                    {
                      mode: 'system',
                      icon: Monitor,
                      label: L('시스템 설정', 'システム', 'System'),
                    },
                  ] as Array<{ mode: ThemeMode; icon: typeof Sun; label: string }>
                ).map(({ mode, icon: Icon, label }) => {
                  const active = themeMode === mode;
                  return (
                    <button
                      key={mode}
                      type="button"
                      role="radio"
                      aria-checked={active}
                      onClick={() => setThemeMode(mode)}
                      className={`py-1.5 px-1.5 rounded-lg text-[13px] sm:text-xs font-bold transition inline-flex items-center justify-center gap-1 whitespace-nowrap ${
                        active
                          ? 'bg-forest-800 text-white shadow-xs'
                          : 'text-charcoal-600 hover:text-charcoal-900'
                      }`}
                    >
                      <Icon className="w-3.5 h-3.5 shrink-0" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
              {themeMode === 'system' && (
                <p className="mt-1 text-[11px] text-charcoal-500">
                  {systemTheme === 'dark'
                    ? L(
                        '현재 기기 설정에 따라 다크모드가 적용되어 있습니다.',
                        '端末設定に合わせてダークモードが適用されています。',
                        'Following your device setting (currently Dark).'
                      )
                    : L(
                        '현재 기기 설정에 따라 라이트모드가 적용되어 있습니다.',
                        '端末設定に合わせてライトモードが適用されています。',
                        'Following your device setting (currently Light).'
                      )}
                </p>
              )}
            </div>

            {/* Font Scale */}
            <div className="p-3.5 rounded-xl bg-ivory-50 border border-ivory-200 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-xs font-bold text-charcoal-900">
                    {L('글자 크기 조절', '文字サイズ調整', 'Font Size Scale')}
                  </div>
                  <p className="text-[11px] text-charcoal-500">
                    {L(
                      `100%가 사내 워크스페이스와 동일한 기본 크기입니다. (현재 창 너비 ${viewportWidth}px · ${
                        isMobileViewport ? '모바일(<1024px) 기준 적용' : 'PC(1024px 이상) 기준 적용'
                      })`,
                      `100%が社内ワークスペースと同じ標準サイズです。(現在幅 ${viewportWidth}px · ${
                        isMobileViewport ? 'モバイル基準適用中' : 'PC基準適用中'
                      })`,
                      `100% matches NYGC baseline. (Width ${viewportWidth}px · ${
                        isMobileViewport ? 'Mobile (<1024px)' : 'Desktop (>=1024px)'
                      } active)`
                    )}
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    handleDesktopPercentChange(100);
                    handleMobilePercentChange(100);
                  }}
                  className="inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-bold bg-white border border-ivory-300 text-charcoal-700 hover:bg-ivory-100 shrink-0"
                >
                  <RotateCcw className="w-3 h-3" />
                  100%
                </button>
              </div>

              {/* PC / Desktop Font Scale */}
              <div
                className={`p-2.5 rounded-lg border ${
                  !isMobileViewport
                    ? 'bg-white border-forest-300 ring-1 ring-forest-200'
                    : 'bg-white/70 border-ivory-200'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-charcoal-800">
                    <Monitor className="w-3.5 h-3.5 text-forest-700" />
                    {L('PC 화면 글자 크기', 'PC画面の文字サイズ', 'Desktop Font Size')}
                    {!isMobileViewport && (
                      <span className="px-1.5 py-0.5 rounded bg-forest-100 text-forest-800 text-[10px]">
                        {L('현재 화면', '現在適用中', 'Active')}
                      </span>
                    )}
                  </span>
                  <span className="text-xs font-bold text-forest-800 tabular-nums">
                    {desktopPercent}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleDesktopPercentChange(desktopPercent - 5)}
                    className="p-1 rounded-lg border border-ivory-300 hover:bg-ivory-100 text-charcoal-700"
                    title="-5%"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={80}
                    max={150}
                    step={5}
                    value={desktopPercent}
                    onChange={(e) => handleDesktopPercentChange(Number(e.target.value))}
                    className="flex-1 accent-forest-700"
                  />
                  <button
                    type="button"
                    onClick={() => handleDesktopPercentChange(desktopPercent + 5)}
                    className="p-1 rounded-lg border border-ivory-300 hover:bg-ivory-100 text-charcoal-700"
                    title="+5%"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {/* Mobile Font Scale */}
              <div
                className={`p-2.5 rounded-lg border ${
                  isMobileViewport
                    ? 'bg-white border-forest-300 ring-1 ring-forest-200'
                    : 'bg-white/70 border-ivory-200'
                }`}
              >
                <div className="flex items-center justify-between mb-1.5">
                  <span className="inline-flex items-center gap-1.5 text-xs font-bold text-charcoal-800">
                    <Smartphone className="w-3.5 h-3.5 text-forest-700" />
                    {L('모바일 화면 글자 크기', 'モバイル画面の文字サイズ', 'Mobile Font Size')}
                    {isMobileViewport && (
                      <span className="px-1.5 py-0.5 rounded bg-forest-100 text-forest-800 text-[10px]">
                        {L('현재 화면', '現在適用中', 'Active')}
                      </span>
                    )}
                  </span>
                  <span className="text-xs font-bold text-forest-800 tabular-nums">
                    {mobilePercent}%
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleMobilePercentChange(mobilePercent - 5)}
                    className="p-1 rounded-lg border border-ivory-300 hover:bg-ivory-100 text-charcoal-700"
                    title="-5%"
                  >
                    <Minus className="w-3.5 h-3.5" />
                  </button>
                  <input
                    type="range"
                    min={80}
                    max={150}
                    step={5}
                    value={mobilePercent}
                    onChange={(e) => handleMobilePercentChange(Number(e.target.value))}
                    className="flex-1 accent-forest-700"
                  />
                  <button
                    type="button"
                    onClick={() => handleMobilePercentChange(mobilePercent + 5)}
                    className="p-1 rounded-lg border border-ivory-300 hover:bg-ivory-100 text-charcoal-700"
                    title="+5%"
                  >
                    <Plus className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>

            {saveMessage && (
              <div
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 ${
                  saveMessage.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                {saveMessage.type === 'ok' ? (
                  <Check className="w-4 h-4 shrink-0" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0" />
                )}
                <span>{saveMessage.text}</span>
              </div>
            )}

            <div className="flex justify-end">
              <button
                type="submit"
                disabled={isSaving || !name.trim()}
                className="px-4 py-2 rounded-xl bg-forest-800 hover:bg-forest-900 disabled:opacity-50 text-white text-xs font-bold transition shadow-xs"
              >
                {isSaving
                  ? L('저장 중...', '保存中...', 'Saving...')
                  : L('이름·글자크기 저장', 'プロフィール・文字サイズを保存', 'Save Profile & Font')}
              </button>
            </div>
          </form>

          <hr className="border-ivory-200" />

          {/* Section 2: App / PWA Status */}
          <div className="p-3.5 rounded-xl bg-ivory-50 border border-ivory-200 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                <Download className="w-4 h-4 text-forest-800 shrink-0" />
                <span className="text-xs font-bold text-charcoal-900">
                  {isNativeAndroid
                    ? L('MindSync Android 앱', 'MindSync Androidアプリ', 'MindSync Android App')
                    : L('PWA 앱 설치', 'PWAアプリインストール', 'Install as App (PWA)')}
                </span>
              </div>
              {isStandalone && (
                <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[11px] font-bold">
                  <Check className="w-3 h-3" />
                  {isNativeAndroid
                    ? L('네이티브 앱 실행 중', 'ネイティブアプリ起動中', 'Native App')
                    : L('앱 모드로 실행 중', 'アプリモード起動中', 'Installed')}
                </span>
              )}
            </div>

            {isNativeAndroid ? (
              <div className="space-y-2.5">
                <p className="text-[11px] text-charcoal-600">
                  {L(
                    'MindSync Android 앱으로 실행 중입니다. 새 APK 버전이 나오면 아래에서 바로 다운로드·업데이트하고 자동으로 재기동할 수 있습니다.',
                    'MindSync Androidアプリで起動中です。新しいAPKバージョンはここから直接ダウンロード・更新して自動再起動できます。',
                    'Running in MindSync Android App. Download, install, and auto-relaunch new APK updates right here.'
                  )}
                </p>

                {/* Installed vs Latest Version Info */}
                <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                  <span className="px-2 py-0.5 rounded-full bg-white text-charcoal-700 border border-ivory-300 font-bold">
                    {L('현재 버전: ', '現在: ', 'Installed: ')}
                    v{appVersion?.versionName || '1.0'}
                    {appVersion ? ` (${appVersion.versionCode})` : ''}
                  </span>
                  {latestApk && (
                    <span
                      className={`px-2 py-0.5 rounded-full font-bold border ${
                        !appVersion || latestApk.versionCode > appVersion.versionCode
                          ? 'bg-rose-50 text-rose-800 border-rose-200'
                          : 'bg-emerald-50 text-emerald-800 border-emerald-200'
                      }`}
                    >
                      {!appVersion || latestApk.versionCode > appVersion.versionCode
                        ? L(
                            `새 버전 v${latestApk.versionName} 있음`,
                            `新バージョン v${latestApk.versionName} あり`,
                            `Update v${latestApk.versionName} available`
                          )
                        : L(
                            `최신 버전 (v${latestApk.versionName})`,
                            `最新 (v${latestApk.versionName})`,
                            `Up to date (v${latestApk.versionName})`
                          )}
                    </span>
                  )}
                </div>

                {/* Optional Release Notes when an update is available */}
                {latestApk && (!appVersion || latestApk.versionCode > appVersion.versionCode) && (
                  <p className="text-[11px] text-charcoal-700 bg-white/80 border border-ivory-200 rounded-lg px-2.5 py-1.5 leading-relaxed">
                    {L(
                      latestApk.notesKo || '',
                      latestApk.notesJa || latestApk.notesKo || '',
                      latestApk.notesEn || latestApk.notesKo || ''
                    )}
                  </p>
                )}

                {/* Download Progress Bar */}
                {isUpdatingApk && updateProgress && (
                  <div className="space-y-1 bg-white border border-forest-200 rounded-xl p-2.5">
                    <div className="flex items-center justify-between text-[11px] font-bold text-forest-900">
                      <span>
                        {updateProgress.stage === 'verifying'
                          ? L('무결성 확인 중...', '整合性チェック中...', 'Verifying APK...')
                          : updateProgress.stage === 'installing'
                            ? L('설치 화면 여는 중...', 'インストーラー起動中...', 'Opening installer...')
                            : L('새 APK 다운로드 중...', '新しいAPKをダウンロード中...', 'Downloading APK...')}
                      </span>
                      <span className="tabular-nums">
                        {updateProgress.percent >= 0 ? `${updateProgress.percent}%` : '...'}
                      </span>
                    </div>
                    <div className="w-full h-2 rounded-full bg-ivory-200 overflow-hidden">
                      <div
                        className="w-full h-full bg-forest-700 origin-left transition-transform duration-200"
                        style={{
                          transform: `scaleX(${
                            (updateProgress.percent >= 0
                              ? Math.min(100, Math.max(4, updateProgress.percent))
                              : 35) / 100
                          })`,
                        }}
                      />
                    </div>
                    {updateProgress.downloadedBytes > 0 && (
                      <div className="text-[10px] text-charcoal-500 tabular-nums">
                        {(updateProgress.downloadedBytes / (1024 * 1024)).toFixed(1)} MB
                        {updateProgress.totalBytes > 0
                          ? ` / ${(updateProgress.totalBytes / (1024 * 1024)).toFixed(1)} MB`
                          : ''}
                      </div>
                    )}
                  </div>
                )}

                {updateFeedback && (
                  <div
                    className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-start gap-2 ${
                      updateFeedback.type === 'ok'
                        ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                        : 'bg-rose-50 text-rose-800 border border-rose-200'
                    }`}
                  >
                    {updateFeedback.type === 'ok' ? (
                      <Check className="w-4 h-4 shrink-0 mt-0.5" />
                    ) : (
                      <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                    )}
                    <span>{updateFeedback.text}</span>
                  </div>
                )}

                {/* Action Buttons */}
                <div className="flex flex-wrap items-center gap-2">
                  {needsInstallPerm && appVersion && (
                    <button
                      type="button"
                      onClick={() => void openAndroidInstallUnknownAppsSettings()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold transition"
                    >
                      <Shield className="w-3.5 h-3.5" />
                      {L('앱 설치 권한 허용하기', 'インストール権限を許可', 'Allow App Installs')}
                    </button>
                  )}

                  {latestApk && (!appVersion || latestApk.versionCode > appVersion.versionCode) ? (
                    <button
                      type="button"
                      disabled={isUpdatingApk}
                      onClick={() => void handleStartApkUpdate()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold transition disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5" />
                      {L(
                        `v${latestApk.versionName} 다운로드 및 업데이트`,
                        `v${latestApk.versionName} をダウンロード・更新`,
                        `Download & Update v${latestApk.versionName}`
                      )}
                    </button>
                  ) : (
                    latestApk && (
                      <button
                        type="button"
                        disabled={isUpdatingApk}
                        onClick={() => void handleStartApkUpdate()}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-ivory-300 hover:bg-ivory-100 text-charcoal-700 text-xs font-bold transition disabled:opacity-50"
                      >
                        <Download className="w-3.5 h-3.5" />
                        {L(
                          `v${latestApk.versionName} 다시 설치`,
                          `v${latestApk.versionName} を再インストール`,
                          `Reinstall v${latestApk.versionName}`
                        )}
                      </button>
                    )
                  )}

                  <button
                    type="button"
                    disabled={isCheckingUpdate || isUpdatingApk}
                    onClick={() => void handleCheckApkUpdate()}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-xl bg-white border border-ivory-300 hover:bg-ivory-100 text-charcoal-700 text-xs font-bold transition disabled:opacity-50"
                  >
                    <RefreshCw className={`w-3.5 h-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`} />
                    {L('업데이트 확인', '更新を確認', 'Check Updates')}
                  </button>
                </div>
              </div>
            ) : isStandalone ? (
              <p className="text-[11px] text-charcoal-600">
                {L(
                  '홈 화면 / 데스크톱 앱으로 설치되어 실행 중입니다.',
                  'ホーム画面 / デスクトップアプリとしてインストール済みです。',
                  'Running as an installed standalone PWA.'
                )}
              </p>
            ) : deferredInstallPrompt ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <p className="text-[11px] text-charcoal-600 flex-1 min-w-[200px]">
                  {L(
                    '브라우저 주소창 없이 단독 앱처럼 빠르고 편리하게 사용할 수 있습니다.',
                    'ブラウザの枠なしでアプリのように素早く起動できます。',
                    'Install on your home screen or desktop for an app-like experience.'
                  )}
                </p>
                <button
                  type="button"
                  onClick={() => void onInstallPwa()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold transition shrink-0"
                >
                  <Download className="w-3.5 h-3.5" />
                  {L('앱으로 설치하기', 'アプリをインストール', 'Install App')}
                </button>
              </div>
            ) : isIos ? (
              <p className="text-[11px] text-charcoal-600 leading-relaxed">
                {L(
                  'iPhone / iPad에서는 Safari 하단 [공유(↑)] 버튼을 누른 뒤 [홈 화면에 추가]를 선택하면 앱으로 설치됩니다. (iOS 푸시 알림은 설치 후 앱 아이콘으로 실행해야 동작합니다)',
                  'iPhone / iPadでは Safari 下部の [共有] ボタンから「ホーム画面に追加」を選択するとアプリとして利用できます。（iOSのプッシュ通知も追加後のアプリから有効化できます）',
                  'On iPhone/iPad, tap Share in Safari and choose "Add to Home Screen".'
                )}
              </p>
            ) : (
              <p className="text-[11px] text-charcoal-600 leading-relaxed">
                {L(
                  'Chrome / Edge 우측 상단 메뉴 또는 주소창 우측 [앱 설치] 아이콘을 눌러 홈 화면/바탕화면에 설치할 수 있습니다.',
                  'Chrome / Edge のアドレスバー右側の「アプリをインストール」アイコン、またはブラウザメニューからインストールできます。',
                  'Use your browser address bar install icon or menu -> Install App.'
                )}
              </p>
            )}

            {/* Android Web Browser direct APK install helper */}
            {isAndroidBrowser && latestApk && (
              <div className="pt-2 border-t border-ivory-200 flex flex-wrap items-center justify-between gap-2">
                <span className="text-[11px] text-charcoal-600">
                  {L(
                    `백그라운드 알람·잠금화면 알림용 Android 전용 앱 (v${latestApk.versionName})`,
                    `バックグラウンドアラーム対応 Android専用アプリ (v${latestApk.versionName})`,
                    `Android Native APK with lockscreen alarms (v${latestApk.versionName})`
                  )}
                </span>
                <a
                  href={latestApk.apkUrl}
                  download={`MindSync-v${latestApk.versionName}.apk`}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold transition shrink-0"
                >
                  <Smartphone className="w-3.5 h-3.5" />
                  {L('Android APK 다운로드', 'Android APK ダウンロード', 'Download Android APK')}
                </a>
              </div>
            )}
          </div>

          {/* Section 3: Push Notifications & Custom Alarm Sounds */}
          <div className="p-3.5 rounded-xl bg-ivory-50 border border-ivory-200 space-y-3">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2">
                {pushEnabled && permissionState === 'granted' ? (
                  <Bell className="w-4 h-4 text-forest-800 shrink-0" />
                ) : (
                  <BellOff className="w-4 h-4 text-charcoal-500 shrink-0" />
                )}
                <div>
                  <div className="text-xs font-bold text-charcoal-900">
                    {L('푸시 알림 · 알림음 설정', 'プッシュ通知・通知音設定', 'Push Notifications & Sounds')}
                  </div>
                  <p className="text-[11px] text-charcoal-500">
                    {L(
                      '협업 턴 넘김, 새 일정·대화, 할일 마감 재촉 알림을 실시간으로 받습니다.',
                      'ターン引継ぎ、新規予定・メッセージ、ToDo期限リマインドを受信します。',
                      'Receive alerts for turn passes, new events/logs, and todo reminders.'
                    )}
                  </p>
                </div>
              </div>
            </div>

            <div className="flex flex-wrap items-center gap-2 text-[11px]">
              <span
                className={`px-2 py-0.5 rounded-full font-bold border ${
                  permissionState === 'granted'
                    ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                    : permissionState === 'denied'
                      ? 'bg-rose-50 text-rose-800 border-rose-200'
                      : 'bg-white text-charcoal-600 border-ivory-300'
                }`}
              >
                {isNativeAndroid
                  ? L('앱 알림 권한: ', 'アプリ通知権限: ', 'App Permission: ')
                  : L('브라우저 권한: ', '通知権限: ', 'Permission: ')}
                {permissionState === 'granted'
                  ? L('허용됨', '許可済み', 'Granted')
                  : permissionState === 'denied'
                    ? L('차단됨', 'ブロック中', 'Blocked')
                    : permissionState === 'unsupported'
                      ? L('미지원', '非対応', 'Unsupported')
                      : L('미설정', '未設定', 'Default')}
              </span>
              <span className="px-2 py-0.5 rounded-full bg-white text-charcoal-700 border border-ivory-300 font-bold">
                {L(
                  `등록된 기기 ${subscribedCount}대`,
                  `登録端末 ${subscribedCount}台`,
                  `${subscribedCount} device(s)`
                )}
              </span>
            </div>

            {pushFeedback && (
              <div
                className={`px-3 py-2 rounded-xl text-xs font-semibold flex items-start gap-2 ${
                  pushFeedback.type === 'ok'
                    ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                    : 'bg-rose-50 text-rose-800 border border-rose-200'
                }`}
              >
                {pushFeedback.type === 'ok' ? (
                  <Check className="w-4 h-4 shrink-0 mt-0.5" />
                ) : (
                  <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
                )}
                <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{pushFeedback.text}</span>
              </div>
            )}

            <div className="flex flex-wrap items-center gap-2">
              {pushEnabled && permissionState === 'granted' ? (
                <button
                  type="button"
                  disabled={isPushBusy}
                  onClick={() => void handleDisablePush()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-ivory-300 hover:bg-rose-50 hover:text-rose-700 hover:border-rose-200 text-charcoal-700 text-xs font-bold transition disabled:opacity-50"
                >
                  <BellOff className="w-3.5 h-3.5" />
                  {L('전체 알림 끄기', '全通知をOFF', 'Disable All Push')}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={isPushBusy || !pushSupported}
                  onClick={() => void handleEnablePush()}
                  className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-forest-800 hover:bg-forest-900 text-white text-xs font-bold transition disabled:opacity-50"
                >
                  <Bell className="w-3.5 h-3.5" />
                  {L('푸시 알림 켜기', 'プッシュ通知をONにする', 'Enable Push')}
                </button>
              )}

              <button
                type="button"
                disabled={isPushBusy || !pushSupported}
                onClick={() => void handleSendTestPush('calendar_activity')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-forest-300 text-forest-900 hover:bg-forest-50 text-xs font-bold transition disabled:opacity-50"
              >
                <Send className="w-3.5 h-3.5" />
                {L('일반 알림 테스트', '通常通知テスト', 'Test General')}
              </button>

              <button
                type="button"
                disabled={isPushBusy || !pushSupported}
                onClick={() => void handleSendTestPush('todo_alarm')}
                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-white border border-rose-300 text-rose-800 hover:bg-rose-50 text-xs font-bold transition disabled:opacity-50"
              >
                <BellRing className="w-3.5 h-3.5" />
                {L('재촉 알람 테스트', 'リマインドテスト', 'Test Alarm')}
              </button>
            </div>

            {/* Per-Category Detailed Notification Settings (7 Categories) */}
            <div className="pt-2.5 border-t border-ivory-200 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <div className="text-[11px] font-bold text-charcoal-900 flex items-center gap-1.5">
                    <Volume2 className="w-3.5 h-3.5 text-forest-700" />
                    {L('카테고리별 세부 알림 설정', 'カテゴリ別詳細通知設定', 'Per-Category Notification Settings')}
                  </div>
                  <p className="text-[10px] text-charcoal-500">
                    {L(
                      '각 항목을 눌러 알림음 종류·음량·진동 여부 및 세기를 개별 설정하세요.',
                      '各項目を開いて通知音・音量・振動のON/OFFと強さを個別に設定できます。',
                      'Tap any category to customize sound, volume, vibration, and intensity.'
                    )}
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {notifSaveStatus === 'saving' && (
                    <span className="text-[10px] font-bold text-charcoal-500">
                      {L('저장 중...', '保存中...', 'Saving...')}
                    </span>
                  )}
                  {notifSaveStatus === 'saved' && (
                    <span className="inline-flex items-center gap-0.5 text-[10px] font-bold text-emerald-700">
                      <Check className="w-3 h-3" />
                      {L('저장됨', '保存済', 'Saved')}
                    </span>
                  )}
                  <button
                    type="button"
                    onClick={handleResetNotificationPrefs}
                    className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-white border border-ivory-300 hover:bg-ivory-100 text-[10px] font-bold text-charcoal-600 transition"
                    title={L('모든 알림 설정을 기본값으로 초기화', '全通知設定を初期値に戻す', 'Reset all to defaults')}
                  >
                    <RotateCcw className="w-3 h-3" />
                    {L('초기화', '初期化', 'Reset')}
                  </button>
                </div>
              </div>

              <div className="space-y-1.5">
                {NOTIFICATION_CATEGORY_META.map((meta) => {
                  const pref = notifPrefs[meta.id];
                  const isExpanded = expandedCategory === meta.id;
                  const subItems = getItemsForCategory(meta.id);
                  const offSubCount = subItems.filter(
                    (it) => notifPrefs.items?.[it.id]?.enabled === false
                  ).length;
                  const customSubCount = subItems.filter(
                    (it) => Boolean(notifPrefs.items?.[it.id]?.customMode)
                  ).length;
                  const dotClass =
                    meta.accent === 'rose'
                      ? 'bg-rose-500'
                      : meta.accent === 'amber'
                        ? 'bg-amber-500'
                        : meta.accent === 'sky'
                          ? 'bg-sky-500'
                          : meta.accent === 'violet'
                            ? 'bg-violet-500'
                            : 'bg-forest-700';

                  const summaryParts = !pref.enabled
                    ? [L('꺼짐', 'OFF', 'Off')]
                    : [
                        pref.soundPreset === 'silent'
                          ? L('무음', '無音', 'Silent')
                          : `${getSoundPresetLabel(pref.soundPreset, L)} ${Math.round(pref.volume * 100)}%`,
                        pref.vibrate
                          ? L(
                              `진동 ${getVibrationStrengthLabel(pref.vibrationStrength, L)}`,
                              `振動 ${getVibrationStrengthLabel(pref.vibrationStrength, L)}`,
                              `Vibe ${getVibrationStrengthLabel(pref.vibrationStrength, L)}`
                            )
                          : L('진동 꺼짐', '振動OFF', 'No Vibe'),
                      ];
                  if (pref.enabled && offSubCount > 0) {
                    summaryParts.push(
                      L(`${offSubCount}개 꺼짐`, `${offSubCount}件OFF`, `${offSubCount} off`)
                    );
                  }
                  if (pref.enabled && customSubCount > 0) {
                    summaryParts.push(
                      L(`개별 ${customSubCount}`, `個別 ${customSubCount}`, `${customSubCount} custom`)
                    );
                  }
                  const summaryText = summaryParts.join(' · ');

                  return (
                    <div
                      key={meta.id}
                      className={`rounded-xl border transition ${
                        isExpanded
                          ? 'bg-white border-forest-300 shadow-xs'
                          : 'bg-white/80 border-ivory-200 hover:border-ivory-300'
                      }`}
                    >
                      {/* Category Row Header */}
                      <div className="flex items-center justify-between gap-2 px-3 py-2.5">
                        <button
                          type="button"
                          onClick={() => setExpandedCategory(isExpanded ? null : meta.id)}
                          className="flex items-center gap-2 min-w-0 flex-1 text-left"
                        >
                          <span
                            className={`w-2 h-2 rounded-full shrink-0 ${
                              pref.enabled ? dotClass : 'bg-charcoal-300'
                            }`}
                          />
                          <div className="min-w-0 flex-1">
                            <div className="flex items-center gap-1.5 min-w-0">
                              <span
                                className={`text-xs font-bold truncate ${
                                  pref.enabled ? 'text-charcoal-900' : 'text-charcoal-400'
                                }`}
                              >
                                {L(meta.titleKo, meta.titleJa, meta.titleEn)}
                              </span>
                              {subItems.length > 0 && (
                                <span className="text-[10px] font-bold text-charcoal-400 shrink-0">
                                  ({subItems.length})
                                </span>
                              )}
                            </div>
                            <div className="text-[10px] text-charcoal-500 truncate mt-0.5">
                              {summaryText}
                            </div>
                          </div>
                          {isExpanded ? (
                            <ChevronUp className="w-4 h-4 text-charcoal-400 shrink-0" />
                          ) : (
                            <ChevronDown className="w-4 h-4 text-charcoal-400 shrink-0" />
                          )}
                        </button>

                        {/* Category Master ON/OFF Switch */}
                        <button
                          type="button"
                          role="switch"
                          aria-checked={pref.enabled}
                          aria-label={L(meta.titleKo, meta.titleJa, meta.titleEn)}
                          onClick={() =>
                            updateCategoryPref(meta.id, { enabled: !pref.enabled }, true)
                          }
                          className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-[3px] transition-colors duration-200 ease-out ${
                            pref.enabled ? 'bg-forest-700' : 'bg-charcoal-300'
                          }`}
                        >
                          <span
                            className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                              pref.enabled ? 'translate-x-4' : 'translate-x-0'
                            }`}
                          />
                        </button>
                      </div>

                      {/* Expanded Per-Category Controls + Granular Sub-Items */}
                      {isExpanded && (
                        <div className="px-3 pb-3 pt-2 border-t border-ivory-200 space-y-3">
                          <p className="text-[11px] text-charcoal-600 leading-relaxed">
                            {L(meta.descKo, meta.descJa, meta.descEn)}
                          </p>

                          <div
                            className={`space-y-3 ${
                              !pref.enabled ? 'opacity-50 pointer-events-none' : ''
                            }`}
                          >
                            {subItems.length > 0 && (
                              <div className="text-[11px] font-semibold text-forest-800">
                                {L(
                                  '카테고리 기본 설정 (개별 미지정 항목에 공통 적용)',
                                  'カテゴリ共通設定（個別未設定の項目に適用）',
                                  'Category Default (Applied to inheriting items)'
                                )}
                              </div>
                            )}

                            {/* Sound Preset Picker */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-charcoal-700 inline-flex items-center gap-1">
                                  {pref.soundPreset === 'silent' ? (
                                    <VolumeX className="w-3.5 h-3.5 text-charcoal-500" />
                                  ) : (
                                    <Volume2 className="w-3.5 h-3.5 text-forest-700" />
                                  )}
                                  {L('알림음 종류', '通知音の種類', 'Alert Sound')}
                                </span>
                                {isNativeAndroid && pref.soundPreset === 'os_custom' && (
                                  <button
                                    type="button"
                                    onClick={() =>
                                      void openAndroidNotificationChannelSettings(
                                        meta.id === 'todo_alarm'
                                          ? 'mindsync_todo_alarm'
                                          : 'mindsync_general'
                                      )
                                    }
                                    className="text-[10px] font-bold text-forest-800 underline hover:text-forest-950"
                                  >
                                    {L('기기 MP3/벨소리 선택', '端末MP3/着信音を選択', 'Pick Device Sound')}
                                  </button>
                                )}
                              </div>
                              <div className="flex flex-wrap gap-1.5">
                                {NOTIFICATION_SOUND_PRESET_OPTIONS.filter(
                                  (opt) => !opt.androidOnly || isNativeAndroid
                                ).map((opt) => {
                                  const active = pref.soundPreset === opt.id;
                                  return (
                                    <button
                                      key={opt.id}
                                      type="button"
                                      onClick={() => {
                                        updateCategoryPref(meta.id, { soundPreset: opt.id });
                                        if (opt.id !== 'silent') {
                                          previewNotificationAlert({
                                            category: meta.id,
                                            soundPreset: opt.id,
                                            volume: pref.volume,
                                            vibrate: false,
                                            vibrationStrength: pref.vibrationStrength,
                                          });
                                        }
                                      }}
                                      className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition ${
                                        active
                                          ? 'bg-forest-800 text-white border-forest-900'
                                          : 'bg-ivory-50 text-charcoal-700 border-ivory-300 hover:bg-ivory-100'
                                      }`}
                                    >
                                      {L(opt.labelKo, opt.labelJa, opt.labelEn)}
                                    </button>
                                  );
                                })}
                              </div>
                            </div>

                            {/* Volume Slider */}
                            <div
                              className={`flex items-center gap-2 ${
                                pref.soundPreset === 'silent' ? 'opacity-40 pointer-events-none' : ''
                              }`}
                            >
                              <span className="text-[11px] font-bold text-charcoal-600 shrink-0 w-16">
                                {L('알림음 크기', '音量', 'Volume')}
                              </span>
                              <input
                                type="range"
                                min={10}
                                max={100}
                                step={5}
                                value={Math.round(pref.volume * 100)}
                                onChange={(e) => {
                                  const nextVol = Number(e.target.value) / 100;
                                  updateCategoryPref(meta.id, { volume: nextVol });
                                }}
                                onMouseUp={() =>
                                  previewNotificationAlert({
                                    category: meta.id,
                                    soundPreset: pref.soundPreset,
                                    volume: latestNotifPrefsRef.current[meta.id].volume,
                                    vibrate: false,
                                    vibrationStrength: pref.vibrationStrength,
                                  })
                                }
                                onTouchEnd={() =>
                                  previewNotificationAlert({
                                    category: meta.id,
                                    soundPreset: pref.soundPreset,
                                    volume: latestNotifPrefsRef.current[meta.id].volume,
                                    vibrate: false,
                                    vibrationStrength: pref.vibrationStrength,
                                  })
                                }
                                className="flex-1 accent-forest-700"
                              />
                              <span className="text-[11px] font-bold text-forest-800 tabular-nums w-9 text-right">
                                {Math.round(pref.volume * 100)}%
                              </span>
                            </div>

                            {/* Vibration Toggle & Strength */}
                            <div className="space-y-1.5">
                              <div className="flex items-center justify-between gap-2">
                                <span className="text-[11px] font-bold text-charcoal-700 inline-flex items-center gap-1">
                                  <Vibrate className="w-3.5 h-3.5 text-forest-700" />
                                  {L('진동 여부 · 세기', '振動・強さ', 'Vibration & Strength')}
                                </span>
                                <button
                                  type="button"
                                  role="switch"
                                  aria-checked={pref.vibrate}
                                  onClick={() => {
                                    const nextVibrate = !pref.vibrate;
                                    updateCategoryPref(meta.id, { vibrate: nextVibrate }, true);
                                    if (nextVibrate) {
                                      previewNotificationAlert({
                                        category: meta.id,
                                        soundPreset: 'silent',
                                        volume: pref.volume,
                                        vibrate: true,
                                        vibrationStrength: pref.vibrationStrength,
                                      });
                                    }
                                  }}
                                  className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-[3px] transition-colors duration-200 ease-out ${
                                    pref.vibrate ? 'bg-forest-700' : 'bg-charcoal-300'
                                  }`}
                                >
                                  <span
                                    className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                                      pref.vibrate ? 'translate-x-4' : 'translate-x-0'
                                    }`}
                                  />
                                </button>
                              </div>

                              {pref.vibrate && (
                                <div className="grid grid-cols-3 gap-1.5 bg-ivory-100 p-1 rounded-lg border border-ivory-200">
                                  {VIBRATION_STRENGTH_OPTIONS.map((opt) => {
                                    const active = pref.vibrationStrength === opt.id;
                                    return (
                                      <button
                                        key={opt.id}
                                        type="button"
                                        onClick={() => {
                                          updateCategoryPref(
                                            meta.id,
                                            { vibrationStrength: opt.id },
                                            true
                                          );
                                          previewNotificationAlert({
                                            category: meta.id,
                                            soundPreset: 'silent',
                                            volume: pref.volume,
                                            vibrate: true,
                                            vibrationStrength: opt.id,
                                          });
                                        }}
                                        className={`py-1 rounded-md text-[11px] font-bold transition ${
                                          active
                                            ? 'bg-forest-800 text-white shadow-xs'
                                            : 'text-charcoal-600 hover:text-charcoal-900'
                                        }`}
                                      >
                                        {L(opt.labelKo, opt.labelJa, opt.labelEn)}
                                      </button>
                                    );
                                  })}
                                </div>
                              )}
                            </div>

                            {/* Preview & Live Push Test Buttons */}
                            <div className="flex flex-wrap items-center gap-1.5 pt-1">
                              <button
                                type="button"
                                onClick={() =>
                                  previewNotificationAlert({
                                    category: meta.id,
                                    soundPreset: pref.soundPreset,
                                    volume: pref.volume,
                                    vibrate: pref.vibrate,
                                    vibrationStrength: pref.vibrationStrength,
                                  })
                                }
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-ivory-50 border border-forest-300 text-forest-800 hover:bg-forest-50 text-[11px] font-bold transition"
                              >
                                <Volume2 className="w-3 h-3" />
                                {L('미리듣기 · 진동', '音・振動プレビュー', 'Preview Alert')}
                              </button>

                              <button
                                type="button"
                                disabled={isPushBusy || !pushSupported}
                                onClick={() => void handleSendTestPush(meta.id)}
                                className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-ivory-300 hover:bg-ivory-100 text-charcoal-700 text-[11px] font-bold transition disabled:opacity-50"
                              >
                                <Send className="w-3 h-3" />
                                {L('이 카테고리 푸시 테스트', 'このカテゴリをテスト送信', 'Send Test Push')}
                              </button>
                            </div>

                            {/* Granular Sub-Items List inside this Category */}
                            {subItems.length > 0 && (
                              <div className="pt-3 mt-1 border-t border-ivory-200 space-y-1.5">
                                <div className="flex items-center justify-between gap-2">
                                  <span className="text-[11px] font-bold text-charcoal-800">
                                    {L(
                                      `세부 알림 개별 설정 (${subItems.length}개)`,
                                      `個別通知設定 (${subItems.length}件)`,
                                      `Individual Alerts (${subItems.length})`
                                    )}
                                  </span>
                                  <span className="text-[10px] text-charcoal-500">
                                    {L('항목별 ON/OFF · 소리 · 진동', '項目別ON/OFF・音・振動', 'Per-item toggle & tone')}
                                  </span>
                                </div>

                                <div className="space-y-1.5">
                                  {subItems.map((item) => {
                                    const override = notifPrefs.items?.[item.id];
                                    const itemEnabled = override?.enabled !== false;
                                    const isCustom = Boolean(override?.customMode);
                                    const eff = resolveEffectiveNotificationPref(notifPrefs, item.id);
                                    const isItemExpanded = expandedItemId === item.id;
                                    const itemTitle = L(item.titleKo, item.titleJa, item.titleEn);

                                    const itemSummary = !itemEnabled
                                      ? L('꺼짐', 'OFF', 'Off')
                                      : !isCustom
                                        ? L('카테고리 설정 따름', 'カテゴリ設定を使用', 'Follows category')
                                        : [
                                            L('개별', '個別', 'Custom'),
                                            eff.soundPreset === 'silent'
                                              ? L('무음', '無音', 'Silent')
                                              : `${getSoundPresetLabel(eff.soundPreset, L)} ${Math.round(eff.volume * 100)}%`,
                                            eff.vibrate
                                              ? L(
                                                  `진동 ${getVibrationStrengthLabel(eff.vibrationStrength, L)}`,
                                                  `振動 ${getVibrationStrengthLabel(eff.vibrationStrength, L)}`,
                                                  `Vibe ${getVibrationStrengthLabel(eff.vibrationStrength, L)}`
                                                )
                                              : L('진동 꺼짐', '振動OFF', 'No Vibe'),
                                          ].join(' · ');

                                    return (
                                      <div
                                        key={item.id}
                                        className={`rounded-lg border transition ${
                                          isItemExpanded
                                            ? 'bg-ivory-50/80 border-forest-300'
                                            : 'bg-ivory-50/50 border-ivory-200'
                                        }`}
                                      >
                                        <div className="flex items-center justify-between gap-2 px-2.5 py-2">
                                          <button
                                            type="button"
                                            onClick={() =>
                                              setExpandedItemId(isItemExpanded ? null : item.id)
                                            }
                                            className="flex items-center gap-1.5 min-w-0 flex-1 text-left"
                                          >
                                            <div className="min-w-0 flex-1">
                                              <div
                                                className={`text-[11px] font-bold truncate ${
                                                  itemEnabled ? 'text-charcoal-900' : 'text-charcoal-400'
                                                }`}
                                              >
                                                {itemTitle}
                                              </div>
                                              <div
                                                className={`text-[10px] truncate mt-0.5 ${
                                                  isCustom && itemEnabled
                                                    ? 'text-forest-800 font-semibold'
                                                    : 'text-charcoal-500'
                                                }`}
                                              >
                                                {itemSummary}
                                              </div>
                                            </div>
                                            {isItemExpanded ? (
                                              <ChevronUp className="w-3.5 h-3.5 text-charcoal-400 shrink-0" />
                                            ) : (
                                              <ChevronDown className="w-3.5 h-3.5 text-charcoal-400 shrink-0" />
                                            )}
                                          </button>

                                          {/* Individual Sub-Item ON/OFF Switch */}
                                          <button
                                            type="button"
                                            role="switch"
                                            aria-checked={itemEnabled}
                                            aria-label={itemTitle}
                                            onClick={() =>
                                              updateItemPref(item.id, { enabled: !itemEnabled }, true)
                                            }
                                            className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-[3px] transition-colors duration-200 ease-out ${
                                              itemEnabled ? 'bg-forest-700' : 'bg-charcoal-300'
                                            }`}
                                          >
                                            <span
                                              className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                                                itemEnabled ? 'translate-x-4' : 'translate-x-0'
                                              }`}
                                            />
                                          </button>
                                        </div>

                                        {isItemExpanded && (
                                          <div className="px-2.5 pb-2.5 pt-2 border-t border-ivory-200 space-y-2.5">
                                            <p className="text-[10px] text-charcoal-600 leading-relaxed">
                                              {L(item.descKo, item.descJa, item.descEn)}
                                            </p>

                                            <div
                                              className={`space-y-2.5 ${
                                                !itemEnabled ? 'opacity-50 pointer-events-none' : ''
                                              }`}
                                            >
                                              {/* Inherit vs Custom Mode Selector */}
                                              <div className="grid grid-cols-2 gap-1 bg-ivory-100 p-0.5 rounded-lg border border-ivory-200">
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    updateItemPref(item.id, { customMode: false }, true)
                                                  }
                                                  className={`py-1 rounded-md text-[10px] font-bold transition ${
                                                    !isCustom
                                                      ? 'bg-white text-charcoal-900 shadow-2xs'
                                                      : 'text-charcoal-500 hover:text-charcoal-800'
                                                  }`}
                                                >
                                                  {L('카테고리 설정 따름', 'カテゴリ設定を使用', 'Follow Category')}
                                                </button>
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    updateItemPref(item.id, { customMode: true }, true)
                                                  }
                                                  className={`py-1 rounded-md text-[10px] font-bold transition ${
                                                    isCustom
                                                      ? 'bg-forest-800 text-white shadow-2xs'
                                                      : 'text-charcoal-500 hover:text-charcoal-800'
                                                  }`}
                                                >
                                                  {L('개별 설정 사용', '個別設定を使用', 'Custom Override')}
                                                </button>
                                              </div>

                                              {/* Item Sound Preset */}
                                              <div className="space-y-1">
                                                <div className="flex items-center justify-between gap-2">
                                                  <span className="text-[10px] font-bold text-charcoal-700 inline-flex items-center gap-1">
                                                    {eff.soundPreset === 'silent' ? (
                                                      <VolumeX className="w-3 h-3 text-charcoal-500" />
                                                    ) : (
                                                      <Volume2 className="w-3 h-3 text-forest-700" />
                                                    )}
                                                    {L('알림음 종류', '通知音の種類', 'Sound')}
                                                  </span>
                                                  {isNativeAndroid && eff.soundPreset === 'os_custom' && (
                                                    <button
                                                      type="button"
                                                      onClick={() =>
                                                        void openAndroidNotificationChannelSettings(
                                                          'mindsync_general'
                                                        )
                                                      }
                                                      className="text-[10px] font-bold text-forest-800 underline"
                                                    >
                                                      {L('기기 MP3 선택', '端末MP3選択', 'Pick MP3')}
                                                    </button>
                                                  )}
                                                </div>
                                                <div className="flex flex-wrap gap-1">
                                                  {NOTIFICATION_SOUND_PRESET_OPTIONS.filter(
                                                    (opt) => !opt.androidOnly || isNativeAndroid
                                                  ).map((opt) => {
                                                    const active = eff.soundPreset === opt.id;
                                                    return (
                                                      <button
                                                        key={opt.id}
                                                        type="button"
                                                        onClick={() => {
                                                          updateItemPref(item.id, {
                                                            customMode: true,
                                                            soundPreset: opt.id,
                                                          });
                                                          if (opt.id !== 'silent') {
                                                            previewNotificationAlert({
                                                              category: item.id,
                                                              soundPreset: opt.id,
                                                              volume: eff.volume,
                                                              vibrate: false,
                                                              vibrationStrength: eff.vibrationStrength,
                                                            });
                                                          }
                                                        }}
                                                        className={`px-2 py-0.5 rounded-md text-[10px] font-bold border transition ${
                                                          active
                                                            ? 'bg-forest-800 text-white border-forest-900'
                                                            : 'bg-white text-charcoal-700 border-ivory-300 hover:bg-ivory-100'
                                                        }`}
                                                      >
                                                        {L(opt.labelKo, opt.labelJa, opt.labelEn)}
                                                      </button>
                                                    );
                                                  })}
                                                </div>
                                              </div>

                                              {/* Item Volume Slider */}
                                              <div
                                                className={`flex items-center gap-2 ${
                                                  eff.soundPreset === 'silent'
                                                    ? 'opacity-40 pointer-events-none'
                                                    : ''
                                                }`}
                                              >
                                                <span className="text-[10px] font-bold text-charcoal-600 shrink-0 w-14">
                                                  {L('알림음 크기', '音量', 'Volume')}
                                                </span>
                                                <input
                                                  type="range"
                                                  min={10}
                                                  max={100}
                                                  step={5}
                                                  value={Math.round(eff.volume * 100)}
                                                  onChange={(e) => {
                                                    const nextVol = Number(e.target.value) / 100;
                                                    updateItemPref(item.id, {
                                                      customMode: true,
                                                      volume: nextVol,
                                                    });
                                                  }}
                                                  onMouseUp={() => {
                                                    const latestEff = resolveEffectiveNotificationPref(
                                                      latestNotifPrefsRef.current,
                                                      item.id
                                                    );
                                                    previewNotificationAlert({
                                                      category: item.id,
                                                      soundPreset: latestEff.soundPreset,
                                                      volume: latestEff.volume,
                                                      vibrate: false,
                                                      vibrationStrength: latestEff.vibrationStrength,
                                                    });
                                                  }}
                                                  onTouchEnd={() => {
                                                    const latestEff = resolveEffectiveNotificationPref(
                                                      latestNotifPrefsRef.current,
                                                      item.id
                                                    );
                                                    previewNotificationAlert({
                                                      category: item.id,
                                                      soundPreset: latestEff.soundPreset,
                                                      volume: latestEff.volume,
                                                      vibrate: false,
                                                      vibrationStrength: latestEff.vibrationStrength,
                                                    });
                                                  }}
                                                  className="flex-1 accent-forest-700"
                                                />
                                                <span className="text-[10px] font-bold text-forest-800 tabular-nums w-8 text-right">
                                                  {Math.round(eff.volume * 100)}%
                                                </span>
                                              </div>

                                              {/* Item Vibration Toggle & Strength */}
                                              <div className="space-y-1">
                                                <div className="flex items-center justify-between gap-2">
                                                  <span className="text-[10px] font-bold text-charcoal-700 inline-flex items-center gap-1">
                                                    <Vibrate className="w-3 h-3 text-forest-700" />
                                                    {L('진동 여부 · 세기', '振動・強さ', 'Vibration & Strength')}
                                                  </span>
                                                  <button
                                                    type="button"
                                                    role="switch"
                                                    aria-checked={eff.vibrate}
                                                    onClick={() => {
                                                      const nextVibe = !eff.vibrate;
                                                      updateItemPref(
                                                        item.id,
                                                        { customMode: true, vibrate: nextVibe },
                                                        true
                                                      );
                                                      if (nextVibe) {
                                                        previewNotificationAlert({
                                                          category: item.id,
                                                          soundPreset: 'silent',
                                                          volume: eff.volume,
                                                          vibrate: true,
                                                          vibrationStrength: eff.vibrationStrength,
                                                        });
                                                      }
                                                    }}
                                                    className={`relative inline-flex h-5 w-9 shrink-0 cursor-pointer items-center rounded-full p-[3px] transition-colors duration-200 ease-out ${
                                                      eff.vibrate ? 'bg-forest-700' : 'bg-charcoal-300'
                                                    }`}
                                                  >
                                                    <span
                                                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow-xs transition-transform duration-200 ease-out ${
                                                        eff.vibrate ? 'translate-x-4' : 'translate-x-0'
                                                      }`}
                                                    />
                                                  </button>
                                                </div>

                                                {eff.vibrate && (
                                                  <div className="grid grid-cols-3 gap-1 bg-ivory-100 p-0.5 rounded-lg border border-ivory-200">
                                                    {VIBRATION_STRENGTH_OPTIONS.map((opt) => {
                                                      const active = eff.vibrationStrength === opt.id;
                                                      return (
                                                        <button
                                                          key={opt.id}
                                                          type="button"
                                                          onClick={() => {
                                                            updateItemPref(
                                                              item.id,
                                                              {
                                                                customMode: true,
                                                                vibrationStrength: opt.id,
                                                              },
                                                              true
                                                            );
                                                            previewNotificationAlert({
                                                              category: item.id,
                                                              soundPreset: 'silent',
                                                              volume: eff.volume,
                                                              vibrate: true,
                                                              vibrationStrength: opt.id,
                                                            });
                                                          }}
                                                          className={`py-0.5 rounded-md text-[10px] font-bold transition ${
                                                            active
                                                              ? 'bg-forest-800 text-white shadow-xs'
                                                              : 'text-charcoal-600 hover:text-charcoal-900'
                                                          }`}
                                                        >
                                                          {L(opt.labelKo, opt.labelJa, opt.labelEn)}
                                                        </button>
                                                      );
                                                    })}
                                                  </div>
                                                )}
                                              </div>

                                              {/* Item Preview & Push Test */}
                                              <div className="flex flex-wrap items-center gap-1.5 pt-0.5">
                                                <button
                                                  type="button"
                                                  onClick={() =>
                                                    previewNotificationAlert({
                                                      category: item.id,
                                                      soundPreset: eff.soundPreset,
                                                      volume: eff.volume,
                                                      vibrate: eff.vibrate,
                                                      vibrationStrength: eff.vibrationStrength,
                                                    })
                                                  }
                                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-forest-300 text-forest-800 hover:bg-forest-50 text-[10px] font-bold transition"
                                                >
                                                  <Volume2 className="w-3 h-3" />
                                                  {L('미리듣기 · 진동', '試聴・振動', 'Preview')}
                                                </button>

                                                <button
                                                  type="button"
                                                  disabled={isPushBusy || !pushSupported}
                                                  onClick={() =>
                                                    void handleSendTestPush(
                                                      meta.id,
                                                      item.id,
                                                      itemTitle
                                                    )
                                                  }
                                                  className="inline-flex items-center gap-1 px-2 py-0.5 rounded-md bg-white border border-ivory-300 hover:bg-ivory-100 text-charcoal-700 text-[10px] font-bold transition disabled:opacity-50"
                                                >
                                                  <Send className="w-3 h-3" />
                                                  {L('이 알림 푸시 테스트', 'この通知をテスト', 'Test Push')}
                                                </button>
                                              </div>
                                            </div>
                                          </div>
                                        )}
                                      </div>
                                    );
                                  })}
                                </div>
                              </div>
                            )}
                          </div>
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>

            {/* Android Native Background Permissions & Full-Screen Alarm Preview */}
            {isNativeAndroid && (
              <div className="pt-2.5 border-t border-ivory-200 space-y-2.5">
                <div className="text-[11px] font-bold text-charcoal-800 flex items-center gap-1.5">
                  <Smartphone className="w-3.5 h-3.5 text-forest-700" />
                  {L(
                    '안드로이드 백그라운드 알람 권한 · 기기 음원 설정',
                    'Androidバックグラウンドアラーム権限・端末音源設定',
                    'Android Background Alarm Permissions & Device Sounds'
                  )}
                </div>
                <p className="text-[11px] text-charcoal-500">
                  {L(
                    '잠금화면 전체화면 알람·정밀 로컬 알람·배터리 예외를 허용하면 앱이 종료되거나 오프라인 상태에서도 정확히 울립니다.',
                    '全画面アラーム・正確なアラーム・バッテリー最適化除外を許可すると、アプリ終了時やオフラインでも確実に鳴ります。',
                    'Grant full-screen, exact alarm, and battery permissions for reliable lockscreen and offline alarms.'
                  )}
                </p>

                {/* P0 Permissions Row */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openAndroidFullScreenIntentSettings()}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                      androidAlarmPerms?.fullScreenIntentGranted
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-white border-rose-300 text-rose-800 hover:bg-rose-50'
                    }`}
                  >
                    {androidAlarmPerms?.fullScreenIntentGranted ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <Maximize2 className="w-3.5 h-3.5 text-rose-600" />
                    )}
                    {L('잠금화면 전체화면 알람', 'ロック画面全画面アラーム', 'Lockscreen Full-Screen')}
                  </button>

                  <button
                    type="button"
                    onClick={() => void openAndroidExactAlarmSettings()}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                      androidAlarmPerms?.exactAlarmGranted
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-white border-amber-300 text-amber-900 hover:bg-amber-50'
                    }`}
                  >
                    {androidAlarmPerms?.exactAlarmGranted ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <AlarmClock className="w-3.5 h-3.5 text-amber-700" />
                    )}
                    {L('정밀 로컬 알람 허용', '正確なアラーム許可', 'Exact Local Alarm')}
                  </button>

                  <button
                    type="button"
                    onClick={() => void openAndroidBatteryOptimizationSettings()}
                    className={`inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border text-[11px] font-bold transition ${
                      androidAlarmPerms?.batteryOptimizationIgnored
                        ? 'bg-emerald-50 border-emerald-200 text-emerald-800 hover:bg-emerald-100'
                        : 'bg-white border-amber-300 text-amber-900 hover:bg-amber-50'
                    }`}
                  >
                    {androidAlarmPerms?.batteryOptimizationIgnored ? (
                      <Check className="w-3.5 h-3.5 text-emerald-600" />
                    ) : (
                      <BatteryCharging className="w-3.5 h-3.5 text-amber-700" />
                    )}
                    {L('배터리 최적화 예외', 'バッテリー最適化除外', 'Battery Unrestricted')}
                  </button>
                </div>

                {/* OS Custom Sound Channel Links & Instant Full-Screen Preview */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => void openAndroidNotificationChannelSettings('mindsync_general')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-ivory-300 hover:bg-ivory-100 text-charcoal-800 text-[11px] font-bold transition"
                  >
                    <Bell className="w-3.5 h-3.5 text-forest-700" />
                    {L('기기 일반 MP3 설정', '一般MP3設定', 'General Device Sound')}
                  </button>
                  <button
                    type="button"
                    onClick={() => void openAndroidNotificationChannelSettings('mindsync_todo_alarm')}
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-white border border-rose-300 hover:bg-rose-50 text-rose-800 text-[11px] font-bold transition"
                  >
                    <BellRing className="w-3.5 h-3.5 text-rose-600" />
                    {L('기기 재촉 MP3 설정', 'リマインドMP3設定', 'Todo Device Sound')}
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      void triggerAndroidLocalTestAlarm({
                        lang: language,
                        userName: user.name,
                      })
                    }
                    className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg bg-rose-600 hover:bg-rose-700 text-white text-[11px] font-bold transition"
                  >
                    <Maximize2 className="w-3.5 h-3.5" />
                    {L('전체화면 알람 미리보기', '全画面アラーム試聴', 'Preview Full-Screen Alarm')}
                  </button>
                </div>
              </div>
            )}
          </div>

          {/* Section 4 (ADMIN ONLY): Admin Tools & Cloud DB Backup Status */}
          {user.role === 'ADMIN' && (
            <div className="space-y-3 pt-1">
              {onOpenAdminUsers && (
                <div className="p-3.5 rounded-xl bg-amber-50/70 border border-amber-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <Shield className="w-4 h-4 text-amber-800 shrink-0" />
                    <span className="text-xs font-bold text-amber-950 truncate">
                      {L('관리자 · 가입 계정 목록', '管理者 · 登録アカウント管理', 'Admin · Account Directory')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenAdminUsers}
                    className="px-3 py-1.5 rounded-lg bg-forest-800 hover:bg-forest-900 text-white text-[11px] font-bold transition shrink-0"
                  >
                    {L('계정 목록 보기', '一覧を見る', 'View Accounts')}
                  </button>
                </div>
              )}

              {onOpenAdminShiftSync && (
                <div className="p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 min-w-0">
                    <CalendarDays className="w-4 h-4 text-emerald-800 shrink-0" />
                    <span className="text-xs font-bold text-emerald-950 truncate">
                      {L('관리자 · NYGC 시프트 연동', '管理者 · NYGCシフト連携', 'Admin · NYGC Shift Sync')}
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={onOpenAdminShiftSync}
                    className="px-3 py-1.5 rounded-lg bg-forest-800 hover:bg-forest-900 text-white text-[11px] font-bold transition shrink-0"
                  >
                    {L('연동 설정', '連携設定', 'Configure')}
                  </button>
                </div>
              )}

              {cloudSync && (
                <div className="p-3.5 rounded-xl bg-ivory-50 border border-ivory-200 space-y-2.5">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2 min-w-0">
                      <Cloud
                        className={`w-4 h-4 shrink-0 ${
                          cloudSync.status === 'ACTIVE'
                            ? 'text-emerald-700'
                            : cloudSync.status === 'ERROR'
                              ? 'text-rose-600'
                              : 'text-charcoal-500'
                        }`}
                      />
                      <span className="text-xs font-bold text-charcoal-900 truncate">
                        {L('클라우드 DB 자동 백업 (Firebase)', 'クラウド自動バックアップ', 'Cloud DB Backup (Firebase)')}
                      </span>
                    </div>
                    {cloudSync.enabled && (
                      <button
                        type="button"
                        disabled={isSyncBusy || isDbFileBusy}
                        onClick={async () => {
                          setIsSyncBusy(true);
                          try {
                            const res = await api.post<{ ok: boolean; status: any }>(
                              '/system/cloud-sync/backup'
                            );
                            if (res?.status) setCloudSync(res.status);
                            setPushFeedback({
                              type: res?.ok ? 'ok' : 'err',
                              text: res?.ok
                                ? L('클라우드 DB 백업을 완료했습니다.', 'クラウドDBのバックアップが完了しました。', 'Cloud DB backup completed.')
                                : L('클라우드 DB 백업을 건너뛰었거나 실패했습니다.', 'バックアップがスキップまたは失敗しました。', 'Cloud DB backup skipped or failed.'),
                            });
                          } catch (err: any) {
                            setPushFeedback({
                              type: 'err',
                              text: err?.message || L('백업 실패', 'バックアップ失敗', 'Backup failed'),
                            });
                          } finally {
                            setIsSyncBusy(false);
                          }
                        }}
                        className="inline-flex items-center gap-1 px-2.5 py-1 rounded-lg bg-white border border-ivory-300 hover:bg-ivory-100 text-[11px] font-bold text-charcoal-800 disabled:opacity-50 shrink-0"
                      >
                        <RefreshCw className={`w-3 h-3 ${isSyncBusy ? 'animate-spin' : ''}`} />
                        {L('지금 백업', '今すぐ保存', 'Backup Now')}
                      </button>
                    )}
                  </div>

                  <p className="text-[11px] text-charcoal-600 leading-relaxed">{cloudSync.message}</p>

                  {cloudSync.rtdbMirrorMessage && (
                    <div
                      className={`px-2.5 py-1.5 rounded-lg border text-[11px] leading-relaxed ${
                        cloudSync.rtdbMirrorStatus === 'ACTIVE'
                          ? 'bg-emerald-50/70 border-emerald-200 text-emerald-900'
                          : cloudSync.rtdbMirrorStatus === 'ERROR'
                            ? 'bg-rose-50/70 border-rose-200 text-rose-800'
                            : 'bg-white border-ivory-200 text-charcoal-600'
                      }`}
                    >
                      <span className="font-bold mr-1">
                        {cloudSync.rtdbMirrorStatus === 'ACTIVE'
                          ? L('RTDB 이중화:', 'RTDB二重化:', 'RTDB Mirror:')
                          : cloudSync.rtdbMirrorStatus === 'ERROR'
                            ? L('RTDB 오류:', 'RTDBエラー:', 'RTDB Error:')
                            : L('RTDB 이중화:', 'RTDB二重化:', 'RTDB Mirror:')}
                      </span>
                      {cloudSync.rtdbMirrorMessage}
                    </div>
                  )}

                  {/* Direct SQLite (.db) File Download / Restore + PITR History */}
                  <div className="pt-2 border-t border-ivory-200 flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      disabled={isDbFileBusy || isSyncBusy || Boolean(pitrRestoringId)}
                      onClick={async () => {
                        setIsDbFileBusy(true);
                        try {
                          const token = getStoredToken();
                          const res = await fetch('/api/system/cloud-sync/download', {
                            method: 'GET',
                            headers: token ? { Authorization: `Bearer ${token}` } : {},
                          });
                          if (!res.ok) {
                            let errMsg = `HTTP ${res.status}`;
                            try {
                              const j = await res.json();
                              if (j?.error) errMsg = j.error;
                            } catch {}
                            throw new Error(errMsg);
                          }
                          const disposition = res.headers.get('Content-Disposition') || '';
                          const match = disposition.match(/filename="?([^";]+)"?/i);
                          const filename = match?.[1] || `mindsync-backup-${new Date().toISOString().slice(0, 10)}.db`;
                          const blob = await res.blob();
                          const blobUrl = URL.createObjectURL(blob);
                          const a = document.createElement('a');
                          a.href = blobUrl;
                          a.download = filename;
                          document.body.appendChild(a);
                          a.click();
                          a.remove();
                          setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
                          const users = res.headers.get('X-Backup-Users');
                          const events = res.headers.get('X-Backup-Events');
                          const projects = res.headers.get('X-Backup-Projects');
                          setPushFeedback({
                            type: 'ok',
                            text: L(
                              `SQLite 백업 파일을 다운로드했습니다 (${filename}${users ? ` · 사용자 ${users}명, 일정 ${events || 0}개, 프로젝트 ${projects || 0}개` : ''}).`,
                              `SQLiteバックアップをダウンロードしました (${filename})。`,
                              `Downloaded SQLite backup (${filename}).`
                            ),
                          });
                        } catch (err: any) {
                          setPushFeedback({
                            type: 'err',
                            text: err?.message || L('DB 다운로드에 실패했습니다.', 'DBダウンロードに失敗しました。', 'Failed to download DB.'),
                          });
                        } finally {
                          setIsDbFileBusy(false);
                        }
                      }}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-white hover:bg-ivory-100 border border-ivory-300 text-[11px] font-bold text-charcoal-800 disabled:opacity-50 transition"
                    >
                      <Download className="w-3.5 h-3.5 text-forest-800" />
                      {L('SQLite DB 다운로드 (.db)', 'SQLite DBダウンロード (.db)', 'Download SQLite (.db)')}
                    </button>

                    <input
                      ref={dbRestoreInputRef}
                      type="file"
                      accept=".db,.sqlite,.sqlite3,application/x-sqlite3,application/octet-stream"
                      className="hidden"
                      onChange={async (e) => {
                        const file = e.target.files?.[0];
                        e.target.value = '';
                        if (!file) return;

                        const ok = window.confirm(
                          L(
                            `선택한 파일("${file.name}")로 서버 DB를 교체 복원하시겠습니까?\n복원 전 자동 롤백 검증을 거치며, 완료 후 페이지가 새로고침됩니다.`,
                            `選択したファイル("${file.name}")でサーバーDBを復元しますか？\n復元完了後にページが再読み込みされます。`,
                            `Restore the server database from "${file.name}"?\nThe page will reload after restoring.`
                          )
                        );
                        if (!ok) return;

                        setIsDbFileBusy(true);
                        try {
                          const fd = new FormData();
                          fd.append('file', file);
                          const res = await api.upload<{
                            ok: boolean;
                            restored: { userCount: number; projectCount: number; eventCount?: number; sizeBytes: number };
                            cloudBackedUp: boolean;
                            status: any;
                          }>('/system/cloud-sync/restore', fd);
                          if (res?.status) setCloudSync(res.status);
                          setPushFeedback({
                            type: 'ok',
                            text: L(
                              `DB 복원 완료 (사용자 ${res.restored.userCount}명, 일정 ${res.restored.eventCount ?? 0}개, 프로젝트 ${res.restored.projectCount}개)${res.cloudBackedUp ? ' · 클라우드 백업 반영됨' : ''}. 잠시 후 새로고침합니다.`,
                              `DB復元完了（ユーザー${res.restored.userCount}名・予定${res.restored.eventCount ?? 0}件）。まもなく再読み込みします。`,
                              `DB restored (${res.restored.userCount} users, ${res.restored.eventCount ?? 0} events). Reloading...`
                            ),
                          });
                          setTimeout(() => {
                            window.location.reload();
                          }, 1200);
                        } catch (err: any) {
                          setPushFeedback({
                            type: 'err',
                            text: err?.message || L('DB 복원에 실패했습니다.', 'DB復元に失敗しました。', 'Failed to restore DB.'),
                          });
                        } finally {
                          setIsDbFileBusy(false);
                        }
                      }}
                    />

                    <button
                      type="button"
                      disabled={isDbFileBusy || isSyncBusy || Boolean(pitrRestoringId)}
                      onClick={() => dbRestoreInputRef.current?.click()}
                      className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-amber-50 hover:bg-amber-100 border border-amber-300 text-[11px] font-bold text-amber-950 disabled:opacity-50 transition"
                    >
                      <Upload className="w-3.5 h-3.5 text-amber-800" />
                      {L('SQLite DB 파일로 복원', 'SQLite DBファイルから復元', 'Restore from .db')}
                    </button>

                    {cloudSync.enabled && (
                      <button
                        type="button"
                        disabled={pitrLoading || isDbFileBusy || Boolean(pitrRestoringId)}
                        onClick={async () => {
                          const nextOpen = !pitrOpen;
                          setPitrOpen(nextOpen);
                          if (nextOpen) {
                            setPitrLoading(true);
                            try {
                              const res = await api.get<{ snapshots: any; status?: any }>(
                                '/system/cloud-sync/snapshots'
                              );
                              if (res?.snapshots) setPitrSnapshots(res.snapshots);
                              if (res?.status) setCloudSync(res.status);
                            } catch (err: any) {
                              setPushFeedback({
                                type: 'err',
                                text:
                                  err?.message ||
                                  L('스냅샷 목록을 불러오지 못했습니다.', 'スナップショット一覧の取得に失敗しました。', 'Failed to load snapshots.'),
                              });
                            } finally {
                              setPitrLoading(false);
                            }
                          }
                        }}
                        className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-forest-50 hover:bg-forest-100 border border-forest-300 text-[11px] font-bold text-forest-900 disabled:opacity-50 transition"
                      >
                        <RotateCcw className={`w-3.5 h-3.5 ${pitrLoading ? 'animate-spin' : ''}`} />
                        {L('과거 시점 복원 (PITR)', '過去時点へ復元 (PITR)', 'Point-in-Time Restore')}
                      </button>
                    )}
                  </div>

                  {pitrOpen && (
                    <div className="pt-2 border-t border-ivory-200 space-y-2">
                      <div className="flex items-center justify-between gap-2">
                        <div className="inline-flex rounded-lg bg-white border border-ivory-300 p-0.5">
                          <button
                            type="button"
                            onClick={() => setPitrTab('daily')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                              pitrTab === 'daily'
                                ? 'bg-forest-800 text-white'
                                : 'text-charcoal-700 hover:bg-ivory-100'
                            }`}
                          >
                            {L(
                              `일별 보관 (${pitrSnapshots?.daily.length ?? 0}/30)`,
                              `日別 (${pitrSnapshots?.daily.length ?? 0}/30)`,
                              `Daily (${pitrSnapshots?.daily.length ?? 0}/30)`
                            )}
                          </button>
                          <button
                            type="button"
                            onClick={() => setPitrTab('recent')}
                            className={`px-2.5 py-1 rounded-md text-[11px] font-bold transition ${
                              pitrTab === 'recent'
                                ? 'bg-forest-800 text-white'
                                : 'text-charcoal-700 hover:bg-ivory-100'
                            }`}
                          >
                            {L(
                              `최근 시점 (${pitrSnapshots?.recent.length ?? 0}/15)`,
                              `直近 (${pitrSnapshots?.recent.length ?? 0}/15)`,
                              `Recent (${pitrSnapshots?.recent.length ?? 0}/15)`
                            )}
                          </button>
                        </div>

                        <button
                          type="button"
                          disabled={pitrLoading}
                          onClick={async () => {
                            setPitrLoading(true);
                            try {
                              const res = await api.get<{ snapshots: any; status?: any }>(
                                '/system/cloud-sync/snapshots'
                              );
                              if (res?.snapshots) setPitrSnapshots(res.snapshots);
                              if (res?.status) setCloudSync(res.status);
                            } finally {
                              setPitrLoading(false);
                            }
                          }}
                          className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-white border border-ivory-300 text-[10px] font-bold text-charcoal-700 hover:bg-ivory-100 disabled:opacity-50"
                        >
                          <RefreshCw className={`w-3 h-3 ${pitrLoading ? 'animate-spin' : ''}`} />
                          {L('새로고침', '更新', 'Refresh')}
                        </button>
                      </div>

                      {pitrLoading && !pitrSnapshots ? (
                        <p className="text-[11px] text-charcoal-500 py-2">
                          {L('스냅샷 목록 불러오는 중...', '読み込み中...', 'Loading snapshots...')}
                        </p>
                      ) : (() => {
                        const rows =
                          pitrTab === 'daily'
                            ? pitrSnapshots?.daily || []
                            : pitrSnapshots?.recent || [];
                        if (rows.length === 0) {
                          return (
                            <p className="text-[11px] text-charcoal-500 py-2">
                              {L(
                                '아직 보관된 시점 스냅샷이 없습니다. 다음 변경/백업부터 자동 누적됩니다.',
                                'まだ保存されたスナップショットはありません。',
                                'No snapshots recorded yet.'
                              )}
                            </p>
                          );
                        }
                        return (
                          <div className="max-h-60 overflow-y-auto space-y-1.5 pr-0.5">
                            {rows.map((snap) => {
                              const isCurrent = pitrSnapshots?.activeGenerationId === snap.generationId;
                              const isBusy = pitrRestoringId === snap.generationId;
                              const localTime = snap.updatedAt
                                ? new Date(snap.updatedAt).toLocaleString('ko-KR', {
                                    timeZone: 'Asia/Tokyo',
                                    year: 'numeric',
                                    month: '2-digit',
                                    day: '2-digit',
                                    hour: '2-digit',
                                    minute: '2-digit',
                                    second: '2-digit',
                                    hour12: false,
                                  })
                                : snap.dayKey;

                              return (
                                <div
                                  key={`${pitrTab}-${snap.generationId}`}
                                  className="p-2.5 rounded-lg bg-white border border-ivory-200 flex flex-col gap-1.5"
                                >
                                  <div className="flex items-center justify-between gap-2">
                                    <div className="flex items-center gap-1.5 min-w-0">
                                      <span className="text-[11px] font-bold text-charcoal-900 tabular-nums truncate">
                                        {localTime} (JST)
                                      </span>
                                      {isCurrent && (
                                        <span className="px-1.5 py-0.5 rounded-full bg-emerald-100 text-emerald-800 text-[10px] font-bold shrink-0">
                                          {L('현재', '現在', 'Live')}
                                        </span>
                                      )}
                                    </div>
                                    <span className="text-[10px] text-charcoal-500 shrink-0 tabular-nums">
                                      {(snap.compressedSizeBytes / 1024).toFixed(1)} KB
                                    </span>
                                  </div>

                                  <div className="flex flex-wrap items-center gap-1 text-[10px] font-semibold text-charcoal-700">
                                    <span className="px-1.5 py-0.5 rounded bg-ivory-100">
                                      {L(`계정 ${snap.userCount}명`, `アカウント ${snap.userCount}`, `Users ${snap.userCount}`)}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-ivory-100">
                                      {L(`일정 ${snap.eventCount}개`, `予定 ${snap.eventCount}`, `Events ${snap.eventCount}`)}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-ivory-100">
                                      {L(`메모 ${snap.thoughtCount}개`, `メモ ${snap.thoughtCount}`, `Notes ${snap.thoughtCount}`)}
                                    </span>
                                    <span className="px-1.5 py-0.5 rounded bg-ivory-100">
                                      {L(`프로젝트 ${snap.projectCount}개`, `PJ ${snap.projectCount}`, `Projects ${snap.projectCount}`)}
                                    </span>
                                  </div>

                                  <div className="flex items-center justify-end gap-1.5 pt-0.5">
                                    <button
                                      type="button"
                                      disabled={Boolean(pitrRestoringId) || isDbFileBusy}
                                      onClick={async () => {
                                        try {
                                          const token = getStoredToken();
                                          const res = await fetch(
                                            `/api/system/cloud-sync/snapshots/${encodeURIComponent(snap.generationId)}/download`,
                                            {
                                              method: 'GET',
                                              headers: token ? { Authorization: `Bearer ${token}` } : {},
                                            }
                                          );
                                          if (!res.ok) throw new Error(`HTTP ${res.status}`);
                                          const blob = await res.blob();
                                          const blobUrl = URL.createObjectURL(blob);
                                          const a = document.createElement('a');
                                          a.href = blobUrl;
                                          a.download = `mindsync-pitr-${snap.dayKey}.db`;
                                          document.body.appendChild(a);
                                          a.click();
                                          a.remove();
                                          setTimeout(() => URL.revokeObjectURL(blobUrl), 1000);
                                        } catch (err: any) {
                                          setPushFeedback({
                                            type: 'err',
                                            text: err?.message || L('스냅샷 다운로드 실패', 'ダウンロード失敗', 'Download failed'),
                                          });
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 px-2 py-1 rounded-md bg-ivory-50 hover:bg-ivory-100 border border-ivory-300 text-[10px] font-bold text-charcoal-700 disabled:opacity-50"
                                    >
                                      <Download className="w-3 h-3" />
                                      .db
                                    </button>

                                    <button
                                      type="button"
                                      disabled={Boolean(pitrRestoringId) || isDbFileBusy}
                                      onClick={async () => {
                                        const ok = window.confirm(
                                          L(
                                            `${localTime} (JST) 시점으로 DB를 되돌리시겠습니까?\n(계정 ${snap.userCount}명 · 일정 ${snap.eventCount}개 · 메모 ${snap.thoughtCount}개 · 프로젝트 ${snap.projectCount}개)\n복원 후 페이지가 새로고침됩니다.`,
                                            `${localTime} (JST) の時点へ復元しますか？\n復元後ページが再読み込みされます。`,
                                            `Restore database to ${localTime} (JST)?\nThe page will reload after restoring.`
                                          )
                                        );
                                        if (!ok) return;

                                        setPitrRestoringId(snap.generationId);
                                        try {
                                          const res = await api.post<{
                                            ok: boolean;
                                            restored: { userCount: number; eventCount: number; projectCount: number };
                                            status: any;
                                          }>('/system/cloud-sync/restore-snapshot', {
                                            generationId: snap.generationId,
                                          });
                                          if (res?.status) setCloudSync(res.status);
                                          setPushFeedback({
                                            type: 'ok',
                                            text: L(
                                              `시점 복원 완료 (계정 ${res.restored.userCount}명 · 일정 ${res.restored.eventCount}개). 잠시 후 새로고침합니다.`,
                                              `時点復元が完了しました。まもなく再読み込みします。`,
                                              `Point-in-time restore complete. Reloading...`
                                            ),
                                          });
                                          setTimeout(() => {
                                            window.location.reload();
                                          }, 1200);
                                        } catch (err: any) {
                                          setPushFeedback({
                                            type: 'err',
                                            text: err?.message || L('시점 복원에 실패했습니다.', '時点復元に失敗しました。', 'Restore failed.'),
                                          });
                                        } finally {
                                          setPitrRestoringId(null);
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 px-2.5 py-1 rounded-md bg-amber-600 hover:bg-amber-700 text-white text-[10px] font-bold disabled:opacity-50"
                                    >
                                      <RotateCcw className={`w-3 h-3 ${isBusy ? 'animate-spin' : ''}`} />
                                      {L('이 시점으로 복원', 'この時点へ復元', 'Restore')}
                                    </button>
                                  </div>
                                </div>
                              );
                            })}
                          </div>
                        );
                      })()}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
        {pushFeedback && (
          <div
            className={`px-4 py-2.5 border-t text-xs font-semibold flex items-center justify-between gap-2 shrink-0 ${
              pushFeedback.type === 'ok'
                ? 'bg-emerald-50 text-emerald-800 border-emerald-200'
                : 'bg-rose-50 text-rose-800 border-rose-200'
            }`}
          >
            <div className="flex items-start gap-2 min-w-0">
              {pushFeedback.type === 'ok' ? (
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">{pushFeedback.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setPushFeedback(null)}
              className="p-1 rounded-md hover:bg-black/5 shrink-0"
              aria-label={L('닫기', '閉じる', 'Close')}
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </div>
  );
};
