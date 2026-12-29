package com.myupdate.mind;

import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.PowerManager;
import android.util.Log;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;

import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.util.List;
import java.util.Map;

/**
 * Custom high-priority FCM service for MindSync.
 * Receives data-only messages for all notification categories:
 *  - `todo_alarm`: triggers TodoAlarmService (looping sound + vibration + FullScreenIntent lockscreen UI)
 *  - general categories: posts high-priority banner on CHANNEL_SILENT_ALERT and triggers
 *    AlarmAudioPlayer.playOneShotAlert() with per-category sound preset, volume, and vibration strength.
 */
public class MindSyncMessagingService extends FirebaseMessagingService {

    private static final String TAG = "MindSyncFcmService";

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        try {
            PushNotificationsPlugin.onNewToken(token);
        } catch (Exception e) {
            Log.w(TAG, "Failed forwarding FCM token to Capacitor", e);
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);

        Map<String, String> data = remoteMessage.getData();
        String type = data.get("type");
        String channelId = data.get("channelId");
        boolean isTodoAlarm = "todo_alarm".equals(type) || MindSyncNativePlugin.CHANNEL_TODO_ALARM.equals(channelId);
        String category = safeGet(data, "category", isTodoAlarm ? "todo_alarm" : "calendar_activity");
        boolean isTest = "1".equals(data.get("isTest"));

        AlarmAudioPlayer.CategoryPref pref = AlarmAudioPlayer.getCategoryPref(this, category);
        if (!isTest && !pref.enabled) {
            Log.d(TAG, "Dropping FCM notification because category is disabled locally: " + category);
            return;
        }

        if (isTodoAlarm) {
            handleTodoAlarmMessage(remoteMessage, data);
            return;
        }

        handleGeneralCategoryMessage(remoteMessage, data, category, isTest);
    }

    private void handleGeneralCategoryMessage(
        RemoteMessage remoteMessage,
        Map<String, String> data,
        String category,
        boolean isTest
    ) {
        String title = safeGet(data, "title", "");
        String body = safeGet(data, "body", "");
        if (title.isEmpty() && remoteMessage.getNotification() != null && remoteMessage.getNotification().getTitle() != null) {
            title = remoteMessage.getNotification().getTitle();
        }
        if (body.isEmpty() && remoteMessage.getNotification() != null && remoteMessage.getNotification().getBody() != null) {
            body = remoteMessage.getNotification().getBody();
        }
        if (title.isEmpty()) {
            title = "MindSync";
        }

        String targetUrl = safeGet(data, "url", "/");
        String tag = safeGet(data, "tag", "mindsync-" + category + "-" + System.currentTimeMillis());

        MindSyncNativePlugin.ensureChannels(this);

        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        openIntent.putExtra(MainActivity.EXTRA_TARGET_URL, targetUrl);

        int notifId = LocalAlarmScheduler.requestCodeForId(tag);
        PendingIntent pi = PendingIntent.getActivity(
            this,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            this,
            MindSyncNativePlugin.CHANNEL_SILENT_ALERT
        )
            .setSmallIcon(R.drawable.ic_stat_mindsync)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pi);

        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(notifId, builder.build());
        }

        // Play per-category sound preset + volume + vibration ON/OFF & strength.
        // For explicit manual tests (isTest == true), play even if device is in vibrate mode
        // so the user immediately hears/feels their configured sound & vibration.
        AlarmAudioPlayer.playOneShotAlert(this, category, null, -1f, null, null, isTest);

        // Notify active WebView listeners if app is alive
        try {
            PushNotificationsPlugin.sendRemoteMessage(remoteMessage);
        } catch (Exception e) {
            Log.w(TAG, "Failed forwarding general message to Capacitor", e);
        }
    }

    private void handleTodoAlarmMessage(RemoteMessage remoteMessage, Map<String, String> data) {
        String alarmKey = data.get("alarmKey");
        if (alarmKey == null || alarmKey.isEmpty()) {
            alarmKey = data.get("tag");
        }
        boolean isTest = "1".equals(data.get("isTest"));

        if (!isTest && alarmKey != null && !alarmKey.isEmpty()) {
            if (LocalAlarmScheduler.wasRecentlyFired(this, alarmKey)) {
                Log.d(TAG, "Skipping duplicate FCM todo alarm (already fired locally): " + alarmKey);
                return;
            }
            LocalAlarmScheduler.markFired(this, alarmKey);
        }

        boolean foregroundAndUnlocked = isAppInForegroundAndUnlocked();

        // Always notify active WebView so in-app state refreshes
        try {
            PushNotificationsPlugin.sendRemoteMessage(remoteMessage);
        } catch (Exception ignored) {}

        // When actively using the app while unlocked and this is a real todo alarm,
        // let the silent in-app TodoAlarmModalHost show the overdue list without ringing again.
        // When backgrounded, killed, screen off/locked, OR in test mode -> launch full-screen morning alarm!
        if (!isTest && foregroundAndUnlocked) {
            Log.d(TAG, "App active & unlocked; letting TodoAlarmModalHost handle real todo alarm silently");
            return;
        }

        Bundle extras = new Bundle();
        extras.putString(TodoAlarmService.EXTRA_ALARM_KEY, alarmKey != null ? alarmKey : "");
        extras.putString(TodoAlarmService.EXTRA_TITLE, safeGet(data, "title", "🔔 MindSync"));
        extras.putString(TodoAlarmService.EXTRA_BODY, safeGet(data, "body", ""));
        extras.putString(TodoAlarmService.EXTRA_SPACE_NAME, safeGet(data, "spaceName", "MindSync"));
        extras.putString(TodoAlarmService.EXTRA_SPACE_COLOR, safeGet(data, "spaceColor", "#1B4D3E"));
        extras.putString(TodoAlarmService.EXTRA_TODO_TITLE, safeGet(data, "todoTitle", safeGet(data, "body", "")));
        extras.putString(TodoAlarmService.EXTRA_TODO_DESC, safeGet(data, "todoDescription", ""));
        extras.putString(TodoAlarmService.EXTRA_DEADLINE, safeGet(data, "deadlineDisplay", ""));
        extras.putString(TodoAlarmService.EXTRA_OVERDUE, safeGet(data, "overdueLabel", ""));
        extras.putString(TodoAlarmService.EXTRA_URL, safeGet(data, "url", "/?tab=calendar"));
        extras.putString(TodoAlarmService.EXTRA_ACTION_TOKEN, safeGet(data, "todoActionToken", ""));
        extras.putString(TodoAlarmService.EXTRA_IS_TEST, isTest ? "1" : "0");
        extras.putString(TodoAlarmService.EXTRA_LANG, safeGet(data, "lang", "ko"));

        // Attach serialized alarm JSON so snoozing from lockscreen can reschedule local AlarmManager too
        try {
            JSONObject obj = new JSONObject();
            obj.put("id", alarmKey != null ? alarmKey : "");
            obj.put("alarmKey", alarmKey != null ? alarmKey : "");
            obj.put("kind", "todo_alarm");
            obj.put("nagIntervalMinutes", parseIntSafe(data.get("nagIntervalMinutes"), 0));
            obj.put("ignoreQuietHours", "1".equals(data.get("ignoreQuietHours")));
            obj.put("title", safeGet(data, "title", "🔔 MindSync"));
            obj.put("body", safeGet(data, "body", ""));
            obj.put("spaceName", safeGet(data, "spaceName", "MindSync"));
            obj.put("spaceColor", safeGet(data, "spaceColor", "#1B4D3E"));
            obj.put("todoTitle", safeGet(data, "todoTitle", ""));
            obj.put("todoDescription", safeGet(data, "todoDescription", ""));
            obj.put("deadlineDisplay", safeGet(data, "deadlineDisplay", ""));
            obj.put("overdueLabel", safeGet(data, "overdueLabel", ""));
            obj.put("url", safeGet(data, "url", "/?tab=calendar"));
            obj.put("todoActionToken", safeGet(data, "todoActionToken", ""));
            obj.put("lang", safeGet(data, "lang", "ko"));
            extras.putString(TodoAlarmService.EXTRA_ALARM_JSON, obj.toString());
        } catch (Exception ignored) {}

        TodoAlarmService.startAlarm(this, extras);
    }

    private boolean isAppInForegroundAndUnlocked() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) return false;
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isKeyguardLocked()) return false;

            ActivityManager am = (ActivityManager) getSystemService(Context.ACTIVITY_SERVICE);
            if (am == null) return false;
            List<ActivityManager.RunningAppProcessInfo> procs = am.getRunningAppProcesses();
            if (procs == null) return false;
            String pkg = getPackageName();
            for (ActivityManager.RunningAppProcessInfo p : procs) {
                if (pkg.equals(p.processName)
                    && p.importance == ActivityManager.RunningAppProcessInfo.IMPORTANCE_FOREGROUND) {
                    return true;
                }
            }
        } catch (Exception ignored) {}
        return false;
    }

    private static String safeGet(Map<String, String> map, String key, String def) {
        String val = map.get(key);
        return (val != null && !val.isEmpty()) ? val : def;
    }

    private static int parseIntSafe(String raw, int def) {
        if (raw == null || raw.isEmpty()) return def;
        try {
            return Integer.parseInt(raw.trim());
        } catch (Exception e) {
            return def;
        }
    }
}
