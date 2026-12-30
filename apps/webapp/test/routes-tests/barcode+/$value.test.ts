// @vitest-environment node
/**
 * Web barcode view (`/barcode/:value`): the scan it records.
 *
 * The web scanner's "View asset" for a barcode navigates here. It is a real
 * scan that opens the item, so it records a `WEB_SCANNER` barcode scan with a
 * note on the asset, in the barcode's workspace, before redirecting.
 *
 * @see {@link file://./../../../app/routes/barcode+/$value.tsx}
 */
import { OrganizationRoles } from "@prisma/client";

const { mockRequirePermission } = vi.hoisted(() => ({
  mockRequirePermission: vi.fn(),
}));
// why: the RBAC gate is not under test; it passes and carries the add-on flag
// and the caller's workspaces.
vi.mock("~/utils/roles.server", () => ({
  requirePermission: mockRequirePermission,
}));

const { mockGetBarcodeByValue } = vi.hoisted(() => ({
  mockGetBarcodeByValue: vi.fn(),
}));
// why: the barcode lookup reads the database.
vi.mock("~/modules/barcode/service.server", () => ({
  getBarcodeByValue: mockGetBarcodeByValue,
}));

// why: the workspace cookie is signed with the session secret, which unit
// tests do not carry; its value is not under test.
vi.mock("~/modules/organization/context.server", () => ({
  setSelectedOrganizationIdCookie: vi.fn().mockResolvedValue("org=org-1"),
}));

// why: importing the route pulls in `db.server`, whose initialization would
// otherwise open a real PostgreSQL connection.
vi.mock("~/database/db.server", () => ({ db: { $connect: vi.fn() } }));

const { mockRecordScanNonFatal } = vi.hoisted(() => ({
  mockRecordScanNonFatal: vi.fn(),
}));
// why: the recording helper writes to the database; its own behaviour is
// covered in record-scan.test.ts. Here we assert what the route asks it for.
vi.mock("~/modules/scan/service.server", () => ({
  recordScanNonFatal: mockRecordScanNonFatal,
}));

import { loader } from "~/routes/barcode+/$value";

/**
 * Runs the loader for one scanned barcode value.
 *
 * @returns the redirect `Response`, or the thrown error response
 */
async function view(value: string, search = "") {
  try {
    return (await loader({
      request: new Request(
        `http://localhost/barcode/${encodeURIComponent(value)}${search}`,
        { headers: { "user-agent": "Mozilla/5.0" } }
      ),
      // The router turns a slash inside a segment back into %2F.
      params: { value: value.replaceAll("/", "%2F") },
      context: { getSession: () => ({ userId: "user-1" }) },
    } as unknown as Parameters<typeof loader>[0])) as Response;
  } catch (thrown) {
    return thrown;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequirePermission.mockResolvedValue({
    organizationId: "org-1",
    canUseBarcodes: true,
    userOrganizations: [
      { organization: { id: "org-1", type: "TEAM" } },
      { organization: { id: "org-p", type: "PERSONAL" } },
    ],
  });
});

describe("GET /barcode/:value records the scan", () => {
  it("records a web scanner barcode scan with a note, then opens the asset", async () => {
    mockGetBarcodeByValue.mockResolvedValue({
      id: "barcode-1",
      value: "BC-0042",
      assetId: "asset-1",
      kitId: null,
      organizationId: "org-1",
    });

    const response = (await view("BC-0042")) as Response;

    expect(mockRecordScanNonFatal).toHaveBeenCalledWith({
      codeType: "BARCODE",
      code: "BC-0042",
      source: "WEB_SCANNER",
      userAgent: "Mozilla/5.0",
      userId: "user-1",
      barcodeId: "barcode-1",
      assetId: "asset-1",
      kitId: null,
      organizationId: "org-1",
      writeNote: true,
    });
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toContain(
      "/assets/asset-1/overview"
    );
  });

  it("records a kit barcode against the kit", async () => {
    mockGetBarcodeByValue.mockResolvedValue({
      id: "barcode-2",
      value: "KIT-01",
      assetId: null,
      kitId: "kit-1",
      organizationId: "org-1",
    });

    await view("KIT-01");

    expect(mockRecordScanNonFatal).toHaveBeenCalledWith(
      expect.objectContaining({ assetId: null, kitId: "kit-1" })
    );
  });

  it("records nothing for a barcode linked to nothing", async () => {
    mockGetBarcodeByValue.mockResolvedValue({
      id: "barcode-3",
      value: "LOOSE",
      assetId: null,
      kitId: null,
      organizationId: "org-1",
    });

    await view("LOOSE");

    expect(mockRecordScanNonFatal).not.toHaveBeenCalled();
  });

  it("records nothing for an unknown barcode", async () => {
    mockGetBarcodeByValue.mockResolvedValue(null);

    await view("NOPE");

    expect(mockRecordScanNonFatal).not.toHaveBeenCalled();
  });
});

describe("GET /barcode/:value for an unregistered barcode", () => {
  const asRole = (role: OrganizationRoles) =>
    mockRequirePermission.mockResolvedValue({
      organizationId: "org-1",
      canUseBarcodes: true,
      role,
      userOrganizations: [{ organization: { id: "org-1", type: "TEAM" } }],
    });

  beforeEach(() => mockGetBarcodeByValue.mockResolvedValue(null));

  it("offers someone who manages items to register it", async () => {
    asRole(OrganizationRoles.ADMIN);
    const response = (await view("NEW-1", "?barcodeType=Code128")) as Response;
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "/barcode/NEW-1/link?barcodeType=Code128"
    );
  });

  it("offers the same for a barcode left behind by a deleted item", async () => {
    asRole(OrganizationRoles.ADMIN);
    mockGetBarcodeByValue.mockResolvedValue({
      id: "barcode-3",
      assetId: null,
      kitId: null,
      organizationId: "org-1",
    });
    const response = (await view("OLD-1")) as Response;
    expect(response.headers.get("Location")).toContain("/barcode/OLD-1/link");
  });

  it("answers not found to everyone else", async () => {
    asRole(OrganizationRoles.BASE);
    const thrown = await view("NEW-1");
    expect(thrown).not.toBeInstanceOf(Response);
    expect(JSON.stringify(thrown)).toContain("Barcode not found");
  });

  it("looks a code with a slash up by its real value", async () => {
    asRole(OrganizationRoles.ADMIN);
    await view("A/B 1%2");
    expect(mockGetBarcodeByValue).toHaveBeenCalledWith({
      value: "A/B 1%2",
      organizationId: "org-1",
    });
  });
});
