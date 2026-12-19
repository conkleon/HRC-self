// @vitest-environment node
/**
 * Tests for the RCD V2 mobile session bridge: resolving/creating the Supabase
 * auth user, linking it to the Shelf user, minting a magic-link session and
 * handing it to the one-time auth code.
 *
 * @see {@link file://./rcd-mobile-session.server.ts}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const supabaseMocks = vi.hoisted(() => ({
  getUserById: vi.fn(),
  createUser: vi.fn(),
  generateLink: vi.fn(),
  verifyOtp: vi.fn(),
}));

vi.mock("~/integrations/supabase/client", () => ({
  getSupabaseAdmin: () => ({
    auth: {
      admin: {
        getUserById: supabaseMocks.getUserById,
        createUser: supabaseMocks.createUser,
        generateLink: supabaseMocks.generateLink,
      },
      verifyOtp: supabaseMocks.verifyOtp,
    },
  }),
}));

const dbMocks = vi.hoisted(() => ({
  $queryRaw: vi.fn(),
}));

vi.mock("~/database/db.server", () => ({ db: dbMocks }));

const identityMocks = vi.hoisted(() => ({
  findAuthUserIdForShelfUser: vi.fn(),
  linkAuthUserToShelfUser: vi.fn(),
}));

vi.mock("./shelf-auth-identity.server", () => identityMocks);

const mobileSsoMocks = vi.hoisted(() => ({
  createMobileAuthCode: vi.fn(),
}));

vi.mock("./mobile-sso.server", () => mobileSsoMocks);

const { createRcdMobileAuthCode } = await import("./rcd-mobile-session.server");

const USER = { id: "shelf-user-1", email: "jane@example.com" };
const CHALLENGE = "a".repeat(43);
const HASHED_TOKEN = "hashed-magic-token";

function authUser(overrides: Record<string, unknown> = {}) {
  return {
    id: "auth-user-1",
    email: USER.email,
    is_sso_user: false,
    ...overrides,
  };
}

beforeEach(() => {
  vi.resetAllMocks();

  identityMocks.findAuthUserIdForShelfUser.mockResolvedValue(null);
  identityMocks.linkAuthUserToShelfUser.mockResolvedValue(undefined);

  supabaseMocks.getUserById.mockResolvedValue({
    data: { user: null },
    error: { status: 404 },
  });
  supabaseMocks.createUser.mockResolvedValue({
    data: { user: authUser({ id: "new-auth-user" }) },
    error: null,
  });
  supabaseMocks.generateLink.mockResolvedValue({
    data: { properties: { hashed_token: HASHED_TOKEN } },
    error: null,
  });
  supabaseMocks.verifyOtp.mockResolvedValue({
    data: {
      user: { id: "new-auth-user" },
      session: {
        user: { id: "new-auth-user" },
        refresh_token: "refresh-token-1",
      },
    },
    error: null,
  });

  dbMocks.$queryRaw.mockResolvedValue([]);
  mobileSsoMocks.createMobileAuthCode.mockResolvedValue("plain-code");
});

describe("createRcdMobileAuthCode", () => {
  it("reuses an existing shelf_auth link and mints a code for the bridged session", async () => {
    identityMocks.findAuthUserIdForShelfUser.mockResolvedValue("linked-auth");
    supabaseMocks.getUserById.mockResolvedValue({
      data: { user: authUser({ id: "linked-auth" }) },
      error: null,
    });
    supabaseMocks.verifyOtp.mockResolvedValue({
      data: {
        user: { id: "linked-auth" },
        session: {
          user: { id: "linked-auth" },
          refresh_token: "refresh-token-2",
        },
      },
      error: null,
    });

    const code = await createRcdMobileAuthCode({
      user: USER,
      codeChallenge: CHALLENGE,
    });

    expect(code).toBe("plain-code");
    expect(identityMocks.findAuthUserIdForShelfUser).toHaveBeenCalledWith(
      USER.id
    );
    expect(supabaseMocks.getUserById).toHaveBeenCalledWith("linked-auth");
    expect(supabaseMocks.createUser).not.toHaveBeenCalled();
    expect(dbMocks.$queryRaw).not.toHaveBeenCalled();
    expect(supabaseMocks.generateLink).toHaveBeenCalledWith({
      type: "magiclink",
      email: USER.email,
    });
    expect(supabaseMocks.verifyOtp).toHaveBeenCalledWith({
      token_hash: HASHED_TOKEN,
      type: "magiclink",
    });
    expect(mobileSsoMocks.createMobileAuthCode).toHaveBeenCalledWith({
      userId: USER.id,
      refreshToken: "refresh-token-2",
      codeChallenge: CHALLENGE,
    });
  });

  it("uses the auth user that already shares the Shelf user's id without creating or linking", async () => {
    supabaseMocks.getUserById.mockResolvedValue({
      data: { user: authUser({ id: USER.id }) },
      error: null,
    });
    supabaseMocks.verifyOtp.mockResolvedValue({
      data: {
        user: { id: USER.id },
        session: { user: { id: USER.id }, refresh_token: "refresh-own" },
      },
      error: null,
    });

    await createRcdMobileAuthCode({
      user: USER,
      codeChallenge: CHALLENGE,
    });

    expect(supabaseMocks.getUserById).toHaveBeenCalledWith(USER.id);
    expect(supabaseMocks.createUser).not.toHaveBeenCalled();
    expect(identityMocks.linkAuthUserToShelfUser).not.toHaveBeenCalled();
    expect(dbMocks.$queryRaw).not.toHaveBeenCalled();
    expect(mobileSsoMocks.createMobileAuthCode).toHaveBeenCalledWith({
      userId: USER.id,
      refreshToken: "refresh-own",
      codeChallenge: CHALLENGE,
    });
  });

  it("refuses with 409 when another auth user already holds the email", async () => {
    dbMocks.$queryRaw.mockResolvedValue([{ id: "other-auth-user" }]);

    await expect(
      createRcdMobileAuthCode({ user: USER, codeChallenge: CHALLENGE })
    ).rejects.toMatchObject({
      status: 409,
      title: "Account needs attention",
      shouldBeCaptured: false,
    });

    expect(supabaseMocks.createUser).not.toHaveBeenCalled();
    expect(identityMocks.linkAuthUserToShelfUser).not.toHaveBeenCalled();
    expect(supabaseMocks.generateLink).not.toHaveBeenCalled();
    expect(mobileSsoMocks.createMobileAuthCode).not.toHaveBeenCalled();
  });

  it("creates a confirmed auth user with a discarded random password and links it to the Shelf user", async () => {
    await createRcdMobileAuthCode({ user: USER, codeChallenge: CHALLENGE });

    expect(dbMocks.$queryRaw).toHaveBeenCalledTimes(1);
    expect(supabaseMocks.createUser).toHaveBeenCalledTimes(1);
    const createArgs = supabaseMocks.createUser.mock.calls[0]?.[0] as {
      email: string;
      email_confirm: boolean;
      password: string;
      user_metadata: Record<string, string>;
    };
    expect(createArgs.email).toBe(USER.email);
    expect(createArgs.email_confirm).toBe(true);
    expect(createArgs.user_metadata).toEqual({ shelf_user_id: USER.id });
    expect(createArgs.password).toMatch(/^[A-Za-z0-9_-]{43}$/);

    expect(identityMocks.linkAuthUserToShelfUser).toHaveBeenCalledWith(
      "new-auth-user",
      USER.id
    );
    expect(mobileSsoMocks.createMobileAuthCode).toHaveBeenCalledWith({
      userId: USER.id,
      refreshToken: "refresh-token-1",
      codeChallenge: CHALLENGE,
    });
  });

  it("refuses an auth user that is an SSO user without minting a session", async () => {
    identityMocks.findAuthUserIdForShelfUser.mockResolvedValue("sso-auth");
    supabaseMocks.getUserById.mockResolvedValue({
      data: { user: authUser({ id: "sso-auth", is_sso_user: true }) },
      error: null,
    });

    await expect(
      createRcdMobileAuthCode({ user: USER, codeChallenge: CHALLENGE })
    ).rejects.toMatchObject({
      status: 409,
      title: "Account needs attention",
    });

    expect(supabaseMocks.generateLink).not.toHaveBeenCalled();
    expect(mobileSsoMocks.createMobileAuthCode).not.toHaveBeenCalled();
  });

  it("refuses with 409 when a newer SSO auth user owns the email", async () => {
    supabaseMocks.getUserById.mockResolvedValue({
      data: { user: authUser({ id: USER.id, is_sso_user: true }) },
      error: null,
    });

    await expect(
      createRcdMobileAuthCode({ user: USER, codeChallenge: CHALLENGE })
    ).rejects.toMatchObject({ status: 409 });
    expect(supabaseMocks.generateLink).not.toHaveBeenCalled();
  });

  it("refuses with 409 when the existing link points at a missing auth user", async () => {
    identityMocks.findAuthUserIdForShelfUser.mockResolvedValue("gone-auth");

    await expect(
      createRcdMobileAuthCode({ user: USER, codeChallenge: CHALLENGE })
    ).rejects.toMatchObject({
      status: 409,
      title: "Account needs attention",
    });
    expect(supabaseMocks.createUser).not.toHaveBeenCalled();
  });

  it("refuses with 409 when verifyOtp returns a different auth user", async () => {
    supabaseMocks.verifyOtp.mockResolvedValue({
      data: {
        user: { id: "someone-else" },
        session: {
          user: { id: "someone-else" },
          refresh_token: "refresh-wrong",
        },
      },
      error: null,
    });

    const error = await createRcdMobileAuthCode({
      user: USER,
      codeChallenge: CHALLENGE,
    }).catch((cause: unknown) => cause);

    expect(error).toMatchObject({
      status: 409,
      title: "Account needs attention",
    });
    expect(JSON.stringify(error)).not.toContain(HASHED_TOKEN);
    expect(JSON.stringify(error)).not.toContain("refresh-wrong");
    expect(mobileSsoMocks.createMobileAuthCode).not.toHaveBeenCalled();
  });

  it("reports a Supabase failure to generate the magic link as unavailable", async () => {
    supabaseMocks.generateLink.mockResolvedValue({
      data: { properties: null },
      error: { status: 500, message: "boom" },
    });

    await expect(
      createRcdMobileAuthCode({ user: USER, codeChallenge: CHALLENGE })
    ).rejects.toMatchObject({ status: 503 });
    expect(mobileSsoMocks.createMobileAuthCode).not.toHaveBeenCalled();
  });

  it("reports a verifyOtp response without a session as unavailable", async () => {
    supabaseMocks.verifyOtp.mockResolvedValue({
      data: { user: { id: "new-auth-user" }, session: null },
      error: null,
    });

    await expect(
      createRcdMobileAuthCode({ user: USER, codeChallenge: CHALLENGE })
    ).rejects.toMatchObject({ status: 503 });
    expect(mobileSsoMocks.createMobileAuthCode).not.toHaveBeenCalled();
  });
});
