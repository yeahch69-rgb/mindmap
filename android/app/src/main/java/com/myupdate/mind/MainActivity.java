package com.myupdate.mind;

import android.content.Intent;
import android.content.res.Configuration;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.util.Log;
import android.view.Window;
import android.view.WindowManager;

import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.List;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

public class MainActivity extends BridgeActivity {

    private static final String TAG = "MindSyncMainActivity";
    public static final String EXTRA_TARGET_URL = "extra_target_url";
    private static final int MAX_SHARED_IMAGES = 5;
    private static final int MAX_IMAGE_DIM_PX = 1600;
    private static final ExecutorService SHARE_EXECUTOR = Executors.newSingleThreadExecutor();

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(MindSyncNativePlugin.class);
        super.onCreate(savedInstanceState);
        MindSyncNativePlugin.ensureChannels(this);

        // Dismiss post-update fallback notification once the updated app opens
        try {
            android.app.NotificationManager nm =
                (android.app.NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (nm != null) nm.cancel(BootAlarmReceiver.UPDATE_COMPLETE_NOTIF_ID);
        } catch (Exception ignored) {}

        boolean systemDark =
            (getResources().getConfiguration().uiMode & Configuration.UI_MODE_NIGHT_MASK)
                == Configuration.UI_MODE_NIGHT_YES;
        applySystemBars(this, systemDark);

        handleIncomingIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingIntent(intent);
    }

    @SuppressWarnings("deprecation")
    public static void applySystemBars(android.app.Activity activity, boolean isDark) {
        if (activity == null) return;
        Window window = activity.getWindow();
        if (window == null) return;
        try {
            window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
            window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
            int bgColor = Color.parseColor(isDark ? "#111614" : "#FFFFFF");
            window.setStatusBarColor(bgColor);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                window.setNavigationBarColor(bgColor);
            }
            WindowInsetsControllerCompat controller =
                new WindowInsetsControllerCompat(window, window.getDecorView());
            controller.setAppearanceLightStatusBars(!isDark);
            controller.setAppearanceLightNavigationBars(!isDark);
        } catch (Exception ignored) {}
    }

    private void handleIncomingIntent(Intent intent) {
        if (intent == null) return;

        // 1. Deep-link URL from TodoAlarmActivity or local reminder notification
        String targetUrl = intent.getStringExtra(EXTRA_TARGET_URL);
        if (targetUrl != null && !targetUrl.trim().isEmpty()) {
            MindSyncNativePlugin.emitNativeOpenUrl(targetUrl);
            intent.removeExtra(EXTRA_TARGET_URL);
        }

        // 2. P2-1: Incoming Android Share Target (ACTION_SEND / ACTION_SEND_MULTIPLE)
        String action = intent.getAction();
        if (Intent.ACTION_SEND.equals(action) || Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            extractAndEmitShareIntent(intent);
            // Clear action so configuration changes don't re-trigger the same share
            intent.setAction(Intent.ACTION_MAIN);
        }
    }

    @SuppressWarnings("deprecation")
    private void extractAndEmitShareIntent(Intent intent) {
        String subject = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        String action = intent.getAction();

        List<Uri> imageUris = new ArrayList<>();
        if (Intent.ACTION_SEND.equals(action)) {
            Uri streamUri = intent.getParcelableExtra(Intent.EXTRA_STREAM);
            if (streamUri != null) imageUris.add(streamUri);
        } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            ArrayList<Uri> uris = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
            if (uris != null) {
                for (int i = 0; i < Math.min(uris.size(), MAX_SHARED_IMAGES); i++) {
                    if (uris.get(i) != null) imageUris.add(uris.get(i));
                }
            }
        }

        boolean hasText = (subject != null && !subject.trim().isEmpty()) || (text != null && !text.trim().isEmpty());
        if (!hasText && imageUris.isEmpty()) return;

        final String safeSubject = subject != null ? subject.trim() : "";
        final String safeText = text != null ? text.trim() : "";

        SHARE_EXECUTOR.execute(() -> {
            JSObject payload = new JSObject();
            payload.put("subject", safeSubject);
            payload.put("text", safeText);

            JSArray imagesArr = new JSArray();
            for (int i = 0; i < imageUris.size(); i++) {
                Uri uri = imageUris.get(i);
                JSObject encoded = encodeSharedImageUri(uri, i);
                if (encoded != null) {
                    imagesArr.put(encoded);
                }
            }
            payload.put("images", imagesArr);

            if (!safeSubject.isEmpty() || !safeText.isEmpty() || imagesArr.length() > 0) {
                MindSyncNativePlugin.emitNativeShare(payload);
            }
        });
    }

    private JSObject encodeSharedImageUri(Uri uri, int index) {
        try {
            // Pass 1: Read bounds only to compute safe downscale sample size
            BitmapFactory.Options boundsOpts = new BitmapFactory.Options();
            boundsOpts.inJustDecodeBounds = true;
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                if (is == null) return null;
                BitmapFactory.decodeStream(is, null, boundsOpts);
            }

            int sampleSize = 1;
            int maxDim = Math.max(boundsOpts.outWidth, boundsOpts.outHeight);
            while (maxDim / sampleSize > MAX_IMAGE_DIM_PX * 2) {
                sampleSize *= 2;
            }

            // Pass 2: Decode downsampled bitmap
            BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
            decodeOpts.inSampleSize = sampleSize;
            Bitmap bmp;
            try (InputStream is = getContentResolver().openInputStream(uri)) {
                if (is == null) return null;
                bmp = BitmapFactory.decodeStream(is, null, decodeOpts);
            }
            if (bmp == null) return null;

            // Fine resize if still larger than MAX_IMAGE_DIM_PX
            int w = bmp.getWidth();
            int h = bmp.getHeight();
            if (w > MAX_IMAGE_DIM_PX || h > MAX_IMAGE_DIM_PX) {
                float scale = Math.min((float) MAX_IMAGE_DIM_PX / w, (float) MAX_IMAGE_DIM_PX / h);
                Bitmap scaled = Bitmap.createScaledBitmap(
                    bmp,
                    Math.max(1, Math.round(w * scale)),
                    Math.max(1, Math.round(h * scale)),
                    true
                );
                if (scaled != bmp) {
                    bmp.recycle();
                    bmp = scaled;
                }
            }

            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            bmp.compress(Bitmap.CompressFormat.JPEG, 86, baos);
            bmp.recycle();
            String b64 = Base64.encodeToString(baos.toByteArray(), Base64.NO_WRAP);

            String displayName = queryDisplayName(uri);
            if (displayName == null || displayName.trim().isEmpty()) {
                displayName = "shared-photo-" + (index + 1) + ".jpg";
            } else if (!displayName.toLowerCase().endsWith(".jpg") && !displayName.toLowerCase().endsWith(".jpeg")) {
                int dot = displayName.lastIndexOf('.');
                displayName = (dot > 0 ? displayName.substring(0, dot) : displayName) + ".jpg";
            }

            JSObject item = new JSObject();
            item.put("name", displayName);
            item.put("mimeType", "image/jpeg");
            item.put("base64", b64);
            return item;
        } catch (Exception e) {
            Log.w(TAG, "Failed reading shared image URI: " + uri, e);
            return null;
        }
    }

    private String queryDisplayName(Uri uri) {
        try (Cursor c = getContentResolver().query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null)) {
            if (c != null && c.moveToFirst()) {
                int idx = c.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return c.getString(idx);
            }
        } catch (Exception ignored) {}
        return null;
    }
}
