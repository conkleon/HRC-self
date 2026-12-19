/**
 * People custody list: one row per person, with their held equipment.
 *
 * The asset-shaped `List` component does not fit a person row, so this renders
 * its own table while borrowing the shared table, filters, pagination and
 * empty-state pieces.
 *
 * @see {@link file://../../routes/_layout+/people.tsx}
 */
import { AssetType } from "@prisma/client";
import { Link, useLoaderData } from "react-router";

import Header from "~/components/layout/header";
import { ListContentWrapper } from "~/components/list/content-wrapper";
import { EmptyState } from "~/components/list/empty-state";
import { Filters } from "~/components/list/filters";
import { Pagination } from "~/components/list/pagination";
import { GrayBadge } from "~/components/shared/gray-badge";
import { Table, Td, Th, Tr } from "~/components/table";
import { TeamMemberBadge } from "~/components/user/team-member-badge";
import { useOrganizationRoles } from "~/hooks/use-organization-roles";
import type {
  HeldAsset,
  PersonWithHeldEquipment,
} from "~/modules/team-member/people-custody.server";
import type { loader } from "~/routes/_layout+/people";
import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";
import { userHasPermission } from "~/utils/permissions/permission.validator.client";

export function PeopleCustodyList() {
  const { people } = useLoaderData<typeof loader>();
  const roles = useOrganizationRoles();
  const canEditNrm = userHasPermission({
    roles,
    entity: PermissionEntity.nonRegisteredMember,
    action: PermissionAction.update,
  });
  const hasPeople = people.length > 0;

  return (
    <>
      <Header />
      <ListContentWrapper>
        <Filters />
        {hasPeople ? (
          <div className="-mx-4 border border-gray-200 bg-white md:mx-0 md:rounded">
            <Table>
              <thead className="border-b">
                <tr>
                  <Th>Person</Th>
                  <Th>Equipment</Th>
                </tr>
              </thead>
              <tbody>
                {people.map((person) => (
                  <Tr key={person.teamMemberId}>
                    <Td className="w-[260px] whitespace-normal align-top">
                      <PersonCell person={person} canEditNrm={canEditNrm} />
                    </Td>
                    <Td className="w-full whitespace-normal align-top">
                      <EquipmentCell person={person} />
                    </Td>
                  </Tr>
                ))}
              </tbody>
            </Table>
            <Pagination />
          </div>
        ) : (
          <div className="-mx-4 border border-gray-200 bg-white md:mx-0 md:rounded">
            <EmptyState
              customContent={{
                title: "No people yet",
                text: "People in this workspace will appear here once they are added.",
              }}
            />
          </div>
        )}
      </ListContentWrapper>
    </>
  );
}

function PersonCell({
  person,
  canEditNrm,
}: {
  person: PersonWithHeldEquipment;
  canEditNrm: boolean;
}) {
  const href =
    person.kind === "registered" && person.userId
      ? `/settings/team/users/${person.userId}`
      : canEditNrm
      ? `/settings/team/nrm/${person.teamMemberId}/edit`
      : "/settings/team/nrm";

  const badgeMember = {
    name: person.name,
    user: person.userId
      ? {
          id: person.userId,
          displayName: person.name,
          email: person.email ?? undefined,
          profilePicture: person.avatar,
        }
      : null,
  };

  return (
    <div className="flex min-w-0 flex-col gap-1">
      <div className="flex flex-wrap items-center gap-2">
        <Link to={href} className="font-medium text-gray-900 hover:underline">
          {person.kind === "registered" ? (
            <TeamMemberBadge teamMember={badgeMember} />
          ) : (
            <span className="inline-flex items-center gap-1">
              <img
                src="/static/images/default_pfp.jpg"
                alt=""
                className="size-4 rounded-full"
              />
              <span>{person.name}</span>
            </span>
          )}
        </Link>
        {person.kind === "nrm" ? <GrayBadge>Non-registered</GrayBadge> : null}
      </div>
      {person.email ? (
        <span className="text-xs text-gray-500">{person.email}</span>
      ) : null}
    </div>
  );
}

function EquipmentCell({ person }: { person: PersonWithHeldEquipment }) {
  if (person.kits.length === 0 && person.items.length === 0) {
    return <span className="text-sm text-gray-500">No equipment held</span>;
  }

  return (
    <div className="flex flex-col gap-2">
      {person.kits.length > 0 ? (
        <ul className="flex flex-col gap-2">
          {person.kits.map((kit) => (
            <li key={kit.id}>
              <div className="font-medium">
                <Link
                  to={`/kits/${kit.id}`}
                  className="text-gray-900 hover:underline"
                >
                  {kit.name}
                </Link>
              </div>
              {kit.items.length === 0 ? (
                <p className="pl-4 text-xs text-gray-500">No items in kit</p>
              ) : (
                <ul className="mt-1 flex flex-col gap-1 pl-4">
                  {kit.items.map((item) => (
                    <li key={item.assetId} className="text-sm">
                      <HeldAssetLine asset={item} />
                    </li>
                  ))}
                </ul>
              )}
            </li>
          ))}
        </ul>
      ) : null}
      {person.items.length > 0 ? (
        <ul className="flex flex-col gap-1">
          {person.items.map((item) => (
            <li key={item.assetId} className="text-sm">
              <HeldAssetLine asset={item} />
            </li>
          ))}
        </ul>
      ) : null}
    </div>
  );
}

function HeldAssetLine({ asset }: { asset: HeldAsset }) {
  const showQuantity =
    asset.type === AssetType.QUANTITY_TRACKED || asset.quantity > 1;
  const unit = asset.unitOfMeasure ? ` ${asset.unitOfMeasure}` : "";

  return (
    <span className="inline-flex flex-wrap items-center gap-1">
      <Link
        to={`/assets/${asset.assetId}`}
        className="text-gray-700 hover:underline"
      >
        {asset.title}
      </Link>
      {showQuantity ? (
        <span className="text-xs text-gray-500">
          {`× ${asset.quantity}${unit}`}
        </span>
      ) : null}
    </span>
  );
}
