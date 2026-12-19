/**
 * People custody: who in the workspace holds what.
 *
 * Lists every person of a team workspace (registered members, merged by user
 * account, and non-registered members) with the kits and standalone assets
 * they currently hold. Only the page's people are queried for custody, so the
 * screen stays a constant number of queries regardless of headcount.
 *
 * Kit contents come from the custody rows inherited from the kit
 * (`KitCustody.inheritedCustody`), never from current kit membership: an item
 * moved into a kit after it was handed out is not in that person's hands.
 *
 * @see {@link file://../../routes/_layout+/people.tsx}
 * @see {@link file://../../components/people/people-custody-list.tsx}
 * @see {@link file://./nrm-scope.ts}
 */
import type { AssetType, Prisma } from "@prisma/client";
import { db } from "~/database/db.server";
import { ShelfError } from "~/utils/error";
import { resolveTeamMemberName } from "~/utils/user";
import { getNrmIndexWhere } from "./nrm-scope";

/** A single asset held by a person, with the units they hold. */
export type HeldAsset = {
  assetId: string;
  title: string;
  type: AssetType;
  unitOfMeasure: string | null;
  quantity: number;
};

/** A kit held by a person, with the contents inherited from that kit. */
export type HeldKit = {
  id: string;
  name: string;
  items: HeldAsset[];
};

/** One person row: a registered account or a non-registered member. */
export type PersonWithHeldEquipment = {
  userId: string | null;
  teamMemberId: string;
  kind: "registered" | "nrm";
  name: string;
  email: string | null;
  avatar: string | null;
  kits: HeldKit[];
  items: HeldAsset[];
};

export type PeopleCustodyResult = {
  people: PersonWithHeldEquipment[];
  totalPeople: number;
  page: number;
  perPage: number;
  totalPages: number;
};

/** Page size when the caller supplies no usable value. */
const DEFAULT_PER_PAGE = 20;

/** A person while their duplicate member rows are being merged. */
type PersonAccumulator = PersonWithHeldEquipment & { memberIds: string[] };

/**
 * Lists the workspace's people together with the equipment they hold.
 *
 * @param params.organizationId - The active organization
 * @param params.search - Optional search over names and emails
 * @param params.page - 1-based page number
 * @param params.perPage - Page size
 * @returns One page of people, each with kits first and standalone items after
 */
export async function getPeopleWithHeldEquipment({
  organizationId,
  search,
  page,
  perPage,
}: {
  organizationId: string;
  search?: string | null;
  page?: number;
  perPage?: number;
}): Promise<PeopleCustodyResult> {
  const normalizedSearch = search?.trim() || undefined;
  const currentPage =
    typeof page === "number" && Number.isFinite(page) && page > 0
      ? Math.floor(page)
      : 1;
  const pageSize =
    typeof perPage === "number" && Number.isFinite(perPage) && perPage > 0
      ? Math.floor(perPage)
      : DEFAULT_PER_PAGE;

  try {
    /**
     * Every non-deleted person of the workspace: registered rows (linked to a
     * user) plus the NRM population, which `getNrmIndexWhere` defines once and
     * excludes pending-invite placeholders from.
     */
    const nrmScope = getNrmIndexWhere({ organizationId });
    const where: Prisma.TeamMemberWhereInput = {
      deletedAt: null,
      organizationId,
      OR: [{ userId: { not: null } }, nrmScope],
    };

    if (normalizedSearch) {
      where.AND = [
        {
          OR: [
            { name: { contains: normalizedSearch, mode: "insensitive" } },
            { email: { contains: normalizedSearch, mode: "insensitive" } },
            {
              user: {
                displayName: {
                  contains: normalizedSearch,
                  mode: "insensitive",
                },
              },
            },
            {
              user: {
                firstName: { contains: normalizedSearch, mode: "insensitive" },
              },
            },
            {
              user: {
                lastName: { contains: normalizedSearch, mode: "insensitive" },
              },
            },
            {
              user: {
                email: { contains: normalizedSearch, mode: "insensitive" },
              },
            },
          ],
        },
      ];
    }

    const rows = await db.teamMember.findMany({
      where,
      select: {
        id: true,
        name: true,
        email: true,
        userId: true,
        user: {
          select: {
            id: true,
            displayName: true,
            firstName: true,
            lastName: true,
            email: true,
            profilePicture: true,
          },
        },
      },
      orderBy: [{ createdAt: "asc" }, { id: "asc" }],
    });

    /**
     * Duplicate TeamMember rows for the same user account are one person. NRMs
     * have no account, so each keeps its own row.
     */
    const byKey = new Map<string, PersonAccumulator>();
    for (const row of rows) {
      const key = row.userId ? `user:${row.userId}` : `member:${row.id}`;
      const existing = byKey.get(key);
      if (existing) {
        existing.memberIds.push(row.id);
        continue;
      }

      byKey.set(key, {
        userId: row.userId ?? null,
        teamMemberId: row.id,
        kind: row.userId ? "registered" : "nrm",
        name: resolveTeamMemberName(row),
        email: row.user?.email ?? row.email ?? null,
        avatar: row.user?.profilePicture ?? null,
        kits: [],
        items: [],
        memberIds: [row.id],
      });
    }

    const sorted = [...byKey.values()].sort((a, b) => {
      const byName = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
      return byName !== 0
        ? byName
        : a.teamMemberId.localeCompare(b.teamMemberId);
    });

    const totalPeople = sorted.length;
    const totalPages = Math.ceil(totalPeople / pageSize);
    const start = (currentPage - 1) * pageSize;
    const pagePeople = sorted.slice(start, start + pageSize);

    if (pagePeople.length > 0) {
      const memberToPerson = new Map<string, PersonAccumulator>();
      for (const person of pagePeople) {
        for (const memberId of person.memberIds) {
          memberToPerson.set(memberId, person);
        }
      }
      const pageMemberIds = [...memberToPerson.keys()];

      const [kitCustodies, custodies] = await Promise.all([
        db.kitCustody.findMany({
          where: {
            custodianId: { in: pageMemberIds },
            kit: { organizationId },
          },
          select: {
            custodianId: true,
            kit: { select: { id: true, name: true } },
            inheritedCustody: {
              where: { asset: { organizationId, archivedAt: null } },
              select: {
                quantity: true,
                asset: {
                  select: {
                    id: true,
                    title: true,
                    type: true,
                    unitOfMeasure: true,
                  },
                },
              },
              orderBy: { asset: { title: "asc" } },
            },
          },
        }),
        db.custody.findMany({
          where: {
            teamMemberId: { in: pageMemberIds },
            kitCustodyId: null,
            asset: { organizationId, archivedAt: null },
          },
          select: {
            teamMemberId: true,
            quantity: true,
            asset: {
              select: {
                id: true,
                title: true,
                type: true,
                unitOfMeasure: true,
              },
            },
          },
          orderBy: { asset: { title: "asc" } },
        }),
      ]);

      for (const kitCustody of kitCustodies) {
        const person = memberToPerson.get(kitCustody.custodianId);
        if (!person) continue;

        person.kits.push({
          id: kitCustody.kit.id,
          name: kitCustody.kit.name,
          items: kitCustody.inheritedCustody.map(({ quantity, asset }) => ({
            assetId: asset.id,
            title: asset.title,
            type: asset.type,
            unitOfMeasure: asset.unitOfMeasure,
            quantity,
          })),
        });
      }

      /** Operator custody can carry several source rows for one asset; sum them. */
      const standalone = new Map<
        string,
        { person: PersonAccumulator; item: HeldAsset }
      >();
      for (const custody of custodies) {
        const person = memberToPerson.get(custody.teamMemberId);
        if (!person) continue;

        const key = `${person.teamMemberId}:${custody.asset.id}`;
        const existing = standalone.get(key);
        if (existing) {
          existing.item.quantity += custody.quantity;
          continue;
        }

        standalone.set(key, {
          person,
          item: {
            assetId: custody.asset.id,
            title: custody.asset.title,
            type: custody.asset.type,
            unitOfMeasure: custody.asset.unitOfMeasure,
            quantity: custody.quantity,
          },
        });
      }
      for (const { person, item } of standalone.values()) {
        person.items.push(item);
      }
    }

    const people = pagePeople.map((person) => {
      const { memberIds: _memberIds, ...rest } = person;
      return rest;
    });

    return {
      people,
      totalPeople,
      page: currentPage,
      perPage: pageSize,
      totalPages,
    };
  } catch (cause) {
    throw new ShelfError({
      cause,
      message: "Something went wrong while getting people",
      additionalData: { organizationId, search, page, perPage },
      label: "Team",
    });
  }
}
