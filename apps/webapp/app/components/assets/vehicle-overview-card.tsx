import type { VehicleReadingKind, VehicleReadingSource } from "@prisma/client";
import { useTranslation } from "react-i18next";
import { Card } from "~/components/shared/card";
import { DateS } from "~/components/shared/date";

type VehicleReadingRow = {
  id: string;
  kind: VehicleReadingKind;
  source: VehicleReadingSource;
  value: number;
  unit: string;
  note: string | null;
  createdAt: string | Date;
  performedBy: {
    id: string;
    firstName: string | null;
    lastName: string | null;
    displayName: string | null;
  } | null;
};

export function VehicleOverviewCard({
  vehicle,
  readings,
}: {
  vehicle: {
    plate: string | null;
    unit: string;
    currentOdometer: number | null;
  };
  readings: VehicleReadingRow[];
}) {
  const { t } = useTranslation();
  const unitLabel = (unit: string) =>
    unit === "hours"
      ? t("assets.assetsAssetidOverview.unitHours")
      : t("assets.assetsAssetidOverview.unitKm");

  const kindLabel = (kind: VehicleReadingKind) =>
    kind === "CHECKIN"
      ? t("assets.assetsAssetidOverview.readingCheckin")
      : t("assets.assetsAssetidOverview.readingCheckout");

  const sourceLabel = (source: VehicleReadingSource) => {
    switch (source) {
      case "SELF_CUSTODY":
        return t("assets.assetsAssetidOverview.sourceSelfCustody");
      case "BOOKING":
        return t("assets.assetsAssetidOverview.sourceBooking");
      default:
        return t("assets.assetsAssetidOverview.sourceCustody");
    }
  };

  return (
    <Card className="my-3">
      <div className="flex flex-col gap-4">
        <h3 className="text-[14px] font-semibold text-gray-900">
          {t("assets.assetsAssetidOverview.vehicle")}
        </h3>

        <dl className="grid grid-cols-2 gap-3 text-sm sm:grid-cols-3">
          <div>
            <dt className="text-[12px] text-gray-500">
              {t("assets.assetsAssetidOverview.plateLabel")}
            </dt>
            <dd className="font-medium text-gray-900">
              {vehicle.plate ?? t("assets.assetsAssetidOverview.notSet")}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-gray-500">
              {t("assets.assetsAssetidOverview.unitLabel")}
            </dt>
            <dd className="font-medium text-gray-900">
              {unitLabel(vehicle.unit)}
            </dd>
          </div>
          <div>
            <dt className="text-[12px] text-gray-500">
              {t("assets.assetsAssetidOverview.odometerLabel")}
            </dt>
            <dd className="font-medium text-gray-900">
              {vehicle.currentOdometer != null
                ? `${vehicle.currentOdometer} ${unitLabel(vehicle.unit)}`
                : t("assets.assetsAssetidOverview.notSet")}
            </dd>
          </div>
        </dl>

        <div>
          <h4 className="mb-2 text-[13px] font-medium text-gray-700">
            {t("assets.assetsAssetidOverview.readingsHistory")}
          </h4>
          {readings.length === 0 ? (
            <p className="text-[12px] text-gray-600">
              {t("assets.assetsAssetidOverview.noReadings")}
            </p>
          ) : (
            <div className="overflow-x-auto">
              <table className="w-full min-w-[560px] text-left text-sm">
                <thead>
                  <tr className="border-b text-[12px] uppercase text-gray-500">
                    <th className="py-2 pr-3 font-medium">
                      {t("assets.assetsAssetidOverview.readingDate")}
                    </th>
                    <th className="py-2 pr-3 font-medium">
                      {t("assets.assetsAssetidOverview.readingKind")}
                    </th>
                    <th className="py-2 pr-3 font-medium">
                      {t("assets.assetsAssetidOverview.readingSource")}
                    </th>
                    <th className="py-2 pr-3 font-medium">
                      {t("assets.assetsAssetidOverview.readingOdometer")}
                    </th>
                    <th className="py-2 pr-3 font-medium">
                      {t("assets.assetsAssetidOverview.recordedBy")}
                    </th>
                    <th className="py-2 font-medium">
                      {t("assets.assetsAssetidOverview.noteLabel")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {readings.map((reading) => {
                    const performer = reading.performedBy;
                    const performerName = performer
                      ? performer.displayName ||
                        [performer.firstName, performer.lastName]
                          .filter(Boolean)
                          .join(" ") ||
                        performer.id
                      : t("assets.assetsAssetidOverview.notSet");
                    return (
                      <tr key={reading.id} className="border-b last:border-b-0">
                        <td className="whitespace-nowrap py-2 pr-3 text-gray-600">
                          <DateS date={reading.createdAt} includeTime />
                        </td>
                        <td className="py-2 pr-3">{kindLabel(reading.kind)}</td>
                        <td className="py-2 pr-3">
                          {sourceLabel(reading.source)}
                        </td>
                        <td className="whitespace-nowrap py-2 pr-3">
                          {reading.value} {unitLabel(reading.unit)}
                        </td>
                        <td className="py-2 pr-3">{performerName}</td>
                        <td className="py-2 text-gray-600">
                          {reading.note || "—"}
                        </td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
        </div>
      </div>
    </Card>
  );
}
