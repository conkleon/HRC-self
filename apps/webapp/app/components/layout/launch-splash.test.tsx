/**
 * Launch splash: shown once per browser session, gone once the page is ready.
 *
 * @see {@link file://./launch-splash.tsx}
 */
import { act, render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DEFAULT_INSTANCE_BRANDING } from "~/modules/branding/instance-branding";
import {
  LAUNCH_SPLASH_EXIT_MS,
  LAUNCH_SPLASH_MIN_VISIBLE_MS,
  shouldShowLaunchSplash,
} from "~/utils/launch-splash";
import { LaunchSplash } from "./launch-splash";

const BRANDING = {
  ...DEFAULT_INSTANCE_BRANDING,
  appName: "HRC Assets",
  instanceName: "Hellenic Red Cross",
  iconUrl: "/branding/icon.png",
};

/** Stubs the reduced-motion media query. */
function prefersReducedMotion(reduce: boolean) {
  vi.spyOn(window, "matchMedia").mockImplementation(
    (query: string) =>
      ({
        matches: reduce && query.includes("prefers-reduced-motion"),
        media: query,
        addEventListener: () => undefined,
        removeEventListener: () => undefined,
      }) as unknown as MediaQueryList
  );
}

function splash() {
  return screen.queryByRole("progressbar", { name: "Loading HRC Assets" });
}

beforeEach(() => {
  // why: the splash waits on wall-clock time since navigation start
  vi.useFakeTimers();
  vi.spyOn(performance, "now").mockReturnValue(0);
  document.cookie = "shelf_splash_seen=; max-age=0; path=/";
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe("shouldShowLaunchSplash", () => {
  it("shows on the first load of a session", () => {
    expect(shouldShowLaunchSplash(null)).toBe(true);
    expect(shouldShowLaunchSplash(undefined)).toBe(true);
  });

  it("stays hidden once the session has seen it", () => {
    expect(shouldShowLaunchSplash("1")).toBe(false);
  });
});

describe("LaunchSplash", () => {
  it("renders nothing when the session has already seen it", () => {
    prefersReducedMotion(false);
    render(<LaunchSplash show={false} branding={BRANDING} />);
    expect(splash()).toBeNull();
  });

  it("shows the instance name and icon, then fades out and unmounts", () => {
    prefersReducedMotion(false);
    const { container } = render(<LaunchSplash show branding={BRANDING} />);

    expect(splash()).not.toBeNull();
    expect(container.textContent).toContain("HRC Assets");
    expect(container.textContent).toContain("Hellenic Red Cross");
    expect(container.querySelector("img")?.getAttribute("src")).toBe(
      "/branding/icon.png"
    );

    // Still up while the entrance plays.
    act(() => {
      vi.advanceTimersByTime(LAUNCH_SPLASH_MIN_VISIBLE_MS - 1);
    });
    expect(splash()?.className).not.toContain("is-leaving");

    act(() => {
      vi.advanceTimersByTime(1);
    });
    expect(splash()?.className).toContain("is-leaving");

    act(() => {
      vi.advanceTimersByTime(LAUNCH_SPLASH_EXIT_MS);
    });
    expect(splash()).toBeNull();
  });

  it("remembers for the session that it was shown", () => {
    prefersReducedMotion(false);
    render(<LaunchSplash show branding={BRANDING} />);
    expect(document.cookie).toContain("shelf_splash_seen=1");
  });

  it("leaves as soon as the page is ready when motion is reduced", () => {
    prefersReducedMotion(true);
    render(<LaunchSplash show branding={BRANDING} />);
    expect(splash()).toBeNull();
    expect(document.cookie).toContain("shelf_splash_seen=1");
  });

  it("omits the organisation line when the instance has no separate name", () => {
    prefersReducedMotion(false);
    const { container } = render(
      <LaunchSplash show branding={{ ...BRANDING, instanceName: null }} />
    );
    expect(container.querySelector(".launch-splash__subtitle")).toBeNull();
  });
});
