package com.myupdate.mind;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;

import org.json.JSONArray;
import org.json.JSONObject;

import java.util.Calendar;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Set;
import java.util.TimeZone;

/**
 * P0-2: Android AlarmManager dual-layer local exact alarm scheduler.
 * Persists upcoming Todo alarms & event reminders in SharedPreferences, schedules exact OS alarms,
 * survives app kills/reboots, and deduplicates against server FCM pushes.
 */
public final class LocalAlarmScheduler {

    private static final String TAG = "MindSyncLocalAlarm";
    private static final String PREFS_ALARMS = "mindsync_local_alarms";
    private static final String KEY_STORED_ALARMS_JSON = "stored_alarms_json";
    private static final String KEY_SERVER_BASE_URL = "server_base_url";
    private static final String PREFS_DEDUP = "mindsync_alarm_dedup";

    public static final String DEFAULT_SERVER_BASE_URL = "https://project-mindmap.onrender.com";
    private static final long DEDUP_WINDOW_MS = 120_000L; // 2 minutes dedup window between FCM & AlarmManager

    private LocalAlarmScheduler() {}

    public static void saveServerBaseUrl(Context context, String baseUrl) {
        if (context == null || baseUrl == null || baseUrl.trim().isEmpty()) return;
        String clean = baseUrl.trim();
        while (clean.endsWith("/")) {
            clean = clean.substring(0, clean.length() - 1);
        }
        context.getApplicationContext()
            .getSharedPreferences(PREFS_ALARMS, Context.MODE_PRIVATE)
            .edit()
            .putString(KEY_SERVER_BASE_URL, clean)
            .apply();
    }

    public static String getServerBaseUrl(Context context) {
        if (context == null) return DEFAULT_SERVER_BASE_URL;
        String saved = context.getApplicationContext()
            .getSharedPreferences(PREFS_ALARMS, Context.MODE_PRIVATE)
            .getString(KEY_SERVER_BASE_URL, DEFAULT_SERVER_BASE_URL);
        if (saved == null || saved.trim().isEmpty()) return DEFAULT_SERVER_BASE_URL;
        return saved.trim();
    }

    public static boolean wasRecentlyFired(Context context, String alarmKey) {
        if (context == null || alarmKey == null || alarmKey.isEmpty()) return false;
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_DEDUP, Context.MODE_PRIVATE);
        long lastFired = prefs.getLong(alarmKey, 0L);
        long now = System.currentTimeMillis();
        return lastFired > 0L && (now - lastFired) < DEDUP_WINDOW_MS;
    }

    public static void markFired(Context context, String alarmKey) {
        if (context == null || alarmKey == null || alarmKey.isEmpty()) return;
        SharedPreferences prefs = context.getApplicationContext()
            .getSharedPreferences(PREFS_DEDUP, Context.MODE_PRIVATE);
        long now = System.currentTimeMillis();
        SharedPreferences.Editor editor = prefs.edit();
        editor.putLong(alarmKey, now);

        // Opportunistic prune of entries older than 24h
        try {
            long cutoff = now - 24L * 3600L * 1000L;
            for (String k : prefs.getAll().keySet()) {
                Object val = prefs.getAll().get(k);
                if (val instanceof Long && ((Long) val) < cutoff) {
                    editor.remove(k);
                }
            }
        } catch (Exception ignored) {}
        editor.apply();
    }

    public static void clearDedup(Context context, String alarmKey) {
        if (context == null || alarmKey == null || alarmKey.isEmpty()) return;
        context.getApplicationContext()
            .getSharedPreferences(PREFS_DEDUP, Context.MODE_PRIVATE)
            .edit()
            .remove(alarmKey)
            .apply();
    }

    public static int requestCodeForId(String id) {
        if (id == null || id.isEmpty()) return 41000;
        int hash = id.hashCode() & 0x0FFFFFFF;
        return 40000 + (hash % 500000);
    }

    public static void syncAlarms(Context context, JSONArray alarms) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_ALARMS, Context.MODE_PRIVATE);

        // Cancel previously stored alarms first
        String prevJson = prefs.getString(KEY_STORED_ALARMS_JSON, "[]");
        Set<String> prevIds = new HashSet<>();
        try {
            JSONArray prevArr = new JSONArray(prevJson);
            for (int i = 0; i < prevArr.length(); i++) {
                JSONObject obj = prevArr.optJSONObject(i);
                if (obj != null) {
                    String id = obj.optString("id", "");
                    if (!id.isEmpty()) prevIds.add(id);
                }
            }
        } catch (Exception ignored) {}

        JSONArray validUpcoming = new JSONArray();
        Set<String> newIds = new HashSet<>();
        long now = System.currentTimeMillis();

        if (alarms != null) {
            for (int i = 0; i < alarms.length(); i++) {
                JSONObject obj = alarms.optJSONObject(i);
                if (obj == null) continue;
                String id = obj.optString("id", obj.optString("alarmKey", ""));
                long fireAtMs = obj.optLong("fireAtMs", 0L);
                if (id.isEmpty() || fireAtMs <= now - 30_000L) continue;
                newIds.add(id);
                validUpcoming.put(obj);
            }
        }

        // Cancel removed IDs
        for (String oldId : prevIds) {
            if (!newIds.contains(oldId)) {
                cancelPendingAlarm(appCtx, oldId);
            }
        }

        // Persist and schedule all active upcoming alarms
        prefs.edit().putString(KEY_STORED_ALARMS_JSON, validUpcoming.toString()).apply();
        for (int i = 0; i < validUpcoming.length(); i++) {
            JSONObject obj = validUpcoming.optJSONObject(i);
            if (obj != null) {
                scheduleSingleAlarm(appCtx, obj);
            }
        }
        Log.d(TAG, "Synced " + validUpcoming.length() + " local alarms");
    }

    public static void restoreAllFromStorage(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_ALARMS, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_STORED_ALARMS_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            JSONArray kept = new JSONArray();
            long now = System.currentTimeMillis();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                long fireAtMs = obj.optLong("fireAtMs", 0L);
                if (fireAtMs <= now - 60_000L) continue;
                kept.put(obj);
                scheduleSingleAlarm(appCtx, obj);
            }
            prefs.edit().putString(KEY_STORED_ALARMS_JSON, kept.toString()).apply();
            Log.d(TAG, "Restored " + kept.length() + " local alarms after boot/update");
        } catch (Exception e) {
            Log.w(TAG, "Failed to restore local alarms", e);
        }
    }

    public static void cancelAlarmByKey(Context context, String alarmKey) {
        if (context == null || alarmKey == null || alarmKey.isEmpty()) return;
        Context appCtx = context.getApplicationContext();
        cancelPendingAlarm(appCtx, alarmKey);

        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_ALARMS, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_STORED_ALARMS_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            JSONArray kept = new JSONArray();
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String id = obj.optString("id", obj.optString("alarmKey", ""));
                if (!alarmKey.equals(id)) {
                    kept.put(obj);
                }
            }
            prefs.edit().putString(KEY_STORED_ALARMS_JSON, kept.toString()).apply();
        } catch (Exception ignored) {}
    }

    public static void clearAllAlarms(Context context) {
        if (context == null) return;
        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_ALARMS, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_STORED_ALARMS_JSON, "[]");
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj != null) {
                    String id = obj.optString("id", obj.optString("alarmKey", ""));
                    if (!id.isEmpty()) cancelPendingAlarm(appCtx, id);
                }
            }
        } catch (Exception ignored) {}
        prefs.edit().putString(KEY_STORED_ALARMS_JSON, "[]").apply();
    }

    /**
     * Upserts a single alarm (used when snoozing or scheduling the next local nag interval fallback).
     */
    public static void upsertAndScheduleAlarm(Context context, JSONObject alarmObj) {
        if (context == null || alarmObj == null) return;
        String targetId = alarmObj.optString("id", alarmObj.optString("alarmKey", ""));
        if (targetId.isEmpty()) return;

        Context appCtx = context.getApplicationContext();
        SharedPreferences prefs = appCtx.getSharedPreferences(PREFS_ALARMS, Context.MODE_PRIVATE);
        String raw = prefs.getString(KEY_STORED_ALARMS_JSON, "[]");
        JSONArray next = new JSONArray();
        try {
            JSONArray arr = new JSONArray(raw);
            for (int i = 0; i < arr.length(); i++) {
                JSONObject obj = arr.optJSONObject(i);
                if (obj == null) continue;
                String id = obj.optString("id", obj.optString("alarmKey", ""));
                if (!targetId.equals(id)) {
                    next.put(obj);
                }
            }
        } catch (Exception ignored) {}

        next.put(alarmObj);
        prefs.edit().putString(KEY_STORED_ALARMS_JSON, next.toString()).apply();
        clearDedup(appCtx, targetId);
        scheduleSingleAlarm(appCtx, alarmObj);
    }

    /**
     * Schedules the next local nag fallback (now + nagIntervalMinutes, respecting JST quiet hours 23:00-08:00
     * unless ignoreQuietHours is true) so repeating todo alarms continue even if offline or server sleeps.
     */
    public static void scheduleNextLocalNagFallback(Context context, JSONObject alarmObj) {
        if (context == null || alarmObj == null) return;
        int intervalMin = alarmObj.optInt("nagIntervalMinutes", 0);
        if (intervalMin <= 0) return;

        boolean ignoreQuiet = alarmObj.optBoolean("ignoreQuietHours", false);
        long nextFireMs = System.currentTimeMillis() + (long) intervalMin * 60_000L;
        if (!ignoreQuiet) {
            nextFireMs = shiftOutOfJstQuietHours(nextFireMs);
        }

        try {
            JSONObject copy = new JSONObject(alarmObj.toString());
            copy.put("fireAtMs", nextFireMs);
            upsertAndScheduleAlarm(context, copy);
        } catch (Exception e) {
            Log.w(TAG, "Failed to schedule next local nag fallback", e);
        }
    }

    private static long shiftOutOfJstQuietHours(long utcMs) {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Tokyo"));
        cal.setTimeInMillis(utcMs);
        int hour = cal.get(Calendar.HOUR_OF_DAY);
        if (hour >= 23) {
            cal.add(Calendar.DAY_OF_MONTH, 1);
            cal.set(Calendar.HOUR_OF_DAY, 8);
            cal.set(Calendar.MINUTE, 0);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            return cal.getTimeInMillis();
        }
        if (hour < 8) {
            cal.set(Calendar.HOUR_OF_DAY, 8);
            cal.set(Calendar.MINUTE, 0);
            cal.set(Calendar.SECOND, 0);
            cal.set(Calendar.MILLISECOND, 0);
            return cal.getTimeInMillis();
        }
        return utcMs;
    }

    private static void scheduleSingleAlarm(Context appCtx, JSONObject alarmObj) {
        AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        String id = alarmObj.optString("id", alarmObj.optString("alarmKey", ""));
        long fireAtMs = alarmObj.optLong("fireAtMs", 0L);
        String kind = alarmObj.optString("kind", "todo_alarm");
        if (id.isEmpty() || fireAtMs <= 0L) return;

        long triggerAt = Math.max(System.currentTimeMillis() + 3_000L, fireAtMs);
        Intent intent = new Intent(appCtx, LocalAlarmReceiver.class);
        intent.setAction(LocalAlarmReceiver.ACTION_FIRE_LOCAL_ALARM);
        intent.putExtra(LocalAlarmReceiver.EXTRA_ALARM_ID, id);
        intent.putExtra(LocalAlarmReceiver.EXTRA_ALARM_JSON, alarmObj.toString());

        int reqCode = requestCodeForId(id);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getBroadcast(appCtx, reqCode, intent, flags);

        boolean canExact = true;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            canExact = am.canScheduleExactAlarms();
        }

        try {
            if ("todo_alarm".equals(kind) && canExact) {
                Intent showIntent = new Intent(appCtx, MainActivity.class);
                showIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                PendingIntent showPi = PendingIntent.getActivity(appCtx, reqCode, showIntent, flags);
                AlarmManager.AlarmClockInfo info = new AlarmManager.AlarmClockInfo(triggerAt, showPi);
                am.setAlarmClock(info, pi);
            } else if (canExact && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            }
        } catch (SecurityException se) {
            Log.w(TAG, "Exact alarm permission denied, falling back to inexact alarm", se);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAt, pi);
            }
        } catch (Exception e) {
            Log.w(TAG, "Failed to schedule alarm " + id, e);
        }
    }

    private static void cancelPendingAlarm(Context appCtx, String id) {
        AlarmManager am = (AlarmManager) appCtx.getSystemService(Context.ALARM_SERVICE);
        if (am == null || id == null || id.isEmpty()) return;
        Intent intent = new Intent(appCtx, LocalAlarmReceiver.class);
        intent.setAction(LocalAlarmReceiver.ACTION_FIRE_LOCAL_ALARM);
        int reqCode = requestCodeForId(id);
        int flags = PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent pi = PendingIntent.getBroadcast(appCtx, reqCode, intent, flags);
        if (pi != null) {
            am.cancel(pi);
            pi.cancel();
        }
    }
}
