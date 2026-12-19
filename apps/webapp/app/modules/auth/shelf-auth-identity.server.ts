/**
 * Links between Shelf users and the Supabase auth users that authenticate them.
 *
 * Ordinary accounts share the same id in both systems (`User.id ===
 * auth.users.id`). An RCD V2-created account has no Supabase auth user, so the
 * RCD mobile sign-in bridge creates one and records the pairing in
 * `ExternalIdentity` under the `shelf_auth` provider: `subject` is the auth
 * user id, `userId` is the Shelf user id. Nothing here resolves by email — an
 * auth user holding a Shelf account's address is a different identity and must
 * never act as that account.
 *
 * This module depends only on the database client and the error helpers so
 * low-level callers such as `sso-enforcement.server.ts` can import it without
 * pulling in the heavier auth service graph.
 */
import { db } from "~/database/db.server";
import { isLikeShelfError, ShelfError } from "~/utils/error";

export const SHELF_AUTH_IDENTITY_PROVIDER = "shelf_auth";

/**
 * Same value as `RCD_IDENTITY_PROVIDER` in `rcd-sso.server.ts`. Duplicated
 * rather than imported so this module stays dependency-light.
 */
const RCD_IDENTITY_PROVIDER = "rcd";

const label = "Auth" as const;

function accountNeedsAttentionError(message: string): ShelfError {
  return new ShelfError({
    cause: null,
    status: 409,
    title: "Account needs attention",
    message,
    label,
    shouldBeCaptured: false,
  });
}

function isUniqueConstraintViolation(cause: unknown): boolean {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    return (cause as { code?: unknown }).code === "P2002";
  }

  if (isLikeShelfError(cause)) {
    return isUniqueConstraintViolation(cause.cause);
  }

  if (typeof cause === "object" && cause !== null && "cause" in cause) {
    return isUniqueConstraintViolation((cause as { cause: unknown }).cause);
  }

  return false;
}

/**
 * Returns the Supabase auth user id linked to a Shelf user, if any.
 *
 * @param shelfUserId - The Shelf `User.id`
 * @returns The auth user id, or null when the user has no bridge link
 */
export async function findAuthUserIdForShelfUser(
  shelfUserId: string
): Promise<string | null> {
  const identity = await db.externalIdentity.findFirst({
    where: {
      provider: SHELF_AUTH_IDENTITY_PROVIDER,
      userId: shelfUserId,
    },
    select: { subject: true },
  });

  return identity?.subject ?? null;
}

/**
 * Returns the Shelf user id linked to a Supabase auth user, if any.
 *
 * @param authUserId - The Supabase auth user id (the verified JWT's subject)
 * @returns The Shelf `User.id`, or null when the auth user holds no link
 */
export async function findShelfUserIdForAuthUser(
  authUserId: string
): Promise<string | null> {
  const identity = await db.externalIdentity.findUnique({
    where: {
      provider_subject: {
        provider: SHELF_AUTH_IDENTITY_PROVIDER,
        subject: authUserId,
      },
    },
    select: { userId: true },
  });

  return identity?.userId ?? null;
}

/**
 * Persists the bridge link for an auth user and Shelf user.
 *
 * Idempotent: an existing identical link is accepted. A conflicting link in
 * either direction is refused, and a concurrent insert that wins the
 * `(provider, subject)` unique constraint is re-read and accepted only when it
 * points at the same Shelf user.
 *
 * @param authUserId - The Supabase auth user id
 * @param shelfUserId - The Shelf `User.id`
 * @throws {ShelfError} 409 when either side is already linked elsewhere
 */
export async function linkAuthUserToShelfUser(
  authUserId: string,
  shelfUserId: string
): Promise<void> {
  const existingForAuth = await db.externalIdentity.findUnique({
    where: {
      provider_subject: {
        provider: SHELF_AUTH_IDENTITY_PROVIDER,
        subject: authUserId,
      },
    },
    select: { userId: true },
  });

  if (existingForAuth) {
    if (existingForAuth.userId === shelfUserId) return;
    throw accountNeedsAttentionError(
      "This sign-in is already linked to a different Shelf account. Please contact support."
    );
  }

  const existingForShelf = await db.externalIdentity.findFirst({
    where: {
      provider: SHELF_AUTH_IDENTITY_PROVIDER,
      userId: shelfUserId,
    },
    select: { subject: true },
  });

  if (existingForShelf) {
    if (existingForShelf.subject === authUserId) return;
    throw accountNeedsAttentionError(
      "This Shelf account is already linked to a different sign-in. Please contact support."
    );
  }

  try {
    await db.externalIdentity.create({
      data: {
        provider: SHELF_AUTH_IDENTITY_PROVIDER,
        subject: authUserId,
        userId: shelfUserId,
      },
    });
  } catch (cause) {
    if (!isUniqueConstraintViolation(cause)) throw cause;

    const winner = await db.externalIdentity.findUnique({
      where: {
        provider_subject: {
          provider: SHELF_AUTH_IDENTITY_PROVIDER,
          subject: authUserId,
        },
      },
      select: { userId: true },
    });

    if (!winner) throw cause;
    if (winner.userId !== shelfUserId) {
      throw accountNeedsAttentionError(
        "This sign-in is already linked to a different Shelf account. Please contact support."
      );
    }
  }
}

/**
 * Whether the given auth user is linked to the given Shelf user.
 *
 * @param authUserId - The Supabase auth user id
 * @param shelfUserId - The Shelf `User.id`
 * @returns true only when a `shelf_auth` link joins exactly these two ids
 */
export async function isAuthUserLinkedToShelfUser(
  authUserId: string,
  shelfUserId: string
): Promise<boolean> {
  const linkedShelfUserId = await findShelfUserIdForAuthUser(authUserId);
  return linkedShelfUserId === shelfUserId;
}

/**
 * Whether the Shelf user has an RCD V2 identity link (`provider = "rcd"`),
 * meaning the account signs in through RCD V2 rather than a legacy path.
 *
 * Dependency-light so the SSO enforcement decision can ask it without importing
 * `rcd-sso.server.ts` (which reaches back into the auth service graph).
 *
 * @param userId - The Shelf `User.id`
 * @returns true when an RCD identity row exists for the user
 */
export async function isRcdLinkedUser(userId: string): Promise<boolean> {
  const identity = await db.externalIdentity.findFirst({
    where: { provider: RCD_IDENTITY_PROVIDER, userId },
    select: { id: true },
  });

  return Boolean(identity);
}
