/**
 * Unregistered Barcode (`/barcode/:value/link?barcodeType=...`)
 *
 * Where a scan lands when no item has the barcode: assign it to an existing
 * item, or create a new item that carries it. Offers only what the caller's
 * role allows; each destination checks the permission again.
 *
 * @see {@link file://./$value.tsx} sends unknown barcodes here
 * @see {@link file://./$value_.link_.asset.tsx} assigns to an existing item
 */
import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { LoaderFunctionArgs } from "react-router";
import { data, useLoaderData } from "react-router";
import { z } from "zod";

import { ErrorContent } from "~/components/errors";
import { UnlinkIcon } from "~/components/icons/library";
import { Button } from "~/components/shared/button";
import { BARCODE_TYPE_OPTIONS } from "~/modules/barcode/constants";
import { newAssetWithBarcodePath } from "~/modules/barcode/prefill";
import {
  canRegisterBarcodes,
  getBarcodeRegistrationRights,
} from "~/modules/barcode/registration";
import {
  assertCanUseBarcodes,
  readScannedBarcode,
  redirectIfRegistered,
} from "~/modules/barcode/registration.server";
import {
  barcodeLinkPath,
  barcodeTypesFor,
  resolveBarcodeType,
} from "~/modules/barcode/validation";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { makeShelfError, ShelfError } from "~/utils/error";
import { error, getParams, payload } from "~/utils/http.server";
import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";
import { requirePermission } from "~/utils/roles.server";

export const meta = () => [{ title: appendToMetaTitle("Barcode") }];

export async function loader({ context, request, params }: LoaderFunctionArgs) {
  const { userId } = context.getSession();
  const { value: param } = getParams(params, z.object({ value: z.string() }));

  try {
    const { organizationId, canUseBarcodes, role } = await requirePermission({
      userId,
      request,
      entity: PermissionEntity.asset,
      action: PermissionAction.read,
    });
    assertCanUseBarcodes(canUseBarcodes);

    const rights = getBarcodeRegistrationRights(role);
    if (!canRegisterBarcodes(rights)) {
      throw new ShelfError({
        cause: null,
        title: "Barcode not found",
        message:
          "This barcode doesn't exist or it doesn't belong to your current organization.",
        label: "Barcode",
        shouldBeCaptured: false,
        status: 403,
      });
    }

    const { value, type } = readScannedBarcode(
      request,
      param,
      new URL(request.url).searchParams.get("barcodeType")
    );

    const registered = await redirectIfRegistered(value, organizationId);
    if (registered) return registered;

    return payload({ value, barcodeType: type, ...rights });
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    throw data(error(reason), { status: reason.status });
  }
}

export default function UnregisteredBarcode() {
  const { t } = useTranslation();
  const { value, barcodeType, canAssign, canCreate } =
    useLoaderData<typeof loader>();
  const typeId = useId();
  // A handheld scanner does not report the type, so it can be corrected here.
  const [type, setType] = useState(barcodeType);
  const possibleTypes = barcodeTypesFor(value);

  return (
    <div className="flex flex-1 justify-center py-8">
      <div className="my-auto w-full max-w-md">
        <div className="mb-4 inline-flex items-center justify-center rounded-full border-8 border-solid border-primary-50 bg-primary-100 p-2 text-primary">
          <UnlinkIcon />
        </div>
        <h1 className="mb-2 text-[24px] font-semibold">
          {t("scanner.unknownBarcode.title")}
        </h1>
        <p className="mb-6 text-gray-600">{t("scanner.unknownBarcode.text")}</p>

        <dl className="mb-4 text-left">
          <dt className="text-sm font-medium text-gray-700">
            {t("scanner.unknownBarcode.barcode")}
          </dt>
          <dd className="break-all font-mono text-gray-900">{value}</dd>
        </dl>

        {possibleTypes.length > 1 ? (
          <div className="mb-6 text-left">
            <label
              htmlFor={typeId}
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              {t("scanner.unknownBarcode.type")}
            </label>
            <select
              id={typeId}
              value={type}
              onChange={(event) =>
                setType(
                  resolveBarcodeType(event.target.value, value) ?? barcodeType
                )
              }
              className="w-full rounded border border-gray-300 px-3 py-2"
            >
              {BARCODE_TYPE_OPTIONS.filter((option) =>
                possibleTypes.includes(option.value)
              ).map((option) => (
                <option key={option.value} value={option.value}>
                  {option.label}
                </option>
              ))}
            </select>
          </div>
        ) : null}

        <div className="flex flex-col gap-2">
          {canAssign ? (
            <Button
              className="max-w-full"
              to={barcodeLinkPath(value, type, "asset")}
            >
              {t("scanner.unknownBarcode.assignToExisting")}
            </Button>
          ) : null}
          {canCreate ? (
            <Button
              className="max-w-full"
              variant={canAssign ? "secondary" : "primary"}
              to={newAssetWithBarcodePath(value, type)}
            >
              {t("scanner.unknownBarcode.createNew")}
            </Button>
          ) : null}
          <Button className="max-w-full" variant="link" to="/scanner">
            {t("scanner.unknownBarcode.scanAgain")}
          </Button>
        </div>
      </div>
    </div>
  );
}

export const ErrorBoundary = () => <ErrorContent />;
