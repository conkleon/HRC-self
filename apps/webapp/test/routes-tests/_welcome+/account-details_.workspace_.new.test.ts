// @vitest-environment node
/**
 * Workspace creation route — `DISABLE_PERSONAL_WORKSPACE` gate and admin path.
 *
 * With the flag on, only global Shelf admins may open the form or create a
 * workspace, and that includes admins who do not belong to any workspace yet:
 * the loader must not try to resolve a selected organization for them. With
 * the flag off, the existing selection and plan-limit checks are unchanged.
 *
 * @see {@link file://./../../../app/routes/_welcome+/account-details_.workspace_.new.tsx}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createActionArgs, createLoaderArgs } from "@mocks/remix";
import { assertIsDataWithResponseInit } from "@helpers/assertions";

import {
  getSelectedOrganization,
  setSelectedOrganizationIdCookie,
} from "~/modules/organization/context.server";
import { createOrganization } from "~/modules/organization/service.server";
import {
  action,
  loader,
} from "~/routes/_welcome+/account-details_.workspace_.new";
import { ShelfError } from "~/utils/error";
import { requireAdmin } from "~/utils/roles.server";
import { assertUserCanCreateMoreOrganizations } from "~/utils/subscription.server";

const USER_ID = "user-1";
const NEW_ORG_ID = "new-org-id";

const configState = vi.hoisted(() => ({ disablePersonalWorkspace: false }));

// why: the route reads the flag at request time; tests toggle it without
// reloading the module graph.
vi.mock("~/config/shelf.config", () => ({ config: configState }));

// why: importing the route pulls Prisma transitively; every query the route
// makes is behind the mocked services below.
vi.mock("~/database/db.server", () => ({ db: {} }));

// why: organization resolution and cookie serialization are outside the gate
// under test; the spies record whether the flag skipped/called them.
vi.mock("~/modules/organization/context.server", () => ({
  getSelectedOrganization: vi.fn(),
  setSelectedOrganizationIdCookie: vi.fn(),
}));

// why: workspace creation is the sink under test.
vi.mock("~/modules/organization/service.server", () => ({
  createOrganization: vi.fn(),
}));

// why: the admin gate is the behavior under test; each test picks its answer.
vi.mock("~/utils/roles.server", () => ({ requireAdmin: vi.fn() }));

// why: plan limits are not under test; the spies prove when the check runs.
vi.mock("~/utils/subscription.server", () => ({
  assertUserCanCreateMoreOrganizations: vi.fn(),
}));

// why: the user read is only used for add-on checkout query parameters, which
// these tests do not exercise.
vi.mock("~/modules/user/service.server", () => ({ getUserByID: vi.fn() }));

// why: add-on linking, email and notification side effects are only reached by
// checkout paths or success completion; stubbed to isolate the route.
vi.mock("~/modules/audit/addon.server", () => ({
  linkAuditAddonToOrganization: vi.fn(),
}));
vi.mock("~/modules/barcode/addon.server", () => ({
  linkBarcodeAddonToOrganization: vi.fn(),
}));
vi.mock("~/emails/mail.server", () => ({ sendEmail: vi.fn() }));
vi.mock("~/utils/stripe.server", () => ({ getOrCreateCustomerId: vi.fn() }));
vi.mock("~/utils/emitter/send-notification.server", () => ({
  sendNotification: vi.fn(),
}));

// why: streaming multipart parsing needs a real upload; the action only checks
// that the image field is a File.
vi.mock("@remix-run/form-data-parser", () => ({
  parseFormData: vi.fn(async () => {
    const formData = new FormData();
    formData.set("image", new File([], "logo.png", { type: "image/png" }));
    return formData;
  }),
}));

const context = { getSession: () => ({ userId: USER_ID }) } as never;

function loaderArgs() {
  return createLoaderArgs({
    request: new Request("http://localhost/account-details/workspace/new"),
    context,
  });
}

function actionArgs() {
  return createActionArgs({
    request: new Request("http://localhost/account-details/workspace/new", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ name: "New Org", currency: "USD" }),
    }),
    context,
  });
}

function nonAdminRefusal() {
  return new ShelfError({
    cause: null,
    message: "You do not have permission to access this resource",
    additionalData: { userId: USER_ID },
    label: "Permission",
    status: 403,
    shouldBeCaptured: false,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  configState.disablePersonalWorkspace = false;
  vi.mocked(requireAdmin).mockResolvedValue({ id: USER_ID } as never);
  vi.mocked(getSelectedOrganization).mockResolvedValue({
    organizationId: "current-org",
  } as never);
  vi.mocked(assertUserCanCreateMoreOrganizations).mockResolvedValue(
    undefined as never
  );
  vi.mocked(createOrganization).mockResolvedValue({
    id: NEW_ORG_ID,
  } as never);
  vi.mocked(setSelectedOrganizationIdCookie).mockImplementation(
    async (value) => `selected-organization-id=${value}; Path=/`
  );
});

describe("account-details workspace new route — flag on", () => {
  it("refuses a non-admin in the loader before reading any organization", async () => {
    configState.disablePersonalWorkspace = true;
    vi.mocked(requireAdmin).mockRejectedValue(nonAdminRefusal());

    await expect(loader(loaderArgs())).rejects.toMatchObject({
      init: { status: 403 },
    });

    expect(requireAdmin).toHaveBeenCalledWith(USER_ID);
    expect(getSelectedOrganization).not.toHaveBeenCalled();
    expect(assertUserCanCreateMoreOrganizations).not.toHaveBeenCalled();
  });

  it("refuses a non-admin in the action before creating a workspace", async () => {
    configState.disablePersonalWorkspace = true;
    vi.mocked(requireAdmin).mockRejectedValue(nonAdminRefusal());

    const result = await action(actionArgs());

    assertIsDataWithResponseInit(result);
    expect(result.init?.status).toBe(403);
    expect(requireAdmin).toHaveBeenCalledWith(USER_ID);
    expect(createOrganization).not.toHaveBeenCalled();
    expect(assertUserCanCreateMoreOrganizations).not.toHaveBeenCalled();
  });

  it("lets a global admin with zero memberships open the form without resolving an organization", async () => {
    configState.disablePersonalWorkspace = true;

    const result = await loader(loaderArgs());

    expect(result).toMatchObject({
      header: { title: "New workspace" },
      currentOrganizationId: null,
    });
    expect(requireAdmin).toHaveBeenCalledWith(USER_ID);
    expect(getSelectedOrganization).not.toHaveBeenCalled();
    expect(assertUserCanCreateMoreOrganizations).not.toHaveBeenCalled();
  });

  it("lets a global admin with zero memberships create a workspace and select it", async () => {
    configState.disablePersonalWorkspace = true;

    const result = (await action(actionArgs())) as Response;

    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe("/account-details/workspace/");
    expect(result.headers.getSetCookie()).toContain(
      `selected-organization-id=${NEW_ORG_ID}; Path=/`
    );
    expect(requireAdmin).toHaveBeenCalledWith(USER_ID);
    expect(createOrganization).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "New Org",
        userId: USER_ID,
        currency: "USD",
      })
    );
    expect(getSelectedOrganization).not.toHaveBeenCalled();
    expect(assertUserCanCreateMoreOrganizations).not.toHaveBeenCalled();
  });
});

describe("account-details workspace new route — flag off", () => {
  it("keeps the existing loader path with organization resolution and plan limits", async () => {
    const result = await loader(loaderArgs());

    expect(result).toMatchObject({ currentOrganizationId: "current-org" });
    expect(requireAdmin).not.toHaveBeenCalled();
    expect(getSelectedOrganization).toHaveBeenCalledWith({
      userId: USER_ID,
      request: expect.any(Request),
    });
    expect(assertUserCanCreateMoreOrganizations).toHaveBeenCalledWith(USER_ID);
  });

  it("keeps the existing action path with plan limits and no admin gate", async () => {
    const result = (await action(actionArgs())) as Response;

    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe("/account-details/workspace/");
    expect(requireAdmin).not.toHaveBeenCalled();
    expect(assertUserCanCreateMoreOrganizations).toHaveBeenCalledWith(USER_ID);
    expect(createOrganization).toHaveBeenCalledWith(
      expect.objectContaining({
        name: "New Org",
        userId: USER_ID,
        currency: "USD",
      })
    );
  });
});
