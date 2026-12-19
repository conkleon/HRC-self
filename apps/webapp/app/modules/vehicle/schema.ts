import { z } from "zod";
import {
  optionalNumberFromString,
  requiredNumberFromString,
} from "~/utils/zod-numeric";

export const VEHICLE_UNITS = ["km", "hours"] as const;
export type VehicleUnit = (typeof VEHICLE_UNITS)[number];

export const vehicleUnitSchema = z.enum(VEHICLE_UNITS);

const nonNegativeIntegerMessage = {
  invalid_type_error: "validation.form.odometerMustBeAWhole",
  required_error: "validation.form.odometerMustBeAWhole",
};

/**
 * Required odometer / engine-hour input from a form field. Text is rejected
 * when blank before coercion, then bounded to a non-negative whole number.
 */
export const odometerValueSchema = requiredNumberFromString({
  fieldName: "Odometer",
}).pipe(
  z
    .number(nonNegativeIntegerMessage)
    .int("validation.form.odometerMustBeAWhole")
    .nonnegative("validation.form.odometerMustBeNonNegative")
);

/**
 * Optional odometer input. A blank input becomes `null` so callers can tell
 * "no value supplied" from a deliberate `0`.
 */
export const optionalOdometerValueSchema = optionalNumberFromString({
  blank: null,
  fieldName: "Odometer",
}).pipe(
  z
    .number(nonNegativeIntegerMessage)
    .int("validation.form.odometerMustBeAWhole")
    .nonnegative("validation.form.odometerMustBeNonNegative")
    .nullable()
);

/** Accepts the checkbox/Switch `"on"` value as well as literal booleans. */
export const isVehicleFieldSchema = z
  .union([z.boolean(), z.string(), z.undefined()])
  .transform((value) => value === true || value === "true" || value === "on");

/**
 * Batch reading map keyed by assetId. Blank values stay `null` so the service
 * can answer with the specific "odometer required" error naming the asset.
 */
export const batchVehicleReadingMapSchema = z
  .record(z.string(), optionalOdometerValueSchema)
  .transform((entries) => new Map(Object.entries(entries)));

export const vehicleProfileFields = {
  isVehicle: isVehicleFieldSchema,
  plate: z
    .string()
    .max(64, "validation.form.plateTooLong")
    .optional()
    .transform((value) => {
      const trimmed = value?.trim();
      return trimmed ? trimmed : null;
    }),
  unit: vehicleUnitSchema.optional(),
  initialOdometer: optionalOdometerValueSchema,
};

export const vehicleProfileSchema = z.object(vehicleProfileFields);

export type VehicleProfileInput = z.infer<typeof vehicleProfileSchema>;
export type BatchVehicleReadings = z.infer<typeof batchVehicleReadingMapSchema>;
