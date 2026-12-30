import { BarcodeType } from "@prisma/client";
import { z } from "zod";

// Barcode length constants for easy maintenance
export const BARCODE_LENGTHS = {
  CODE128_MIN: 4,
  CODE128_MAX: 40,
  CODE128_WARN_THRESHOLD: 30,
  CODE39_MIN: 4,
  CODE39_MAX: 43,
  DATAMATRIX_MIN: 4,
  DATAMATRIX_MAX: 100,
  EXTERNAL_QR_MIN: 1,
  EXTERNAL_QR_MAX: 2048,
  EAN13_LENGTH: 13,
  ITF_MIN: 4,
  ITF_MAX: 40,
} as const;

/**
 * Validation rules for Code128 barcodes
 * Practical length: 4-40 characters, warn at 30+
 */
const validateCode128 = (value: string) => {
  if (!value || value.length === 0) {
    return "Barcode value is required";
  }

  if (value.length < BARCODE_LENGTHS.CODE128_MIN) {
    return `Code128 barcode must be at least ${BARCODE_LENGTHS.CODE128_MIN} characters`;
  }

  if (value.length > BARCODE_LENGTHS.CODE128_MAX) {
    return `Code128 barcode too long (max ${BARCODE_LENGTHS.CODE128_MAX} characters)`;
  }

  // Check for valid ASCII printable characters
  const validAsciiRegex = /^[\x20-\x7E]*$/;
  if (!validAsciiRegex.test(value)) {
    return "Code128 barcode contains invalid characters";
  }

  return null;
};

/**
 * Validation rules for Code39 barcodes
 * Asset management optimized: 4-43 characters
 */
const validateCode39 = (value: string) => {
  if (!value || value.length === 0) {
    return "Barcode value is required";
  }

  if (value.length < BARCODE_LENGTHS.CODE39_MIN) {
    return `Code39 barcode must be at least ${BARCODE_LENGTHS.CODE39_MIN} characters`;
  }

  if (value.length > BARCODE_LENGTHS.CODE39_MAX) {
    return `Code39 barcode too long (max ${BARCODE_LENGTHS.CODE39_MAX} characters)`;
  }

  // Code39 alphanumeric: A-Z, 0-9 (industry standard for asset tracking)
  const alphanumericRegex = /^[A-Z0-9]*$/;
  if (!alphanumericRegex.test(value)) {
    return "Code39 barcode must contain only uppercase letters (A-Z) and numbers (0-9)";
  }

  return null;
};

/**
 * Validation rules for DataMatrix
 * Flexible 2D barcode: 4-100 characters for various use cases
 */
const validateDataMatrix = (value: string) => {
  if (!value || value.length === 0) {
    return "Barcode value is required";
  }

  if (value.length < BARCODE_LENGTHS.DATAMATRIX_MIN) {
    return `DataMatrix barcode must be at least ${BARCODE_LENGTHS.DATAMATRIX_MIN} characters`;
  }

  if (value.length > BARCODE_LENGTHS.DATAMATRIX_MAX) {
    return `DataMatrix barcode too long (max ${BARCODE_LENGTHS.DATAMATRIX_MAX} characters)`;
  }

  // Check for valid ASCII printable characters (same as Code128 for flexibility)
  const validAsciiRegex = /^[\x20-\x7E]*$/;
  if (!validAsciiRegex.test(value)) {
    return "DataMatrix barcode contains invalid characters";
  }

  return null;
};

/**
 * Validation rules for External QR codes
 * Flexible validation for URLs, text, structured data
 */
const validateExternalQR = (value: string) => {
  if (!value || value.trim().length === 0) {
    return "External QR data is required";
  }

  if (value.length < BARCODE_LENGTHS.EXTERNAL_QR_MIN) {
    return `External QR data must be at least ${BARCODE_LENGTHS.EXTERNAL_QR_MIN} character`;
  }

  if (value.length > BARCODE_LENGTHS.EXTERNAL_QR_MAX) {
    return `External QR data too long (max ${BARCODE_LENGTHS.EXTERNAL_QR_MAX} characters)`;
  }

  // Allow any UTF-8 content (URLs, text, structured data, etc.)
  // No character restrictions for maximum flexibility
  return null;
};

/**
 * Validation rules for EAN-13 barcodes
 * International product identification: exactly 13 numeric digits with check digit validation
 */
const validateEAN13 = (value: string) => {
  if (!value || value.length === 0) {
    return "EAN-13 barcode value is required";
  }

  if (value.length !== BARCODE_LENGTHS.EAN13_LENGTH) {
    return `EAN-13 barcode must be exactly ${BARCODE_LENGTHS.EAN13_LENGTH} digits`;
  }

  // Check if all characters are numeric
  const numericRegex = /^[0-9]*$/;
  if (!numericRegex.test(value)) {
    return "EAN-13 barcode must contain only numeric digits (0-9)";
  }

  // Validate EAN-13 check digit
  const digits = value.split("").map(Number);
  const checkDigit = digits[12];
  const calculatedCheckDigit = calculateEAN13CheckDigit(value.substring(0, 12));

  if (checkDigit !== calculatedCheckDigit) {
    return "EAN-13 barcode has an invalid check digit";
  }

  return null;
};

/**
 * Validation rules for ITF (Interleaved 2 of 5) barcodes.
 * Digits only, encoded in pairs, so the count must be even. No check digit is
 * required: ITF labels in the wild are printed both with and without one.
 */
const validateITF = (value: string) => {
  if (!value || value.length === 0) {
    return "ITF barcode value is required";
  }

  if (!/^[0-9]*$/.test(value)) {
    return "ITF barcode must contain only numeric digits (0-9)";
  }

  if (value.length < BARCODE_LENGTHS.ITF_MIN) {
    return `ITF barcode must be at least ${BARCODE_LENGTHS.ITF_MIN} digits`;
  }

  if (value.length > BARCODE_LENGTHS.ITF_MAX) {
    return `ITF barcode too long (max ${BARCODE_LENGTHS.ITF_MAX} digits)`;
  }

  if (value.length % 2 !== 0) {
    return "ITF barcode must have an even number of digits (add a leading 0 if needed)";
  }

  return null;
};

/**
 * Calculate EAN-13 check digit using the standard algorithm
 */
function calculateEAN13CheckDigit(first12Digits: string): number {
  const digits = first12Digits.split("").map(Number);
  let sum = 0;

  for (let i = 0; i < 12; i++) {
    // Multiply odd positioned digits (1st, 3rd, 5th, etc.) by 1
    // Multiply even positioned digits (2nd, 4th, 6th, etc.) by 3
    const multiplier = i % 2 === 0 ? 1 : 3;
    sum += digits[i] * multiplier;
  }

  // Check digit is the amount needed to reach the next multiple of 10
  const remainder = sum % 10;
  return remainder === 0 ? 0 : 10 - remainder;
}

/**
 * Normalizes a barcode value based on its type
 * ExternalQR preserves original case, others are converted to uppercase
 */
export function normalizeBarcodeValue(
  type: BarcodeType,
  value: string
): string {
  switch (type) {
    case BarcodeType.ExternalQR:
      return value; // Preserve original case for URLs and flexible content
    case BarcodeType.Code128:
    case BarcodeType.Code39:
    case BarcodeType.DataMatrix:
    case BarcodeType.EAN13:
    case BarcodeType.ITF:
      return value.toUpperCase(); // Convert to uppercase for consistency
    default:
      return value.toUpperCase(); // Default to uppercase
  }
}

/**
 * Check if Code128 value should show warning (over 30 characters)
 */
export function shouldWarnLongBarcode(
  type: BarcodeType,
  value: string
): boolean {
  return (
    type === BarcodeType.Code128 &&
    value.length > BARCODE_LENGTHS.CODE128_WARN_THRESHOLD
  );
}

/**
 * A value that begins with a URI scheme such as `https:`, `mailto:` or `tel:`.
 * A scheme is never followed by a digit, which keeps `example.com:8080` (a host
 * and port) from reading as a scheme.
 */
const HAS_SCHEME = /^[a-z][a-z0-9+.-]*:(?!\d)/i;

/**
 * A host-shaped value: optional `www.`, dotted labels, a letters-only TLD, then
 * an optional port and path. The letters-only TLD keeps ids such as `INV.2024`,
 * `v1.5` and `ROOM.A` silent, and text with spaces never matches.
 */
const BARE_WEB_ADDRESS =
  /^(www\.)?([a-z0-9]([a-z0-9-]*[a-z0-9])?\.)+[a-z]{2,63}(:\d{1,5})?([/?#]\S*)?$/i;

/**
 * Explains why an External QR value is probably not what its label encodes:
 * it reads like a web address but has no protocol ("example.com/abc").
 * Scanning matches the label's exact text, so "https://example.com/abc" on the
 * label never matches "example.com/abc" in Shelf. A warning, never an error:
 * some labels really do encode a bare domain.
 *
 * @param value - One External QR value
 * @returns The warning text, or null when the value looks fine
 */
export function getExternalQrValueWarning(value: string): string | null {
  const trimmed = value.trim();
  if (!trimmed || HAS_SCHEME.test(trimmed)) return null;
  if (!BARE_WEB_ADDRESS.test(trimmed)) return null;

  return `"${trimmed}" looks like a web address without "https://". Scanning matches the exact text on the label, so enter the value exactly as the QR code encodes it, for example "https://${trimmed}".`;
}

/**
 * Validates a barcode value based on its type
 */
export function validateBarcodeValue(
  type: BarcodeType,
  value: string
): string | null {
  switch (type) {
    case BarcodeType.Code128:
      return validateCode128(value);
    case BarcodeType.Code39:
      return validateCode39(value);
    case BarcodeType.DataMatrix:
      return validateDataMatrix(value);
    case BarcodeType.ExternalQR:
      return validateExternalQR(value);
    case BarcodeType.EAN13:
      return validateEAN13(value);
    case BarcodeType.ITF:
      return validateITF(value);
    default:
      return "Unknown barcode type";
  }
}

/**
 * Zod schema for a single barcode
 */
export const BarcodeSchema = z
  .object({
    type: z.nativeEnum(BarcodeType),
    value: z.string().min(1, "validation.validation.barcodeValueIsRequired"),
  })
  .superRefine((data, ctx) => {
    const error = validateBarcodeValue(data.type, data.value);
    if (error) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        message: error,
        path: ["value"],
      });
    }
  });

/**
 * Types to try when a scan does not say which one it is. ExternalQR accepts any
 * content, so it answers for nearly every value a handheld scanner types.
 */
const DETECTION_ORDER: BarcodeType[] = [
  BarcodeType.ExternalQR,
  BarcodeType.EAN13,
  BarcodeType.Code39,
  BarcodeType.DataMatrix,
  BarcodeType.Code128,
  BarcodeType.ITF,
];

/** Whether a value, once normalized for the type, is valid for it. */
function fitsBarcodeType(type: BarcodeType, value: string): boolean {
  return !validateBarcodeValue(type, normalizeBarcodeValue(type, value));
}

/**
 * Finds a type for a value whose symbology is unknown.
 *
 * @param value - The scanned or typed value
 * @returns The first type that accepts it, or null when none does
 */
export function detectBarcodeType(value: string): BarcodeType | null {
  return DETECTION_ORDER.find((type) => fitsBarcodeType(type, value)) ?? null;
}

/**
 * Lists every type a value could be stored as, for a person to choose from.
 *
 * @param value - The scanned or typed value
 */
export function barcodeTypesFor(value: string): BarcodeType[] {
  return DETECTION_ORDER.filter((type) => fitsBarcodeType(type, value));
}

/**
 * Turns a type taken from an address or a form into one the value can have.
 *
 * @param type - The claimed type, as untrusted text
 * @param value - The barcode value
 * @returns The claimed type when it is known and fits, else the detected one
 */
export function resolveBarcodeType(
  type: string | null,
  value: string
): BarcodeType | null {
  const known = DETECTION_ORDER.find((candidate) => candidate === type);
  return known && fitsBarcodeType(known, value)
    ? known
    : detectBarcodeType(value);
}

/**
 * The page that registers an unknown barcode.
 *
 * Read the value back with `readRawPathSegment`: route params cannot tell a
 * slash from a literal `%2F`.
 *
 * @param value - The scanned value
 * @param type - The scanned type, when known
 * @param step - "asset" for the page that picks the item
 */
export function barcodeLinkPath(
  value: string,
  type: BarcodeType | null,
  step?: "asset"
): string {
  return [
    `/barcode/${encodeURIComponent(value)}/link`,
    step ? `/${step}` : "",
    type ? `?barcodeType=${type}` : "",
  ].join("");
}
