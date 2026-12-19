import type { ReactNode } from "react";
import { useEffect, useMemo, useSyncExternalStore } from "react";
import type { User } from "@prisma/client";
import nProgressStyles from "nprogress/nprogress.css?url";
import { I18nextProvider } from "react-i18next";
import type {
  LinksFunction,
  LoaderFunctionArgs,
  MetaFunction,
  ShouldRevalidateFunction,
} from "react-router";
import {
  Links,
  Meta,
  Outlet,
  Scripts,
  ScrollRestoration,
  useLoaderData,
  useMatches,
  useRouteLoaderData,
} from "react-router";
import { helpSiteUrl } from "~/utils/help-site";
import { ErrorContent } from "./components/errors";
import { LaunchSplash } from "./components/layout/launch-splash";
import BlockInteractions from "./components/layout/maintenance-mode";
import { SidebarTrigger } from "./components/layout/sidebar/sidebar";
import { Clarity } from "./components/marketing/clarity";
import { CloudflareWebAnalytics } from "./components/marketing/cloudflare-web-analytics";
import { PwaInstallPrompt } from "./components/pwa-install-prompt";
import { AnimationProvider } from "./components/shared/animation-provider";
import { Button } from "./components/shared/button";
import { TooltipProvider } from "./components/shared/tooltip";
import { db } from "./database/db.server";
import { useNprogress } from "./hooks/use-nprogress";
import { FALLBACK_LOCALE, resolveLocale } from "./i18n/config";
import type { AppLocale } from "./i18n/config";
import "./i18n/global";
import { createI18n } from "./i18n/instance";
import { DEFAULT_INSTANCE_BRANDING } from "./modules/branding/instance-branding";
import { getInstanceBranding } from "./modules/branding/instance-branding.server";
import { detectAndPersistFormatPrefs } from "./modules/user/format-prefs.server";
import fontsStylesheetUrl from "./styles/fonts.css?url";
import globalStylesheetUrl from "./styles/global.css?url";
import nProgressCustomStyles from "./styles/nprogress.css?url";
import pmDocStylesheetUrl from "./styles/pm-doc.css?url";
import styles from "./tailwind.css?url";
import {
  BROWSER_SUPPORT_CHECK_SCRIPT,
  BROWSER_SUPPORT_GATE_STYLES,
  UNSUPPORTED_BROWSER_SCREEN_ID,
} from "./utils/browser-support";
import {
  ClientHintCheck,
  detectFormatPrefsForPersistence,
  getClientHint,
} from "./utils/client-hints";
import { getCookie } from "./utils/cookies.server";
import { resolveFormatPrefs } from "./utils/date-format";
import type { ResolvedFormatPrefs } from "./utils/date-format";
import { DEFAULT_LOCALE, getBrowserEnv, MAINTENANCE_MODE } from "./utils/env";
import { payload } from "./utils/http.server";
import {
  HYDRATION_FAILED_SCREEN_ID,
  HYDRATION_GATE_STYLES,
  HYDRATION_RELOAD_ATTRIBUTE,
  HYDRATION_WATCHDOG_SCRIPT,
  markHydrated,
} from "./utils/hydration-watchdog";
import {
  LAUNCH_SPLASH_COOKIE,
  shouldShowLaunchSplash,
} from "./utils/launch-splash";
import { useNonce } from "./utils/nonce-provider";
import { PWA_INSTALL_SCRIPT } from "./utils/pwa-install";
import { isAdmin } from "./utils/roles.server";
import { manifestHrefFor } from "./utils/route-manifest";
import { splashScreenLinks } from "./utils/splash-screen-links";

export interface RootData {
  env: typeof getBrowserEnv;
  user: User;
}

export const handle = {
  breadcrumb: () => <SidebarTrigger />,
};

export const links: LinksFunction = () => [
  ...splashScreenLinks,
  { rel: "stylesheet", href: styles },
  { rel: "stylesheet", href: fontsStylesheetUrl },
  { rel: "stylesheet", href: globalStylesheetUrl },
  { rel: "stylesheet", href: pmDocStylesheetUrl },
  { rel: "stylesheet", href: nProgressStyles },
  { rel: "stylesheet", href: nProgressCustomStyles },
];

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  {
    title: data?.branding.appName ?? DEFAULT_INSTANCE_BRANDING.appName,
  },
];

export const loader = async ({ request, context }: LoaderFunctionArgs) => {
  // Super admins bypass maintenance — best-effort. If the admin lookup
  // throws (no session, missing context.getSession, DB error during a
  // migration, etc.), fall through with admin=null so the loader still
  // returns a valid payload. Worst case: admin sees the maintenance
  // screen too. Best case: admin sees the app while users see maintenance.
  const admin = MAINTENANCE_MODE
    ? await isAdmin(context).catch(() => null)
    : null;

  const hints = getClientHint(request);

  // Resolve the acting user's formatting prefs ONCE per request and expose them
  // via requestInfo.formatPrefs — the single seam every date surface reads.
  // Session is optional: context.getSession() throws on auth/onboarding pages
  // (no user), so we tolerate that exactly like the admin lookup above and let
  // browser hints govern (today's behavior). `shouldRevalidate` (below)
  // snapshots this once per full navigation, and additionally re-runs right
  // after the user saves new format prefs so the snapshot never goes stale.
  let formatPrefs: ResolvedFormatPrefs;
  // UI language: the user's choice when signed in, else the instance default.
  let locale: AppLocale;
  try {
    const { userId } = context.getSession();
    const userPrefs = await db.user.findFirst({
      where: { id: userId },
      select: {
        dateFormat: true,
        timeFormat: true,
        weekStart: true,
        timeZone: true,
        locale: true,
      },
    });
    formatPrefs = resolveFormatPrefs(userPrefs, hints);
    locale = resolveLocale({
      userLocale: userPrefs?.locale,
      instanceDefault: DEFAULT_LOCALE,
    });

    // Lazy backfill: pre-existing users have null pref columns. Snapshot the
    // detected values once, fire-and-forget (mirrors recordMobileActivity).
    // `detectFormatPrefsForPersistence` nulls the timezone when the request has
    // no CH-time-zone cookie, so the fallback "UTC" is never stamped permanently
    // (see its doc + detectAndPersistFormatPrefs).
    if (
      userPrefs &&
      (userPrefs.dateFormat === null ||
        userPrefs.timeFormat === null ||
        userPrefs.weekStart === null ||
        userPrefs.timeZone === null)
    ) {
      detectAndPersistFormatPrefs(
        userId,
        userPrefs,
        detectFormatPrefsForPersistence(request)
      );
    }
  } catch {
    // No session / getSession unavailable / transient DB error → hints govern.
    formatPrefs = resolveFormatPrefs(null, hints);
    locale = resolveLocale({ instanceDefault: DEFAULT_LOCALE });
  }

  return payload({
    env: getBrowserEnv(),
    branding: getInstanceBranding(),
    // First page load of this browser session: render the launch splash.
    showLaunchSplash: shouldShowLaunchSplash(
      getCookie(LAUNCH_SPLASH_COOKIE, request.headers)
    ),
    maintenanceMode: MAINTENANCE_MODE && !admin,
    locale,
    requestInfo: {
      hints,
      formatPrefs,
    },
  });
};

/**
 * Root loader revalidation gate.
 *
 * The root loader snapshots the acting user's formatting prefs ONCE per full
 * navigation (every date surface reads `requestInfo.formatPrefs` from here), so
 * we normally opt OUT of per-navigation revalidation to avoid re-querying the
 * user on every client transition.
 *
 * The one exception: when the user SAVES new formatting preferences (the
 * `updateFormatPrefs` intent on the account-details.general action), the
 * snapshot would otherwise stay stale app-wide until a hard reload. For that
 * single mutation we opt back IN so the freshly-saved prefs propagate to every
 * date surface immediately.
 *
 * @param args.formData - The submitted form data (present for form
 *   submissions); `undefined` for plain GET navigations.
 * @returns `true` only after the format-prefs save, `false` otherwise.
 */
export const shouldRevalidate: ShouldRevalidateFunction = ({ formData }) =>
  formData?.get("intent") === "updateFormatPrefs";

/**
 * Subscribe/snapshot helpers for reading `navigator.cookieEnabled` via
 * `useSyncExternalStore`. `navigator.cookieEnabled` is a static boolean per
 * session — no actual change event exists — so `subscribe` is a no-op. Using
 * `useSyncExternalStore` (instead of `useEffect` + `useState`) lets us read the
 * browser value consistently without a flash-of-wrong-content on hydration.
 */
const subscribeCookieEnabled = () => () => {};
const getCookieEnabledSnapshot = () => navigator.cookieEnabled;
// On the server we optimistically assume cookies are enabled so children render;
// `suppressHydrationWarning` on the <body> absorbs any client-side mismatch.
const getCookieEnabledServerSnapshot = () => true;

export function Layout({ children }: { children: ReactNode }) {
  const data = useRouteLoaderData<typeof loader>("root");
  const branding = data?.branding ?? DEFAULT_INSTANCE_BRANDING;
  const locale = data?.locale ?? FALLBACK_LOCALE;
  // One instance per language: rebuilt only when the user switches.
  const i18n = useMemo(() => createI18n(locale), [locale]);
  const nonce = useNonce();
  // A page may link its own manifest (the self-service shortcut does)
  const manifestHref = manifestHrefFor(useMatches());
  const hasCookies = useSyncExternalStore(
    subscribeCookieEnabled,
    getCookieEnabledSnapshot,
    getCookieEnabledServerSnapshot
  );

  // Runs only once hydration has committed, which is what the watchdog in
  // <head> is waiting for.
  useEffect(() => {
    markHydrated();
  }, []);

  return (
    <html lang={locale} className="overflow-hidden">
      <head>
        <meta charSet="utf-8" />
        <meta name="viewport" content="width=device-width,initial-scale=1" />
        {/* why: iOS Smart App Banner must be rendered here in <head>, not via a
            route `meta` export. React Router renders the leaf route's meta
            (not a merge of root + leaf), and 150+ routes export their own
            meta, so a root-level descriptor would be dropped on the pages
            users actually visit. Placed in the shared document <head> it is
            present site-wide. Mobile Safari renders a native banner linking to
            the Shelf Companion App Store listing (id6765639874), or "Open" if
            installed. Apple-hosted, zero-maintenance, no CLS, no cookie. */}
        <meta name="apple-itunes-app" content="app-id=6765639874" />
        {/* why: a classic inline script runs even in browsers that cannot
            execute the module bundle, so they get the "browser out of date"
            screen below instead of a spinner. The inline style keeps that
            screen hidden until the script flags the document, without relying
            on a linked stylesheet. See `utils/browser-support.ts`. */}
        <style nonce={nonce}>{BROWSER_SUPPORT_GATE_STYLES}</style>
        <script
          nonce={nonce}
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: BROWSER_SUPPORT_CHECK_SCRIPT }}
        />
        {/* why: runs before any module script so it can see the bundle fail
            to load, which nothing inside the bundle can. Replaces a spinner
            that would never resolve with a reload screen. See
            `utils/hydration-watchdog.ts`. */}
        <style nonce={nonce}>{HYDRATION_GATE_STYLES}</style>
        <script
          nonce={nonce}
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: HYDRATION_WATCHDOG_SCRIPT }}
        />
        <ClientHintCheck nonce={nonce} />
        {/* why: `beforeinstallprompt` fires early and only once, so it must be
            captured before the module bundle loads. The script also registers
            the minimal service worker that makes the app installable. */}
        <script
          nonce={nonce}
          // eslint-disable-next-line react/no-danger
          dangerouslySetInnerHTML={{ __html: PWA_INSTALL_SCRIPT }}
        />
        <style data-fullcalendar />
        <Meta />
        {/* Favicon and brand palette come from the instance branding, so they
            render from loader data rather than the static `links` export. The
            palette follows <Links /> so it overrides the defaults in
            global.css. */}
        <link rel="icon" href={branding.faviconUrl} />
        <link rel="apple-touch-icon" href={branding.iconUrl} />
        <link rel="manifest" href={manifestHref} />
        <Links />
        <style nonce={nonce}>{branding.primaryCssVars}</style>
        <Clarity />
      </head>
      <body suppressHydrationWarning>
        <I18nextProvider i18n={i18n}>
          {/* Hidden by the inline gate styles in <head> and revealed when the
            inline check there flags the browser; hydration is skipped then. */}
          <div id={UNSUPPORTED_BROWSER_SCREEN_ID}>
            <BlockInteractions
              title="Your browser is out of date"
              content={`${branding.appName} needs a current browser. Please update your browser, or switch to the latest Chrome, Firefox, Edge or Safari.`}
              icon="x"
            />
          </div>

          {/* Hidden by the inline gate styles in <head> and revealed when the
            watchdog there sees the app fail to load. The button is wired by
            the watchdog, not React, because React never attached here. */}
          <div id={HYDRATION_FAILED_SCREEN_ID}>
            <BlockInteractions
              title={`${branding.appName} could not finish loading`}
              content="Part of the app did not download. This is usually a brief network problem, or a firewall or proxy blocking files from this site. Reloading normally fixes it."
              icon="x"
            >
              <Button
                type="button"
                variant="primary"
                width="full"
                className="mt-8"
                {...{ [HYDRATION_RELOAD_ATTRIBUTE]: "" }}
              >
                Reload
              </Button>
            </BlockInteractions>
          </div>

          <LaunchSplash
            show={data?.showLaunchSplash ?? false}
            branding={branding}
          />

          <noscript>
            <BlockInteractions
              title="JavaScript is disabled"
              content="This website requires JavaScript to be enabled to function properly. Please enable JavaScript or change browser and try again."
              icon="x"
            />
          </noscript>

          {hasCookies ? (
            // Single app-level TooltipProvider. Radix recommends wrapping the
            // app once and tolerates nested providers (they merge configs), but
            // hoisting avoids spinning up a provider per-row for high-frequency
            // chips like AssetCodeBadge. delayDuration matches the previous
            // per-chip default so tooltip timing doesn't change.
            <TooltipProvider delayDuration={100}>{children}</TooltipProvider>
          ) : (
            <BlockInteractions
              title="Cookies are disabled"
              content="This website requires cookies to be enabled to function properly. Please enable cookies and try again."
              icon="x"
            />
          )}

          <PwaInstallPrompt appName={branding.appName} />

          <ScrollRestoration />
          {/* why: SSR env injection must execute in the browser; React's `<script>{text}</script>` does not run. */}
          <script
            // eslint-disable-next-line react/no-danger
            dangerouslySetInnerHTML={{
              __html: `window.env = ${JSON.stringify(data?.env)}`,
            }}
          />
          <CloudflareWebAnalytics />
          <Scripts />
        </I18nextProvider>
      </body>
    </html>
  );
}

function App() {
  useNprogress();
  const { maintenanceMode } = useLoaderData<typeof loader>();

  return maintenanceMode ? (
    <BlockInteractions
      title={"Maintenance is being performed"}
      content={
        "Apologies, we’re down for scheduled maintenance. Please try again later."
      }
      cta={{
        to: helpSiteUrl("/blog-categories/updates-maintenance") ?? undefined,
        text: "Learn more",
      }}
      icon="tool"
    />
  ) : (
    <AnimationProvider>
      <Outlet />
    </AnimationProvider>
  );
}

export default App;

export const ErrorBoundary = () => <ErrorContent />;
