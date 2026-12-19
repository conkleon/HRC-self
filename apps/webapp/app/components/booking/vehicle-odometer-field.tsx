import { useTranslation } from "react-i18next";

import { tw } from "~/utils/tw";

/** One vehicle asset that requires an odometer reading before it moves. */
export type VehiclePrompt = {
  assetId: string;
  title?: string;
  unit: string;
  currentOdometer: number | null;
};

/**
 * Odometer / engine-hour inputs for vehicle assets.
 *
 * Each input posts `vehicleReading_<assetId>` to the surrounding form so the
 * server can validate the whole batch before writing anything. The current
 * reading is shown only as the placeholder; the operator must enter the new
 * value.
 */
export function VehicleOdometerInputs({
  vehicles,
  formId,
  className,
}: {
  vehicles: VehiclePrompt[];
  formId?: string;
  className?: string;
}) {
  const { t } = useTranslation();
  if (vehicles.length === 0) return null;

  return (
    <div className={tw("flex flex-col gap-3", className)}>
      {vehicles.map((vehicle) => {
        const id = `vehicle-reading-${vehicle.assetId}`;
        return (
          <div key={vehicle.assetId}>
            <label
              htmlFor={id}
              className="mb-1 block text-sm font-medium text-gray-700"
            >
              {vehicle.title ? `${vehicle.title} — ` : ""}
              {t("assets.vehicle.odometerInputLabel", {
                unit: t(`assets.vehicle.units.${vehicle.unit}`),
              })}
            </label>
            <input
              id={id}
              name={`vehicleReading_${vehicle.assetId}`}
              form={formId}
              type="number"
              min={vehicle.currentOdometer ?? 0}
              step={1}
              required
              inputMode="numeric"
              placeholder={
                vehicle.currentOdometer != null
                  ? String(vehicle.currentOdometer)
                  : undefined
              }
              className="w-full rounded-md border border-gray-300 px-3 py-2 text-sm text-gray-900 shadow-sm focus:border-primary-500 focus:outline-none focus:ring-1 focus:ring-primary-500"
            />
          </div>
        );
      })}
    </div>
  );
}
