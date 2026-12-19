/**
 * Sidebar items per membership: admin areas, Team and Workspace settings show
 * with the matrix grant of the page they open, so a membership that holds
 * ADMIN or OWNER beside a restricted role sees the admin areas.
 *
 * @see {@link file://./use-sidebar-nav-items.tsx}
 */
import type { OrganizationRoles } from "@prisma/client";
import { renderHook } from "@testing-library/react";
import { useLoaderData } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { useCurrentOrganization } from "./use-current-organization";
import { useOrganizationRoles } from "./use-organization-roles";
import type { NavItem } from "./use-sidebar-nav-items";
import { useSidebarNavItems } from "./use-sidebar-nav-items";

// why: the layout loader supplies nav data; no data router is mounted here
vi.mock("react-router", async () => {
  const actual = await vi.importActual<Record<string, unknown>>("react-router");
  return {
    ...actual,
    useLoaderData: vi.fn(() => ({
      isAdmin: false,
      canUseBookings: true,
      subscription: null,
      unreadUpdatesCount: 0,
      appDownloads: [],
    })),
  };
});

// why: organization comes from layout data, which is not mounted here
vi.mock("./use-current-organization", () => ({
  useCurrentOrganization: vi.fn(() => ({ type: "TEAM" })),
}));

// why: roles come from the layout loader, which is not mounted here
vi.mock("./use-organization-roles", () => ({
  useOrganizationRoles: vi.fn(),
}));

/** Titles of the visible top items, plus `Parent/Child` for visible children. */
function titles(items: NavItem[]): string[] {
  return items
    .filter((item) => !item.hidden)
    .flatMap((item) =>
      item.type === "parent"
        ? [
            item.title,
            ...item.children
              .filter((child) => !child.hidden)
              .map((child) => `${item.title}/${child.title}`),
          ]
        : [item.title]
    );
}

function sidebarFor(roles: OrganizationRoles[]): string[] {
  vi.mocked(useOrganizationRoles).mockReturnValue(roles);
  return titles(
    renderHook(() => useSidebarNavItems()).result.current.topMenuItems
  );
}

const ADMIN_VIEW = [
  "Asset management",
  "Home",
  "Assets",
  "My equipment",
  "People",
  "Kits",
  "Categories",
  "Tags",
  "Locations",
  "Audits",
  "Bookings",
  "Bookings/View Bookings",
  "Bookings/Calendar",
  "Reminders",
  "Reports",
  "Organization",
  "Team",
  "Team/Users",
  "Team/Pending invites",
  "Team/Non-registered members",
  "Workspace settings",
  "Workspace settings/General",
  "Workspace settings/Bookings",
  "Workspace settings/Custom fields",
  "Workspace settings/Asset models",
];

const RESTRICTED_VIEW = [
  "Asset management",
  "Assets",
  "Kits",
  "Audits",
  "Bookings",
  "Bookings/View Bookings",
  "Bookings/Calendar",
];

describe("useSidebarNavItems", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(useCurrentOrganization).mockReturnValue({
      type: "TEAM",
    } as never);
    vi.mocked(useLoaderData).mockReturnValue({
      isAdmin: false,
      canUseBookings: true,
      subscription: null,
      unreadUpdatesCount: 0,
      appDownloads: [],
    } as never);
  });

  describe("My equipment", () => {
    function hasMyEquipment() {
      return sidebarFor(["BASE"]).includes("My equipment");
    }

    it("shows for a Base member when self-service is enabled", () => {
      vi.mocked(useCurrentOrganization).mockReturnValue({
        type: "TEAM",
        selfCustodyEnabled: true,
      } as never);
      expect(hasMyEquipment()).toBe(true);
    });

    it("hides for a Base member when self-service is disabled", () => {
      vi.mocked(useCurrentOrganization).mockReturnValue({
        type: "TEAM",
        selfCustodyEnabled: false,
      } as never);
      expect(hasMyEquipment()).toBe(false);
    });

    it("shows for owners and admins even when self-service is disabled, to reach setup", () => {
      vi.mocked(useCurrentOrganization).mockReturnValue({
        type: "TEAM",
        selfCustodyEnabled: false,
      } as never);
      expect(sidebarFor(["OWNER"])).toContain("My equipment");
      expect(sidebarFor(["ADMIN"])).toContain("My equipment");
    });

    it("shows for a global admin even when the org role is restricted and self-service is off", () => {
      vi.mocked(useCurrentOrganization).mockReturnValue({
        type: "TEAM",
        selfCustodyEnabled: false,
      } as never);
      vi.mocked(useLoaderData).mockReturnValue({
        isAdmin: true,
        canUseBookings: true,
        subscription: null,
        unreadUpdatesCount: 0,
        appDownloads: [],
      } as never);
      expect(sidebarFor(["SELF_SERVICE"])).toContain("My equipment");
    });

    it("is hidden in a personal workspace", () => {
      vi.mocked(useCurrentOrganization).mockReturnValue({
        type: "PERSONAL",
        selfCustodyEnabled: true,
      } as never);
      expect(sidebarFor(["OWNER"])).not.toContain("My equipment");
    });
  });

  describe("People", () => {
    it("shows for a Manager via teamMember:read", () => {
      expect(sidebarFor(["MANAGER"])).toContain("People");
    });

    it("is hidden in a personal workspace", () => {
      vi.mocked(useCurrentOrganization).mockReturnValue({
        type: "PERSONAL",
      } as never);
      expect(sidebarFor(["OWNER"])).not.toContain("People");
    });
  });

  it.each([[["OWNER"]], [["ADMIN"]]] as OrganizationRoles[][][])(
    "%s sees every admin area",
    (roles) => {
      expect(sidebarFor(roles)).toEqual(ADMIN_VIEW);
    }
  );

  it.each([[["SELF_SERVICE"]], [["BASE"]]] as OrganizationRoles[][][])(
    "%s sees assets, kits, audits and bookings only",
    (roles) => {
      expect(sidebarFor(roles)).toEqual(RESTRICTED_VIEW);
    }
  );

  it("a membership holding ADMIN beside SELF_SERVICE sees what ADMIN sees", () => {
    expect(sidebarFor(["SELF_SERVICE", "ADMIN"])).toEqual(ADMIN_VIEW);
  });

  describe("Download the app", () => {
    function bottomTitles(appDownloads: unknown[]): string[] {
      vi.mocked(useOrganizationRoles).mockReturnValue(["BASE"]);
      vi.mocked(useLoaderData).mockReturnValue({
        isAdmin: false,
        canUseBookings: true,
        subscription: null,
        unreadUpdatesCount: 0,
        appDownloads,
      });
      return titles(
        renderHook(() => useSidebarNavItems()).result.current.bottomMenuItems
      );
    }

    it("is hidden while the instance serves no installer", () => {
      expect(bottomTitles([])).not.toContain("Download the app");
    });

    it("shows for every role once an installer is present", () => {
      expect(
        bottomTitles([
          {
            platform: "android",
            url: "/app-downloads/android",
            sizeBytes: 1,
            updatedAt: "2026-11-01T10:00:00.000Z",
          },
        ])
      ).toContain("Download the app");
    });
  });
});
