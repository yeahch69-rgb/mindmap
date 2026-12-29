package com.myupdate.mind;

import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import org.json.JSONObject;

/**
 * P0-2: Receives exact local AlarmManager broadcasts even if the app was swiped away,
 * device is in Doze mode, or Render server is asleep/offline.
 */
public class LocalAlarmReceiver extends BroadcastReceiver {

    private static final String TAG = "MindSyncLocalReceiver";
    public static final String ACTION_FIRE_LOCAL_ALARM = "com.myupdate.mind.ACTION_FIRE_LOCAL_ALARM";
    public static final String EXTRA_ALARM_ID = "alarm_id";
    public static final String EXTRA_ALARM_JSON = "alarm_json";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || !ACTION_FIRE_LOCAL_ALARM.equals(intent.getAction())) return;

        String rawJson = intent.getStringExtra(EXTRA_ALARM_JSON);
        if (rawJson == null || rawJson.trim().isEmpty()) return;

        try {
            JSONObject obj = new JSONObject(rawJson);
            String alarmKey = obj.optString("alarmKey", obj.optString("id", ""));
            String kind = obj.optString("kind", "todo_alarm");
            String category = obj.optString(
                "category",
                "todo_alarm".equals(kind) ? "todo_alarm" : "calendar_reminder"
            );

            if (!AlarmAudioPlayer.getCategoryPref(context, category).enabled) {
                Log.d(TAG, "Skipping local alarm because category is disabled: " + category);
                return;
            }

            if (!alarmKey.isEmpty() && LocalAlarmScheduler.wasRecentlyFired(context, alarmKey)) {
                Log.d(TAG, "Skipping local alarm (already fired via FCM): " + alarmKey);
                return;
            }
            if (!alarmKey.isEmpty()) {
                LocalAlarmScheduler.markFired(context, alarmKey);
            }

            if ("todo_alarm".equals(kind)) {
                Bundle extras = new Bundle();
                extras.putString(TodoAlarmService.EXTRA_ALARM_KEY, alarmKey);
                extras.putString(TodoAlarmService.EXTRA_TITLE, obj.optString("title", "🔔 MindSync"));
                extras.putString(TodoAlarmService.EXTRA_BODY, obj.optString("body", ""));
                extras.putString(TodoAlarmService.EXTRA_SPACE_NAME, obj.optString("spaceName", "MindSync"));
                extras.putString(TodoAlarmService.EXTRA_SPACE_COLOR, obj.optString("spaceColor", "#1B4D3E"));
                extras.putString(TodoAlarmService.EXTRA_TODO_TITLE, obj.optString("todoTitle", obj.optString("body", "")));
                extras.putString(TodoAlarmService.EXTRA_TODO_DESC, obj.optString("todoDescription", ""));
                extras.putString(TodoAlarmService.EXTRA_DEADLINE, obj.optString("deadlineDisplay", ""));
                extras.putString(TodoAlarmService.EXTRA_OVERDUE, obj.optString("overdueLabel", ""));
                extras.putString(TodoAlarmService.EXTRA_URL, obj.optString("url", "/?tab=calendar"));
                extras.putString(TodoAlarmService.EXTRA_ACTION_TOKEN, obj.optString("todoActionToken", ""));
                extras.putString(TodoAlarmService.EXTRA_IS_TEST, "0");
                extras.putString(TodoAlarmService.EXTRA_LANG, obj.optString("lang", "ko"));
                extras.putString(TodoAlarmService.EXTRA_ALARM_JSON, rawJson);

                TodoAlarmService.startAlarm(context, extras);

                // Schedule next local nag fallback (now + nagIntervalMinutes) in case server remains asleep/offline
                LocalAlarmScheduler.scheduleNextLocalNagFallback(context, obj);
            } else {
                // Calendar event reminder -> show silent banner + play per-category custom alert
                showLocalEventReminderNotification(context, obj, alarmKey, category);
                LocalAlarmScheduler.cancelAlarmByKey(context, alarmKey);
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed handling local alarm broadcast", e);
        }
    }

    private void showLocalEventReminderNotification(
        Context context,
        JSONObject obj,
        String alarmKey,
        String category
    ) {
        MindSyncNativePlugin.ensureChannels(context);
        String title = obj.optString("title", "📅 MindSync");
        String body = obj.optString("body", "");
        String targetUrl = obj.optString("url", "/?tab=calendar");

        Intent openIntent = new Intent(context, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        openIntent.putExtra(MainActivity.EXTRA_TARGET_URL, targetUrl);

        int notifId = LocalAlarmScheduler.requestCodeForId(alarmKey);
        PendingIntent pi = PendingIntent.getActivity(
            context,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(
            context,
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

        NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) {
            nm.notify(notifId, builder.build());
        }

        AlarmAudioPlayer.playOneShotAlert(context, category, null, -1f, null, null, false);
    }
}
