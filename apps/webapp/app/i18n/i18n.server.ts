/**
 * Server-side Translation
 *
 * Gives loaders and actions a `t` in the requesting user's language, for text
 * that is built on the server: page headings returned from loaders, toast
 * notifications, validation and error messages. The language is resolved
 * exactly as the root loader resolves it, so server and client text agree.
 *
 * @see {@link file://./config.ts}
 * @see {@link file://../root.tsx}
 */

import type { TFunction } from "i18next";
import type { AppLoadContext } from "react-router";
import { db } from "~/database/db.server";
import { DEFAULT_LOCALE } from "~/utils/env";
import { resolveLocale, type AppLocale } from "./config";
import { createI18n, tForLocale } from "./instance";

/**
 * Resolves the language for a request: the signed-in user's choice, else the
 * instance default. Pages without a session (login, signup) get the default.
 *
 * @param context - The request's load context
 * @returns The locale to render server-built text in
 */
export async function getRequestLocale(
  context: AppLoadContext
): Promise<AppLocale> {
  let userLocale: string | null | undefined;
  try {
    const { userId } = context.getSession();
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { locale: true },
    });
    userLocale = user?.locale;
  } catch {
    // No session, or the lookup failed: the instance default applies.
  }
  return resolveLocale({ userLocale, instanceDefault: DEFAULT_LOCALE });
}

/**
 * A translation function for the requesting user.
 *
 * @param context - The request's load context
 * @returns `t` bound to the request's language
 */
export async function getServerT(context: AppLoadContext): Promise<TFunction> {
  return createI18n(await getRequestLocale(context)).t;
}

/**
 * A translation function for a known user, for work done on their behalf
 * outside their own request (emails, notifications to other members).
 *
 * @param userLocale - That user's saved `User.locale`
 * @returns `t` bound to that user's language
 */
export function getTForUser(userLocale: string | null | undefined): TFunction {
  return createI18n(
    resolveLocale({ userLocale, instanceDefault: DEFAULT_LOCALE })
  ).t;
}

/**
 * Resolves the language to write to an email address in: the saved
 * `User.locale` of the account with that address, else the instance default.
 * Addresses with no account (invitees, external recipients) get the default.
 *
 * @param email - The recipient's address
 * @returns The locale to render that recipient's email in
 */
export async function getLocaleForEmail(email: string): Promise<AppLocale> {
  let userLocale: string | null | undefined;
  try {
    const user = await db.user.findFirst({
      where: { email: { equals: email.trim(), mode: "insensitive" } },
      select: { locale: true },
    });
    userLocale = user?.locale;
  } catch {
    // A failed lookup must not stop the email: the instance default applies.
  }
  return resolveLocale({ userLocale, instanceDefault: DEFAULT_LOCALE });
}

/**
 * A translation function for an email recipient, for the subject and plain
 * text body that are built outside the React tree.
 *
 * @param locale - The recipient's locale, from `getLocaleForEmail`
 * @returns `t` bound to that locale
 */
export function getTForLocale(locale: AppLocale): TFunction {
  return tForLocale(locale);
}

/**
 * Resolves the language for several recipients in one query, for email
 * fan-outs. Addresses with no account get the instance default.
 *
 * @param emails - The recipients' addresses
 * @returns A lookup from address (any case) to locale
 */
export async function getLocalesForEmails(
  emails: string[]
): Promise<(email: string) => AppLocale> {
  const byEmail = new Map<string, string | null>();
  try {
    const users = await db.user.findMany({
      where: {
        email: { in: emails.map((e) => e.trim()), mode: "insensitive" },
      },
      select: { email: true, locale: true },
    });
    for (const user of users)
      byEmail.set(user.email.toLowerCase(), user.locale);
  } catch {
    // A failed lookup must not stop the emails: the instance default applies.
  }
  return (email) =>
    resolveLocale({
      userLocale: byEmail.get(email.trim().toLowerCase()),
      instanceDefault: DEFAULT_LOCALE,
    });
}
