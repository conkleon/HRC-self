/**
 * Companion App Installer Download
 *
 * Streams a companion app installer (`android.apk`) from `APP_DOWNLOADS_DIR`
 * at `/app-downloads/<platform>`. Signed-in users only: the route is not in
 * the server's `publicPaths`, so the auth middleware sends anyone without a
 * session to the login screen first.
 *
 * Only platforms listed in `APP_INSTALLER_FILES` resolve to a file, so any
 * other segment, including traversal attempts, is a 404 without touching the
 * filesystem.
 *
 * @see {@link file://./../modules/app-downloads/app-downloads.server.ts}
 * @see {@link file://./../components/layout/sidebar/download-app-nav-item.tsx}
 */

import fs from "node:fs";
import { Readable } from "node:stream";
import type { LoaderFunctionArgs } from "react-router";
import {
  getInstallerDownloadName,
  isAppPlatform,
} from "~/modules/app-downloads/app-downloads";
import { getInstallerFile } from "~/modules/app-downloads/app-downloads.server";
import { getAppName } from "~/modules/branding/instance-branding";

/** Content type per platform; Android needs this one to offer "Install". */
const CONTENT_TYPES = {
  android: "application/vnd.android.package-archive",
} as const;

/**
 * Streams one installer as an attachment.
 *
 * Installers run to tens of megabytes, so the file is piped rather than read
 * into memory. `no-cache` makes every download revalidate, so a replaced APK
 * is never served stale from a browser or proxy cache.
 *
 * @returns The installer, or a 404 `Response` when it is not available
 */
export function loader({ params }: LoaderFunctionArgs) {
  const platform = params.platform;
  if (!isAppPlatform(platform)) {
    return new Response("Not found", { status: 404 });
  }

  const file = getInstallerFile(platform);
  if (!file) {
    return new Response("Not found", { status: 404 });
  }

  const downloadName = getInstallerDownloadName(getAppName(), platform);
  const body = Readable.toWeb(
    fs.createReadStream(file.filePath)
  ) as ReadableStream<Uint8Array>;

  return new Response(body, {
    status: 200,
    headers: {
      "Content-Type": CONTENT_TYPES[platform],
      "Content-Length": String(file.sizeBytes),
      "Content-Disposition": `attachment; filename="${downloadName}"`,
      "Last-Modified": file.updatedAt.toUTCString(),
      "Cache-Control": "private, no-cache",
      "X-Content-Type-Options": "nosniff",
    },
  });
}
