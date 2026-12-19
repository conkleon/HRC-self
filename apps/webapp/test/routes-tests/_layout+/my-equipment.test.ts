// @vitest-environment node
/**
 * My Equipment (`/my-equipment`): the in-app self-service page for signed-in
 * members. The loader decides whether the page, a setup empty state, or
 * `/assets` is shown; the action takes and returns custody with a
 * server-derived team member and the freshly resolved offer.
 *
 * @see {@link file://../../../../app/routes/_layout+/my-equipment.tsx}
 */
import { OrganizationRoles } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createActionArgs, createLoaderArgs } from "@mocks/remix";

const {
  state,
  mockGetSelectedOrganization,
  mockIsAdmin,
  mockHasPermission,
  mockGetSettings,
  mockResolveOffer,
  mockOffered,
  mockMine,
  mockFilterOptions,
  mockScanned,
  mockTake,
  mockReturn,
  mockTakeKit,
  mockReturnKit,
  mockTakeUnits,
  mockReturnUnits,
  mockEnsureMember,
  mockFindMember,
  mockFindUser,
} = vi.hoisted(() => ({
  state: {
    roles: ["BASE"] as OrganizationRoles[],
    organizationType: "TEAM" as "TEAM" | "PERSONAL",
    selfCustodyEnabled: true,
    isAdmin: false,
    noVisibleOrganizations: false,
    canManageSettings: false,
    offer: { tagId: "tag-ss" as string | null, locationIds: [] as string[] },
  },
  mockGetSelectedOrganization: vi.fn(),
  mockIsAdmin: vi.fn(),
  mockHasPermission: vi.fn(),
  mockGetSettings: vi.fn(),
  mockResolveOffer: vi.fn(),
  mockOffered: vi.fn(),
  mockMine: vi.fn(),
  mockFilterOptions: vi.fn(),
  mockScanned: vi.fn(),
  mockTake: vi.fn(),
  mockReturn: vi.fn(),
  mockTakeKit: vi.fn(),
  mockReturnKit: vi.fn(),
  mockTakeUnits: vi.fn(),
  mockReturnUnits: vi.fn(),
  mockEnsureMember: vi.fn(),
  mockFindMember: vi.fn(),
  mockFindUser: vi.fn(),
}));

// why: the selected organization and membership come from the session cookie and database
vi.mock("~/modules/organization/context.server", () => ({
  getSelectedOrganization: mockGetSelectedOrganization,
}));

// why: the global Shelf admin flag reads the user's roles from the database
vi.mock("~/utils/roles.server", () => ({
  isAdmin: mockIsAdmin,
}));

// why: the settings-link gate reads the permission matrix for the org roles
vi.mock("~/utils/permissions/permission.validator.server", () => ({
  hasPermission: mockHasPermission,
}));

// why: self-service settings are read from the database
vi.mock("~/modules/self-custody/settings.server", () => ({
  getSelfCustodySettings: mockGetSettings,
}));

// why: the offer's location tree is read from the database; the real
// hasSelfCustodyOffer stays so the empty-offer guard is exercised
vi.mock("~/modules/self-custody/offer.server", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/modules/self-custody/offer.server")
  >()),
  resolveSelfCustodyOffer: mockResolveOffer,
}));

// why: the browse reads query the database; covered by browse.server.test.ts
vi.mock("~/modules/self-custody/browse.server", () => ({
  listOfferedItems: mockOffered,
  listBrowseFilterOptions: mockFilterOptions,
  listVolunteerItems: mockMine,
}));

// why: dataset reads and writes are covered by custody.server.test.ts
vi.mock("~/modules/self-custody/custody.server", () => ({
  getScannedCodeState: mockScanned,
  selfTakeCustody: mockTake,
  selfReturnCustody: mockReturn,
}));

// why: kit take and return are covered by kit-custody.server.test.ts
vi.mock("~/modules/self-custody/kit-custody.server", () => ({
  selfTakeKitCustody: mockTakeKit,
  selfReturnKitCustody: mockReturnKit,
}));

// why: quantity take and return are covered by quantity.server.test.ts
vi.mock("~/modules/self-custody/quantity.server", () => ({
  selfTakeQuantity: mockTakeUnits,
  selfReturnQuantity: mockReturnUnits,
}));

// why: creating a user-linked team member is covered by user service tests
vi.mock("~/modules/user/service.server", () => ({
  ensureUserTeamMember: mockEnsureMember,
}));

// why: importing the route pulls in db.server; the member lookup is the only
// database read the route makes itself
vi.mock("~/database/db.server", () => ({
  db: {
    teamMember: { findFirst: mockFindMember },
    user: { findUniqueOrThrow: mockFindUser },
  },
}));

import { action, loader } from "~/routes/_layout+/my-equipment";

const ORG_ID = "org-1";
const USER_ID = "user-1";
const MEMBER = { id: "tm-1", name: "Elena P." };
const OFFER = { tagId: "tag-ss", locationIds: [] as string[] };

const kit = {
  kind: "kit" as const,
  id: "kit-1",
  title: "Trauma kit",
  locationName: "Depot",
  categoryName: null,
  itemCount: 2,
  units: null,
  contents: null,
  imageUrl: null,
};
const radio = {
  kind: "item" as const,
  id: "asset-1",
  title: "Radio #12",
  locationName: "Warehouse A",
  categoryName: null,
  itemCount: null,
  units: null,
  contents: null,
  imageUrl: null,
};
const offeredPage = {
  items: [kit, radio],
  page: 1,
  totalPages: 1,
  totalCount: 2,
};
const filterOptions = {
  locations: [{ id: "loc-1", name: "Warehouse A" }],
  categories: [],
};
const scannedTarget = {
  kind: "asset" as const,
  id: "asset-1",
  title: "Radio #12",
  thumbnailImage: null,
  locationName: "Warehouse A",
  itemCount: null,
};
const scannedKit = { ...scannedTarget, kind: "kit" as const, id: "kit-1" };

const context = {
  isAuthenticated: true,
  getSession: () => ({ userId: USER_ID }),
} as never;

function setRole(
  roles: OrganizationRoles[],
  {
    type = "TEAM",
    enabled = true,
    isAdmin = false,
    canManageSettings = roles.some(
      (role) => role === "OWNER" || role === "ADMIN"
    ),
  }: {
    type?: "TEAM" | "PERSONAL";
    enabled?: boolean;
    isAdmin?: boolean;
    canManageSettings?: boolean;
  } = {}
) {
  state.roles = roles;
  state.organizationType = type;
  state.selfCustodyEnabled = enabled;
  state.isAdmin = isAdmin;
  state.canManageSettings = canManageSettings;
}

function get(search = "") {
  return loader(
    createLoaderArgs({
      request: new Request(`http://localhost/my-equipment${search}`),
      context,
    })
  );
}

function post(fields: Record<string, string>) {
  return action(
    createActionArgs({
      request: new Request("http://localhost/my-equipment", {
        method: "POST",
        body: new URLSearchParams(fields),
      }),
      context,
    })
  );
}

/** The status and body of a `data(...)` result, or of a Response. */
function read(result: unknown): {
  status: number;
  location: string | null;
  body: Record<string, any>;
} {
  if (result instanceof Response) {
    return {
      status: result.status,
      location: result.headers.get("Location"),
      body: null as unknown as Record<string, any>,
    };
  }
  const r = result as {
    data?: Record<string, any>;
    init?: { status?: number };
  };
  return {
    status: r.init?.status ?? 200,
    location: null,
    body: (r.data ?? (result as Record<string, any>)) as Record<string, any>,
  };
}

beforeEach(() => {
  vi.clearAllMocks();
  setRole(["BASE"]);
  state.noVisibleOrganizations = false;
  state.offer = OFFER;

  mockGetSelectedOrganization.mockImplementation(async () => ({
    organizationId: state.noVisibleOrganizations ? "" : ORG_ID,
    userOrganizations: state.noVisibleOrganizations
      ? []
      : [{ organization: { id: ORG_ID }, roles: state.roles }],
    currentOrganization: {
      id: ORG_ID,
      name: "Hellenic Red Cross",
      type: state.organizationType,
      selfCustodyEnabled: state.selfCustodyEnabled,
    },
    noVisibleOrganizations: state.noVisibleOrganizations,
  }));
  mockIsAdmin.mockImplementation(async () => state.isAdmin);
  mockHasPermission.mockImplementation(async () => state.canManageSettings);
  mockGetSettings.mockResolvedValue({
    enabled: state.selfCustodyEnabled,
    hasPin: true,
    pinUpdatedAt: new Date("2026-10-01"),
    tagId: state.offer.tagId,
    locationIds: state.offer.locationIds,
    browseToken: null,
  });
  mockResolveOffer.mockImplementation(async () => state.offer);
  mockOffered.mockResolvedValue(offeredPage);
  mockMine.mockResolvedValue([]);
  mockFilterOptions.mockResolvedValue(filterOptions);
  mockScanned.mockResolvedValue(null);
  mockFindMember.mockResolvedValue(MEMBER);
  mockFindUser.mockResolvedValue({
    displayName: "Elena P.",
    firstName: "Elena",
    lastName: "P.",
    email: "elena@example.com",
  });
  mockEnsureMember.mockResolvedValue({ id: "tm-new" });

  mockTake.mockResolvedValue({
    assetTitle: "Radio #12",
    volunteerName: "Elena P.",
  });
  mockReturn.mockResolvedValue({
    assetTitle: "Radio #12",
    volunteerName: "Elena P.",
  });
  mockTakeKit.mockResolvedValue({
    assetTitle: "Trauma kit",
    volunteerName: "Elena P.",
  });
  mockReturnKit.mockResolvedValue({
    assetTitle: "Trauma kit",
    volunteerName: "Elena P.",
  });
  mockTakeUnits.mockResolvedValue({
    assetTitle: "3 × Bandages",
    volunteerName: "Elena P.",
  });
  mockReturnUnits.mockResolvedValue({
    assetTitle: "Bandages",
    volunteerName: "Elena P.",
  });
});

describe("GET /my-equipment — access matrix", () => {
  it("renders the lists for a Base member in an enabled team workspace", async () => {
    const { status, body } = read(await get());

    expect(status).toBe(200);
    expect(body).toMatchObject({
      view: "lists",
      workspaceName: "Hellenic Red Cross",
      member: MEMBER,
      tab: "take",
      list: offeredPage,
      filters: {
        query: "",
        kind: "all",
        locationId: null,
        categoryId: null,
      },
      filterOptions,
      myItems: [],
      scanned: null,
    });
    expect(mockOffered).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      offer: OFFER,
      filters: {
        query: "",
        kind: "all",
        locationId: null,
        categoryId: null,
      },
      page: 1,
    });
    expect(mockMine).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      teamMemberId: MEMBER.id,
    });
    expect(mockFilterOptions).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      offer: OFFER,
    });
  });

  it("returns kits first, then items", async () => {
    const { body } = read(await get());
    expect(body.list.items.map((item: { kind: string }) => item.kind)).toEqual([
      "kit",
      "item",
    ]);
  });

  it("reads the tab, search, filters and page from the URL", async () => {
    const { body } = read(
      await get(
        "?tab=mine&q=%20radio%20&kind=kit&location=loc-1&category=cat-1&page=2"
      )
    );

    expect(body.tab).toBe("mine");
    expect(mockOffered).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      offer: OFFER,
      filters: {
        query: "radio",
        kind: "kit",
        locationId: "loc-1",
        categoryId: "cat-1",
      },
      page: 2,
    });
  });

  it("sends a Base member to /assets when self-service is disabled", async () => {
    setRole(["BASE"], { enabled: false });
    const result = read(await get());
    expect(result.status).toBe(302);
    expect(result.location).toBe("/assets");
    expect(mockOffered).not.toHaveBeenCalled();
  });

  it("sends a Base member to /assets in a personal workspace", async () => {
    setRole(["BASE"], { type: "PERSONAL" });
    expect(read(await get()).location).toBe("/assets");
  });

  it.each([[["MANAGER"]], [["SELF_SERVICE"]]] as OrganizationRoles[][][])(
    "%s renders when team and enabled, and falls back to /assets otherwise",
    async (roles) => {
      setRole(roles);
      expect(read(await get()).body).toMatchObject({ view: "lists" });

      setRole(roles, { enabled: false });
      expect(read(await get()).location).toBe("/assets");

      setRole(roles, { type: "PERSONAL" });
      expect(read(await get()).location).toBe("/assets");
    }
  );

  it.each([[["OWNER"]], [["ADMIN"]]] as OrganizationRoles[][][])(
    "%s sees a disabled empty state with a settings link in a disabled team workspace",
    async (roles) => {
      setRole(roles, { enabled: false, canManageSettings: true });
      const { body } = read(await get());

      expect(body).toMatchObject({
        view: "disabled",
        workspaceName: "Hellenic Red Cross",
        canManageSettings: true,
      });
      expect(mockOffered).not.toHaveBeenCalled();
    }
  );

  it("sends owners and admins to /assets in a personal workspace", async () => {
    setRole(["OWNER"], { type: "PERSONAL", enabled: false });
    expect(read(await get()).location).toBe("/assets");

    setRole(["ADMIN"], { type: "PERSONAL" });
    expect(read(await get()).location).toBe("/assets");
  });

  it("lets a global admin see the disabled state without the settings link when lacking the org permission", async () => {
    setRole(["BASE"], {
      enabled: false,
      isAdmin: true,
      canManageSettings: false,
    });
    const { body } = read(await get());
    expect(body).toMatchObject({
      view: "disabled",
      canManageSettings: false,
    });
  });

  it("lets a global admin with a Base membership use an enabled workspace", async () => {
    setRole(["BASE"], { enabled: true, isAdmin: true });
    expect(read(await get()).body).toMatchObject({ view: "lists" });
  });

  it("keeps the no-visible-organizations sentinel out of the page", async () => {
    state.noVisibleOrganizations = true;
    expect(read(await get()).location).toBe("/assets");
  });

  it("resolves the scanned code against the offer and says when the member holds it", async () => {
    mockMine.mockResolvedValue([kit]);
    mockScanned.mockResolvedValue({
      kind: "in-custody",
      item: scannedKit,
      holderName: "Elena P.",
    });

    const { body } = read(await get("?scan=qr-kit&scanType=qr"));

    expect(mockScanned).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      code: "qr-kit",
      codeType: "qr",
      requiredOffer: OFFER,
    });
    expect(body.scanned).toMatchObject({
      code: "qr-kit",
      codeType: "qr",
      heldByYou: true,
      state: { kind: "in-custody" },
    });
  });

  it("shows a non-offered scan as unsupported not-offered", async () => {
    mockScanned.mockResolvedValue({
      kind: "unsupported",
      item: scannedTarget,
      reason: "not-offered",
    });

    const { body } = read(await get("?scan=qr-1&scanType=qr"));
    expect(body.scanned.state).toMatchObject({
      kind: "unsupported",
      reason: "not-offered",
    });
  });

  it("creates the user-linked team member when the account has none yet", async () => {
    mockFindMember.mockResolvedValue(null);
    mockEnsureMember.mockResolvedValue({ id: "tm-new" });

    const { body } = read(await get());

    expect(mockFindMember).toHaveBeenCalledWith({
      where: { userId: USER_ID, organizationId: ORG_ID, deletedAt: null },
      select: { id: true, name: true },
    });
    expect(mockEnsureMember).toHaveBeenCalledWith(expect.anything(), {
      userId: USER_ID,
      organizationId: ORG_ID,
      name: "Elena P.",
    });
    expect(body.member).toEqual({ id: "tm-new", name: "Elena P." });
  });
});

describe("POST /my-equipment — take and return", () => {
  it("takes an item with the server-derived member and ignores forged ids", async () => {
    const { status, body } = read(
      await post({
        intent: "take",
        assetId: "asset-1",
        teamMemberId: "tm-forged",
        member: "tm-other",
      })
    );

    expect(status).toBe(200);
    expect(body.done).toMatchObject({ kind: "taken", assetTitle: "Radio #12" });
    expect(mockTake).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      teamMemberId: MEMBER.id,
      requiredOffer: OFFER,
      source: "list",
      actorUserId: USER_ID,
    });
  });

  it("forwards the vehicle reading as the odometer for take and return", async () => {
    await post({
      intent: "take",
      assetId: "asset-1",
      vehicleReading: "145",
    });
    expect(mockTake).toHaveBeenCalledWith(
      expect.objectContaining({ odometer: "145" })
    );

    await post({
      intent: "return",
      assetId: "asset-1",
      vehicleReading: "160",
    });
    expect(mockReturn).toHaveBeenCalledWith(
      expect.objectContaining({ odometer: "160" })
    );
  });

  it("takes a kit with the offer", async () => {
    const { body } = read(await post({ intent: "take", kitId: "kit-1" }));
    expect(body.done).toMatchObject({
      kind: "taken",
      assetTitle: "Trauma kit",
    });
    expect(mockTakeKit).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      workspaceName: "Hellenic Red Cross",
      kitId: "kit-1",
      teamMemberId: MEMBER.id,
      requiredOffer: OFFER,
      source: "list",
      actorUserId: USER_ID,
    });
  });

  it("takes a quantity with the posted units", async () => {
    const { body } = read(
      await post({
        intent: "take",
        assetId: "q1",
        units: "3",
        teamMemberId: "tm-forged",
      })
    );

    expect(body.done).toMatchObject({ kind: "taken" });
    expect(mockTakeUnits).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      workspaceName: "Hellenic Red Cross",
      assetId: "q1",
      teamMemberId: MEMBER.id,
      quantity: 3,
      requiredOffer: OFFER,
      actorUserId: USER_ID,
    });
    expect(mockTake).not.toHaveBeenCalled();
  });

  it("returns only the caller's own item, kit or quantity, whatever the form says", async () => {
    await post({
      intent: "return",
      assetId: "asset-1",
      teamMemberId: "tm-forged",
      note: "Battery is low",
    });
    expect(mockReturn).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      source: "list",
      holderTeamMemberId: MEMBER.id,
      note: "Battery is low",
      actorUserId: USER_ID,
    });

    await post({
      intent: "return",
      kitId: "kit-1",
      teamMemberId: "tm-forged",
    });
    expect(mockReturnKit).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      workspaceName: "Hellenic Red Cross",
      kitId: "kit-1",
      holderTeamMemberId: MEMBER.id,
      source: "list",
      note: undefined,
      actorUserId: USER_ID,
    });

    await post({
      intent: "return",
      assetId: "q1",
      units: "2",
      teamMemberId: "tm-forged",
    });
    expect(mockReturnUnits).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      workspaceName: "Hellenic Red Cross",
      assetId: "q1",
      holderTeamMemberId: MEMBER.id,
      returned: 2,
      note: undefined,
      actorUserId: USER_ID,
    });
  });

  it("takes an offered scanned item by its code, without trusting a posted member", async () => {
    mockScanned.mockResolvedValue({
      kind: "available",
      item: scannedTarget,
    });

    const { body } = read(
      await post({
        intent: "scan-take",
        code: "qr-1",
        codeType: "qr",
        teamMemberId: "tm-forged",
        kitId: "some-other-kit",
      })
    );

    expect(body.done).toMatchObject({ kind: "taken" });
    expect(mockScanned).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      code: "qr-1",
      codeType: "qr",
      requiredOffer: OFFER,
    });
    expect(mockTake).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      workspaceName: "Hellenic Red Cross",
      assetId: scannedTarget.id,
      teamMemberId: MEMBER.id,
      requiredOffer: OFFER,
      source: "scan",
      actorUserId: USER_ID,
    });
  });

  it("returns an offered scanned kit the caller holds", async () => {
    mockScanned.mockResolvedValue({
      kind: "in-custody",
      item: scannedKit,
      holderName: "Elena P.",
    });

    const { body } = read(
      await post({
        intent: "scan-return",
        code: "qr-kit",
        codeType: "qr",
        teamMemberId: "tm-forged",
        note: "Strap loose",
      })
    );

    expect(body.done).toMatchObject({ kind: "returned" });
    expect(mockReturnKit).toHaveBeenCalledWith({
      organizationId: ORG_ID,
      workspaceName: "Hellenic Red Cross",
      kitId: scannedKit.id,
      holderTeamMemberId: MEMBER.id,
      source: "scan",
      note: "Strap loose",
      actorUserId: USER_ID,
    });
  });

  it("rejects taking a scanned item that is not offered", async () => {
    mockScanned.mockResolvedValue({
      kind: "unsupported",
      item: scannedTarget,
      reason: "not-offered",
    });

    const { status, body } = read(
      await post({ intent: "scan-take", code: "qr-1", codeType: "qr" })
    );

    expect(status).toBe(400);
    expect(body.error.message).toMatch(/can't be handled/);
    expect(mockTake).not.toHaveBeenCalled();
  });

  it("rejects a scanned code from another workspace or not linked here", async () => {
    mockScanned.mockResolvedValue(null);

    const { status } = read(
      await post({ intent: "scan-take", code: "other-org-qr", codeType: "qr" })
    );

    expect(status).toBe(400);
    expect(mockTake).not.toHaveBeenCalled();
  });

  it("rejects a list take while the workspace offers nothing", async () => {
    state.offer = { tagId: null, locationIds: [] };

    const { status } = read(await post({ intent: "take", assetId: "asset-1" }));

    expect(status).toBe(400);
    expect(mockTake).not.toHaveBeenCalled();
  });

  it.each([
    ["disabled team workspace", { enabled: false }],
    ["personal workspace", { type: "PERSONAL" as const }],
  ])("rejects actions with 403 in a %s", async (_name, options) => {
    setRole(["BASE"], options);

    const { status } = read(await post({ intent: "take", assetId: "asset-1" }));

    expect(status).toBe(403);
    expect(mockTake).not.toHaveBeenCalled();
  });
});
