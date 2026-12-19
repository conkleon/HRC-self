/**
 * New asset route: vehicle profile fields are forwarded to createAsset.
 *
 * @see {@link file://./../../../app/routes/_layout+/assets.new.tsx}
 */
import { describe, expect, it, vi, beforeEach } from "vitest";

import { action } from "~/routes/_layout+/assets.new";

// why: the route's action drives the whole asset creation graph; stub the
// collaborators whose calls are not under test.
vi.mock("~/modules/asset/service.server", () => ({
  getAllEntriesForCreateAndEdit: vi.fn(),
  createAsset: vi.fn(),
  updateAssetMainImage: vi.fn().mockResolvedValue(false),
  bulkCreateAssetsFromModel: vi.fn(),
}));
vi.mock("~/modules/custom-field/service.server", () => ({
  getActiveCustomFields: vi.fn().mockResolvedValue([]),
}));
vi.mock("~/modules/tag/service.server", () => ({
  buildTagsSet: vi.fn().mockReturnValue({ set: [] }),
}));
// why: permission resolution is an auth/network boundary, not the unit here.
vi.mock("~/utils/roles.server", () => ({
  requirePermission: vi.fn().mockResolvedValue({
    organizationId: "org-1",
    canUseBarcodes: false,
    currentOrganization: { currency: "USD" },
  }),
}));
// why: post-create notes hit the database; only the createAsset payload is
// under test.
vi.mock("~/modules/note/service.server", () => ({
  createNote: vi.fn().mockResolvedValue({}),
}));
// why: notifications go over the event bus; the action must not need that
// transport to complete.
vi.mock("~/utils/emitter/send-notification.server", () => ({
  sendNotification: vi.fn(),
}));

import { createAsset } from "~/modules/asset/service.server";

function buildArgs(fields: Record<string, string> = {}) {
  const body = new URLSearchParams({
    title: "Delivery van",
    description: "",
    category: "uncategorized",
    type: "INDIVIDUAL",
    ...fields,
  });
  const request = new Request("http://localhost/assets/new", {
    method: "POST",
    body,
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
  });
  return {
    request,
    context: { getSession: () => ({ userId: "user-1" }) },
  } as unknown as Parameters<typeof action>[0];
}

describe("assets.new — vehicle profile", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createAsset).mockResolvedValue({
      id: "asset-1",
      title: "Delivery van",
      user: { id: "user-1" },
    } as never);
  });

  it("forwards the vehicle profile fields to createAsset", async () => {
    await action(
      buildArgs({
        isVehicle: "on",
        plate: "ABC-123",
        unit: "km",
        initialOdometer: "1500",
      })
    );

    expect(createAsset).toHaveBeenCalledWith(
      expect.objectContaining({
        isVehicle: true,
        plate: "ABC-123",
        unit: "km",
        initialOdometer: 1500,
      })
    );
  });
});
