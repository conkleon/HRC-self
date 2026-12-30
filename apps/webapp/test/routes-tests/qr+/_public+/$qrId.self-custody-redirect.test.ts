// @vitest-environment node
/**
 * Public QR page (`/qr/:qrId`): where an anonymous scan goes when the
 * workspace has self-service custody turned on, and where a logged-in Base
 * member's scan goes when the workspace offers it.
 *
 * @see {@link file://./../../../../app/routes/qr+/_public+/$qrId.tsx}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const { mockGetQr, mockGate, mockRecord, state } = vi.hoisted(() => ({
  mockGetQr: vi.fn(),
  mockGate: vi.fn(),
  mockRecord: vi.fn(),
  state: {
    rcd: true,
    validRcdSession: true,
    roles: ["MANAGER"] as string[],
    organization: {
      id: "org-1",
      type: "TEAM" as "TEAM" | "PERSONAL",
      selfCustodyEnabled: false,
    },
  },
}));

// why: the QR lookup reads the database.
vi.mock("~/modules/qr/service.server", () => ({ getQr: mockGetQr }));

// why: reads the workspace's self-service switch from the database.
vi.mock("~/modules/self-custody/settings.server", () => ({
  getSelfCustodyGate: mockGate,
}));

// why: whether RCD sign-in is set up is deployment configuration.
vi.mock("~/modules/auth/rcd-return.server", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/modules/auth/rcd-return.server")
  >()),
  isRcdSignInAvailable: () => state.rcd,
}));

// why: checks the account in the database; expiry itself is covered there.
vi.mock("~/modules/auth/rcd-sso.server", () => ({
  validateRcdV2Session: () => Promise.resolve(state.validRcdSession),
}));

// why: recording writes to the database; covered by $qrId.records-scan.test.ts
vi.mock("~/modules/scan/service.server", () => ({
  recordScanNonFatal: mockRecord,
  updateScan: vi.fn(),
  updateScanGeolocation: vi.fn(),
}));

// why: the caller's workspaces are read from the database.
vi.mock("~/modules/organization/service.server", () => ({
  getUserOrganizations: vi.fn(async () => [
    { organization: state.organization, roles: state.roles },
  ]),
}));

// why: the workspace cookie is signed; its value is not under test.
vi.mock("~/modules/organization/context.server", () => ({
  setSelectedOrganizationIdCookie: vi.fn().mockResolvedValue("org=org-1"),
}));

// why: importing the route pulls in `db.server`, whose initialization would
// otherwise open a real PostgreSQL connection.
vi.mock("~/database/db.server", () => ({ db: { $connect: vi.fn() } }));

import { serializeUnlockCookie } from "~/modules/self-custody/unlock-cookie.server";
import { loader } from "~/routes/qr+/_public+/$qrId";

const gate = {
  id: "org-1",
  selfCustodyEnabled: true,
  selfCustodyPinUpdatedAt: new Date("2026-10-01"),
};
const RCD_DETOUR = "/auth/rcd?redirectTo=%2Fqr%2Fqr-1&pin=1";
const destroySession = vi.fn();

async function open({
  signedIn,
  search = "",
  cookie = "",
  provider,
}: {
  signedIn: boolean;
  search?: string;
  cookie?: string;
  provider?: "rcd";
}) {
  return (await loader({
    request: new Request(`http://localhost/qr/qr-1${search}`, {
      headers: { Cookie: cookie },
    }),
    params: { qrId: "qr-1" },
    context: {
      isAuthenticated: signedIn,
      getSession: () => ({ userId: "user-1", provider }),
      destroySession,
    },
  } as unknown as Parameters<typeof loader>[0])) as Response;
}

beforeEach(() => {
  vi.clearAllMocks();
  mockGetQr.mockResolvedValue({
    id: "qr-1",
    assetId: "asset-1",
    kitId: null,
    organizationId: "org-1",
  });
  mockGate.mockResolvedValue(gate);
  mockRecord.mockResolvedValue({ id: "scan-1" });
  state.rcd = true;
  state.validRcdSession = true;
  state.roles = ["MANAGER"];
  state.organization = {
    id: "org-1",
    type: "TEAM",
    selfCustodyEnabled: false,
  };
});

describe("anonymous scan with self-service custody", () => {
  it("signs the visitor in through RCD, recording the scan only on return", async () => {
    const response = await open({ signedIn: false });
    expect(response.headers.get("Location")).toBe(RCD_DETOUR);
    expect(mockGate).toHaveBeenCalledWith("org-1");
    expect(mockRecord).not.toHaveBeenCalled();

    await open({ signedIn: true });
    expect(mockRecord).toHaveBeenCalledTimes(1);
  });

  it("opens the PIN page when RCD sign-in is not set up", async () => {
    state.rcd = false;
    const response = await open({ signedIn: false });
    expect(response.headers.get("Location")).toBe("self-custody?scanId=scan-1");
  });

  it("never returns to RCD once the visitor chose the PIN", async () => {
    const response = await open({ signedIn: false, search: "?pin=1" });
    expect(response.headers.get("Location")).toBe("self-custody?scanId=scan-1");
    expect(mockRecord).toHaveBeenCalledTimes(1);
  });

  it("tells the PIN page that the RCD sign-in failed", async () => {
    const response = await open({
      signedIn: false,
      search: "?pin=1&rcdError=1",
    });
    expect(response.headers.get("Location")).toBe(
      "self-custody?scanId=scan-1&rcdError=1"
    );
  });

  it("skips RCD on a phone already unlocked with the PIN", async () => {
    const cookie = (await serializeUnlockCookie(gate)).split(";")[0];
    const response = await open({ signedIn: false, cookie });
    expect(response.headers.get("Location")).toBe("self-custody?scanId=scan-1");
  });

  it("treats an expired RCD session as signed out", async () => {
    state.validRcdSession = false;
    const response = await open({ signedIn: true, provider: "rcd" });
    expect(destroySession).toHaveBeenCalled();
    expect(response.headers.get("Location")).toBe(RCD_DETOUR);
  });

  it("keeps a live RCD session", async () => {
    const response = await open({ signedIn: true, provider: "rcd" });
    expect(destroySession).not.toHaveBeenCalled();
    expect(response.headers.get("Location")).toMatch(/^\/assets\/asset-1/);
  });

  it("keeps the not-logged-in page when self-service is off", async () => {
    mockGate.mockResolvedValue(null);
    const response = await open({ signedIn: false });
    expect(response.headers.get("Location")).toMatch(/^not-logged-in\?/);
  });

  it("keeps the not-logged-in page for an unclaimed QR", async () => {
    mockGetQr.mockResolvedValue({
      id: "qr-1",
      assetId: null,
      kitId: null,
      organizationId: null,
    });
    const response = await open({ signedIn: false });
    expect(response.headers.get("Location")).toMatch(/^not-logged-in\?/);
    expect(mockGate).not.toHaveBeenCalled();
  });

  it("does not change the flow for a logged-in user", async () => {
    const response = await open({ signedIn: true });
    expect(response.headers.get("Location")).toMatch(/^\/assets\/asset-1/);
    expect(mockGate).not.toHaveBeenCalled();
  });
});

describe("logged-in Base member scan", () => {
  const baseWithSelfCustody = () => {
    state.roles = ["BASE"];
    state.organization = {
      id: "org-1",
      type: "TEAM",
      selfCustodyEnabled: true,
    };
  };

  it("sends a Base member to /my-equipment with the scanned QR", async () => {
    baseWithSelfCustody();
    const response = await open({ signedIn: true });
    expect(response.headers.get("Location")).toBe(
      "/my-equipment?scan=qr-1&scanType=qr"
    );
    expect(response.headers.get("Set-Cookie")).toBe("org=org-1");
    expect(mockGate).not.toHaveBeenCalled();
  });

  it("keeps the workspace context for a scanned kit too", async () => {
    baseWithSelfCustody();
    mockGetQr.mockResolvedValue({
      id: "qr-1",
      assetId: null,
      kitId: "kit-1",
      organizationId: "org-1",
    });
    const response = await open({ signedIn: true });
    expect(response.headers.get("Location")).toBe(
      "/my-equipment?scan=qr-1&scanType=qr"
    );
  });

  it("keeps the asset page when self-service is off for the workspace", async () => {
    state.roles = ["BASE"];
    state.organization = {
      id: "org-1",
      type: "TEAM",
      selfCustodyEnabled: false,
    };
    const response = await open({ signedIn: true });
    expect(response.headers.get("Location")).toMatch(/^\/assets\/asset-1/);
  });

  it("keeps the asset page in a personal workspace", async () => {
    state.roles = ["BASE"];
    state.organization = {
      id: "org-1",
      type: "PERSONAL",
      selfCustodyEnabled: true,
    };
    const response = await open({ signedIn: true });
    expect(response.headers.get("Location")).toMatch(/^\/assets\/asset-1/);
  });

  it("keeps non-Base roles on the regular asset page", async () => {
    state.roles = ["MANAGER"];
    state.organization = {
      id: "org-1",
      type: "TEAM",
      selfCustodyEnabled: true,
    };
    const response = await open({ signedIn: true });
    expect(response.headers.get("Location")).toMatch(/^\/assets\/asset-1/);
  });
});

describe("signed-in visitor from outside the workspace", () => {
  beforeEach(() => {
    state.organization = {
      id: "org-other",
      type: "TEAM",
      selfCustodyEnabled: true,
    };
  });

  it("gets the PIN page when the workspace offers self-service", async () => {
    const response = await open({ signedIn: true });
    expect(response.headers.get("Location")).toBe("self-custody?scanId=scan-1");
  });

  it("gets the contact page when it does not", async () => {
    mockGate.mockResolvedValue(null);
    const response = await open({ signedIn: true });
    expect(response.headers.get("Location")).toMatch(/^contact-owner/);
  });
});
