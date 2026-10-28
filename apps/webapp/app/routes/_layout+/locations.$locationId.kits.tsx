import type { Prisma } from "@prisma/client";
import { Trans, useTranslation } from "react-i18next";
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";
import { data, useParams } from "react-router";
import z from "zod";
import { AssetCodeBadge } from "~/components/assets/asset-code-badge";
import { CategoryBadge } from "~/components/assets/category-badge";
import DynamicDropdown from "~/components/dynamic-dropdown/dynamic-dropdown";
import { ChevronRight } from "~/components/icons/library";
import KitImage from "~/components/kits/kit-image";
import { KitStatusBadge } from "~/components/kits/kit-status-badge";
import ContextualModal from "~/components/layout/contextual-modal";
import ContextualSidebar from "~/components/layout/contextual-sidebar";
import type { HeaderData } from "~/components/layout/header/types";
import { List } from "~/components/list";
import { Filters } from "~/components/list/filters";
import KitListBulkActionsDropdown from "~/components/location/kit-list-bulk-actions-dropdown";
import KitRowActionsDropdown from "~/components/location/kit-row-actions-dropdown";
import { Button } from "~/components/shared/button";
import { EmptyTableValue } from "~/components/shared/empty-table-value";
import { GrayBadge } from "~/components/shared/gray-badge";
import { InfoTooltip } from "~/components/shared/info-tooltip";
import TextualDivider from "~/components/shared/textual-divider";
import { Td, Th } from "~/components/table";
import { TeamMemberBadge } from "~/components/user/team-member-badge";
import When from "~/components/when/when";
import { useCurrentOrganization } from "~/hooks/use-current-organization";
import { hasGetAllValue } from "~/hooks/use-model-filters";
import { useOrganizationRoles } from "~/hooks/use-organization-roles";
import { CurrentSearchParamsSchema } from "~/modules/asset/utils.server";
import { resolveDisplayCode } from "~/modules/barcode/display";
import { resolveLocationKitIds } from "~/modules/location/bulk-select.server";
import {
  getLocationKits,
  updateLocationKits,
} from "~/modules/location/service.server";
import { getTeamMemberForCustodianFilter } from "~/modules/team-member/service.server";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { updateCookieWithPerPage } from "~/utils/cookies.server";
import { redactCustodianForViewer } from "~/utils/custody-visibility.server";
import { sendNotification } from "~/utils/emitter/send-notification.server";
import { makeShelfError } from "~/utils/error";
import {
  payload,
  error,
  getCurrentSearchParams,
  getParams,
  parseData,
} from "~/utils/http.server";
import { getParamsValues } from "~/utils/list";
import type { OrganizationPermissionSettings } from "~/utils/permissions/custody-and-bookings-permissions.validator.client";
import { userHasCustodyViewPermission } from "~/utils/permissions/custody-and-bookings-permissions.validator.client";
import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";

import { userHasPermission } from "~/utils/permissions/permission.validator.client";
import { requirePermission } from "~/utils/roles.server";
import { resolveTeamMemberName } from "~/utils/user";

const paramsSchema = z.object({ locationId: z.string() });

export const meta: MetaFunction<typeof loader> = ({ loaderData }) => [
  { title: loaderData ? appendToMetaTitle(loaderData.header.title) : "" },
];

export async function loader({ context, request, params }: LoaderFunctionArgs) {
  const { userId } = context.getSession();
  const { locationId } = getParams(params, paramsSchema);

  try {
    const { organizationId, access } = await requirePermission({
      userId,
      request,
      entity: PermissionEntity.location,
      action: PermissionAction.read,
    });

    const searchParams = getCurrentSearchParams(request);
    const {
      page,
      perPageParam,
      search,
      orderBy,
      orderDirection,
      teamMemberIds,
    } = getParamsValues(searchParams);
    const cookie = await updateCookieWithPerPage(request, perPageParam);
    const { perPage } = cookie;

    const [{ kits, totalKits }, { teamMembers, totalTeamMembers }] =
      await Promise.all([
        getLocationKits({
          organizationId,
          id: locationId,
          page,
          perPage,
          search,
          orderBy,
          orderDirection,
          teamMemberIds,
        }),
        getTeamMemberForCustodianFilter({
          organizationId,
          getAll:
            searchParams.has("getAll") &&
            hasGetAllValue(searchParams, "teamMember"),
          selectedTeamMembers: teamMemberIds,
          filterByUserId: !access.custody.seeAll, // When the user cannot see all custody, only return their own team member
          userId,
        }),
      ]);

    const modelName = {
      singular: "kit",
      plural: "kits",
    };

    const totalPages = Math.ceil(totalKits / perPage);

    const header: HeaderData = {
      title: `Kits in ${locationId}`,
      subHeading: locationId,
    };

    return payload({
      modelName,
      // The custodian's name and user.email are on every row regardless of
      // whether the UI draws them, so a viewer without custody visibility can
      // read them straight out of the route's data payload. Redact here, not
      // in the component.
      items: redactCustodianForViewer(kits, {
        canSeeAllCustody: access.custody.seeAll,
        userId,
      }),
      page,
      totalItems: totalKits,
      perPage,
      totalPages,
      header,
      teamMembers,
      totalTeamMembers,
    });
  } catch (cause) {
    const reason = makeShelfError(cause, { userId, locationId });
    throw data(error(reason), { status: reason.status });
  }
}

export async function action({ context, request, params }: ActionFunctionArgs) {
  const { userId } = context.getSession();
  const { locationId } = getParams(params, paramsSchema);

  try {
    const { organizationId } = await requirePermission({
      request,
      userId,
      entity: PermissionEntity.location,
      action: PermissionAction.manageKits,
    });

    const formData = await request.formData();
    const intent = formData.get("intent") as string;

    switch (intent) {
      case "removeKit": {
        const { kitId } = parseData(formData, z.object({ kitId: z.string() }));

        await updateLocationKits({
          organizationId,
          locationId,
          userId,
          request,
          kitIds: [],
          removedKitIds: [kitId],
        });

        sendNotification({
          title: "toasts.locationsLocationidKits.kitRemoved",
          message: "toasts.locationsLocationidKits.kitAndItsAssetsHave",
          icon: { name: "success", variant: "success" },
          senderId: userId,
        });

        return payload({ success: true });
      }

      case "bulk-remove-kits": {
        // `currentSearchParams` comes from the submitted form, not `request.url`
        // — the dialog posts to a bare action URL, so the request carries no
        // query string and "select all" would match every kit here.
        const { kitIds, currentSearchParams } = parseData(
          formData,
          z
            .object({
              kitIds: z.array(z.string()).min(1),
            })
            .and(CurrentSearchParamsSchema)
        );

        const resolvedKitIds = await resolveLocationKitIds({
          ids: kitIds,
          organizationId,
          locationId,
          currentSearchParams,
        });

        if (resolvedKitIds.length === 0) {
          return payload({
            success: true,
            message: "No kits matched the current selection",
          });
        }

        await updateLocationKits({
          organizationId,
          locationId,
          userId,
          request,
          kitIds: [],
          removedKitIds: resolvedKitIds,
        });

        sendNotification({
          title: "toasts.locationsLocationidKits.kitsRemoved",
          message: "toasts.locationsLocationidKits.kitSAndTheirAssets",
          icon: { name: "success", variant: "success" },
          senderId: userId,
          values: { resolvedKitIdsCount: resolvedKitIds.length },
        });

        return payload({ success: true });
      }

      default:
        throw new Error(`Unsupported intent: ${intent}`);
    }
  } catch (cause) {
    const reason = makeShelfError(cause, { userId, locationId });
    return data(error(reason), { status: reason.status });
  }
}

export default function LocationKits() {
  const { t } = useTranslation();
  const roles = useOrganizationRoles();
  const { locationId } = useParams<z.infer<typeof paramsSchema>>();
  const userRoleCanManageKits = userHasPermission({
    roles,
    entity: PermissionEntity.location,
    action: PermissionAction.manageKits,
  });

  const organization = useCurrentOrganization();
  const canReadCustody = userHasCustodyViewPermission({
    roles,
    organization: organization as OrganizationPermissionSettings, // Here we can be sure as TeamMemberBadge is only used in the context of an organization/logged in route
  });

  return (
    <>
      <ContextualSidebar />
      <ContextualModal />

      <TextualDivider
        text={t("locations.locationsLocationidKits.kits")}
        className="mb-4 lg:hidden"
      />
      <div className="flex flex-col md:gap-2">
        <Filters
          className="responsive-filters mb-2 lg:mb-0"
          slots={{
            "right-of-search": (
              <When truthy={canReadCustody}>
                <div className="flex flex-col gap-2">
                  <DynamicDropdown
                    trigger={
                      <div className="flex items-center gap-2">
                        {t("locations.locationsLocationidKits.custodian")}
                        <ChevronRight className="rotate-90" />
                      </div>
                    }
                    triggerWrapperClassName="h-[42px] w-full whitespace-nowrap rounded border border-gray-300 px-[14px] text-[14px] text-gray-500 hover:cursor-pointer md:w-auto"
                    model={{
                      name: "teamMember",
                      queryKey: "name",
                      deletedAt: null,
                      // A read FILTER — the workspace custody override governs.
                      custodyPurpose: "custody-filter",
                    }}
                    label={t(
                      "locations.locationsLocationidKits.filterByCustodian"
                    )}
                    placeholder={t(
                      "locations.locationsLocationidKits.searchTeamMembers"
                    )}
                    initialDataKey="teamMembers"
                    countKey="totalTeamMembers"
                    renderItem={(item) => resolveTeamMemberName(item, true)}
                    withoutValueItem={{
                      id: "without-custody",
                      name: "Without custody",
                    }}
                  />
                </div>
              </When>
            ),
          }}
        >
          <div className="mt-2 flex w-full items-center gap-2  md:mt-0">
            <When truthy={userRoleCanManageKits}>
              <div className="mt-2 flex w-full items-center gap-2  md:mt-0">
                <Button
                  icon="scan"
                  variant="secondary"
                  to={`/locations/${locationId}/scan-assets-kits`}
                  width="full"
                >
                  {t("locations.locationsLocationidKits.scan")}
                </Button>
                <Button
                  to="manage-kits"
                  variant="primary"
                  width="full"
                  className="whitespace-nowrap"
                >
                  {t("locations.locationsLocationidKits.addKits")}
                </Button>
              </div>
            </When>
          </div>
        </Filters>

        <List
          className=""
          ItemComponent={Row}
          extraItemComponentProps={{
            canReadCustody,
            userRoleCanManageKits,
          }}
          bulkActions={
            userRoleCanManageKits ? <KitListBulkActionsDropdown /> : undefined
          }
          headerChildren={
            <>
              <Th>{t("locations.locationsLocationidKits.category")}</Th>
              <Th className="flex items-center gap-1 whitespace-nowrap md:border-b-0">
                {t("locations.locationsLocationidKits.custodian")}{" "}
                <InfoTooltip
                  iconClassName="size-4"
                  content={
                    <>
                      <h6>
                        {t("locations.locationsLocationidKits.kitCustody")}
                      </h6>
                      <p>
                        <Trans
                          t={t}
                          i18nKey="locations.locationsLocationidKits.thisColumnShowsIfA"
                          components={[<GrayBadge key="slot0" />]}
                        />
                      </p>
                    </>
                  }
                />
              </Th>
              <When truthy={userRoleCanManageKits}>
                <Th />
              </When>
            </>
          }
          customEmptyStateContent={
            userRoleCanManageKits
              ? {
                  title: t(
                    "locations.locationsLocationidKits.youHaventAddedAnyKits"
                  ),
                  text: t(
                    "locations.locationsLocationidKits.whatAreYouWaitingFor"
                  ),
                  newButtonRoute: "manage-kits",
                  newButtonContent: "Add kit",
                }
              : {
                  title: t(
                    "locations.locationsLocationidKits.thereAreCurrentlyNoKits"
                  ),
                  text: t(
                    "locations.locationsLocationidKits.kitsPlacedAtThisLocation"
                  ),
                }
          }
        />
      </div>
    </>
  );
}

const Row = ({
  item,
  extraProps,
}: {
  item: Prisma.KitGetPayload<{
    include: {
      category: true;
      qrCodes: { take: 1; select: { id: true } };
      barcodes: { select: { id: true; type: true; value: true } };
      custody: {
        select: {
          custodian: {
            select: { id: true; name: true; user: true };
          };
        };
      };
      _count: { select: { assetKits: true } };
    };
  }>;
  extraProps: { canReadCustody: boolean; userRoleCanManageKits: boolean };
}) => {
  const { category, custody } = item;
  // why: this is a kit-listing surface, and kits are code-bearing entities.
  // It was the only one whose query did not even fetch the relations, so the
  // chip could not be rendered here at all. See
  // `.claude/rules/code-bearing-entity-list-consistency.md`.
  const currentOrganization = useCurrentOrganization();
  const displayCode = currentOrganization
    ? resolveDisplayCode({
        entity: item,
        organization: currentOrganization,
        entityKind: "kit",
      })
    : null;

  return (
    <>
      {/* Name */}
      <Td className="w-full min-w-[330px] p-0 md:p-0">
        <div className="flex justify-between gap-3 p-4 md:px-6">
          <div className="flex items-center gap-3">
            <div className="flex size-14 shrink-0 items-center justify-center">
              <KitImage
                kit={{
                  kitId: item.id,
                  image: item.image,
                  imageExpiration: item.imageExpiration,
                  alt: item.name,
                }}
                alt={item.name}
                className="size-full rounded border object-cover"
              />
            </div>
            <div className="flex flex-col gap-y-1">
              <span className="word-break whitespace-break-spaces font-medium">
                <Button
                  to={`/kits/${item.id}`}
                  variant="link"
                  className="text-left text-gray-900 hover:text-gray-700"
                  target="_blank"
                  onlyNewTabIconOnHover={true}
                >
                  {item.name}
                </Button>
              </span>
              {/* `_count.assetKits` counts the active members marked
                  unavailable (see `getLocationKits`). */}
              <KitStatusBadge
                status={item.status}
                availableToBook={item._count.assetKits === 0}
              />
              {displayCode ? <AssetCodeBadge {...displayCode} /> : null}
            </div>
          </div>
        </div>
      </Td>

      {/* Category*/}
      <Td>
        <CategoryBadge category={category} />
      </Td>

      {/* Custodian */}
      <When truthy={extraProps.canReadCustody}>
        <Td>
          {custody?.custodian ? (
            <TeamMemberBadge teamMember={custody.custodian} />
          ) : (
            <EmptyTableValue />
          )}
        </Td>
      </When>
      <When truthy={extraProps.userRoleCanManageKits}>
        <Td>
          <KitRowActionsDropdown kit={item} />
        </Td>
      </When>
    </>
  );
};
