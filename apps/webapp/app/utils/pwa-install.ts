/**
 * Eager PWA install prompt plumbing.
 *
 * `beforeinstallprompt` fires once, early, and only if a listener is already
 * attached. {@link PWA_INSTALL_SCRIPT} runs as a classic inline script in the
 * document `<head>` (before any module script, matching the browser-support
 * and hydration-watchdog gates) so the event is captured as soon as the
 * browser offers it. The React prompt component reads the stored event through
 * `window.__shelfTriggerInstallPrompt` from the Install click handler, since
 * browsers reject `prompt()` outside a user gesture.
 *
 * The script also registers the minimal service worker at `/sw.js`, which is
 * what makes the app installable in Chromium browsers in the first place.
 * Registration is best-effort: failure never blocks the app or the prompt.
 *
 * Plain ES5 in the script string, like the other inline gates, so it parses in
 * every browser even though PWA events only exist in modern ones.
 *
 * @see {@link file://./../components/pwa-install-prompt.tsx}
 * @see {@link file://./../root.tsx} - renders the inline script
 * @see {@link file://./../../public/sw.js}
 */

/** Chrome's install prompt event, absent from the DOM typings. */
export type BeforeInstallPromptEvent = Event & {
  prompt: () => Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
};

/** Outcome of trying to open the browser's install prompt. */
export type InstallPromptOutcome =
  | "accepted"
  | "dismissed"
  | "unavailable"
  | "error";

/** Event dispatched when the browser makes an install prompt available. */
export const PWA_INSTALL_AVAILABLE_EVENT = "shelf-pwa-install-available";

/** Event dispatched when the app has been installed. */
export const PWA_INSTALLED_EVENT = "shelf-pwa-installed";

/** `localStorage` key holding `"1"` once the PWA has been installed. */
export const PWA_INSTALLED_STORAGE_KEY = "shelf:pwa-installed";

declare global {
  interface Window {
    /** The captured `beforeinstallprompt` event, or null once consumed. */
    __shelfInstallPrompt?: BeforeInstallPromptEvent | null;
    /** Set once `appinstalled` has fired during this page load. */
    __shelfPwaInstalled?: boolean;
    /**
     * Opens the captured install prompt, awaits the user's choice and clears
     * the stored event only after a successful prompt. Resolves to the outcome
     * rather than throwing.
     */
    __shelfTriggerInstallPrompt?: () => Promise<InstallPromptOutcome>;
  }
}

/** Whether the persisted installed marker is present. */
export function hasPwaInstalledMarker(): boolean {
  try {
    if (typeof window === "undefined") return false;
    return window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY) === "1";
  } catch {
    return false;
  }
}

/** Persists the installed marker, ignoring unavailable storage. */
export function writePwaInstalledMarker(): void {
  try {
    if (typeof window === "undefined") return;
    window.localStorage.setItem(PWA_INSTALLED_STORAGE_KEY, "1");
  } catch {
    // Storage can be blocked or full; the in-memory checks still apply.
  }
}

/** Inline classic script that captures install events before hydration. */
export const PWA_INSTALL_SCRIPT = `(function () {
  var win = window;
  win.__shelfInstallPrompt = null;
  win.__shelfPwaInstalled = false;
  function writeInstalledMarker() {
    try {
      win.localStorage.setItem("${PWA_INSTALLED_STORAGE_KEY}", "1");
    } catch (error) {
      /* Storage is a convenience; the in-memory checks still apply. */
    }
  }
  function isStandalone() {
    try {
      if (navigator.standalone === true) {
        return true;
      }
      return (
        typeof win.matchMedia === "function" &&
        win.matchMedia("(display-mode: standalone)").matches
      );
    } catch (error) {
      return false;
    }
  }
  win.addEventListener("beforeinstallprompt", function (event) {
    event.preventDefault();
    win.__shelfInstallPrompt = event;
    win.dispatchEvent(new Event("${PWA_INSTALL_AVAILABLE_EVENT}"));
  });
  win.addEventListener("appinstalled", function () {
    win.__shelfInstallPrompt = null;
    win.__shelfPwaInstalled = true;
    writeInstalledMarker();
    win.dispatchEvent(new Event("${PWA_INSTALLED_EVENT}"));
  });
  win.__shelfTriggerInstallPrompt = function () {
    var promptEvent = win.__shelfInstallPrompt;
    if (!promptEvent) {
      return Promise.resolve("unavailable");
    }
    try {
      return Promise.resolve(promptEvent.prompt())
        .then(function () {
          return promptEvent.userChoice;
        })
        .then(
          function (choice) {
            win.__shelfInstallPrompt = null;
            var outcome = (choice && choice.outcome) || "dismissed";
            if (outcome === "accepted") {
              writeInstalledMarker();
            }
            return outcome;
          },
          function () {
            return "error";
          }
        );
    } catch (error) {
      return Promise.resolve("error");
    }
  };
  if (isStandalone()) {
    writeInstalledMarker();
  }
  if ("serviceWorker" in navigator) {
    try {
      var registration = navigator.serviceWorker.register("/sw.js");
      if (registration && typeof registration.then === "function") {
        registration.then(null, function () {
          return null;
        });
      }
    } catch (error) {
      /* Registration is best-effort; the install prompt still works. */
    }
  }
})();`;

/** Which manual instructions fit the device. */
export type PwaInstallPlatform = "ios" | "other";

/**
 * Picks the manual instructions for a device. iPadOS reports a Mac user agent,
 * so a "Mac" with a touch screen is treated as an iPad.
 *
 * @param userAgent - `navigator.userAgent`
 * @param maxTouchPoints - `navigator.maxTouchPoints`
 * @returns `"ios"` for iPhone/iPad, `"other"` everywhere else
 */
export function pwaInstallPlatform(
  userAgent: string,
  maxTouchPoints: number
): PwaInstallPlatform {
  if (/iPhone|iPad|iPod/i.test(userAgent)) return "ios";
  if (/Macintosh/i.test(userAgent) && maxTouchPoints > 1) return "ios";
  return "other";
}
