import { useRef, useState } from "react";
import type { ChangeEvent } from "react";
import { parseFormData } from "@remix-run/form-data-parser";
import { Trans, useTranslation } from "react-i18next";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data, useFetcher } from "react-router";
import Input from "~/components/forms/input";
import { UserIcon } from "~/components/icons/library";
import { Button } from "~/components/shared/button";
import {
  AlertDialog,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "~/components/shared/modal";
import { WarningBox } from "~/components/shared/warning-box";
import type { CreateAssetFromContentImportPayload } from "~/modules/asset/types";
import { createTeamMemberIfNotExists } from "~/modules/team-member/service.server";
import styles from "~/styles/layout/custom-modal.css?url";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { makeShelfError } from "~/utils/error";
import { isFormProcessing } from "~/utils/form";
import { payload, error } from "~/utils/http.server";
import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";
import { requirePermission } from "~/utils/roles.server";
import { assertUserCanImportNRM } from "~/utils/subscription.server";

export const meta = () => [{ title: appendToMetaTitle("Import team members") }];

export async function loader({ context, request }: LoaderFunctionArgs) {
  const authSession = context.getSession();
  const { userId } = authSession;

  try {
    const { organizationId, organizations } = await requirePermission({
      userId,
      request,
      entity: PermissionEntity.nonRegisteredMember,
      action: PermissionAction.import,
    });
    await assertUserCanImportNRM({ organizationId, organizations });

    return payload({
      showModal: true,
    });
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    throw data(error(reason), { status: reason.status });
  }
}

export async function action({ context, request }: ActionFunctionArgs) {
  const authSession = context.getSession();
  const { userId } = authSession;

  try {
    const { organizationId, organizations } = await requirePermission({
      userId,
      request,
      entity: PermissionEntity.nonRegisteredMember,
      action: PermissionAction.import,
    });

    // Subscription assertion and form data parsing are independent — run in parallel
    const [, formData] = await Promise.all([
      assertUserCanImportNRM({ organizationId, organizations }),
      // Files are automatically stored in memory with parseFormData
      parseFormData(request),
    ]);

    const csvFile = formData.get("file") as File;
    const text = await csvFile.text();
    const memberNames = text.split(",").map((name) => name.trim());

    // Transform member names into format expected by createTeamMemberIfNotExists
    const importData: CreateAssetFromContentImportPayload[] = memberNames.map(
      (name) => ({
        key: "", // Required by type but unused
        title: "", // Required by type but unused
        tags: [], // Required by type but unused
        custodian: name,
      })
    );

    await createTeamMemberIfNotExists({
      data: importData,
      organizationId,
    });

    return payload({ success: true });
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    return data(error(reason), { status: reason.status });
  }
}

export function links() {
  return [{ rel: "stylesheet", href: styles }];
}

export default function ImportNRMs() {
  const { t } = useTranslation();
  return (
    <>
      <div className="modal-content-wrapper">
        <div className="mb-4 inline-flex size-8 items-center justify-center  rounded-full bg-primary-100 p-2 text-primary-600">
          <UserIcon />
        </div>
        <div className="mb-5">
          <h4>
            {t("settings.settingsTeamNrmImportMembers.importTeamMembers")}
          </h4>
          <p>
            {t("settings.settingsTeamNrmImportMembers.teamMembersJustHave1")}
            <br />
            <ul className="list-inside list-disc pl-4">
              <li>
                {t(
                  "settings.settingsTeamNrmImportMembers.namesWhichAreAlreadyIn"
                )}
              </li>
              <li>
                {t(
                  "settings.settingsTeamNrmImportMembers.duplicatesWillBeSkipped"
                )}
              </li>
            </ul>
            <WarningBox className="my-2">
              {t(
                "settings.settingsTeamNrmImportMembers.importIsFinalAndCannot"
              )}
            </WarningBox>
          </p>
        </div>
        <ImportForm />
      </div>
    </>
  );
}

function ImportForm() {
  const { t } = useTranslation();
  const [agreed, setAgreed] = useState<"I AGREE" | "">("");
  const formRef = useRef<HTMLFormElement>(null);
  const fetcher = useFetcher<typeof action>();

  const { data, state } = fetcher;
  const disabled = isFormProcessing(state) || agreed !== "I AGREE";
  const isSuccessful = data && !data.error && data.success;

  /** We use a controlled field for the file, because of the confirmation dialog we have.
   * That way we can disabled the confirmation dialog button until a file is selected
   */
  const [selectedFile, setSelectedFile] = useState<File | null>(null);
  const handleFileSelect = (event: ChangeEvent<HTMLInputElement>) => {
    const selectedFile = event?.target?.files?.[0];
    if (selectedFile) {
      setSelectedFile(selectedFile);
    }
  };
  return (
    <fetcher.Form
      className="mt-4"
      method="post"
      ref={formRef}
      encType="multipart/form-data"
    >
      <Input
        type="file"
        name="file"
        label={t("settings.settingsTeamNrmImportMembers.selectATxtFile")}
        required
        onChange={handleFileSelect}
        accept=".txt"
      />

      <AlertDialog>
        <AlertDialogTrigger asChild>
          <Button
            type="button"
            title={t("settings.settingsTeamNrmImportMembers.confirmNrmImport")}
            disabled={!selectedFile}
            className="mt-4 w-full"
          >
            {t(
              "settings.settingsTeamNrmImportMembers.confirmNonRegisteredMembersImport"
            )}
          </Button>
        </AlertDialogTrigger>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>
              {t(
                "settings.settingsTeamNrmImportMembers.confirmNonRegisteredMembersImport"
              )}
            </AlertDialogTitle>
            {!isSuccessful ? (
              <>
                <AlertDialogDescription>
                  <Trans
                    t={t}
                    i18nKey="settings.settingsTeamNrmImportMembers.youNeedToType0"
                    components={[<b key="slot0" />]}
                  />
                </AlertDialogDescription>
                <Input
                  type="text"
                  label={t(
                    "settings.settingsTeamNrmImportMembers.confirmation"
                  )}
                  name="agree"
                  value={agreed}
                  onChange={(e) => setAgreed(e.target.value as any)}
                  placeholder={t(
                    "settings.settingsTeamNrmImportMembers.iAgree2"
                  )}
                  pattern="^I AGREE$" // We use a regex to make sure the user types the exact string
                  required
                />
              </>
            ) : null}
          </AlertDialogHeader>
          {data?.error ? (
            <div>
              <b className="text-red-500">{data.error.message}</b>
              <p>
                {t(
                  "settings.settingsTeamNrmImportMembers.pleaseFixYourTxtFile"
                )}
              </p>
            </div>
          ) : null}

          {isSuccessful ? (
            <div>
              <b className="text-green-500">
                {t("settings.settingsTeamNrmImportMembers.success")}
              </b>
              <p>
                {t(
                  "settings.settingsTeamNrmImportMembers.yourNonRegisteredMembersHave"
                )}
              </p>
            </div>
          ) : null}

          <AlertDialogFooter>
            {isSuccessful ? (
              <Button to="/settings/team/nrm" variant="secondary">
                {t("settings.settingsTeamNrmImportMembers.close")}
              </Button>
            ) : (
              <>
                <AlertDialogCancel asChild>
                  <Button type="button" variant="secondary">
                    {t("settings.settingsTeamNrmImportMembers.cancel")}
                  </Button>
                </AlertDialogCancel>
                <Button
                  type="submit"
                  onClick={() => {
                    // Because we use a Dialog the submit buttons is outside of the form so we submit using the fetcher directly
                    void fetcher.submit(formRef.current);
                  }}
                  disabled={disabled}
                >
                  {isFormProcessing(fetcher.state)
                    ? "Importing..."
                    : t("settings.settingsTeamNrmImportMembers.import")}
                </Button>
              </>
            )}
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </fetcher.Form>
  );
}
