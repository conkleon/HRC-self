/**
 * App version + store hand-off for the force-update prompt.
 *
 * A Shelf server advertises `minCompanionVersion` on `/api/mobile/config`. When
 * this build is older, discovery refuses to connect and the login screen offers
 * an update link instead of letting the user hit a wall of confusing 4xx errors.
 *
 * On Android the app is not on Google Play: the server hands out its own APK at
 * `/app-downloads/android` (the webapp's "Download the app" dialog), so the
 * update link points there.
 *
 * Kept separate from `lib/server/*` because it touches Expo and React Native,
 * which the pure contract module must not.
 *
 * @see ./server/contract.ts — `isAppVersionSupported`, the pure comparison
 * @see ./server/discovery.ts — where the gate is applied
 */
import { Linking, Platform } from "react-native";
import Constants from "expo-constants";
import { getActiveServer } from "./server/active-server";

/**
 * iOS App Store id for Shelf Companion.
 * Must match `submit.production.ios.ascAppId` in `eas.json`.
 */
const IOS_APP_STORE_ID = "6765639874";

/** Where a Shelf server serves the Android installer; see `app-downloads.$platform.ts`. */
const ANDROID_DOWNLOAD_PATH = "/app-downloads/android";

/**
 * This build's version string.
 *
 * Mirrors the resolution order used on the Settings screen: `expoConfig` is
 * present in normal builds, `manifest2` covers an OTA-updated install.
 *
 * @returns The semver-ish version, or `""` when it cannot be determined.
 *   Empty on purpose: `isAppVersionSupported` fails OPEN on a version it cannot
 *   parse, whereas a placeholder like `"0.0.0"` parses perfectly and compares
 *   as very old — which would show a force-update prompt the user can never
 *   satisfy, on a build whose only fault is that we could not read its version.
 */
export function getAppVersion(): string {
  return (
    Constants.expoConfig?.version ??
    Constants.manifest2?.extra?.expoClient?.version ??
    ""
  );
}

/**
 * Opens where the user gets a newer build: the App Store listing on iOS, and
 * the active server's APK download on Android. The browser asks the user to
 * sign in to the web app first if they are not already.
 *
 * The Android link always targets the ACTIVE server. When a newer server
 * refuses a connection, that server is not active yet, so the link offers the
 * current server's build; both are this instance's server in practice.
 *
 * Never throws — a failure to open the link must not break the screen that
 * called it; the user can still update manually.
 *
 * @returns Resolves once the link has been opened, or immediately on failure.
 */
export async function openAppStore(): Promise<void> {
  const url =
    Platform.OS === "ios"
      ? `https://apps.apple.com/app/id${IOS_APP_STORE_ID}`
      : `${getActiveServer().baseUrl}${ANDROID_DOWNLOAD_PATH}`;
  try {
    // why: Linking.openURL, NOT the in-app browser. The App Store listing must
    // open in the App Store app to offer an Update button, and the APK must
    // download in the system browser so Android offers to install it. The
    // download path is not among the App Link paths the app claims
    // (app.config.js), so it cannot bounce back into the app.
    await Linking.openURL(url);
  } catch {
    // Non-fatal by design.
  }
}
