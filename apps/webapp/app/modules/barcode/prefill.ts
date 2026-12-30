/**
 * Barcode Prefill
 *
 * Opens the new-asset form with the barcode that was just scanned.
 *
 * @see {@link file://./../../routes/_layout+/assets.new.tsx}
 * @see {@link file://./../../routes/barcode+/$value_.link.tsx} links here
 */
import type { BarcodeType } from "@prisma/client";

import { normalizeBarcodeValue, resolveBarcodeType } from "./validation";

/** The address of the new-asset form, filled with a scanned barcode. */
export function newAssetWithBarcodePath(
  value: string,
  type: BarcodeType
): string {
  return `/assets/new?${new URLSearchParams({
    barcode: value,
    barcodeType: type,
  }).toString()}`;
}

/**
 * Reads the barcode row to open the form with.
 *
 * @param searchParams - The form's search params
 * @returns One row, or none when there is no usable barcode
 */
export function barcodesFromSearchParams(
  searchParams: URLSearchParams
): { type: BarcodeType; value: string }[] {
  const value = searchParams.get("barcode");
  if (!value) return [];

  const type = resolveBarcodeType(searchParams.get("barcodeType"), value);
  return type ? [{ type, value: normalizeBarcodeValue(type, value) }] : [];
}
