package com.myupdate.mind;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.util.Log;
import android.widget.Toast;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

/**
 * Handles background quick actions from the notification bar and TodoAlarmActivity:
 *  - ✅ Done (complete)
 *  - ⏰ Snooze (10m / 30m / 60m)
 *  - 🔇 Dismiss / Mute
 */
public class TodoAlarmActionReceiver extends BroadcastReceiver {

    private static final String TAG = "MindSyncAlarmAction";

    public static final String ACTION_COMPLETE = "com.myupdate.mind.ALARM_ACTION_COMPLETE";
    public static final String ACTION_SNOOZE_10M = "com.myupdate.mind.ALARM_ACTION_SNOOZE_10M";
    public static final String ACTION_SNOOZE_30M = "com.myupdate.mind.ALARM_ACTION_SNOOZE_30M";
    public static final String ACTION_SNOOZE_60M = "com.myupdate.mind.ALARM_ACTION_SNOOZE_60M";
    public static final String ACTION_DISMISS = "com.myupdate.mind.ALARM_ACTION_DISMISS";

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private static final Handler MAIN_HANDLER = new Handler(Looper.getMainLooper());

    public interface ActionCallback {
        void onResult(boolean ok, String message);
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null || intent.getAction() == null) return;
        String act = intent.getAction();
        Bundle extras = intent.getExtras() != null ? intent.getExtras() : new Bundle();

        // Always stop active alarm sound & ongoing notification immediately
        TodoAlarmService.stopAlarm(context);

        if (ACTION_DISMISS.equals(act)) {
            return;
        }

        String serverAction = mapIntentActionToServerAction(act);
        if (serverAction == null) return;

        String actionToken = extras.getString(TodoAlarmService.EXTRA_ACTION_TOKEN, "");
        String alarmKey = extras.getString(TodoAlarmService.EXTRA_ALARM_KEY, "");
        String alarmJson = extras.getString(TodoAlarmService.EXTRA_ALARM_JSON, "");
        String lang = extras.getString(TodoAlarmService.EXTRA_LANG, "ko");

        PendingResult pendingResult = goAsync();
        executeQuickAction(context, actionToken, serverAction, alarmKey, alarmJson, lang, (ok, msg) -> {
            if (msg != null && !msg.isEmpty()) {
                MAIN_HANDLER.post(() -> Toast.makeText(context.getApplicationContext(), msg, Toast.LENGTH_SHORT).show());
            }
            if (pendingResult != null) {
                pendingResult.finish();
            }
        });
    }

    public static String mapIntentActionToServerAction(String intentAction) {
        if (ACTION_COMPLETE.equals(intentAction)) return "complete";
        if (ACTION_SNOOZE_10M.equals(intentAction)) return "snooze_10m";
        if (ACTION_SNOOZE_30M.equals(intentAction)) return "snooze_30m";
        if (ACTION_SNOOZE_60M.equals(intentAction)) return "snooze_60m";
        return null;
    }

    private static long snoozeMinutesForServerAction(String serverAction) {
        if ("snooze_30m".equals(serverAction)) return 30L;
        if ("snooze_60m".equals(serverAction)) return 60L;
        if ("snooze_10m".equals(serverAction)) return 10L;
        return 0L;
    }

    public static void executeQuickAction(
        Context context,
        String actionToken,
        String serverAction,
        String alarmKey,
        String alarmJson,
        String lang,
        ActionCallback callback
    ) {
        Context appCtx = context.getApplicationContext();

        // 1. Immediately update local AlarmManager so offline/sleep fallback reflects the user's choice right away
        if ("complete".equals(serverAction)) {
            if (alarmKey != null && !alarmKey.isEmpty()) {
                LocalAlarmScheduler.cancelAlarmByKey(appCtx, alarmKey);
            }
        } else {
            long snoozeMins = snoozeMinutesForServerAction(serverAction);
            if (snoozeMins > 0L) {
                scheduleLocalSnoozeFallback(appCtx, alarmKey, alarmJson, System.currentTimeMillis() + snoozeMins * 60_000L);
            }
        }

        // 2. Call server /api/spaces/todo-quick-action on background thread
        EXECUTOR.execute(() -> {
            boolean ok = false;
            long serverSnoozeMs = 0L;
            if (actionToken != null && !actionToken.trim().isEmpty()) {
                HttpURLConnection conn = null;
                try {
                    String baseUrl = LocalAlarmScheduler.getServerBaseUrl(appCtx);
                    URL url = new URL(baseUrl + "/api/spaces/todo-quick-action");
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setRequestMethod("POST");
                    conn.setConnectTimeout(10_000);
                    conn.setReadTimeout(12_000);
                    conn.setDoOutput(true);
                    conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");

                    JSONObject body = new JSONObject();
                    body.put("actionToken", actionToken);
                    body.put("action", serverAction);
                    byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                    try (OutputStream os = conn.getOutputStream()) {
                        os.write(bytes);
                    }

                    int code = conn.getResponseCode();
                    InputStream is = code >= 200 && code < 300 ? conn.getInputStream() : conn.getErrorStream();
                    StringBuilder sb = new StringBuilder();
                    if (is != null) {
                        try (BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                            String line;
                            while ((line = br.readLine()) != null) sb.append(line);
                        }
                    }
                    if (code >= 200 && code < 300) {
                        ok = true;
                        try {
                            JSONObject resp = new JSONObject(sb.toString());
                            serverSnoozeMs = resp.optLong("snoozed_until_ms", 0L);
                        } catch (Exception ignored) {}
                    } else {
                        Log.w(TAG, "Quick action HTTP " + code + ": " + sb);
                    }
                } catch (Exception e) {
                    Log.w(TAG, "Quick action network error", e);
                } finally {
                    if (conn != null) conn.disconnect();
                }
            }

            if (ok && serverSnoozeMs > System.currentTimeMillis() && !"complete".equals(serverAction)) {
                scheduleLocalSnoozeFallback(appCtx, alarmKey, alarmJson, serverSnoozeMs);
            }

            // Notify active WebView (if running) so calendar & TodoAlarmModalHost refresh immediately
            MindSyncNativePlugin.emitNativeAlarmAction(serverAction, alarmKey, ok);

            String feedback = buildFeedbackText(serverAction, ok, lang);
            if (callback != null) {
                callback.onResult(ok, feedback);
            }
        });
    }

    private static void scheduleLocalSnoozeFallback(
        Context appCtx,
        String alarmKey,
        String alarmJson,
        long targetFireMs
    ) {
        if (alarmJson == null || alarmJson.trim().isEmpty()) return;
        try {
            JSONObject obj = new JSONObject(alarmJson);
            if (alarmKey != null && !alarmKey.isEmpty()) {
                obj.put("id", alarmKey);
                obj.put("alarmKey", alarmKey);
            }
            obj.put("fireAtMs", targetFireMs);
            LocalAlarmScheduler.upsertAndScheduleAlarm(appCtx, obj);
        } catch (Exception e) {
            Log.w(TAG, "Unable to reschedule local snooze fallback", e);
        }
    }

    private static String buildFeedbackText(String serverAction, boolean ok, String lang) {
        boolean ja = "ja".equals(lang);
        boolean en = "en".equals(lang);
        if ("complete".equals(serverAction)) {
            if (ok) return ja ? "ToDoを完了しました" : en ? "Marked as done" : "할 일을 완료 처리했습니다";
            return ja ? "完了の送信に失敗しました（アプリで確認してください）"
                : en ? "Could not reach server (check in app)"
                : "서버 연결 지연: 앱에서 완료 상태를 확인해 주세요";
        }
        if ("snooze_30m".equals(serverAction)) {
            return ja ? "30分後に再通知します" : en ? "Snoozed for 30m" : "30분 뒤 다시 알려드립니다";
        }
        if ("snooze_60m".equals(serverAction)) {
            return ja ? "1時間後に再通知します" : en ? "Snoozed for 1h" : "1시간 뒤 다시 알려드립니다";
        }
        return ja ? "10分後に再通知します" : en ? "Snoozed for 10m" : "10분 뒤 다시 알려드립니다";
    }
}
