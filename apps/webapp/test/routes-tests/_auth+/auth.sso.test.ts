// @vitest-environment node
/**
 * `/auth/sso` RCD V2 handoff callback route.
 *
 * Pins the feature flag gate (404 before touching the token), the missing-token
 * 400, and that a verified login sets the RCD session and redirects with
 * no-store.
 *
 * @see {@link file://./../../../app/routes/_auth+/auth.sso.tsx}
 */
import { assertIsDataWithResponseInit } from "@helpers/assertions";
import { createLoaderArgs } from "@mocks/remix";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({
  enableRcdV2Sso: false,
  disablePersonalWorkspace: false,
}));

// why: pin the opt-in flag per test without reloading the config module.
vi.mock("~/config/shelf.config", () => ({ config: state }));

const rcdMocks = vi.hoisted(() => ({
  verifyRcdV2Token: vi.fn(),
  resolveRcdV2User: vi.fn(),
  createRcdV2Session: vi.fn(),
  syncRcdDepartmentWorkspaces: vi.fn(),
  setRcdLandingOrganization: vi.fn(),
}));

// why: the RCD service makes an outbound verify call and database writes; the
// route's contract is what it does with their answers.
vi.mock("~/modules/auth/rcd-sso.server", () => rcdMocks);

// why: the mobile bridge hits Supabase admin APIs and persists a code; here
// only which user/challenge the route bridges, and the returned deeplink,
// matter (bridge internals are covered by rcd-mobile-session.server.test.ts).
const rcdMobileMocks = vi.hoisted(() => ({
  createRcdMobileAuthCode: vi.fn(),
}));
vi.mock("~/modules/auth/rcd-mobile-session.server", () => rcdMobileMocks);

const mobileSsoMocks = vi.hoisted(() => ({
  deleteExpiredMobileAuthCodes: vi.fn(),
}));
vi.mock("~/modules/auth/mobile-sso.server", () => mobileSsoMocks);

// why: importing the route pulls the Prisma client transitively; this route's
// data access is behind the mocked service above.
vi.mock("~/database/db.server", () => ({ db: {} }));

const memberships = vi.hoisted(() => ({ getUserOrganizations: vi.fn() }));
// why: reads the caller's memberships from the database.
vi.mock("~/modules/organization/service.server", () => memberships);

const { loader } = await import("~/routes/_auth+/auth.sso");
const { setSelectedOrganizationIdCookie } = await import(
  "~/modules/organization/context.server"
);
const { serializeRcdReturnTo } = await import(
  "~/modules/auth/rcd-return.server"
);

const claims = {
  sub: "42",
  email: "jane@example.com",
};
const resolvedUser = { id: "user-1", email: "jane@example.com" };
const rcdSession = {
  provider: "rcd" as const,
  userId: "user-1",
  email: "jane@example.com",
  expiresAt: 9_999_999_999,
};
const MOBILE_CODE_CHALLENGE = "a".repeat(43);

function mobileUrl(codeChallenge = MOBILE_CODE_CHALLENGE) {
  return `http://localhost/auth/sso?token=one-time-token&platform=mobile&code_challenge=${encodeURIComponent(
    codeChallenge
  )}`;
}

async function runLoader({
  url = "http://localhost/auth/sso",
  setSession = vi.fn(),
  returnTo,
  workspace,
}: {
  /** The workspace selected in this browser before the sign-in. */
  workspace?: string;
  url?: string;
  /** Path kept in the return cookie, as `/auth/rcd` stores it. */
  returnTo?: string;
  setSession?: ReturnType<typeof vi.fn>;
} = {}) {
  try {
    const cookie = [
      returnTo ? await serializeRcdReturnTo(returnTo) : "",
      workspace ? await setSelectedOrganizationIdCookie(workspace) : "",
    ]
      .filter(Boolean)
      .map((header) => header.split(";")[0])
      .join("; ");
    const result = await loader(
      createLoaderArgs({
        request: new Request(url, { headers: { Cookie: cookie } }),
        context: { setSession } as never,
      })
    );
    return { result, setSession, error: null };
  } catch (error) {
    return { result: null, setSession, error };
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  state.enableRcdV2Sso = false;
  rcdMocks.verifyRcdV2Token.mockResolvedValue(claims);
  rcdMocks.resolveRcdV2User.mockResolvedValue(resolvedUser);
  rcdMocks.createRcdV2Session.mockReturnValue(rcdSession);
  rcdMocks.syncRcdDepartmentWorkspaces.mockResolvedValue({
    organizations: [],
    landingOrganizationId: null,
  });
  rcdMocks.setRcdLandingOrganization.mockResolvedValue(undefined);
  rcdMobileMocks.createRcdMobileAuthCode.mockResolvedValue("plain-code");
  mobileSsoMocks.deleteExpiredMobileAuthCodes.mockResolvedValue(0);
});

describe("/auth/sso", () => {
  it("returns 404 without reading or verifying the token when the feature is off", async () => {
    const { error } = await runLoader({
      url: "http://localhost/auth/sso?token=secret-token",
    });

    assertIsDataWithResponseInit(error);
    expect(error.init?.status).toBe(404);
    expect(rcdMocks.verifyRcdV2Token).not.toHaveBeenCalled();
    expect(rcdMocks.resolveRcdV2User).not.toHaveBeenCalled();
  });

  it("returns 400 when the token is missing", async () => {
    state.enableRcdV2Sso = true;

    const { error } = await runLoader();

    assertIsDataWithResponseInit(error);
    expect(error.init?.status).toBe(400);
    expect(rcdMocks.verifyRcdV2Token).not.toHaveBeenCalled();
  });

  it("verifies the token, resolves the user, sets the session and redirects with no-store", async () => {
    state.enableRcdV2Sso = true;

    const {
      result: response,
      setSession,
      error,
    } = await runLoader({
      url: "http://localhost/auth/sso?token=one-time-token",
    });

    expect(error).toBeNull();
    expect(rcdMocks.verifyRcdV2Token).toHaveBeenCalledWith("one-time-token");
    expect(rcdMocks.resolveRcdV2User).toHaveBeenCalledWith({
      claims,
      formatPrefs: expect.any(Object),
    });
    expect(rcdMocks.createRcdV2Session).toHaveBeenCalledWith(resolvedUser);
    expect(setSession).toHaveBeenCalledWith(rcdSession);
    expect(rcdMocks.syncRcdDepartmentWorkspaces).toHaveBeenCalledWith({
      userId: resolvedUser.id,
      claims,
    });
    expect(response).toBeInstanceOf(Response);
    expect((response as Response).status).toBe(302);
    expect((response as Response).headers.get("Location")).toBe("/");
    expect((response as Response).headers.get("Cache-Control")).toBe(
      "no-store"
    );
    expect((response as Response).headers.get("Set-Cookie")).toBeNull();
  });

  it("sets the selected-organization-id cookie to the landing department workspace", async () => {
    state.enableRcdV2Sso = true;
    rcdMocks.syncRcdDepartmentWorkspaces.mockResolvedValue({
      organizations: [
        {
          id: "org-athens",
          departmentId: "1",
          name: "Athens",
          role: "missionAdmin",
          organizationRole: "ADMIN",
        },
      ],
      landingOrganizationId: "org-athens",
    });

    const { result: response, error } = await runLoader({
      url: "http://localhost/auth/sso?token=one-time-token",
    });

    expect(error).toBeNull();
    expect((response as Response).status).toBe(302);
    expect((response as Response).headers.get("Location")).toBe("/");
    expect((response as Response).headers.get("Set-Cookie")).toContain(
      "selected-organization-id="
    );
  });

  it("returns 401 when verification rejects", async () => {
    state.enableRcdV2Sso = true;
    const { ShelfError } = await import("~/utils/error");
    rcdMocks.verifyRcdV2Token.mockRejectedValue(
      new ShelfError({
        cause: null,
        status: 401,
        title: "Sign-in failed",
        message: "This sign-in link is invalid or has expired.",
        label: "Auth",
        shouldBeCaptured: false,
      })
    );

    const { error } = await runLoader({
      url: "http://localhost/auth/sso?token=bad-token",
    });

    assertIsDataWithResponseInit(error);
    expect(error.init?.status).toBe(401);
  });

  describe("returning to the page that asked for the sign-in", () => {
    const url = "http://localhost/auth/sso?token=one-time-token";

    it("returns a first-time user to the scanned QR once their workspaces exist", async () => {
      state.enableRcdV2Sso = true;
      const order: string[] = [];
      rcdMocks.resolveRcdV2User.mockImplementation(() => {
        order.push("account");
        return Promise.resolve({ id: "new-user", email: "new@example.com" });
      });
      rcdMocks.syncRcdDepartmentWorkspaces.mockImplementation(() => {
        order.push("workspaces");
        return Promise.resolve({
          organizations: [],
          landingOrganizationId: "org-patra",
        });
      });

      const { result, setSession } = await runLoader({
        url,
        returnTo: "/qr/abc",
      });

      const response = result as Response;
      expect(order).toEqual(["account", "workspaces"]);
      expect(setSession).toHaveBeenCalled();
      expect(response.headers.get("Location")).toBe("/qr/abc");
      expect(response.headers.get("Set-Cookie")).toMatch(
        /__rcdReturnTo=;.*Max-Age=0/
      );
    });

    it.each([
      ["keeps the workspace they were working in", "org-other", false],
      ["leaves a workspace they do not belong to", "org-foreign", true],
      ["selects their department's when none was selected", undefined, true],
    ])("%s", async (_name, workspace, switches) => {
      state.enableRcdV2Sso = true;
      memberships.getUserOrganizations.mockResolvedValue([
        { organizationId: "org-patra" },
        { organizationId: "org-other" },
      ]);
      rcdMocks.syncRcdDepartmentWorkspaces.mockResolvedValue({
        organizations: [],
        landingOrganizationId: "org-patra",
      });

      const { result } = await runLoader({
        url,
        returnTo: "/scanner",
        workspace,
      });

      const cookies = (result as Response).headers.get("Set-Cookie") ?? "";
      expect(cookies.includes("selected-organization-id=")).toBe(switches);
    });

    it("sends a failed scan sign-in to the PIN page instead of an error", async () => {
      state.enableRcdV2Sso = true;
      rcdMocks.verifyRcdV2Token.mockRejectedValue(new Error("expired"));

      const { result, error } = await runLoader({ url, returnTo: "/qr/abc" });

      expect(error).toBeNull();
      expect((result as Response).headers.get("Location")).toBe(
        "/qr/abc?pin=1&rcdError=1"
      );
    });

    it("keeps the error page when no item was scanned", async () => {
      state.enableRcdV2Sso = true;
      rcdMocks.verifyRcdV2Token.mockRejectedValue(new Error("expired"));

      const { error } = await runLoader({ url, returnTo: "/assets" });

      assertIsDataWithResponseInit(error);
    });

    it("leaves the companion sign-in alone", async () => {
      state.enableRcdV2Sso = true;

      const { result } = await runLoader({
        url: mobileUrl(),
        returnTo: "/qr/abc",
      });

      assertIsDataWithResponseInit(result);
      const headers = new Headers(
        (result as { init?: ResponseInit }).init?.headers
      );
      expect(headers.get("set-cookie")).toBeNull();
    });
  });

  describe("companion app (platform=mobile)", () => {
    it.each([
      ["missing", ""],
      ["too short", "a".repeat(42)],
      ["too long", "a".repeat(44)],
      ["with an invalid character", `${"a".repeat(42)}+`],
    ])(
      "refuses a %s code challenge with 400 before verifying the token",
      async (_label, challenge) => {
        state.enableRcdV2Sso = true;

        const { error } = await runLoader({ url: mobileUrl(challenge) });

        assertIsDataWithResponseInit(error);
        expect(error.init?.status).toBe(400);
        expect(rcdMocks.verifyRcdV2Token).not.toHaveBeenCalled();
        expect(rcdMocks.resolveRcdV2User).not.toHaveBeenCalled();
        expect(rcdMobileMocks.createRcdMobileAuthCode).not.toHaveBeenCalled();
      }
    );

    it("refuses a mobile login with no code_challenge parameter at all", async () => {
      state.enableRcdV2Sso = true;

      const { error } = await runLoader({
        url: "http://localhost/auth/sso?token=one-time-token&platform=mobile",
      });

      assertIsDataWithResponseInit(error);
      expect(error.init?.status).toBe(400);
      expect(rcdMocks.verifyRcdV2Token).not.toHaveBeenCalled();
    });

    it("mints a PKCE-bound code and returns a no-store deeplink without a web session or cookies", async () => {
      state.enableRcdV2Sso = true;
      rcdMocks.syncRcdDepartmentWorkspaces.mockResolvedValue({
        organizations: [
          {
            id: "org-athens",
            departmentId: "1",
            name: "Athens",
            role: "missionAdmin",
            organizationRole: "ADMIN",
          },
        ],
        landingOrganizationId: "org-athens",
      });

      const {
        result: response,
        setSession,
        error,
      } = await runLoader({ url: mobileUrl() });

      expect(error).toBeNull();
      expect(setSession).not.toHaveBeenCalled();
      expect(rcdMocks.createRcdV2Session).not.toHaveBeenCalled();
      expect(rcdMocks.verifyRcdV2Token).toHaveBeenCalledWith("one-time-token");
      expect(rcdMocks.resolveRcdV2User).toHaveBeenCalledWith({
        claims,
        formatPrefs: expect.any(Object),
      });
      expect(rcdMocks.syncRcdDepartmentWorkspaces).toHaveBeenCalledWith({
        userId: resolvedUser.id,
        claims,
      });
      expect(rcdMocks.setRcdLandingOrganization).toHaveBeenCalledWith(
        resolvedUser.id,
        "org-athens"
      );
      expect(rcdMobileMocks.createRcdMobileAuthCode).toHaveBeenCalledWith({
        user: resolvedUser,
        codeChallenge: MOBILE_CODE_CHALLENGE,
      });
      expect(mobileSsoMocks.deleteExpiredMobileAuthCodes).toHaveBeenCalledTimes(
        1
      );

      assertIsDataWithResponseInit(response);
      expect((response as { data: unknown }).data).toEqual({
        error: null,
        deeplink: "shelf://auth-callback?code=plain-code",
      });
      const headers = new Headers(
        (response as { init?: ResponseInit }).init?.headers
      );
      expect(headers.get("cache-control")).toBe("no-store");
      expect(headers.get("set-cookie")).toBeNull();
    });

    it("does not persist a landing organization when the login has no departments", async () => {
      state.enableRcdV2Sso = true;

      const { result, error } = await runLoader({ url: mobileUrl() });

      expect(error).toBeNull();
      expect(rcdMocks.setRcdLandingOrganization).not.toHaveBeenCalled();
      assertIsDataWithResponseInit(result);
      expect((result as { data: { deeplink: string } }).data.deeplink).toBe(
        "shelf://auth-callback?code=plain-code"
      );
    });

    it("bounces errors back to the app as an error deeplink with no-store", async () => {
      state.enableRcdV2Sso = true;
      const { ShelfError } = await import("~/utils/error");
      const message =
        "This sign-in link is invalid or has expired. Please return to RCD V2 and try again.";
      rcdMocks.verifyRcdV2Token.mockRejectedValue(
        new ShelfError({
          cause: null,
          status: 401,
          title: "Sign-in failed",
          message,
          label: "Auth",
          shouldBeCaptured: false,
        })
      );

      const {
        result: response,
        setSession,
        error,
      } = await runLoader({ url: mobileUrl() });

      expect(error).toBeNull();
      expect(setSession).not.toHaveBeenCalled();
      expect(rcdMobileMocks.createRcdMobileAuthCode).not.toHaveBeenCalled();
      assertIsDataWithResponseInit(response);
      expect((response as { data: unknown }).data).toEqual({
        error: null,
        deeplink: `shelf://auth-callback?error=${encodeURIComponent(message)}`,
      });
      const headers = new Headers(
        (response as { init?: ResponseInit }).init?.headers
      );
      expect(headers.get("cache-control")).toBe("no-store");
      expect(headers.get("set-cookie")).toBeNull();
    });
  });
});
