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

import org.json.JSONObject;

/**
 * Shared native audio + vibration engine for MindSync:
 *  - Per-category sound preset (6 built-in WAVs + OS custom MP3 + silent)
 *  - Per-category volume (0.1 .. 1.0)
 *  - Per-category vibration ON/OFF & amplitude/pattern strength (weak / medium / strong)
 *  - Background looping morning-alarm playback in TodoAlarmService
 *  - One-shot custom alert playback for all general FCM & local notifications
 */
public final class AlarmAudioPlayer {

    private static final String TAG = "MindSyncAlarmAudio";
    private static final String PREFS_NAME = "mindsync_alarm_prefs";
    private static final String KEY_PRESET = "alarm_preset";
    private static final String KEY_VOLUME = "alarm_volume";
    private static final String KEY_NOTIFICATION_PREFS_JSON = "notification_prefs_json";
    /**
     * Scales the 10%..100% user volume slider so 100% matches the previous 80% todo_alarm loudness
     * and the 10% minimum scales proportionally down to 0.08.
     */
    private static final float MASTER_VOLUME_SCALE = 0.80f;
    private static final float DEFAULT_VOLUME = 0.20f;

    public static final class CategoryPref {
        public final boolean enabled;
        public final String soundPreset;
        public final float volume;
        public final boolean vibrate;
        public final String vibrationStrength;

        public CategoryPref(
            boolean enabled,
            String soundPreset,
            float volume,
            boolean vibrate,
            String vibrationStrength
        ) {
            this.enabled = enabled;
            this.soundPreset = soundPreset;
            this.volume = volume;
            this.vibrate = vibrate;
            this.vibrationStrength = vibrationStrength;
        }
    }

    private static final Object LOCK = new Object();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    private static MediaPlayer mediaPlayer;
    private static Vibrator activeVibrator;
    private static AudioManager activeAudioManager;
    private static AudioFocusRequest audioFocusRequest;
    private static Runnable pendingAutoStop;
    private static boolean playing = false;
    private static boolean loopingAlarmActive = false;

    private AlarmAudioPlayer() {}

    public static void saveSoundPrefs(Context context, String preset, float volume) {
        if (context == null) return;
        String safePreset = normalizePreset(preset, "chime");
        float safeVolume = clampVolume(volume, DEFAULT_VOLUME);
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        prefs.edit()
            .putString(KEY_PRESET, safePreset)
            .putFloat(KEY_VOLUME, safeVolume)
            .apply();
    }

    public static void saveNotificationPrefsJson(Context context, String rawJson) {
        if (context == null || rawJson == null || rawJson.trim().isEmpty()) return;
        try {
            JSONObject parsed = new JSONObject(rawJson);
            SharedPreferences prefs = context.getApplicationContext()
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            SharedPreferences.Editor editor = prefs.edit()
                .putString(KEY_NOTIFICATION_PREFS_JSON, parsed.toString());

            JSONObject todoObj = parsed.optJSONObject("todo_alarm");
            if (todoObj != null) {
                editor.putString(KEY_PRESET, normalizePreset(todoObj.optString("soundPreset", "chime"), "chime"));
                editor.putFloat(KEY_VOLUME, clampVolume((float) todoObj.optDouble("volume", DEFAULT_VOLUME), DEFAULT_VOLUME));
            }
            editor.apply();
        } catch (Exception e) {
            Log.w(TAG, "Failed saving notification_prefs_json", e);
        }
    }

    public static CategoryPref getDefaultCategoryPref(String category) {
        String cat = category != null ? category.trim().toLowerCase() : "";
        switch (cat) {
            case "todo_alarm":
                return new CategoryPref(true, "chime", DEFAULT_VOLUME, true, "strong");
            case "calendar_reminder":
            case "mindmap_deadline":
                return new CategoryPref(true, "default", DEFAULT_VOLUME, true, "medium");
            case "mindmap_activity":
            case "membership_sync":
                return new CategoryPref(true, "default", DEFAULT_VOLUME, true, "weak");
            case "calendar_activity":
            case "thoughts_activity":
            default:
                return new CategoryPref(true, "default", DEFAULT_VOLUME, true, "medium");
        }
    }

    public static CategoryPref getCategoryPref(Context context, String category) {
        CategoryPref def = getDefaultCategoryPref(category);
        if (context == null) return def;
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_NOTIFICATION_PREFS_JSON, null);
        if (raw == null || raw.trim().isEmpty()) {
            if ("todo_alarm".equalsIgnoreCase(category)) {
                return new CategoryPref(
                    true,
                    normalizePreset(prefs.getString(KEY_PRESET, def.soundPreset), def.soundPreset),
                    clampVolume(prefs.getFloat(KEY_VOLUME, def.volume), def.volume),
                    def.vibrate,
                    def.vibrationStrength
                );
            }
            return def;
        }
        try {
            JSONObject root = new JSONObject(raw);
            JSONObject item = root.optJSONObject(category != null ? category : "");
            if (item == null) return def;
            boolean enabled = item.optBoolean("enabled", def.enabled);
            String soundPreset = normalizePreset(item.optString("soundPreset", def.soundPreset), def.soundPreset);
            float volume = clampVolume((float) item.optDouble("volume", def.volume), def.volume);
            boolean vibrate = item.optBoolean("vibrate", def.vibrate);
            String strength = normalizeStrength(item.optString("vibrationStrength", def.vibrationStrength), def.vibrationStrength);
            return new CategoryPref(enabled, soundPreset, volume, vibrate, strength);
        } catch (Exception e) {
            Log.w(TAG, "Failed parsing category pref for " + category, e);
            return def;
        }
    }

    public static String getSavedPreset(Context context) {
        return getCategoryPref(context, "todo_alarm").soundPreset;
    }

    public static float getSavedVolume(Context context) {
        return getCategoryPref(context, "todo_alarm").volume;
    }

    public static String normalizePreset(String raw, String fallback) {
        if (raw == null) return fallback;
        switch (raw.trim().toLowerCase()) {
            case "default":
                return "default";
            case "chime":
                return "chime";
            case "classic":
                return "classic";
            case "digital":
                return "digital";
            case "marimba":
                return "marimba";
            case "urgent":
                return "urgent";
            case "os_custom":
                return "os_custom";
            case "silent":
                return "silent";
            default:
                return fallback;
        }
    }

    public static String normalizePreset(String raw) {
        return normalizePreset(raw, "chime");
    }

    public static String normalizeStrength(String raw, String fallback) {
        if (raw == null) return fallback;
        switch (raw.trim().toLowerCase()) {
            case "weak":
                return "weak";
            case "medium":
                return "medium";
            case "strong":
                return "strong";
            default:
                return fallback;
        }
    }

    public static float clampVolume(float v, float fallback) {
        if (Float.isNaN(v) || Float.isInfinite(v)) return fallback;
        return Math.max(0.1f, Math.min(1.0f, v));
    }

    public static float clampVolume(float v) {
        return clampVolume(v, DEFAULT_VOLUME);
    }

    private static int getRawResForPreset(String preset) {
        switch (normalizePreset(preset, "default")) {
            case "default":
                return R.raw.general_chime;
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
     * Resolves OS channel custom sound URI (user-selected MP3/ringtone in Android channel settings).
     */
    private static Uri resolveOsCustomChannelUri(Context context, String category) {
        boolean isTodo = "todo_alarm".equalsIgnoreCase(category);
        String channelId = isTodo
            ? MindSyncNativePlugin.CHANNEL_TODO_ALARM
            : MindSyncNativePlugin.CHANNEL_GENERAL;
        String defaultRawName = isTodo ? "todo_alarm_chime" : "general_chime";
        String defaultChannelUriStr = ContentResolver.SCHEME_ANDROID_RESOURCE + "://"
            + context.getPackageName() + "/raw/" + defaultRawName;

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            try {
                NotificationManager nm = context.getSystemService(NotificationManager.class);
                if (nm != null) {
                    NotificationChannel ch = nm.getNotificationChannel(channelId);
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
        return buildRawUri(context, isTodo ? R.raw.alarm_chime : R.raw.general_chime);
    }

    private static Uri resolveSoundUriForPreset(Context context, String category, String preset) {
        String safe = normalizePreset(preset, "todo_alarm".equalsIgnoreCase(category) ? "chime" : "default");
        if ("silent".equals(safe)) {
            return null;
        }
        if ("os_custom".equals(safe)) {
            return resolveOsCustomChannelUri(context, category);
        }
        return buildRawUri(context, getRawResForPreset(safe));
    }

    public static void startBackgroundAlarm(Context context, long maxDurationMs, Runnable onAutoStop) {
        Context appCtx = context.getApplicationContext();
        CategoryPref pref = getCategoryPref(appCtx, "todo_alarm");
        Uri soundUri = resolveSoundUriForPreset(appCtx, "todo_alarm", pref.soundPreset);
        startPlayback(
            appCtx,
            soundUri,
            pref.volume,
            true,
            pref.vibrate,
            pref.vibrationStrength,
            AudioAttributes.USAGE_NOTIFICATION,
            true,
            maxDurationMs,
            onAutoStop
        );
    }

    public static void startForegroundAlarm(Context context, String preset, float volume, long maxDurationMs) {
        Context appCtx = context.getApplicationContext();
        CategoryPref pref = getCategoryPref(appCtx, "todo_alarm");
        String p = (preset != null && !preset.isEmpty()) ? normalizePreset(preset, pref.soundPreset) : pref.soundPreset;
        float v = volume > 0f ? clampVolume(volume, pref.volume) : pref.volume;
        Uri soundUri = resolveSoundUriForPreset(appCtx, "todo_alarm", p);
        startPlayback(
            appCtx,
            soundUri,
            v,
            true,
            pref.vibrate,
            pref.vibrationStrength,
            AudioAttributes.USAGE_NOTIFICATION,
            true,
            maxDurationMs > 0 ? maxDurationMs : 60_000L,
            null
        );
    }

    public static void previewPreset(Context context, String preset, float volume) {
        playOneShotAlert(context, "todo_alarm", preset, volume, Boolean.TRUE, "strong", true);
    }

    /**
     * Plays a single notification alert (sound + vibration) according to the category preference
     * or explicit preview overrides.
     *
     * When isPreview == false (real incoming notification):
     *  - Does not interrupt an active looping Todo alarm.
     *  - Respects Android device ringer mode:
     *      SILENT -> silent
     *      VIBRATE -> vibrate only (if pref.vibrate)
     *      NORMAL -> sound (if preset != silent) + vibrate (if pref.vibrate)
     *
     * When isPreview == true (user tapped "미리듣기 · 진동" in Profile Settings):
     *  - Always plays sound + vibration so the user can immediately verify their setting.
     */
    public static void playOneShotAlert(
        Context context,
        String category,
        String presetOverride,
        float volumeOverride,
        Boolean vibrateOverride,
        String strengthOverride,
        boolean isPreview
    ) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();

        synchronized (LOCK) {
            if (!isPreview && loopingAlarmActive) {
                Log.d(TAG, "Skipping one-shot alert while looping todo alarm is active");
                return;
            }
        }

        CategoryPref base = getCategoryPref(appCtx, category);
        if (!isPreview && !base.enabled) {
            return;
        }

        String preset = (presetOverride != null && !presetOverride.isEmpty())
            ? normalizePreset(presetOverride, base.soundPreset)
            : base.soundPreset;
        float volume = volumeOverride > 0f ? clampVolume(volumeOverride, base.volume) : base.volume;
        boolean wantVibrate = vibrateOverride != null ? vibrateOverride : base.vibrate;
        String strength = (strengthOverride != null && !strengthOverride.isEmpty())
            ? normalizeStrength(strengthOverride, base.vibrationStrength)
            : base.vibrationStrength;

        boolean allowSound = !"silent".equals(preset);
        boolean allowVibrate = wantVibrate;

        if (!isPreview) {
            try {
                AudioManager am = (AudioManager) appCtx.getSystemService(Context.AUDIO_SERVICE);
                if (am != null) {
                    int mode = am.getRingerMode();
                    if (mode == AudioManager.RINGER_MODE_SILENT) {
                        allowSound = false;
                        allowVibrate = false;
                    } else if (mode == AudioManager.RINGER_MODE_VIBRATE) {
                        allowSound = false;
                    }
                }
            } catch (Exception ignored) {}
        }

        if (!allowSound && !allowVibrate) {
            return;
        }

        Uri soundUri = allowSound ? resolveSoundUriForPreset(appCtx, category, preset) : null;
        // Use USAGE_NOTIFICATION across all categories (preview & live) so every notification
        // follows Android's device Notification volume stream consistently.
        int usage = AudioAttributes.USAGE_NOTIFICATION;

        startPlayback(
            appCtx,
            soundUri,
            volume,
            false,
            allowVibrate,
            strength,
            usage,
            false,
            4_500L,
            null
        );
    }

    private static void startPlayback(
        Context appCtx,
        Uri primaryUri,
        float volume,
        boolean looping,
        boolean withVibration,
        String vibrationStrength,
        int audioUsage,
        boolean isLoopingAlarm,
        long maxDurationMs,
        Runnable onAutoStop
    ) {
        synchronized (LOCK) {
            stopInternal();

            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(audioUsage)
                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                .build();

            float scaledVolume = Math.max(
                0.01f,
                Math.min(1.0f, clampVolume(volume, DEFAULT_VOLUME) * MASTER_VOLUME_SCALE)
            );

            if (primaryUri != null) {
                requestAudioFocus(appCtx, attrs, isLoopingAlarm);

                MediaPlayer mp = tryCreateMediaPlayer(appCtx, primaryUri, attrs, scaledVolume, looping);
                if (mp == null) {
                    Uri fallbackRaw = buildRawUri(appCtx, isLoopingAlarm ? R.raw.alarm_chime : R.raw.general_chime);
                    mp = tryCreateMediaPlayer(appCtx, fallbackRaw, attrs, scaledVolume, looping);
                }
                if (mp == null && isLoopingAlarm) {
                    Uri sysAlarm = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_ALARM);
                    if (sysAlarm != null) {
                        mp = tryCreateMediaPlayer(appCtx, sysAlarm, attrs, scaledVolume, looping);
                    }
                }

                if (mp != null) {
                    mediaPlayer = mp;
                    playing = true;
                    loopingAlarmActive = isLoopingAlarm;
                    if (!looping) {
                        mp.setOnCompletionListener(player -> {
                            synchronized (LOCK) {
                                if (mediaPlayer == player) {
                                    stopInternal();
                                }
                            }
                        });
                    }
                    try {
                        mp.start();
                    } catch (Exception e) {
                        Log.w(TAG, "MediaPlayer start failed", e);
                        stopInternal();
                    }
                }
            }

            if (withVibration) {
                playing = true;
                if (isLoopingAlarm) {
                    loopingAlarmActive = true;
                }
                startVibration(appCtx, attrs, looping, vibrationStrength);
            }

            if (maxDurationMs > 0 && playing) {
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
    private static void startVibration(
        Context ctx,
        AudioAttributes attrs,
        boolean repeat,
        String vibrationStrength
    ) {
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

            String strength = normalizeStrength(vibrationStrength, "medium");
            long[] pattern;
            int[] amplitudes;
            if (repeat) {
                if ("weak".equals(strength)) {
                    pattern = new long[]{0, 160, 220, 160, 900};
                    amplitudes = new int[]{0, 95, 0, 95, 0};
                } else if ("medium".equals(strength)) {
                    pattern = new long[]{0, 260, 180, 260, 700};
                    amplitudes = new int[]{0, 175, 0, 175, 0};
                } else {
                    pattern = new long[]{0, 380, 150, 380, 150, 540, 560};
                    amplitudes = new int[]{0, 255, 0, 255, 0, 255, 0};
                }
            } else {
                if ("weak".equals(strength)) {
                    pattern = new long[]{0, 80};
                    amplitudes = new int[]{0, 95};
                } else if ("medium".equals(strength)) {
                    pattern = new long[]{0, 160, 80, 160};
                    amplitudes = new int[]{0, 180, 0, 180};
                } else {
                    pattern = new long[]{0, 280, 90, 280, 90, 340};
                    amplitudes = new int[]{0, 255, 0, 255, 0, 255};
                }
            }

            int repeatIdx = repeat ? 0 : -1;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                VibrationEffect effect = vibrator.hasAmplitudeControl()
                    ? VibrationEffect.createWaveform(pattern, amplitudes, repeatIdx)
                    : VibrationEffect.createWaveform(pattern, repeatIdx);
                vibrator.vibrate(effect, attrs);
            } else {
                vibrator.vibrate(pattern, repeatIdx);
            }
        } catch (Exception e) {
            Log.w(TAG, "Vibration start failed", e);
        }
    }

    @SuppressWarnings("deprecation")
    private static void requestAudioFocus(Context ctx, AudioAttributes attrs, boolean isLoopingAlarm) {
        try {
            AudioManager am = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (am == null) return;
            activeAudioManager = am;
            int focusGain = isLoopingAlarm
                ? AudioManager.AUDIOFOCUS_GAIN_TRANSIENT
                : AudioManager.AUDIOFOCUS_GAIN_TRANSIENT_MAY_DUCK;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                audioFocusRequest = new AudioFocusRequest.Builder(focusGain)
                    .setAudioAttributes(attrs)
                    .setAcceptsDelayedFocusGain(false)
                    .setOnAudioFocusChangeListener(focusChange -> {})
                    .build();
                am.requestAudioFocus(audioFocusRequest);
            } else {
                am.requestAudioFocus(null, AudioManager.STREAM_NOTIFICATION, focusGain);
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
        loopingAlarmActive = false;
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
