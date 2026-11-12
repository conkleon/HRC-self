import { describe, expect, it } from "vitest";
import { getInstallerDownloadName, isAppPlatform } from "./app-downloads";

describe("isAppPlatform", () => {
  it("accepts a platform with an installer file", () => {
    expect(isAppPlatform("android")).toBe(true);
  });

  it.each([undefined, "ios", "../env", "toString", "__proto__"])(
    "rejects %s",
    (value) => {
      expect(isAppPlatform(value)).toBe(false);
    }
  );
});

describe("getInstallerDownloadName", () => {
  it("names the file after the product", () => {
    expect(getInstallerDownloadName("HRC Assets", "android")).toBe(
      "HRC-Assets.apk"
    );
  });

  it("keeps header-unsafe characters out of the name", () => {
    expect(getInstallerDownloadName('My "Assets"\r\n/x', "android")).toBe(
      "My-Assets-x.apk"
    );
  });

  it("falls back to a generic name when nothing printable is left", () => {
    expect(getInstallerDownloadName("Ελληνικά", "android")).toBe("app.apk");
  });
});
