import { useEffect } from "react";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { data, redirect, useLoaderData } from "react-router";
import { config } from "~/config/shelf.config";
import { deleteExpiredMobileAuthCodes } from "~/modules/auth/mobile-sso.server";
import { createRcdMobileAuthCode } from "~/modules/auth/rcd-mobile-session.server";
import {
  clearRcdReturnTo,
  qrPinPath,
  readRcdReturnTo,
} from "~/modules/auth/rcd-return.server";
import {
  createRcdV2Session,
  resolveRcdV2User,
  setRcdLandingOrganization,
  syncRcdDepartmentWorkspaces,
  verifyRcdV2Token,
} from "~/modules/auth/rcd-sso.server";
import {
  getSelectedOrganizationIdCookie,
  setSelectedOrganizationIdCookie,
} from "~/modules/organization/context.server";
import { getUserOrganizations } from "~/modules/organization/service.server";
import { detectFormatPrefsForPersistence } from "~/utils/client-hints";
import { expireListPreferenceCookies, setCookie } from "~/utils/cookies.server";
import { makeShelfError, ShelfError } from "~/utils/error";
import { error, logException, payload } from "~/utils/http.server";

/** Custom-scheme deeplink the companion app registers and listens for. */
const MOBILE_CALLBACK_URL = "shelf://auth-callback";

/** S256 code challenge the companion app always sends (RFC 7636, 43 chars). */
const MOBILE_CODE_CHALLENGE_PATTERN = /^[A-Za-z0-9_-]{43}$/;

/**
 * Whether the workspace selected in this browser is one of the user's. Someone
 * returning to the page they were on keeps working in it.
 */
async function isInSelectedWorkspace(request: Request, userId: string) {
  const selectedId = await getSelectedOrganizationIdCookie(request);
  if (!selectedId) return false;
  const memberships = await getUserOrganizations({ userId });
  return memberships.some(
    ({ organizationId }) => organizationId === selectedId
  );
}

export async function loader({ request, context }: LoaderFunctionArgs) {
  if (!config.enableRcdV2Sso) {
    const reason = new ShelfError({
      cause: null,
      status: 404,
      title: "Not found",
      message: "This sign-in method is not available.",
      label: "Auth",
      shouldBeCaptured: false,
    });
    throw data(error(reason), { status: reason.status });
  }

  const url = new URL(request.url);
  const isMobile = url.searchParams.get("platform") === "mobile";
  const rawCodeChallenge = url.searchParams.get("code_challenge");

  // A companion sign-in MUST carry a well-formed PKCE challenge before any
  // token is verified: the native app hands the code back over the `shelf://`
  // custom scheme, so an unbound code would be a bearer token for a session.
  let mobileCodeChallenge: string | null = null;
  if (isMobile) {
    if (
      !rawCodeChallenge ||
      !MOBILE_CODE_CHALLENGE_PATTERN.test(rawCodeChallenge)
    ) {
      const reason = new ShelfError({
        cause: null,
        status: 400,
        title: "Sign-in not supported",
        message:
          "This sign-in request is missing a valid app challenge. Please update the RCD V2 app and try again.",
        label: "Auth",
        shouldBeCaptured: false,
      });
      throw data(error(reason), { status: reason.status });
    }
    mobileCodeChallenge = rawCodeChallenge;
  }

  // The page that asked for this sign-in. The companion has its own way back.
  const returnTo = isMobile ? null : await readRcdReturnTo(request);

  try {
    const token = url.searchParams.get("token");

    if (!token) {
      throw new ShelfError({
        cause: null,
        status: 400,
        title: "Sign-in failed",
        message: "The sign-in token is missing.",
        label: "Auth",
        shouldBeCaptured: false,
      });
    }

    const claims = await verifyRcdV2Token(token);
    const user = await resolveRcdV2User({
      claims,
      formatPrefs: detectFormatPrefsForPersistence(request),
    });

    // The companion app has no cookie jar: a web session cookie would be
    // meaningless and is deliberately not set on the mobile branch.
    if (!isMobile) {
      context.setSession(createRcdV2Session(user));
    }

    const { landingOrganizationId } = await syncRcdDepartmentWorkspaces({
      userId: user.id,
      claims,
    });

    if (mobileCodeChallenge) {
      if (landingOrganizationId) {
        await setRcdLandingOrganization(user.id, landingOrganizationId);
      }

      // Bridge the RCD Shelf account to a real Supabase session and hand the
      // app only the single-use PKCE-bound code.
      const code = await createRcdMobileAuthCode({
        user,
        codeChallenge: mobileCodeChallenge,
      });
      void deleteExpiredMobileAuthCodes().catch(() => undefined);

      return data(
        payload({
          deeplink: `${MOBILE_CALLBACK_URL}?code=${encodeURIComponent(code)}`,
        }),
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    const listPreferenceExpiries = await expireListPreferenceCookies(request, {
      event: "sign-in",
    });
    const headers: Array<[string, string]> = [
      ...listPreferenceExpiries,
      ["Cache-Control", "no-store"],
    ];

    if (
      landingOrganizationId &&
      !(returnTo && (await isInSelectedWorkspace(request, user.id)))
    ) {
      headers.push(
        setCookie(await setSelectedOrganizationIdCookie(landingOrganizationId))
      );
    }

    if (returnTo) {
      headers.push(["Set-Cookie", await clearRcdReturnTo()]);
    }

    return redirect(returnTo ?? "/", { headers });
  } catch (cause) {
    const reason = makeShelfError(cause);

    // Errors on the companion path go back to the app as a deeplink too, so
    // the system browser closes instead of stranding the user on an error page.
    if (isMobile) {
      logException(reason);
      return data(
        payload({
          deeplink: `${MOBILE_CALLBACK_URL}?error=${encodeURIComponent(
            reason.message
          )}`,
        }),
        { headers: { "Cache-Control": "no-store" } }
      );
    }

    // Someone holding a scanned item can still go on with the PIN.
    const pinPath = qrPinPath(returnTo, { failed: true });
    if (pinPath) {
      logException(reason);
      return redirect(pinPath, {
        headers: [
          ["Set-Cookie", await clearRcdReturnTo()],
          ["Cache-Control", "no-store"],
        ],
      });
    }

    throw data(error(reason), { status: reason.status });
  }
}

export const meta: MetaFunction = () => [{ title: "Signing in" }];

export default function RcdSsoCallback() {
  const loaderData = useLoaderData<typeof loader>();
  const deeplink =
    loaderData &&
    typeof loaderData === "object" &&
    "deeplink" in loaderData &&
    typeof (loaderData as { deeplink?: unknown }).deeplink === "string"
      ? (loaderData as { deeplink: string }).deeplink
      : null;

  // Once the server returns a deeplink, bounce back into the app (same pattern
  // as the mobile OAuth callback).
  useEffect(() => {
    if (deeplink) {
      window.location.href = deeplink;
    }
  }, [deeplink]);

  return null;
}
