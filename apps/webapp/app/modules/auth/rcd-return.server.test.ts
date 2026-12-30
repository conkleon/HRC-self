// @vitest-environment node
/**
 * The page an RCD V2 sign-in returns to: kept in a signed cookie, and never an
 * address on another site.
 *
 * @see {@link file://./rcd-return.server.ts}
 */
import { describe, expect, it, vi } from "vitest";

const env = vi.hoisted(() => ({ url: "https://rcd.test" as string }));
const state = vi.hoisted(() => ({ enableRcdV2Sso: true }));

// why: pin the opt-in flag and the RCD address per test.
vi.mock("~/config/shelf.config", () => ({ config: state }));
// why: the RCD address comes from the deployment's environment.
vi.mock("~/utils/env", async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  get RCD_V2_WEB_URL() {
    return env.url;
  },
}));

const {
  clearRcdReturnTo,
  isRcdSignInAvailable,
  qrPinPath,
  rcdSignInPath,
  readRcdReturnTo,
  serializeRcdReturnTo,
} = await import("./rcd-return.server");

const requestWith = (setCookie: string) =>
  new Request("http://localhost/auth/sso", {
    headers: { Cookie: setCookie.split(";")[0] },
  });

describe("isRcdSignInAvailable", () => {
  it("needs the flag and an https address", () => {
    expect(isRcdSignInAvailable()).toBe(true);
    env.url = "http://rcd.test";
    expect(isRcdSignInAvailable()).toBe(false);
    env.url = "";
    expect(isRcdSignInAvailable()).toBe(false);
    env.url = "https://rcd.test";
    state.enableRcdV2Sso = false;
    expect(isRcdSignInAvailable()).toBe(false);
    state.enableRcdV2Sso = true;
  });
});

describe("the return cookie", () => {
  it("returns the stored path with its query", async () => {
    const cookie = await serializeRcdReturnTo(
      "/my-equipment?scan=x&scanType=qr"
    );
    expect(cookie).toMatch(/HttpOnly/);
    expect(cookie).toMatch(/SameSite=Lax/);
    expect(await readRcdReturnTo(requestWith(cookie))).toBe(
      "/my-equipment?scan=x&scanType=qr"
    );
  });

  it.each(["https://evil.example", "//evil.example", "/\\evil.example"])(
    "never leads to another site (%s)",
    async (path) => {
      const cookie = await serializeRcdReturnTo(path);
      expect(await readRcdReturnTo(requestWith(cookie))).toBe("/");
    }
  );

  it("ignores a missing, forged or cleared cookie", async () => {
    expect(
      await readRcdReturnTo(new Request("http://localhost/auth/sso"))
    ).toBeNull();
    expect(
      await readRcdReturnTo(requestWith("__rcdReturnTo=ImZvcmdlZCI%3D.nope"))
    ).toBeNull();
    const cleared = await clearRcdReturnTo();
    expect(cleared).toMatch(/Max-Age=0/);
    expect(await readRcdReturnTo(requestWith(cleared))).toBeNull();
  });
});

describe("paths", () => {
  it("builds the sign-in path", () => {
    expect(rcdSignInPath("/qr/abc?x=1", { offerPin: true })).toBe(
      "/auth/rcd?redirectTo=%2Fqr%2Fabc%3Fx%3D1&pin=1"
    );
    expect(rcdSignInPath("/assets")).toBe("/auth/rcd?redirectTo=%2Fassets");
  });

  it("offers the PIN page only for a scanned QR", () => {
    expect(qrPinPath("/qr/abc")).toBe("/qr/abc?pin=1");
    expect(qrPinPath("/qr/abc?x=1", { failed: true })).toBe(
      "/qr/abc?pin=1&rcdError=1"
    );
    expect(qrPinPath("/qr/abc/link")).toBeNull();
    expect(qrPinPath("/assets")).toBeNull();
    expect(qrPinPath(null)).toBeNull();
  });
});
