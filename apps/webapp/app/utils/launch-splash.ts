/**
 * Launch splash: shared constants.
 *
 * The branded splash covers the first page load of a browser session, the web
 * counterpart of the companion app's animated splash. The server decides
 * whether to render it from {@link LAUNCH_SPLASH_COOKIE}, a session cookie the
 * splash sets once shown, so the server-rendered page and the hydrated one
 * always agree and no inline script is needed.
 *
 * @see {@link file://./../components/layout/launch-splash.tsx}
 * @see {@link file://./../root.tsx} - reads the cookie in the loader
 */

/** Session cookie set once the splash has been shown in this browser session. */
export const LAUNCH_SPLASH_COOKIE = "shelf_splash_seen";

/**
 * The splash stays up at least this long after navigation start, so its
 * entrance plays in full even when the page hydrates sooner.
 */
export const LAUNCH_SPLASH_MIN_VISIBLE_MS = 1100;

/** Length of the fade-out once the splash is dismissed. */
export const LAUNCH_SPLASH_EXIT_MS = 450;

/**
 * Whether a request should get the splash.
 *
 * @param cookieValue - The value of {@link LAUNCH_SPLASH_COOKIE} on the request
 * @returns True on the first page load of a browser session
 */
export function shouldShowLaunchSplash(
  cookieValue: string | null | undefined
): boolean {
  return cookieValue !== "1";
}
