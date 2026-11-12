/**
 * Download App Nav Item
 *
 * Sidebar button that opens a dialog for downloading the companion mobile
 * app, and that dialog. The member picks their phone's operating system and downloads the
 * installer this instance serves for it. Operating systems without an
 * installer are listed as "Not available yet", so the choice reads the same
 * whichever platforms the operator has published.
 *
 * The installers come from `appDownloads` on the layout loader; the sidebar
 * hides this item entirely when there are none.
 *
 * The button and the dialog share `downloadAppDialogOpenAtom` and render in
 * different places: the button in the sidebar, the dialog in the layout. On
 * phones the sidebar is a sheet that unmounts as it closes, so a dialog
 * rendered inside it would vanish the moment it opened.
 *
 * @see {@link file://./../../../modules/app-downloads/app-downloads.ts}
 * @see {@link file://./../../../routes/app-downloads.$platform.ts}
 * @see {@link file://./../../../hooks/use-sidebar-nav-items.tsx}
 */

import { useId, useState } from "react";
import type { ReactNode } from "react";
import { useAtom, useSetAtom } from "jotai";
import { AppleIcon, DownloadIcon, InfoIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { useLoaderData } from "react-router";
import { downloadAppDialogOpenAtom } from "~/atoms/download-app";
import { Dialog, DialogPortal } from "~/components/layout/dialog";
import { Button } from "~/components/shared/button";
import { DateS } from "~/components/shared/date";
import { useInstanceBranding } from "~/hooks/use-instance-branding";
import type { AppDownload } from "~/modules/app-downloads/app-downloads";
import type { loader } from "~/routes/_layout+/_layout";
import { formatBytes } from "~/utils/format-bytes";
import { tw } from "~/utils/tw";
import { SidebarMenuButton, SidebarMenuItem, useSidebar } from "./sidebar";

/** Operating systems offered in the dialog, in display order. */
type OperatingSystem = "android" | "ios";

/** Android's robot head, drawn in `currentColor` to sit beside lucide icons. */
function AndroidIcon({ className }: { className?: string }) {
  return (
    <svg
      viewBox="0 0 24 24"
      fill="currentColor"
      aria-hidden="true"
      className={className}
    >
      <path d="M17.6 9.48l1.84-3.18a.38.38 0 0 0-.66-.38l-1.86 3.22A11.5 11.5 0 0 0 12 8.2c-1.77 0-3.43.34-4.92.94L5.22 5.92a.38.38 0 0 0-.66.38L6.4 9.48A10.8 10.8 0 0 0 1 18h22a10.8 10.8 0 0 0-5.4-8.52zM7 15.25a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5zm10 0a1.25 1.25 0 1 1 0-2.5 1.25 1.25 0 0 1 0 2.5z" />
    </svg>
  );
}

/** Icon per operating system. */
const OS_ICONS: Record<
  OperatingSystem,
  (props: { className?: string }) => ReactNode
> = {
  android: AndroidIcon,
  ios: AppleIcon,
};

/** Display order of the operating systems. */
const OPERATING_SYSTEMS: OperatingSystem[] = ["android", "ios"];

/**
 * Finds the installer for an operating system, if the instance serves one.
 *
 * @param downloads - Installers present on this instance
 * @param os - The operating system to look up
 * @returns The installer, or undefined when it is not available
 */
function findDownload(
  downloads: AppDownload[],
  os: OperatingSystem
): AppDownload | undefined {
  return downloads.find((download) => download.platform === os);
}

/**
 * Sidebar entry that opens the "Download the app" dialog.
 */
export default function DownloadAppNavItem() {
  const { t } = useTranslation();
  const setOpen = useSetAtom(downloadAppDialogOpenAtom);
  const { isMobile, setOpenMobile } = useSidebar();

  const handleOpen = () => {
    if (isMobile) {
      setOpenMobile(false);
    }
    setOpen(true);
  };

  return (
    <SidebarMenuItem>
      <SidebarMenuButton
        className="font-semibold"
        tooltip={t("nav.useSidebarNavItems.downloadTheApp")}
        onClick={handleOpen}
      >
        <DownloadIcon className="size-4 text-gray-600" />
        <span>{t("nav.useSidebarNavItems.downloadTheApp")}</span>
      </SidebarMenuButton>
    </SidebarMenuItem>
  );
}

/**
 * The "Download the app" dialog. Rendered once by the layout, outside the
 * sidebar, and opened through `downloadAppDialogOpenAtom`.
 */
export function DownloadAppDialog() {
  const { t } = useTranslation();
  const { appName } = useInstanceBranding();
  const { appDownloads } = useLoaderData<typeof loader>();
  const [open, setOpen] = useAtom(downloadAppDialogOpenAtom);
  const [selected, setSelected] = useState<OperatingSystem | null>(null);
  const groupLabelId = useId();
  const noteId = useId();

  /** The selection, or the first OS that has an installer when none is made. */
  const selectedOs =
    selected ??
    OPERATING_SYSTEMS.find((os) => findDownload(appDownloads, os)) ??
    null;
  const selectedDownload = selectedOs
    ? findDownload(appDownloads, selectedOs)
    : undefined;

  /** Closing forgets the choice, so each opening starts from the default. */
  const handleClose = () => {
    setOpen(false);
    setSelected(null);
  };

  const osLabel = (os: OperatingSystem) =>
    os === "android"
      ? t("nav.downloadAppNavItem.android")
      : t("nav.downloadAppNavItem.ios");

  return (
    <DialogPortal>
      <Dialog
        open={open}
        onClose={handleClose}
        className="w-full sm:w-[480px]"
        title={
          <div>
            <h3 className="text-lg font-semibold text-gray-900">
              {t("nav.downloadAppNavItem.title", { appName })}
            </h3>
            <p className="mt-1 text-sm text-gray-600">
              {t("nav.downloadAppNavItem.description")}
            </p>
          </div>
        }
      >
        <div className="px-6 pb-6">
          <p
            id={groupLabelId}
            className="mb-2 text-sm font-medium text-gray-700"
          >
            {t("nav.downloadAppNavItem.chooseYourDevice")}
          </p>
          <div
            role="radiogroup"
            aria-labelledby={groupLabelId}
            className="flex flex-col gap-3"
          >
            {OPERATING_SYSTEMS.map((os) => {
              const download = findDownload(appDownloads, os);
              const available = Boolean(download);
              const checked = selectedOs === os;
              const Icon = OS_ICONS[os];
              return (
                <label
                  key={os}
                  className={tw(
                    "flex items-center gap-3 rounded-lg border p-4 transition-colors",
                    "focus-within:ring-2 focus-within:ring-primary-500 focus-within:ring-offset-1",
                    available
                      ? "cursor-pointer hover:bg-gray-25"
                      : "cursor-not-allowed bg-gray-50",
                    checked
                      ? "border-primary-500 bg-primary-25"
                      : "border-gray-200"
                  )}
                >
                  <input
                    type="radio"
                    name="download-app-os"
                    value={os}
                    checked={checked}
                    disabled={!available}
                    onChange={() => setSelected(os)}
                    className="sr-only"
                  />
                  <span
                    className={tw(
                      "flex size-10 shrink-0 items-center justify-center rounded-lg",
                      available
                        ? "bg-primary-50 text-primary-600"
                        : "bg-gray-100 text-gray-500"
                    )}
                  >
                    <Icon className="size-5" />
                  </span>
                  <span className="flex min-w-0 flex-1 flex-col">
                    <span
                      className={tw(
                        "font-medium",
                        available ? "text-gray-900" : "text-gray-600"
                      )}
                    >
                      {osLabel(os)}
                    </span>
                    <span className="text-sm text-gray-600">
                      {download ? (
                        <>
                          {formatBytes(download.sizeBytes, 1)}
                          {" · "}
                          {t("nav.downloadAppNavItem.updated")}{" "}
                          <DateS date={download.updatedAt} />
                        </>
                      ) : (
                        t("nav.downloadAppNavItem.notAvailableYet")
                      )}
                    </span>
                  </span>
                  <span
                    aria-hidden="true"
                    className={tw(
                      "flex size-5 shrink-0 items-center justify-center rounded-full border",
                      checked
                        ? "border-primary-600 bg-primary-600"
                        : "border-gray-300 bg-white"
                    )}
                  >
                    {checked ? (
                      <span className="size-2 rounded-full bg-white" />
                    ) : null}
                  </span>
                </label>
              );
            })}
          </div>

          {selectedOs === "android" ? (
            <p
              id={noteId}
              className="mt-4 flex gap-2 rounded-lg border border-gray-200 bg-gray-25 p-3 text-sm text-gray-600"
            >
              <InfoIcon
                className="mt-0.5 size-4 shrink-0 text-gray-500"
                aria-hidden="true"
              />
              <span>{t("nav.downloadAppNavItem.androidInstallNote")}</span>
            </p>
          ) : null}

          <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:justify-end">
            <Button type="button" variant="secondary" onClick={handleClose}>
              {t("nav.downloadAppNavItem.cancel")}
            </Button>
            {selectedOs && selectedDownload ? (
              <Button
                as="a"
                href={selectedDownload.url}
                download
                icon="download"
                aria-describedby={selectedOs === "android" ? noteId : undefined}
                onClick={handleClose}
              >
                {t("nav.downloadAppNavItem.downloadFor", {
                  os: osLabel(selectedOs),
                })}
              </Button>
            ) : null}
          </div>
        </div>
      </Dialog>
    </DialogPortal>
  );
}
