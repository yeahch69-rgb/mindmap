package com.myupdate.mind;

import android.app.ActivityManager;
import android.app.KeyguardManager;
import android.content.Context;
import android.os.Bundle;
import android.os.PowerManager;
import android.util.Log;

import androidx.annotation.NonNull;

import com.capacitorjs.plugins.pushnotifications.PushNotificationsPlugin;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONObject;

import java.util.List;
import java.util.Map;

/**
 * Custom high-priority FCM service for MindSync.
 * Intercepts data-only `todo_alarm` messages even when app is killed or screen is locked
 * to trigger TodoAlarmService (looping sound + vibration + FullScreenIntent lockscreen UI).
 * All general pushes and token refreshes continue forwarding to Capacitor's PushNotificationsPlugin.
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

        if (isTodoAlarm) {
            handleTodoAlarmMessage(remoteMessage, data);
            return;
        }

        // Standard general notifications -> forward to Capacitor PushNotifications plugin
        try {
            PushNotificationsPlugin.sendRemoteMessage(remoteMessage);
        } catch (Exception e) {
            Log.w(TAG, "Failed forwarding message to Capacitor", e);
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

        // If actively using the app while unlocked and this is a real todo alarm,
        // TodoAlarmModalHost handles it in-app with native audio (P0-3).
        // When backgrounded, killed, screen off/locked, OR in test mode -> launch full-screen morning alarm!
        if (!isTest && foregroundAndUnlocked) {
            Log.d(TAG, "App active & unlocked; letting TodoAlarmModalHost handle real todo alarm");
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
