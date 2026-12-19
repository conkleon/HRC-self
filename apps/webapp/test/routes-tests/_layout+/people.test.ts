// @vitest-environment node
/**
 * Route loader tests for `routes/_layout+/people.tsx`.
 *
 * The screen is Team-workspace only, gated on `teamMember:read`, and hidden
 * unless the caller may see custody held by other people. The permission mock
 * answers from the real matrix for the role under test.
 *
 * @see {@link file://./../../../app/routes/_layout+/people.tsx}
 */
import { OrganizationRoles, OrganizationType } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { permissionContext } from "@helpers/role-access";
import { createLoaderArgs } from "@mocks/remix";

import { getPeopleWithHeldEquipment } from "~/modules/team-member/people-custody.server";
import { loader } from "~/routes/_layout+/people";
import { ShelfError } from "~/utils/error";
import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";
import { userHasPermission } from "~/utils/permissions/permission.validator.client";
import { requirePermission } from "~/utils/roles.server";

// why: permission resolution reads the membership from the database; the mock
// answers from the real matrix for the role under test instead.
vi.mock("~/utils/roles.server", () => ({ requirePermission: vi.fn() }));

// why: the people query is exercised in the service test; here only the
// loader's permission, redirect and pass-through behaviour matters.
vi.mock("~/modules/team-member/people-custody.server", () => ({
  getPeopleWithHeldEquipment: vi.fn(),
}));

// why: the loader test never renders the screen; stubbing the client component
// keeps its browser-only UI imports out of the node test.
vi.mock("~/components/people/people-custody-list", () => ({
  PeopleCustodyList: () => null,
}));

const context = {
  getSession: () => ({ userId: "user-1" }),
} as never;

const EMPTY_PAGE = {
  people: [],
  totalPeople: 0,
  page: 1,
  perPage: 20,
  totalPages: 0,
};

type PermissionOverrides = {
  type?: OrganizationType;
  custodySeeAll?: boolean;
};

function actAs(
  role: OrganizationRoles,
  {
    type = OrganizationType.TEAM,
    custodySeeAll = true,
  }: PermissionOverrides = {}
) {
  vi.mocked(requirePermission).mockImplementation(({ entity, action }) => {
    if (!userHasPermission({ roles: [role], entity, action })) {
      return Promise.reject(
        new ShelfError({
          cause: null,
          message: "You do not have permission to access this resource",
          label: "Permission",
          status: 403,
          shouldBeCaptured: false,
        })
      );
    }

    const base = permissionContext({ roles: [role] });
    return Promise.resolve({
      ...base,
      currentOrganization: {
        ...base.currentOrganization,
        type,
      },
      access: {
        ...base.access,
        custody: { ...base.access.custody, seeAll: custodySeeAll },
      },
    } as never);
  });
}

function createArgs(url = "https://example.com/people") {
  return createLoaderArgs({
    request: new Request(url),
    context,
  });
}

/** Status of a `data(...)` result or a thrown one. */
async function statusOf(run: () => Promise<unknown>) {
  try {
    const result = (await run()) as { init?: { status?: number } } | Response;
    return result instanceof Response
      ? result.status
      : result?.init?.status ?? 200;
  } catch (thrown) {
    return (thrown as { init?: { status?: number } }).init?.status;
  }
}

beforeEach(() => {
  vi.clearAllMocks();
  actAs(OrganizationRoles.ADMIN);
  vi.mocked(getPeopleWithHeldEquipment).mockResolvedValue(EMPTY_PAGE);
});

describe("people route loader", () => {
  it("calls requirePermission with teamMember:read and uses the selected organization", async () => {
    actAs(OrganizationRoles.ADMIN);
    const args = createArgs(
      "https://example.com/people?organizationId=org-other"
    );

    await loader(args);

    expect(requirePermission).toHaveBeenCalledWith({
      userId: "user-1",
      request: args.request,
      entity: PermissionEntity.teamMember,
      action: PermissionAction.read,
    });
    expect(getPeopleWithHeldEquipment).toHaveBeenCalledWith(
      expect.objectContaining({ organizationId: "org-1" })
    );
  });

  it.each([
    OrganizationRoles.OWNER,
    OrganizationRoles.ADMIN,
    OrganizationRoles.MANAGER,
  ])("allows %s", async (role) => {
    actAs(role);

    const result = (await loader(createArgs())) as Record<string, unknown>;

    expect(result.error).toBeNull();
    expect(result.people).toEqual([]);
  });

  it.each([OrganizationRoles.BASE, OrganizationRoles.SELF_SERVICE])(
    "refuses %s with 403",
    async (role) => {
      actAs(role);

      await expect(statusOf(() => loader(createArgs()))).resolves.toBe(403);
      expect(getPeopleWithHeldEquipment).not.toHaveBeenCalled();
    }
  );

  it("refuses with 403 when the caller cannot see all custody", async () => {
    actAs(OrganizationRoles.MANAGER, { custodySeeAll: false });

    await expect(statusOf(() => loader(createArgs()))).resolves.toBe(403);
    expect(getPeopleWithHeldEquipment).not.toHaveBeenCalled();
  });

  it("redirects to /assets in a personal workspace", async () => {
    actAs(OrganizationRoles.OWNER, { type: OrganizationType.PERSONAL });

    const result = await loader(createArgs());

    expect(result).toBeInstanceOf(Response);
    expect((result as Response).status).toBe(302);
    expect((result as Response).headers.get("Location")).toBe("/assets");
    expect(getPeopleWithHeldEquipment).not.toHaveBeenCalled();
  });

  it("passes search and page through and returns grouped people with pagination", async () => {
    actAs(OrganizationRoles.MANAGER);
    const people = [
      {
        userId: null,
        teamMemberId: "nrm-1",
        kind: "nrm" as const,
        name: "Volunteer One",
        email: "volunteer@example.com",
        avatar: null,
        kits: [
          {
            id: "kit-1",
            name: "Field Kit",
            items: [
              {
                assetId: "asset-1",
                title: "Drill",
                type: "INDIVIDUAL" as const,
                unitOfMeasure: null,
                quantity: 1,
              },
            ],
          },
        ],
        items: [],
      },
      {
        userId: "user-1",
        teamMemberId: "tm-1",
        kind: "registered" as const,
        name: "Alice Smith",
        email: "alice@example.com",
        avatar: null,
        kits: [],
        items: [],
      },
    ];
    vi.mocked(getPeopleWithHeldEquipment).mockResolvedValue({
      people,
      totalPeople: 43,
      page: 2,
      perPage: 20,
      totalPages: 3,
    });

    const result = (await loader(
      createArgs("https://example.com/people?s=vol&page=2&per_page=20")
    )) as Record<string, any>;

    expect(getPeopleWithHeldEquipment).toHaveBeenCalledWith({
      organizationId: "org-1",
      search: "vol",
      page: 2,
      perPage: 20,
    });
    expect(result).toMatchObject({
      error: null,
      people,
      search: "vol",
      page: 2,
      perPage: 20,
      totalPages: 3,
      totalItems: 43,
      modelName: { singular: "person", plural: "people" },
      searchFieldLabel: expect.any(String),
      searchFieldTooltip: expect.objectContaining({
        title: expect.any(String),
        text: expect.any(String),
      }),
      hasActiveFilters: false,
      header: { title: "People" },
    });
  });
});
