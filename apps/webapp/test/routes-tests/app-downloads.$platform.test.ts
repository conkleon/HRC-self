import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { LoaderFunctionArgs } from "react-router";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

/** env.ts reads `process.env` when it is imported, so each test imports a fresh route. */
async function loadRoute(env: {
  APP_DOWNLOADS_DIR?: string;
  APP_NAME?: string;
}) {
  vi.stubEnv("APP_DOWNLOADS_DIR", env.APP_DOWNLOADS_DIR ?? "");
  vi.stubEnv("APP_NAME", env.APP_NAME ?? "");
  vi.resetModules();
  const { loader } = await import("~/routes/app-downloads.$platform");
  return (platform: string) =>
    loader({ params: { platform } } as unknown as LoaderFunctionArgs);
}

let dir: string;

beforeAll(async () => {
  // Warms the import graph so the per-test fresh imports stay within the timeout.
  await import("~/routes/app-downloads.$platform");
}, 60_000);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-downloads-route-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("GET /app-downloads/:platform", () => {
  it("streams the Android installer as a named attachment", async () => {
    fs.writeFileSync(path.join(dir, "android.apk"), "fake-apk-bytes");
    const download = await loadRoute({
      APP_DOWNLOADS_DIR: dir,
      APP_NAME: "HRC Assets",
    });

    const response = download("android");

    expect(response.status).toBe(200);
    expect(response.headers.get("Content-Type")).toBe(
      "application/vnd.android.package-archive"
    );
    expect(response.headers.get("Content-Disposition")).toBe(
      'attachment; filename="HRC-Assets.apk"'
    );
    expect(response.headers.get("Content-Length")).toBe("14");
    expect(await response.text()).toBe("fake-apk-bytes");
  });

  it("is a 404 when the installer is missing", async () => {
    const download = await loadRoute({ APP_DOWNLOADS_DIR: dir });
    expect(download("android").status).toBe(404);
  });

  it.each(["ios", "..", "android.apk", "__proto__"])(
    "is a 404 for the unknown platform %s",
    async (platform) => {
      fs.writeFileSync(path.join(dir, "android.apk"), "apk");
      const download = await loadRoute({ APP_DOWNLOADS_DIR: dir });
      expect(download(platform).status).toBe(404);
    }
  );
});
