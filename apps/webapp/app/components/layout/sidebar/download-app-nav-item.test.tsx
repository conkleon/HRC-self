/**
 * Download App Nav Item: the dialog must outlive the sidebar entry.
 *
 * On phones the sidebar is a sheet, and the entry closes it before opening the
 * dialog. Closing the sheet unmounts every sidebar item, so these tests unmount
 * the entry the moment it is clicked and assert the dialog is still there.
 *
 * @see {@link file://./download-app-nav-item.tsx}
 */
import { useState } from "react";
import type { ReactNode } from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { Provider } from "jotai";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DownloadAppNavItem, { DownloadAppDialog } from "./download-app-nav-item";
import { useSidebar } from "./sidebar";

const ANDROID_DOWNLOAD = {
  platform: "android",
  url: "/app-downloads/android",
  sizeBytes: 65_074_145,
  updatedAt: "2026-11-12T09:39:00.000Z",
};

// why: the layout loader supplies the installers and the root loader the
// branding; no data router is mounted here, so branding falls back to its
// defaults
vi.mock("react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("react-router");
  return {
    ...actual,
    useLoaderData: vi.fn(() => ({ appDownloads: [ANDROID_DOWNLOAD] })),
    useRouteLoaderData: vi.fn(() => undefined),
  };
});

// why: DateS formats with the request's locale and time zone hints, which the
// root loader supplies and this test does not mount
vi.mock("~/components/shared/date", () => ({
  DateS: ({ date }: { date: string }) => <span>{date}</span>,
}));

// why: the sidebar context needs a SidebarProvider, which measures the
// viewport; the test drives the mobile sheet state directly instead
vi.mock("./sidebar", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("./sidebar");
  return {
    ...actual,
    SidebarMenuItem: ({ children }: { children: ReactNode }) => (
      <li>{children}</li>
    ),
    SidebarMenuButton: ({
      children,
      onClick,
    }: {
      children: ReactNode;
      onClick: () => void;
    }) => (
      <button type="button" onClick={onClick}>
        {children}
      </button>
    ),
    useSidebar: vi.fn(),
  };
});

/**
 * The layout in miniature: the entry lives inside a sheet that unmounts when
 * closed, and the dialog lives beside it.
 */
function MobileLayout() {
  const [sheetOpen, setSheetOpen] = useState(true);
  vi.mocked(useSidebar).mockReturnValue({
    isMobile: true,
    setOpenMobile: setSheetOpen,
  } as unknown as ReturnType<typeof useSidebar>);

  return (
    <Provider>
      {sheetOpen ? (
        <ul>
          <DownloadAppNavItem />
        </ul>
      ) : null}
      <DownloadAppDialog />
    </Provider>
  );
}

describe("Download the app on a phone", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("keeps the dialog open after the sidebar sheet closes", () => {
    render(<MobileLayout />);

    fireEvent.click(screen.getByRole("button", { name: "Download the app" }));

    // The sheet closed and took the entry with it...
    expect(
      screen.queryByRole("button", { name: "Download the app" })
    ).toBeNull();
    // ...but the dialog is open and its download link is reachable.
    expect(
      screen.getByRole("heading", { name: /Download the .* app/ })
    ).toBeTruthy();
    expect(
      screen
        .getByRole("link", { name: /Download for Android/ })
        .getAttribute("href")
    ).toBe("/app-downloads/android");
  });

  it("lists iPhone as not available yet", () => {
    render(<MobileLayout />);
    fireEvent.click(screen.getByRole("button", { name: "Download the app" }));

    const ios = screen.getByRole("radio", { name: /iPhone/ });
    expect((ios as HTMLInputElement).disabled).toBe(true);
    expect(screen.getByText("Not available yet")).toBeTruthy();
  });
});
