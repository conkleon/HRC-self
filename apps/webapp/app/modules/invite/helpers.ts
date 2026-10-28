/**
 * Invite Helpers
 *
 * Pure helpers for invites: email normalisation and matching, invite codes,
 * plain-text email bodies, and splitting a team member name into first and
 * last name.
 *
 * @see {@link file://./service.server.ts}
 */
import type { Prisma } from "@prisma/client";
import type { TFunction } from "i18next";
import { getAppName } from "~/modules/branding/instance-branding";
import { SERVER_URL, SUPPORT_EMAIL } from "~/utils/env";
import { resolveUserDisplayName } from "~/utils/user";
import type { InviteWithInviterAndOrg } from "./types";

/**
 * Normalises an invitee email to the form in which invites are stored and
 * compared: trimmed and lowercased.
 *
 * Sign-in lowercases the address, so an invite that keeps the capitals of a
 * CSV row never equals the invitee's account email. Every path that creates
 * an invite, or looks one up by an email from outside, calls this first.
 *
 * @param email - The address as typed or imported
 * @returns The trimmed, lowercased address
 */
export function normalizeInviteEmail(email: string): string {
  return email.trim().toLowerCase();
}

/**
 * Prisma filter for an email column that matches the given addresses without
 * regard to letter case.
 *
 * Stored `Invite.inviteeEmail` and `User.email` values can contain capitals,
 * so an exact match misses the same person. The filter uses `in`, not
 * `equals`: with `mode: "insensitive"`, Prisma compiles `equals` to an
 * unescaped `ILIKE`, where `_` and `%` in an address are wildcards that match
 * other addresses. `in` compiles to `LOWER(column) IN (LOWER(value), ...)`,
 * which is an exact comparison.
 *
 * @param emails - One address or a list; each is normalised first
 * @returns A string filter for `inviteeEmail` or `email`
 */
export function caseInsensitiveEmailFilter(emails: string | string[]) {
  const list = Array.isArray(emails) ? emails : [emails];

  return {
    in: list.map(normalizeInviteEmail),
    mode: "insensitive" as const,
  } satisfies Prisma.StringFilter;
}

export function generateRandomCode(length: number): string {
  const characters =
    "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789";
  let code = "";
  for (let i = 0; i < length; i++) {
    const randomIndex = Math.floor(Math.random() * characters.length);
    code += characters.charAt(randomIndex);
  }
  return code;
}

/**
 * The plain-text invitation email, in the invitee's language.
 *
 * @param args.t - Translates into the invitee's language
 */
export const inviteEmailText = ({
  t,
  invite,
  token,
  extraMessage,
}: {
  t: TFunction;
  invite: InviteWithInviterAndOrg;
  token: string;
  extraMessage?: string | null;
}) => {
  const inviterName = resolveUserDisplayName(invite.inviter);
  return `${t("emails.common.howdy")}

${t("emails.invite.body", {
  inviterName,
  appName: getAppName(),
  workspace: invite.organization.name,
})}
${
  extraMessage
    ? `
---
${t("emails.invite.messageFrom", { inviterName })}

${extraMessage}
---
`
    : ""
}
${t("emails.invite.clickToAccept")}
${SERVER_URL}/accept-invite/${invite.id}?token=${token}

${t("emails.invite.afterSetup")}

${t("emails.common.contactSupport", { supportEmail: SUPPORT_EMAIL })}
${
  invite.organization.customEmailFooter
    ? `\n---\n${invite.organization.customEmailFooter}`
    : ""
}
${t("emails.common.thanks")}
${t("emails.common.team", { appName: getAppName() })}
`;
};

export function splitName(fullName?: string | null): {
  firstName: string;
  lastName: string;
} {
  const trimmed = (fullName ?? "").trim();
  const spaceIndex = trimmed.indexOf(" ");

  if (spaceIndex === -1) {
    return { firstName: trimmed, lastName: "" };
  }

  return {
    firstName: trimmed.slice(0, spaceIndex),
    lastName: trimmed.slice(spaceIndex + 1).trim(),
  };
}

/**
 * The plain-text "access revoked" email, in the recipient's language.
 *
 * @param args.t - Translates into the recipient's language
 */
export const revokeAccessEmailText = ({
  t,
  orgName,
  customEmailFooter,
}: {
  t: TFunction;
  orgName: string;
  customEmailFooter?: string | null;
}) => `${t("emails.common.howdy")}

${t("emails.access.revoked", { orgName })}

${t("emails.access.revokedMistake")}
${customEmailFooter ? `\n---\n${customEmailFooter}` : ""}
${t("emails.common.thanks")}
${t("emails.common.team", { appName: getAppName() })}
`;

/**
 * The plain-text "role changed" email, in the recipient's language.
 *
 * @param args.t - Translates into the recipient's language
 * @param args.previousRole - Role name already in the recipient's language
 * @param args.newRole - Role name already in the recipient's language
 */
export const roleChangeEmailText = ({
  t,
  orgName,
  previousRole,
  newRole,
  customEmailFooter,
}: {
  t: TFunction;
  orgName: string;
  previousRole: string;
  newRole: string;
  customEmailFooter?: string | null;
}) => `${t("emails.common.howdy")}

${t("emails.access.roleChanged", { orgName, previousRole, newRole })}

${t("emails.access.roleChangedMistake")}
${customEmailFooter ? `\n---\n${customEmailFooter}` : ""}
${t("emails.common.thanks")}
${t("emails.common.team", { appName: getAppName() })}
`;
