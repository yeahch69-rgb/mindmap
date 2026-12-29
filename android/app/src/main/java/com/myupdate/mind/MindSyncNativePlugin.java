package com.myupdate.mind;

import android.Manifest;
import android.app.Activity;
import android.app.AlarmManager;
import android.app.DownloadManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.view.HapticFeedbackConstants;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.CookieManager;
import android.widget.Toast;

import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.lang.ref.WeakReference;
import java.net.HttpURLConnection;
import java.net.URL;
import java.security.MessageDigest;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name = "MindSyncNative")
public class MindSyncNativePlugin extends Plugin {

    public static final String CHANNEL_GENERAL = "mindsync_general";
    public static final String CHANNEL_TODO_ALARM = "mindsync_todo_alarm";
    public static final String CHANNEL_TODO_ALARM_RINGING = "mindsync_todo_alarm_ringing";
    public static final String CHANNEL_SILENT_ALERT = "mindsync_custom_alert_v2";

    private static WeakReference<MindSyncNativePlugin> activeInstance = new WeakReference<>(null);
    private static volatile String pendingOpenUrl = null;
    private static volatile JSObject pendingSharePayload = null;

    @Override
    public void load() {
        super.load();
        activeInstance = new WeakReference<>(this);
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance.get() == this) {
            activeInstance = new WeakReference<>(null);
        }
        super.handleOnDestroy();
    }

    public static void emitNativeAlarmAction(String action, String alarmKey, boolean ok) {
        MindSyncNativePlugin plugin = activeInstance.get();
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("action", action != null ? action : "");
        data.put("alarmKey", alarmKey != null ? alarmKey : "");
        data.put("ok", ok);
        plugin.notifyListeners("nativeAlarmAction", data, true);
    }

    public static void emitNativeOpenUrl(String url) {
        if (url == null || url.trim().isEmpty()) return;
        String clean = url.trim();
        MindSyncNativePlugin plugin = activeInstance.get();
        if (plugin != null) {
            JSObject data = new JSObject();
            data.put("url", clean);
            plugin.notifyListeners("nativeOpenUrl", data, true);
        } else {
            pendingOpenUrl = clean;
        }
    }

    public static void emitNativeShare(JSObject payload) {
        if (payload == null) return;
        MindSyncNativePlugin plugin = activeInstance.get();
        if (plugin != null) {
            plugin.notifyListeners("nativeShareReceived", payload, true);
        } else {
            pendingSharePayload = payload;
        }
    }

    public static void ensureChannels(Context context) {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;

        NotificationManager nm = context.getSystemService(NotificationManager.class);
        if (nm == null) return;

        String pkg = context.getPackageName();

        // 1. General Notification Channel
        if (nm.getNotificationChannel(CHANNEL_GENERAL) == null) {
            Uri generalSoundUri = Uri.parse(
                ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + pkg + "/raw/general_chime"
            );
            AudioAttributes generalAudio = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

            NotificationChannel generalChannel = new NotificationChannel(
                CHANNEL_GENERAL,
                "일반 알림 (MindSync)",
                NotificationManager.IMPORTANCE_HIGH
            );
            generalChannel.setDescription("새 일정, 대화, 턴 넘김 등 일반 알림");
            generalChannel.setSound(generalSoundUri, generalAudio);
            generalChannel.enableVibration(true);
            generalChannel.setVibrationPattern(new long[]{0, 140, 80, 140});
            generalChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            generalChannel.enableLights(true);
            generalChannel.setLightColor(Color.parseColor("#2D6A4F"));
            nm.createNotificationChannel(generalChannel);
        }

        // 2. Todo Overdue Alarm Sound-Config Channel (User can customize ringtone/MP3 here in OS settings)
        if (nm.getNotificationChannel(CHANNEL_TODO_ALARM) == null) {
            Uri alarmSoundUri = Uri.parse(
                ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + pkg + "/raw/todo_alarm_chime"
            );
            AudioAttributes alarmAudio = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

            NotificationChannel alarmChannel = new NotificationChannel(
                CHANNEL_TODO_ALARM,
                "할 일 마감 재촉 알람 (MindSync)",
                NotificationManager.IMPORTANCE_HIGH
            );
            alarmChannel.setDescription("마감 초과 할 일 반복 재촉 알람 (알림음·진동 개별 커스텀 가능)");
            alarmChannel.setSound(alarmSoundUri, alarmAudio);
            alarmChannel.enableVibration(true);
            alarmChannel.setVibrationPattern(new long[]{0, 300, 120, 300, 120, 500, 150, 300});
            alarmChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            alarmChannel.enableLights(true);
            alarmChannel.setLightColor(Color.parseColor("#E11D48"));
            nm.createNotificationChannel(alarmChannel);
        }

        // 3. Ongoing Full-Screen Ringing Channel (Silent channel so AlarmAudioPlayer loops cleanly with zero echo)
        if (nm.getNotificationChannel(CHANNEL_TODO_ALARM_RINGING) == null) {
            NotificationChannel ringingChannel = new NotificationChannel(
                CHANNEL_TODO_ALARM_RINGING,
                "진행 중인 할 일 알람 (MindSync)",
                NotificationManager.IMPORTANCE_HIGH
            );
            ringingChannel.setDescription("잠금화면 전체화면 재촉 알람 표시용 채널 (소리·진동은 앱 알람 엔진이 제어)");
            ringingChannel.setSound(null, null);
            ringingChannel.enableVibration(false);
            ringingChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            ringingChannel.enableLights(true);
            ringingChannel.setLightColor(Color.parseColor("#E11D48"));
            nm.createNotificationChannel(ringingChannel);
        }

        // 4. High-Priority Heads-Up Banner Channel for Per-Category Customized Alerts
        // Note: Android suppresses heads-up popups when BOTH sound==null and vibration==false.
        // Enabling a 1ms micro-pattern satisfies Android's heads-up policy while AlarmAudioPlayer
        // plays the exact per-category sound preset, volume, and vibration strength without echo.
        if (nm.getNotificationChannel(CHANNEL_SILENT_ALERT) == null) {
            NotificationChannel customAlertChannel = new NotificationChannel(
                CHANNEL_SILENT_ALERT,
                "맞춤형 알림 배너 (MindSync)",
                NotificationManager.IMPORTANCE_HIGH
            );
            customAlertChannel.setDescription("카테고리별 맞춤 알림음·크기·진동이 적용되는 상단 팝업 알림 채널");
            customAlertChannel.setSound(null, null);
            customAlertChannel.enableVibration(true);
            customAlertChannel.setVibrationPattern(new long[]{0, 1});
            customAlertChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            customAlertChannel.enableLights(true);
            customAlertChannel.setLightColor(Color.parseColor("#2D6A4F"));
            nm.createNotificationChannel(customAlertChannel);
        }
    }

    @PluginMethod
    public void ensureNotificationChannels(PluginCall call) {
        ensureChannels(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void getNotificationPermissionStatus(PluginCall call) {
        Context ctx = getContext();
        boolean enabled = isNotificationsGranted(ctx);
        JSObject ret = new JSObject();
        ret.put("granted", enabled);
        call.resolve(ret);
    }

    @PluginMethod
    public void getAlarmPermissionsStatus(PluginCall call) {
        Context ctx = getContext();
        boolean notificationsGranted = isNotificationsGranted(ctx);

        boolean exactAlarmGranted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            AlarmManager am = (AlarmManager) ctx.getSystemService(Context.ALARM_SERVICE);
            exactAlarmGranted = am != null && am.canScheduleExactAlarms();
        }

        boolean fullScreenIntentGranted = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            NotificationManager nm = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
            fullScreenIntentGranted = nm != null && nm.canUseFullScreenIntent();
        }

        boolean batteryIgnored = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            batteryIgnored = pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName());
        }

        JSObject ret = new JSObject();
        ret.put("notificationsGranted", notificationsGranted);
        ret.put("exactAlarmGranted", exactAlarmGranted);
        ret.put("fullScreenIntentGranted", fullScreenIntentGranted);
        ret.put("batteryOptimizationIgnored", batteryIgnored);
        ret.put("sdkInt", Build.VERSION.SDK_INT);
        call.resolve(ret);
    }

    private static boolean isNotificationsGranted(Context ctx) {
        boolean enabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean perm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
            enabled = enabled && perm;
        }
        return enabled;
    }

    @PluginMethod
    public void getFcmToken(PluginCall call) {
        FirebaseMessaging.getInstance().getToken()
            .addOnCompleteListener(task -> {
                if (!task.isSuccessful()) {
                    call.reject("Failed to fetch FCM token", task.getException());
                    return;
                }
                String token = task.getResult();
                JSObject ret = new JSObject();
                ret.put("token", token != null ? token : "");
                call.resolve(ret);
            });
    }

    @PluginMethod
    public void openNotificationChannelSettings(PluginCall call) {
        Context ctx = getContext();
        ensureChannels(ctx);
        String channelId = call.getString("channelId", CHANNEL_TODO_ALARM);
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, ctx.getPackageName());
            intent.putExtra(Settings.EXTRA_CHANNEL_ID, channelId);
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        }
        startSettingsIntent(ctx, intent, call);
    }

    @PluginMethod
    public void openExactAlarmSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        }
        startSettingsIntent(ctx, intent, call);
    }

    @PluginMethod
    public void openFullScreenIntentSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        }
        startSettingsIntent(ctx, intent, call);
    }

    @PluginMethod
    public void openBatteryOptimizationSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
            intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
        } else {
            intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        }
        startSettingsIntent(ctx, intent, call);
    }

    private void startSettingsIntent(Context ctx, Intent intent, PluginCall call) {
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            try {
                Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                fallback.setData(Uri.parse("package:" + ctx.getPackageName()));
                fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(fallback);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                call.resolve(ret);
            } catch (Exception ex) {
                call.reject("Unable to open settings", ex);
            }
        }
    }

    // --- P0-3: Native Foreground Audio (bypasses WebView autoplay restrictions) ---

    @PluginMethod
    public void setAlarmSoundPrefs(PluginCall call) {
        String preset = call.getString("preset", "chime");
        Float volume = call.getFloat("volume", 0.85f);
        AlarmAudioPlayer.saveSoundPrefs(getContext(), preset, volume != null ? volume : 0.85f);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void playForegroundAlarm(PluginCall call) {
        String preset = call.getString("preset", null);
        Float volume = call.getFloat("volume", -1f);
        Integer maxDurationMs = call.getInt("maxDurationMs", 60_000);
        AlarmAudioPlayer.startForegroundAlarm(
            getContext(),
            preset,
            volume != null ? volume : -1f,
            maxDurationMs != null ? maxDurationMs.longValue() : 60_000L
        );
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void previewAlarmSound(PluginCall call) {
        String preset = call.getString("preset", null);
        Float volume = call.getFloat("volume", -1f);
        AlarmAudioPlayer.previewPreset(getContext(), preset, volume != null ? volume : -1f);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void setNotificationPrefs(PluginCall call) {
        JSObject prefs = call.getObject("prefs");
        if (prefs != null) {
            AlarmAudioPlayer.saveNotificationPrefsJson(getContext(), prefs.toString());
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void previewNotificationAlert(PluginCall call) {
        String category = call.getString("category", "calendar_activity");
        String soundPreset = call.getString("soundPreset", null);
        Float volume = call.getFloat("volume", -1f);
        Boolean vibrate = call.getBoolean("vibrate");
        String vibrationStrength = call.getString("vibrationStrength", null);
        AlarmAudioPlayer.playOneShotAlert(
            getContext(),
            category,
            soundPreset,
            volume != null ? volume : -1f,
            vibrate,
            vibrationStrength,
            true
        );
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void stopForegroundAlarm(PluginCall call) {
        AlarmAudioPlayer.stopAll(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    // --- P0-2: Local AlarmManager Dual-Layer Sync ---

    @PluginMethod
    public void syncLocalAlarms(PluginCall call) {
        Context ctx = getContext();
        String baseUrl = call.getString("serverBaseUrl", null);
        if (baseUrl != null && !baseUrl.trim().isEmpty()) {
            LocalAlarmScheduler.saveServerBaseUrl(ctx, baseUrl);
        }
        JSArray alarms = call.getArray("alarms");
        LocalAlarmScheduler.syncAlarms(ctx, alarms);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("count", alarms != null ? alarms.length() : 0);
        call.resolve(ret);
    }

    @PluginMethod
    public void cancelLocalAlarm(PluginCall call) {
        String alarmKey = call.getString("alarmKey", "");
        LocalAlarmScheduler.cancelAlarmByKey(getContext(), alarmKey);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void clearAllLocalAlarms(PluginCall call) {
        LocalAlarmScheduler.clearAllAlarms(getContext());
        TodoAlarmService.stopAlarm(getContext());
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    @PluginMethod
    public void consumePendingOpenUrl(PluginCall call) {
        String url = pendingOpenUrl;
        pendingOpenUrl = null;
        JSObject ret = new JSObject();
        ret.put("url", url != null ? url : "");
        call.resolve(ret);
    }

    @PluginMethod
    public void triggerLocalTestAlarm(PluginCall call) {
        Context ctx = getContext();
        Bundle extras = new Bundle();
        extras.putString(TodoAlarmService.EXTRA_ALARM_KEY, "local-test-" + System.currentTimeMillis());
        extras.putString(TodoAlarmService.EXTRA_TITLE, call.getString("title", "🔔 [할 일 재촉 테스트] MindSync"));
        extras.putString(TodoAlarmService.EXTRA_BODY, call.getString("body", "잠금화면 전체화면 알람 테스트입니다."));
        extras.putString(TodoAlarmService.EXTRA_SPACE_NAME, call.getString("spaceName", "MindSync"));
        extras.putString(TodoAlarmService.EXTRA_SPACE_COLOR, call.getString("spaceColor", "#2D6A4F"));
        extras.putString(TodoAlarmService.EXTRA_TODO_TITLE, call.getString("todoTitle", "할 일 재촉 알람 테스트"));
        extras.putString(TodoAlarmService.EXTRA_TODO_DESC, call.getString("todoDescription", "모닝콜 스타일 전체화면 알람·반복 알림음·진동이 정상 작동합니다."));
        extras.putString(TodoAlarmService.EXTRA_DEADLINE, call.getString("deadlineDisplay", "로컬 테스트"));
        extras.putString(TodoAlarmService.EXTRA_OVERDUE, call.getString("overdueLabel", "테스트 알람"));
        extras.putString(TodoAlarmService.EXTRA_URL, "/?tab=calendar");
        extras.putString(TodoAlarmService.EXTRA_IS_TEST, "1");
        extras.putString(TodoAlarmService.EXTRA_LANG, call.getString("lang", "ko"));
        TodoAlarmService.startAlarm(ctx, extras);

        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    // --- P1-1 / P1-4: Native Toast & System Bars Dark-Mode Sync ---

    @PluginMethod
    public void showToast(PluginCall call) {
        String message = call.getString("message", "");
        if (message == null || message.trim().isEmpty()) {
            call.resolve(new JSObject().put("ok", false));
            return;
        }
        Context ctx = getContext();
        Activity act = getActivity();
        Runnable task = () -> Toast.makeText(ctx, message, Toast.LENGTH_SHORT).show();
        if (act != null) {
            act.runOnUiThread(task);
        } else {
            task.run();
        }
        call.resolve(new JSObject().put("ok", true));
    }

    @PluginMethod
    public void setSystemBars(PluginCall call) {
        boolean isDark = Boolean.TRUE.equals(call.getBoolean("isDark", false));
        Activity act = getActivity();
        if (act != null) {
            act.runOnUiThread(() -> MainActivity.applySystemBars(act, isDark));
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        call.resolve(ret);
    }

    // --- P1-3: External Link Opening in System Browser ---

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String rawUrl = call.getString("url", "");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing URL");
            return;
        }
        String trimmed = rawUrl.trim();
        Uri uri = Uri.parse(trimmed);
        String scheme = uri.getScheme() != null ? uri.getScheme().toLowerCase() : "";
        if (!"http".equals(scheme) && !"https".equals(scheme) && !"mailto".equals(scheme) && !"tel".equals(scheme)) {
            call.reject("Unsupported URL scheme");
            return;
        }
        Intent intent = new Intent(Intent.ACTION_VIEW, uri);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            getContext().startActivity(intent);
            call.resolve(new JSObject().put("ok", true));
        } catch (Exception e) {
            call.reject("Unable to open external URL", e);
        }
    }

    // --- P1-2: Native PNG Save to Gallery & Attachment Download via DownloadManager ---

    @PluginMethod
    public void saveDataUrlImage(PluginCall call) {
        String dataUrl = call.getString("dataUrl", "");
        String rawName = call.getString("filename", "mindsync-mindmap.png");
        String toastMsg = call.getString("toastMessage", "");

        if (dataUrl == null || !dataUrl.contains(",")) {
            call.reject("Invalid data URL");
            return;
        }

        String mimeType = "image/png";
        int commaIdx = dataUrl.indexOf(',');
        String header = dataUrl.substring(0, commaIdx);
        if (header.startsWith("data:") && header.contains(";")) {
            String extracted = header.substring(5, header.indexOf(';')).trim();
            if (!extracted.isEmpty()) mimeType = extracted;
        }

        byte[] bytes;
        try {
            String base64Part = dataUrl.substring(commaIdx + 1);
            bytes = Base64.decode(base64Part, Base64.DEFAULT);
        } catch (Exception e) {
            call.reject("Failed to decode base64 image", e);
            return;
        }

        String safeName = sanitizeFilename(rawName, "mindsync-mindmap.png");
        Context ctx = getContext();

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Images.Media.DISPLAY_NAME, safeName);
                values.put(MediaStore.Images.Media.MIME_TYPE, mimeType);
                values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/MindSync");
                values.put(MediaStore.Images.Media.IS_PENDING, 1);

                ContentResolver resolver = ctx.getContentResolver();
                Uri uri = resolver.insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (uri == null) {
                    call.reject("Failed to create MediaStore entry");
                    return;
                }
                try (OutputStream os = resolver.openOutputStream(uri)) {
                    if (os == null) throw new IllegalStateException("Null MediaStore output stream");
                    os.write(bytes);
                    os.flush();
                }
                values.clear();
                values.put(MediaStore.Images.Media.IS_PENDING, 0);
                resolver.update(uri, values, null, null);
            } else {
                File dir = new File(ctx.getExternalFilesDir(Environment.DIRECTORY_PICTURES), "MindSync");
                if (!dir.exists()) dir.mkdirs();
                File outFile = new File(dir, safeName);
                try (FileOutputStream fos = new FileOutputStream(outFile)) {
                    fos.write(bytes);
                    fos.flush();
                }
                MediaScannerConnection.scanFile(ctx, new String[]{outFile.getAbsolutePath()}, new String[]{mimeType}, null);
            }

            if (toastMsg != null && !toastMsg.trim().isEmpty()) {
                Activity act = getActivity();
                Runnable show = () -> Toast.makeText(ctx, toastMsg, Toast.LENGTH_SHORT).show();
                if (act != null) act.runOnUiThread(show); else show.run();
            }

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("filename", safeName);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to save image", e);
        }
    }

    @PluginMethod
    public void downloadFile(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String rawName = call.getString("filename", "download");
        String mimeType = call.getString("mimeType", "");
        String authToken = call.getString("authToken", "");
        String toastMsg = call.getString("toastMessage", "");

        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing download URL");
            return;
        }

        Context ctx = getContext();
        String safeName = sanitizeFilename(rawName, "download");
        try {
            Uri uri = Uri.parse(rawUrl.trim());
            DownloadManager dm = (DownloadManager) ctx.getSystemService(Context.DOWNLOAD_SERVICE);
            if (dm == null) {
                call.reject("DownloadManager unavailable");
                return;
            }

            DownloadManager.Request req = new DownloadManager.Request(uri);
            req.setTitle(safeName);
            req.setDescription("MindSync");
            req.setNotificationVisibility(DownloadManager.Request.VISIBILITY_VISIBLE_NOTIFY_COMPLETED);
            req.setAllowedOverMetered(true);
            req.setAllowedOverRoaming(true);
            if (mimeType != null && !mimeType.trim().isEmpty()) {
                req.setMimeType(mimeType.trim());
            }
            if (authToken != null && !authToken.trim().isEmpty()) {
                req.addRequestHeader("Authorization", "Bearer " + authToken.trim());
            }
            try {
                String cookies = CookieManager.getInstance().getCookie(rawUrl.trim());
                if (cookies != null && !cookies.isEmpty()) {
                    req.addRequestHeader("Cookie", cookies);
                }
            } catch (Exception ignored) {}

            req.setDestinationInExternalPublicDir(Environment.DIRECTORY_DOWNLOADS, safeName);
            long downloadId = dm.enqueue(req);

            if (toastMsg != null && !toastMsg.trim().isEmpty()) {
                Activity act = getActivity();
                Runnable show = () -> Toast.makeText(ctx, toastMsg, Toast.LENGTH_SHORT).show();
                if (act != null) act.runOnUiThread(show); else show.run();
            }

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("downloadId", downloadId);
            ret.put("filename", safeName);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Failed to enqueue download", e);
        }
    }

    // --- P2-1: Consume Pending Share Target Payload ---

    @PluginMethod
    public void consumePendingShare(PluginCall call) {
        JSObject payload = pendingSharePayload;
        pendingSharePayload = null;
        JSObject ret = new JSObject();
        ret.put("hasShare", payload != null);
        if (payload != null) {
            ret.put("payload", payload);
        }
        call.resolve(ret);
    }

    // --- P2-2: Precision Native Haptic Feedback ---

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void hapticFeedback(PluginCall call) {
        String style = call.getString("style", "light");
        if (style == null) style = "light";
        final String resolvedStyle = style.trim().toLowerCase();
        Context ctx = getContext();

        try {
            Vibrator vibrator = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) vibrator = vm.getDefaultVibrator();
            } else {
                vibrator = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            }

            if (vibrator != null && vibrator.hasVibrator()) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                    int effectId;
                    switch (resolvedStyle) {
                        case "heavy":
                            effectId = VibrationEffect.EFFECT_HEAVY_CLICK;
                            break;
                        case "success":
                            effectId = VibrationEffect.EFFECT_DOUBLE_CLICK;
                            break;
                        case "medium":
                            effectId = VibrationEffect.EFFECT_CLICK;
                            break;
                        case "light":
                        default:
                            effectId = VibrationEffect.EFFECT_TICK;
                            break;
                    }
                    vibrator.vibrate(VibrationEffect.createPredefined(effectId));
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    long dur = "heavy".equals(resolvedStyle) ? 35L
                        : "success".equals(resolvedStyle) ? 30L
                        : "medium".equals(resolvedStyle) ? 20L : 12L;
                    vibrator.vibrate(VibrationEffect.createOneShot(dur, VibrationEffect.DEFAULT_AMPLITUDE));
                } else {
                    vibrator.vibrate("heavy".equals(resolvedStyle) ? 35L : 18L);
                }
            } else {
                Activity act = getActivity();
                if (act != null && act.getWindow() != null) {
                    act.runOnUiThread(() -> {
                        int constant = "heavy".equals(resolvedStyle)
                            ? HapticFeedbackConstants.LONG_PRESS
                            : HapticFeedbackConstants.KEYBOARD_TAP;
                        act.getWindow().getDecorView().performHapticFeedback(constant);
                    });
                }
            }
        } catch (Exception ignored) {}

        call.resolve(new JSObject().put("ok", true));
    }

    // --- In-App APK Self-Updater (Download -> SHA-256 Verify -> Install -> Auto-Relaunch) ---

    private static final ExecutorService UPDATE_EXECUTOR = Executors.newSingleThreadExecutor();
    private static final AtomicBoolean UPDATE_IN_FLIGHT = new AtomicBoolean(false);

    @PluginMethod
    @SuppressWarnings("deprecation")
    public void getAppVersion(PluginCall call) {
        Context ctx = getContext();
        try {
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;
            String versionName = info.versionName != null ? info.versionName : "1.0";
            boolean canInstall = true;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                canInstall = ctx.getPackageManager().canRequestPackageInstalls();
            }
            JSObject ret = new JSObject();
            ret.put("versionCode", versionCode);
            ret.put("versionName", versionName);
            ret.put("packageName", ctx.getPackageName());
            ret.put("canInstallPackages", canInstall);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to read app version", e);
        }
    }

    @PluginMethod
    public void openInstallUnknownAppsSettings(PluginCall call) {
        Context ctx = getContext();
        Intent intent;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            intent = new Intent(Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
            intent.setData(Uri.parse("package:" + ctx.getPackageName()));
        } else {
            intent = new Intent(Settings.ACTION_SECURITY_SETTINGS);
        }
        startSettingsIntent(ctx, intent, call);
    }

    @PluginMethod
    public void downloadAndInstallApk(PluginCall call) {
        String rawUrl = call.getString("url", "");
        String expectedSha256 = call.getString("expectedSha256", "");
        if (rawUrl == null || rawUrl.trim().isEmpty()) {
            call.reject("Missing APK URL");
            return;
        }

        Context ctx = getContext().getApplicationContext();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && !ctx.getPackageManager().canRequestPackageInstalls()) {
            JSObject ret = new JSObject();
            ret.put("ok", false);
            ret.put("needsInstallPermission", true);
            call.resolve(ret);
            return;
        }

        if (!UPDATE_IN_FLIGHT.compareAndSet(false, true)) {
            call.reject("Update download already in progress");
            return;
        }

        final String startUrl = rawUrl.trim();
        final String normExpectedSha = expectedSha256 != null ? expectedSha256.trim().toLowerCase() : "";

        UPDATE_EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            try {
                emitUpdateProgress("downloading", 0, 0, -1, "");

                // Follow redirects manually (supports http -> https redirects safely)
                String currentUrl = startUrl;
                int redirects = 0;
                while (redirects < 5) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15_000);
                    conn.setReadTimeout(30_000);
                    conn.setRequestProperty("Accept", "application/vnd.android.package-archive,application/octet-stream,*/*");
                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.trim().isEmpty()) {
                            throw new IllegalStateException("Empty redirect location");
                        }
                        currentUrl = new URL(url, loc).toString();
                        redirects++;
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new IllegalStateException("APK download failed with HTTP " + code);
                    }
                    break;
                }

                if (conn == null) {
                    throw new IllegalStateException("Unable to open APK connection");
                }

                long totalBytes = Build.VERSION.SDK_INT >= Build.VERSION_CODES.N
                    ? conn.getContentLengthLong()
                    : conn.getContentLength();

                File updateDir = new File(ctx.getCacheDir(), "updates");
                if (!updateDir.exists()) updateDir.mkdirs();
                File tmpFile = new File(updateDir, "MindSync-update.apk.part");
                File targetFile = new File(updateDir, "MindSync-update.apk");
                if (tmpFile.exists()) tmpFile.delete();

                MessageDigest digest = MessageDigest.getInstance("SHA-256");
                long downloaded = 0L;
                int lastReportedPct = -1;
                long lastEmitAt = 0L;

                try (InputStream is = conn.getInputStream();
                     FileOutputStream fos = new FileOutputStream(tmpFile)) {
                    byte[] buf = new byte[16 * 1024];
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        fos.write(buf, 0, n);
                        digest.update(buf, 0, n);
                        downloaded += n;

                        long now = System.currentTimeMillis();
                        int pct = totalBytes > 0 ? (int) Math.min(99, (downloaded * 100L) / totalBytes) : -1;
                        if ((pct >= 0 && pct - lastReportedPct >= 2) || (now - lastEmitAt >= 250L)) {
                            lastReportedPct = pct;
                            lastEmitAt = now;
                            emitUpdateProgress("downloading", pct, downloaded, totalBytes, "");
                        }
                    }
                    fos.flush();
                }

                if (downloaded < 100_000L) {
                    tmpFile.delete();
                    throw new IllegalStateException("Downloaded APK file is unexpectedly small (" + downloaded + " bytes)");
                }

                emitUpdateProgress("verifying", 100, downloaded, totalBytes > 0 ? totalBytes : downloaded, "");

                if (!normExpectedSha.isEmpty()) {
                    byte[] hashBytes = digest.digest();
                    StringBuilder hex = new StringBuilder();
                    for (byte b : hashBytes) {
                        hex.append(String.format("%02x", b));
                    }
                    if (!normExpectedSha.equals(hex.toString())) {
                        tmpFile.delete();
                        throw new IllegalStateException("APK integrity check (SHA-256) failed");
                    }
                }

                if (targetFile.exists()) targetFile.delete();
                if (!tmpFile.renameTo(targetFile)) {
                    throw new IllegalStateException("Failed to finalize downloaded APK");
                }

                // Mark flag so BootAlarmReceiver auto-relaunches MindSync immediately after MY_PACKAGE_REPLACED
                SharedPreferences prefs = ctx.getSharedPreferences(BootAlarmReceiver.UPDATE_PREFS, Context.MODE_PRIVATE);
                prefs.edit()
                    .putBoolean(BootAlarmReceiver.KEY_RELAUNCH_AFTER_UPDATE, true)
                    .putLong(BootAlarmReceiver.KEY_RELAUNCH_REQUESTED_AT, System.currentTimeMillis())
                    .apply();

                emitUpdateProgress("installing", 100, downloaded, totalBytes > 0 ? totalBytes : downloaded, "");

                Uri apkUri = FileProvider.getUriForFile(ctx, ctx.getPackageName() + ".fileprovider", targetFile);
                Intent installIntent = new Intent(Intent.ACTION_VIEW);
                installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
                installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(installIntent);

                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("downloadedBytes", downloaded);
                call.resolve(ret);
            } catch (Exception e) {
                emitUpdateProgress("error", 0, 0, -1, e.getMessage() != null ? e.getMessage() : "Update failed");
                call.reject("APK update failed: " + e.getMessage(), e);
            } finally {
                if (conn != null) conn.disconnect();
                UPDATE_IN_FLIGHT.set(false);
            }
        });
    }

    private void emitUpdateProgress(String stage, int percent, long downloadedBytes, long totalBytes, String error) {
        JSObject data = new JSObject();
        data.put("stage", stage);
        data.put("percent", percent);
        data.put("downloadedBytes", downloadedBytes);
        data.put("totalBytes", totalBytes);
        if (error != null && !error.isEmpty()) {
            data.put("error", error);
        }
        notifyListeners("nativeUpdateProgress", data, true);
    }

    private static String sanitizeFilename(String raw, String fallback) {
        String name = raw != null ? raw.trim() : "";
        if (name.isEmpty()) name = fallback;
        name = name.replaceAll("[\\\\/:*?\"<>|\\r\\n]", "_");
        if (name.length() > 140) {
            int dot = name.lastIndexOf('.');
            if (dot > 0 && name.length() - dot <= 12) {
                String ext = name.substring(dot);
                name = name.substring(0, 140 - ext.length()) + ext;
            } else {
                name = name.substring(0, 140);
            }
        }
        return name;
    }
}
