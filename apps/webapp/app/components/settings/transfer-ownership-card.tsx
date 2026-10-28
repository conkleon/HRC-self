import { useState } from "react";
import { Trans, useTranslation } from "react-i18next";
import { Form, Link, useActionData } from "react-router";
import { useZorm } from "react-zorm";
import { z } from "zod";
import { useCanTransferOwnership } from "~/hooks/use-can-transfer-ownership";
import { useCurrentOrganization } from "~/hooks/use-current-organization";
import { useDisabled } from "~/hooks/use-disabled";
import { helpSiteUrl } from "~/utils/help-site";
import { getValidationErrors } from "~/utils/http";
import type { DataOrErrorResponse } from "~/utils/http.server";
import type { OwnerSubscriptionInfo } from "~/utils/stripe.server";
import { tw } from "~/utils/tw";
import type { UserNameFields } from "~/utils/user";
import { resolveTeamMemberName } from "~/utils/user";
import { InnerLabel } from "../forms/inner-label";
import Input from "../forms/input";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "../forms/select";
import Icon from "../icons/icon";
import { Button } from "../shared/button";
import { Card } from "../shared/card";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "../shared/modal";
import { WarningBox } from "../shared/warning-box";
import When from "../when/when";

type Admin = UserNameFields & {
  id: string;
  email: string;
};

/**
 * Knowledge-base walkthrough linked from every state of the transfer card;
 * null when the instance has no help site, which hides the link.
 */
export const TRANSFER_OWNERSHIP_KB_URL = helpSiteUrl(
  "/knowledge-base/transfer-workspace-ownership"
);

type TransferOwnershipCardProps = {
  className?: string;
  /** Form action URL. Defaults to "/settings/general" */
  action?: string;
  /** Organization name for confirmation input. If not provided, uses currentOrganization from context */
  organizationName?: string;
  /** List of admins eligible to become the new owner */
  admins: Admin[];
  /** Subscription info for the current workspace owner */
  ownerSubscriptionInfo: OwnerSubscriptionInfo;
  /** Number of other team workspaces the owner has */
  ownerOtherTeamWorkspacesCount: number;
  /** Whether premium/subscription features are enabled */
  premiumIsEnabled: boolean;
  /**
   * Whether the workspace shown is a PERSONAL workspace. Personal workspaces
   * cannot be transferred, so the card explains the account-email alternative
   * instead of rendering the transfer flow. The admin-dashboard usage always
   * targets TEAM workspaces and omits this.
   */
  isPersonalWorkspace?: boolean;
};

function LearnMoreLink() {
  const { t } = useTranslation();
  if (!TRANSFER_OWNERSHIP_KB_URL) return null;
  return (
    <Link
      to={TRANSFER_OWNERSHIP_KB_URL}
      target="_blank"
      rel="noopener noreferrer"
      className="underline"
    >
      {t("settings.transferOwnershipCard.learnMore")}
    </Link>
  );
}

export const TransferOwnershipSchema = z.object({
  newOwner: z
    .string()
    .min(1, "validation.transferOwnershipCard.newOwnerIsRequired"),
  agreeConditions: z
    .string({
      required_error: "validation.transferOwnershipCard.youMustAgreeToChanging",
    })
    .transform((value) => value === "on")
    .pipe(
      z.boolean().refine((value) => value, {
        message: "validation.transferOwnershipCard.youMustAgreeToChanging",
      })
    ),
  transferSubscription: z
    .string()
    .optional()
    .transform((value) => value === "on"),
});

// react-doctor:no-giant-component — deferred for follow-up refactor
export default function TransferOwnershipCard({
  className,
  action = "/settings/general",
  organizationName,
  admins,
  ownerSubscriptionInfo,
  ownerOtherTeamWorkspacesCount,
  premiumIsEnabled,
  isPersonalWorkspace = false,
}: TransferOwnershipCardProps) {
  const { t } = useTranslation();
  const canTransferOwnership = useCanTransferOwnership();
  const [confirmationInput, setConfirmationInput] = useState("");
  const [selectedOwner, setSelectedOwner] = useState<Admin | null>(null);
  const [transferSubscription, setTransferSubscription] = useState(false);
  const disabled = useDisabled();
  const currentOrganization = useCurrentOrganization();

  // Use provided organizationName or fall back to currentOrganization
  const confirmationOrgName = organizationName ?? currentOrganization?.name;

  /**
   * Shown to non-owner members so they know who to ask. Safe to read from
   * context here: the non-owner branch only renders on the settings page,
   * where currentOrganization is the workspace being viewed.
   */
  const ownerEmail = currentOrganization?.owner?.email;

  const zo = useZorm("TransferOwnership", TransferOwnershipSchema);
  const actionData = useActionData<DataOrErrorResponse>();

  /** This handles server side errors in case client side validation fails */
  const validationErrors = getValidationErrors<typeof TransferOwnershipSchema>(
    actionData?.error
  );

  // Check if current owner has subscriptions that could be transferred
  const ownerHasSubscription =
    premiumIsEnabled && ownerSubscriptionInfo?.hasActiveSubscription;

  const subscriptionCount = ownerSubscriptionInfo?.subscriptions?.length ?? 0;

  // Get general server error (non-validation errors like "user already has subscription")
  const serverError =
    actionData?.error?.message && !validationErrors
      ? actionData.error.message
      : null;

  /** Personal workspaces cannot be transferred — the server rejects them too */
  if (isPersonalWorkspace) {
    return (
      <Card className={tw(className)} id="transfer-ownership">
        <h4 className="mb-1 text-text-lg font-semibold">
          {t("settings.transferOwnershipCard.transferWorkspaceOwnership")}
        </h4>
        <p className="mb-2 text-sm text-gray-600">
          {t(
            "settings.transferOwnershipCard.personalWorkspacesCannotBeTransferred"
          )}{" "}
          <LearnMoreLink />
        </p>
        <Button to="/account-details/general" variant="secondary">
          {t("settings.transferOwnershipCard.goToAccountSettings")}
        </Button>
      </Card>
    );
  }

  /** Non-owners cannot transfer, but must still be able to discover who can */
  if (!canTransferOwnership) {
    return (
      <Card className={tw(className)} id="transfer-ownership">
        <h4 className="mb-1 text-text-lg font-semibold">
          {t("settings.transferOwnershipCard.transferWorkspaceOwnership")}
        </h4>
        <p className="text-sm text-gray-600">
          Only the workspace owner
          {ownerEmail ? ` (${ownerEmail})` : ""} can transfer ownership of this
          workspace. <LearnMoreLink />
        </p>
      </Card>
    );
  }

  return (
    <Card className={tw(className)} id="transfer-ownership">
      <h4 className="mb-1 text-text-lg font-semibold">
        {t("settings.transferOwnershipCard.transferWorkspaceOwnership")}
      </h4>
      <p className="mb-2 text-sm text-gray-600">
        {t("settings.transferOwnershipCard.transferWorkspaceToAnotherUser")}{" "}
        <LearnMoreLink />
      </p>

      <When
        truthy={admins.length > 0}
        fallback={
          <Button
            type="button"
            disabled={{
              reason:
                "No admins found in this workspace. Change a team member's role to Administrator first, then transfer ownership.",
            }}
          >
            {t("settings.transferOwnershipCard.transferOwnership")}
          </Button>
        }
      >
        <AlertDialog>
          <AlertDialogTrigger asChild>
            <Button type="button" variant="secondary">
              {t("settings.transferOwnershipCard.transferOwnership")}
            </Button>
          </AlertDialogTrigger>

          <AlertDialogContent aria-describedby="Transfer ownership">
            <AlertDialogHeader>
              <AlertDialogTitle>
                {t(
                  "settings.transferOwnershipCard.transferWorkspaceOwnership2"
                )}
              </AlertDialogTitle>
              <AlertDialogDescription>
                {t(
                  "settings.transferOwnershipCard.transferWorkspaceToAnotherUser"
                )}
              </AlertDialogDescription>
            </AlertDialogHeader>

            <Form
              method="POST"
              encType="multipart/form-data"
              ref={zo.ref}
              action={action}
            >
              <input type="hidden" name="intent" value="transfer-ownership" />

              {/* Server error display */}
              <When truthy={!!serverError}>
                <p className="mb-4 text-sm text-error-500">{serverError}</p>
              </When>

              <InnerLabel>
                {t("settings.transferOwnershipCard.newOwner")}
              </InnerLabel>
              <Select
                name={zo.fields.newOwner()}
                onValueChange={(value) => {
                  const newOwner = admins.find((admin) => admin.id === value);
                  setSelectedOwner(newOwner ?? null);
                  // Reset subscription transfer checkbox when changing owner
                  setTransferSubscription(false);
                }}
              >
                <SelectTrigger>
                  <SelectValue
                    placeholder={t(
                      "settings.transferOwnershipCard.selectNewOwner"
                    )}
                  />
                </SelectTrigger>

                <SelectContent>
                  {admins.map((admin) => (
                    <SelectItem key={admin.id} value={admin.id}>
                      {resolveTeamMemberName({ name: "", user: admin }, true)}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>

              <When
                truthy={
                  !!(
                    validationErrors?.newOwner?.message ||
                    zo.errors?.newOwner()?.message
                  )
                }
              >
                <p className="text-sm text-error-500">
                  {validationErrors?.newOwner?.message ||
                    zo.errors?.newOwner()?.message}
                </p>
              </When>

              <When truthy={!!selectedOwner}>
                {/* Subscription Info Section */}
                <When truthy={ownerHasSubscription}>
                  <div className="mt-4 rounded-md border border-gray-200 bg-gray-50 p-4">
                    <div className="flex items-center gap-2 font-medium">
                      <Icon icon="coins" />
                      <span>
                        {t(
                          "settings.transferOwnershipCard.subscriptionInformation"
                        )}
                      </span>
                    </div>
                    <p className="mt-2 text-sm text-gray-600">
                      {t(
                        "settings.transferOwnershipCard.youHaveTheFollowingActive"
                      )}{" "}
                      {subscriptionCount === 1
                        ? t("settings.transferOwnershipCard.subscription")
                        : t("settings.transferOwnershipCard.subscriptions")}
                      :
                    </p>
                    <ul className="mt-1 list-inside list-disc text-sm text-gray-600">
                      {ownerSubscriptionInfo.subscriptions.map((sub) => (
                        <li key={`${sub.subscriptionId}-${sub.type}`}>
                          <span className="font-semibold">
                            {sub.subscriptionName}
                          </span>
                          {sub.type === "addon"
                            ? t("settings.transferOwnershipCard.addOn")
                            : ""}
                        </li>
                      ))}
                    </ul>

                    <div className="mt-3">
                      <div className="flex cursor-pointer select-none items-start gap-2 py-2 text-sm">
                        <input
                          id="transferSubscription"
                          name="transferSubscription"
                          type="checkbox"
                          checked={transferSubscription}
                          onChange={(e) =>
                            setTransferSubscription(e.target.checked)
                          }
                          aria-describedby="transferSubscription-description"
                          className="mt-0.5 rounded-sm checked:bg-primary focus-within:ring-primary checked:hover:bg-primary checked:focus:bg-primary"
                        />
                        <div>
                          <label
                            htmlFor="transferSubscription"
                            className="font-medium"
                          >
                            {t(
                              "settings.transferOwnershipCard.transferMySubscriptions",
                              { count: subscriptionCount }
                            )}
                          </label>
                          <p
                            id="transferSubscription-description"
                            className="mt-1 text-gray-500"
                          >
                            {t(
                              "settings.transferOwnershipCard.continuesBillingCycles",
                              { count: subscriptionCount }
                            )}
                          </p>
                        </div>
                      </div>
                    </div>
                  </div>

                  {/* Warning for multiple workspaces */}
                  <When
                    truthy={
                      transferSubscription && ownerOtherTeamWorkspacesCount > 0
                    }
                  >
                    <WarningBox className="mt-3">
                      <span className="font-semibold">
                        {t(
                          "settings.transferOwnershipCard.multipleWorkspacesAffected"
                        )}
                      </span>
                      <p className="mt-1 text-sm">
                        {t(
                          "settings.transferOwnershipCard.otherWorkspacesLosePremium",
                          { count: ownerOtherTeamWorkspacesCount }
                        )}
                      </p>
                    </WarningBox>
                  </When>
                </When>

                <p className="mb-2 mt-4">
                  <Trans
                    t={t}
                    i18nKey="settings.transferOwnershipCard.aboutToTransfer"
                    values={{
                      owner: resolveTeamMemberName(
                        { name: "", user: selectedOwner },
                        true
                      ),
                    }}
                    components={{ bold: <span className="font-semibold" /> }}
                  />
                </p>
                <p>{t("settings.transferOwnershipCard.warningYouWill")}</p>
                <ul className="mb-2 list-inside list-disc">
                  <li>
                    {t("settings.transferOwnershipCard.loseOwnerControlOfThis")}
                  </li>
                  <li>
                    {t("settings.transferOwnershipCard.noLongerBeAbleTo")}
                  </li>
                  <li>
                    {t("settings.transferOwnershipCard.becomeAnAdminMember")}
                  </li>
                  <When truthy={transferSubscription}>
                    <li>
                      {t(
                        "settings.transferOwnershipCard.transferYourSubscriptionsTo",
                        {
                          count: subscriptionCount,
                          owner: resolveTeamMemberName(
                            { name: "", user: selectedOwner },
                            true
                          ),
                        }
                      )}
                    </li>
                  </When>
                </ul>

                <div className="mb-2">
                  <p>
                    {t(
                      "settings.transferOwnershipCard.toConfirmThisTransferType"
                    )}
                  </p>
                  <Input
                    label=""
                    placeholder={t(
                      "settings.transferOwnershipCard.enterWorkspaceNameToConfirm"
                    )}
                    value={confirmationInput}
                    onChange={(event) => {
                      setConfirmationInput(event.target.value);
                    }}
                  />
                  <p className="text-sm text-gray-500">
                    {t("settings.transferOwnershipCard.expectedInput", {
                      confirmationOrgName,
                    })}
                  </p>
                </div>

                <div>
                  <label
                    htmlFor={zo.fields.agreeConditions()}
                    className={tw(
                      "flex cursor-pointer select-none items-center gap-2 py-2 text-sm"
                    )}
                  >
                    <input
                      id={zo.fields.agreeConditions()}
                      name={zo.fields.agreeConditions()}
                      type="checkbox"
                      className="rounded-sm checked:bg-primary focus-within:ring-primary checked:hover:bg-primary checked:focus:bg-primary"
                    />

                    <span>
                      {t(
                        "settings.transferOwnershipCard.iUnderstandThisActionCannot"
                      )}
                    </span>
                  </label>
                  <When
                    truthy={
                      !!(
                        validationErrors?.agreeConditions?.message ||
                        zo.errors?.agreeConditions()?.message
                      )
                    }
                  >
                    <p className="text-sm text-error-500">
                      {validationErrors?.agreeConditions?.message ||
                        zo.errors?.agreeConditions()?.message}
                    </p>
                  </When>
                </div>
              </When>

              <AlertDialogFooter className="mt-4 flex items-center gap-2">
                <AlertDialogCancel asChild>
                  <Button
                    disabled={disabled}
                    className="flex-1"
                    variant="secondary"
                    type="button"
                  >
                    {t("settings.transferOwnershipCard.cancel")}
                  </Button>
                </AlertDialogCancel>

                <Button
                  type="submit"
                  className="flex-1"
                  disabled={
                    !selectedOwner
                      ? { reason: "Please select a new owner." }
                      : confirmationInput !== confirmationOrgName
                      ? {
                          reason: "Please type the workspace name to confirm.",
                        }
                      : disabled
                  }
                >
                  {t("settings.transferOwnershipCard.transferOwnership2")}
                </Button>
              </AlertDialogFooter>
            </Form>
          </AlertDialogContent>
        </AlertDialog>
      </When>
    </Card>
  );
}
