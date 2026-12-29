package com.myupdate.mind;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Bundle;
import android.os.IBinder;
import android.os.PowerManager;
import android.util.Log;

import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;

/**
 * P0-1: Persistent foreground alarm service for Todo overdue nagging alarms.
 * Plays looping custom/preset sound + strong vibration, displays a high-priority
 * FullScreenIntent notification with Done / Snooze 10m / Mute quick actions,
 * and launches TodoAlarmActivity like a morning alarm over the lockscreen.
 */
public class TodoAlarmService extends Service {

    private static final String TAG = "MindSyncAlarmService";

    public static final String ACTION_START_ALARM = "com.myupdate.mind.ACTION_START_ALARM";
    public static final String ACTION_STOP_ALARM = "com.myupdate.mind.ACTION_STOP_ALARM";
    public static final String ACTION_ALARM_STOPPED_BROADCAST = "com.myupdate.mind.ALARM_STOPPED";

    public static final int ALARM_NOTIFICATION_ID = 77001;
    public static final int MISSED_ALARM_NOTIFICATION_ID = 77002;
    private static final long MAX_RING_DURATION_MS = 90_000L;

    public static final String EXTRA_ALARM_KEY = "alarmKey";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_BODY = "body";
    public static final String EXTRA_SPACE_NAME = "spaceName";
    public static final String EXTRA_SPACE_COLOR = "spaceColor";
    public static final String EXTRA_TODO_TITLE = "todoTitle";
    public static final String EXTRA_TODO_DESC = "todoDescription";
    public static final String EXTRA_DEADLINE = "deadlineDisplay";
    public static final String EXTRA_OVERDUE = "overdueLabel";
    public static final String EXTRA_URL = "url";
    public static final String EXTRA_ACTION_TOKEN = "todoActionToken";
    public static final String EXTRA_IS_TEST = "isTest";
    public static final String EXTRA_LANG = "lang";
    public static final String EXTRA_ALARM_JSON = "alarmJson";

    private PowerManager.WakeLock wakeLock;
    private Bundle currentExtras;

    public static void startAlarm(Context context, Bundle extras) {
        Intent svc = new Intent(context, TodoAlarmService.class);
        svc.setAction(ACTION_START_ALARM);
        if (extras != null) {
            svc.putExtras(extras);
        }
        try {
            ContextCompat.startForegroundService(context, svc);
        } catch (Exception e) {
            Log.w(TAG, "startForegroundService failed; falling back to direct alarm playback", e);
            try {
                AlarmAudioPlayer.startBackgroundAlarm(context, MAX_RING_DURATION_MS, null);
                Intent uiIntent = new Intent(context, TodoAlarmActivity.class);
                uiIntent.addFlags(
                    Intent.FLAG_ACTIVITY_NEW_TASK
                        | Intent.FLAG_ACTIVITY_CLEAR_TOP
                        | Intent.FLAG_ACTIVITY_SINGLE_TOP
                );
                if (extras != null) uiIntent.putExtras(extras);
                context.startActivity(uiIntent);
            } catch (Exception fallbackErr) {
                Log.w(TAG, "Direct alarm fallback also failed", fallbackErr);
            }
        }
    }

    public static void stopAlarm(Context context) {
        AlarmAudioPlayer.stopAll(context);
        Intent svc = new Intent(context, TodoAlarmService.class);
        svc.setAction(ACTION_STOP_ALARM);
        try {
            context.startService(svc);
        } catch (Exception e) {
            // Service may not be running; still notify any open TodoAlarmActivity & clear notif
            broadcastStopped(context);
            cancelActiveNotifications(context);
        }
    }

    public static void cancelActiveNotifications(Context context) {
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.cancel(ALARM_NOTIFICATION_ID);
                nm.cancel(MISSED_ALARM_NOTIFICATION_ID);
            }
        } catch (Exception ignored) {}
    }

    private static void broadcastStopped(Context context) {
        Intent stopped = new Intent(ACTION_ALARM_STOPPED_BROADCAST);
        stopped.setPackage(context.getPackageName());
        context.sendBroadcast(stopped);
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP_ALARM.equals(intent.getAction())) {
            stopAndCleanup(false);
            return START_NOT_STICKY;
        }

        MindSyncNativePlugin.ensureChannels(this);
        Bundle extras = intent.getExtras() != null ? new Bundle(intent.getExtras()) : new Bundle();
        currentExtras = extras;

        Notification notification = buildAlarmNotification(extras, true);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(
                ALARM_NOTIFICATION_ID,
                notification,
                ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
            );
        } else {
            startForeground(ALARM_NOTIFICATION_ID, notification);
        }

        acquireWakeLock();

        AlarmAudioPlayer.startBackgroundAlarm(this, MAX_RING_DURATION_MS, () -> {
            // Auto-stop after 90s: stop ringing audio & leave an actionable missed-alarm notification
            stopAndCleanup(true);
        });

        // Launch full-screen TodoAlarmActivity immediately when screen is locked/off or in test mode.
        // On Android 10+ when backgrounded, the notification's FullScreenIntent also triggers it cleanly.
        boolean isTest = "1".equals(extras.getString(EXTRA_IS_TEST, "0"));
        boolean screenLockedOrOff = isScreenLockedOrOff();
        if (isTest || screenLockedOrOff) {
            try {
                Intent uiIntent = buildFullScreenActivityIntent(extras);
                startActivity(uiIntent);
            } catch (Exception e) {
                Log.d(TAG, "Direct activity start deferred to FullScreenIntent: " + e.getMessage());
            }
        }

        return START_NOT_STICKY;
    }

    private boolean isScreenLockedOrOff() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) return true;
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isKeyguardLocked()) return true;
        } catch (Exception ignored) {}
        return false;
    }

    private Intent buildFullScreenActivityIntent(Bundle extras) {
        Intent i = new Intent(this, TodoAlarmActivity.class);
        i.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_NO_USER_ACTION
        );
        if (extras != null) {
            i.putExtras(extras);
        }
        return i;
    }

    private Notification buildAlarmNotification(Bundle extras, boolean isActivelyRinging) {
        String lang = extras.getString(EXTRA_LANG, "ko");
        String title = extras.getString(EXTRA_TITLE, "🔔 MindSync");
        String body = extras.getString(EXTRA_BODY, extras.getString(EXTRA_TODO_TITLE, ""));
        String actionToken = extras.getString(EXTRA_ACTION_TOKEN, "");
        boolean isTest = "1".equals(extras.getString(EXTRA_IS_TEST, "0"));
        boolean hasToken = !isTest && actionToken != null && !actionToken.trim().isEmpty();

        int piFlags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;

        Intent fullScreenIntent = buildFullScreenActivityIntent(extras);
        PendingIntent fullScreenPi = PendingIntent.getActivity(this, 77100, fullScreenIntent, piFlags);

        String channelId = isActivelyRinging
            ? MindSyncNativePlugin.CHANNEL_TODO_ALARM_RINGING
            : MindSyncNativePlugin.CHANNEL_TODO_ALARM_RINGING;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, channelId)
            .setSmallIcon(R.drawable.ic_stat_mindsync)
            .setContentTitle(title)
            .setContentText(body)
            .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(isActivelyRinging)
            .setAutoCancel(!isActivelyRinging)
            .setContentIntent(fullScreenPi);

        if (isActivelyRinging) {
            builder.setFullScreenIntent(fullScreenPi, true);
        }

        if (hasToken) {
            String labelDone = "ja".equals(lang) ? "✅ 完了" : "en".equals(lang) ? "✅ Done" : "✅ 완료";
            String labelSnooze = "ja".equals(lang) ? "⏰ 10分延期" : "en".equals(lang) ? "⏰ Snooze 10m" : "⏰ 10분 미루기";
            String labelMute = "ja".equals(lang) ? "🔇 消音" : "en".equals(lang) ? "🔇 Mute" : "🔇 소리 끄기";

            PendingIntent donePi = buildActionPendingIntent(TodoAlarmActionReceiver.ACTION_COMPLETE, extras, 77101);
            PendingIntent snoozePi = buildActionPendingIntent(TodoAlarmActionReceiver.ACTION_SNOOZE_10M, extras, 77102);
            builder.addAction(0, labelDone, donePi);
            builder.addAction(0, labelSnooze, snoozePi);
            if (isActivelyRinging) {
                PendingIntent mutePi = buildActionPendingIntent(TodoAlarmActionReceiver.ACTION_DISMISS, extras, 77103);
                builder.addAction(0, labelMute, mutePi);
            }
        } else if (isActivelyRinging) {
            String labelDismiss = "ja".equals(lang) ? "🔇 アラーム停止" : "en".equals(lang) ? "🔇 Stop Alarm" : "🔇 알람 끄기";
            PendingIntent mutePi = buildActionPendingIntent(TodoAlarmActionReceiver.ACTION_DISMISS, extras, 77103);
            builder.addAction(0, labelDismiss, mutePi);
        }

        return builder.build();
    }

    private PendingIntent buildActionPendingIntent(String action, Bundle extras, int reqCode) {
        Intent i = new Intent(this, TodoAlarmActionReceiver.class);
        i.setAction(action);
        if (extras != null) {
            i.putExtras(extras);
        }
        return PendingIntent.getBroadcast(
            this,
            reqCode,
            i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    @SuppressWarnings("deprecation")
    private void acquireWakeLock() {
        releaseWakeLock();
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null) {
                wakeLock = pm.newWakeLock(
                    PowerManager.PARTIAL_WAKE_LOCK,
                    "MindSync:TodoAlarmWakeLock"
                );
                wakeLock.acquire(MAX_RING_DURATION_MS + 10_000L);
            }
        } catch (Exception e) {
            Log.w(TAG, "WakeLock acquire failed", e);
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null) {
            try {
                if (wakeLock.isHeld()) wakeLock.release();
            } catch (Exception ignored) {}
            wakeLock = null;
        }
    }

    private void stopAndCleanup(boolean postMissedNotification) {
        AlarmAudioPlayer.stopAll(this);
        releaseWakeLock();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
            stopForeground(STOP_FOREGROUND_REMOVE);
        } else {
            stopForeground(true);
        }

        if (postMissedNotification && currentExtras != null && !"1".equals(currentExtras.getString(EXTRA_IS_TEST, "0"))) {
            try {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.notify(MISSED_ALARM_NOTIFICATION_ID, buildAlarmNotification(currentExtras, false));
                }
            } catch (Exception ignored) {}
        } else {
            cancelActiveNotifications(this);
        }

        broadcastStopped(this);
        stopSelf();
    }

    @Override
    public void onDestroy() {
        AlarmAudioPlayer.stopAll(this);
        releaseWakeLock();
        super.onDestroy();
    }
}
