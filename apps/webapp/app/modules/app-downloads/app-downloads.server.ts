/**
 * App Downloads (server)
 *
 * Looks up the companion app installers in `APP_DOWNLOADS_DIR`. Unlike the
 * branding files, nothing is memoized: an operator publishes a new build by
 * replacing the file, and the next page load offers it without a restart.
 * A lookup is one `stat` per platform, cheap enough for the layout loader.
 *
 * @see {@link file://./app-downloads.ts}
 * @see {@link file://./../../routes/app-downloads.$platform.ts}
 */

import fs from "node:fs";
import path from "node:path";
import { APP_DOWNLOADS_DIR } from "~/utils/env";
import type { AppDownload, AppPlatform } from "./app-downloads";
import { APP_INSTALLER_FILES } from "./app-downloads";

/** An installer found on disk, with what the download route needs to stream it. */
export type InstallerFile = {
  filePath: string;
  sizeBytes: number;
  updatedAt: Date;
};

/**
 * Finds one platform's installer.
 *
 * @param platform - Which installer to look for
 * @returns The file's path and stats, or null when the folder is unset or the
 *   file is missing, empty or not a regular file
 */
export function getInstallerFile(platform: AppPlatform): InstallerFile | null {
  const dir = APP_DOWNLOADS_DIR?.trim();
  if (!dir) return null;

  const filePath = path.join(dir, APP_INSTALLER_FILES[platform].fileName);
  try {
    const stats = fs.statSync(filePath);
    if (!stats.isFile() || stats.size === 0) return null;
    return { filePath, sizeBytes: stats.size, updatedAt: stats.mtime };
  } catch {
    return null;
  }
}

/**
 * Lists the installers this instance can serve right now.
 *
 * @returns One entry per platform whose file is present; empty when
 *   `APP_DOWNLOADS_DIR` is unset, which hides the sidebar entry
 */
export function getAppDownloads(): AppDownload[] {
  const downloads: AppDownload[] = [];
  for (const platform of Object.keys(APP_INSTALLER_FILES) as AppPlatform[]) {
    const file = getInstallerFile(platform);
    if (file) {
      downloads.push({
        platform,
        url: `/app-downloads/${platform}`,
        sizeBytes: file.sizeBytes,
        updatedAt: file.updatedAt.toISOString(),
      });
    }
  }
  return downloads;
}
