/**
 * RCD V2 Sign-in Cancelled (`/auth/rcd/cancel`)
 *
 * RCD V2 sends people here when they choose to go on with the workspace PIN, or
 * with `failed=1` when it could not sign them in. A scanned item opens its PIN page; anything else opens the login page.
 *
 * @see {@link file://./auth.rcd.tsx}
 */
import type { LoaderFunctionArgs } from "react-router";
import { redirect } from "react-router";

import {
  clearRcdReturnTo,
  qrPinPath,
  readRcdReturnTo,
} from "~/modules/auth/rcd-return.server";

export async function loader({ request }: LoaderFunctionArgs) {
  const returnTo = await readRcdReturnTo(request);
  const failed = new URL(request.url).searchParams.get("failed") === "1";
  const login = returnTo
    ? `/login?${new URLSearchParams({ redirectTo: returnTo }).toString()}`
    : "/login";

  return redirect(qrPinPath(returnTo, { failed }) ?? login, {
    headers: [
      ["Set-Cookie", await clearRcdReturnTo()],
      ["Cache-Control", "no-store"],
    ],
  });
}
