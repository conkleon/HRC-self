// @vitest-environment node
/**
 * Tests for the Shelf <-> Supabase auth identity link helpers.
 *
 * @see {@link file://./shelf-auth-identity.server.ts}
 */
import { PrismaClientKnownRequestError } from "@prisma/client/runtime/library";
import { beforeEach, describe, expect, it, vi } from "vitest";

const externalIdentityMocks = vi.hoisted(() => ({
  findUnique: vi.fn(),
  findFirst: vi.fn(),
  create: vi.fn(),
}));

vi.mock("~/database/db.server", () => ({
  db: { externalIdentity: externalIdentityMocks },
}));

const {
  SHELF_AUTH_IDENTITY_PROVIDER,
  findAuthUserIdForShelfUser,
  findShelfUserIdForAuthUser,
  isAuthUserLinkedToShelfUser,
  isRcdLinkedUser,
  linkAuthUserToShelfUser,
} = await import("./shelf-auth-identity.server");

function p2002() {
  return new PrismaClientKnownRequestError("Unique constraint failed", {
    code: "P2002",
    clientVersion: "test",
    meta: { target: ["provider", "subject"] },
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  externalIdentityMocks.findUnique.mockResolvedValue(null);
  externalIdentityMocks.findFirst.mockResolvedValue(null);
  externalIdentityMocks.create.mockResolvedValue({});
});

describe("findAuthUserIdForShelfUser", () => {
  it("returns the linked auth user id", async () => {
    externalIdentityMocks.findFirst.mockResolvedValue({ subject: "auth-1" });

    await expect(findAuthUserIdForShelfUser("shelf-1")).resolves.toBe("auth-1");
    expect(externalIdentityMocks.findFirst).toHaveBeenCalledWith({
      where: { provider: SHELF_AUTH_IDENTITY_PROVIDER, userId: "shelf-1" },
      select: { subject: true },
    });
  });

  it("returns null when no link exists", async () => {
    await expect(findAuthUserIdForShelfUser("shelf-1")).resolves.toBeNull();
  });
});

describe("findShelfUserIdForAuthUser", () => {
  it("returns the linked Shelf user id", async () => {
    externalIdentityMocks.findUnique.mockResolvedValue({ userId: "shelf-1" });

    await expect(findShelfUserIdForAuthUser("auth-1")).resolves.toBe("shelf-1");
    expect(externalIdentityMocks.findUnique).toHaveBeenCalledWith({
      where: {
        provider_subject: {
          provider: SHELF_AUTH_IDENTITY_PROVIDER,
          subject: "auth-1",
        },
      },
      select: { userId: true },
    });
  });

  it("returns null when no link exists", async () => {
    await expect(findShelfUserIdForAuthUser("auth-1")).resolves.toBeNull();
  });
});

describe("isAuthUserLinkedToShelfUser", () => {
  it("is true only when the link points at that Shelf user", async () => {
    externalIdentityMocks.findUnique.mockResolvedValue({ userId: "shelf-1" });

    await expect(
      isAuthUserLinkedToShelfUser("auth-1", "shelf-1")
    ).resolves.toBe(true);
    await expect(
      isAuthUserLinkedToShelfUser("auth-1", "shelf-other")
    ).resolves.toBe(false);
  });

  it("is false when there is no link", async () => {
    await expect(
      isAuthUserLinkedToShelfUser("auth-1", "shelf-1")
    ).resolves.toBe(false);
  });
});

describe("linkAuthUserToShelfUser", () => {
  it("creates the link when neither side is linked", async () => {
    await linkAuthUserToShelfUser("auth-1", "shelf-1");

    expect(externalIdentityMocks.create).toHaveBeenCalledWith({
      data: {
        provider: SHELF_AUTH_IDENTITY_PROVIDER,
        subject: "auth-1",
        userId: "shelf-1",
      },
    });
  });

  it("is idempotent for an existing identical link", async () => {
    externalIdentityMocks.findUnique.mockResolvedValue({ userId: "shelf-1" });

    await expect(
      linkAuthUserToShelfUser("auth-1", "shelf-1")
    ).resolves.toBeUndefined();
    expect(externalIdentityMocks.create).not.toHaveBeenCalled();
  });

  it("refuses an auth user already linked to another Shelf user", async () => {
    externalIdentityMocks.findUnique.mockResolvedValue({ userId: "shelf-2" });

    await expect(
      linkAuthUserToShelfUser("auth-1", "shelf-1")
    ).rejects.toMatchObject({ status: 409 });
    expect(externalIdentityMocks.create).not.toHaveBeenCalled();
  });

  it("refuses a Shelf user already linked to another auth user", async () => {
    externalIdentityMocks.findFirst.mockResolvedValue({ subject: "auth-2" });

    await expect(
      linkAuthUserToShelfUser("auth-1", "shelf-1")
    ).rejects.toMatchObject({ status: 409 });
    expect(externalIdentityMocks.create).not.toHaveBeenCalled();
  });

  it("accepts the winner of a P2002 race when it points at the same Shelf user", async () => {
    externalIdentityMocks.create.mockRejectedValue(p2002());
    externalIdentityMocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ userId: "shelf-1" });

    await expect(
      linkAuthUserToShelfUser("auth-1", "shelf-1")
    ).resolves.toBeUndefined();
  });

  it("refuses the winner of a P2002 race when it points at another Shelf user", async () => {
    externalIdentityMocks.create.mockRejectedValue(p2002());
    externalIdentityMocks.findUnique
      .mockResolvedValueOnce(null)
      .mockResolvedValueOnce({ userId: "shelf-other" });

    await expect(
      linkAuthUserToShelfUser("auth-1", "shelf-1")
    ).rejects.toMatchObject({ status: 409 });
  });

  it("rethrows a non-unique database error", async () => {
    externalIdentityMocks.create.mockRejectedValue(
      new Error("connection lost")
    );

    await expect(linkAuthUserToShelfUser("auth-1", "shelf-1")).rejects.toThrow(
      "connection lost"
    );
  });
});

describe("isRcdLinkedUser", () => {
  it("queries the rcd identity provider for the user", async () => {
    externalIdentityMocks.findFirst.mockResolvedValue({ id: "identity-1" });

    await expect(isRcdLinkedUser("shelf-1")).resolves.toBe(true);
    expect(externalIdentityMocks.findFirst).toHaveBeenCalledWith({
      where: { provider: "rcd", userId: "shelf-1" },
      select: { id: true },
    });
  });

  it("is false when the user has no rcd identity", async () => {
    await expect(isRcdLinkedUser("shelf-1")).resolves.toBe(false);
  });
});
