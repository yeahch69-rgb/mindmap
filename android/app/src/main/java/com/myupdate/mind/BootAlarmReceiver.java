package com.myupdate.mind;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.util.Log;

import androidx.core.app.NotificationCompat;

import java.io.File;

/**
 * Restores persisted AlarmManager local alarms after device reboot, app update,
 * clock/timezone change, or exact-alarm permission grant.
 * Also relaunches MindSync automatically after an in-app APK self-update completes.
 */
public class BootAlarmReceiver extends BroadcastReceiver {

    private static final String TAG = "MindSyncBootAlarm";
    public static final String UPDATE_PREFS = "mindsync_update_prefs";
    public static final String KEY_RELAUNCH_AFTER_UPDATE = "relaunch_after_update";
    public static final String KEY_RELAUNCH_REQUESTED_AT = "relaunch_requested_at";
    public static final int UPDATE_COMPLETE_NOTIF_ID = 77009;
    private static final long RELAUNCH_WINDOW_MS = 10L * 60L * 1000L; // 10 minutes

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String act = intent.getAction();
        if (Intent.ACTION_BOOT_COMPLETED.equals(act)
            || Intent.ACTION_LOCKED_BOOT_COMPLETED.equals(act)
            || Intent.ACTION_MY_PACKAGE_REPLACED.equals(act)
            || Intent.ACTION_TIME_CHANGED.equals(act)
            || Intent.ACTION_TIMEZONE_CHANGED.equals(act)
            || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(act)) {
            Log.d(TAG, "Restoring local alarms on system event: " + act);
            LocalAlarmScheduler.restoreAllFromStorage(context);
        }

        if (Intent.ACTION_MY_PACKAGE_REPLACED.equals(act)) {
            handlePostUpdateRelaunch(context);
        }
    }

    private void handlePostUpdateRelaunch(Context context) {
        Context appCtx = context.getApplicationContext();

        // Clean up cached update APK file
        try {
            File updateApk = new File(new File(appCtx.getCacheDir(), "updates"), "MindSync-update.apk");
            if (updateApk.exists()) {
                //noinspection ResultOfMethodCallIgnored
                updateApk.delete();
            }
        } catch (Exception ignored) {}

        SharedPreferences prefs = appCtx.getSharedPreferences(UPDATE_PREFS, Context.MODE_PRIVATE);
        boolean shouldRelaunch = prefs.getBoolean(KEY_RELAUNCH_AFTER_UPDATE, false);
        long requestedAt = prefs.getLong(KEY_RELAUNCH_REQUESTED_AT, 0L);
        prefs.edit()
            .putBoolean(KEY_RELAUNCH_AFTER_UPDATE, false)
            .putLong(KEY_RELAUNCH_REQUESTED_AT, 0L)
            .apply();

        if (!shouldRelaunch || (System.currentTimeMillis() - requestedAt) > RELAUNCH_WINDOW_MS) {
            return;
        }

        Intent launch = new Intent(appCtx, MainActivity.class);
        launch.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_RESET_TASK_IF_NEEDED
        );

        // Post a 1-tap fallback notification (canceled automatically as soon as MainActivity starts)
        try {
            MindSyncNativePlugin.ensureChannels(appCtx);
            PendingIntent pi = PendingIntent.getActivity(
                appCtx,
                UPDATE_COMPLETE_NOTIF_ID,
                launch,
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
            );
            NotificationCompat.Builder builder = new NotificationCompat.Builder(
                appCtx,
                MindSyncNativePlugin.CHANNEL_GENERAL
            )
                .setSmallIcon(R.drawable.ic_stat_mindsync)
                .setContentTitle("MindSync 업데이트 완료")
                .setContentText("새 버전 설치가 완료되었습니다. 탭하여 바로 실행하세요.")
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pi);
            NotificationManager nm = (NotificationManager) appCtx.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null) {
                nm.notify(UPDATE_COMPLETE_NOTIF_ID, builder.build());
            }
        } catch (Exception ignored) {}

        // Attempt direct relaunch immediately
        try {
            appCtx.startActivity(launch);
        } catch (Exception e) {
            Log.d(TAG, "Direct post-update launch deferred to notification tap: " + e.getMessage());
        }
    }
}
