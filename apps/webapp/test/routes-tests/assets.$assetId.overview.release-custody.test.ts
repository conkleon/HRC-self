/**
 * Release custody route: forwards the vehicle odometer input to the custody
 * service alongside the asset/user context.
 *
 * @see {@link file://./../../app/routes/_layout+/assets.$assetId.overview.release-custody.tsx}
 */
import { OrganizationRoles } from "@prisma/client";
import type { ActionFunctionArgs } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { getAsset } from "~/modules/asset/service.server";
import { releaseCustody } from "~/modules/custody/service.server";
import { createNote } from "~/modules/note/service.server";
import { getUserByID } from "~/modules/user/service.server";
import { action } from "~/routes/_layout+/assets.$assetId.overview.release-custody";
import { sendNotification } from "~/utils/emitter/send-notification.server";
import { requirePermission } from "~/utils/roles.server";
import { accessFor } from "@helpers/role-access";

// why: React Router v7 single fetch — `data()` / `redirect()` must return real
// Responses so the action's status is assertable.
vi.mock("react-router", async () => {
  const actual = await vi.importActual("react-router");
  const makeResponse = (data: unknown, init?: { status?: number }) =>
    new Response(JSON.stringify(data), {
      status: init?.status || 200,
      headers: { "Content-Type": "application/json" },
    });
  return {
    ...actual,
    redirect: vi.fn(() => new Response(null, { status: 302 })),
    data: vi.fn(makeResponse),
  };
});

// why: permission resolution is an auth boundary, not the unit under test.
vi.mock("~/utils/roles.server", () => ({ requirePermission: vi.fn() }));

// why: the route's job is to hand the form reading to the service, not to load
// the asset graph from a database.
vi.mock("~/modules/asset/service.server", () => ({ getAsset: vi.fn() }));

// why: the custody release transaction is covered by the service suite; here
// only the forwarded payload is asserted.
vi.mock("~/modules/custody/service.server", () => ({
  releaseCustody: vi.fn(),
}));

// why: avoiding database lookups for the acting user and notes.
vi.mock("~/modules/user/service.server", () => ({ getUserByID: vi.fn() }));
vi.mock("~/modules/note/service.server", () => ({ createNote: vi.fn() }));

// why: preventing actual notification sending during route tests.
vi.mock("~/utils/emitter/send-notification.server", () => ({
  sendNotification: vi.fn(),
}));

const requirePermissionMock = vi.mocked(requirePermission);
const getAssetMock = vi.mocked(getAsset);
const releaseCustodyMock = vi.mocked(releaseCustody);
const getUserByIdMock = vi.mocked(getUserByID);

function postRelease(vehicleReading?: string): ActionFunctionArgs {
  const formData = new FormData();
  formData.set("custodianName", "Alice");
  if (vehicleReading !== undefined) {
    formData.set("vehicleReading", vehicleReading);
  }
  return {
    context: { getSession: () => ({ userId: "user-1" }) },
    params: { assetId: "asset-1" },
    request: new Request(
      "https://example.com/assets/asset-1/overview/release-custody",
      { method: "POST", body: formData }
    ),
  } as unknown as ActionFunctionArgs;
}

describe("assets.$assetId.overview.release-custody action", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    requirePermissionMock.mockResolvedValue({
      organizationId: "org-1",
      role: OrganizationRoles.ADMIN,
      access: accessFor([OrganizationRoles.ADMIN]),
      userOrganizations: [{ organizationId: "org-1" }],
    } as never);
    getAssetMock.mockResolvedValue({
      id: "asset-1",
      title: "Van",
      type: "INDIVIDUAL",
      custody: [
        {
          id: "custody-1",
          custodian: {
            id: "tm-1",
            name: "Alice",
            user: {
              id: "user-2",
              firstName: "Alice",
              lastName: "Smith",
              displayName: null,
            },
          },
        },
      ],
    } as never);
    getUserByIdMock.mockResolvedValue({
      id: "user-1",
      firstName: "Test",
      lastName: "User",
      displayName: null,
    } as never);
    releaseCustodyMock.mockResolvedValue({
      id: "asset-1",
      title: "Van",
      type: "INDIVIDUAL",
      userId: "user-1",
      custody: [],
    } as never);
  });

  it("forwards the vehicle odometer reading to releaseCustody", async () => {
    const response = (await action(postRelease("145"))) as Response;

    expect(response.status).toBe(302);
    expect(releaseCustodyMock).toHaveBeenCalledWith(
      expect.objectContaining({
        assetId: "asset-1",
        organizationId: "org-1",
        userId: "user-1",
        vehicleReading: "145",
      })
    );
    expect(createNote).toHaveBeenCalled();
    expect(sendNotification).toHaveBeenCalled();
  });
});
