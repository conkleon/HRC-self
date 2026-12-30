/**
 * Tests for the RCD V2 SSO handoff service: token verification, user
 * resolution/linking/creation, session issuance and validation.
 *
 * @see {@link file://./rcd-sso.server.ts}
 */
import { OrganizationRoles, OrganizationType, Roles } from "@prisma/client";
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type * as ShelfConfigModule from "~/config/shelf.config";
import type * as EnvModule from "~/utils/env";
import {
  createRcdV2Session,
  RCD_IDENTITY_PROVIDER,
  RCD_SESSION_TTL_SECONDS,
  RCD_V2_CLAIMS_SCHEMA,
  resetRcdV2TokenCache,
  resolveRcdV2User,
  setRcdLandingOrganization,
  syncRcdDepartmentWorkspaces,
  validateRcdV2Session,
  verifyRcdV2Token,
} from "./rcd-sso.server";

// @vitest-environment node

const VERIFY_URL = "http://rcd-v2.test/api/auth/sso/verify";
const VERIFY_SECRET = "test-sso-secret";

// why: the module reads these env values at import time; the shared test env
// does not define the opt-in RCD integration.
vi.mock("~/utils/env", async (importOriginal) => {
  const actual = await importOriginal<typeof EnvModule>();
  return {
    ...actual,
    RCD_V2_SSO_VERIFY_URL: "http://rcd-v2.test/api/auth/sso/verify",
    RCD_V2_SSO_SECRET: "test-sso-secret",
  };
});

const configState = vi.hoisted(() => ({ disablePersonalWorkspace: false }));

// why: RCD provisioning forces a personal workspace regardless of the flag;
// toggling it proves the override holds with the flag on.
vi.mock("~/config/shelf.config", async (importOriginal) => {
  const actual = await importOriginal<typeof ShelfConfigModule>();
  return {
    config: {
      ...actual.config,
      get disablePersonalWorkspace() {
        return configState.disablePersonalWorkspace;
      },
    },
  };
});

const dbMocks = vi.hoisted(() => {
  const externalIdentity = { findUnique: vi.fn(), create: vi.fn() };
  const user = {
    findMany: vi.fn(),
    findFirst: vi.fn(),
    findUnique: vi.fn(),
    create: vi.fn(),
    update: vi.fn(),
  };
  const userOrganization = {
    upsert: vi.fn(),
    findUnique: vi.fn(),
    createMany: vi.fn(),
  };
  const organization = {
    findUnique: vi.fn(),
    findMany: vi.fn(),
    create: vi.fn(),
  };
  const teamMember = { findFirst: vi.fn(), create: vi.fn() };
  const db = {
    externalIdentity,
    user,
    userOrganization,
    organization,
    teamMember,
  };
  return {
    db,
    externalIdentity,
    user,
    userOrganization,
    organization,
    teamMember,
  };
});

// why: exercise linking/creation logic without a real database; transactions
// run the callback against the same mocked client.
vi.mock("~/database/db.server", () => ({
  db: {
    ...dbMocks.db,
    $transaction: (callback: (tx: typeof dbMocks.db) => unknown) =>
      callback(dbMocks.db),
  },
}));

// why: createUser does not fire analytics from the RCD helper, but importing
// the user service module pulls in the PostHog wrapper.
vi.mock("~/integrations/posthog/client.server", () => ({
  captureServerEvent: vi.fn(),
}));

const CLAIMS_INPUT = {
  sub: "42",
  email: "Jane.Doe@Example.COM",
  eame: "12345/01/26",
  forename: "Jane",
  surname: "Doe",
  name: "Jane Doe",
  rank: "Γ",
  isAdmin: true,
  departments: [{ id: "1", name: "Athens", role: "missionAdmin" }],
  specializations: [{ id: 3, name: "Samaritan" }],
};

function claims(overrides: Record<string, unknown> = {}) {
  return RCD_V2_CLAIMS_SCHEMA.parse({ ...CLAIMS_INPUT, ...overrides });
}

function mockFetchResponse({
  ok = true,
  status = 200,
  body,
}: {
  ok?: boolean;
  status?: number;
  body: unknown;
}) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok,
    status,
    json: () => Promise.resolve(body),
  } as unknown as Response);
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.unstubAllGlobals();
  resetRcdV2TokenCache();
  configState.disablePersonalWorkspace = false;
  dbMocks.externalIdentity.findUnique.mockResolvedValue(null);
  dbMocks.externalIdentity.create.mockResolvedValue({});
  dbMocks.user.findMany.mockResolvedValue([]);
  dbMocks.user.findFirst.mockResolvedValue(null);
  dbMocks.user.update.mockResolvedValue({});
  dbMocks.userOrganization.upsert.mockResolvedValue({});
  dbMocks.userOrganization.findUnique.mockResolvedValue(null);
  dbMocks.userOrganization.createMany.mockResolvedValue({ count: 0 });
  dbMocks.organization.findMany.mockResolvedValue([]);
  dbMocks.organization.findUnique.mockResolvedValue(null);
  dbMocks.organization.create.mockResolvedValue({ id: "org-athens" });
  dbMocks.teamMember.findFirst.mockResolvedValue(null);
  dbMocks.teamMember.create.mockResolvedValue({ id: "team-member-1" });
});

describe("verifyRcdV2Token", () => {
  it("posts token and target with the SSO secret and returns verified claims", async () => {
    const fetchMock = mockFetchResponse({
      body: {
        valid: true,
        claims: {
          ...CLAIMS_INPUT,
          sub: " 42 ",
        },
      },
    });

    const verified = await verifyRcdV2Token("one-time-token");

    expect(verified.sub).toBe("42");
    expect(verified.email).toBe("Jane.Doe@Example.COM");

    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe(VERIFY_URL);
    expect(init.method).toBe("POST");
    expect(init.headers).toEqual({
      "Content-Type": "application/json",
      "X-SSO-Secret": VERIFY_SECRET,
    });
    expect(JSON.parse(String(init.body))).toEqual({
      token: "one-time-token",
      target: "assets",
    });
    expect(init.signal).toBeInstanceOf(AbortSignal);
  });

  it("rejects a non-2xx verify response with a 401 that does not capture or echo the token", async () => {
    mockFetchResponse({
      ok: false,
      status: 401,
      body: { valid: false, error: "SSO token already used" },
    });

    const error = await verifyRcdV2Token("secret-one-time-token").catch(
      (cause: unknown) => cause
    );

    expect(error).toMatchObject({
      status: 401,
      shouldBeCaptured: false,
      cause: null,
    });
    expect(JSON.stringify(error)).not.toContain("secret-one-time-token");
  });

  it("rejects a 200 response whose payload is not a valid verify response", async () => {
    mockFetchResponse({
      body: { valid: false, error: "Invalid SSO token" },
    });

    await expect(verifyRcdV2Token("token")).rejects.toMatchObject({
      status: 401,
      shouldBeCaptured: false,
    });

    mockFetchResponse({
      body: { valid: true, claims: { email: "jane@example.com" } },
    });

    await expect(verifyRcdV2Token("token")).rejects.toMatchObject({
      status: 401,
    });
  });

  it("captures transport failures as a 503", async () => {
    const fetchMock = vi
      .fn()
      .mockRejectedValue(new Error("connect ECONNREFUSED"));
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyRcdV2Token("token")).rejects.toMatchObject({
      status: 503,
      shouldBeCaptured: true,
    });
  });

  it("serves a repeated verification of the same token from the short-lived cache", async () => {
    const fetchMock = mockFetchResponse({
      body: { valid: true, claims: CLAIMS_INPUT },
    });

    const first = await verifyRcdV2Token("replayed-token");
    const second = await verifyRcdV2Token("replayed-token");

    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(second).toEqual(first);
  });

  it("coalesces concurrent verifications of the same token into one fetch", async () => {
    let resolveResponse!: (response: Response) => void;
    const fetchMock = vi.fn(
      () =>
        new Promise<Response>((resolve) => {
          resolveResponse = resolve;
        })
    );
    vi.stubGlobal("fetch", fetchMock);

    const first = verifyRcdV2Token("concurrent-token");
    const second = verifyRcdV2Token("concurrent-token");

    resolveResponse({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ valid: true, claims: CLAIMS_INPUT }),
    } as unknown as Response);

    const [firstClaims, secondClaims] = await Promise.all([first, second]);
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(secondClaims).toEqual(firstClaims);
  });

  it("does not cache failures so a retry fetches the token again", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce({
        ok: false,
        status: 401,
        json: () => Promise.resolve({ valid: false }),
      } as unknown as Response)
      .mockResolvedValueOnce({
        ok: true,
        status: 200,
        json: () => Promise.resolve({ valid: true, claims: CLAIMS_INPUT }),
      } as unknown as Response);
    vi.stubGlobal("fetch", fetchMock);

    await expect(verifyRcdV2Token("retry-token")).rejects.toMatchObject({
      status: 401,
    });

    const verified = await verifyRcdV2Token("retry-token");
    expect(verified.sub).toBe("42");
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("keeps different tokens in separate cache entries", async () => {
    const fetchMock = mockFetchResponse({
      body: { valid: true, claims: CLAIMS_INPUT },
    });

    await verifyRcdV2Token("token-a");
    await verifyRcdV2Token("token-b");
    await verifyRcdV2Token("token-a");

    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("refetches the same token after the replay cache TTL expires", async () => {
    // why: lru-cache captures the global performance object at module load and
    // reads performance.now() for TTLs; fake timers replace the global but not
    // that captured reference, so the clock is driven via the object's method.
    const cachePerformance = performance;
    let now = cachePerformance.now();
    const nowSpy = vi
      .spyOn(cachePerformance, "now")
      .mockImplementation(() => now);
    try {
      const fetchMock = mockFetchResponse({
        body: { valid: true, claims: CLAIMS_INPUT },
      });

      await verifyRcdV2Token("ttl-token");
      await verifyRcdV2Token("ttl-token");
      expect(fetchMock).toHaveBeenCalledTimes(1);

      // why: lru-cache debounces performance.now() for 1ms; let that reset
      // timer fire before advancing the mocked clock.
      await new Promise((resolve) => setTimeout(resolve, 5));

      now += 120_001;

      await verifyRcdV2Token("ttl-token");
      expect(fetchMock).toHaveBeenCalledTimes(2);
    } finally {
      nowSpy.mockRestore();
    }
  });

  it("caches only the verified claims, never the raw token or response envelope", async () => {
    mockFetchResponse({
      body: {
        valid: true,
        claims: CLAIMS_INPUT,
        token: "raw-secret-token",
      },
    });

    const first = await verifyRcdV2Token("raw-secret-token");
    const second = await verifyRcdV2Token("raw-secret-token");

    expect(second).toEqual(first);
    expect(second).not.toHaveProperty("valid");
    expect(second).not.toHaveProperty("token");
    expect(JSON.stringify(second)).not.toContain("raw-secret-token");
  });
});

describe("resolveRcdV2User", () => {
  it("returns the linked user for an existing external identity", async () => {
    dbMocks.externalIdentity.findUnique.mockResolvedValue({
      id: "identity-1",
      provider: RCD_IDENTITY_PROVIDER,
      subject: "42",
      userId: "user-1",
      user: { id: "user-1", email: "jane@example.com", deletedAt: null },
    });

    const user = await resolveRcdV2User({ claims: claims() });

    expect(user).toEqual({ id: "user-1", email: "jane@example.com" });
    expect(dbMocks.externalIdentity.findUnique).toHaveBeenCalledWith({
      where: {
        provider_subject: { provider: RCD_IDENTITY_PROVIDER, subject: "42" },
      },
      include: {
        user: { select: { id: true, email: true, deletedAt: true } },
      },
    });
    expect(dbMocks.user.findMany).not.toHaveBeenCalled();
    expect(dbMocks.externalIdentity.create).not.toHaveBeenCalled();
  });

  it("refuses a linked soft-deleted user without re-creating them", async () => {
    dbMocks.externalIdentity.findUnique.mockResolvedValue({
      id: "identity-1",
      provider: RCD_IDENTITY_PROVIDER,
      subject: "42",
      userId: "user-1",
      user: {
        id: "user-1",
        email: "jane@example.com",
        deletedAt: new Date("2026-01-01T00:00:00Z"),
      },
    });

    await expect(resolveRcdV2User({ claims: claims() })).rejects.toMatchObject({
      status: 403,
    });
    expect(dbMocks.user.findMany).not.toHaveBeenCalled();
    expect(dbMocks.user.create).not.toHaveBeenCalled();
    expect(dbMocks.externalIdentity.create).not.toHaveBeenCalled();
  });

  it("links an existing user matched by case-insensitive email without flipping sso or roles", async () => {
    dbMocks.user.findMany.mockResolvedValue([
      { id: "user-1", email: "Jane.Doe@example.com" },
    ]);

    const user = await resolveRcdV2User({ claims: claims() });

    expect(user).toEqual({ id: "user-1", email: "Jane.Doe@example.com" });
    expect(dbMocks.user.findMany).toHaveBeenCalledWith({
      where: {
        email: { in: ["jane.doe@example.com"], mode: "insensitive" },
        deletedAt: null,
      },
      select: { id: true, email: true },
      take: 2,
    });
    expect(dbMocks.externalIdentity.create).toHaveBeenCalledWith({
      data: {
        provider: RCD_IDENTITY_PROVIDER,
        subject: "42",
        userId: "user-1",
      },
    });
    expect(dbMocks.user.update).not.toHaveBeenCalled();
    expect(dbMocks.user.create).not.toHaveBeenCalled();
    expect(dbMocks.userOrganization.upsert).not.toHaveBeenCalled();
  });

  it("returns the winning user when linking races on the identity unique key", async () => {
    const p2002 = new PrismaClientKnownRequestError(
      "Unique constraint failed",
      {
        code: "P2002",
        clientVersion: "test",
        meta: { target: ["provider", "subject"] },
      }
    );
    dbMocks.externalIdentity.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({
        id: "identity-winner",
        provider: RCD_IDENTITY_PROVIDER,
        subject: "42",
        userId: "winner",
        user: { id: "winner", email: "winner@example.com", deletedAt: null },
      });
    dbMocks.user.findMany.mockResolvedValue([
      { id: "loser", email: "jane.doe@example.com" },
    ]);
    dbMocks.externalIdentity.create.mockRejectedValue(p2002);

    const user = await resolveRcdV2User({ claims: claims() });

    expect(user).toEqual({ id: "winner", email: "winner@example.com" });
  });

  it("refuses ambiguous email matches with 409", async () => {
    dbMocks.user.findMany.mockResolvedValue([
      { id: "user-1", email: "jane.doe@example.com" },
      { id: "user-2", email: "Jane.Doe@example.com" },
    ]);

    await expect(resolveRcdV2User({ claims: claims() })).rejects.toMatchObject({
      status: 409,
    });
    expect(dbMocks.externalIdentity.create).not.toHaveBeenCalled();
  });

  it("refuses when only a soft-deleted account matches the email", async () => {
    dbMocks.user.findMany.mockResolvedValue([]);
    dbMocks.user.findFirst.mockResolvedValue({ id: "deleted-user" });

    await expect(resolveRcdV2User({ claims: claims() })).rejects.toMatchObject({
      status: 403,
    });
    expect(dbMocks.externalIdentity.create).not.toHaveBeenCalled();
    expect(dbMocks.user.create).not.toHaveBeenCalled();
  });

  it("auto-creates a user with sso=false, onboarded=true, a personal workspace and the identity, ignoring RCD roles", async () => {
    dbMocks.user.create.mockImplementation(
      ({ data }: { data: { id: string; email: string } }) =>
        Promise.resolve({
          id: data.id,
          email: data.email,
          organizations: [{ id: "personal-org-id" }],
        })
    );
    const formatPrefs = {
      dateFormat: "DD_MM_YYYY",
      timeFormat: "H24",
      weekStart: "MONDAY",
      timeZone: "Europe/Athens",
    } as const;

    const user = await resolveRcdV2User({ claims: claims(), formatPrefs });

    const createCall = dbMocks.user.create.mock.calls[0]?.[0] as {
      data: Record<string, unknown> & {
        organizations: { create: Array<Record<string, unknown>> };
      };
    };
    const createdId = createCall.data.id;
    expect(createdId).toEqual(expect.any(String));

    expect(user).toEqual({
      id: createdId,
      email: "jane.doe@example.com",
    });
    expect(createCall.data).toMatchObject({
      id: createdId,
      email: "jane.doe@example.com",
      firstName: "Jane",
      lastName: "Doe",
      displayName: "Jane Doe",
      sso: false,
      onboarded: true,
      ...formatPrefs,
      roles: { connect: { name: Roles.USER } },
    });

    expect(createCall.data.organizations.create).toHaveLength(1);
    expect(createCall.data.organizations.create[0]).toMatchObject({
      name: "Personal",
      members: {
        create: {
          name: "Jane Doe (Owner)",
          user: { connect: { id: createdId } },
        },
      },
    });

    expect(dbMocks.userOrganization.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          userId: createdId,
          organizationId: "personal-org-id",
          roles: [OrganizationRoles.OWNER],
        },
      })
    );
    expect(dbMocks.externalIdentity.create).toHaveBeenCalledWith({
      data: {
        provider: RCD_IDENTITY_PROVIDER,
        subject: "42",
        userId: createdId,
      },
    });

    // RCD departments, specializations, rank and isAdmin are ignored.
    const serialized = JSON.stringify(createCall.data);
    expect(serialized).not.toContain("missionAdmin");
    expect(serialized).not.toContain("Samaritan");
    expect(serialized).not.toContain('"isAdmin"');
  });

  it("still creates a personal workspace with DISABLE_PERSONAL_WORKSPACE on because RCD forces it", async () => {
    configState.disablePersonalWorkspace = true;
    dbMocks.user.create.mockImplementation(
      ({ data }: { data: { id: string; email: string } }) =>
        Promise.resolve({
          id: data.id,
          email: data.email,
          organizations: [{ id: "personal-org-id" }],
        })
    );

    await resolveRcdV2User({ claims: claims() });

    const createCall = dbMocks.user.create.mock.calls[0]?.[0] as {
      data: Record<string, unknown> & {
        id: string;
        organizations: { create: Array<Record<string, unknown>> };
      };
    };
    expect(createCall.data.organizations.create).toHaveLength(1);
    expect(createCall.data.organizations.create[0]).toMatchObject({
      name: "Personal",
    });
    expect(dbMocks.userOrganization.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          userId: createCall.data.id,
          organizationId: "personal-org-id",
          roles: [OrganizationRoles.OWNER],
        },
      })
    );
  });

  it("falls back to splitting the name claim when forename/surname are absent", async () => {
    dbMocks.user.create.mockResolvedValue({
      id: "generated-user-id",
      email: "nikos@example.com",
      organizations: [{ id: "personal-org-id" }],
    });

    await resolveRcdV2User({
      claims: claims({
        sub: "43",
        email: "nikos@example.com",
        forename: undefined,
        surname: undefined,
        name: "Nikos Papadopoulos",
      }),
    });

    const createCall = dbMocks.user.create.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(createCall.data).toMatchObject({
      firstName: "Nikos",
      lastName: "Papadopoulos",
      displayName: "Nikos Papadopoulos",
    });
  });
});

describe("syncRcdDepartmentWorkspaces", () => {
  function uniqueViolation() {
    return new PrismaClientKnownRequestError("Unique constraint failed", {
      code: "P2002",
      clientVersion: "test",
      meta: { target: ["externalDepartmentId"] },
    });
  }

  it("creates a missing department workspace as a TEAM org keyed by externalDepartmentId", async () => {
    const result = await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims(),
    });

    const createCall = dbMocks.organization.create.mock.calls[0]?.[0] as {
      data: Record<string, unknown>;
    };
    expect(createCall.data).toMatchObject({
      name: "Athens",
      type: OrganizationType.TEAM,
      externalDepartmentId: "1",
      owner: { connect: { id: "user-1" } },
    });
    expect(result.organizations).toEqual([
      {
        id: "org-athens",
        departmentId: "1",
        name: "Athens",
        role: "missionAdmin",
        organizationRole: OrganizationRoles.ADMIN,
      },
    ]);
    expect(result.landingOrganizationId).toBe("org-athens");
  });

  it("reuses an existing workspace found by externalDepartmentId", async () => {
    dbMocks.organization.findUnique.mockResolvedValue({ id: "org-existing" });

    const result = await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims(),
    });

    expect(dbMocks.organization.findUnique).toHaveBeenCalledWith({
      where: { externalDepartmentId: "1" },
      select: { id: true },
    });
    expect(dbMocks.organization.create).not.toHaveBeenCalled();
    expect(result.landingOrganizationId).toBe("org-existing");
    expect(dbMocks.userOrganization.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_organizationId: {
            userId: "user-1",
            organizationId: "org-existing",
          },
        },
      })
    );
  });

  it("maps missionAdmin to OrganizationRoles.ADMIN", async () => {
    await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims({
        departments: [{ id: "1", name: "Athens", role: "missionAdmin" }],
      }),
    });

    expect(dbMocks.userOrganization.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          userId: "user-1",
          organizationId: "org-athens",
          roles: [OrganizationRoles.ADMIN],
        },
        update: { roles: [OrganizationRoles.ADMIN] },
      })
    );
  });

  it("maps volunteer to OrganizationRoles.BASE", async () => {
    await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims({
        departments: [{ id: "1", name: "Athens", role: "volunteer" }],
      }),
    });

    expect(dbMocks.userOrganization.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        create: {
          userId: "user-1",
          organizationId: "org-athens",
          roles: [OrganizationRoles.BASE],
        },
        update: { roles: [OrganizationRoles.BASE] },
      })
    );
  });

  it("preserves an existing OWNER role instead of downgrading it", async () => {
    dbMocks.organization.findUnique.mockResolvedValue({ id: "org-athens" });
    dbMocks.userOrganization.findUnique.mockResolvedValue({
      roles: [OrganizationRoles.OWNER],
    });

    await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims({
        departments: [{ id: "1", name: "Athens", role: "volunteer" }],
      }),
    });

    expect(dbMocks.userOrganization.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        update: { roles: [OrganizationRoles.OWNER] },
      })
    );
  });

  it("joins all departments' workspaces and lands in the first department", async () => {
    dbMocks.organization.create
      .mockResolvedValueOnce({ id: "org-athens" })
      .mockResolvedValueOnce({ id: "org-thessaloniki" });

    const result = await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims({
        departments: [
          { id: "1", name: "Athens", role: "missionAdmin" },
          { id: "2", name: "Thessaloniki", role: "volunteer" },
        ],
      }),
    });

    expect(result.organizations.map((org) => org.id)).toEqual([
      "org-athens",
      "org-thessaloniki",
    ]);
    expect(result.landingOrganizationId).toBe("org-athens");
    expect(dbMocks.userOrganization.upsert).toHaveBeenCalledTimes(2);
    expect(dbMocks.userOrganization.upsert).toHaveBeenNthCalledWith(
      1,
      expect.objectContaining({
        create: expect.objectContaining({
          organizationId: "org-athens",
          roles: [OrganizationRoles.ADMIN],
        }),
      })
    );
    expect(dbMocks.userOrganization.upsert).toHaveBeenNthCalledWith(
      2,
      expect.objectContaining({
        create: expect.objectContaining({
          organizationId: "org-thessaloniki",
          roles: [OrganizationRoles.BASE],
        }),
      })
    );
  });

  it("returns no workspaces and no landing org when departments are missing or empty", async () => {
    const withoutDepartments = await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims({ departments: undefined }),
    });
    const emptyDepartments = await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims({ departments: [] }),
    });

    expect(withoutDepartments).toEqual({
      organizations: [],
      landingOrganizationId: null,
    });
    expect(emptyDepartments).toEqual({
      organizations: [],
      landingOrganizationId: null,
    });
    expect(dbMocks.organization.findUnique).not.toHaveBeenCalled();
    expect(dbMocks.organization.create).not.toHaveBeenCalled();
    expect(dbMocks.userOrganization.upsert).not.toHaveBeenCalled();
  });

  it("re-fetches the winning workspace when creation races on one department (P2002)", async () => {
    dbMocks.organization.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ id: "org-winner" });
    dbMocks.organization.create.mockRejectedValue(uniqueViolation());

    const result = await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims(),
    });

    expect(result.organizations.map((org) => org.id)).toEqual(["org-winner"]);
    expect(result.landingOrganizationId).toBe("org-winner");
    expect(dbMocks.organization.findUnique).toHaveBeenCalledTimes(2);
    expect(dbMocks.userOrganization.upsert).toHaveBeenCalledWith(
      expect.objectContaining({
        where: {
          userId_organizationId: {
            userId: "user-1",
            organizationId: "org-winner",
          },
        },
      })
    );
  });

  it("ensures a live TeamMember exists in each department workspace", async () => {
    await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims(),
    });

    expect(dbMocks.teamMember.findFirst).toHaveBeenCalledWith({
      where: {
        userId: "user-1",
        organizationId: "org-athens",
        deletedAt: null,
      },
      select: { id: true },
    });
    expect(dbMocks.teamMember.create).toHaveBeenCalledWith({
      data: {
        name: "Jane Doe",
        organizationId: "org-athens",
        userId: "user-1",
      },
      select: { id: true },
    });
  });

  it("accepts a numeric department id, normalizes it to a string and keys the workspace by it", async () => {
    const parsed = RCD_V2_CLAIMS_SCHEMA.parse({
      ...CLAIMS_INPUT,
      departments: [{ id: 2, name: "ΠΑΤΡΑ", role: "missionAdmin" }],
    });
    expect(parsed.departments).toEqual([
      { id: "2", name: "ΠΑΤΡΑ", role: "missionAdmin" },
    ]);

    const result = await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: parsed,
    });

    expect(dbMocks.organization.findUnique).toHaveBeenCalledWith({
      where: { externalDepartmentId: "2" },
      select: { id: true },
    });
    expect(dbMocks.organization.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({
          name: "ΠΑΤΡΑ",
          externalDepartmentId: "2",
        }),
      })
    );
    expect(result.organizations[0]).toMatchObject({
      departmentId: "2",
      name: "ΠΑΤΡΑ",
      role: "missionAdmin",
    });
  });

  it("rejects blank department ids", () => {
    expect(() =>
      RCD_V2_CLAIMS_SCHEMA.parse({
        sub: "42",
        email: "jane@example.com",
        departments: [{ id: "   ", name: "Athens", role: "missionAdmin" }],
      })
    ).toThrow();
  });

  it("validates department entries with Zod and defaults missing departments to an empty list", () => {
    expect(() =>
      RCD_V2_CLAIMS_SCHEMA.parse({
        sub: "42",
        email: "jane@example.com",
        departments: [{ id: "1", name: "Athens", role: "invalid" }],
      })
    ).toThrow();

    const parsed = RCD_V2_CLAIMS_SCHEMA.parse({
      sub: "42",
      email: "jane@example.com",
    });
    expect(parsed.departments).toEqual([]);
  });
});

describe("workspaces opened to a department", () => {
  const sync = (role: "missionAdmin" | "volunteer") =>
    syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims({ departments: [{ id: "2", name: "Patra", role }] }),
    });

  it.each(["volunteer", "missionAdmin"] as const)(
    "adds a %s as Base, never touching a membership they already have",
    async (role) => {
      dbMocks.organization.findMany.mockResolvedValue([
        { id: "org-samarites" },
        { id: "org-divers" },
      ]);

      const result = await sync(role);

      expect(dbMocks.organization.findMany).toHaveBeenCalledWith({
        where: {
          type: OrganizationType.TEAM,
          rcdMemberDepartmentIds: { hasSome: ["2"] },
          id: { notIn: ["org-athens"] },
        },
        select: { id: true },
      });
      // skipDuplicates leaves existing rows, and so their roles, as they are,
      // and makes two sign-ins at the same moment harmless.
      expect(dbMocks.userOrganization.createMany).toHaveBeenCalledWith({
        data: [
          {
            userId: "user-1",
            organizationId: "org-samarites",
            roles: [OrganizationRoles.BASE],
          },
          {
            userId: "user-1",
            organizationId: "org-divers",
            roles: [OrganizationRoles.BASE],
          },
        ],
        skipDuplicates: true,
      });
      // The only role ever rewritten is the department workspace's own.
      expect(dbMocks.userOrganization.upsert).toHaveBeenCalledTimes(1);
      expect(result.landingOrganizationId).toBe("org-athens");
      expect(result.organizations).toHaveLength(1);
    }
  );

  it("gives the person a team member in each, so they can hold items", async () => {
    dbMocks.organization.findMany.mockResolvedValue([{ id: "org-divers" }]);
    await sync("volunteer");
    expect(dbMocks.teamMember.create).toHaveBeenCalledWith(
      expect.objectContaining({
        data: expect.objectContaining({ organizationId: "org-divers" }),
      })
    );
  });

  it("writes nothing when no workspace is opened to the department", async () => {
    await sync("volunteer");
    expect(dbMocks.userOrganization.createMany).not.toHaveBeenCalled();
  });

  it("looks nothing up for someone without a department", async () => {
    await syncRcdDepartmentWorkspaces({
      userId: "user-1",
      claims: claims({ departments: [] }),
    });
    expect(dbMocks.organization.findMany).not.toHaveBeenCalled();
  });
});

describe("setRcdLandingOrganization", () => {
  it("stores the department workspace as the user's last selected organization", async () => {
    await setRcdLandingOrganization("user-1", "org-athens");

    expect(dbMocks.user.update).toHaveBeenCalledWith({
      where: { id: "user-1" },
      data: { lastSelectedOrganizationId: "org-athens" },
    });
  });
});

describe("RCD session", () => {
  it("creates an rcd session expiring after the session TTL", () => {
    const before = Math.floor(Date.now() / 1000);
    const session = createRcdV2Session({
      id: "user-1",
      email: "jane@example.com",
    });
    const after = Math.floor(Date.now() / 1000);

    expect(session).toEqual({
      provider: "rcd",
      userId: "user-1",
      email: "jane@example.com",
      expiresAt: expect.any(Number),
    });
    expect(session.expiresAt).toBeGreaterThanOrEqual(
      before + RCD_SESSION_TTL_SECONDS
    );
    expect(session.expiresAt).toBeLessThanOrEqual(
      after + RCD_SESSION_TTL_SECONDS
    );
  });

  it("validates a future, non-deleted user session against the database", async () => {
    dbMocks.user.findFirst.mockResolvedValue({ id: "user-1" });
    const session = {
      provider: "rcd" as const,
      userId: "user-1",
      email: "jane@example.com",
      expiresAt: Math.floor(Date.now() / 1000) + 600,
    };

    await expect(validateRcdV2Session(session)).resolves.toBe(true);
    expect(dbMocks.user.findFirst).toHaveBeenCalledWith({
      where: { id: "user-1", deletedAt: null },
      select: { id: true },
    });
  });

  it("rejects an expired session without querying the database", async () => {
    const expired = {
      provider: "rcd" as const,
      userId: "user-1",
      email: "jane@example.com",
      expiresAt: Math.floor(Date.now() / 1000) - 1,
    };

    await expect(validateRcdV2Session(expired)).resolves.toBe(false);
    expect(dbMocks.user.findFirst).not.toHaveBeenCalled();
  });

  it("rejects a missing or deleted user session", async () => {
    dbMocks.user.findFirst.mockResolvedValue(null);
    const session = {
      provider: "rcd" as const,
      userId: "missing",
      email: "jane@example.com",
      expiresAt: Math.floor(Date.now() / 1000) + 600,
    };

    await expect(validateRcdV2Session(session)).resolves.toBe(false);
  });
});
