// @vitest-environment node
/**
 * What `protect` does with an RCD V2 session that has run out: a page load is
 * signed in again through RCD V2 and keeps its full address.
 *
 * @see {@link file://./middleware.ts}
 */
import { Hono } from "hono";
import { beforeEach, describe, expect, it, vi } from "vitest";

const state = vi.hoisted(() => ({ rcd: true, valid: false }));
const session = vi.hoisted(() => ({
  get: vi.fn(),
  unset: vi.fn(),
  flash: vi.fn(),
}));

// why: the session store needs the app's cookie middleware and secret.
vi.mock("remix-hono/session", () => ({ getSession: () => session }));
// why: checks the account in the database.
vi.mock("~/modules/auth/rcd-sso.server", () => ({
  validateRcdV2Session: () => Promise.resolve(state.valid),
}));
// why: calls the Supabase API; no Supabase session is under test.
vi.mock("~/modules/auth/service.server", () => ({
  refreshAccessToken: vi.fn(),
  validateSession: vi.fn(),
}));
// why: whether RCD sign-in is set up is deployment configuration.
vi.mock("~/modules/auth/rcd-return.server", () => ({
  isRcdSignInAvailable: () => state.rcd,
  rcdSignInPath: (path: string) =>
    `/auth/rcd?${new URLSearchParams({ redirectTo: path }).toString()}`,
}));
// why: expected refusals are logged; keep the test output clean.
vi.mock("~/utils/logger", () => ({ Logger: { error: vi.fn() } }));

const { protect } = await import("./middleware");

const app = new Hono();
app.use("*", protect({ publicPaths: ["/login"], onFailRedirectTo: "/login" }));
app.all("*", (c) => c.text("page"));

const PAGE = { Accept: "text/html,application/xhtml+xml" };
const open = async (path: string, init?: RequestInit) =>
  (await app.request(path, { headers: PAGE, ...init })).headers.get("Location");

beforeEach(() => {
  vi.clearAllMocks();
  state.rcd = true;
  state.valid = false;
  session.get.mockReturnValue({ provider: "rcd", userId: "u", expiresAt: 1 });
});

describe("an expired RCD V2 session", () => {
  it("is renewed through RCD, keeping the whole address", async () => {
    const location = await open("/my-equipment?scan=x&scanType=qr");
    const url = new URL(location!, "http://localhost");
    expect(url.pathname).toBe("/auth/rcd");
    expect(url.searchParams.get("redirectTo")).toBe(
      "/my-equipment?scan=x&scanType=qr"
    );
    expect(session.unset).toHaveBeenCalledWith("auth");
  });

  it.each([
    ["a background request", "/my-equipment.data", undefined],
    ["a form post", "/my-equipment", { method: "POST" }],
  ])("sends %s to the login page", async (_name, path, init) => {
    expect(await open(path, init)).toMatch(/^\/login\?redirectTo=/);
  });

  it("keeps an address in Greek intact", async () => {
    const location = await open(`/barcode/${encodeURIComponent("ΚΟΥΤΙ")}/link`);
    const url = new URL(location!, "http://localhost");
    expect(url.searchParams.get("redirectTo")).toBe(
      `/barcode/${encodeURIComponent("ΚΟΥΤΙ")}/link`
    );
  });

  it("refuses a background stream, leaving renewal to the next page", async () => {
    const response = await app.request("/api/sse/notification?tab=1", {
      headers: { Accept: "text/event-stream" },
    });
    expect(response.status).toBe(401);
    expect(session.unset).not.toHaveBeenCalled();
  });

  it("never returns to an /api/ address", async () => {
    expect(await open("/api/export")).toMatch(/^\/login/);
  });

  it("goes to the login page when RCD sign-in is not set up", async () => {
    state.rcd = false;
    expect(await open("/assets")).toBe("/login?redirectTo=/assets");
  });

  it("leaves a live session alone", async () => {
    state.valid = true;
    expect(await open("/assets")).toBeNull();
  });
});
