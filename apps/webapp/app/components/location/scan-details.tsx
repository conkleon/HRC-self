import { useTranslation } from "react-i18next";
import { ScanHistoryButton } from "~/components/scan/scan-history-sheet";
import { Button } from "~/components/shared/button";
import {
  describeDeviceHardware,
  describeScanHeadline,
} from "~/modules/scan/labels";
import { googleMapsSearchUrl } from "~/modules/scan/maps-link";
import type { ScanTarget } from "~/modules/scan/target";
import { scanTargetKey } from "~/modules/scan/target";
import type { parseScanData } from "~/modules/scan/utils.server";
import { tw } from "~/utils/tw";
import { ShelfMap } from "./map";
import { MapPlaceholder } from "./map-placeholder";
import { HelpIcon } from "../icons/library";
import { DateS } from "../shared/date";
import { InfoTooltip } from "../shared/info-tooltip";

/** The card's payload, as the loader's `parseScanData` returns it. */
type LastScan = NonNullable<ReturnType<typeof parseScanData>>;

/**
 * Names how the last scan was made, in the same words as the scan history's
 * headline: the scanned value for a barcode or SAM ID, "QR code" for a QR,
 * and "Manual GPS update" for a location entered by hand.
 *
 * @param lastScan - The card payload
 * @returns The text for the card's "Source" row
 */
export function describeScanSource(
  lastScan: Pick<LastScan, "manuallyGenerated" | "codeType" | "code">
) {
  return describeScanHeadline(lastScan);
}

/**
 * The "Last scan" card on the asset overview and the kit page: who scanned
 * it, when, from which device and how, and a map of where. A scan with no
 * location of its own is placed at the newest earlier located scan, and the
 * card says when that one was. "View all scans" opens the item's full scan
 * history.
 *
 * @param props.lastScan - The parsed last scan, or null when never scanned
 * @param props.target - The asset or kit the card is on
 * @param props.itemName - Its name, for the scan history sheet
 */
export function ScanDetails({
  lastScan,
  target,
  itemName,
}: {
  lastScan?: ReturnType<typeof parseScanData> | null;
  target: ScanTarget;
  itemName: string;
}) {
  const { t } = useTranslation();
  let latitude, longitude;

  const hasLocation = lastScan?.coordinates !== "Unknown location";

  if (hasLocation) {
    latitude = lastScan?.coordinates.split(",")[0];
    longitude = lastScan?.coordinates.split(",")[1];
  }

  return (
    <div className="mt-4 rounded-md border lg:mb-0">
      {lastScan ? (
        <>
          {" "}
          <div className="overflow-hidden border-b">
            {hasLocation ? (
              <ShelfMap
                latitude={parseFloat(latitude as string)}
                longitude={parseFloat(longitude as string)}
              />
            ) : (
              <MapPlaceholder />
            )}
          </div>
          <div
            className={tw(
              "border-b-[1.1px] p-4 text-text-xs text-gray-600",
              "[&>div>p:first-child]:text-xs [&>div>p:first-child]:font-medium [&>div>p:first-child]:text-gray-900", // Styles for left column
              "[&>div>p:last-child]:text-right [&>div>p:last-child]:text-sm [&>div>p:last-child]:font-normal [&>div>p:last-child]:text-gray-600" // Styles for right column
            )}
          >
            <div className="flex justify-between py-2">
              <p>{t("locations.scanDetails.dateTime")}</p>
              <p>
                <DateS date={lastScan.dateTime} includeTime />
              </p>
            </div>
            <div className="flex justify-between py-2">
              <p>{t("locations.scanDetails.coordinates")}</p>
              <p>
                {lastScan.coordinates}
                {lastScan.locatedAt ? (
                  <span className="block text-xs text-gray-500">
                    {t("locations.scanDetails.fromTheScanOn")}{" "}
                    <DateS date={lastScan.locatedAt} includeTime />
                  </span>
                ) : null}
              </p>
            </div>
            <div className="flex justify-between py-2">
              <p>{t("locations.scanDetails.device")}</p>
              <p>
                {describeDeviceHardware(lastScan.ua.device) ??
                  t("locations.scanDetails.unknownDevice")}
              </p>
            </div>
            <div className="flex justify-between py-2">
              <p>{t("locations.scanDetails.browser")}</p>
              {/* why: ua-parser-js can return empty sub-objects for malformed UA */}
              {/* strings; fall back to "Unknown" instead of crashing the page. */}
              <p>
                {lastScan.ua.browser?.name ??
                  t("locations.scanDetails.unknown")}
              </p>
            </div>
            <div className="flex justify-between py-2">
              <p>OS</p>
              <p>
                {lastScan.ua.os?.name ?? t("locations.scanDetails.unknown")}
              </p>
            </div>
            <div className="flex justify-between py-2">
              <p>{t("locations.scanDetails.scannedBy")}</p>
              <p>{lastScan.scannedBy}</p>
            </div>
            <div className="flex justify-between pt-2">
              <p>{t("locations.scanDetails.source")}</p>
              <p>
                {describeScanSource(lastScan)}{" "}
                <InfoTooltip
                  icon={<HelpIcon />}
                  content={
                    <>
                      <h6 className="mb-1 text-sm font-semibold text-gray-700">
                        {t("locations.scanDetails.sourceOfLocationData")}
                      </h6>
                      <p className="text-xs font-medium text-gray-500">
                        {t("locations.scanDetails.theLocationDataCanBe")}
                      </p>
                      <ul className="text-xs font-medium text-gray-500 ">
                        <li>
                          <strong>
                            {t("locations.scanDetails.text1ManualGpsUpdate")}
                          </strong>{" "}
                          {t(
                            "locations.scanDetails.userManuallyUpdatedTheLocation"
                          )}
                        </li>
                        <li>
                          <strong>
                            {t("locations.scanDetails.text2Scan")}
                          </strong>{" "}
                          {t("locations.scanDetails.userScannedTheQrCode")}
                        </li>
                      </ul>
                    </>
                  }
                />
              </p>
            </div>
          </div>
          <div className="flex w-full flex-col gap-2 px-4 py-3">
            {hasLocation ? (
              <Button
                to={googleMapsSearchUrl(String(latitude), String(longitude))}
                variant="secondary"
                target="_blank"
                rel="nofollow noopener noreferrer"
                className="w-full"
              >
                {t("locations.scanDetails.seeInGoogleMaps")}
              </Button>
            ) : null}
            {/* Keyed by the item: moving between two assets or kits keeps
                this card mounted, and the history must start over for the
                new item rather than show the last one's scans. */}
            <ScanHistoryButton
              key={scanTargetKey(target)}
              target={target}
              itemName={itemName}
            />
          </div>
        </>
      ) : (
        <MapPlaceholder
          title={t("locations.scanDetails.waitingForFirstQrCode")}
          description={t("locations.scanDetails.scanYourAssetsQrCode")}
        />
      )}
    </div>
  );
}
