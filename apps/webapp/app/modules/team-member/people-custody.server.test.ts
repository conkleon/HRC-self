/**
 * People custody service: grouping, quantities and query scope.
 *
 * @see {@link file://./people-custody.server.ts}
 */
import { AssetType, InviteStatuses } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

const dbMocks = vi.hoisted(() => ({
  teamMember: { findMany: vi.fn() },
  kitCustody: { findMany: vi.fn() },
  custody: { findMany: vi.fn() },
}));

// why: the grouping and query predicates are the behaviour under test, so the
// Prisma client is replaced with spies and no database is stood up.
vi.mock("~/database/db.server", () => ({
  db: dbMocks,
}));

const { getPeopleWithHeldEquipment } = await import(
  "~/modules/team-member/people-custody.server"
);

const ORG = "org-1";

function registeredMember(
  overrides: Partial<{
    id: string;
    name: string;
    email: string | null;
    userId: string | null;
    user: {
      id: string;
      displayName: string | null;
      firstName: string | null;
      lastName: string | null;
      email: string | null;
      profilePicture: string | null;
    } | null;
  }> = {}
) {
  return {
    id: "tm-1",
    name: "Alice Smith",
    email: null as string | null,
    userId: "user-1" as string | null,
    user: {
      id: "user-1",
      displayName: null as string | null,
      firstName: "Alice",
      lastName: "Smith",
      email: "alice@example.com",
      profilePicture: null as string | null,
    } as {
      id: string;
      displayName: string | null;
      firstName: string | null;
      lastName: string | null;
      email: string | null;
      profilePicture: string | null;
    } | null,
    ...overrides,
  };
}

function nrmMember(
  overrides: Partial<{
    id: string;
    name: string;
    email: string | null;
  }> = {}
) {
  return {
    id: "nrm-1",
    name: "Volunteer One",
    email: "volunteer@example.com" as string | null,
    userId: null as string | null,
    user: null,
    ...overrides,
  };
}

const individualAsset = {
  id: "asset-1",
  title: "Drill",
  type: AssetType.INDIVIDUAL,
  unitOfMeasure: null,
};

const quantityAsset = {
  id: "asset-qt",
  title: "Gloves",
  type: AssetType.QUANTITY_TRACKED,
  unitOfMeasure: "pairs",
};

beforeEach(() => {
  vi.clearAllMocks();
  dbMocks.teamMember.findMany.mockResolvedValue([]);
  dbMocks.kitCustody.findMany.mockResolvedValue([]);
  dbMocks.custody.findMany.mockResolvedValue([]);
});

describe("getPeopleWithHeldEquipment", () => {
  it("nests kit-inherited custody under its kit", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([registeredMember()]);
    dbMocks.kitCustody.findMany.mockResolvedValue([
      {
        custodianId: "tm-1",
        kit: { id: "kit-1", name: "Field Kit" },
        inheritedCustody: [{ quantity: 1, asset: individualAsset }],
      },
    ]);

    const { people } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
      page: 1,
      perPage: 20,
    });

    expect(people[0].kits).toEqual([
      {
        id: "kit-1",
        name: "Field Kit",
        items: [
          {
            assetId: "asset-1",
            title: "Drill",
            type: AssetType.INDIVIDUAL,
            unitOfMeasure: null,
            quantity: 1,
          },
        ],
      },
    ]);
    expect(people[0].items).toEqual([]);
  });

  it("returns operator custody as standalone items and sums quantity per asset", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([registeredMember()]);
    dbMocks.custody.findMany.mockResolvedValue([
      { teamMemberId: "tm-1", quantity: 2, asset: quantityAsset },
      { teamMemberId: "tm-1", quantity: 3, asset: quantityAsset },
    ]);

    const { people } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
    });

    expect(people[0].items).toEqual([
      {
        assetId: "asset-qt",
        title: "Gloves",
        type: AssetType.QUANTITY_TRACKED,
        unitOfMeasure: "pairs",
        quantity: 5,
      },
    ]);
    expect(people[0].kits).toEqual([]);
  });

  it("keeps an operator row on a kit-member asset standalone", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([registeredMember()]);
    // No kits held; the asset merely belongs to a kit.
    dbMocks.kitCustody.findMany.mockResolvedValue([]);
    dbMocks.custody.findMany.mockResolvedValue([
      {
        teamMemberId: "tm-1",
        quantity: 1,
        asset: { ...individualAsset, assetKits: [{ kitId: "kit-1" }] },
      },
    ]);

    const { people } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
    });

    expect(people[0].kits).toEqual([]);
    expect(people[0].items).toHaveLength(1);
    expect(dbMocks.custody.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ kitCustodyId: null }),
      })
    );
  });

  it("does not double count a quantity asset held via a kit and by operator custody", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([registeredMember()]);
    dbMocks.kitCustody.findMany.mockResolvedValue([
      {
        custodianId: "tm-1",
        kit: { id: "kit-1", name: "Field Kit" },
        inheritedCustody: [{ quantity: 2, asset: quantityAsset }],
      },
    ]);
    dbMocks.custody.findMany.mockResolvedValue([
      { teamMemberId: "tm-1", quantity: 3, asset: quantityAsset },
    ]);

    const { people } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
    });

    expect(people[0].kits[0].items[0].quantity).toBe(2);
    expect(people[0].items).toHaveLength(1);
    expect(people[0].items[0].quantity).toBe(3);
  });

  it("shows a quantity asset under each held kit with that kit's quantity", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([registeredMember()]);
    dbMocks.kitCustody.findMany.mockResolvedValue([
      {
        custodianId: "tm-1",
        kit: { id: "kit-1", name: "Kit A" },
        inheritedCustody: [{ quantity: 2, asset: quantityAsset }],
      },
      {
        custodianId: "tm-1",
        kit: { id: "kit-2", name: "Kit B" },
        inheritedCustody: [{ quantity: 5, asset: quantityAsset }],
      },
    ]);

    const { people } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
    });

    expect(people[0].kits).toEqual([
      {
        id: "kit-1",
        name: "Kit A",
        items: [
          {
            assetId: "asset-qt",
            title: "Gloves",
            type: AssetType.QUANTITY_TRACKED,
            unitOfMeasure: "pairs",
            quantity: 2,
          },
        ],
      },
      {
        id: "kit-2",
        name: "Kit B",
        items: [
          {
            assetId: "asset-qt",
            title: "Gloves",
            type: AssetType.QUANTITY_TRACKED,
            unitOfMeasure: "pairs",
            quantity: 5,
          },
        ],
      },
    ]);
    expect(people[0].items).toEqual([]);
  });

  it("includes non-registered members as their own rows", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([
      nrmMember({ name: "Zoe Volunteer" }),
    ]);

    const { people } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
    });

    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({
      userId: null,
      teamMemberId: "nrm-1",
      kind: "nrm",
      name: "Zoe Volunteer",
      email: "volunteer@example.com",
      kits: [],
      items: [],
    });
  });

  it("merges duplicate user-linked TeamMember rows into one person", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([
      registeredMember({ id: "tm-old", userId: "user-1" }),
      registeredMember({
        id: "tm-duplicate",
        userId: "user-1",
        user: {
          id: "user-1",
          displayName: null,
          firstName: "Alice",
          lastName: "Smith",
          email: "alice@example.com",
          profilePicture: null,
        },
      }),
    ]);
    dbMocks.custody.findMany.mockResolvedValue([
      {
        teamMemberId: "tm-duplicate",
        quantity: 1,
        asset: individualAsset,
      },
    ]);

    const { people, totalPeople } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
    });

    expect(totalPeople).toBe(1);
    expect(people).toHaveLength(1);
    expect(people[0]).toMatchObject({
      teamMemberId: "tm-old",
      kind: "registered",
      userId: "user-1",
    });
    expect(people[0].items).toHaveLength(1);
    expect(dbMocks.kitCustody.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          custodianId: { in: ["tm-old", "tm-duplicate"] },
        }),
      })
    );
    expect(dbMocks.custody.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          teamMemberId: { in: ["tm-old", "tm-duplicate"] },
        }),
      })
    );
  });

  it("excludes deleted, other-organization and pending-invite rows in the identity query", async () => {
    await getPeopleWithHeldEquipment({ organizationId: ORG });

    const { where } = dbMocks.teamMember.findMany.mock.calls[0][0];
    expect(where.deletedAt).toBeNull();
    expect(where.organizationId).toBe(ORG);
    expect(where.OR).toEqual([
      { userId: { not: null } },
      {
        deletedAt: null,
        organizationId: ORG,
        userId: null,
        receivedInvites: { none: { status: InviteStatuses.PENDING } },
      },
    ]);
  });

  it("returns an empty kit for a person holding it", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([registeredMember()]);
    dbMocks.kitCustody.findMany.mockResolvedValue([
      {
        custodianId: "tm-1",
        kit: { id: "kit-empty", name: "Empty Kit" },
        inheritedCustody: [],
      },
    ]);

    const { people } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
    });

    expect(people[0].kits).toEqual([
      { id: "kit-empty", name: "Empty Kit", items: [] },
    ]);
  });

  it("returns a person holding nothing with empty arrays", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([registeredMember()]);

    const { people } = await getPeopleWithHeldEquipment({
      organizationId: ORG,
    });

    expect(people[0].kits).toEqual([]);
    expect(people[0].items).toEqual([]);
  });

  it("searches names and emails, sorts alphabetically and paginates grouped totals", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([
      registeredMember({
        id: "tm-z",
        userId: "user-z",
        user: {
          id: "user-z",
          displayName: "Zara",
          firstName: null,
          lastName: null,
          email: "zara@example.com",
          profilePicture: null,
        },
      }),
      registeredMember({
        id: "tm-a",
        userId: "user-a",
        user: {
          id: "user-a",
          displayName: null,
          firstName: "Alice",
          lastName: "Smith",
          email: "alice@example.com",
          profilePicture: null,
        },
      }),
      nrmMember({ id: "nrm-m", name: "Mona" }),
    ]);

    const result = await getPeopleWithHeldEquipment({
      organizationId: ORG,
      search: "  ali ",
      page: 1,
      perPage: 2,
    });

    const { where } = dbMocks.teamMember.findMany.mock.calls[0][0];
    expect(where.AND).toEqual([
      {
        OR: [
          { name: { contains: "ali", mode: "insensitive" } },
          { email: { contains: "ali", mode: "insensitive" } },
          {
            user: {
              displayName: { contains: "ali", mode: "insensitive" },
            },
          },
          {
            user: {
              firstName: { contains: "ali", mode: "insensitive" },
            },
          },
          {
            user: {
              lastName: { contains: "ali", mode: "insensitive" },
            },
          },
          {
            user: {
              email: { contains: "ali", mode: "insensitive" },
            },
          },
        ],
      },
    ]);

    expect(result.totalPeople).toBe(3);
    expect(result.totalPages).toBe(2);
    expect(result.page).toBe(1);
    expect(result.perPage).toBe(2);
    expect(result.people.map((person) => person.name)).toEqual([
      "Alice Smith",
      "Mona",
    ]);

    const secondPage = await getPeopleWithHeldEquipment({
      organizationId: ORG,
      search: "ali",
      page: 2,
      perPage: 2,
    });
    expect(secondPage.people.map((person) => person.name)).toEqual(["Zara"]);
  });

  it("applies the organization scope to every query", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([registeredMember()]);
    dbMocks.kitCustody.findMany.mockResolvedValue([]);
    dbMocks.custody.findMany.mockResolvedValue([]);

    await getPeopleWithHeldEquipment({ organizationId: ORG });

    expect(dbMocks.teamMember.findMany.mock.calls[0][0].where).toEqual(
      expect.objectContaining({ organizationId: ORG })
    );
    expect(dbMocks.kitCustody.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          kit: { organizationId: ORG },
        }),
        select: expect.objectContaining({
          inheritedCustody: expect.objectContaining({
            where: { asset: { organizationId: ORG, archivedAt: null } },
          }),
        }),
      })
    );
    expect(dbMocks.custody.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({
          asset: { organizationId: ORG, archivedAt: null },
        }),
      })
    );
  });

  it("queries custody only for the people on the current page", async () => {
    dbMocks.teamMember.findMany.mockResolvedValue([
      registeredMember({
        id: "tm-a",
        userId: "user-a",
        user: {
          id: "user-a",
          displayName: "Alice",
          firstName: null,
          lastName: null,
          email: "a@example.com",
          profilePicture: null,
        },
      }),
      registeredMember({
        id: "tm-b",
        userId: "user-b",
        user: {
          id: "user-b",
          displayName: "Bob",
          firstName: null,
          lastName: null,
          email: "b@example.com",
          profilePicture: null,
        },
      }),
    ]);

    await getPeopleWithHeldEquipment({
      organizationId: ORG,
      page: 2,
      perPage: 1,
    });

    expect(dbMocks.kitCustody.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ custodianId: { in: ["tm-b"] } }),
      })
    );
    expect(dbMocks.custody.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: expect.objectContaining({ teamMemberId: { in: ["tm-b"] } }),
      })
    );
  });
});
