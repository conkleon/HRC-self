/**
 * Check-in confirmation for a booking.
 *
 * Every check-in goes through this dialog, so a single click can never
 * complete a booking. It also owns the early check-in rule: more than 15
 * minutes before the end, the user picks whether the end date moves to now.
 *
 * @see {@link file://./checkin-dropdown.tsx} the booking header's Check-in menu
 * @see {@link file://./bulk-partial-checkin-dialog.tsx} final partial check-in
 * @see {@link file://../scanner/drawer/uses/partial-checkin-drawer.tsx} scanner
 */
import type { Booking } from "@prisma/client";
import { Zap } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { useDisabled } from "~/hooks/use-disabled";
import { isBookingEarlyCheckin } from "~/modules/booking/helpers";
import { tw } from "~/utils/tw";
import type { VehiclePrompt } from "./vehicle-odometer-field";
import { VehicleOdometerInputs } from "./vehicle-odometer-field";
import { Button, type ButtonProps } from "../shared/button";
import { DateS } from "../shared/date";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../shared/modal";

export enum CheckinIntentEnum {
  "with-adjusted-date" = "with-adjusted-date",
  "without-adjusted-date" = "without-adjusted-date",
}

type CheckinDialogProps = {
  disabled?: ButtonProps["disabled"];
  booking: Pick<Booking, "id" | "name" | "from" | "to">;
  /** A container to render the AlertContent inside */
  portalContainer?: HTMLElement;
  /** Form ID for explicit form association when buttons render in a portal */
  formId?: string;
  /**
   * The form `intent` the buttons submit. Defaults to the header's
   * whole-booking `checkIn`. The "Check in selected items" dialog passes
   * `partial-checkin`, so the overview routes its early final check-in through
   * `checkinAssets`, which records the batch as selected and applies the date
   * choice, rather than the one-click path the explicit-rule guard refuses.
   */
  intent?: string;

  /** Callback to close parent dropdown/menu */
  onClose?: () => void;
  /** Custom label for the button */
  label?: string;
  /** Variant for different contexts */
  variant?: "default" | "dropdown" | "primary";
  /** Specific asset IDs for enhanced completion messaging */
  specificAssetIds?: string[];
  /** Render the trigger button full-width to match a sibling full-width button. */
  fullWidth?: boolean;
  /** Vehicle assets coming back in this check-in; each needs an odometer. */
  vehicles?: VehiclePrompt[];
};

/**
 * Trigger button plus "Check in booking" dialog. The dialog submits
 * `formId` with `intent` and, depending on timing:
 *
 * - not early: no `checkinIntentChoice`, the end date is kept
 * - early, after the start: "Don't Adjust Date" or "Adjust Date"
 * - early, before the start: `without-adjusted-date`, because the end date
 *   cannot move to a time before the start
 *
 * @param props - See {@link CheckinDialogProps}
 */
export default function CheckinDialog({
  disabled,
  booking,
  portalContainer,
  formId,
  intent = "checkIn",
  label = "Check-in",
  variant = "default",
  specificAssetIds,
  fullWidth = false,
  vehicles = [],
}: CheckinDialogProps) {
  const { t } = useTranslation();
  const isEarlyCheckin = isBookingEarlyCheckin(booking.to);
  const isNavigating = useDisabled();
  const isDisabled = disabled || isNavigating;

  /**
   * We have to make sure the current time is before the `from` date of the booking. See details: https://github.com/Shelf-nu/shelf.nu/issues/1839
   */
  const currentTimeIsBeforeFrom =
    isEarlyCheckin && new Date() < new Date(booking.from);

  /** Early check-ins after the start ask whether to move the end date to now. */
  const asksDateChoice = isEarlyCheckin && !currentTimeIsBeforeFrom;

  const assetCount = specificAssetIds?.length ?? 0;
  const scopeLabel =
    assetCount > 0
      ? t("bookings.checkinDialog.assetCount", { count: assetCount })
      : t("bookings.checkinDialog.everyAsset");

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          disabled={isDisabled}
          className={tw(
            "whitespace-nowrap",
            variant === "dropdown"
              ? "w-full justify-start px-4 py-3 text-gray-700 hover:text-gray-700"
              : ""
          )}
          variant={variant === "dropdown" ? "link" : "primary"}
          width={variant === "dropdown" || fullWidth ? "full" : undefined}
        >
          {variant === "dropdown" ? (
            <span className="flex items-center gap-2">
              <Zap className="size-4" /> {label}
            </span>
          ) : (
            label
          )}
        </Button>
      </AlertDialogTrigger>

      <AlertDialogContent portalProps={{ container: portalContainer }}>
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("bookings.checkinDialog.checkInBooking")}
          </AlertDialogTitle>
        </AlertDialogHeader>
        <AlertDialogDescription>
          <Trans
            t={t}
            i18nKey="bookings.checkinDialog.checksInAndCompletes"
            values={{ scope: scopeLabel, name: booking.name }}
            components={{ bold: <span className="font-bold text-gray-700" /> }}
          />
          {isEarlyCheckin ? (
            <>
              <br />
              <br />
              {currentTimeIsBeforeFrom ? (
                <>
                  <Trans
                    t={t}
                    i18nKey="bookings.checkinDialog.earlyCannotAdjust"
                    components={{
                      now: (
                        <span className="font-bold text-gray-700">
                          <DateS date={new Date()} includeTime />
                        </span>
                      ),
                      start: (
                        <span className="font-bold text-gray-700">
                          <DateS date={booking.from} includeTime />
                        </span>
                      ),
                    }}
                  />
                </>
              ) : (
                <>
                  <Trans
                    t={t}
                    i18nKey="bookings.checkinDialog.earlyCanAdjust"
                    components={{
                      now: (
                        <span className="font-bold text-gray-700">
                          <DateS date={new Date()} includeTime />
                        </span>
                      ),
                    }}
                  />
                </>
              )}
            </>
          ) : null}
        </AlertDialogDescription>

        {vehicles.length > 0 ? (
          <div className="mb-4 flex flex-col gap-2">
            <p className="text-sm text-gray-700">
              {t("bookings.vehicleDialog.checkinDescription")}
            </p>
            <VehicleOdometerInputs vehicles={vehicles} formId={formId} />
          </div>
        ) : null}

        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button
              disabled={isDisabled}
              variant="secondary"
              type="button"
              className={asksDateChoice ? "" : "flex-1"}
            >
              {t("bookings.checkinDialog.cancel")}
            </Button>
          </AlertDialogCancel>

          <input type="hidden" name="intent" value={intent} form={formId} />

          {/* Pass specific asset IDs for enhanced completion messaging */}
          {specificAssetIds?.map((assetId) => (
            <input
              key={assetId}
              type="hidden"
              name="specificAssetIds[]"
              value={assetId}
              form={formId}
            />
          ))}

          {asksDateChoice ? (
            <>
              <Button
                disabled={isDisabled}
                className="flex-1"
                type="submit"
                form={formId}
                variant="secondary"
                name="checkinIntentChoice"
                value={CheckinIntentEnum["without-adjusted-date"]}
              >
                {t("bookings.checkinDialog.dontAdjustDate")}
              </Button>
              <Button
                disabled={isDisabled}
                className="flex-1"
                width={"full"}
                type="submit"
                form={formId}
                name="checkinIntentChoice"
                value={CheckinIntentEnum["with-adjusted-date"]}
              >
                {t("bookings.checkinDialog.adjustDate")}
              </Button>
            </>
          ) : (
            <Button
              disabled={isDisabled}
              className="flex-1"
              type="submit"
              form={formId}
              variant="primary"
              // An early check-in before the start cannot move the end date, so
              // it keeps the original one; a normal check-in sends no choice.
              {...(currentTimeIsBeforeFrom && {
                name: "checkinIntentChoice",
                value: CheckinIntentEnum["without-adjusted-date"],
              })}
            >
              {t("bookings.checkinDialog.checkIn")}
            </Button>
          )}
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
