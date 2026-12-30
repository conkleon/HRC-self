/**
 * RCD V2 Sign-in Start (`/auth/rcd?redirectTo=...&pin=1`)
 *
 * Remembers the wanted page and leaves for RCD V2, which returns to `/auth/sso`
 * with a one-time token, or to `/auth/rcd/cancel`. Someone with a live RCD V2
 * session passes through without seeing a page. While RCD V2 is down the visitor
 * stays here, on the PIN page of a scanned item or on the login page.
 *
 * @see {@link file://./../../modules/auth/rcd-return.server.ts}
 */
import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

import {
  isRcdReachable,
  isRcdSignInAvailable,
  qrPinPath,
  serializeRcdReturnTo,
} from "~/modules/auth/rcd-return.server";
import { RCD_V2_WEB_URL } from "~/utils/env";
import { safeRedirect } from "~/utils/http.server";

export async function loader({ request, context }: LoaderFunctionArgs) {
  const url = new URL(request.url);
  const redirectTo = safeRedirect(url.searchParams.get("redirectTo"));

  if (context.isAuthenticated) return redirect(redirectTo);

  const loginPath = `/login?${new URLSearchParams({ redirectTo }).toString()}`;
  if (!isRcdSignInAvailable()) return redirect(loginPath);
  if (!(await isRcdReachable())) {
    return redirect(qrPinPath(redirectTo, { failed: true }) ?? loginPath);
  }

  const start = new URL("/api/auth/sso/start", RCD_V2_WEB_URL);
  start.searchParams.set("target", "assets");
  if (url.searchParams.get("pin") === "1") start.searchParams.set("pin", "1");

  return redirect(start.toString(), {
    headers: [
      ["Set-Cookie", await serializeRcdReturnTo(redirectTo)],
      ["Cache-Control", "no-store"],
    ],
  });
}
