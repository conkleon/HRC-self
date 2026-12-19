/**
 * People (`/people`)
 *
 * A dedicated screen listing everyone in the selected team workspace with the
 * equipment they currently hold: kits (and the contents they inherited from
 * them) first, then standalone items.
 *
 * Team workspaces only, gated on `teamMember:read`, and only for members who
 * may see custody held by other people (`access.custody.seeAll`).
 *
 * @see {@link file://../../modules/team-member/people-custody.server.ts}
 * @see {@link file://../../components/people/people-custody-list.tsx}
 */
import { OrganizationType } from "@prisma/client";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { data, redirect } from "react-router";

import { ErrorContent } from "~/components/errors";
import type { HeaderData } from "~/components/layout/header/types";
import { PeopleCustodyList } from "~/components/people/people-custody-list";
import { getPeopleWithHeldEquipment } from "~/modules/team-member/people-custody.server";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { makeShelfError, ShelfError } from "~/utils/error";
import { computeHasActiveFilters } from "~/utils/filter-params";
import { error, getCurrentSearchParams, payload } from "~/utils/http.server";
import { getParamsValues } from "~/utils/list";
import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";
import { requirePermission } from "~/utils/roles.server";

export const meta: MetaFunction = () => [
  { title: appendToMetaTitle("People") },
];

export const handle = {
  breadcrumb: () => "People",
};

export async function loader({ context, request }: LoaderFunctionArgs) {
  const { userId } = context.getSession();

  try {
    const { organizationId, currentOrganization, access } =
      await requirePermission({
        userId,
        request,
        entity: PermissionEntity.teamMember,
        action: PermissionAction.read,
      });

    if (currentOrganization.type !== OrganizationType.TEAM) {
      return redirect("/assets");
    }

    if (!access.custody.seeAll) {
      throw new ShelfError({
        cause: null,
        title: "Unauthorized",
        message:
          "You do not have permission to view custody held by other people.",
        additionalData: { userId, organizationId },
        status: 403,
        label: "Permission",
        shouldBeCaptured: false,
      });
    }

    const searchParams = getCurrentSearchParams(request);
    const { page, perPageParam, search } = getParamsValues(searchParams);
    const {
      people,
      totalPeople,
      page: resolvedPage,
      perPage,
      totalPages,
    } = await getPeopleWithHeldEquipment({
      organizationId,
      search,
      page,
      perPage: perPageParam,
    });

    const header: HeaderData = {
      title: "People",
    };

    const modelName = {
      singular: "person",
      plural: "people",
    };

    return payload({
      header,
      people,
      search,
      modelName,
      searchFieldLabel: "Search by name or email",
      searchFieldTooltip: {
        title: "Search people",
        text: "Search people by name or email address.",
      },
      page: resolvedPage,
      perPage,
      totalPages,
      totalItems: totalPeople,
      hasActiveFilters: computeHasActiveFilters(searchParams),
    });
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    throw data(error(reason), { status: reason.status });
  }
}

export const ErrorBoundary = () => <ErrorContent />;

export default function PeoplePage() {
  return <PeopleCustodyList />;
}
