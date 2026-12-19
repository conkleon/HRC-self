/**
 * Bridges an RCD V2 sign-in to a companion-app mobile session.
 *
 * The companion app authenticates its API calls with a Supabase access token
 * (`requireMobileAuth` validates it with `auth.getUser(token)`). An account
 * created by RCD V2 has a Shelf `User` row but no Supabase auth user, so the
 * `/auth/sso` mobile branch must create (or reuse) a real auth user, mint a
 * Supabase session for it, and hand the app a single-use PKCE-bound code.
 *
 * The auth user is resolved strictly by identity:
 *   1. an existing `shelf_auth` ExternalIdentity link for the Shelf user
 *   2. an auth user whose id equals the Shelf user id (ordinary accounts)
 *   3. otherwise, an auth user already holding the same email means the two
 *      identities belong to different accounts — refuse with 409, never link
 *      by email
 *   4. otherwise create a confirmed email auth user with a random discarded
 *      password and record the `shelf_auth` link
 *
 * SSO auth users (`is_sso_user`) are never accepted: magic-link generation
 * skips them and would produce a session for the wrong identity.
 *
 * The session is minted server-side with an admin-generated magic link +
 * `verifyOtp` and passed to `createMobileAuthCode`, which encrypts the refresh
 * token under the one-time code. Neither the hashed magic-link token nor the
 * discarded random password is logged, returned, or stored.
 *
 * @see {@link file://./shelf-auth-identity.server.ts}
 * @see {@link file://./mobile-sso.server.ts}
 * @see {@link file://./../../routes/_auth+/auth.sso.tsx}
 */
import { randomBytes } from "node:crypto";
import { db } from "~/database/db.server";
import { getSupabaseAdmin } from "~/integrations/supabase/client";
import { isLikeShelfError, ShelfError } from "~/utils/error";
import { createMobileAuthCode } from "./mobile-sso.server";
import {
  findAuthUserIdForShelfUser,
  linkAuthUserToShelfUser,
} from "./shelf-auth-identity.server";

const label = "Auth" as const;

/** The fields of a Shelf user the bridge needs. */
export type RcdMobileSessionUser = {
  id: string;
  email: string;
};

type AuthUserLike = {
  id: string;
  email?: string | null;
  is_sso_user?: boolean;
};

function accountNeedsAttentionError(
  message: string,
  additionalData?: Record<string, string>
): ShelfError {
  return new ShelfError({
    cause: null,
    status: 409,
    title: "Account needs attention",
    message,
    additionalData,
    label,
    shouldBeCaptured: false,
  });
}

function sessionUnavailableError(cause: unknown): ShelfError {
  return new ShelfError({
    cause,
    status: 503,
    title: "Sign-in unavailable",
    message:
      "Could not establish your Shelf mobile session right now. Please try again.",
    label,
    shouldBeCaptured: true,
  });
}

function authErrorStatus(error: unknown): number | null {
  if (typeof error !== "object" || error === null) return null;
  const status = (error as { status?: unknown }).status;
  return typeof status === "number" ? status : null;
}

function authErrorCode(error: unknown): string | null {
  if (typeof error !== "object" || error === null) return null;
  const code = (error as { code?: unknown }).code;
  return typeof code === "string" ? code : null;
}

/**
 * Loads an auth user by id, reading Supabase's 404 as "no such auth user".
 * Any other failure is a service problem and must not fall through to account
 * creation.
 */
async function getAuthUserByIdOrNull(
  userId: string
): Promise<AuthUserLike | null> {
  const { data, error } =
    await getSupabaseAdmin().auth.admin.getUserById(userId);

  if (!error) return data?.user ?? null;

  const status = authErrorStatus(error);
  const code = authErrorCode(error);
  if (status === 404 || code === "user_not_found") return null;

  throw sessionUnavailableError(error);
}

function refuseSsoAuthUser(authUser: AuthUserLike): void {
  if (!authUser.is_sso_user) return;

  throw accountNeedsAttentionError(
    "This account signs in with single sign-on and cannot use this sign-in method. Please contact support."
  );
}

async function createAndLinkAuthUser(
  user: RcdMobileSessionUser,
  email: string
): Promise<AuthUserLike> {
  // 32 random bytes: satisfies Supabase's password requirements, never shown
  // to anyone, and discarded once the auth user is created. Sign-in happens
  // through the magic link below, not with this password.
  const password = randomBytes(32).toString("base64url");

  const { data, error } = await getSupabaseAdmin().auth.admin.createUser({
    email,
    email_confirm: true,
    password,
    user_metadata: { shelf_user_id: user.id },
  });

  if (error || !data?.user) {
    const code = authErrorCode(error);
    if (code === "email_exists" || code === "user_already_exists") {
      throw accountNeedsAttentionError(
        "An account with this email address already exists. Please contact our support team so we can help you sign in.",
        { userId: user.id }
      );
    }
    throw sessionUnavailableError(error);
  }

  const authUser = data.user;
  refuseSsoAuthUser(authUser);

  await linkAuthUserToShelfUser(authUser.id, user.id);

  return authUser;
}

/**
 * Resolves or creates the Supabase auth user that backs an RCD Shelf account.
 */
async function resolveAuthUser(
  user: RcdMobileSessionUser
): Promise<AuthUserLike> {
  const linkedAuthUserId = await findAuthUserIdForShelfUser(user.id);
  if (linkedAuthUserId) {
    const linked = await getAuthUserByIdOrNull(linkedAuthUserId);
    if (!linked) {
      throw accountNeedsAttentionError(
        "The sign-in linked to this Shelf account is no longer available. Please contact support.",
        { userId: user.id }
      );
    }
    refuseSsoAuthUser(linked);
    return linked;
  }

  const ownAuthUser = await getAuthUserByIdOrNull(user.id);
  if (ownAuthUser) {
    refuseSsoAuthUser(ownAuthUser);
    return ownAuthUser;
  }

  const email = user.email.trim().toLowerCase();
  const byEmail = await db.$queryRaw<{ id: string }[]>`
    SELECT id::text AS id
    FROM auth.users
    WHERE lower(email) = ${email}
    LIMIT 1
  `;
  const existingByEmail = byEmail[0];

  if (existingByEmail) {
    if (existingByEmail.id === user.id) {
      const racedOwnAuthUser = await getAuthUserByIdOrNull(existingByEmail.id);
      if (racedOwnAuthUser) {
        refuseSsoAuthUser(racedOwnAuthUser);
        return racedOwnAuthUser;
      }
    }

    throw accountNeedsAttentionError(
      "An account with this email address already exists. Please contact our support team so we can help you sign in.",
      { userId: user.id }
    );
  }

  return createAndLinkAuthUser(user, email);
}

/**
 * Mints a single-use mobile authorization code for an RCD V2 Shelf user,
 * bridging to a real Supabase session first.
 *
 * @param args.user - The Shelf user resolved by the RCD V2 sign-in
 * @param args.codeChallenge - PKCE S256 challenge sent by the companion app
 * @returns The plaintext authorization code for the `shelf://` deeplink
 * @throws {ShelfError} 409 when the account cannot be safely bridged; 503 when
 *   Supabase cannot be reached or fails to mint the session
 */
export async function createRcdMobileAuthCode({
  user,
  codeChallenge,
}: {
  user: RcdMobileSessionUser;
  codeChallenge: string;
}): Promise<string> {
  try {
    const authUser = await resolveAuthUser(user);
    const email = (authUser.email ?? user.email).trim();

    const { data: linkData, error: linkError } =
      await getSupabaseAdmin().auth.admin.generateLink({
        type: "magiclink",
        email,
      });
    const hashedToken = linkData?.properties?.hashed_token;
    if (linkError || !hashedToken) {
      throw sessionUnavailableError(linkError);
    }

    const { data: verifyData, error: verifyError } =
      await getSupabaseAdmin().auth.verifyOtp({
        token_hash: hashedToken,
        type: "magiclink",
      });
    const verifiedUser = verifyData?.user ?? verifyData?.session?.user ?? null;
    const refreshToken = verifyData?.session?.refresh_token;

    if (verifyError || !verifiedUser || !refreshToken) {
      throw sessionUnavailableError(verifyError);
    }

    if (verifiedUser.id !== authUser.id) {
      throw new ShelfError({
        cause: null,
        status: 409,
        title: "Account needs attention",
        message:
          "We could not verify this sign-in for your account. Please contact support.",
        additionalData: {
          expectedAuthUserId: authUser.id,
          actualAuthUserId: verifiedUser.id,
        },
        label,
        shouldBeCaptured: true,
      });
    }

    return await createMobileAuthCode({
      userId: user.id,
      refreshToken,
      codeChallenge,
    });
  } catch (cause) {
    if (isLikeShelfError(cause)) throw cause;
    throw new ShelfError({
      cause,
      status: 500,
      message:
        "Could not establish your Shelf mobile session right now. Please try again.",
      additionalData: { userId: user.id },
      label,
    });
  }
}
