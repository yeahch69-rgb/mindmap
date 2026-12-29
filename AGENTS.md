# MindSync Repository Agent Harness

## Android APK Release Policy

MindSync Android (`com.myupdate.mind`) is a URL-connected Capacitor shell pointing at `https://project-mindmap.onrender.com` (`capacitor.config.json`). Because `NativeForceUpdateGate` blocks app usage whenever `client/public/downloads/latest.json` advertises a higher `versionCode`, release a new APK **only when native Android code or configuration actually changes**.

### Web/Server-Only Changes (Default — Do NOT Release a New APK)
- When a task can be solved purely in `client/` and/or `server/` (UI, styling, React components, API routes, DB migrations, web/FCM message payloads, logic using existing `MindSyncNative` bridge methods):
  - Ship only the `client/` and `server/` changes (auto-deployed live to the APK via Render).
  - Keep `android/app/build.gradle` (`versionCode`/`versionName`), `client/public/downloads/MindSync-*.apk`, and `client/public/downloads/latest.json` untouched.
  - Prefer a web/server implementation whenever a feature or fix does not strictly require new Android OS APIs, permissions, or native resources.

### Native Changes (Release a New APK Only When Required)
- Build and publish a new APK **only** when the change modifies one or more of:
  - `android/` (Java/Kotlin classes, `AndroidManifest.xml`, permissions, activities/services/receivers, layouts, drawables/icons/splash, `res/raw/` audio, `build.gradle` SDK/dependencies)
  - `capacitor.config.json` or Capacitor native plugins (`@capacitor/*`)
- Checklist when an APK release is genuinely required:
  1. Increment `versionCode` and `versionName` in `android/app/build.gradle`.
  2. Run `npm run build`, `npx cap sync android`, remove `android/app/src/main/assets/public/downloads` before packaging, and build the APK.
  3. Replace the previous APK in `client/public/downloads/` with the new `MindSync-v<versionName>.apk` (keep only the latest APK tracked) and update `client/public/downloads/latest.json` (`versionCode`, `versionName`, `apkUrl`, `sha256`, `sizeBytes`, `releasedAt`, `notesKo`/`notesJa`/`notesEn`).
  4. Verify `android/app/google-services.json`, `*.keystore`, and `*.jks` remain untracked (this repository is public).

## Notification & Alarm Settings Coverage Policy

Every push notification, scheduled reminder, or alarm in MindSync must be individually configurable by the user inside **Profile Settings (`ProfileModal.tsx`)** (per-item ON/OFF, sound preset, volume, vibration ON/OFF, and vibration strength).

### Requirement for All Future Features Using Notifications / Alarms
Whenever you add a new feature or trigger that sends a push notification (`sendPushToUsers`, `sendFcmPushToUsers`, `getUpcomingLocalAlarmsForUser`, or any new alert/alarm mechanism):
1. **Assign a Category & Granular Item ID**:
   - Place the new notification as a granular item (`NotificationItemId`) under the best-fitting existing category (`NotificationCategoryId`) if one matches.
   - If the new notification does not fit any existing category, add a new category (`NotificationCategoryId`) along with its granular item(s).
2. **Register in Both Server and Client Preference Registries**:
   - Update `server/src/utils/notificationPreferences.ts` (`NOTIFICATION_CATEGORY_IDS` if new, `NOTIFICATION_ITEM_IDS`, `NOTIFICATION_ITEM_TO_CATEGORY`, `DEFAULT_NOTIFICATION_PREFS` if new, and `inferNotificationItem` tag/explicit `itemId` mapping).
   - Update `client/src/utils/notificationPreferences.ts` (matching IDs, localized `ko`/`ja`/`en` titles & descriptions in `NOTIFICATION_CATEGORY_META` / `NOTIFICATION_ITEM_META`, and `buildNativeNotificationPrefsPayload` coverage so Android receives the resolved key automatically without needing a new APK).
   - If the new notification uses a scheduled local `AlarmManager` fallback, gate it with `resolveEffectiveNotificationPref` in `server/src/utils/webPush.ts` and pass the exact granular `itemId` in `category`.
   - Pass explicit `itemId` (or a tag pattern handled by `inferNotificationItem`) on every new `sendPushToUsers` call, and verify it appears and can be previewed/tested in `ProfileModal.tsx`.

