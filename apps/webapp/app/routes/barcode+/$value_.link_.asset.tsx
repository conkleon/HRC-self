/**
 * Assign A Barcode To An Existing Item (`/barcode/:value/link/asset`)
 *
 * Pick an item from the searchable list, confirm, and the scanned barcode is
 * added to it. Barcodes the item already has are left alone.
 *
 * @see {@link file://./$value_.link.tsx} leads here
 * @see {@link file://./../../modules/barcode/service.server.ts} createBarcode
 */
import { useState } from "react";
import type { Asset } from "@prisma/client";
import { useTranslation } from "react-i18next";
import type {
  ActionFunctionArgs,
  LinksFunction,
  LoaderFunctionArgs,
} from "react-router";
import { data, redirect, useFetcher, useLoaderData } from "react-router";
import { useHydrated } from "remix-utils/use-hydrated";
import { z } from "zod";

import { AssetImage } from "~/components/assets/asset-image/component";
import { ErrorContent } from "~/components/errors";
import { ChevronRight, LinkIcon } from "~/components/icons/library";
import Header from "~/components/layout/header";
import { List } from "~/components/list";
import { Filters } from "~/components/list/filters";
import { Button } from "~/components/shared/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/shared/modal";
import { Td } from "~/components/table";
import { useDisabled } from "~/hooks/use-disabled";
import { useViewportHeight } from "~/hooks/use-viewport-height";
import { getPaginatedAndFilterableAssets } from "~/modules/asset/service.server";
import { newAssetWithBarcodePath } from "~/modules/barcode/prefill";
import { getBarcodeRegistrationRights } from "~/modules/barcode/registration";
import {
  assertCanUseBarcodes,
  readScannedBarcode,
  redirectIfRegistered,
} from "~/modules/barcode/registration.server";
import { createBarcode } from "~/modules/barcode/service.server";
import { barcodeLinkPath } from "~/modules/barcode/validation";
import css from "~/styles/link-existing-asset.css?url";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { setCookie, userPrefs } from "~/utils/cookies.server";
import { sendNotification } from "~/utils/emitter/send-notification.server";
import { makeShelfError } from "~/utils/error";
import { getValidationErrors } from "~/utils/http";
import {
  assertIsPost,
  error,
  getParams,
  parseData,
  payload,
} from "~/utils/http.server";
import { assertAssetsAreNotArchived } from "~/utils/org-validation.server";
import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";
import { requirePermission } from "~/utils/roles.server";

const ParamsSchema = z.object({ value: z.string() });

export const meta = () => [{ title: appendToMetaTitle("Barcode") }];

export const links: LinksFunction = () => [{ rel: "stylesheet", href: css }];

export async function loader({ context, request, params }: LoaderFunctionArgs) {
  const { userId } = context.getSession();
  const { value: param } = getParams(params, ParamsSchema);

  try {
    const { organizationId, canUseBarcodes, role } = await requirePermission({
      userId,
      request,
      entity: PermissionEntity.asset,
      action: PermissionAction.update,
    });
    assertCanUseBarcodes(canUseBarcodes);

    const { value, type } = readScannedBarcode(
      request,
      param,
      new URL(request.url).searchParams.get("barcodeType")
    );

    const registered = await redirectIfRegistered(value, organizationId);
    if (registered) return registered;

    const { search, totalAssets, perPage, page, assets, totalPages, cookie } =
      await getPaginatedAndFilterableAssets({
        request,
        organizationId,
        // The custodian filter is not shown here, so its roster is not needed.
        canSeeAllCustody: false,
      });

    if (totalPages !== 0 && page > totalPages) {
      return redirect(barcodeLinkPath(value, type, "asset"));
    }

    return data(
      payload({
        value,
        barcodeType: type,
        canCreate: getBarcodeRegistrationRights(role).canCreate,
        items: assets,
        search,
        page,
        totalItems: totalAssets,
        perPage,
        totalPages,
        modelName: { singular: "asset", plural: "assets" },
        searchFieldLabel: "Search assets",
      }),
      { headers: [setCookie(await userPrefs.serialize(cookie))] }
    );
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    throw data(error(reason), { status: reason.status });
  }
}

export async function action({ context, request, params }: ActionFunctionArgs) {
  const { userId } = context.getSession();

  try {
    assertIsPost(request);
    const { value: param } = getParams(params, ParamsSchema);

    const { organizationId, canUseBarcodes } = await requirePermission({
      userId,
      request,
      entity: PermissionEntity.asset,
      action: PermissionAction.update,
    });
    assertCanUseBarcodes(canUseBarcodes);

    const { assetId, barcodeType } = parseData(
      await request.formData(),
      z.object({ assetId: z.string().min(1), barcodeType: z.string() })
    );
    const { value, type } = readScannedBarcode(request, param, barcodeType);

    await assertAssetsAreNotArchived({
      assetIds: [assetId],
      organizationId,
      actorUserId: userId,
    });
    // Checks that the item is in this workspace, and that the barcode is free.
    await createBarcode({ type, value, organizationId, userId, assetId });

    sendNotification({
      title: "toasts.barcodeLinkAsset.assigned",
      message: "toasts.barcodeLinkAsset.scanNext",
      icon: { name: "success", variant: "success" },
      senderId: userId,
    });

    return redirect(`/assets/${assetId}/overview`);
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    return data(error(reason), { status: reason.status });
  }
}

export default function AssignBarcode() {
  const { t } = useTranslation();
  const { value, barcodeType, canCreate, items } =
    useLoaderData<typeof loader>();
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = items.find((item) => item.id === selectedId);

  const isHydrated = useHydrated();
  const { vh } = useViewportHeight();

  return (
    <div
      className="flex flex-1 flex-col"
      style={{ maxHeight: isHydrated ? `${vh - 57}px` : "100%" }}
    >
      <Header
        title={t("scanner.assignBarcode.title")}
        subHeading={t("scanner.assignBarcode.subHeading", { value })}
        hideBreadcrumbs
        classNames="text-left break-words"
      />

      <Filters className="-mx-4 border-b px-4 py-3" />

      <div className="-mx-4 flex-1 overflow-y-auto px-4 pb-4">
        <List
          ItemComponent={AssetRow}
          navigate={setSelectedId}
          customEmptyStateContent={{
            title: t("scanner.assignBarcode.noItems"),
            text: t("scanner.assignBarcode.noItemsText"),
            ...(canCreate
              ? {
                  newButtonRoute: newAssetWithBarcodePath(value, barcodeType),
                  newButtonContent: t("scanner.assignBarcode.createNew"),
                }
              : {}),
          }}
          className="h-full border-t-0"
        />
      </div>

      {selected ? (
        <ConfirmDialog
          asset={selected}
          value={value}
          barcodeType={barcodeType}
          onCancel={() => setSelectedId(null)}
        />
      ) : null}

      <footer className="-mx-4 flex justify-between border-t px-4 pt-3">
        <Button
          variant="secondary"
          width="full"
          to={barcodeLinkPath(value, barcodeType)}
        >
          {t("scanner.assignBarcode.back")}
        </Button>
      </footer>
    </div>
  );
}

/**
 * One item in the list.
 *
 * @param props.item - The item, with its model's image as a stand-in
 */
function AssetRow({
  item,
}: {
  item: Asset & {
    assetModel: { image: string | null; thumbnailImage: string | null } | null;
  };
}) {
  const { t } = useTranslation();
  return (
    <>
      <Td className="w-full p-0 md:p-0">
        <div className="flex items-center gap-3 p-4 md:px-6">
          <div className="flex size-14 shrink-0 items-center justify-center">
            <AssetImage
              asset={{
                id: item.id,
                mainImage: item.mainImage,
                thumbnailImage: item.thumbnailImage,
                mainImageExpiration: item.mainImageExpiration,
                assetModel: item.assetModel ?? null,
              }}
              alt={t("scanner.assignBarcode.imageOf", { title: item.title })}
              className="size-full rounded-[4px] border object-cover"
            />
          </div>
          <p className="word-break whitespace-break-spaces text-left font-medium">
            {item.title}
          </p>
        </div>
      </Td>
      <Td>
        <ChevronRight />
      </Td>
    </>
  );
}

/**
 * Names the barcode and the item before saving.
 *
 * @param props.asset - The chosen item
 * @param props.value - The scanned barcode
 * @param props.barcodeType - Its type
 * @param props.onCancel - Returns to the list
 */
function ConfirmDialog({
  asset,
  value,
  barcodeType,
  onCancel,
}: {
  asset: { id: string; title: string };
  value: string;
  barcodeType: string;
  onCancel: () => void;
}) {
  const { t } = useTranslation();
  const fetcher = useFetcher<typeof action>();
  const disabled = useDisabled(fetcher);
  // A taken barcode is reported under the asset form's field name.
  const message =
    getValidationErrors<z.ZodTypeAny>(fetcher.data?.error)?.[
      "barcodes[0].value"
    ]?.message ?? fetcher.data?.error?.message;

  return (
    <AlertDialog open onOpenChange={(open) => (open ? null : onCancel())}>
      <AlertDialogContent className="w-[calc(100vw-32px)]">
        <AlertDialogHeader>
          <span className="flex size-12 items-center justify-center rounded-full bg-primary-50 p-2 text-primary-600">
            <LinkIcon />
          </span>
          <AlertDialogTitle className="text-left">
            {t("scanner.assignBarcode.confirmTitle", { title: asset.title })}
          </AlertDialogTitle>
          <AlertDialogDescription className="break-words text-left">
            {t("scanner.assignBarcode.confirmText", { value })}
          </AlertDialogDescription>
        </AlertDialogHeader>
        {message ? (
          <p role="alert" className="text-sm text-error-600">
            {message}
          </p>
        ) : null}
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel asChild>
            <Button type="button" variant="secondary" disabled={disabled}>
              {t("scanner.assignBarcode.cancel")}
            </Button>
          </AlertDialogCancel>
          <fetcher.Form method="post">
            <input type="hidden" name="assetId" value={asset.id} />
            <input type="hidden" name="barcodeType" value={barcodeType} />
            <Button type="submit" width="full" disabled={disabled}>
              {t("scanner.assignBarcode.confirm")}
            </Button>
          </fetcher.Form>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

export const ErrorBoundary = () => <ErrorContent />;
