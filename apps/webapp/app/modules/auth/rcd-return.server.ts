/**
 * RCD V2 Sign-in: Where To Return
 *
 * A page that needs a signed-in user sends them to `/auth/rcd`. The page they
 * wanted is kept here, in a short-lived signed cookie, and never travels through
 * RCD V2, so neither site can be used to redirect people elsewhere.
 *
 * @see {@link file://./../../routes/_auth+/auth.rcd.tsx} leaves for RCD V2
 * @see {@link file://./../../routes/_auth+/auth.sso.tsx} returns signed in
 * @see {@link file://./../../routes/_auth+/auth.rcd_.cancel.tsx} returns without
 */
import { createCookie } from "react-router";

import { config } from "~/config/shelf.config";
import {
  NODE_ENV,
  RCD_V2_SSO_VERIFY_URL,
  RCD_V2_WEB_URL,
  SESSION_SECRET,
} from "~/utils/env";
import { safeRedirect } from "~/utils/http.server";

/** Long enough to look up a password; short enough not to surprise anyone later. */
const RETURN_TO_SECONDS = 30 * 60;

const returnToCookie = createCookie("__rcdReturnTo", {
  httpOnly: true,
  path: "/",
  sameSite: "lax",
  secrets: [SESSION_SECRET],
  secure: NODE_ENV === "production",
  maxAge: RETURN_TO_SECONDS,
});

/**
 * Whether people can be sent to RCD V2 to sign in.
 *
 * @returns True when the integration is on and RCD V2 has an https address
 */
export function isRcdSignInAvailable(): boolean {
  return (
    config.enableRcdV2Sso && Boolean(RCD_V2_WEB_URL?.startsWith("https://"))
  );
}

/** How long to wait for RCD V2 before keeping the visitor here. */
const REACHABILITY_TIMEOUT_MS = 2000;
/** How long an answer is reused, so a burst of scans asks once. */
const REACHABILITY_CACHE_MS = 30_000;
let reachability: { checkedAt: number; result: Promise<boolean> } | null = null;

/** Asks RCD V2's sign-in address, which redirects when it works. */
async function probeRcd(): Promise<boolean> {
  try {
    // The address this server already uses for RCD V2; the public one may not
    // be reachable from inside the deployment.
    const url = new URL(
      "/api/auth/sso/start?target=assets",
      RCD_V2_SSO_VERIFY_URL || RCD_V2_WEB_URL
    );
    const response = await fetch(url, {
      redirect: "manual",
      signal: AbortSignal.timeout(REACHABILITY_TIMEOUT_MS),
    });
    return response.status === 302;
  } catch {
    return false;
  }
}

/**
 * Whether RCD V2 can sign someone in right now. A browser sent to a site that
 * is down cannot come back, and would miss the workspace PIN.
 */
export function isRcdReachable(): Promise<boolean> {
  const now = Date.now();
  if (!reachability || now - reachability.checkedAt > REACHABILITY_CACHE_MS) {
    reachability = { checkedAt: now, result: probeRcd() };
  }
  return reachability.result;
}

/** Forgets the cached answer between tests. */
export function resetRcdReachabilityForTests(): void {
  reachability = null;
}

/**
 * The path that signs someone in through RCD V2 and brings them back.
 *
 * Load it as a full page: it redirects to another site.
 *
 * @param redirectTo - The page to open once signed in
 * @param options.offerPin - Offer the workspace PIN on the RCD V2 login page
 * @returns A local path
 */
export function rcdSignInPath(
  redirectTo: string,
  { offerPin = false }: { offerPin?: boolean } = {}
): string {
  const search = new URLSearchParams({
    redirectTo,
    ...(offerPin ? { pin: "1" } : {}),
  });
  return `/auth/rcd?${search.toString()}`;
}

/**
 * Builds the Set-Cookie header that remembers the page to return to.
 *
 * @param path - The wanted page; anything off this site, and any `/api/`
 *   address, becomes `/`
 */
export function serializeRcdReturnTo(path: string): Promise<string> {
  const target = safeRedirect(path);
  return returnToCookie.serialize(target.startsWith("/api/") ? "/" : target);
}

/**
 * Reads the remembered page.
 *
 * @returns A path on this site, or null when nothing valid is remembered
 */
export async function readRcdReturnTo(
  request: Request
): Promise<string | null> {
  const value: unknown = await returnToCookie.parse(
    request.headers.get("Cookie")
  );
  return typeof value === "string" && value ? safeRedirect(value) : null;
}

/** Builds the Set-Cookie header that forgets the remembered page. */
export function clearRcdReturnTo(): Promise<string> {
  return returnToCookie.serialize("", { maxAge: 0 });
}

/**
 * The PIN way into a scanned QR, for when the RCD V2 sign-in did not happen.
 * `pin=1` keeps the scan from being sent to RCD V2 again.
 *
 * @param returnTo - The remembered page
 * @param options.failed - Tell the visitor that the sign-in failed
 * @returns A path, or null when the remembered page is not a scanned QR
 */
export function qrPinPath(
  returnTo: string | null,
  { failed = false }: { failed?: boolean } = {}
): string | null {
  const qrPath = returnTo?.match(/^\/qr\/[A-Za-z0-9_-]+(?=$|\?)/)?.[0];
  if (!qrPath) return null;
  return `${qrPath}?pin=1${failed ? "&rcdError=1" : ""}`;
}
