/**
 * Barcode Registration Guards
 *
 * Shared by the two pages that register a scanned, unknown barcode.
 *
 * @see {@link file://./../../routes/barcode+/$value_.link.tsx}
 * @see {@link file://./../../routes/barcode+/$value_.link_.asset.tsx}
 */
import type { BarcodeType } from "@prisma/client";
import { redirect } from "react-router";

import { ShelfError } from "~/utils/error";
import { readRawPathSegment } from "~/utils/raw-path-param";

import { getBarcodeByValue } from "./service.server";
import { resolveBarcodeType } from "./validation";

/**
 * Refuses workspaces that do not have barcodes.
 *
 * @throws {ShelfError} 403
 */
export function assertCanUseBarcodes(canUseBarcodes: boolean): void {
  if (canUseBarcodes) return;
  throw new ShelfError({
    cause: null,
    message:
      "Your workspace does not support barcodes. Contact your workspace owner to activate this feature.",
    label: "Barcode",
    shouldBeCaptured: false,
    status: 403,
  });
}

/**
 * Reads the scanned barcode from the address.
 *
 * @param request - A request for `/barcode/:value/...`
 * @param param - The `value` route param, used when the address is malformed
 * @param claimedType - The type from the address or the form
 * @throws {ShelfError} 400 when no barcode type accepts the value
 */
export function readScannedBarcode(
  request: Request,
  param: string,
  claimedType: string | null
): { value: string; type: BarcodeType } {
  const value = readRawPathSegment(request, 1, param);
  const type = resolveBarcodeType(claimedType, value);
  if (!type) {
    throw new ShelfError({
      cause: null,
      message: "This barcode cannot be saved. Scan it again.",
      additionalData: { value },
      label: "Barcode",
      shouldBeCaptured: false,
      status: 400,
    });
  }
  return { value, type };
}

/**
 * Sends the visitor to the item when the barcode has been registered since. A
 * barcode left behind by a deleted item is free to register again.
 *
 * @returns A redirect, or null while the barcode is still unknown
 */
export async function redirectIfRegistered(
  value: string,
  organizationId: string
): Promise<Response | null> {
  const barcode: { assetId: string | null; kitId: string | null } | null =
    await getBarcodeByValue({ value, organizationId });
  return barcode?.assetId || barcode?.kitId
    ? redirect(`/barcode/${encodeURIComponent(value)}`)
    : null;
}
