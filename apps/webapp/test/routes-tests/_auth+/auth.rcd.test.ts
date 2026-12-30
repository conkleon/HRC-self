// @vitest-environment node
/**
 * Leaving for RCD V2 (`/auth/rcd`) and coming back without signing in
 * (`/auth/rcd/cancel`).
 *
 * @see {@link file://./../../../app/routes/_auth+/auth.rcd.tsx}
 * @see {@link file://./../../../app/routes/_auth+/auth.rcd_.cancel.tsx}
 */
import { createLoaderArgs } from "@mocks/remix";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ enableRcdV2Sso: true }));

// why: pin the opt-in flag per test without reloading the config module.
vi.mock("~/config/shelf.config", () => ({ config: state }));
// why: the RCD address comes from the deployment's environment.
vi.mock("~/utils/env", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  RCD_V2_WEB_URL: "https://rcd.test/",
  RCD_V2_SSO_VERIFY_URL: "http://rcd-internal/api/auth/sso/verify",
}));

const { loader: start } = await import("~/routes/_auth+/auth.rcd");
const { loader: cancel } = await import("~/routes/_auth+/auth.rcd_.cancel");
const { readRcdReturnTo, resetRcdReachabilityForTests, serializeRcdReturnTo } =
  await import("~/modules/auth/rcd-return.server");

const args = (url: string, { cookie = "", signedIn = false } = {}) =>
  createLoaderArgs({
    request: new Request(url, { headers: { Cookie: cookie } }),
    context: { isAuthenticated: signedIn } as never,
  });

const stored = (response: Response) =>
  readRcdReturnTo(
    new Request("http://localhost/", {
      headers: {
        Cookie: response.headers.get("Set-Cookie")?.split(";")[0] ?? "",
      },
    })
  );

// why: asks RCD V2 over the network whether it is up.
const fetchMock = vi.fn();

beforeEach(() => {
  state.enableRcdV2Sso = true;
  resetRcdReachabilityForTests();
  fetchMock.mockReset().mockResolvedValue({ status: 302 });
  vi.stubGlobal("fetch", fetchMock);
});

describe("/auth/rcd", () => {
  it("remembers the page and leaves for RCD", async () => {
    const response = (await start(
      args("http://localhost/auth/rcd?redirectTo=%2Fqr%2Fabc&pin=1")
    )) as Response;
    expect(response.headers.get("Location")).toBe(
      "https://rcd.test/api/auth/sso/start?target=assets&pin=1"
    );
    expect(await stored(response)).toBe("/qr/abc");
    expect(response.headers.get("Cache-Control")).toBe("no-store");
  });

  it("does not offer the PIN unless asked", async () => {
    const response = (await start(
      args("http://localhost/auth/rcd?redirectTo=%2Fassets")
    )) as Response;
    expect(response.headers.get("Location")).toBe(
      "https://rcd.test/api/auth/sso/start?target=assets"
    );
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example"])(
    "forgets an address on another site (%s)",
    async (target) => {
      const response = (await start(
        args(
          `http://localhost/auth/rcd?redirectTo=${encodeURIComponent(target)}`
        )
      )) as Response;
      expect(await stored(response)).toBe("/");
    }
  );

  it("falls back to the login page when RCD sign-in is not set up", async () => {
    state.enableRcdV2Sso = false;
    const response = (await start(
      args("http://localhost/auth/rcd?redirectTo=%2Fassets")
    )) as Response;
    expect(response.headers.get("Location")).toBe(
      "/login?redirectTo=%2Fassets"
    );
  });

  it("goes straight to the page for someone already signed in", async () => {
    const response = (await start(
      args("http://localhost/auth/rcd?redirectTo=%2Fassets", { signedIn: true })
    )) as Response;
    expect(response.headers.get("Location")).toBe("/assets");
  });
});

describe("/auth/rcd while RCD is down", () => {
  const from = async (redirectTo: string) =>
    (
      (await start(
        args(
          `http://localhost/auth/rcd?redirectTo=${encodeURIComponent(
            redirectTo
          )}&pin=1`
        )
      )) as Response
    ).headers.get("Location");

  it.each([
    ["does not answer", () => fetchMock.mockRejectedValue(new Error("down"))],
    [
      "has no sign-in address yet",
      () => fetchMock.mockResolvedValue({ status: 404 }),
    ],
    ["answers an error", () => fetchMock.mockResolvedValue({ status: 502 })],
  ])("stays in Assets when RCD %s", async (_name, arrange) => {
    arrange();
    expect(await from("/qr/abc")).toBe("/qr/abc?pin=1&rcdError=1");
    expect(await from("/assets")).toBe("/login?redirectTo=%2Fassets");
  });

  it("asks once for a burst of scans", async () => {
    await from("/qr/abc");
    await from("/qr/def");
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(String(fetchMock.mock.calls[0][0])).toBe(
      "http://rcd-internal/api/auth/sso/start?target=assets"
    );
  });
});

describe("/auth/rcd/cancel", () => {
  const cancelFrom = async (path: string | null, search = "") => {
    const cookie = path ? (await serializeRcdReturnTo(path)).split(";")[0] : "";
    return (await cancel(
      args(`http://localhost/auth/rcd/cancel${search}`, { cookie })
    )) as Response;
  };

  it("opens the PIN page of the scanned item", async () => {
    const response = await cancelFrom("/qr/abc");
    expect(response.headers.get("Location")).toBe("/qr/abc?pin=1");
    expect(response.headers.get("Set-Cookie")).toMatch(/Max-Age=0/);
  });

  it("says so when RCD gave up", async () => {
    expect(
      (await cancelFrom("/qr/abc", "?failed=1")).headers.get("Location")
    ).toBe("/qr/abc?pin=1&rcdError=1");
  });

  it("never returns to an /api/ address", async () => {
    expect((await cancelFrom("/api/x")).headers.get("Location")).toBe(
      "/login?redirectTo=%2F"
    );
  });

  it("opens the login page for anything else", async () => {
    expect((await cancelFrom("/assets")).headers.get("Location")).toBe(
      "/login?redirectTo=%2Fassets"
    );
    expect((await cancelFrom(null)).headers.get("Location")).toBe("/login");
  });
});
