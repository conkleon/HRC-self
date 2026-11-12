/**
 * Launch Splash
 *
 * Full-screen branded overlay shown on the first page load of a browser
 * session: the instance icon springs in, the app and organisation names rise
 * into place, rings ripple out and a bar runs along the bottom, then the
 * overlay fades out over the app. It is the web counterpart of the companion
 * app's splash (`apps/companion/components/animated-splash.tsx`).
 *
 * The animation is plain CSS, so it plays from the server-rendered HTML before
 * the bundle has loaded. Once React hydrates and the entrance has played
 * ({@link LAUNCH_SPLASH_MIN_VISIBLE_MS}), the overlay fades out, unmounts and
 * sets the session cookie that keeps the server from rendering it again.
 *
 * If the bundle never loads, a CSS timer hides the overlay on its own, so it
 * can never trap a page; the hydration recovery screen replaces it then.
 * With reduced motion the overlay is static and leaves as soon as the page
 * has hydrated.
 *
 * @see {@link file://./../../utils/launch-splash.ts}
 * @see {@link file://./../../root.tsx}
 */

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import type { InstanceBranding } from "~/modules/branding/instance-branding";
import {
  LAUNCH_SPLASH_COOKIE,
  LAUNCH_SPLASH_EXIT_MS,
  LAUNCH_SPLASH_MIN_VISIBLE_MS,
} from "~/utils/launch-splash";
import { useNonce } from "~/utils/nonce-provider";

/**
 * The splash's stylesheet. Inline rather than in Tailwind because it must
 * animate before any interaction and carries its own keyframes. Colours
 * follow the instance accent through the `--primary-600` variable.
 */
const LAUNCH_SPLASH_STYLES = `
.launch-splash{position:fixed;inset:0;z-index:2147483000;display:flex;flex-direction:column;align-items:center;justify-content:center;padding:0 24px;background:#fff;animation:launch-splash-failsafe .4s ease-in 8s forwards}
.launch-splash.is-leaving{pointer-events:none;animation:launch-splash-out ${LAUNCH_SPLASH_EXIT_MS}ms cubic-bezier(.55,0,1,.45) forwards}
.launch-splash__frame{position:relative;display:flex;align-items:center;justify-content:center;width:132px;height:132px;margin-bottom:28px}
.launch-splash.is-leaving .launch-splash__frame{transform:scale(1.12);transition:transform ${LAUNCH_SPLASH_EXIT_MS}ms cubic-bezier(.55,0,1,.45)}
.launch-splash__emblem{position:relative;width:132px;height:132px;object-fit:contain;animation:launch-splash-pop .6s cubic-bezier(.34,1.56,.64,1) both}
.launch-splash__ripple{position:absolute;inset:0;border:2px solid rgb(var(--primary-600));border-radius:50%;opacity:0;animation:launch-splash-ripple 1.8s cubic-bezier(.33,1,.68,1) .5s infinite}
.launch-splash__ripple--late{animation-delay:1.4s}
.launch-splash__title{margin:0;font-size:28px;font-weight:700;line-height:1.2;letter-spacing:-.4px;color:#101828;text-align:center;animation:launch-splash-rise .45s cubic-bezier(.33,1,.68,1) .35s both}
.launch-splash__subtitle{display:flex;align-items:center;gap:10px;margin-top:8px;font-size:13px;font-weight:600;letter-spacing:1.2px;text-transform:uppercase;color:#576274;animation:launch-splash-rise .45s cubic-bezier(.33,1,.68,1) .45s both}
.launch-splash__rule{width:16px;height:2px;border-radius:1px;background:rgb(var(--primary-600))}
.launch-splash__track{position:absolute;bottom:calc(56px + env(safe-area-inset-bottom));width:140px;height:3px;overflow:hidden;border-radius:2px;background:#F2F4F7}
.launch-splash__bar{width:48px;height:3px;border-radius:2px;background:rgb(var(--primary-600));animation:launch-splash-progress 1.1s ease-in-out infinite}
@keyframes launch-splash-pop{from{opacity:0;transform:scale(.85)}to{opacity:1;transform:scale(1)}}
@keyframes launch-splash-rise{from{opacity:0;transform:translateY(12px)}to{opacity:1;transform:none}}
@keyframes launch-splash-ripple{0%{opacity:0;transform:scale(1)}15%{opacity:.35}100%{opacity:0;transform:scale(1.7)}}
@keyframes launch-splash-progress{from{transform:translateX(-48px)}to{transform:translateX(140px)}}
@keyframes launch-splash-out{to{opacity:0}}
@keyframes launch-splash-failsafe{to{opacity:0;visibility:hidden}}
@media (prefers-reduced-motion:reduce){.launch-splash *{animation:none!important;transition:none!important}.launch-splash__ripple,.launch-splash__track{display:none}}
`;

/** Where the splash is in its life: on screen, fading out, or removed. */
type Phase = "showing" | "leaving" | "gone";

type LaunchSplashProps = {
  /** From the root loader: true when this browser session has not seen it. */
  show: boolean;
  /** The instance's name and icon. */
  branding: InstanceBranding;
};

/**
 * Remembers for the rest of the browser session that the splash was shown.
 * A session cookie (no expiry), so a new browser session shows it again.
 */
function rememberSplashShown() {
  const secure = window.location.protocol === "https:" ? "; Secure" : "";
  document.cookie = `${LAUNCH_SPLASH_COOKIE}=1; path=/; SameSite=Lax${secure}`;
}

/**
 * The launch splash overlay. Renders nothing when `show` is false.
 */
export function LaunchSplash({ show, branding }: LaunchSplashProps) {
  const { t } = useTranslation();
  const nonce = useNonce();
  // Seeded once: the loader flips `show` to false on later requests, which
  // must not cut a splash short mid-animation.
  const [phase, setPhase] = useState<Phase>(show ? "showing" : "gone");

  useEffect(() => {
    if (phase === "gone") return;

    if (phase === "leaving") {
      const timer = window.setTimeout(
        () => setPhase("gone"),
        LAUNCH_SPLASH_EXIT_MS
      );
      return () => window.clearTimeout(timer);
    }

    // Hydrated: the page is usable from here on.
    rememberSplashShown();
    if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
      setPhase("gone");
      return;
    }
    // performance.now() counts from navigation start, so a slow hydration
    // does not add to the time the splash has already been on screen.
    const timer = window.setTimeout(
      () => setPhase("leaving"),
      Math.max(0, LAUNCH_SPLASH_MIN_VISIBLE_MS - performance.now())
    );
    return () => window.clearTimeout(timer);
  }, [phase]);

  if (phase === "gone") return null;

  return (
    <>
      <style nonce={nonce}>{LAUNCH_SPLASH_STYLES}</style>
      <div
        className={
          phase === "leaving" ? "launch-splash is-leaving" : "launch-splash"
        }
        role="progressbar"
        aria-label={t("shared.launchSplash.loading", {
          appName: branding.appName,
        })}
      >
        <div className="launch-splash__frame" aria-hidden="true">
          <span className="launch-splash__ripple" />
          <span className="launch-splash__ripple launch-splash__ripple--late" />
          <img
            className="launch-splash__emblem"
            src={branding.iconUrl}
            alt=""
          />
        </div>
        <p className="launch-splash__title" aria-hidden="true">
          {branding.appName}
        </p>
        {branding.instanceName ? (
          <div className="launch-splash__subtitle" aria-hidden="true">
            <span className="launch-splash__rule" />
            <span>{branding.instanceName}</span>
            <span className="launch-splash__rule" />
          </div>
        ) : null}
        <div className="launch-splash__track" aria-hidden="true">
          <div className="launch-splash__bar" />
        </div>
      </div>
    </>
  );
}
