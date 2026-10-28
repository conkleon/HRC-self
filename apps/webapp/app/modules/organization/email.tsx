/**
 * Ownership Transfer Emails
 *
 * Plain-text bodies of the two emails a workspace ownership transfer sends:
 * one to the new owner, one to the previous owner. Each is written in its
 * recipient's language.
 *
 * @see {@link file://./service.server.ts} `transferOwnership` sends them
 */
import type { TFunction } from "i18next";
import { getAppName } from "~/modules/branding/instance-branding";

/**
 * The email to the workspace's new owner.
 *
 * @param args.t - Translates into the new owner's language
 * @param args.subscriptionTransferred - Whether the previous owner's
 *   subscription moved with the workspace
 */
export function newOwnerEmailText({
  t,
  newOwnerName,
  workspaceName,
  subscriptionTransferred = false,
}: {
  t: TFunction;
  newOwnerName: string;
  workspaceName: string;
  subscriptionTransferred?: boolean;
}) {
  const subscriptionSection = subscriptionTransferred
    ? `\n${t("emails.ownership.newOwnerSubscription")}\n`
    : "";

  return `${t("emails.ownership.hi", { name: newOwnerName })}

${t("emails.ownership.newOwnerBody", { workspaceName })}
${subscriptionSection}
${t("emails.common.thanks")}
${t("emails.common.team", { appName: getAppName() })}
`;
}

/**
 * The email to the workspace's previous owner.
 *
 * @param args.t - Translates into the previous owner's language
 * @param args.subscriptionTransferred - Whether their subscription moved with
 *   the workspace
 */
export function previousOwnerEmailText({
  t,
  previousOwnerName,
  newOwnerName,
  workspaceName,
  subscriptionTransferred = false,
}: {
  t: TFunction;
  previousOwnerName: string;
  newOwnerName: string;
  workspaceName: string;
  subscriptionTransferred?: boolean;
}) {
  const subscriptionSection = subscriptionTransferred
    ? `\n${t("emails.ownership.previousOwnerSubscription", { newOwnerName })}\n`
    : "";

  return `${t("emails.ownership.hi", { name: previousOwnerName })}

${t("emails.ownership.previousOwnerBody", { workspaceName, newOwnerName })}
${subscriptionSection}
${t("emails.common.thanks")}
${t("emails.common.team", { appName: getAppName() })}
`;
}
