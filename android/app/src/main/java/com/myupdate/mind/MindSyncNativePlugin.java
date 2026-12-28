package com.myupdate.mind;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.media.AudioAttributes;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.firebase.messaging.FirebaseMessaging;

@CapacitorPlugin(name = "MindSyncNative")
public class MindSyncNativePlugin extends Plugin {

    public static final String CHANNEL_GENERAL = "mindsync_general";
    public static final String CHANNEL_TODO_ALARM = "mindsync_todo_alarm";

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

        // 2. Todo Overdue Alarm Channel (Max attention, strong vibration, custom chime)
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
        boolean enabled = NotificationManagerCompat.from(ctx).areNotificationsEnabled();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            boolean perm = ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                == PackageManager.PERMISSION_GRANTED;
            enabled = enabled && perm;
        }
        JSObject ret = new JSObject();
        ret.put("granted", enabled);
        call.resolve(ret);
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
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        try {
            ctx.startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Exception e) {
            call.reject("Unable to open channel settings", e);
        }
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
                call.reject("Unable to open battery settings", ex);
            }
        }
    }
}
