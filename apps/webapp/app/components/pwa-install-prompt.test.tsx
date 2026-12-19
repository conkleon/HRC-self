/**
 * Tests for the eager PWA install modal: shown on every page load until the
 * app is installed, native prompt only from the Install click, manual
 * instructions when unavailable, in-memory dismissal for non-installed visits,
 * persisted installation across page loads, and hiding in standalone mode.
 *
 * @see {@link file://./pwa-install-prompt.tsx}
 */
import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  PWA_INSTALLED_STORAGE_KEY,
  writePwaInstalledMarker,
  type BeforeInstallPromptEvent,
} from "~/utils/pwa-install";
import { PwaInstallPrompt } from "./pwa-install-prompt";

const IPHONE =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1";
const DESKTOP =
  "Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

const OTHER_INSTRUCTIONS =
  "Open your browser's menu and choose Install app, or click the install icon in the address bar.";
const IOS_INSTRUCTIONS =
  "Tap the Share button, then choose Add to Home Screen.";

function createPromptEvent(prompt: () => Promise<void>) {
  return Object.assign(new Event("beforeinstallprompt", { cancelable: true }), {
    prompt,
    userChoice: Promise.resolve({ outcome: "accepted" as const }),
  }) as BeforeInstallPromptEvent;
}

/** Mirrors the inline script's helper against the given event. */
function installStoredPrompt(
  event: BeforeInstallPromptEvent,
  outcome: "accepted" | "dismissed" = "accepted"
) {
  const trigger = vi.fn(async () => {
    await event.prompt();
    window.__shelfInstallPrompt = null;
    return outcome;
  });
  window.__shelfInstallPrompt = event;
  window.__shelfTriggerInstallPrompt = trigger;
  return trigger;
}

async function flushPromises() {
  await act(async () => {
    await Promise.resolve();
  });
}

function noStandaloneDisplayMode() {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: false,
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList
  );
}

beforeEach(() => {
  window.localStorage.clear();
  noStandaloneDisplayMode();
  // why: platform-specific steps depend on the device; default to desktop so
  // each case opts into iOS explicitly.
  vi.spyOn(navigator, "userAgent", "get").mockReturnValue(DESKTOP);
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  window.localStorage.clear();
  delete window.__shelfInstallPrompt;
  delete window.__shelfTriggerInstallPrompt;
  delete window.__shelfPwaInstalled;
  delete (navigator as Navigator & { standalone?: boolean }).standalone;
});

describe("PwaInstallPrompt", () => {
  it("shows the install dialog immediately on load without prompting", () => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const trigger = installStoredPrompt(createPromptEvent(prompt));

    render(<PwaInstallPrompt appName="HRC Assets" />);

    expect(screen.getByText("Install HRC Assets")).toBeInTheDocument();
    expect(
      screen.getByText("Add HRC Assets to your home screen for quick access.")
    ).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Install" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Not now" })).toBeInTheDocument();
    expect(trigger).not.toHaveBeenCalled();
    expect(prompt).not.toHaveBeenCalled();
  });

  it("calls the stored prompt from the Install click and hides after acceptance", async () => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const trigger = installStoredPrompt(createPromptEvent(prompt), "accepted");

    const { unmount } = render(<PwaInstallPrompt appName="HRC Assets" />);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await flushPromises();

    expect(trigger).toHaveBeenCalledTimes(1);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
    expect(window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");

    // Later page load in a normal tab: the persisted marker suppresses the modal.
    delete window.__shelfInstallPrompt;
    delete window.__shelfTriggerInstallPrompt;
    unmount();
    render(<PwaInstallPrompt appName="HRC Assets" />);
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
  });

  it("hides after the native prompt is dismissed without persisting installation", async () => {
    const prompt = vi.fn().mockResolvedValue(undefined);
    const trigger = installStoredPrompt(createPromptEvent(prompt), "dismissed");

    render(<PwaInstallPrompt appName="HRC Assets" />);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await flushPromises();

    expect(trigger).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
    expect(window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBeNull();
  });

  it("shows manual instructions when no prompt is available", async () => {
    expect(window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBeNull();
    render(<PwaInstallPrompt appName="HRC Assets" />);

    expect(screen.getByText("Install HRC Assets")).toBeInTheDocument();
    expect(screen.getByText(OTHER_INSTRUCTIONS)).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await flushPromises();

    expect(screen.getByText("Install HRC Assets")).toBeInTheDocument();
    expect(screen.getByText(OTHER_INSTRUCTIONS)).toBeInTheDocument();
  });

  it("shows iOS Share instructions on iPhone", () => {
    vi.spyOn(navigator, "userAgent", "get").mockReturnValue(IPHONE);

    render(<PwaInstallPrompt appName="HRC Assets" />);

    expect(screen.getByText(IOS_INSTRUCTIONS)).toBeInTheDocument();
  });

  it("uses the native prompt if it arrives while the dialog is open", async () => {
    render(<PwaInstallPrompt appName="HRC Assets" />);
    expect(screen.getByText(OTHER_INSTRUCTIONS)).toBeInTheDocument();

    const prompt = vi.fn().mockResolvedValue(undefined);
    const trigger = installStoredPrompt(createPromptEvent(prompt));
    act(() => {
      window.dispatchEvent(new Event("shelf-pwa-install-available"));
    });
    expect(screen.queryByText(OTHER_INSTRUCTIONS)).toBeNull();

    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await flushPromises();

    expect(trigger).toHaveBeenCalledTimes(1);
    expect(prompt).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
  });

  it("falls back to instructions when the native prompt errors", async () => {
    const trigger = vi
      .fn()
      .mockRejectedValue(new Error("prompt blocked by browser"));
    window.__shelfInstallPrompt = createPromptEvent(
      vi.fn().mockResolvedValue(undefined)
    );
    window.__shelfTriggerInstallPrompt = trigger;

    render(<PwaInstallPrompt appName="HRC Assets" />);
    fireEvent.click(screen.getByRole("button", { name: "Install" }));
    await flushPromises();

    expect(trigger).toHaveBeenCalledTimes(1);
    expect(screen.getByText("Install HRC Assets")).toBeInTheDocument();
    expect(screen.getByText(OTHER_INSTRUCTIONS)).toBeInTheDocument();
  });

  it("hides for this page load when dismissed and prompts again on a new visit", async () => {
    const { unmount } = render(<PwaInstallPrompt appName="HRC Assets" />);
    expect(screen.getByText("Install HRC Assets")).toBeInTheDocument();

    fireEvent.click(screen.getByRole("button", { name: "Not now" }));
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
    expect(window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBeNull();

    // A late prompt must not auto-trigger or reopen after dismissal.
    const prompt = vi.fn().mockResolvedValue(undefined);
    const trigger = installStoredPrompt(createPromptEvent(prompt));
    act(() => {
      window.dispatchEvent(new Event("shelf-pwa-install-available"));
    });
    await flushPromises();
    expect(trigger).not.toHaveBeenCalled();
    expect(screen.queryByText("Install HRC Assets")).toBeNull();

    // A fresh page visit prompts again: nothing was persisted.
    delete window.__shelfInstallPrompt;
    delete window.__shelfTriggerInstallPrompt;
    unmount();
    render(<PwaInstallPrompt appName="HRC Assets" />);
    expect(screen.getByText("Install HRC Assets")).toBeInTheDocument();
  });

  it("renders nothing when already running standalone and writes the marker", () => {
    vi.spyOn(window, "matchMedia").mockImplementation(
      () => ({ matches: true }) as MediaQueryList
    );
    const trigger = installStoredPrompt(
      createPromptEvent(vi.fn().mockResolvedValue(undefined))
    );

    render(<PwaInstallPrompt appName="HRC Assets" />);

    expect(trigger).not.toHaveBeenCalled();
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
    expect(window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");
  });

  it("renders nothing and writes the marker for iOS standalone mode", () => {
    Object.defineProperty(navigator, "standalone", {
      value: true,
      configurable: true,
    });

    render(<PwaInstallPrompt appName="HRC Assets" />);

    expect(screen.queryByText("Install HRC Assets")).toBeNull();
    expect(window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");
  });

  it("renders nothing when the app was already installed in this page load", () => {
    window.__shelfPwaInstalled = true;
    const trigger = installStoredPrompt(
      createPromptEvent(vi.fn().mockResolvedValue(undefined))
    );

    render(<PwaInstallPrompt appName="HRC Assets" />);

    expect(trigger).not.toHaveBeenCalled();
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
  });

  it("renders nothing when a previous visit persisted the installed marker", () => {
    writePwaInstalledMarker();
    const trigger = installStoredPrompt(
      createPromptEvent(vi.fn().mockResolvedValue(undefined))
    );

    render(<PwaInstallPrompt appName="HRC Assets" />);

    expect(trigger).not.toHaveBeenCalled();
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
  });

  it("hides the dialog when appinstalled fires and persists the marker", () => {
    const { unmount } = render(<PwaInstallPrompt appName="HRC Assets" />);
    expect(screen.getByText("Install HRC Assets")).toBeInTheDocument();

    act(() => {
      window.dispatchEvent(new Event("appinstalled"));
    });

    expect(screen.queryByText("Install HRC Assets")).toBeNull();
    expect(window.localStorage.getItem(PWA_INSTALLED_STORAGE_KEY)).toBe("1");

    const prompt = vi.fn().mockResolvedValue(undefined);
    const trigger = installStoredPrompt(createPromptEvent(prompt));
    act(() => {
      window.dispatchEvent(new Event("shelf-pwa-install-available"));
    });
    expect(trigger).not.toHaveBeenCalled();
    expect(screen.queryByText("Install HRC Assets")).toBeNull();

    // Later page load in a normal tab still stays hidden via the marker.
    delete window.__shelfInstallPrompt;
    delete window.__shelfTriggerInstallPrompt;
    delete window.__shelfPwaInstalled;
    unmount();
    render(<PwaInstallPrompt appName="HRC Assets" />);
    expect(screen.queryByText("Install HRC Assets")).toBeNull();
  });
});
