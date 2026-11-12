import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  afterEach,
  beforeAll,
  beforeEach,
  describe,
  expect,
  it,
  vi,
} from "vitest";

/** env.ts reads `process.env` when it is imported, so each test imports a fresh copy. */
async function loadDownloads(appDownloadsDir: string | undefined) {
  vi.stubEnv("APP_DOWNLOADS_DIR", appDownloadsDir ?? "");
  vi.resetModules();
  return import("./app-downloads.server");
}

let dir: string;

beforeAll(async () => {
  // Transforming the import graph once up front keeps the per-test fresh
  // imports fast; the first cold import alone can exceed the test timeout.
  await import("./app-downloads.server");
}, 60_000);

beforeEach(() => {
  dir = fs.mkdtempSync(path.join(os.tmpdir(), "app-downloads-"));
});

afterEach(() => {
  vi.unstubAllEnvs();
  fs.rmSync(dir, { recursive: true, force: true });
});

describe("getAppDownloads", () => {
  it("offers nothing when APP_DOWNLOADS_DIR is unset", async () => {
    const { getAppDownloads } = await loadDownloads(undefined);
    expect(getAppDownloads()).toEqual([]);
  });

  it("offers nothing when the folder does not exist", async () => {
    const { getAppDownloads } = await loadDownloads(path.join(dir, "missing"));
    expect(getAppDownloads()).toEqual([]);
  });

  it("offers the Android installer with its size and modification time", async () => {
    const apk = path.join(dir, "android.apk");
    fs.writeFileSync(apk, Buffer.alloc(2048));
    const mtime = new Date("2026-11-01T10:00:00.000Z");
    fs.utimesSync(apk, mtime, mtime);

    const { getAppDownloads } = await loadDownloads(dir);
    expect(getAppDownloads()).toEqual([
      {
        platform: "android",
        url: "/app-downloads/android",
        sizeBytes: 2048,
        updatedAt: "2026-11-01T10:00:00.000Z",
      },
    ]);
  });

  it("ignores an empty installer and files with other names", async () => {
    fs.writeFileSync(path.join(dir, "android.apk"), "");
    fs.writeFileSync(path.join(dir, "app-release.apk"), "apk");

    const { getAppDownloads } = await loadDownloads(dir);
    expect(getAppDownloads()).toEqual([]);
  });

  it("sees a file added after the first lookup without a restart", async () => {
    const { getAppDownloads } = await loadDownloads(dir);
    expect(getAppDownloads()).toEqual([]);

    fs.writeFileSync(path.join(dir, "android.apk"), "apk");
    expect(getAppDownloads()).toHaveLength(1);
  });
});
