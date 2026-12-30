import { BarcodeType } from "@prisma/client";
import { readRawPathSegment } from "~/utils/raw-path-param";
import {
  barcodeLinkPath,
  barcodeTypesFor,
  detectBarcodeType,
  getExternalQrValueWarning,
  resolveBarcodeType,
  validateBarcodeValue,
} from "./validation";

// @vitest-environment node
// 👋 see https://vitest.dev/guide/environment.html#environments-for-specific-files

describe("EAN-13 barcode validation", () => {
  it("should validate correct EAN-13 barcode", () => {
    // This is a valid ISBN-13 (EAN-13 format)
    const result = validateBarcodeValue(BarcodeType.EAN13, "9780201379624");
    expect(result).toBeNull();
  });

  it("should validate other correct EAN-13 barcode", () => {
    // Another valid EAN-13 (check digit 8)
    const result = validateBarcodeValue(BarcodeType.EAN13, "1234567890128");
    expect(result).toBeNull();
  });

  it("should reject EAN-13 with invalid check digit", () => {
    const result = validateBarcodeValue(BarcodeType.EAN13, "1234567890123");
    expect(result).toContain("invalid check digit");
  });

  it("should reject too short EAN-13 barcode", () => {
    const result = validateBarcodeValue(BarcodeType.EAN13, "123456789012");
    expect(result).toContain("exactly 13 digits");
  });

  it("should reject too long EAN-13 barcode", () => {
    const result = validateBarcodeValue(BarcodeType.EAN13, "12345678901234");
    expect(result).toContain("exactly 13 digits");
  });

  it("should reject non-numeric EAN-13 barcode", () => {
    const result = validateBarcodeValue(BarcodeType.EAN13, "123456789012A");
    expect(result).toContain("only numeric digits");
  });

  it("should reject empty EAN-13 barcode", () => {
    const result = validateBarcodeValue(BarcodeType.EAN13, "");
    expect(result).toContain("required");
  });

  it("should reject EAN-13 with special characters", () => {
    const result = validateBarcodeValue(BarcodeType.EAN13, "1234567890-23");
    expect(result).toContain("only numeric digits");
  });

  it("should reject EAN-13 with spaces", () => {
    const result = validateBarcodeValue(BarcodeType.EAN13, "1234567890 23");
    expect(result).toContain("only numeric digits");
  });
});

describe("ITF barcode validation", () => {
  it.each(["1234", "12345678", "00012345600012", "1".repeat(40)])(
    "accepts %s",
    (value) => {
      expect(validateBarcodeValue(BarcodeType.ITF, value)).toBeNull();
    }
  );

  it("rejects an odd number of digits", () => {
    expect(validateBarcodeValue(BarcodeType.ITF, "12345")).toContain(
      "even number of digits"
    );
  });

  it("rejects letters", () => {
    expect(validateBarcodeValue(BarcodeType.ITF, "12AB")).toContain(
      "only numeric digits"
    );
  });

  it("rejects values shorter than 4 or longer than 40 digits", () => {
    expect(validateBarcodeValue(BarcodeType.ITF, "12")).toContain("at least 4");
    expect(validateBarcodeValue(BarcodeType.ITF, "1".repeat(42))).toContain(
      "too long"
    );
  });

  it("rejects an empty value", () => {
    expect(validateBarcodeValue(BarcodeType.ITF, "")).toContain("required");
  });
});

describe("getExternalQrValueWarning", () => {
  it.each([
    "example.com/abc",
    "www.example.com",
    "shop.example.co.uk/item?id=1",
    "example.com:8080/x",
  ])("warns for the bare web address %s", (value) => {
    const warning = getExternalQrValueWarning(value);
    expect(warning).toContain(`"${value}"`);
    expect(warning).toContain("https://");
  });

  it.each([
    "https://example.com/abc",
    "http://x.io",
    "mailto:a@b.com",
    "INV.2024",
    "v1.5",
    "ROOM.A",
    "ABC-123",
    "localhost:3000",
    "some text with spaces",
    "",
  ])("stays silent for %j", (value) => {
    expect(getExternalQrValueWarning(value)).toBeNull();
  });
});

describe("resolveBarcodeType", () => {
  it("keeps a known type that fits the value", () => {
    expect(resolveBarcodeType("ITF", "12345678")).toBe(BarcodeType.ITF);
    expect(resolveBarcodeType("Code128", "abc-123")).toBe(BarcodeType.Code128);
  });

  it.each([null, "", "Nonsense", "toString"])(
    "falls back to detection for the type %j",
    (type) => {
      expect(resolveBarcodeType(type, "ABC123")).toBe(
        detectBarcodeType("ABC123")
      );
    }
  );

  it("falls back to detection when the type does not fit the value", () => {
    expect(resolveBarcodeType("EAN13", "ABC123")).toBe(
      detectBarcodeType("ABC123")
    );
  });

  it("answers null for a value no type accepts", () => {
    expect(resolveBarcodeType(null, "   ")).toBeNull();
  });
});

describe("barcodeTypesFor", () => {
  it("lists only the types that accept the value", () => {
    const types = barcodeTypesFor("ABC-123");
    expect(types).toContain(BarcodeType.Code128);
    expect(types).not.toContain(BarcodeType.EAN13);
    expect(types).not.toContain(BarcodeType.ITF);
  });
});

describe("barcodeLinkPath", () => {
  it("builds the page and the assign step", () => {
    expect(barcodeLinkPath("ABC123", null)).toBe("/barcode/ABC123/link");
    expect(barcodeLinkPath("ABC123", BarcodeType.Code39, "asset")).toBe(
      "/barcode/ABC123/link/asset?barcodeType=Code39"
    );
  });

  it.each(["A/B 1%2", "A%2FB", "https://example.com/x?a=1", "ΚΟΥΤΙ-7#3"])(
    "carries %s through the address unchanged",
    (value) => {
      const request = new Request(
        `http://localhost${barcodeLinkPath(value, null, "asset")}`
      );
      expect(readRawPathSegment(request, 1, "fallback")).toBe(value);
    }
  );
});
