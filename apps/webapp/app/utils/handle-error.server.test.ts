// @vitest-environment node
/**
 * Tests for {@link handleError}: unhandled route errors are normalized and
 * logged without leaking query-string secrets, aborted requests are skipped,
 * and existing ShelfError metadata is preserved.
 *
 * @see {@link file://./handle-error.server.ts}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

// why: Logger.error reaches pino and Sentry; the contract under test is what
// gets passed to it, not the logging backend.
const { mockLoggerError } = vi.hoisted(() => ({
  mockLoggerError: vi.fn(),
}));
vi.mock("./logger", () => ({
  Logger: { error: mockLoggerError },
}));

import { ShelfError } from "./error";
import { handleError } from "./handle-error.server";

function invokeHandleError({
  error,
  url = "http://localhost/auth/sso?token=secret-token",
  method = "POST",
  aborted = false,
}: {
  error: unknown;
  url?: string;
  method?: string;
  aborted?: boolean;
}) {
  const controller = new AbortController();
  if (aborted) {
    controller.abort();
  }
  const request = new Request(url, { method, signal: controller.signal });
  handleError(error, { request, context: {}, params: {} });
}

describe("handleError", () => {
  beforeEach(() => {
    mockLoggerError.mockReset();
  });

  it("wraps a plain Error in a ShelfError with request metadata and no query string", () => {
    invokeHandleError({ error: new Error("boom") });

    expect(mockLoggerError).toHaveBeenCalledTimes(1);
    const logged = mockLoggerError.mock.calls[0]?.[0] as ShelfError;

    expect(logged).toBeInstanceOf(ShelfError);
    expect(logged.traceId).toEqual(expect.any(String));
    expect(logged.traceId?.length).toBeGreaterThan(0);
    expect(logged.additionalData).toMatchObject({
      requestPath: "/auth/sso",
      requestMethod: "POST",
    });
    expect(JSON.stringify(logged.additionalData)).not.toContain("secret-token");
    expect(JSON.stringify(logged.additionalData)).not.toContain("token=");
  });

  it("preserves an existing ShelfError traceId and label", () => {
    const original = new ShelfError({
      cause: null,
      message: "Sign-in failed",
      label: "Auth",
      status: 500,
      traceId: "trace_original",
    });

    invokeHandleError({ error: original });

    const logged = mockLoggerError.mock.calls[0]?.[0] as ShelfError;
    expect(logged).toBeInstanceOf(ShelfError);
    expect(logged.traceId).toBe("trace_original");
    expect(logged.label).toBe("Auth");
    expect(logged.additionalData).toMatchObject({
      requestPath: "/auth/sso",
      requestMethod: "POST",
    });
  });

  it("skips logging when the request signal is already aborted", () => {
    invokeHandleError({
      error: new Error("client disconnected"),
      aborted: true,
    });

    expect(mockLoggerError).not.toHaveBeenCalled();
  });
});
