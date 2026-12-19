/**
 * Asset edit route: vehicle profile fields are forwarded to updateAsset.
 *
 * @see {@link file://./../../../app/routes/_layout+/assets.$assetId_.edit.tsx}
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

import { action } from "~/routes/_layout+/assets.$assetId_.edit";

// why: the route pulls the whole asset service graph (Prisma client, Supabase
// storage, permissions); stubbing at the module boundary keeps this a unit test
// of what the action hands to updateAsset.
vi.mock("~/modules/asset/service.server", () => ({
  getAllEntriesForCreateAndEdit: vi.fn(),
  getAsset: vi.fn(),
  updateAsset: vi.fn().mockResolvedValue({ id: "asset-1", title: "A" }),
  updateAssetMainImage: vi.fn().mockResolvedValue(false),
}));
// why: custom fields widen the parsed schema through Prisma; an empty set
// keeps the parse deterministic.
vi.mock("~/modules/custom-field/service.server", () => ({
  getActiveCustomFields: vi.fn().mockResolvedValue([]),
}));
// why: tag resolution reads Prisma; a fixed empty set keeps this test on the
// vehicle fields.
vi.mock("~/modules/tag/service.server", () => ({
  buildTagsSet: vi.fn().mockReturnValue({ set: [] }),
}));
// why: asset models are loader-only data behind Prisma and play no part here.
vi.mock("~/modules/asset-model/service.server", () => ({
  getAssetModels: vi
    .fn()
    .mockResolvedValue({ assetModels: [], totalAssetModels: 0 }),
}));
// why: permission resolution is an auth/network boundary, not the unit here.
vi.mock("~/utils/roles.server", () => ({
  requirePermission: vi.fn().mockResolvedValue({
    organizationId: "org-1",
    canUseBarcodes: false,
  }),
}));
// why: notifications go over the event bus; the action must not need that
// transport to complete.
vi.mock("~/utils/emitter/send-notification.server", () => ({
  sendNotification: vi.fn(),
}));

import { updateAsset } from "~/modules/asset/service.server";

function buildArgs(fields: Record<string, string> = {}) {
  const body = new URLSearchParams({
    title: "Delivery van",
    description: "",
    category: "uncategorized",
    type: "INDIVIDUAL",
    ...fields,
  });
  const request = new Request("http://localhost/assets/asset-1/edit", {
    method: "POST",
    body,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  return {
    request,
    params: { assetId: "asset-1" },
    context: { getSession: () => ({ userId: "user-1" }) },
  } as unknown as Parameters<typeof action>[0];
}

describe("assets.$assetId_.edit — vehicle profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(updateAsset).mockResolvedValue({
      id: "asset-1",
      title: "Delivery van",
    } as never);
  });

  it("forwards the vehicle profile fields to updateAsset", async () => {
    await action(
      buildArgs({
        isVehicle: "on",
        plate: "ABC-123",
        unit: "hours",
        initialOdometer: "420",
      })
    );

    expect(updateAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        isVehicle: true,
        plate: "ABC-123",
        unit: "hours",
        initialOdometer: 420,
      })
    );
  });

  it("submits isVehicle false and clears plate when the toggle is off", async () => {
    await action(buildArgs());

    expect(updateAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        isVehicle: false,
        plate: null,
        initialOdometer: null,
      })
    );
  });
});
