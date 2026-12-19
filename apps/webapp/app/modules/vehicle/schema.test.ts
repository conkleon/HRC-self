import { describe, expect, it } from "vitest";
import {
  batchVehicleReadingMapSchema,
  odometerValueSchema,
  vehicleUnitSchema,
} from "./schema";

describe("vehicle schema", () => {
  it("coerces a numeric odometer string to a non-negative integer", () => {
    expect(odometerValueSchema.parse("1234")).toBe(1234);
    expect(odometerValueSchema.parse(" 0 ")).toBe(0);
  });

  it("rejects blank, negative, decimal and non-numeric odometer values", () => {
    expect(() => odometerValueSchema.parse("")).toThrow();
    expect(() => odometerValueSchema.parse("-1")).toThrow();
    expect(() => odometerValueSchema.parse("1.5")).toThrow();
    expect(() => odometerValueSchema.parse("abc")).toThrow();
  });

  it("accepts km and hours and rejects every other unit", () => {
    expect(vehicleUnitSchema.parse("km")).toBe("km");
    expect(vehicleUnitSchema.parse("hours")).toBe("hours");
    expect(() => vehicleUnitSchema.parse("miles")).toThrow();
  });

  it("builds a Map keyed by assetId for batch readings", () => {
    const readings = batchVehicleReadingMapSchema.parse({
      "asset-1": "120",
      "asset-2": "",
    });

    expect(readings).toBeInstanceOf(Map);
    expect(readings.get("asset-1")).toBe(120);
    // Blank stays null so the service reports VEHICLE_ODOMETER_REQUIRED.
    expect(readings.get("asset-2")).toBeNull();
  });
});
