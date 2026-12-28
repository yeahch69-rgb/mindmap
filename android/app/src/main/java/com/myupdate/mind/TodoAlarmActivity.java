package com.myupdate.mind;

import android.app.KeyguardManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Bundle;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.content.ContextCompat;

/**
 * P0-1: Native morning-alarm style full-screen Activity shown over the lockscreen
 * when a Todo overdue alarm fires. Zero WebView wait time (<50ms display).
 */
public class TodoAlarmActivity extends AppCompatActivity {

    private String alarmKey = "";
    private String actionToken = "";
    private String targetUrl = "/?tab=calendar";
    private String alarmJson = "";
    private String lang = "ko";
    private boolean isTest = false;
    private boolean actionInFlight = false;

    private TextView tvHeaderLabel;
    private TextView tvSpaceBadge;
    private TextView tvOverdueBadge;
    private TextView tvTitle;
    private TextView tvDeadline;
    private TextView tvDescription;
    private TextView tvStatus;
    private TextView btnComplete;
    private TextView btnSnooze10;
    private TextView btnSnooze30;
    private TextView btnSnooze60;
    private View rowSnooze;
    private TextView btnDismiss;
    private TextView btnOpenApp;

    private final BroadcastReceiver stopReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (!isFinishing()) {
                finish();
            }
        }
    };

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        configureLockscreenFlags();
        setContentView(R.layout.activity_todo_alarm);

        bindViews();
        applyIntentData(getIntent());
        setupClickListeners();

        IntentFilter filter = new IntentFilter(TodoAlarmService.ACTION_ALARM_STOPPED_BROADCAST);
        ContextCompat.registerReceiver(this, stopReceiver, filter, ContextCompat.RECEIVER_NOT_EXPORTED);
    }

    @SuppressWarnings("deprecation")
    private void configureLockscreenFlags() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        getWindow().addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        );
    }

    private void bindViews() {
        tvHeaderLabel = findViewById(R.id.tv_alarm_header_label);
        tvSpaceBadge = findViewById(R.id.tv_alarm_space_badge);
        tvOverdueBadge = findViewById(R.id.tv_alarm_overdue_badge);
        tvTitle = findViewById(R.id.tv_alarm_title);
        tvDeadline = findViewById(R.id.tv_alarm_deadline);
        tvDescription = findViewById(R.id.tv_alarm_description);
        tvStatus = findViewById(R.id.tv_alarm_status);
        btnComplete = findViewById(R.id.btn_alarm_complete);
        btnSnooze10 = findViewById(R.id.btn_alarm_snooze_10m);
        btnSnooze30 = findViewById(R.id.btn_alarm_snooze_30m);
        btnSnooze60 = findViewById(R.id.btn_alarm_snooze_60m);
        rowSnooze = findViewById(R.id.row_alarm_snooze);
        btnDismiss = findViewById(R.id.btn_alarm_dismiss);
        btnOpenApp = findViewById(R.id.btn_alarm_open_app);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        actionInFlight = false;
        setButtonsEnabled(true);
        tvStatus.setVisibility(View.GONE);
        applyIntentData(intent);
    }

    private void applyIntentData(Intent intent) {
        Bundle extras = intent != null && intent.getExtras() != null ? intent.getExtras() : new Bundle();
        lang = extras.getString(TodoAlarmService.EXTRA_LANG, "ko");
        alarmKey = extras.getString(TodoAlarmService.EXTRA_ALARM_KEY, "");
        actionToken = extras.getString(TodoAlarmService.EXTRA_ACTION_TOKEN, "");
        targetUrl = extras.getString(TodoAlarmService.EXTRA_URL, "/?tab=calendar");
        alarmJson = extras.getString(TodoAlarmService.EXTRA_ALARM_JSON, "");
        isTest = "1".equals(extras.getString(TodoAlarmService.EXTRA_IS_TEST, "0"));

        String spaceName = extras.getString(TodoAlarmService.EXTRA_SPACE_NAME, "MindSync");
        String spaceColor = extras.getString(TodoAlarmService.EXTRA_SPACE_COLOR, "#2D6A4F");
        String todoTitle = extras.getString(TodoAlarmService.EXTRA_TODO_TITLE, "");
        if (todoTitle == null || todoTitle.trim().isEmpty()) {
            todoTitle = extras.getString(TodoAlarmService.EXTRA_BODY, extras.getString(TodoAlarmService.EXTRA_TITLE, "MindSync Alarm"));
        }
        String todoDesc = extras.getString(TodoAlarmService.EXTRA_TODO_DESC, "");
        String deadline = extras.getString(TodoAlarmService.EXTRA_DEADLINE, "");
        String overdue = extras.getString(TodoAlarmService.EXTRA_OVERDUE, "");

        boolean ja = "ja".equals(lang);
        boolean en = "en".equals(lang);

        tvHeaderLabel.setText(
            ja ? "MindSync · ToDo期限リマインド"
                : en ? "MindSync · Todo Overdue Alarm"
                : "MindSync · 할 일 마감 재촉 알람"
        );

        tvSpaceBadge.setText(spaceName);
        applyPillColor(tvSpaceBadge, spaceColor, "#2D6A4F");

        if (overdue != null && !overdue.trim().isEmpty()) {
            tvOverdueBadge.setVisibility(View.VISIBLE);
            tvOverdueBadge.setText(overdue);
            applyPillColor(tvOverdueBadge, isTest ? "#0F766E" : "#E11D48", "#E11D48");
        } else {
            tvOverdueBadge.setVisibility(View.GONE);
        }

        tvTitle.setText(todoTitle);

        if (deadline != null && !deadline.trim().isEmpty()) {
            tvDeadline.setVisibility(View.VISIBLE);
            String prefix = isTest ? "🔔 " : (ja ? "期限: " : en ? "Due: " : "마감: ");
            tvDeadline.setText(prefix + deadline);
        } else {
            tvDeadline.setVisibility(View.GONE);
        }

        if (todoDesc != null && !todoDesc.trim().isEmpty()) {
            tvDescription.setVisibility(View.VISIBLE);
            tvDescription.setText(todoDesc);
        } else {
            tvDescription.setVisibility(View.GONE);
        }

        boolean hasToken = !isTest && actionToken != null && !actionToken.trim().isEmpty();
        if (hasToken) {
            btnComplete.setText(ja ? "✅  ToDoを完了" : en ? "✅  Mark as Done" : "✅  할 일 완료");
            btnSnooze10.setText(ja ? "⏰ 10分" : en ? "⏰ 10m" : "⏰ 10분");
            btnSnooze30.setText(ja ? "⏰ 30分" : en ? "⏰ 30m" : "⏰ 30분");
            btnSnooze60.setText(ja ? "⏰ 1時間" : en ? "⏰ 1h" : "⏰ 1시간");
            btnDismiss.setText(ja ? "🔇 消音" : en ? "🔇 Mute" : "🔇 소리 끄기");
            btnOpenApp.setText(ja ? "📱 アプリで開く" : en ? "📱 Open App" : "📱 앱에서 보기");
            btnComplete.setVisibility(View.VISIBLE);
            rowSnooze.setVisibility(View.VISIBLE);
        } else {
            btnComplete.setText(ja ? "🔇  テストアラームを停止" : en ? "🔇  Stop Test Alarm" : "🔇  테스트 알람 끄기");
            btnDismiss.setText(ja ? "閉じる" : en ? "Close" : "닫기");
            btnOpenApp.setText(ja ? "📱 アプリへ戻る" : en ? "📱 Back to App" : "📱 앱으로 돌아가기");
            btnComplete.setVisibility(View.VISIBLE);
            rowSnooze.setVisibility(View.GONE);
        }
    }

    private void applyPillColor(TextView view, String hexColor, String fallbackHex) {
        try {
            GradientDrawable bg = (GradientDrawable) view.getBackground().mutate();
            int color = Color.parseColor(hexColor);
            bg.setColor(color);
        } catch (Exception e) {
            try {
                GradientDrawable bg = (GradientDrawable) view.getBackground().mutate();
                bg.setColor(Color.parseColor(fallbackHex));
            } catch (Exception ignored) {}
        }
    }

    private void setupClickListeners() {
        btnComplete.setOnClickListener(v -> {
            if (isTest || actionToken == null || actionToken.trim().isEmpty()) {
                TodoAlarmService.stopAlarm(this);
                finish();
                return;
            }
            runRemoteAction("complete");
        });

        btnSnooze10.setOnClickListener(v -> runRemoteAction("snooze_10m"));
        btnSnooze30.setOnClickListener(v -> runRemoteAction("snooze_30m"));
        btnSnooze60.setOnClickListener(v -> runRemoteAction("snooze_60m"));

        btnDismiss.setOnClickListener(v -> {
            TodoAlarmService.stopAlarm(this);
            finish();
        });

        btnOpenApp.setOnClickListener(v -> openMainAppAndClose());
    }

    private void runRemoteAction(String serverAction) {
        if (actionInFlight) return;
        actionInFlight = true;
        setButtonsEnabled(false);

        // Immediately silence sound & vibration while keeping activity visible for 0.3s feedback
        AlarmAudioPlayer.stopAll(this);

        boolean ja = "ja".equals(lang);
        boolean en = "en".equals(lang);
        tvStatus.setVisibility(View.VISIBLE);
        tvStatus.setText(
            "complete".equals(serverAction)
                ? (ja ? "完了処理中..." : en ? "Marking as done..." : "완료 처리 중...")
                : (ja ? "スヌーズ設定中..." : en ? "Snoozing alarm..." : "알람 미루는 중...")
        );

        TodoAlarmActionReceiver.executeQuickAction(
            this,
            actionToken,
            serverAction,
            alarmKey,
            alarmJson,
            lang,
            (ok, msg) -> runOnUiThread(() -> {
                tvStatus.setText(msg != null ? msg : "");
                TodoAlarmService.stopAlarm(this);
                tvStatus.postDelayed(() -> {
                    if (!isFinishing()) finish();
                }, 450L);
            })
        );
    }

    private void openMainAppAndClose() {
        TodoAlarmService.stopAlarm(this);
        Runnable launchMain = () -> {
            Intent main = new Intent(this, MainActivity.class);
            main.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
            main.putExtra(MainActivity.EXTRA_TARGET_URL, targetUrl);
            startActivity(main);
            finish();
        };

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            if (km != null && km.isKeyguardLocked()) {
                km.requestDismissKeyguard(this, new KeyguardManager.KeyguardDismissCallback() {
                    @Override
                    public void onDismissSucceeded() {
                        launchMain.run();
                    }

                    @Override
                    public void onDismissCancelled() {
                        finish();
                    }

                    @Override
                    public void onDismissError() {
                        launchMain.run();
                    }
                });
                return;
            }
        }
        launchMain.run();
    }

    private void setButtonsEnabled(boolean enabled) {
        float alpha = enabled ? 1.0f : 0.55f;
        btnComplete.setEnabled(enabled);
        btnComplete.setAlpha(alpha);
        btnSnooze10.setEnabled(enabled);
        btnSnooze10.setAlpha(alpha);
        btnSnooze30.setEnabled(enabled);
        btnSnooze30.setAlpha(alpha);
        btnSnooze60.setEnabled(enabled);
        btnSnooze60.setAlpha(alpha);
        btnDismiss.setEnabled(enabled);
        btnOpenApp.setEnabled(enabled);
    }

    @Override
    protected void onDestroy() {
        try {
            unregisterReceiver(stopReceiver);
        } catch (Exception ignored) {}
        super.onDestroy();
    }
}
