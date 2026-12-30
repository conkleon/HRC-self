// @vitest-environment node
/**
 * Assigning an unregistered barcode to an existing item
 * (`/barcode/:value/link/asset`). Runs the real barcode service against a
 * stubbed database, so its workspace and validation guards are exercised.
 *
 * @see {@link file://./../../../app/routes/barcode+/$value_.link_.asset.tsx}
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
const db = vi.hoisted(() => ({
  $connect: vi.fn(),
  asset: { findFirst: vi.fn(), findMany: vi.fn(), count: vi.fn() },
  barcode: {
    create: vi.fn(),
    findFirst: vi.fn(),
    findMany: vi.fn(),
    update: vi.fn(),
    updateMany: vi.fn(),
    delete: vi.fn(),
    deleteMany: vi.fn(),
  },
}));
// why: the writes are what is asserted; there is no database in unit tests.
vi.mock("~/database/db.server", () => ({ db }));
// why: emits to open browser tabs.
vi.mock("~/utils/emitter/send-notification.server", () => ({
  sendNotification: vi.fn(),
}));

import { action } from "~/routes/barcode+/$value_.link_.asset";

/** Submits the assign form; every outcome is reduced to status and text. */
async function assign(value = "NEW-1", barcodeType = "Code128") {
  const result = (await action({
    request: new Request(
      `http://localhost/barcode/${encodeURIComponent(value)}/link/asset`,
      {
        method: "POST",
        body: new URLSearchParams({ assetId: "asset-1", barcodeType }),
      }
    ),
    params: { value },
    context: { getSession: () => ({ userId: "user-1" }) },
  } as never)) as unknown;
  if (result instanceof Response) {
    return { status: result.status, to: result.headers.get("Location") };
  }
  const { data, init } = result as { data: unknown; init: ResponseInit };
  return { status: init.status, body: JSON.stringify(data) };
}

beforeEach(() => {
  vi.clearAllMocks();
  mockRequirePermission.mockResolvedValue({
    organizationId: "org-1",
    role: OrganizationRoles.ADMIN,
    canUseBarcodes: true,
  });
  db.asset.count.mockResolvedValue(0);
  db.asset.findFirst.mockResolvedValue({ id: "asset-1" });
  db.asset.findMany.mockResolvedValue([{ id: "asset-1", title: "Radio" }]);
  db.barcode.findMany.mockResolvedValue([]);
  db.barcode.updateMany.mockResolvedValue({ count: 0 });
  db.barcode.create.mockResolvedValue({ id: "barcode-1" });
});

describe("POST /barcode/:value/link/asset", () => {
  it("adds the barcode, leaving the item's other barcodes alone", async () => {
    expect(await assign("A/B 1%2")).toMatchObject({
      status: 302,
      to: "/assets/asset-1/overview",
    });
    expect(mockRequirePermission).toHaveBeenCalledWith(
      expect.objectContaining({ entity: "asset", action: "update" })
    );
    expect(db.barcode.create).toHaveBeenCalledWith({
      data: {
        type: "Code128",
        value: "A/B 1%2",
        organizationId: "org-1",
        assetId: "asset-1",
      },
    });
    expect(db.barcode.update).not.toHaveBeenCalled();
    expect(db.barcode.delete).not.toHaveBeenCalled();
    expect(db.barcode.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses an item from another workspace", async () => {
    db.asset.findFirst.mockResolvedValue(null);
    db.asset.findMany.mockResolvedValue([]);
    expect((await assign()).status).toBeGreaterThanOrEqual(400);
    expect(db.barcode.create).not.toHaveBeenCalled();
  });

  it("refuses an archived item", async () => {
    db.asset.count.mockResolvedValue(1);
    expect(await assign()).toMatchObject({ status: 400 });
    expect(db.barcode.create).not.toHaveBeenCalled();
  });

  it("refuses a workspace without barcodes", async () => {
    mockRequirePermission.mockResolvedValue({
      organizationId: "org-1",
      role: OrganizationRoles.ADMIN,
      canUseBarcodes: false,
    });
    expect(await assign()).toMatchObject({ status: 403 });
    expect(db.barcode.create).not.toHaveBeenCalled();
  });

  it("takes over a barcode left behind by a deleted item", async () => {
    db.barcode.create.mockRejectedValue(
      Object.assign(new Error("Unique constraint"), {
        code: "P2002",
        meta: { target: ["organizationId", "value"] },
      })
    );
    db.barcode.updateMany.mockResolvedValue({ count: 1 });
    db.barcode.findFirst.mockResolvedValue({ id: "barcode-9" });

    expect(await assign()).toMatchObject({ status: 302 });
    // The conditions make a simultaneous claim lose instead of overwriting.
    expect(db.barcode.updateMany).toHaveBeenCalledWith({
      where: {
        value: "NEW-1",
        organizationId: "org-1",
        assetId: null,
        kitId: null,
      },
      data: { type: "Code128", assetId: "asset-1" },
    });
  });

  it("reports a barcode that was taken in the meantime", async () => {
    db.barcode.create.mockRejectedValue(
      Object.assign(new Error("Unique constraint"), {
        code: "P2002",
        meta: { target: ["organizationId", "value"] },
      })
    );
    db.barcode.findMany.mockResolvedValue([
      {
        id: "barcode-9",
        value: "NEW-1",
        assetId: "asset-9",
        kitId: null,
        asset: { title: "Tent" },
        kit: null,
      },
    ]);
    const result = await assign();
    expect(result.status).toBeGreaterThanOrEqual(400);
    expect(result.body).toContain("already used");
  });
});
