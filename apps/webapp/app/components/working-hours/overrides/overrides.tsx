import type { WorkingHoursOverride } from "@prisma/client";
import { useTranslation } from "react-i18next";
import { tw } from "~/utils/tw";
import { NewOverrideDialog } from "./override-dialog";
import { OverridePreview } from "./override-preview";
import { Card } from "../../shared/card";

export function Overrides({
  overrides,
}: {
  overrides: WorkingHoursOverride[];
}) {
  const { t } = useTranslation();
  return (
    <Card className={tw("my-0")}>
      <div className="flex w-full items-start justify-between border-b pb-4">
        <div className="">
          <h3 className="text-text-lg font-semibold">
            {t("settings.overrides.dateOverrides")}
          </h3>
          <p className="text-sm text-gray-600">
            {t("settings.overrides.addDatesWhenWorkingHours")}
          </p>
        </div>
        <NewOverrideDialog />
      </div>

      {/* Override List */}
      <div className="">
        {overrides.length === 0 ? (
          <div className="py-8 text-center text-gray-500">
            <p>{t("settings.overrides.noDateOverridesConfigured")}</p>
            <p className="text-sm">
              {t("settings.overrides.clickAddOverrideToCreate")}
            </p>
          </div>
        ) : (
          overrides.map((override) => (
            <OverridePreview key={override.id} override={override} />
          ))
        )}
      </div>
    </Card>
  );
}
