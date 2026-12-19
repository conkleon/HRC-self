/**
 * Unit tests for the inline PWA install script and platform helper.
 *
 * The script is evaluated with fake window/navigator/Event parameters so the
 * early-capture contract (store event, dispatch availability, trigger and
 * clear, installed flag, service worker registration) is pinned without
 * touching the real page globals.
 *
 * @see {@link file://./pwa-install.ts}
 */
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  PWA_INSTALL_AVAILABLE_EVENT,
  PWA_INSTALL_SCRIPT,
  PWA_INSTALLED_EVENT,
  PWA_INSTALLED_STORAGE_KEY,
  hasPwaInstalledMarker,
  pwaInstallPlatform,
  writePwaInstalledMarker,
  type BeforeInstallPromptEvent,
  type InstallPromptOutcome,
} from "./pwa-install";

type FakeWindow = EventTarget & {
  __shelfInstallPrompt?: BeforeInstallPromptEvent | null;
  __shelfPwaInstalled?: boolean;
  __shelfTriggerInstallPrompt?: () => Promise<InstallPromptOutcome>;
};

function runScript(
  navigatorOverrides: Record<string, unknown> = {},
  windowOverrides: Record<string, unknown> = {}
): FakeWindow {
  // why: the script reads `window`, `navigator` and `Event` as free globals.
  // Passing fakes as function parameters shadows the real ones so the test
  // observes only the script's own registrations.
  const fakeWindow = new EventTarget() as unknown as FakeWindow;
  Object.assign(fakeWindow, windowOverrides);
  new Function("window", "navigator", "Event", PWA_INSTALL_SCRIPT)(
    fakeWindow,
    navigatorOverrides,
    Event
  );
  return fakeWindow;
}

function fakeStorage() {
  const store = new Map<string, string>();
  return {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => {
      store.set(key, value);
    },
  };
}

function promptEvent(outcome: "accepted" | "dismissed" = "accepted") {
  const prompt = vi.fn().mockResolvedValue(undefined);
  const event = Object.assign(
    new Event("beforeinstallprompt", { cancelable: true }),
    {
      prompt,
      userChoice: Promise.resolve({ outcome }),
    }
  ) as BeforeInstallPromptEvent & { prompt: typeof prompt };
  return { event, prompt };
}

describe("PWA_INSTALL_SCRIPT", () => {
  it("captures beforeinstallprompt early and announces availability", () => {
    const fakeWindow = runScript();
    const available = vi.fn();
    fakeWindow.addEventListener(PWA_INSTALL_AVAILABLE_EVENT, available);
    const { event } = promptEvent();

    fakeWindow.dispatchEvent(event);

    expect(event.defaultPrevented).toBe(true);
    expect(fakeWindow.__shelfInstallPrompt).toBe(event);
    expect(available).toHaveBeenCalledTimes(1);
  });

  it("triggers the prompt, awaits the choice and clears the stored event", async () => {
    const storage = fakeStorage();
    const fakeWindow = runScript({}, { localStorage: storage });
    const { event, prompt } = promptEvent("accepted");
    fakeWindow.dispatchEvent(event);

    const outcome = await fakeWindow.__shelfTriggerInstallPrompt!();

    expect(prompt).toHaveBeenCalledTimes(1);
    expect(outcome).toBe("accepted");
    expect(fakeWindow.__shelfInstallPrompt).toBeNull();
    expect(storage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");
  });

  it("does not persist the installed marker when the prompt is dismissed", async () => {
    const storage = fakeStorage();
    const fakeWindow = runScript({}, { localStorage: storage });
    const dismissed = promptEvent("dismissed");
    fakeWindow.dispatchEvent(dismissed.event);

    expect(await fakeWindow.__shelfTriggerInstallPrompt!()).toBe("dismissed");
    expect(storage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBeNull();
  });

  it("writes the installed marker when already standalone at script execution", () => {
    const matchMediaStorage = fakeStorage();
    runScript(
      {},
      {
        localStorage: matchMediaStorage,
        matchMedia: () => ({ matches: true }),
      }
    );
    expect(matchMediaStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");

    const iosStorage = fakeStorage();
    runScript({ standalone: true }, { localStorage: iosStorage });
    expect(iosStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");

    const browserStorage = fakeStorage();
    runScript(
      {},
      {
        localStorage: browserStorage,
        matchMedia: () => ({ matches: false }),
      }
    );
    expect(browserStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBeNull();
  });

  it("survives unavailable or throwing localStorage", async () => {
    const throwingStorage = {
      getItem: () => {
        throw new Error("blocked");
      },
      setItem: () => {
        throw new Error("blocked");
      },
    };
    const fakeWindow = runScript(
      {},
      {
        localStorage: throwingStorage,
        matchMedia: () => ({ matches: true }),
      }
    );
    const { event } = promptEvent("accepted");
    fakeWindow.dispatchEvent(event);
    expect(await fakeWindow.__shelfTriggerInstallPrompt!()).toBe("accepted");

    const noStorageWindow = runScript();
    expect(() =>
      noStorageWindow.dispatchEvent(new Event("appinstalled"))
    ).not.toThrow();
  });

  it("reports dismissed, unavailable and error outcomes without throwing", async () => {
    const dismissedWindow = runScript();
    const dismissed = promptEvent("dismissed");
    dismissedWindow.dispatchEvent(dismissed.event);
    expect(await dismissedWindow.__shelfTriggerInstallPrompt!()).toBe(
      "dismissed"
    );

    const emptyWindow = runScript();
    expect(await emptyWindow.__shelfTriggerInstallPrompt!()).toBe(
      "unavailable"
    );

    const rejectingWindow = runScript();
    const failing = promptEvent();
    failing.prompt.mockRejectedValue(new Error("rejected"));
    rejectingWindow.dispatchEvent(failing.event);
    expect(await rejectingWindow.__shelfTriggerInstallPrompt!()).toBe("error");
    expect(rejectingWindow.__shelfInstallPrompt).toBe(failing.event);

    const throwingWindow = runScript();
    const throwing = promptEvent();
    throwing.prompt.mockImplementation(() => {
      throw new Error("not allowed");
    });
    throwingWindow.dispatchEvent(throwing.event);
    expect(await throwingWindow.__shelfTriggerInstallPrompt!()).toBe("error");
    expect(throwingWindow.__shelfInstallPrompt).toBe(throwing.event);
  });

  it("marks installed, clears the prompt and announces appinstalled", () => {
    const storage = fakeStorage();
    const fakeWindow = runScript({}, { localStorage: storage });
    const installed = vi.fn();
    fakeWindow.addEventListener(PWA_INSTALLED_EVENT, installed);
    const { event } = promptEvent();
    fakeWindow.dispatchEvent(event);

    fakeWindow.dispatchEvent(new Event("appinstalled"));

    expect(fakeWindow.__shelfInstallPrompt).toBeNull();
    expect(fakeWindow.__shelfPwaInstalled).toBe(true);
    expect(storage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");
    expect(installed).toHaveBeenCalledTimes(1);
  });

  it("registers the service worker when available", () => {
    const register = vi.fn().mockResolvedValue(undefined);
    runScript({ serviceWorker: { register } });

    expect(register).toHaveBeenCalledWith("/sw.js");
  });

  it("stays parseable by pre-ES2015 engines (no arrow functions, let/const, template literals)", () => {
    expect(PWA_INSTALL_SCRIPT).not.toMatch(/=>|\blet\b|\bconst\b|`/);
  });
});

describe("installed marker helpers", () => {
  afterEach(() => {
    window.localStorage.clear();
  });

  it("reads and writes the marker in localStorage", () => {
    expect(hasPwaInstalledMarker()).toBe(false);

    writePwaInstalledMarker();

    expect(window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");
    expect(hasPwaInstalledMarker()).toBe(true);
  });

  it("treats throwing localStorage as not installed and ignores write failures", () => {
    // why: private windows and blocked site data make localStorage throw; the
    // helpers must degrade to an in-memory-only prompt.
    const getItem = vi
      .spyOn(Storage.prototype, "getItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });
    const setItem = vi
      .spyOn(Storage.prototype, "setItem")
      .mockImplementation(() => {
        throw new Error("blocked");
      });

    expect(hasPwaInstalledMarker()).toBe(false);
    expect(() => writePwaInstalledMarker()).not.toThrow();

    getItem.mockRestore();
    setItem.mockRestore();
  });
});

describe("pwaInstallPlatform", () => {
  const IPHONE =
    "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
  const IPAD_AS_MAC =
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Safari/605.1.15";
  const ANDROID =
    "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Mobile Safari/537.36";

  it("treats iPhone and touch-screen Macs as iOS", () => {
    expect(pwaInstallPlatform(IPHONE, 5)).toBe("ios");
    expect(pwaInstallPlatform(IPAD_AS_MAC, 5)).toBe("ios");
    expect(pwaInstallPlatform(IPAD_AS_MAC, 0)).toBe("other");
  });

  it("uses other instructions for Android and desktop", () => {
    expect(pwaInstallPlatform(ANDROID, 5)).toBe("other");
  });
});
