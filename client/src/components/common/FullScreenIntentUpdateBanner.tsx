import React, { useCallback, useEffect, useRef, useState } from 'react';
import { BellRing, ExternalLink, X } from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  getAndroidAlarmPermissionsStatus,
  getAndroidAppVersion,
  isNativeAndroidApp,
  openAndroidFullScreenIntentSettings,
  showNativeToast,
} from '../../utils/nativeBridge';

export const FSI_UPDATE_WATCH_STORAGE_KEY = 'mindsync_fsi_update_watch_v1';

export interface FsiWatchState {
  /** Last observed native APK versionCode */
  lastSeenVersionCode: number;
  /** Whether USE_FULL_SCREEN_INTENT was granted when last checked */
  lastSeenGranted: boolean;
  /** Updated versionCode where FSI was revoked across an APK update and banner is still pending */
  pendingVersionCode: number | null;
  /** Updated versionCode for which the user explicitly dismissed the banner */
  dismissedVersionCode: number | null;
}

export interface FsiEvaluationResult {
  nextState: FsiWatchState;
  showBanner: boolean;
  justRestored: boolean;
}

/**
 * Pure state machine deciding whether to display the post-APK-update Full-Screen Intent banner:
 * - First observation on a device: records baseline state, never shows banner.
 * - APK versionCode increased (`versionCode > prev.lastSeenVersionCode`):
 *   - Shows banner ONLY when FSI was ON before the update (`prev.lastSeenGranted === true`)
 *     AND is now OFF (`fullScreenIntentGranted === false`).
 *   - If FSI was already OFF before the update, stays silent.
 * - Same APK version:
 *   - If FSI becomes ON: clears pending state, marks `lastSeenGranted = true`, hides banner.
 *   - If FSI is OFF: keeps showing ONLY while `pendingVersionCode === versionCode` and not dismissed;
 *     otherwise records `lastSeenGranted = false` so intentional manual opt-out is respected on future updates.
 */
export function evaluateFullScreenIntentUpdateState(
  prev: FsiWatchState | null,
  versionCode: number,
  fullScreenIntentGranted: boolean
): FsiEvaluationResult {
  if (!prev || !Number.isFinite(prev.lastSeenVersionCode) || prev.lastSeenVersionCode <= 0) {
    return {
      nextState: {
        lastSeenVersionCode: versionCode,
        lastSeenGranted: fullScreenIntentGranted,
        pendingVersionCode: null,
        dismissedVersionCode: null,
      },
      showBanner: false,
      justRestored: false,
    };
  }

  // APK was updated to a newer versionCode
  if (versionCode > prev.lastSeenVersionCode) {
    if (prev.lastSeenGranted && !fullScreenIntentGranted) {
      return {
        nextState: {
          lastSeenVersionCode: versionCode,
          lastSeenGranted: false,
          pendingVersionCode: versionCode,
          dismissedVersionCode: null,
        },
        showBanner: true,
        justRestored: false,
      };
    }

    return {
      nextState: {
        lastSeenVersionCode: versionCode,
        lastSeenGranted: fullScreenIntentGranted,
        pendingVersionCode: null,
        dismissedVersionCode: null,
      },
      showBanner: false,
      justRestored: false,
    };
  }

  // Same APK version (app launch, foreground resume, or returning from OS Settings)
  if (fullScreenIntentGranted) {
    const justRestored = prev.pendingVersionCode === versionCode;
    return {
      nextState: {
        lastSeenVersionCode: Math.max(prev.lastSeenVersionCode, versionCode),
        lastSeenGranted: true,
        pendingVersionCode: null,
        dismissedVersionCode: prev.dismissedVersionCode,
      },
      showBanner: false,
      justRestored,
    };
  }

  const stillPending =
    prev.pendingVersionCode === versionCode && prev.dismissedVersionCode !== versionCode;
  return {
    nextState: {
      lastSeenVersionCode: Math.max(prev.lastSeenVersionCode, versionCode),
      lastSeenGranted: false,
      pendingVersionCode: stillPending ? versionCode : null,
      dismissedVersionCode: prev.dismissedVersionCode,
    },
    showBanner: stillPending,
    justRestored: false,
  };
}

export function dismissFullScreenIntentWatchState(
  prev: FsiWatchState | null,
  versionCode: number
): FsiWatchState {
  return {
    lastSeenVersionCode: Math.max(prev?.lastSeenVersionCode ?? 0, versionCode),
    lastSeenGranted: false,
    pendingVersionCode: null,
    dismissedVersionCode: versionCode,
  };
}

function readStoredWatchState(): FsiWatchState | null {
  try {
    const raw = localStorage.getItem(FSI_UPDATE_WATCH_STORAGE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return null;
    const lastSeenVersionCode = Number(parsed.lastSeenVersionCode);
    if (!Number.isFinite(lastSeenVersionCode) || lastSeenVersionCode <= 0) return null;
    return {
      lastSeenVersionCode,
      lastSeenGranted: Boolean(parsed.lastSeenGranted),
      pendingVersionCode:
        typeof parsed.pendingVersionCode === 'number' && Number.isFinite(parsed.pendingVersionCode)
          ? parsed.pendingVersionCode
          : null,
      dismissedVersionCode:
        typeof parsed.dismissedVersionCode === 'number' && Number.isFinite(parsed.dismissedVersionCode)
          ? parsed.dismissedVersionCode
          : null,
    };
  } catch {
    return null;
  }
}

function writeStoredWatchState(state: FsiWatchState): void {
  try {
    localStorage.setItem(FSI_UPDATE_WATCH_STORAGE_KEY, JSON.stringify(state));
  } catch {
    // ignore storage quota/privacy errors
  }
}

/**
 * One-tap recovery banner shown ONLY immediately after an Android 14+ APK update
 * resets a previously-enabled USE_FULL_SCREEN_INTENT permission back to OFF.
 */
export const FullScreenIntentUpdateBanner: React.FC = () => {
  const { L } = useLanguage();
  const isNativeAndroid = isNativeAndroidApp();

  const [visible, setVisible] = useState(false);
  const [currentVersionCode, setCurrentVersionCode] = useState<number | null>(null);
  const checkingRef = useRef(false);

  const checkPermissionState = useCallback(async () => {
    if (!isNativeAndroid || checkingRef.current) return;
    checkingRef.current = true;
    try {
      const [ver, perms] = await Promise.all([
        getAndroidAppVersion(),
        getAndroidAlarmPermissionsStatus(),
      ]);
      if (!ver || !perms) return;
      // Full-screen intent revocation only applies on Android 14+ (API 34+)
      if (perms.sdkInt > 0 && perms.sdkInt < 34) {
        setVisible(false);
        return;
      }

      setCurrentVersionCode(ver.versionCode);
      const prev = readStoredWatchState();
      const { nextState, showBanner, justRestored } = evaluateFullScreenIntentUpdateState(
        prev,
        ver.versionCode,
        perms.fullScreenIntentGranted
      );
      writeStoredWatchState(nextState);
      setVisible(showBanner);

      if (justRestored) {
        showNativeToast(
          L(
            '잠금화면 전체알람 권한이 다시 켜졌습니다.',
            'ロック画面フルスクリーン通知権限が再びオンになりました。',
            'Full-screen lockscreen alarm permission re-enabled.'
          )
        );
      }
    } finally {
      checkingRef.current = false;
    }
  }, [isNativeAndroid, L]);

  useEffect(() => {
    if (!isNativeAndroid) return;
    void checkPermissionState();

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkPermissionState();
      }
    };
    const onFocus = () => {
      void checkPermissionState();
    };

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
    };
  }, [isNativeAndroid, checkPermissionState]);

  const handleOpenSettings = useCallback(async () => {
    await openAndroidFullScreenIntentSettings();
  }, []);

  const handleDismiss = useCallback(() => {
    const prev = readStoredWatchState();
    const versionCode = currentVersionCode ?? prev?.lastSeenVersionCode ?? 1;
    writeStoredWatchState(dismissFullScreenIntentWatchState(prev, versionCode));
    setVisible(false);
  }, [currentVersionCode]);

  if (!isNativeAndroid || !visible) return null;

  return (
    <div
      role="status"
      className="bg-amber-50 border-b border-amber-200 text-amber-950 px-3 sm:px-4 py-2.5"
    >
      <div className="max-w-7xl mx-auto flex items-center justify-between gap-2.5">
        <div className="flex items-start gap-2 min-w-0 flex-1">
          <BellRing className="w-4 h-4 text-amber-700 shrink-0 mt-0.5" />
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold leading-snug">
              {L(
                '앱 업데이트로 잠금화면 전체알람 권한이 꺼졌습니다.',
                'アプリ更新によりロック画面フルスクリーン通知権限がオフになりました。',
                'App update turned off full-screen lockscreen alarm permission.'
              )}
            </p>
            <p className="text-[11px] text-amber-900/80 leading-snug mt-0.5">
              {L(
                '재촉 알람을 잠금화면 전체화면으로 받으려면 바로 다시 켜주세요.',
                'ToDoリマインドをロック画面で全画面表示するには再度オンにしてください。',
                'Re-enable it directly to keep full-screen lockscreen Todo alarms.'
              )}
            </p>
          </div>
        </div>

        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => void handleOpenSettings()}
            className="inline-flex items-center gap-1 px-2.5 py-1.5 rounded-lg bg-amber-600 hover:bg-amber-700 active:bg-amber-800 text-white text-xs font-bold shadow-xs transition"
          >
            <span>{L('권한 켜기', '権限をオン', 'Enable')}</span>
            <ExternalLink className="w-3 h-3 shrink-0" />
          </button>
          <button
            type="button"
            onClick={handleDismiss}
            className="p-1.5 rounded-lg text-amber-800/80 hover:text-amber-950 hover:bg-amber-200/60 transition"
            aria-label={L('배너 닫기', 'バナーを閉じる', 'Dismiss banner')}
            title={L('다시 보지 않기', '今後表示しない', 'Dismiss')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>
    </div>
  );
};
