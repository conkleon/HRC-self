// @vitest-environment node
/**
 * "This barcode isn't registered" (`/barcode/:value/link`): who may assign it,
 * who may create an item with it, and what happens if it is registered by now.
 *
 * @see {@link file://./../../../app/routes/barcode+/$value_.link.tsx}
 */
import { OrganizationRoles } from "@prisma/client";

const { mockRequirePermission, mockGetBarcodeByValue } = vi.hoisted(() => ({
  mockRequirePermission: vi.fn(),
  mockGetBarcodeByValue: vi.fn(),
}));
// why: reads memberships from the database; which permission is asked for is
// asserted, and the role it answers with drives the real permission matrix.
vi.mock("~/utils/roles.server", () => ({
  requirePermission: mockRequirePermission,
}));
// why: the barcode lookup reads the database.
vi.mock("~/modules/barcode/service.server", () => ({
  getBarcodeByValue: mockGetBarcodeByValue,
}));
// why: importing the route pulls in the database client.
vi.mock("~/database/db.server", () => ({ db: { $connect: vi.fn() } }));

import { loader } from "~/routes/barcode+/$value_.link";

/** Opens the page; a thrown error response is returned, not raised. */
async function open(value = "NEW-1", search = "") {
  try {
    return (await loader({
      request: new Request(
        `http://localhost/barcode/${encodeURIComponent(value)}/link${search}`
      ),
      params: { value },
      context: { getSession: () => ({ userId: "user-1" }) },
    } as never)) as unknown;
  } catch (thrown) {
    return thrown;
  }
}

const as = (role: OrganizationRoles, canUseBarcodes = true) =>
  mockRequirePermission.mockResolvedValue({
    organizationId: "org-1",
    role,
    canUseBarcodes,
  });

beforeEach(() => {
  vi.clearAllMocks();
  mockGetBarcodeByValue.mockResolvedValue(null);
  as(OrganizationRoles.ADMIN);
});

describe("GET /barcode/:value/link", () => {
  it("offers both ways to someone who manages items", async () => {
    expect(await open("A/B 1%2", "?barcodeType=Code128")).toMatchObject({
      value: "A/B 1%2",
      barcodeType: "Code128",
      canAssign: true,
      canCreate: true,
    });
  });

  it("refuses someone who may do neither", async () => {
    as(OrganizationRoles.BASE);
    expect(await open()).toMatchObject({ init: { status: 403 } });
  });

  it("refuses a workspace without barcodes", async () => {
    as(OrganizationRoles.ADMIN, false);
    expect(await open()).toMatchObject({ init: { status: 403 } });
  });

  it("still offers a barcode left behind by a deleted item", async () => {
    mockGetBarcodeByValue.mockResolvedValue({
      id: "barcode-1",
      assetId: null,
      kitId: null,
    });
    expect(await open()).toMatchObject({ value: "NEW-1", canAssign: true });
  });

  it("opens the item when the barcode is registered by now", async () => {
    mockGetBarcodeByValue.mockResolvedValue({
      id: "barcode-1",
      assetId: "asset-1",
      kitId: null,
    });
    const response = (await open("A/B")) as Response;
    expect(response.headers.get("Location")).toBe("/barcode/A%2FB");
  });
});
