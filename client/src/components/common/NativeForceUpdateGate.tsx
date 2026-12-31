import React, { useCallback, useEffect, useState } from 'react';
import {
  AlertCircle,
  ArrowRight,
  Check,
  Download,
  RefreshCw,
  Shield,
  Smartphone,
  Sparkles,
} from 'lucide-react';
import { useLanguage } from '../../context/LanguageContext';
import {
  AndroidAppVersionInfo,
  downloadAndInstallAndroidApk,
  fetchLatestAndroidApkRelease,
  getAndroidAppVersion,
  installNativeBackButtonHandler,
  isNativeAndroidApp,
  NativeApkUpdateProgress,
  openAndroidInstallUnknownAppsSettings,
  openNativeExternalUrl,
  RemoteApkReleaseInfo,
  subscribeAndroidApkUpdateProgress,
} from '../../utils/nativeBridge';

interface NativeForceUpdateGateProps {
  children: React.ReactNode;
}

/**
 * Mandatory full-screen Android APK update gate.
 * When running inside the MindSync Android APK and the server advertises a newer
 * `versionCode` in `/downloads/latest.json`, replaces the entire UI with a dedicated
 * update screen until the user downloads and installs the latest APK.
 */
export const NativeForceUpdateGate: React.FC<NativeForceUpdateGateProps> = ({ children }) => {
  const { L } = useLanguage();
  const isNativeAndroid = isNativeAndroidApp();

  const [installedVersion, setInstalledVersion] = useState<AndroidAppVersionInfo | null>(null);
  const [installedChecked, setInstalledChecked] = useState(!isNativeAndroid);
  const [latestApk, setLatestApk] = useState<RemoteApkReleaseInfo | null>(null);

  const [isChecking, setIsChecking] = useState(false);
  const [isUpdating, setIsUpdating] = useState(false);
  const [progress, setProgress] = useState<NativeApkUpdateProgress | null>(null);
  const [feedback, setFeedback] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);
  const [needsInstallPerm, setNeedsInstallPerm] = useState(false);

  const checkForUpdate = useCallback(async () => {
    if (!isNativeAndroid) return;
    setIsChecking(true);
    try {
      const [ver, rel] = await Promise.all([
        getAndroidAppVersion(),
        fetchLatestAndroidApkRelease(),
      ]);
      setInstalledVersion(ver);
      setInstalledChecked(true);
      if (ver) {
        setNeedsInstallPerm(!ver.canInstallPackages);
      }
      if (rel) {
        setLatestApk(rel);
      }
    } finally {
      setIsChecking(false);
    }
  }, [isNativeAndroid]);

  useEffect(() => {
    if (!isNativeAndroid) return;
    void checkForUpdate();

    const onVisible = () => {
      if (document.visibilityState === 'visible') {
        void checkForUpdate();
      }
    };
    const onFocus = () => void checkForUpdate();
    const onOnline = () => void checkForUpdate();

    document.addEventListener('visibilitychange', onVisible);
    window.addEventListener('focus', onFocus);
    window.addEventListener('online', onOnline);
    return () => {
      document.removeEventListener('visibilitychange', onVisible);
      window.removeEventListener('focus', onFocus);
      window.removeEventListener('online', onOnline);
    };
  }, [isNativeAndroid, checkForUpdate]);

  // Treat legacy v1.0 APK (which lacked getAppVersion) as versionCode 1
  const currentVersionCode = installedVersion ? installedVersion.versionCode : 1;
  const currentVersionName = installedVersion ? installedVersion.versionName : '1.0';
  const supportsInAppInstall = Boolean(installedVersion);

  const mustUpdate = Boolean(
    isNativeAndroid &&
      installedChecked &&
      latestApk &&
      latestApk.versionCode > currentVersionCode
  );

  // Subscribe to native download progress while the force-update screen is active
  useEffect(() => {
    if (!mustUpdate) return;
    return subscribeAndroidApkUpdateProgress((prog) => {
      setProgress(prog);
      if (prog.stage === 'installing') {
        setIsUpdating(false);
        setFeedback({
          type: 'ok',
          text: L(
            '설치 화면이 열렸습니다. [업데이트]를 누르면 설치 완료 후 MindSync가 자동으로 재기동됩니다.',
            'インストール画面が開きました。「アップデート」を押すと完了後にMindSyncが自動再起動します。',
            'Installer opened. Tap Update — MindSync will relaunch automatically once installed.'
          ),
        });
      } else if (prog.stage === 'error') {
        setIsUpdating(false);
        setFeedback({
          type: 'err',
          text:
            prog.error ||
            L(
              'APK 다운로드에 실패했습니다. 네트워크 상태를 확인 후 다시 시도해 주세요.',
              'APKのダウンロードに失敗しました。通信環境を確認して再試行してください。',
              'Failed to download APK. Check your connection and try again.'
            ),
        });
      }
    });
  }, [mustUpdate, L]);

  // Keep Android hardware Back button trapped cleanly (double-tap to exit, never bypass gate)
  useEffect(() => {
    if (!mustUpdate) return;
    return installNativeBackButtonHandler({
      getExitToastMessage: () =>
        L(
          '한 번 더 누르면 MindSync가 종료됩니다.',
          'もう一度押すとMindSyncを終了します。',
          'Press back again to exit MindSync.'
        ),
    });
  }, [mustUpdate, L]);

  const handleStartUpdate = async () => {
    if (!latestApk?.apkUrl || isUpdating) return;
    setFeedback(null);
    setProgress(null);

    if (!supportsInAppInstall) {
      let absUrl = latestApk.apkUrl;
      try {
        absUrl = new URL(latestApk.apkUrl, window.location.origin).href;
      } catch {
        // keep relative
      }
      const opened = await openNativeExternalUrl(absUrl);
      if (!opened) {
        window.location.assign(absUrl);
      }
      return;
    }

    setIsUpdating(true);
    const res = await downloadAndInstallAndroidApk(latestApk.apkUrl, latestApk.sha256);
    if (res.needsInstallPermission) {
      setIsUpdating(false);
      setNeedsInstallPerm(true);
      setFeedback({
        type: 'err',
        text: L(
          '먼저 아래 [앱 설치 권한 허용하기]를 켠 뒤 돌아와서 업데이트 버튼을 다시 눌러주세요.',
          '先に下の「アプリインストール許可」をONにして戻ってから、もう一度更新を押してください。',
          'Please enable "Allow app installs" first, then return and tap Update again.'
        ),
      });
      return;
    }
    if (!res.ok) {
      setIsUpdating(false);
      if (res.error === 'UNSUPPORTED_OLD_APK') {
        window.location.assign(latestApk.apkUrl);
        return;
      }
      setFeedback({
        type: 'err',
        text:
          res.error ||
          L(
            '업데이트를 시작하지 못했습니다. 다시 시도해 주세요.',
            'アップデートを開始できませんでした。再度お試しください。',
            'Unable to start update. Please try again.'
          ),
      });
    }
  };

  if (!mustUpdate || !latestApk) {
    return <>{children}</>;
  }

  const releaseNotes = L(
    latestApk.notesKo || '',
    latestApk.notesJa || latestApk.notesKo || '',
    latestApk.notesEn || latestApk.notesKo || ''
  );
  const sizeLabel =
    latestApk.sizeBytes && latestApk.sizeBytes > 0
      ? `${(latestApk.sizeBytes / (1024 * 1024)).toFixed(1)} MB`
      : '';

  return (
    <div className="min-h-screen w-full bg-ivory-100 text-charcoal-900 flex flex-col items-center justify-center p-5 safe-bottom">
      <div className="w-full max-w-md rounded-3xl bg-white border border-ivory-300 shadow-2xl overflow-hidden">
        {/* Top Forest Green Hero */}
        <div className="bg-forest-900 text-white px-6 py-7 text-center space-y-3">
          <div className="mx-auto w-14 h-14 rounded-2xl bg-white/15 border border-white/25 flex items-center justify-center shadow-lg">
            <Smartphone className="w-7 h-7 text-emerald-200" />
          </div>
          <div className="inline-flex items-center gap-1.5 px-3 py-1 rounded-full bg-rose-500/90 text-white text-[11px] font-bold tracking-wide">
            <Sparkles className="w-3.5 h-3.5" />
            <span>{L('필수 앱 업데이트', '必須アップデート', 'Required App Update')}</span>
          </div>
          <h1 className="text-xl font-extrabold tracking-tight">
            {L(
              `MindSync v${latestApk.versionName} 업데이트 필요`,
              `MindSync v${latestApk.versionName} への更新が必要です`,
              `Update to MindSync v${latestApk.versionName}`
            )}
          </h1>
          <p className="text-xs text-emerald-100/90 leading-relaxed">
            {L(
              '새로운 네이티브 기능이 추가되었습니다. 최신 버전으로 업데이트해야 계속 사용할 수 있습니다.',
              '新しいネイティブ機能が追加されました。最新バージョンへ更新すると引き続きご利用いただけます。',
              'New native features are available. Please update to the latest version to continue.'
            )}
          </p>
        </div>

        {/* Body */}
        <div className="p-6 space-y-4">
          {/* Version Diff Pill */}
          <div className="flex items-center justify-center gap-2.5 py-2.5 px-3 rounded-2xl bg-ivory-50 border border-ivory-200 text-xs font-bold">
            <span className="px-2.5 py-1 rounded-lg bg-white border border-ivory-300 text-charcoal-600">
              v{currentVersionName}
            </span>
            <ArrowRight className="w-4 h-4 text-forest-700" />
            <span className="px-2.5 py-1 rounded-lg bg-forest-800 text-white">
              v{latestApk.versionName}
            </span>
            {sizeLabel && (
              <span className="text-[11px] font-semibold text-charcoal-500 ml-1">({sizeLabel})</span>
            )}
          </div>

          {/* Release Notes */}
          {releaseNotes && (
            <div className="rounded-2xl bg-ivory-50 border border-ivory-200 p-3.5 space-y-1">
              <div className="text-[11px] font-bold text-forest-800">
                {L('주요 변경사항', '主なアップデート内容', "What's New")}
              </div>
              <p className="text-xs text-charcoal-700 leading-relaxed">{releaseNotes}</p>
            </div>
          )}

          {/* Live Download Progress */}
          {isUpdating && progress && (
            <div className="space-y-1.5 rounded-2xl bg-forest-50/60 border border-forest-200 p-3.5">
              <div className="flex items-center justify-between text-xs font-bold text-forest-900">
                <span>
                  {progress.stage === 'verifying'
                    ? L('무결성 확인 중...', '整合性チェック中...', 'Verifying integrity...')
                    : progress.stage === 'installing'
                      ? L('설치 화면 여는 중...', 'インストーラー起動中...', 'Opening installer...')
                      : L('새 APK 다운로드 중...', '新しいAPKをダウンロード中...', 'Downloading APK...')}
                </span>
                <span className="tabular-nums">
                  {progress.percent >= 0 ? `${progress.percent}%` : '...'}
                </span>
              </div>
              <div className="w-full h-2.5 rounded-full bg-ivory-200 overflow-hidden">
                <div
                  className="w-full h-full bg-forest-700 origin-left transition-transform duration-200"
                  style={{
                    transform: `scaleX(${
                      (progress.percent >= 0 ? Math.min(100, Math.max(5, progress.percent)) : 35) / 100
                    })`,
                  }}
                />
              </div>
              {progress.downloadedBytes > 0 && (
                <div className="text-[11px] text-charcoal-500 tabular-nums">
                  {(progress.downloadedBytes / (1024 * 1024)).toFixed(1)} MB
                  {progress.totalBytes > 0
                    ? ` / ${(progress.totalBytes / (1024 * 1024)).toFixed(1)} MB`
                    : ''}
                </div>
              )}
            </div>
          )}

          {/* Feedback Banner */}
          {feedback && (
            <div
              className={`px-3.5 py-2.5 rounded-2xl text-xs font-semibold flex items-start gap-2 ${
                feedback.type === 'ok'
                  ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                  : 'bg-rose-50 text-rose-800 border border-rose-200'
              }`}
            >
              {feedback.type === 'ok' ? (
                <Check className="w-4 h-4 shrink-0 mt-0.5" />
              ) : (
                <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              )}
              <span className="leading-relaxed">{feedback.text}</span>
            </div>
          )}

          {/* Legacy v1.0 Hint */}
          {!supportsInAppInstall && (
            <p className="text-[11px] text-charcoal-500 leading-relaxed text-center">
              {L(
                '구버전(v1.0)에서는 브라우저로 APK를 내려받아 설치해야 합니다. v1.1 설치 후부터는 앱 안에서 바로 자동 업데이트됩니다.',
                '旧バージョン(v1.0)ではブラウザからAPKをダウンロードしてインストールしてください。v1.1以降はアプリ内で直接更新されます。',
                'Legacy v1.0 downloads the APK via browser. Starting from v1.1, updates install directly inside the app.'
              )}
            </p>
          )}

          {/* Action Buttons */}
          <div className="space-y-2.5 pt-1">
            {supportsInAppInstall && needsInstallPerm && (
              <button
                type="button"
                onClick={() => void openAndroidInstallUnknownAppsSettings()}
                className="w-full py-3 px-4 rounded-2xl bg-amber-600 hover:bg-amber-700 text-white text-sm font-bold inline-flex items-center justify-center gap-2 shadow-sm transition"
              >
                <Shield className="w-4 h-4" />
                <span>
                  {L(
                    '1단계: 앱 설치 권한 허용하기',
                    'ステップ1: アプリインストール権限を許可',
                    'Step 1: Allow App Installs'
                  )}
                </span>
              </button>
            )}

            <button
              type="button"
              disabled={isUpdating}
              onClick={() => void handleStartUpdate()}
              className="w-full py-3.5 px-4 rounded-2xl bg-forest-800 hover:bg-forest-900 text-white text-sm font-extrabold inline-flex items-center justify-center gap-2 shadow-md transition disabled:opacity-50"
            >
              <Download className="w-4 h-4" />
              <span>
                {isUpdating
                  ? L('다운로드 중...', 'ダウンロード中...', 'Downloading...')
                  : supportsInAppInstall
                    ? L(
                        `v${latestApk.versionName} 다운로드 및 바로 업데이트`,
                        `v${latestApk.versionName} をダウンロード・今すぐ更新`,
                        `Download & Update to v${latestApk.versionName}`
                      )
                    : L(
                        `v${latestApk.versionName} APK 다운로드`,
                        `v${latestApk.versionName} APK をダウンロード`,
                        `Download v${latestApk.versionName} APK`
                      )}
              </span>
            </button>

            <button
              type="button"
              disabled={isChecking || isUpdating}
              onClick={() => void checkForUpdate()}
              className="w-full py-2.5 px-4 rounded-xl bg-ivory-100 hover:bg-ivory-200 text-charcoal-700 text-xs font-bold inline-flex items-center justify-center gap-1.5 transition disabled:opacity-50"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isChecking ? 'animate-spin' : ''}`} />
              <span>{L('버전 다시 확인', 'バージョンを再確認', 'Re-check Version')}</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
