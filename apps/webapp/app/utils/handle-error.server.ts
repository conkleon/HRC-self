import type { HandleErrorFunction } from "react-router";
import { makeShelfError } from "./error";
import { Logger } from "./logger";

/**
 * Handle errors that are not handled by a loader or action try/catch block.
 *
 * The request path is logged without the query string so secrets carried in
 * query params (such as the RCD SSO token) never reach logs or Sentry.
 */
export const handleError: HandleErrorFunction = (error, { request }) => {
  if (request.signal.aborted) {
    return;
  }

  const shelfError = makeShelfError(error, {
    requestPath: new URL(request.url).pathname,
    requestMethod: request.method,
  });
  Logger.error(shelfError);
};
