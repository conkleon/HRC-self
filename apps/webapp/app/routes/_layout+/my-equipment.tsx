/**
 * My Equipment (`/my-equipment`)
 *
 * The in-app self-service page for signed-in members. A Base member lands
 * here, sees the equipment offered for self-service (kits first, then items)
 * and takes or returns custody through the list or by scanning a code.
 * Owners, Administrators and global admins also land here, keep their full
 * navigation, and see a setup empty state when self-service is turned off.
 *
 * Everything is decided on the server: the workspace and role come from the
 * membership, the caller's team member is resolved from their account (never
 * from the form), and take and return re-check the offer and the holder.
 *
 * @see {@link file://../../modules/self-custody/browse.server.ts}
 * @see {@link file://../../modules/self-custody/custody.server.ts}
 * @see {@link file://../../modules/self-custody/kit-custody.server.ts}
 * @see {@link file://../../modules/self-custody/quantity.server.ts}
 * @see {@link file://../../components/self-custody/browse-lists.tsx}
 * @see {@link file://../../components/self-custody/scanned-item.tsx}
 * @see {@link file://../../components/self-custody/scan-code.tsx}
 */
import { OrganizationType } from "@prisma/client";
import { useTranslation } from "react-i18next";
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";
import { data, redirect, useActionData, useLoaderData } from "react-router";
import { z } from "zod";

import { ErrorContent } from "~/components/errors";
import {
  ListTabs,
  MyItems,
  OfferedItems,
} from "~/components/self-custody/browse-lists";
import type {
  BrowseFilterOptions,
  BrowseItem,
  BrowseItemsPage,
  BrowseTab,
} from "~/components/self-custody/browse-lists";
import { ScanCodeButton } from "~/components/self-custody/scan-code";
import {
  SCAN_PARAM,
  SCAN_TYPE_PARAM,
  ScannedItemPanel,
} from "~/components/self-custody/scanned-item";
import type { ScannedResult } from "~/components/self-custody/scanned-item";
import {
  DoneNotice,
  FormError,
} from "~/components/self-custody/self-custody-steps";
import { Button } from "~/components/shared/button";
import { db } from "~/database/db.server";
import { getSelectedOrganization } from "~/modules/organization/context.server";
import {
  listBrowseFilterOptions,
  listOfferedItems,
  listVolunteerItems,
} from "~/modules/self-custody/browse.server";
import type { BrowseFilters } from "~/modules/self-custody/browse.server";
import {
  getScannedCodeState,
  selfReturnCustody,
  selfTakeCustody,
} from "~/modules/self-custody/custody.server";
import type { SelfCustodyState } from "~/modules/self-custody/custody.server";
import {
  selfReturnKitCustody,
  selfTakeKitCustody,
} from "~/modules/self-custody/kit-custody.server";
import {
  hasSelfCustodyOffer,
  resolveSelfCustodyOffer,
} from "~/modules/self-custody/offer.server";
import {
  selfReturnQuantity,
  selfTakeQuantity,
} from "~/modules/self-custody/quantity.server";
import { ReturnNoteSchema } from "~/modules/self-custody/return-note";
import { getSelfCustodySettings } from "~/modules/self-custody/settings.server";
import { ensureUserTeamMember } from "~/modules/user/service.server";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { ShelfError, makeShelfError } from "~/utils/error";
import type { AdditionalData } from "~/utils/error";
import type { DataOrErrorResponse } from "~/utils/http.server";
import { assertIsPost, error, parseData, payload } from "~/utils/http.server";
import {
  PermissionAction,
  PermissionEntity,
  roleHasPermission,
} from "~/utils/permissions/permission.data";
import { hasPermission } from "~/utils/permissions/permission.validator.server";
import { resolveRole } from "~/utils/permissions/role-access";
import { isAdmin } from "~/utils/roles.server";
import { resolveUserDisplayName } from "~/utils/user";
import { requiredNumberFromString } from "~/utils/zod-numeric";

export const meta: MetaFunction = () => [
  { title: appendToMetaTitle("My equipment") },
];

export const handle = {
  breadcrumb: () => "My equipment",
};

/** Longest search the list accepts; anything longer is cut, not refused. */
const MAX_QUERY_LENGTH = 100;

/** Longest code a scan may carry; real QR ids and barcodes are far shorter. */
const MAX_CODE_LENGTH = 200;

const IntentSchema = z.object({
  intent: z.enum(["take", "return", "scan-take", "scan-return"]),
});

const ScannedCodeSchema = z.object({
  code: z.string().trim().min(1).max(MAX_CODE_LENGTH),
  codeType: z.enum(["qr", "barcode", "samId"]),
});

/** Take or return names one target: a kit, or else a single item. */
const ItemActionSchema = z.union([
  z.object({ kitId: z.string().min(1) }),
  z.object({ assetId: z.string().min(1) }),
]);

/**
 * The unit count a quantity-tracked row posts: how many to take, or how many
 * came back. Its range depends on the item and is checked by the service.
 */
const UnitsSchema = z.object({
  units: requiredNumberFromString({ fieldName: "Quantity" }).pipe(
    z
      .number()
      .int("validation.token.enterAWholeNumber")
      .nonnegative("validation.token.enter0OrMore")
  ),
});

/** What the page shows, decided by the loader. */
type MyEquipmentView =
  | {
      view: "disabled";
      workspaceName: string;
      canManageSettings: boolean;
    }
  | {
      view: "lists";
      workspaceName: string;
      member: { id: string; name: string };
      tab: BrowseTab;
      myItems: BrowseItem[];
      list: BrowseItemsPage;
      filters: BrowseFilters;
      filterOptions: BrowseFilterOptions;
      /** The code in `?scan=`, resolved; null when nothing was scanned. */
      scanned: ScannedResult | null;
    };

/** Reads the list's filters from the URL; unknown values fall back to "any". */
function filtersFrom(url: URL): BrowseFilters {
  const kind = url.searchParams.get("kind");
  return {
    query: (url.searchParams.get("q") ?? "").trim().slice(0, MAX_QUERY_LENGTH),
    kind: kind === "item" || kind === "kit" ? kind : "all",
    locationId: url.searchParams.get("location") || null,
    categoryId: url.searchParams.get("category") || null,
  };
}

/** The scanned code in the URL, or null when there is none or it is malformed. */
function scannedCodeFrom(url: URL) {
  const parsed = ScannedCodeSchema.safeParse({
    code: url.searchParams.get(SCAN_PARAM),
    codeType: url.searchParams.get(SCAN_TYPE_PARAM),
  });
  return parsed.success ? parsed.data : null;
}

/** Whether the member's own list holds the scanned item or kit. */
function isHeldBy(state: SelfCustodyState | null, myItems: BrowseItem[]) {
  if (state?.kind !== "in-custody") return false;
  const kind = state.item.kind === "kit" ? "kit" : "item";
  return myItems.some(
    (entry) => entry.kind === kind && entry.id === state.item.id
  );
}

/** A refusal with a fixed status and message, never sent to Sentry. */
function refuse(
  status: 400 | 403,
  message: string,
  additionalData: AdditionalData
) {
  return new ShelfError({
    cause: null,
    title: "Self-service",
    message,
    additionalData,
    label: "Custody",
    status,
    shouldBeCaptured: false,
  });
}

/**
 * Resolves the signed-in caller's user-linked TeamMember in the workspace,
 * creating a live one when the account has none yet. Mirrors
 * `ensureUserTeamMember`: the caller's account, never a client-provided id.
 */
async function resolveCallerMember({
  userId,
  organizationId,
}: {
  userId: string;
  organizationId: string;
}): Promise<{ id: string; name: string }> {
  const existing = await db.teamMember.findFirst({
    where: { userId, organizationId, deletedAt: null },
    select: { id: true, name: true },
  });
  if (existing) return existing;

  const user = await db.user.findUniqueOrThrow({
    where: { id: userId },
    select: { displayName: true, firstName: true, lastName: true, email: true },
  });
  const name = resolveUserDisplayName(user) || user.email;
  const created = await ensureUserTeamMember(db, {
    userId,
    organizationId,
    name,
  });
  return { id: created.id, name };
}

export async function loader({ context, request }: LoaderFunctionArgs) {
  const { userId } = context.getSession();

  try {
    const {
      organizationId,
      currentOrganization,
      userOrganizations,
      noVisibleOrganizations,
    } = await getSelectedOrganization({ userId, request });

    if (
      noVisibleOrganizations ||
      !organizationId ||
      !currentOrganization ||
      currentOrganization.type !== OrganizationType.TEAM
    ) {
      return redirect("/assets");
    }

    const roles =
      userOrganizations.find((o) => o.organization.id === organizationId)
        ?.roles ?? [];
    const role = resolveRole(roles);
    const isOrgAdmin = roleHasPermission({
      roles: [role],
      entity: PermissionEntity.generalSettings,
      action: PermissionAction.update,
    });
    const isGlobalAdmin = await isAdmin(context);
    const privileged = isOrgAdmin || isGlobalAdmin;

    if (!currentOrganization.selfCustodyEnabled) {
      if (!privileged) return redirect("/assets");
      const canManageSettings = await hasPermission({
        organizationId,
        userId,
        roles: [role],
        entity: PermissionEntity.generalSettings,
        action: PermissionAction.update,
      });
      return data(
        payload<MyEquipmentView>({
          view: "disabled",
          workspaceName: currentOrganization.name,
          canManageSettings,
        })
      );
    }

    const settings = await getSelfCustodySettings(organizationId);
    const offer = await resolveSelfCustodyOffer({
      organizationId,
      tagId: settings.tagId,
      locationIds: settings.locationIds,
    });
    const member = await resolveCallerMember({ userId, organizationId });
    const url = new URL(request.url);
    const tab: BrowseTab =
      url.searchParams.get("tab") === "mine" ? "mine" : "take";
    const filters = filtersFrom(url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const scannedCode = scannedCodeFrom(url);
    const scope = { organizationId, offer };

    const [myItems, list, filterOptions, scannedState] = await Promise.all([
      listVolunteerItems({
        organizationId,
        teamMemberId: member.id,
      }),
      listOfferedItems({ ...scope, filters, page }),
      listBrowseFilterOptions(scope),
      scannedCode
        ? getScannedCodeState({
            organizationId,
            ...scannedCode,
            requiredOffer: offer,
          })
        : Promise.resolve(null),
    ]);

    const scanned: ScannedResult | null = scannedCode
      ? {
          ...scannedCode,
          state: scannedState,
          heldByYou: isHeldBy(scannedState, myItems),
        }
      : null;

    return data(
      payload<MyEquipmentView>({
        view: "lists",
        workspaceName: currentOrganization.name,
        member,
        tab,
        myItems,
        list,
        filters,
        filterOptions,
        scanned,
      })
    );
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    throw data(error(reason), { status: reason.status });
  }
}

export async function action({ context, request }: ActionFunctionArgs) {
  const { userId } = context.getSession();

  try {
    assertIsPost(request);
    const { organizationId, currentOrganization, noVisibleOrganizations } =
      await getSelectedOrganization({ userId, request });
    const attemptContext = { organizationId, userId };

    if (noVisibleOrganizations || !organizationId || !currentOrganization) {
      throw refuse(
        403,
        "Self-service is only available in team workspaces.",
        attemptContext
      );
    }
    if (currentOrganization.type !== OrganizationType.TEAM) {
      throw refuse(
        403,
        "Self-service is only available in team workspaces.",
        attemptContext
      );
    }
    if (!currentOrganization.selfCustodyEnabled) {
      throw refuse(
        403,
        "Self-service is turned off for this workspace.",
        attemptContext
      );
    }

    const formData = await request.formData();
    const { intent } = parseData(formData, IntentSchema);
    const member = await resolveCallerMember({ userId, organizationId });
    const settings = await getSelfCustodySettings(organizationId);
    const offer = await resolveSelfCustodyOffer({
      organizationId,
      tagId: settings.tagId,
      locationIds: settings.locationIds,
    });
    const workspace = {
      organizationId,
      workspaceName: currentOrganization.name,
    };

    if (intent === "scan-take" || intent === "scan-return") {
      return await scanAction({
        intent,
        formData,
        organizationId,
        workspaceName: workspace.workspaceName,
        offer,
        memberId: member.id,
        actorUserId: userId,
        context: { ...attemptContext, intent },
      });
    }

    const target = parseData(formData, ItemActionSchema, {
      additionalData: { ...attemptContext, intent },
      shouldBeCaptured: false,
    });
    const odometer = formData.get("vehicleReading");

    // Only a quantity-tracked row sends a unit count.
    const units = formData.has("units")
      ? parseData(formData, UnitsSchema, {
          additionalData: { ...attemptContext, intent },
          shouldBeCaptured: false,
        }).units
      : null;

    if (intent === "return") {
      const { note } = parseData(formData, ReturnNoteSchema, {
        additionalData: { ...attemptContext, intent },
        shouldBeCaptured: false,
      });
      const result =
        "kitId" in target
          ? await selfReturnKitCustody({
              ...workspace,
              kitId: target.kitId,
              holderTeamMemberId: member.id,
              source: "list",
              note,
              actorUserId: userId,
            })
          : units !== null
          ? await selfReturnQuantity({
              ...workspace,
              assetId: target.assetId,
              holderTeamMemberId: member.id,
              returned: units,
              note,
              actorUserId: userId,
            })
          : await selfReturnCustody({
              ...workspace,
              assetId: target.assetId,
              source: "list",
              holderTeamMemberId: member.id,
              note,
              actorUserId: userId,
              ...(odometer !== null ? { odometer } : {}),
            });
      return data(payload({ done: { kind: "returned" as const, ...result } }));
    }

    if (!hasSelfCustodyOffer(offer)) {
      throw refuse(400, "No items are offered for self-service right now.", {
        ...attemptContext,
        intent,
      });
    }
    const result =
      "kitId" in target
        ? await selfTakeKitCustody({
            ...workspace,
            kitId: target.kitId,
            teamMemberId: member.id,
            requiredOffer: offer,
            source: "list",
            actorUserId: userId,
          })
        : units !== null
        ? await selfTakeQuantity({
            ...workspace,
            assetId: target.assetId,
            teamMemberId: member.id,
            quantity: units,
            requiredOffer: offer,
            actorUserId: userId,
          })
        : await selfTakeCustody({
            ...workspace,
            assetId: target.assetId,
            source: "list",
            teamMemberId: member.id,
            requiredOffer: offer,
            actorUserId: userId,
            ...(odometer !== null ? { odometer } : {}),
          });
    return data(payload({ done: { kind: "taken" as const, ...result } }));
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    return data(error(reason), { status: reason.status });
  }
}

/**
 * Takes or returns the item or kit a scanned code labels. The code is
 * resolved again here, never trusted as an id; the offer is checked on take
 * and a return releases only the caller's own custody.
 */
async function scanAction({
  intent,
  formData,
  organizationId,
  workspaceName,
  offer,
  memberId,
  actorUserId,
  context,
}: {
  intent: "scan-take" | "scan-return";
  formData: FormData;
  organizationId: string;
  workspaceName: string;
  offer: Awaited<ReturnType<typeof resolveSelfCustodyOffer>>;
  memberId: string;
  actorUserId: string;
  context: AdditionalData;
}) {
  const { code, codeType } = parseData(formData, ScannedCodeSchema, {
    additionalData: context,
    shouldBeCaptured: false,
  });
  const state = await getScannedCodeState({
    organizationId,
    code,
    codeType,
    requiredOffer: offer,
  });
  if (!state?.item) {
    throw refuse(
      400,
      "This code is not linked to any item or kit in this workspace.",
      context
    );
  }
  const { item } = state;
  const workspace = {
    organizationId,
    workspaceName,
    source: "scan" as const,
    actorUserId,
  };
  const odometer = formData.get("vehicleReading");

  if (intent === "scan-return") {
    if (state.kind !== "in-custody") {
      throw refuse(400, "This is not in anyone's custody.", context);
    }
    const { note } = parseData(formData, ReturnNoteSchema, {
      additionalData: context,
      shouldBeCaptured: false,
    });
    const result =
      item.kind === "kit"
        ? await selfReturnKitCustody({
            ...workspace,
            kitId: item.id,
            holderTeamMemberId: memberId,
            note,
          })
        : await selfReturnCustody({
            ...workspace,
            assetId: item.id,
            holderTeamMemberId: memberId,
            note,
            ...(odometer !== null ? { odometer } : {}),
          });
    return data(payload({ done: { kind: "returned" as const, ...result } }));
  }

  if (state.kind !== "available") {
    throw refuse(
      400,
      state.kind === "in-custody"
        ? "Someone already has this."
        : "This can't be handled here. Please ask a staff member.",
      context
    );
  }
  const result =
    item.kind === "kit"
      ? await selfTakeKitCustody({
          ...workspace,
          kitId: item.id,
          teamMemberId: memberId,
          requiredOffer: offer,
        })
      : await selfTakeCustody({
          ...workspace,
          assetId: item.id,
          teamMemberId: memberId,
          requiredOffer: offer,
          ...(odometer !== null ? { odometer } : {}),
        });
  return data(payload({ done: { kind: "taken" as const, ...result } }));
}

export const ErrorBoundary = () => <ErrorContent />;

export default function MyEquipmentPage() {
  const { t } = useTranslation();
  const loaderData = useLoaderData<typeof loader>();
  const actionData = useActionData<
    DataOrErrorResponse & {
      done?: {
        kind: "taken" | "returned";
        assetTitle: string;
        volunteerName: string;
      };
    }
  >();
  const errorMessage = actionData?.error?.message ?? null;

  if (loaderData.view === "disabled") {
    return (
      <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-12">
        <h1 className="mb-2 text-[24px] font-semibold">
          {t("custody.myEquipment.title")}
        </h1>
        <p className="mb-1 text-gray-600">{loaderData.workspaceName}</p>
        <div className="mt-6 rounded-md border border-gray-200 bg-gray-50 p-6 text-left">
          <h2 className="mb-2 text-lg font-semibold text-gray-900">
            {t("custody.myEquipment.disabledTitle")}
          </h2>
          <p className="mb-4 text-gray-700">
            {t("custody.myEquipment.disabledDescription")}
          </p>
          {loaderData.canManageSettings ? (
            <Button to="/settings/self-service" variant="primary">
              {t("custody.myEquipment.openSettings")}
            </Button>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-6 sm:py-12">
      <h1 className="mb-1 text-[24px] font-semibold">
        {t("custody.myEquipment.title")}
      </h1>
      <p className="mb-6 text-gray-600">{loaderData.workspaceName}</p>

      <ScanCodeButton />
      {actionData?.done ? (
        <div className="mb-6">
          <DoneNotice {...actionData.done} />
        </div>
      ) : loaderData.scanned ? (
        <ScannedItemPanel
          scanned={loaderData.scanned}
          memberId={loaderData.member.id}
          error={errorMessage}
        />
      ) : (
        <FormError error={errorMessage} />
      )}
      <ListTabs
        memberId={loaderData.member.id}
        tab={loaderData.tab}
        filters={loaderData.filters}
        offeredCount={loaderData.list.totalCount}
        mineCount={loaderData.myItems.length}
      />
      {loaderData.tab === "mine" ? (
        <MyItems
          items={loaderData.myItems}
          memberId={loaderData.member.id}
          linkToPages
        />
      ) : (
        <OfferedItems
          list={loaderData.list}
          filters={loaderData.filters}
          options={loaderData.filterOptions}
          memberId={loaderData.member.id}
          linkToPages
        />
      )}
    </div>
  );
}
