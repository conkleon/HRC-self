import type { Booking } from "@prisma/client";
import { ChevronRightIcon, ListChecks } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useControlledDropdownMenu } from "~/hooks/use-controlled-dropdown-menu";
import { tw } from "~/utils/tw";
import CheckinDialog from "./checkin-dialog";
import type { VehiclePrompt } from "./vehicle-odometer-field";
import { Button } from "../shared/button";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuTrigger,
} from "../shared/dropdown";
import { MobileDropdownStyles } from "../shared/mobile-dropdown-styles";

type CheckinDropdownProps = {
  disabled?: boolean;
  booking: Pick<Booking, "id" | "name" | "from" | "to">;
  portalContainer?: HTMLElement;
  /** Form ID for explicit form association when buttons render in a portal */
  formId?: string;
  requireExplicitCheckin?: boolean;
  /** Vehicle assets currently out that need an odometer on check-in. */
  vehicleAssets?: VehiclePrompt[];
};

export default function CheckinDropdown({
  disabled,
  booking,
  portalContainer,
  formId,
  requireExplicitCheckin,
  vehicleAssets,
}: CheckinDropdownProps) {
  const { t } = useTranslation();
  const {
    ref: dropdownRef,
    onOpenChange,
    open,
    defaultOpen,
    setOpen,
  } = useControlledDropdownMenu();

  function closeMenu() {
    setOpen(false);
  }

  // When explicit check-in is required, render a single button that navigates
  // directly to the explicit check-in page (no dropdown, no quick check-in)
  if (requireExplicitCheckin) {
    return (
      <Button
        disabled={disabled}
        className="grow"
        size="sm"
        to={`/bookings/${booking.id}/overview/checkin-assets`}
      >
        {t("bookings.checkinDropdown.checkIn")}
      </Button>
    );
  }

  return (
    <>
      {open && (
        <div className="fixed right-0 top-0 z-10 h-screen w-screen cursor-pointer bg-gray-700/50 transition duration-300 ease-in-out md:hidden" />
      )}

      <DropdownMenu
        modal={false}
        open={open}
        defaultOpen={defaultOpen}
        onOpenChange={onOpenChange}
      >
        <DropdownMenuTrigger
          className="hidden md:flex"
          onClick={() => {
            setOpen(!open);
          }}
          asChild
        >
          <Button type="button" disabled={disabled} className="grow" size="sm">
            <span className="flex items-center gap-2">
              {t("bookings.checkinDropdown.checkIn")}{" "}
              <ChevronRightIcon className="chev size-4 rotate-90" />
            </span>
          </Button>
        </DropdownMenuTrigger>

        {/* Mobile button */}
        <Button
          type="button"
          className="flex-1 md:hidden"
          onClick={() => setOpen(true)}
          disabled={disabled}
          size="sm"
        >
          <span className="flex items-center gap-2">
            {t("bookings.checkinDropdown.checkIn")}{" "}
            <ChevronRightIcon className="chev size-4" />
          </span>
        </Button>

        <MobileDropdownStyles open={open} />

        <DropdownMenuContent
          data-mobile-sheet
          ref={dropdownRef}
          asChild
          className="order actions-dropdown w-screen rounded-b-none rounded-t bg-white p-0 text-right md:static md:w-56"
          align="end"
          portalContainer={portalContainer}
        >
          <div className="fixed bottom-0 left-0">
            <DropdownMenuItem className="py-1 lg:p-0">
              <CheckinDialog
                booking={booking}
                disabled={disabled}
                portalContainer={portalContainer}
                formId={formId}
                onClose={closeMenu}
                label={t("bookings.checkinDropdown.quickCheckIn")}
                variant="dropdown"
                vehicles={vehicleAssets}
              />
            </DropdownMenuItem>
            <DropdownMenuItem className="py-1 lg:p-0">
              <Button
                variant="link"
                className={tw(
                  "w-full justify-start px-4 py-3 text-gray-700 hover:text-gray-700"
                )}
                width="full"
                onClick={closeMenu}
                disabled={disabled}
                to={`/bookings/${booking.id}/overview/checkin-assets`}
              >
                <span className="flex items-center gap-2">
                  <ListChecks className="size-4" />{" "}
                  {t("bookings.checkinDropdown.explicitCheckIn")}
                </span>
              </Button>
            </DropdownMenuItem>
          </div>
        </DropdownMenuContent>
      </DropdownMenu>
    </>
  );
}
