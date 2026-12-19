/**
 * Vehicle Service
 *
 * Manages the 1:1 vehicle profile on INDIVIDUAL assets and the append-only
 * odometer / engine-hour reading history. Readings are written by custody,
 * self-custody and booking flows after {@link assertOdometerReadings} locks
 * the vehicle rows and validates every submitted value; there is deliberately
 * no update or delete function for a reading.
 *
 * @see {@link file://../../../packages/database/prisma/schema.prisma} Vehicle + VehicleReading
 */

import type {
  Prisma,
  Vehicle,
  VehicleReading,
  VehicleReadingKind,
  VehicleReadingSource,
} from "@prisma/client";
import { Prisma as PrismaNamespace } from "@prisma/client";
import type { ITXClientDenyList } from "@prisma/client/runtime/library";
import type { ExtendedPrismaClient } from "~/database/db.server";
import { db } from "~/database/db.server";
import { ShelfError } from "~/utils/error";
import { VEHICLE_UNITS, type VehicleUnit } from "./schema";

const label = "Vehicle";

export type VehicleTxClient = Omit<ExtendedPrismaClient, ITXClientDenyList>;
type VehicleReader = Pick<ExtendedPrismaClient, "vehicle">;
type VehicleReadingReader = Pick<ExtendedPrismaClient, "vehicleReading">;

export type VehicleProfile = Pick<
  Vehicle,
  "id" | "currentOdometer" | "unit" | "plate"
>;

export type VehicleReadingContext = {
  note?: string | null;
  custodyId?: string | null;
  bookingId?: string | null;
  bookingAssetId?: string | null;
  performedById?: string | null;
  /**
   * Every asset in the operation's batch, including ones the caller omitted
   * from `readings`. Lets the validator report a missing reading for a
   * vehicle asset that never got a map entry.
   */
  assetIds?: readonly string[];
};

export type NewVehicleReading = {
  assetId: string;
  kind: VehicleReadingKind;
  source: VehicleReadingSource;
  value: number;
  unit?: string | null;
  note?: string | null;
  custodyId?: string | null;
  bookingId?: string | null;
  bookingAssetId?: string | null;
  performedById?: string | null;
};

export type VehicleReadingsInput =
  | ReadonlyMap<string, unknown>
  | Readonly<Record<string, unknown>>;

/** Normalizes the record/map shapes callers pass into the validator's Map. */
export function toVehicleReadingMap(
  input?: VehicleReadingsInput
): Map<string, unknown> {
  if (!input) return new Map();
  if (input instanceof Map) return new Map(input);
  return new Map(Object.entries(input));
}

/**
 * Keeps only the readings for the assets a transition is actually touching.
 * Callers may receive a map for a whole batch while a subset changes state;
 * readings for already-transitioned assets must never be appended again.
 */
export function pickVehicleReadings(
  input: VehicleReadingsInput | undefined,
  assetIds: readonly string[]
): Map<string, unknown> {
  const allowed = new Set(assetIds);
  return new Map(
    [...toVehicleReadingMap(input)].filter(([assetId]) => allowed.has(assetId))
  );
}

/**
 * Reads the odometer payload from a web form.
 *
 * Supports both shapes used across the app: individual
 * `vehicleReading_<assetId>` inputs (dialogs and scanner drawers) and a JSON
 * `vehicleReadings` map (bulk flows). Raw values are left uncoerced so the
 * service reports the precise required/invalid reason naming the asset.
 */
export function extractVehicleReadingsFromFormData(
  formData: FormData
): Record<string, unknown> {
  const result: Record<string, unknown> = {};
  const rawJson = formData.get("vehicleReadings");
  if (typeof rawJson === "string" && rawJson.trim() !== "") {
    try {
      const parsed: unknown = JSON.parse(rawJson);
      if (
        typeof parsed !== "object" ||
        parsed === null ||
        Array.isArray(parsed)
      ) {
        throw new Error("expected object");
      }
      for (const [assetId, value] of Object.entries(
        parsed as Record<string, unknown>
      )) {
        if (value !== undefined) result[assetId] = value;
      }
    } catch {
      throw new ShelfError({
        cause: null,
        title: "Invalid odometer reading",
        message: "Invalid vehicle readings payload.",
        additionalData: { reason: "VEHICLE_ODOMETER_INVALID" },
        label,
        status: 400,
        shouldBeCaptured: false,
      });
    }
  }
  for (const [key, value] of formData.entries()) {
    if (key.startsWith("vehicleReading_") && typeof value === "string") {
      result[key.slice("vehicleReading_".length)] = value;
    }
  }
  return result;
}

type ValidatedVehicleReading = {
  assetId: string;
  value: number;
  unit: string;
};

/**
 * Validates all vehicle readings for a batch without writing anything.
 *
 * Non-vehicle assets are ignored. A batch with no vehicles skips the lock
 * query entirely, keeping the common non-vehicle path free of extra work.
 */
export async function validateVehicleReadings({
  tx,
  organizationId,
  kind,
  source,
  readings,
  context,
}: {
  tx: VehicleTxClient;
  organizationId: string;
  kind: VehicleReadingKind;
  source: VehicleReadingSource;
  readings?: VehicleReadingsInput;
  context?: VehicleReadingContext;
}): Promise<ValidatedVehicleReading[]> {
  const map = toVehicleReadingMap(readings);
  const batchAssetIds = Array.from(
    new Set([...map.keys(), ...(context?.assetIds ?? [])])
  ).sort();
  if (batchAssetIds.length === 0) return [];

  const vehicles = await tx.vehicle.findMany({
    where: {
      assetId: { in: batchAssetIds },
      asset: { organizationId },
    },
    select: { assetId: true, unit: true },
    orderBy: { id: "asc" },
  });

  if (vehicles.length === 0) return [];

  await assertOdometerReadings({
    tx,
    organizationId,
    kind,
    source,
    readings: map,
    context: { ...context, assetIds: batchAssetIds },
  });

  return vehicles.map((vehicle) => {
    const normalized = normalizeOdometerReading(map.get(vehicle.assetId));
    // assertOdometerReadings above already rejected missing/invalid entries.
    if (!normalized.ok) {
      throw new Error("Unreachable: odometer reading was not validated");
    }
    return {
      assetId: vehicle.assetId,
      value: normalized.value,
      unit: vehicle.unit,
    };
  });
}

/**
 * Validates and appends readings for one operation in the caller's
 * transaction, returning the inserted rows. Pass `context.assetIds` with every
 * asset in the batch so a missing vehicle entry is reported by asset id.
 */
export async function assertAndRecordVehicleReadings({
  tx,
  organizationId,
  kind,
  source,
  readings,
  context,
  custodyIdByAssetId,
  bookingAssetIdByAssetId,
}: {
  tx: VehicleTxClient;
  organizationId: string;
  kind: VehicleReadingKind;
  source: VehicleReadingSource;
  readings?: VehicleReadingsInput;
  context?: VehicleReadingContext;
  custodyIdByAssetId?: ReadonlyMap<string, string | null>;
  bookingAssetIdByAssetId?: ReadonlyMap<string, string | null>;
}): Promise<VehicleReading[]> {
  const validated = await validateVehicleReadings({
    tx,
    organizationId,
    kind,
    source,
    readings,
    context,
  });
  if (validated.length === 0) return [];

  return recordVehicleReadings({
    tx,
    readings: validated.map((vehicle) => ({
      assetId: vehicle.assetId,
      kind,
      source,
      value: vehicle.value,
      unit: vehicle.unit,
      note: context?.note ?? null,
      custodyId:
        custodyIdByAssetId?.get(vehicle.assetId) ?? context?.custodyId ?? null,
      bookingId: context?.bookingId ?? null,
      bookingAssetId:
        bookingAssetIdByAssetId?.get(vehicle.assetId) ??
        context?.bookingAssetId ??
        null,
      performedById: context?.performedById ?? null,
    })),
  });
}

type LockedVehicleRow = {
  id: string;
  assetId: string;
  currentOdometer: number | null;
  unit: string;
  assetTitle?: string | null;
};

function isNonNegativeInteger(value: unknown): value is number {
  return typeof value === "number" && Number.isInteger(value) && value >= 0;
}

type NormalizedOdometerReading =
  | { ok: true; value: number }
  | { ok: false; reason: "missing" | "invalid" };

/**
 * Form inputs arrive as strings while service callers pass numbers. Accept
 * whole non-negative values in either shape and reject everything else, so
 * the same validation runs for every surface.
 */
function normalizeOdometerReading(value: unknown): NormalizedOdometerReading {
  if (value === undefined || value === null) {
    return { ok: false, reason: "missing" };
  }
  if (typeof value === "number") {
    if (Number.isNaN(value)) return { ok: false, reason: "missing" };
    return Number.isInteger(value) && value >= 0
      ? { ok: true, value }
      : { ok: false, reason: "invalid" };
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return { ok: false, reason: "missing" };
    if (!/^\d+$/.test(trimmed)) return { ok: false, reason: "invalid" };
    const parsed = Number(trimmed);
    return Number.isSafeInteger(parsed)
      ? { ok: true, value: parsed }
      : { ok: false, reason: "invalid" };
  }
  return { ok: false, reason: "invalid" };
}

function odometerError({
  reason,
  assetId,
  message,
  context,
}: {
  reason: "VEHICLE_ODOMETER_REQUIRED" | "VEHICLE_ODOMETER_INVALID";
  assetId: string;
  message: string;
  context?: VehicleReadingContext;
}): ShelfError {
  const { assetIds: _assetIds, ...contextData } = context ?? {};
  return new ShelfError({
    cause: null,
    title:
      reason === "VEHICLE_ODOMETER_REQUIRED"
        ? "Odometer reading required"
        : "Invalid odometer reading",
    message,
    additionalData: {
      reason,
      assetId,
      ...contextData,
    },
    label,
    status: 400,
    shouldBeCaptured: false,
  });
}

export async function getVehicleForAsset(
  assetId: string,
  tx: VehicleReader = db
): Promise<VehicleProfile | null> {
  return tx.vehicle.findUnique({
    where: { assetId },
    select: { id: true, currentOdometer: true, unit: true, plate: true },
  });
}

/**
 * Validates submitted odometer values for every vehicle asset in the batch.
 *
 * Locks the matching `Vehicle` rows with raw `SELECT ... FOR UPDATE` in id
 * order (same ordering discipline as the other multi-asset lockers, so two
 * transactions touching the same vehicles cannot deadlock), then rejects:
 * - a missing/blank value for a vehicle asset (`VEHICLE_ODOMETER_REQUIRED`),
 * - a non-integer or negative value (`VEHICLE_ODOMETER_INVALID`),
 * - a value below the vehicle's current odometer (`VEHICLE_ODOMETER_INVALID`;
 *   equal is allowed).
 *
 * Non-vehicle assets in the map are ignored.
 */
export async function assertOdometerReadings({
  tx,
  organizationId,
  kind,
  source,
  readings,
  context,
}: {
  tx: VehicleTxClient;
  organizationId: string;
  kind: VehicleReadingKind;
  source: VehicleReadingSource;
  readings: ReadonlyMap<string, unknown>;
  context?: VehicleReadingContext;
}): Promise<void> {
  const assetIds = Array.from(
    new Set([...readings.keys(), ...(context?.assetIds ?? [])])
  ).sort();
  if (assetIds.length === 0) return;

  const vehicles = await tx.$queryRaw<LockedVehicleRow[]>`
    SELECT v.id, v."assetId", v."currentOdometer", v.unit, a.title AS "assetTitle"
    FROM "Vehicle" v
    INNER JOIN "Asset" a ON a.id = v."assetId"
    WHERE v."assetId" IN (${PrismaNamespace.join(assetIds)})
      AND a."organizationId" = ${organizationId}
    ORDER BY v.id COLLATE "C"
    FOR UPDATE OF v
  `;

  for (const vehicle of vehicles) {
    const assetLabel = vehicle.assetTitle
      ? `"${vehicle.assetTitle}" (${vehicle.assetId})`
      : vehicle.assetId;
    const normalized = normalizeOdometerReading(readings.get(vehicle.assetId));

    if (!normalized.ok && normalized.reason === "missing") {
      throw odometerError({
        reason: "VEHICLE_ODOMETER_REQUIRED",
        assetId: vehicle.assetId,
        message: `An odometer reading is required for vehicle ${assetLabel} (${kind}, ${source}).`,
        context,
      });
    }

    if (!normalized.ok) {
      throw odometerError({
        reason: "VEHICLE_ODOMETER_INVALID",
        assetId: vehicle.assetId,
        message: `Odometer reading for vehicle ${assetLabel} must be a non-negative whole number.`,
        context,
      });
    }

    const rawValue = normalized.value;
    const current = vehicle.currentOdometer ?? -1;
    if (rawValue < current) {
      throw odometerError({
        reason: "VEHICLE_ODOMETER_INVALID",
        assetId: vehicle.assetId,
        message: `Odometer reading for vehicle ${assetLabel} cannot be lower than the current reading (${vehicle.currentOdometer}).`,
        context,
      });
    }
  }
}

/**
 * Appends vehicle readings and advances each vehicle's `currentOdometer` in
 * the caller's transaction. Call {@link assertOdometerReadings} first for the
 * same batch.
 */
export async function recordVehicleReadings({
  tx,
  readings,
}: {
  tx: VehicleTxClient;
  readings: NewVehicleReading[];
}): Promise<VehicleReading[]> {
  const created: VehicleReading[] = [];

  for (const reading of readings) {
    const row = await tx.vehicleReading.create({
      data: {
        assetId: reading.assetId,
        kind: reading.kind,
        source: reading.source,
        value: reading.value,
        unit: reading.unit ?? "km",
        note: reading.note ?? null,
        custodyId: reading.custodyId ?? null,
        bookingId: reading.bookingId ?? null,
        bookingAssetId: reading.bookingAssetId ?? null,
        performedById: reading.performedById ?? null,
      },
    });

    await tx.vehicle.update({
      where: { assetId: reading.assetId },
      data: { currentOdometer: reading.value },
    });

    created.push(row);
  }

  return created;
}

const vehicleReadingSelect = {
  id: true,
  kind: true,
  source: true,
  value: true,
  unit: true,
  note: true,
  custodyId: true,
  bookingId: true,
  bookingAssetId: true,
  createdAt: true,
  performedBy: {
    select: {
      id: true,
      firstName: true,
      lastName: true,
      displayName: true,
    },
  },
} satisfies Prisma.VehicleReadingSelect;

export type VehicleReadingListItem = Prisma.VehicleReadingGetPayload<{
  select: typeof vehicleReadingSelect;
}>;

export async function listVehicleReadings(
  assetId: string,
  { take = 20 }: { take?: number } = {},
  tx: VehicleReadingReader = db
): Promise<VehicleReadingListItem[]> {
  return tx.vehicleReading.findMany({
    where: { assetId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
    take,
    select: vehicleReadingSelect,
  });
}

export async function getLatestVehicleReading(
  assetId: string,
  tx: VehicleReadingReader = db
): Promise<VehicleReading | null> {
  return tx.vehicleReading.findFirst({
    where: { assetId },
    orderBy: [{ createdAt: "desc" }, { id: "desc" }],
  });
}

/**
 * Creates, updates or disables a vehicle profile on an asset.
 *
 * Enabling a vehicle on an asset that has no `currentOdometer` requires an
 * initial odometer. Disabling never removes reading history: the profile row
 * is kept whenever readings exist, and only deleted when the asset has none.
 */
export async function setVehicleProfile(
  tx: VehicleTxClient,
  {
    assetId,
    organizationId,
    isVehicle,
    plate,
    unit,
    initialOdometer,
  }: {
    assetId: string;
    organizationId: string;
    isVehicle: boolean;
    plate?: string | null;
    unit?: string | null;
    initialOdometer?: number | null;
  }
): Promise<void> {
  const asset = await tx.asset.findFirst({
    where: { id: assetId, organizationId, archivedAt: null },
    select: { id: true },
  });
  if (!asset) {
    throw new ShelfError({
      cause: null,
      title: "Asset not found",
      message: "Asset not found",
      additionalData: { assetId, organizationId },
      label,
      status: 404,
      shouldBeCaptured: false,
    });
  }

  const existing = await tx.vehicle.findUnique({
    where: { assetId },
    include: { _count: { select: { readings: true } } },
  });

  if (!isVehicle) {
    if (!existing) return;
    if ((existing._count?.readings ?? 0) > 0) return;
    await tx.vehicle.delete({ where: { assetId } });
    return;
  }

  const normalizedUnit = unit ?? existing?.unit ?? "km";
  if (!VEHICLE_UNITS.includes(normalizedUnit as VehicleUnit)) {
    throw new ShelfError({
      cause: null,
      title: "Invalid odometer unit",
      message: "Odometer unit must be km or hours.",
      additionalData: { assetId, organizationId, unit: normalizedUnit },
      label,
      status: 400,
      shouldBeCaptured: false,
    });
  }

  if (initialOdometer != null && !isNonNegativeInteger(initialOdometer)) {
    throw odometerError({
      reason: "VEHICLE_ODOMETER_INVALID",
      assetId,
      message: "Initial odometer must be a non-negative whole number.",
    });
  }

  const hasCurrentOdometer = existing?.currentOdometer != null;
  if (!hasCurrentOdometer && initialOdometer == null) {
    throw new ShelfError({
      cause: null,
      title: "Initial odometer required",
      message:
        "An initial odometer reading is required to start tracking this asset as a vehicle.",
      additionalData: {
        reason: "VEHICLE_INITIAL_ODOMETER_REQUIRED",
        assetId,
        organizationId,
      },
      label,
      status: 400,
      shouldBeCaptured: false,
    });
  }

  if (existing) {
    await tx.vehicle.update({
      where: { assetId },
      data: {
        plate: plate === undefined ? existing.plate : plate,
        unit: normalizedUnit,
        ...(initialOdometer != null
          ? { currentOdometer: initialOdometer }
          : {}),
      },
    });
    return;
  }

  await tx.vehicle.create({
    data: {
      assetId,
      plate: plate ?? null,
      unit: normalizedUnit,
      currentOdometer: initialOdometer,
    },
  });
}
