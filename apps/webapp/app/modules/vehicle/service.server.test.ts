import { describe, expect, it, vi } from "vitest";

import { db } from "~/database/db.server";
import {
  assertAndRecordVehicleReadings,
  assertOdometerReadings,
  extractVehicleReadingsFromFormData,
  getLatestVehicleReading,
  getVehicleForAsset,
  listVehicleReadings,
  pickVehicleReadings,
  recordVehicleReadings,
  setVehicleProfile,
  validateVehicleReadings,
  type VehicleTxClient,
} from "./service.server";

// why: these tests exercise validation and transactional write wiring without
// a real database; stub the singleton client's model delegates.
vi.mock("~/database/db.server", () => ({
  db: {
    vehicle: {
      findUnique: vi.fn(),
    },
    vehicleReading: {
      findMany: vi.fn(),
      findFirst: vi.fn(),
    },
  },
}));

const vehicleRow = (
  overrides: Partial<{
    id: string;
    assetId: string;
    currentOdometer: number | null;
    unit: string;
  }> = {}
) => ({
  id: "vehicle-1",
  assetId: "asset-1",
  currentOdometer: 100,
  unit: "km",
  ...overrides,
});

function lockTx(rows = [vehicleRow()]) {
  const queryRaw = vi.fn().mockResolvedValue(rows);
  const tx = { $queryRaw: queryRaw } as unknown as VehicleTxClient;
  return { tx, queryRaw };
}

function validArgs(
  readings: ReadonlyMap<string, unknown>,
  overrides: Partial<{
    tx: VehicleTxClient;
    organizationId: string;
    kind: "CHECKOUT" | "CHECKIN";
    source: "CUSTODY" | "SELF_CUSTODY" | "BOOKING";
    context: { assetIds?: readonly string[] };
  }> = {}
) {
  return {
    tx: lockTx().tx,
    organizationId: "org-1",
    kind: "CHECKOUT" as const,
    source: "CUSTODY" as const,
    readings,
    ...overrides,
  };
}

describe("assertOdometerReadings", () => {
  it("rejects a missing reading with VEHICLE_ODOMETER_REQUIRED naming the asset", async () => {
    await expect(
      assertOdometerReadings(
        validArgs(new Map(), { context: { assetIds: ["asset-1"] } })
      )
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_REQUIRED",
        assetId: "asset-1",
      },
    });
  });

  it("rejects a blank reading with VEHICLE_ODOMETER_REQUIRED", async () => {
    await expect(
      assertOdometerReadings(validArgs(new Map([["asset-1", ""]])))
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_REQUIRED",
        assetId: "asset-1",
      },
    });
  });

  it("rejects a negative reading", async () => {
    await expect(
      assertOdometerReadings(validArgs(new Map([["asset-1", -1]])))
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_INVALID",
        assetId: "asset-1",
      },
    });
  });

  it("rejects a decimal reading", async () => {
    await expect(
      assertOdometerReadings(validArgs(new Map([["asset-1", 10.5]])))
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_INVALID",
        assetId: "asset-1",
      },
    });
  });

  it("rejects a decreasing reading", async () => {
    await expect(
      assertOdometerReadings(validArgs(new Map([["asset-1", 99]])))
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_INVALID",
        assetId: "asset-1",
      },
    });
  });

  it("allows an equal reading", async () => {
    await expect(
      assertOdometerReadings(validArgs(new Map([["asset-1", 100]])))
    ).resolves.toBeUndefined();
  });

  it("accepts numeric strings from form payloads", async () => {
    const { tx } = lockTx([vehicleRow({ currentOdometer: 100 })]);
    await expect(
      assertOdometerReadings(validArgs(new Map([["asset-1", "150"]]), { tx }))
    ).resolves.toBeUndefined();
  });

  it("rejects a non-numeric string from a form payload", async () => {
    const { tx } = lockTx();
    await expect(
      assertOdometerReadings(validArgs(new Map([["asset-1", "abc"]]), { tx }))
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_INVALID",
        assetId: "asset-1",
      },
    });
  });

  it("accepts the first non-negative reading as the baseline when currentOdometer is null", async () => {
    const { tx } = lockTx([vehicleRow({ currentOdometer: null })]);

    await expect(
      assertOdometerReadings(validArgs(new Map([["asset-1", 0]]), { tx }))
    ).resolves.toBeUndefined();
  });

  it("allows increasing readings in either supported unit", async () => {
    const km = lockTx([vehicleRow({ unit: "km", currentOdometer: 100 })]);
    await expect(
      assertOdometerReadings(
        validArgs(new Map([["asset-1", 150]]), { tx: km.tx })
      )
    ).resolves.toBeUndefined();

    const hours = lockTx([vehicleRow({ unit: "hours", currentOdometer: 20 })]);
    await expect(
      assertOdometerReadings(
        validArgs(new Map([["asset-1", 25]]), {
          tx: hours.tx,
          source: "BOOKING",
        })
      )
    ).resolves.toBeUndefined();
  });

  it("ignores non-vehicle assets in the batch", async () => {
    const { tx } = lockTx([vehicleRow()]);
    await expect(
      assertOdometerReadings(
        validArgs(
          new Map([
            ["asset-1", 120],
            ["asset-not-a-vehicle", 5],
          ]),
          { tx }
        )
      )
    ).resolves.toBeUndefined();
  });

  it("names the offending asset in a batch", async () => {
    const { tx } = lockTx([
      vehicleRow({ id: "vehicle-1", assetId: "asset-1", currentOdometer: 100 }),
      vehicleRow({ id: "vehicle-2", assetId: "asset-2", currentOdometer: 500 }),
    ]);

    await expect(
      assertOdometerReadings(
        validArgs(
          new Map([
            ["asset-1", 150],
            ["asset-2", 400],
          ]),
          { tx }
        )
      )
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_INVALID",
        assetId: "asset-2",
      },
    });
  });

  it("locks vehicle rows in id order, scoped to the organization", async () => {
    const { tx, queryRaw } = lockTx();

    await assertOdometerReadings(
      validArgs(new Map([["asset-1", 150]]), { tx })
    );

    const [strings, ...values] = queryRaw.mock.calls[0];
    const sql = strings.join("?");
    expect(sql).toContain("FOR UPDATE");
    expect(sql).toContain('ORDER BY v.id COLLATE "C"');
    expect(sql).toContain('a."organizationId"');
    expect(values).toContain("org-1");
  });
});

describe("extractVehicleReadingsFromFormData", () => {
  it("reads per-asset form fields and JSON map entries", () => {
    const formData = new FormData();
    formData.set("vehicleReading_asset-1", "220");
    formData.set("vehicleReadings", JSON.stringify({ "asset-2": 45 }));

    expect(extractVehicleReadingsFromFormData(formData)).toEqual({
      "asset-2": 45,
      "asset-1": "220",
    });
  });

  it("rejects a malformed JSON map", () => {
    const formData = new FormData();
    formData.set("vehicleReadings", "not json");

    expect(() => extractVehicleReadingsFromFormData(formData)).toThrowError(
      /invalid vehicle readings/i
    );
  });
});

describe("pickVehicleReadings", () => {
  it("keeps only readings for assets a transition touches", () => {
    const picked = pickVehicleReadings({ "asset-1": 10, "asset-2": 20 }, [
      "asset-2",
    ]);
    expect([...picked.entries()]).toEqual([["asset-2", 20]]);
  });
});

describe("assertAndRecordVehicleReadings", () => {
  function txForVehicle() {
    const create = vi
      .fn()
      .mockImplementation(({ data }) =>
        Promise.resolve({ id: "reading-1", ...data })
      );
    const update = vi.fn().mockResolvedValue({});
    const findMany = vi.fn().mockResolvedValue([
      { assetId: "asset-1", unit: "hours" },
      { assetId: "asset-2", unit: "km" },
    ]);
    const queryRaw = vi.fn().mockResolvedValue([
      {
        id: "vehicle-1",
        assetId: "asset-1",
        currentOdometer: 10,
        unit: "hours",
      },
      {
        id: "vehicle-2",
        assetId: "asset-2",
        currentOdometer: 100,
        unit: "km",
      },
    ]);
    return {
      tx: {
        $queryRaw: queryRaw,
        vehicle: { findMany, update },
        vehicleReading: { create },
      } as unknown as VehicleTxClient,
      create,
      update,
      findMany,
    };
  }

  it("validates all assets before recording and links per-asset custody/booking ids", async () => {
    const { tx, create, findMany } = txForVehicle();

    await assertAndRecordVehicleReadings({
      tx,
      organizationId: "org-1",
      kind: "CHECKOUT",
      source: "BOOKING",
      readings: { "asset-1": "15", "asset-2": 140 },
      context: {
        assetIds: ["asset-1", "asset-2"],
        bookingId: "booking-1",
        performedById: "user-1",
      },
      bookingAssetIdByAssetId: new Map([
        ["asset-1", "ba-1"],
        ["asset-2", "ba-2"],
      ]),
    });

    expect(findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          assetId: { in: ["asset-1", "asset-2"] },
          asset: { organizationId: "org-1" },
        },
      })
    );
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        assetId: "asset-1",
        kind: "CHECKOUT",
        source: "BOOKING",
        value: 15,
        unit: "hours",
        bookingId: "booking-1",
        bookingAssetId: "ba-1",
        performedById: "user-1",
      }),
    });
    expect(create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        assetId: "asset-2",
        value: 140,
        unit: "km",
        bookingAssetId: "ba-2",
      }),
    });
  });

  it("writes nothing when one asset in the batch is invalid", async () => {
    const { tx, create } = txForVehicle();

    await expect(
      assertAndRecordVehicleReadings({
        tx,
        organizationId: "org-1",
        kind: "CHECKOUT",
        source: "BOOKING",
        readings: { "asset-1": 15, "asset-2": 50 },
        context: { assetIds: ["asset-1", "asset-2"] },
      })
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_INVALID",
        assetId: "asset-2",
      },
    });

    expect(create).not.toHaveBeenCalled();
  });

  it("skips the lock query entirely when the batch has no vehicles", async () => {
    const queryRaw = vi.fn();
    const findMany = vi.fn().mockResolvedValue([]);
    const tx = {
      $queryRaw: queryRaw,
      vehicle: { findMany, update: vi.fn() },
      vehicleReading: { create: vi.fn() },
    } as unknown as VehicleTxClient;

    const validated = await validateVehicleReadings({
      tx,
      organizationId: "org-1",
      kind: "CHECKOUT",
      source: "CUSTODY",
      readings: { "asset-1": 10 },
      context: { assetIds: ["asset-1"] },
    });

    expect(validated).toEqual([]);
    expect(queryRaw).not.toHaveBeenCalled();
  });
});

describe("recordVehicleReadings", () => {
  it("appends the reading and advances currentOdometer in the same tx", async () => {
    const create = vi
      .fn()
      .mockImplementation(({ data }) =>
        Promise.resolve({ id: "read-1", ...data })
      );
    const update = vi.fn().mockResolvedValue({});
    const tx = {
      vehicleReading: { create },
      vehicle: { update },
    } as unknown as VehicleTxClient;

    const rows = await recordVehicleReadings({
      tx,
      readings: [
        {
          assetId: "asset-1",
          kind: "CHECKIN",
          source: "SELF_CUSTODY",
          value: 250,
          unit: "hours",
          note: "returned",
          performedById: "user-1",
        },
      ],
    });

    expect(rows).toHaveLength(1);
    expect(create).toHaveBeenCalledWith({
      data: {
        assetId: "asset-1",
        kind: "CHECKIN",
        source: "SELF_CUSTODY",
        value: 250,
        unit: "hours",
        note: "returned",
        custodyId: null,
        bookingId: null,
        bookingAssetId: null,
        performedById: "user-1",
      },
    });
    expect(update).toHaveBeenCalledWith({
      where: { assetId: "asset-1" },
      data: { currentOdometer: 250 },
    });
  });
});

describe("setVehicleProfile", () => {
  function profileTx({
    existing = null as null | {
      id: string;
      plate: string | null;
      unit: string;
      currentOdometer: number | null;
      _count: { readings: number };
    },
    assetExists = true,
  } = {}) {
    const tx = {
      asset: {
        findFirst: vi
          .fn()
          .mockResolvedValue(assetExists ? { id: "asset-1" } : null),
      },
      vehicle: {
        findUnique: vi.fn().mockResolvedValue(existing),
        create: vi.fn().mockResolvedValue({}),
        update: vi.fn().mockResolvedValue({}),
        delete: vi.fn().mockResolvedValue({}),
      },
    } as unknown as VehicleTxClient;
    return tx;
  }

  it("requires an initial odometer when enabling a vehicle without one", async () => {
    const tx = profileTx();

    await expect(
      setVehicleProfile(tx, {
        assetId: "asset-1",
        organizationId: "org-1",
        isVehicle: true,
        unit: "km",
      })
    ).rejects.toMatchObject({
      status: 400,
      additionalData: { reason: "VEHICLE_INITIAL_ODOMETER_REQUIRED" },
    });
  });

  it("creates the profile with the initial odometer", async () => {
    const tx = profileTx();

    await setVehicleProfile(tx, {
      assetId: "asset-1",
      organizationId: "org-1",
      isVehicle: true,
      plate: "ABC-123",
      unit: "hours",
      initialOdometer: 42,
    });

    expect(tx.vehicle.create).toHaveBeenCalledWith({
      data: {
        assetId: "asset-1",
        plate: "ABC-123",
        unit: "hours",
        currentOdometer: 42,
      },
    });
  });

  it("updates an existing profile without needing another initial odometer", async () => {
    const tx = profileTx({
      existing: {
        id: "vehicle-1",
        plate: "OLD",
        unit: "km",
        currentOdometer: 100,
        _count: { readings: 2 },
      },
    });

    await setVehicleProfile(tx, {
      assetId: "asset-1",
      organizationId: "org-1",
      isVehicle: true,
      plate: "NEW",
      unit: "km",
    });

    expect(tx.vehicle.update).toHaveBeenCalledWith({
      where: { assetId: "asset-1" },
      data: { plate: "NEW", unit: "km" },
    });
    expect(tx.vehicle.create).not.toHaveBeenCalled();
  });

  it("disabling keeps the profile when readings exist", async () => {
    const tx = profileTx({
      existing: {
        id: "vehicle-1",
        plate: "ABC",
        unit: "km",
        currentOdometer: 300,
        _count: { readings: 3 },
      },
    });

    await setVehicleProfile(tx, {
      assetId: "asset-1",
      organizationId: "org-1",
      isVehicle: false,
    });

    expect(tx.vehicle.delete).not.toHaveBeenCalled();
  });

  it("disabling deletes the profile when no readings exist", async () => {
    const tx = profileTx({
      existing: {
        id: "vehicle-1",
        plate: "ABC",
        unit: "km",
        currentOdometer: 300,
        _count: { readings: 0 },
      },
    });

    await setVehicleProfile(tx, {
      assetId: "asset-1",
      organizationId: "org-1",
      isVehicle: false,
    });

    expect(tx.vehicle.delete).toHaveBeenCalledWith({
      where: { assetId: "asset-1" },
    });
  });

  it("rejects an asset outside the caller's organization", async () => {
    const tx = profileTx({ assetExists: false });

    await expect(
      setVehicleProfile(tx, {
        assetId: "asset-1",
        organizationId: "org-1",
        isVehicle: false,
      })
    ).rejects.toMatchObject({ status: 404 });
  });
});

describe("vehicle read helpers", () => {
  it("returns the profile shape for an asset", async () => {
    (db.vehicle.findUnique as ReturnType<typeof vi.fn>).mockResolvedValue({
      id: "vehicle-1",
      currentOdometer: 150,
      unit: "km",
      plate: "ABC",
    });

    await expect(getVehicleForAsset("asset-1")).resolves.toEqual({
      id: "vehicle-1",
      currentOdometer: 150,
      unit: "km",
      plate: "ABC",
    });
  });

  it("lists newest readings first with the requested take", async () => {
    (db.vehicleReading.findMany as ReturnType<typeof vi.fn>).mockResolvedValue(
      []
    );

    await listVehicleReadings("asset-1", { take: 20 });

    expect(db.vehicleReading.findMany).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { assetId: "asset-1" },
        orderBy: [{ createdAt: "desc" }, { id: "desc" }],
        take: 20,
      })
    );
  });

  it("reads the latest reading", async () => {
    (db.vehicleReading.findFirst as ReturnType<typeof vi.fn>).mockResolvedValue(
      null
    );

    await expect(getLatestVehicleReading("asset-1")).resolves.toBeNull();
    expect(db.vehicleReading.findFirst).toHaveBeenCalledWith({
      where: { assetId: "asset-1" },
      orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    });
  });
});
