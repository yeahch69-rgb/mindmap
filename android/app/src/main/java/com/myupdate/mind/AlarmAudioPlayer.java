package com.myupdate.mind;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.ContentResolver;
import android.content.Context;
import android.content.SharedPreferences;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaPlayer;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.os.VibratorManager;
import android.util.Log;

/**
 * Shared native audio + vibration engine for:
 *  - P0-1: Background looping morning-alarm playback in TodoAlarmService
 *  - P0-3: Foreground in-app alarm & sound preview bypassing WebView autoplay policies
 */
public final class AlarmAudioPlayer {

    private static final String TAG = "MindSyncAlarmAudio";
    private static final String PREFS_NAME = "mindsync_alarm_prefs";
    private static final String KEY_PRESET = "alarm_preset";
    private static final String KEY_VOLUME = "alarm_volume";

    private static final Object LOCK = new Object();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    private static MediaPlayer mediaPlayer;
    private static Vibrator activeVibrator;
    private static AudioManager activeAudioManager;
    private static AudioFocusRequest audioFocusRequest;
    private static Runnable pendingAutoStop;
    private static boolean playing = false;

    private AlarmAudioPlayer() {}

    public static void saveSoundPrefs(Context context, String preset, float volume) {
        if (context == null) return;
        String safePreset = normalizePreset(preset);
        float safeVolume = clampVolume(volume);
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_PRESET, safePreset)
            .putFloat(KEY_VOLUME, safeVolume)
            .apply();
    }

    public static String getSavedPreset(Context context) {
        if (context == null) return "chime";
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return normalizePreset(prefs.getString(KEY_PRESET, "chime"));
    }

    public static float getSavedVolume(Context context) {
        if (context == null) return 0.85f;
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        return clampVolume(prefs.getFloat(KEY_VOLUME, 0.85f));
    }

    public static String normalizePreset(String raw) {
        if (raw == null) return "chime";
        switch (raw.trim().toLowerCase()) {
            case "classic":
                return "classic";
            case "digital":
                return "digital";
            case "marimba":
                return "marimba";
            case "urgent":
                return "urgent";
            case "chime":
            default:
                return "chime";
        }
    }

    public static float clampVolume(float v) {
        if (Float.isNaN(v) || Float.isInfinite(v)) return 0.85f;
        return Math.max(0.1f, Math.min(1.0f, v));
    }

    private static int getRawResForPreset(String preset) {
        switch (normalizePreset(preset)) {
            case "classic":
                return R.raw.alarm_classic;
            case "digital":
                return R.raw.alarm_digital;
            case "marimba":
                return R.raw.alarm_marimba;
            case "urgent":
                return R.raw.alarm_urgent;
            case "chime":
            default:
                return R.raw.alarm_chime;
        }
    }

    private static Uri buildRawUri(Context context, int rawResId) {
        return Uri.parse(
            ContentResolver.SCHEME_ANDROID_RESOURCE + "://" + context.getPackageName() + "/" + rawResId
        );
    }

    /**
     * Resolves background alarm sound URI:
     * 1. If the user picked a custom ringtone/MP3 on Android channel `mindsync_todo_alarm`, use it!
     * 2. Otherwise use the user's selected MindSync alarm preset WAV.
     */
    private static Uri resolveBackgroundAlarmUri(Context context) {
        String defaultChannelUriStr = ContentResolver.SCHEME_ANDROID_RESOURCE + "://"
            + context.getPackageName() + "/raw/todo_alarm_chime";
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = context.getSystemService(NotificationManager.class);
                if (nm != null) {
                    NotificationChannel ch = nm.getNotificationChannel(MindSyncNativePlugin.CHANNEL_TODO_ALARM);
                    if (ch != null && ch.getSound() != null) {
                        Uri chSound = ch.getSound();
                        String s = chSound.toString();
                        if (!s.isEmpty() && !s.equals(defaultChannelUriStr)) {
                            return chSound;
                        }
                    }
                }
            } catch (Exception e) {
                Log.w(TAG, "Unable to inspect channel sound URI", e);
            }
        }
        return buildRawUri(context, getRawResForPreset(getSavedPreset(context)));
    }

    public static void startBackgroundAlarm(Context context, long maxDurationMs, Runnable onAutoStop) {
        Context appCtx = context.getApplicationContext();
        Uri soundUri = resolveBackgroundAlarmUri(appCtx);
        float volume = getSavedVolume(appCtx);
        startPlayback(appCtx, soundUri, volume, true, true, maxDurationMs, onAutoStop);
    }

    public static void startForegroundAlarm(Context context, String preset, float volume, long maxDurationMs) {
        Context appCtx = context.getApplicationContext();
        String p = (preset != null && !preset.isEmpty()) ? normalizePreset(preset) : getSavedPreset(appCtx);
        float v = volume > 0f ? clampVolume(volume) : getSavedVolume(appCtx);
        Uri soundUri = buildRawUri(appCtx, getRawResForPreset(p));
        startPlayback(appCtx, soundUri, v, true, true, maxDurationMs > 0 ? maxDurationMs : 60_000L, null);
    }

    public static void previewPreset(Context context, String preset, float volume) {
        Context appCtx = context.getApplicationContext();
        String p = (preset != null && !preset.isEmpty()) ? normalizePreset(preset) : getSavedPreset(appCtx);
        float v = volume > 0f ? clampVolume(volume) : getSavedVolume(appCtx);
        Uri soundUri = buildRawUri(appCtx, getRawResForPreset(p));
        startPlayback(appCtx, soundUri, v, false, false, 4_000L, null);
    }

    private static void startPlayback(
        Context appCtx,
        Uri primaryUri,
        float volume,
        boolean looping,
        boolean withVibration,
        long maxDurationMs,
        Runnable onAutoStop
    ) {
        synchronized (LOCK) {
            stopInternal();

            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_ALARM)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

            requestAudioFocus(appCtx, attrs);

            MediaPlayer mp = tryCreateMediaPlayer(appCtx, primaryUri, attrs, volume, looping);
            if (mp == null) {
                // Fallback 1: bundled preset WAV
                Uri fallbackRaw = buildRawUri(appCtx, getRawResForPreset(getSavedPreset(appCtx)));
                mp = tryCreateMediaPlayer(appCtx, fallbackRaw, attrs, volume, looping);
            }
            if (mp == null) {
                // Fallback 2: system default alarm sound
                Uri sysAlarm = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                if (sysAlarm != null) {
                    mp = tryCreateMediaPlayer(appCtx, sysAlarm, attrs, volume, looping);
                }
            }

            if (mp != null) {
                mediaPlayer = mp;
                playing = true;
                if (!looping) {
                    mp.setOnCompletionListener(player -> stopAll(appCtx));
                }
                try {
                    mp.start();
                } catch (Exception e) {
                    Log.w(TAG, "MediaPlayer start failed", e);
                    stopInternal();
                }
            }

            if (withVibration) {
                startVibration(appCtx, attrs, looping);
            }

            if (maxDurationMs > 0) {
                Runnable autoStopTask = () -> {
                    synchronized (LOCK) {
                        stopInternal();
                    }
                    if (onAutoStop != null) {
                        try {
                            onAutoStop.run();
                        } catch (Exception ignored) {}
                    }
                };
                pendingAutoStop = autoStopTask;
                MAIN_HANDLER.postDelayed(autoStopTask, maxDurationMs);
            }
        }
    }

    private static MediaPlayer tryCreateMediaPlayer(
        Context ctx,
        Uri uri,
        AudioAttributes attrs,
        float volume,
        boolean looping
    ) {
        MediaPlayer mp = null;
        try {
            mp = new MediaPlayer();
            mp.setAudioAttributes(attrs);
            mp.setDataSource(ctx, uri);
            mp.setLooping(looping);
            mp.setVolume(volume, volume);
            mp.prepare();
            return mp;
        } catch (Exception e) {
            Log.w(TAG, "Failed to prepare MediaPlayer for URI: " + uri, e);
            if (mp != null) {
                try {
                    mp.release();
                } catch (Exception ignored) {}
            }
            return null;
        }
    }

    @SuppressWarnings("deprecation")
    private static void startVibration(Context ctx, AudioAttributes attrs, boolean repeat) {
        try {
            Vibrator vibrator = null;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                VibratorManager vm = (VibratorManager) ctx.getSystemService(Context.VIBRATOR_MANAGER_SERVICE);
                if (vm != null) {
                    vibrator = vm.getDefaultVibrator();
                }
            } else {
                vibrator = (Vibrator) ctx.getSystemService(Context.VIBRATOR_SERVICE);
            }
            if (vibrator == null || !vibrator.hasVibrator()) return;
            activeVibrator = vibrator;

            long[] pattern = new long[]{0, 350, 160, 350, 160, 520, 580};
            int repeatIdx = repeat ? 0 : -1;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = VibrationEffect.createWaveform(pattern, repeatIdx);
                vibrator.vibrate(effect, attrs);
            } else {
                vibrator.vibrate(pattern, repeatIdx);
            }
        } catch (Exception e) {
            Log.w(TAG, "Vibration start failed", e);
        }
    }

    @SuppressWarnings("deprecation")
    private static void requestAudioFocus(Context ctx, AudioAttributes attrs) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            activeAudioManager = am;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .setOnAudioFocusChangeListener(focusChange -> {})
                    .build();
                am.requestAudioFocus(audioFocusRequest);
            } else {
                am.requestAudioFocus(null, AudioManager.STREAM_ALARM, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
            }
        } catch (Exception ignored) {}
    }

    @SuppressWarnings("deprecation")
    private static void abandonAudioFocus() {
        try {
            if (activeAudioManager != null) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && audioFocusRequest != null) {
                    activeAudioManager.abandonAudioFocusRequest(audioFocusRequest);
                } else {
                    activeAudioManager.abandonAudioFocus(null);
                }
            }
        } catch (Exception ignored) {}
        audioFocusRequest = null;
        activeAudioManager = null;
    }

    public static void stopAll(Context context) {
        synchronized (LOCK) {
            stopInternal();
        }
    }

    public static boolean isPlaying() {
        synchronized (LOCK) {
            return playing;
        }
    }

    private static void stopInternal() {
        playing = false;
        if (pendingAutoStop != null) {
            MAIN_HANDLER.removeCallbacks(pendingAutoStop);
            pendingAutoStop = null;
        }
        if (mediaPlayer != null) {
            try {
                if (mediaPlayer.isPlaying()) {
                    mediaPlayer.stop();
                }
            } catch (Exception ignored) {}
            try {
                mediaPlayer.release();
            } catch (Exception ignored) {}
            mediaPlayer = null;
        }
        if (activeVibrator != null) {
            try {
                activeVibrator.cancel();
            } catch (Exception ignored) {}
            activeVibrator = null;
        }
        abandonAudioFocus();
    }
}
