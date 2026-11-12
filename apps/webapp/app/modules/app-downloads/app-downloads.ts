/**
 * App Downloads (shared)
 *
 * Types and pure helpers for the companion app installers an operator offers
 * from this instance. The operator drops the files into `APP_DOWNLOADS_DIR`;
 * the sidebar's "Download the app" dialog lists the ones present and links to
 * `/app-downloads/<platform>`. Safe to import on both sides; the filesystem
 * lookup lives in the `.server` module.
 *
 * @see {@link file://./app-downloads.server.ts}
 * @see {@link file://./../../routes/app-downloads.$platform.ts}
 * @see {@link file://./../../components/layout/sidebar/download-app-nav-item.tsx}
 */

/**
 * Platforms an installer can be served for, each with the exact file name the
 * operator places in `APP_DOWNLOADS_DIR`. Only these names are ever read,
 * which is what keeps the download route from reaching anything else in the
 * folder.
 */
export const APP_INSTALLER_FILES = {
  android: { fileName: "android.apk", extension: "apk" },
} as const;

/** A platform this instance can serve an installer for. */
export type AppPlatform = keyof typeof APP_INSTALLER_FILES;

/** An installer that is present on disk, as shipped to the sidebar. */
export type AppDownload = {
  platform: AppPlatform;
  /** Where the browser downloads it from. */
  url: string;
  /** File size in bytes, shown next to the download button. */
  sizeBytes: number;
  /** When the operator last replaced the file, as an ISO string. */
  updatedAt: string;
};

/**
 * Narrows a URL segment to a known platform.
 *
 * @param value - The `:platform` route param
 * @returns True when the value names an entry of `APP_INSTALLER_FILES`
 */
export function isAppPlatform(value: string | undefined): value is AppPlatform {
  return (
    value !== undefined &&
    Object.prototype.hasOwnProperty.call(APP_INSTALLER_FILES, value)
  );
}

/**
 * Builds the file name the browser saves an installer under, from the
 * product name, so a downloads folder shows "HRC-Assets.apk" rather than a
 * generic "android.apk".
 *
 * @param appName - The instance's product name (`getAppName()`)
 * @param platform - Which installer is being downloaded
 * @returns A file name made only of letters, digits, dots, dashes and underscores
 */
export function getInstallerDownloadName(
  appName: string,
  platform: AppPlatform
): string {
  const base =
    appName
      .normalize("NFKD")
      .replace(/[^A-Za-z0-9._-]+/g, "-")
      .replace(/^-+|-+$/g, "") || "app";
  return `${base}.${APP_INSTALLER_FILES[platform].extension}`;
}
