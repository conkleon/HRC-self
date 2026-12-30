/**
 * `/assets/new?barcode=...&barcodeType=...`: the barcode row the form opens with.
 *
 * @see {@link file://./../../../app/routes/_layout+/assets.new.tsx}
 */
import { describe, expect, it } from "vitest";

import { barcodesFromSearchParams } from "~/modules/barcode/prefill";
import { detectBarcodeType } from "~/modules/barcode/validation";

const rows = (search: string) =>
  barcodesFromSearchParams(new URLSearchParams(search));

describe("barcodesFromSearchParams", () => {
  it("fills one row with the scanned barcode", () => {
    expect(rows("barcode=abc123&barcodeType=Code128")).toEqual([
      { type: "Code128", value: "ABC123" },
    ]);
  });

  it("falls back to detection for an invalid type", () => {
    expect(rows("barcode=ABC123&barcodeType=Nope")).toEqual([
      { type: detectBarcodeType("ABC123"), value: "ABC123" },
    ]);
  });

  it("adds no row without a usable barcode", () => {
    expect(rows("qrId=abc")).toEqual([]);
    expect(rows("barcode=")).toEqual([]);
  });
});
