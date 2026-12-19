// @vitest-environment node
/**
 * Asset overview loader: vehicle profile + recent readings.
 *
 * The loader reads the latest 20 readings for a vehicle asset. This asserts
 * the WIRING only; the next read (`generateQrObj`) rejects so the loader stops
 * right after the point under test.
 *
 * @see {@link file://./../../../app/routes/_layout+/assets.$assetId.overview.tsx}
 */
import { OrganizationRoles } from "@prisma/client";

// why: importing the route pulls in `db.server`, whose initialization would
// otherwise open a real PostgreSQL connection.
vi.mock("~/database/db.server", () => ({ db: { $connect: vi.fn() } }));

const { mockRequirePermission } = vi.hoisted(() => ({
  mockRequirePermission: vi.fn(),
}));
// why: the RBAC gate is not under test; it passes and hands back the viewer.
vi.mock("~/utils/roles.server", () => ({
  requirePermission: mockRequirePermission,
}));

const { mockGetAsset } = vi.hoisted(() => ({ mockGetAsset: vi.fn() }));
// why: the asset read hits the database; this test only needs its id + vehicle.
vi.mock("~/modules/asset/service.server", async (importOriginal) => ({
  ...(await importOriginal<typeof import("~/modules/asset/service.server")>()),
  getAsset: mockGetAsset,
}));

// why: audits are off in this fixture, so the audit history read is skipped.
vi.mock("~/modules/scan/service.server", () => ({
  getLastScanForViewer: vi.fn().mockResolvedValue(null),
}));

const { mockListVehicleReadings } = vi.hoisted(() => ({
  mockListVehicleReadings: vi.fn(),
}));
// why: the readings query is the collaborator under test.
vi.mock("~/modules/vehicle/service.server", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/modules/vehicle/service.server")
  >()),
  listVehicleReadings: mockListVehicleReadings,
}));

const { mockGenerateQrObj } = vi.hoisted(() => ({
  mockGenerateQrObj: vi.fn(),
}));
// why: the loader's next read after readings. It rejects on purpose so the
// loader stops right after the call under test.
vi.mock("~/modules/qr/utils.server", () => ({
  generateQrObj: mockGenerateQrObj,
}));

import { loader } from "~/routes/_layout+/assets.$assetId.overview";

describe("asset overview loader: vehicle readings", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    mockRequirePermission.mockResolvedValue({
      organizationId: "org-1",
      userOrganizations: [
        {
          organization: { id: "org-1" },
          roles: [OrganizationRoles.ADMIN],
        },
      ],
      currentOrganization: { id: "org-1", auditsEnabled: false },
      canUseBarcodes: true,
      access: { audits: { seeAll: false } },
    });
    mockGetAsset.mockResolvedValue({
      id: "asset-1",
      vehicle: {
        id: "vehicle-1",
        plate: "ABC-123",
        unit: "km",
        currentOdometer: 500,
      },
    });
    mockListVehicleReadings.mockResolvedValue([]);
    mockGenerateQrObj.mockRejectedValue(new Error("stop after vehicle read"));
  });

  it("loads the latest 20 readings for a vehicle asset", async () => {
    await expect(
      loader({
        request: new Request("http://localhost/assets/asset-1/overview"),
        params: { assetId: "asset-1" },
        context: { getSession: () => ({ userId: "user-1" }) },
      } as unknown as Parameters<typeof loader>[0])
    ).rejects.toBeDefined();

    expect(mockListVehicleReadings).toHaveBeenCalledWith("asset-1", {
      take: 20,
    });
  });

  it("skips the readings query for a non-vehicle asset", async () => {
    mockGetAsset.mockResolvedValue({ id: "asset-1", vehicle: null });

    await expect(
      loader({
        request: new Request("http://localhost/assets/asset-1/overview"),
        params: { assetId: "asset-1" },
        context: { getSession: () => ({ userId: "user-1" }) },
      } as unknown as Parameters<typeof loader>[0])
    ).rejects.toBeDefined();

    expect(mockListVehicleReadings).not.toHaveBeenCalled();
  });
});
