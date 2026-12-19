import { createCookieSessionStorage } from "react-router";
import { env } from "~/utils/env";

export type SupabaseAuthSession = {
  provider?: "supabase";
  accessToken: string;
  refreshToken: string;
  userId: string;
  email: string;
  expiresIn: number;
  expiresAt: number;
};

export type RcdAuthSession = {
  provider: "rcd";
  userId: string;
  email: string;
  /** Epoch seconds */
  expiresAt: number;
};

export type AuthSession = SupabaseAuthSession | RcdAuthSession;

export function isRcdAuthSession(auth: AuthSession): auth is RcdAuthSession {
  return auth.provider === "rcd";
}

export function isSupabaseAuthSession(
  auth: AuthSession
): auth is SupabaseAuthSession {
  return auth.provider !== "rcd";
}

export const authSessionKey = "auth";

export type SessionData = {
  [authSessionKey]: AuthSession;
};

export type FlashData = { errorMessage: string };

/** Creates a session storage */
export function createSessionStorage() {
  return createCookieSessionStorage({
    cookie: {
      name: "__authSession",
      httpOnly: true,
      path: "/",
      sameSite: "lax",
      secrets: [env.SESSION_SECRET],
      secure: env.NODE_ENV === "production",
    },
  });
}
