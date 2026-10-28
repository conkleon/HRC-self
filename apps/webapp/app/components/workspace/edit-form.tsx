import { useCallback, useEffect, useRef, useState } from "react";
import {
  type Organization,
  type Currency,
  OrganizationType,
  type QrIdDisplayPreference,
} from "@prisma/client";
import { useAtom, useAtomValue } from "jotai";
import { Trans, useTranslation } from "react-i18next";
import { useFetcher, useLoaderData } from "react-router";
import { useZorm } from "react-zorm";
import { z } from "zod";
import { updateDynamicTitleAtom } from "~/atoms/dynamic-title-atom";
import { fileErrorAtom } from "~/atoms/file";
import { useAutoFocus } from "~/hooks/use-auto-focus";
import { useDisabled } from "~/hooks/use-disabled";
import { useRoleAccess } from "~/hooks/use-role-access";
import type { loader } from "~/routes/_layout+/account-details.workspace.$workspaceId.edit";
import { getValidationErrors } from "~/utils/http";
import type { DataOrErrorResponse } from "~/utils/http.server";
import { SSO_GROUP_ROLE, type SsoGroupField } from "~/utils/sso-group-roles";
import { tw } from "~/utils/tw";
import { zodFieldIsRequired } from "~/utils/zod";
import CurrencySelector from "./currency-selector";
import QrIdDisplayPreferenceSelector from "./qr-id-display-preference-selector";
import { WorkspaceLogoField } from "./workspace-logo-field";
import FormRow from "../forms/form-row";
import { InnerLabel } from "../forms/inner-label";
import Input from "../forms/input";
import { Switch } from "../forms/switch";
import { Button } from "../shared/button";
import { Card } from "../shared/card";
import { DateS } from "../shared/date";
import {
  AlertDialog,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "../shared/modal";
import { Spinner } from "../shared/spinner";

export interface ScimTokenItem {
  id: string;
  label: string;
  lastUsedAt: string | null;
  createdAt: string;
}

/** Pass props of the values to be used as default for the form fields */
interface Props {
  name?: Organization["name"];
  currency?: Organization["currency"];
  qrIdDisplayPreference?: Organization["qrIdDisplayPreference"];
  className?: string;
  /**
   * Whether SCIM provisioning is enabled on this deployment (the `ENABLE_SCIM`
   * server flag, passed down through the route loader).
   *
   * Must arrive as a prop rather than being read from `~/config/shelf.config`:
   * `ENABLE_SCIM` is server-only and deliberately absent from `getBrowserEnv()`,
   * so a client-side config read would always be `false`.
   *
   * Only the workspace settings route supplies this, which is also what keeps
   * the SCIM section off the other route that renders this form.
   */
  scimEnabled?: boolean;
  scimTokens?: ScimTokenItem[];
}

export const EditGeneralWorkspaceSettingsFormSchema = (
  personalOrg: boolean = false
) =>
  z.object({
    id: z.string(),
    name: personalOrg
      ? z.string().optional()
      : z.string().min(2, "validation.editForm.nameIsRequired"),
    logo: z.any().optional(),
    currency: z.custom<Currency>(),
    qrIdDisplayPreference: z.custom<QrIdDisplayPreference>(),
    showShelfBranding: z
      .union([z.literal("on"), z.literal("off"), z.undefined()])
      .transform((value) => {
        if (value === undefined) return undefined;
        return value === "on";
      })
      .optional(),
    showQrCodesOnPdfs: z
      .union([z.literal("on"), z.literal("off"), z.undefined()])
      .transform((value) => {
        if (value === undefined) return undefined;
        return value === "on";
      })
      .optional(),
  });

export const WorkspaceEditForms = ({
  name,
  currency,
  qrIdDisplayPreference,
  className,
  scimEnabled,
  scimTokens,
}: Props) => (
  <div className={tw("flex flex-col gap-3", className)}>
    <WorkspaceGeneralEditForms
      name={name}
      currency={currency}
      qrIdDisplayPreference={qrIdDisplayPreference}
    />
    <WorkspacePermissionsEditForm />
    <WorkspaceSSOEditForm />
    <WorkspaceScimTokensSection
      scimEnabled={scimEnabled}
      scimTokens={scimTokens}
    />
  </div>
);

const WorkspaceGeneralEditForms = ({
  name,
  currency,
  qrIdDisplayPreference,
  className,
}: Props) => {
  const { t } = useTranslation();
  const { organization, isPersonalWorkspace, canHideShelfBranding } =
    useLoaderData<typeof loader>();

  // Focus the Name input on mount, but skip it when the field is disabled
  // (personal workspaces don't allow renaming). Arriving via a section anchor
  // (e.g. /settings/general#transfer-ownership) no longer needs a guard here:
  // useAutoFocus focuses with `preventScroll`, so the anchor scroll survives.
  const nameInputRef = useAutoFocus<HTMLInputElement>({
    when: !isPersonalWorkspace,
  });

  const schema = EditGeneralWorkspaceSettingsFormSchema(isPersonalWorkspace);
  const zo = useZorm("NewQuestionWizardScreen", schema);
  const fetcher = useFetcher({ key: "general" });
  const disabled = useDisabled(fetcher);
  const fileError = useAtomValue(fileErrorAtom);
  const [, updateTitle] = useAtom(updateDynamicTitleAtom);

  const fetcherError = (
    fetcher.data as
      | {
          error?: {
            message: string;
            additionalData?: { field?: string };
          };
        }
      | undefined
  )?.error;

  const imageError =
    (fetcherError?.additionalData?.field === "image"
      ? fetcherError.message
      : undefined) ?? fileError;

  return (
    <fetcher.Form
      ref={zo.ref}
      method="post"
      className="flex  flex-col gap-2"
      encType="multipart/form-data"
    >
      <Card className={tw("my-0", className)}>
        <div className="mb-6">
          <h3 className="text-text-lg font-semibold">
            {t("settings.editForm.general")}
          </h3>
          <p className="text-sm text-gray-600">
            {t("settings.editForm.manageGeneralWorkspaceSettings")}
          </p>
        </div>
        <input type="hidden" value={organization.id} name="id" />

        <FormRow
          rowLabel={t("settings.editForm.name2")}
          className="border-b-0 pb-[10px] pt-0"
          required={zodFieldIsRequired(schema.shape.name)}
        >
          <Input
            ref={nameInputRef}
            label={t("settings.editForm.name2")}
            hideLabel
            name={zo.fields.name()}
            disabled={isPersonalWorkspace || disabled}
            error={zo.errors.name()?.message}
            onChange={updateTitle}
            className="w-full"
            defaultValue={name || undefined}
            placeholder=""
            required={!isPersonalWorkspace}
          />
        </FormRow>

        <FormRow
          rowLabel={t("settings.editForm.mainImage")}
          className="border-b-0"
        >
          <WorkspaceLogoField
            imageId={organization.imageId}
            updatedAt={organization.updatedAt}
            error={imageError}
          />
        </FormRow>

        <div>
          <FormRow
            rowLabel={t("settings.editForm.currency")}
            className={"border-b-0"}
            subHeading={t("settings.editForm.chooseTheCurrencyForYour")}
          >
            <InnerLabel hideLg>{t("settings.editForm.currency")}</InnerLabel>
            <CurrencySelector
              defaultValue={currency || "USD"}
              name={zo.fields.currency()}
            />
          </FormRow>
        </div>

        <div>
          <FormRow
            rowLabel={t("settings.editForm.preferredDisplayCode")}
            className={"border-b-0"}
            subHeading={
              <div className="space-y-2 text-gray-600">
                <p>{t("settings.editForm.pickWhichCodeIsShown")}</p>
                <p>
                  <Trans
                    t={t}
                    i18nKey="settings.editForm.needAnExceptionForOne"
                    components={[<strong key="slot0" />]}
                  />
                </p>
                <p className="text-xs text-gray-500">
                  {t("settings.editForm.qrAndSamAlwaysAvailable")}{" "}
                  {organization.barcodesEnabled
                    ? t("settings.editForm.barcodeTypeOptionsAreUnlocked")
                    : t("settings.editForm.barcodeTypeOptionsUnlockWith")}{" "}
                  {t("settings.editForm.preferredTypeFallback")}
                </p>
              </div>
            }
          >
            <InnerLabel hideLg>
              {t("settings.editForm.preferredDisplayCode")}
            </InnerLabel>
            <QrIdDisplayPreferenceSelector
              name={zo.fields.qrIdDisplayPreference()}
              defaultValue={qrIdDisplayPreference || "QR_ID"}
              canUseBarcodes={organization.barcodesEnabled}
            />
          </FormRow>
        </div>

        <FormRow
          rowLabel={t("settings.editForm.labelBranding")}
          className={"border-b-0"}
          subHeading={
            canHideShelfBranding ? (
              <p>{t("settings.editForm.controlWhetherThePoweredBy")}</p>
            ) : (
              <p>
                <Trans
                  t={t}
                  i18nKey="settings.editForm.thisIsAPremiumFeature"
                  components={[
                    <Button
                      key="slot0"
                      variant="link"
                      className="inline text-xs"
                      to="/account-details/subscription"
                    />,
                  ]}
                />
              </p>
            )
          }
        >
          <div className="flex items-center gap-3">
            <input
              type="hidden"
              name={zo.fields.showShelfBranding()}
              value="off"
            />
            <Switch
              id="showShelfBranding"
              name={zo.fields.showShelfBranding()}
              defaultChecked={organization.showShelfBranding ?? true}
              disabled={!canHideShelfBranding}
              aria-labelledby="showShelfBranding-label"
              aria-describedby="showShelfBranding-desc"
            />
            <div>
              <label
                id="showShelfBranding-label"
                htmlFor="showShelfBranding"
                className={tw(
                  "cursor-pointer text-[14px] font-medium",
                  canHideShelfBranding ? "text-gray-700" : "text-gray-400"
                )}
              >
                {t("settings.editForm.displayShelfBrandingOnLabels")}
              </label>
              <p
                id="showShelfBranding-desc"
                className="text-[14px] text-gray-600"
              >
                {t("settings.editForm.toggleShelfBrandingOnDownloadable")}
              </p>
            </div>
          </div>
        </FormRow>

        <FormRow
          rowLabel={t("settings.editForm.codeImagesOnPdfs")}
          className={"border-b-0"}
          subHeading={
            <p>{t("settings.editForm.controlWhetherEachItemsCode")}</p>
          }
        >
          <div className="flex items-center gap-3">
            <input
              type="hidden"
              name={zo.fields.showQrCodesOnPdfs()}
              value="off"
            />
            <Switch
              id="showQrCodesOnPdfs"
              name={zo.fields.showQrCodesOnPdfs()}
              defaultChecked={organization.showQrCodesOnPdfs ?? true}
              aria-labelledby="showQrCodesOnPdfs-label"
              aria-describedby="showQrCodesOnPdfs-desc"
            />
            <div>
              <label
                id="showQrCodesOnPdfs-label"
                htmlFor="showQrCodesOnPdfs"
                className="cursor-pointer text-[14px] font-medium text-gray-700"
              >
                {t("settings.editForm.printCodeImagesOnPdfs")}
              </label>
              <p
                id="showQrCodesOnPdfs-desc"
                className="text-[14px] text-gray-600"
              >
                {t("settings.editForm.printsTheSameCodeAs")}
              </p>
            </div>
          </div>
        </FormRow>

        <div className="text-right">
          <Button
            type="submit"
            disabled={disabled}
            value="general"
            name="intent"
          >
            {disabled ? <Spinner /> : t("settings.editForm.save")}
          </Button>
        </div>
      </Card>
    </fetcher.Form>
  );
};

export const EditWorkspacePermissionsSettingsFormSchema = () =>
  z.object({
    id: z.string(),
    selfServiceCanSeeCustody: z
      .string()
      .transform((val) => val === "on")
      .default("false"),
    selfServiceCanSeeBookings: z
      .string()
      .transform((value) => value === "on")
      .default("false"),
    baseUserCanSeeCustody: z
      .string()
      .transform((value) => value === "on")
      .default("false"),
    baseUserCanSeeBookings: z
      .string()
      .transform((value) => value === "on")
      .default("false"),
  });

const WorkspacePermissionsEditForm = ({ className }: Props) => {
  const { t } = useTranslation();
  const { organization } = useLoaderData<typeof loader>();
  const fetcher = useFetcher({ key: "permissions" });
  const schema = EditWorkspacePermissionsSettingsFormSchema();
  const zo = useZorm("NewQuestionWizardScreen", schema);
  const disabled = useDisabled(fetcher);

  return organization.type === OrganizationType.TEAM ? (
    <fetcher.Form ref={zo.ref} method="post" className="flex flex-col gap-2">
      <Card className={tw("my-0 w-full", className)}>
        <div className="border-b pb-5">
          <h3 className="text-text-lg font-semibold">
            {t("settings.editForm.permissions")}
          </h3>
          <p className="text-sm text-gray-600">
            <Trans
              t={t}
              i18nKey="settings.editForm.adjustSpecificPermissionsFor0"
              components={[<b key="slot0" />, <b key="slot1" />]}
            />
          </p>
        </div>
        <input type="hidden" value={organization.id} name="id" />

        <h4 className="mt-5 text-text-md">
          {t("settings.editForm.selfServiceUsers")}
        </h4>
        <FormRow
          rowLabel={t("settings.editForm.viewCustody")}
          subHeading={
            <div>
              <Trans
                t={t}
                i18nKey="settings.editForm.allow0SelfService0"
                components={[<b key="slot0" />, <b key="slot1" />]}
              />
            </div>
          }
          className="border-b-0 pb-[10px]"
          required
        >
          <div className="flex flex-col items-center gap-2">
            <Switch
              name={zo.fields.selfServiceCanSeeCustody()}
              id="selfServiceCustody"
              disabled={disabled}
              defaultChecked={organization.selfServiceCanSeeCustody}
            />
            <label
              htmlFor={`selfServiceCustody`}
              className=" hidden text-gray-500"
            >
              {t("settings.editForm.allow")}
            </label>
          </div>
        </FormRow>

        <FormRow
          rowLabel={t("settings.editForm.viewBookings")}
          subHeading={
            <div>
              <Trans
                t={t}
                i18nKey="settings.editForm.allow0SelfService02"
                components={[<b key="slot0" />, <b key="slot1" />]}
              />
            </div>
          }
          className="border-b-0 pb-[10px]"
          required
        >
          <div className="flex flex-col items-center gap-2">
            <Switch
              name={zo.fields.selfServiceCanSeeBookings()}
              id="selfServiceBookings"
              disabled={disabled}
              defaultChecked={organization.selfServiceCanSeeBookings}
            />
            <label
              htmlFor={`selfServiceBookings`}
              className=" hidden text-gray-500"
            >
              {t("settings.editForm.allow")}
            </label>
          </div>
        </FormRow>

        <h4 className="border-t pt-5 text-text-md">
          {t("settings.editForm.baseUsers")}
        </h4>
        <FormRow
          rowLabel={t("settings.editForm.viewCustody")}
          subHeading={
            <div>
              <Trans
                t={t}
                i18nKey="settings.editForm.allow0Base0Users"
                components={[<b key="slot0" />, <b key="slot1" />]}
              />
            </div>
          }
          className="border-b-0 pb-[10px]"
          required
        >
          <div className="flex flex-col items-center gap-2">
            <Switch
              name={zo.fields.baseUserCanSeeCustody()}
              id="baseUserCustody"
              disabled={disabled}
              defaultChecked={organization.baseUserCanSeeCustody}
            />
            <label
              htmlFor={`baseUserCustody`}
              className=" hidden text-gray-500"
            >
              {t("settings.editForm.allow")}
            </label>
          </div>
        </FormRow>

        <FormRow
          rowLabel={t("settings.editForm.viewBookings")}
          subHeading={
            <div>
              <Trans
                t={t}
                i18nKey="settings.editForm.allow0Base0Users2"
                components={[<b key="slot0" />, <b key="slot1" />]}
              />
            </div>
          }
          className="border-b-0 pb-[10px]"
          required
        >
          <div className="flex flex-col items-center gap-2">
            <Switch
              name={zo.fields.baseUserCanSeeBookings()}
              id="baseUserBookings"
              disabled={disabled}
              defaultChecked={organization.baseUserCanSeeBookings}
            />
            <label
              htmlFor={`baseUserBookings`}
              className=" hidden text-gray-500"
            >
              {t("settings.editForm.allow")}
            </label>
          </div>
        </FormRow>

        <div className="text-right">
          <Button
            type="submit"
            disabled={disabled}
            name="intent"
            value="permissions"
          >
            {disabled ? <Spinner /> : t("settings.editForm.save")}
          </Button>
        </div>
      </Card>
    </fetcher.Form>
  ) : null;
};

/**
 * Schema for the workspace SSO settings form.
 *
 * Group mappings are intentionally individually optional: a workspace only
 * needs to map the roles it actually uses. The auth-side role resolver
 * (`getRoleFromGroupId`) and SSO user provisioning evaluate each mapped group
 * independently, so a single mapping is enough for SSO to work.
 *
 * When SSO is enabled we still require **at least one** group to be mapped —
 * otherwise the configuration is a no-op that silently grants no access. That
 * cross-field rule is enforced via `superRefine` and surfaced on the first
 * (Administrator) field.
 *
 * @param sso - Whether SSO is enabled for the workspace. When false, all group
 *   fields are optional and the "at least one" rule is skipped.
 */
export const EditWorkspaceSSOSettingsFormSchema = (sso: boolean = false) =>
  z
    .object({
      id: z.string(),
      adminGroupId: z.string().optional(),
      managerGroupId: z.string().optional(),
      selfServiceGroupId: z.string().optional(),
      baseUserGroupId: z.string().optional(),
    })
    .superRefine((data, ctx) => {
      if (!sso) return;

      /* Every group-id column counts, so a workspace that maps only one role
         (whichever it is) passes. */
      const hasAtLeastOneGroup = (
        Object.keys(SSO_GROUP_ROLE) as SsoGroupField[]
      ).some((field) => {
        const value = data[field];
        return value != null && value.trim().length > 0;
      });

      if (!hasAtLeastOneGroup) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          message: "validation.editForm.mapAtLeastOneGroup",
          path: ["adminGroupId"],
        });
      }
    });

const WorkspaceSSOEditForm = ({ className }: Props) => {
  const { t } = useTranslation();
  const { organization } = useLoaderData<typeof loader>();
  const { ownsWorkspace: isOwner } = useRoleAccess();
  const fetcher = useFetcher({ key: "sso" });
  const schema = EditWorkspaceSSOSettingsFormSchema(organization.enabledSso);
  const zo = useZorm("NewQuestionWizardScreen", schema);
  const disabled = useDisabled(fetcher);

  /**
   * Server-side validation errors, surfaced as a fallback in case client-side
   * validation is bypassed. The SSO form submits via a fetcher, so we read the
   * error off `fetcher.data` rather than `useActionData`.
   */
  const validationErrors = getValidationErrors<typeof schema>(
    (fetcher.data as DataOrErrorResponse | undefined)?.error
  );

  return isOwner && organization.enabledSso && organization.ssoDetails ? (
    <fetcher.Form ref={zo.ref} method="post" className="flex flex-col gap-2">
      <Card className={tw("my-0 ", className)}>
        <div className=" border-b pb-5">
          <h2 className=" text-[18px] font-semibold">
            {t("settings.editForm.ssoDetails")}
          </h2>
          <p>{t("settings.editForm.thisWorkspaceHasSsoEnabled")}</p>
        </div>
        <input type="hidden" value={organization.id} name="id" />

        {/* Group identifiers differ per identity provider, and the field
            stores whatever the IdP returns in the user's `groups` attribute.
            Spell out the convention so owners don't paste the wrong value. */}
        <div className="rounded border border-gray-200 bg-gray-50 p-3 text-[14px] text-gray-600">
          <p>
            <Trans
              t={t}
              i18nKey="settings.editForm.mapYourIdentityProvidersGroups"
              components={[<b key="slot0" />]}
            />
          </p>
          <p className="mt-2">
            <Trans
              t={t}
              i18nKey="settings.editForm.enterTheValueSYour"
              components={[
                <b key="slot0" />,
                <b key="slot1" />,
                <b key="slot2" />,
                <b key="slot3" />,
                <b key="slot4" />,
                <b key="slot5" />,
                <b key="slot6" />,
                <b key="slot7" />,
                <b key="slot8" />,
                <b key="slot9" />,
                <b key="slot10" />,
                <b key="slot11" />,
              ]}
            />
          </p>
          <p className="mt-2">
            <Trans
              t={t}
              i18nKey="settings.editForm.eachFieldAccepts0One"
              components={[<b key="slot0" />, <b key="slot1" />]}
            />
          </p>
        </div>

        <FormRow
          rowLabel={t("settings.editForm.ssoDomain")}
          className="border-b-0 pb-[10px]"
          subHeading={t("settings.editForm.theDomainThatThisWorkspace")}
          required
        >
          <Input
            label={t("settings.editForm.ssoDomain")}
            hideLabel
            disabled={true}
            className="disabled w-full"
            defaultValue={organization.ssoDetails.domain}
            required
          />
        </FormRow>

        <FormRow
          rowLabel={t("settings.editForm.administratorRoleGroup")}
          subHeading={
            <div>
              <Trans
                t={t}
                i18nKey="settings.editForm.theGroupIdentifierThatShould"
                components={[<b key="slot0" />]}
              />
            </div>
          }
          className="border-b-0 pb-[10px]"
        >
          <Input
            label={t("settings.editForm.administratorRoleGroup")}
            hideLabel
            className="w-full"
            name={zo.fields.adminGroupId()}
            error={
              validationErrors?.adminGroupId?.message ||
              zo.errors.adminGroupId()?.message
            }
            defaultValue={organization.ssoDetails.adminGroupId || undefined}
          />
        </FormRow>

        <FormRow
          rowLabel={t("settings.editForm.managerRoleGroup")}
          subHeading={
            <div>
              <Trans
                t={t}
                i18nKey="settings.editForm.theGroupIdentifierThatShould2"
                components={[<b key="slot0" />]}
              />
            </div>
          }
          className="border-b-0 pb-[10px]"
        >
          <Input
            label={t("settings.editForm.managerRoleGroup")}
            hideLabel
            className="w-full"
            name={zo.fields.managerGroupId()}
            error={
              validationErrors?.managerGroupId?.message ||
              zo.errors.managerGroupId()?.message
            }
            defaultValue={organization.ssoDetails.managerGroupId || undefined}
          />
        </FormRow>

        <FormRow
          rowLabel={t("settings.editForm.selfServiceRoleGroup")}
          subHeading={
            <div>
              <Trans
                t={t}
                i18nKey="settings.editForm.theGroupIdentifierThatShould3"
                components={[<b key="slot0" />]}
              />
            </div>
          }
          className="border-b-0 pb-[10px]"
        >
          <Input
            label={t("settings.editForm.selfServiceRoleGroup")}
            hideLabel
            name={zo.fields.selfServiceGroupId()}
            error={
              validationErrors?.selfServiceGroupId?.message ||
              zo.errors.selfServiceGroupId()?.message
            }
            defaultValue={
              organization.ssoDetails.selfServiceGroupId || undefined
            }
            className="w-full"
          />
        </FormRow>
        <FormRow
          rowLabel={t("settings.editForm.baseUserRoleGroup")}
          subHeading={
            <div>
              <Trans
                t={t}
                i18nKey="settings.editForm.theGroupIdentifierThatShould4"
                components={[<b key="slot0" />]}
              />
            </div>
          }
          className="border-b-0 pb-[10px]"
        >
          <Input
            label={t("settings.editForm.baseUserRoleGroup")}
            hideLabel
            name={zo.fields.baseUserGroupId()}
            error={
              validationErrors?.baseUserGroupId?.message ||
              zo.errors.baseUserGroupId()?.message
            }
            defaultValue={organization.ssoDetails.baseUserGroupId || undefined}
            className="w-full"
          />
        </FormRow>
        <div className="text-right">
          <Button type="submit" disabled={disabled} name="intent" value="sso">
            {disabled ? <Spinner /> : t("settings.editForm.save")}
          </Button>
        </div>
      </Card>
    </fetcher.Form>
  ) : null;
};

const WorkspaceScimTokensSection = ({
  scimEnabled,
  scimTokens,
  className,
}: {
  scimEnabled?: boolean;
  scimTokens?: ScimTokenItem[];
  className?: string;
}) => {
  const { t } = useTranslation();
  const { organization } = useLoaderData<typeof loader>();
  const { ownsWorkspace: isOwner } = useRoleAccess();
  const generateFetcher = useFetcher({ key: "generateScimToken" });
  const deleteFetcher = useFetcher({ key: "deleteScimToken" });
  const generateDisabled = useDisabled(generateFetcher);
  const [revealedToken, setRevealedToken] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [dismissedToken, setDismissedToken] = useState<string | null>(null);
  const [tokenToDelete, setTokenToDelete] = useState<ScimTokenItem | null>(
    null
  );
  const labelInputRef = useRef<HTMLInputElement>(null);

  // Extract the raw token from the generate action response
  const generateData = generateFetcher.data as
    | { rawToken?: string }
    | undefined;
  const newToken = generateData?.rawToken;

  // Show dialog when a new token is generated (but not if already dismissed)
  useEffect(() => {
    if (newToken && newToken !== revealedToken && newToken !== dismissedToken) {
      setRevealedToken(newToken);
      setCopied(false);
      if (labelInputRef.current) {
        labelInputRef.current.value = "";
      }
    }
  }, [newToken, revealedToken, dismissedToken]);

  const handleCopy = useCallback(() => {
    if (revealedToken) {
      void navigator.clipboard.writeText(revealedToken);
      setCopied(true);
    }
  }, [revealedToken]);

  if (
    !scimEnabled ||
    !isOwner ||
    !organization.enabledSso ||
    !organization.ssoDetails
  ) {
    return null;
  }

  return (
    <>
      <Card className={tw("my-0", className)}>
        <div className="border-b pb-5">
          <h2 className="text-[18px] font-semibold">
            {t("settings.editForm.scimProvisioning")}
          </h2>
          <p className="text-sm text-gray-600">
            {t("settings.editForm.manageBearerTokensForScim")}
          </p>
        </div>

        {/* Token list */}
        {scimTokens && scimTokens.length > 0 ? (
          <div className="mt-4">
            <table className="w-full text-left text-sm">
              <thead>
                <tr className="border-b text-xs text-gray-500">
                  <th className="pb-2 font-medium">
                    {t("settings.editForm.label")}
                  </th>
                  <th className="pb-2 font-medium">
                    {t("settings.editForm.created")}
                  </th>
                  <th className="pb-2 font-medium">
                    {t("settings.editForm.lastUsed")}
                  </th>
                  <th className="pb-2 text-right font-medium">
                    {t("settings.editForm.actions")}
                  </th>
                </tr>
              </thead>
              <tbody>
                {scimTokens.map((token) => (
                  <tr key={token.id} className="border-b last:border-b-0">
                    <td className="py-3 font-medium">{token.label}</td>
                    <td className="py-3 text-gray-600">
                      <DateS date={token.createdAt} />
                    </td>
                    <td className="py-3 text-gray-600">
                      {token.lastUsedAt ? (
                        <DateS date={token.lastUsedAt} />
                      ) : (
                        <span className="text-gray-400">
                          {t("settings.editForm.never")}
                        </span>
                      )}
                    </td>
                    <td className="py-3 text-right">
                      <Button
                        type="button"
                        variant="secondary"
                        className="text-error-500 hover:text-error-600"
                        onClick={() => setTokenToDelete(token)}
                      >
                        {t("settings.editForm.delete")}
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <p className="mt-4 text-sm text-gray-500">
            {t("settings.editForm.noActiveScimTokensGenerate")}
          </p>
        )}

        {/* Generate form */}
        <generateFetcher.Form method="post" className="mt-4 flex gap-2">
          <Input
            ref={labelInputRef}
            label={t("settings.editForm.tokenLabel")}
            hideLabel
            name="label"
            placeholder={t("settings.editForm.tokenLabelEGEntra")}
            className="flex-1"
            required
          />
          <Button
            type="submit"
            name="intent"
            value="generateScimToken"
            disabled={generateDisabled}
          >
            {generateDisabled ? (
              <Spinner />
            ) : (
              t("settings.editForm.generateToken")
            )}
          </Button>
        </generateFetcher.Form>
      </Card>

      {/* Delete confirmation dialog */}
      <AlertDialog
        open={!!tokenToDelete}
        onOpenChange={(open) => {
          if (!open) setTokenToDelete(null);
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("settings.editForm.deleteScimToken")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.editForm.areYouSureYouWant", {
                label: tokenToDelete?.label,
              })}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <Button
              type="button"
              variant="secondary"
              onClick={() => setTokenToDelete(null)}
            >
              {t("settings.editForm.cancel")}
            </Button>
            <Button
              type="button"
              variant="primary"
              className="bg-error-500 hover:bg-error-600"
              onClick={async () => {
                if (tokenToDelete) {
                  await deleteFetcher.submit(
                    { intent: "deleteScimToken", tokenId: tokenToDelete.id },
                    { method: "post" }
                  );
                  setTokenToDelete(null);
                }
              }}
            >
              {t("settings.editForm.delete")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>

      {/* Token reveal dialog */}
      <AlertDialog
        open={!!revealedToken}
        onOpenChange={(open) => {
          if (!open) {
            setDismissedToken(revealedToken);
            setRevealedToken(null);
          }
        }}
      >
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t("settings.editForm.scimTokenGenerated")}
            </AlertDialogTitle>
            <AlertDialogDescription>
              {t("settings.editForm.copyThisTokenNowIt")}
            </AlertDialogDescription>
          </AlertDialogHeader>
          <div className="my-2">
            <code className="block break-all rounded border bg-gray-50 p-3 text-sm">
              {revealedToken}
            </code>
          </div>
          <AlertDialogFooter>
            <Button type="button" variant="secondary" onClick={handleCopy}>
              {copied
                ? t("settings.editForm.copied")
                : t("settings.editForm.copyToClipboard")}
            </Button>
            <Button
              type="button"
              onClick={() => {
                setDismissedToken(revealedToken);
                setRevealedToken(null);
              }}
            >
              {t("settings.editForm.done")}
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </>
  );
};
