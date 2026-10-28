import type { ChangeEvent, ReactElement } from "react";
import { cloneElement, useState } from "react";
import { UploadIcon } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { useNavigate } from "react-router";
import type { z } from "zod";
import useFetcherWithReset from "~/hooks/use-fetcher-with-reset";
import { getAppName } from "~/modules/branding/instance-branding";
import { INVITABLE_ROLES } from "~/modules/invite/roles";
import { isFormProcessing } from "~/utils/form";
import { readImportRowErrors } from "~/utils/import-row-errors";
import { slugify } from "~/utils/slugify";
import { tw } from "~/utils/tw";
import ImportUsersSuccessContent from "./import-users-success-content";
import Input from "../../forms/input";
import { Dialog, DialogPortal } from "../../layout/dialog";
import { Button } from "../../shared/button";
import { ImportRowErrorsTable } from "../../shared/import-row-errors-table";
import { WarningBox } from "../../shared/warning-box";
import When from "../../when/when";
import type { InviteUserFormSchema } from "../invite-user-dialog";

type ImportUsersDialogProps = {
  className?: string;
  trigger?: ReactElement<{ onClick: () => void }>;
};

type ImportUser = z.infer<typeof InviteUserFormSchema>;

export type FetcherData = {
  /** `additionalData` carries the row errors of a refused file. */
  error?: { message?: string; title?: string; additionalData?: unknown };
  success?: boolean;
  inviteSentUsers?: ImportUser[];
  skippedUsers?: ImportUser[];
  extraMessage?: string;
};

export default function ImportUsersDialog({
  className,
  trigger,
}: ImportUsersDialogProps) {
  const { t } = useTranslation();
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [selectedFile, setSelectedFile] = useState<File>();
  const [error, setError] = useState<string>("");

  const navigate = useNavigate();

  const fetcher = useFetcherWithReset<FetcherData>();
  const disabled = isFormProcessing(fetcher.state);

  /** The rows a refused file was refused for, when the server listed them. */
  const { rowErrors, totalRowErrors } = readImportRowErrors(
    fetcher.data?.error?.additionalData
  );

  function openDialog() {
    setIsDialogOpen(true);
  }

  function closeDialog() {
    fetcher.reset();
    setIsDialogOpen(false);
  }

  function handleSelectFile(event: ChangeEvent<HTMLInputElement>) {
    setError("");

    const file = event.target.files?.[0];
    if (file?.type !== "text/csv") {
      setError("Invalid file type. Please select a CSV file.");
      return;
    }

    setSelectedFile(file);
  }

  function goToInvites() {
    void navigate("/settings/team/invites");
    closeDialog();
  }

  return (
    <>
      {trigger ? (
        cloneElement(trigger, { onClick: openDialog })
      ) : (
        // No width/margin classes here on purpose: the actions row that
        // renders this owns the layout (see settings.team.users).
        <Button type="button" variant="secondary" onClick={openDialog}>
          <span className="whitespace-nowrap">
            {t("settings.importUsersDialog.importUsers")}
          </span>
        </Button>
      )}

      <DialogPortal>
        <Dialog
          className={tw(
            "h-[calc(100vh_-_50px)] overflow-auto",
            !fetcher.data?.success && "md:w-[calc(100vw_-_200px)]",
            className
          )}
          open={isDialogOpen}
          onClose={closeDialog}
          title={
            <div className="mt-4 inline-flex items-center justify-center rounded-full border-4 border-solid border-primary-50 bg-primary-100 p-1.5 text-primary">
              <UploadIcon />
            </div>
          }
        >
          {fetcher.data?.success ? (
            <ImportUsersSuccessContent
              data={fetcher.data}
              onClose={closeDialog}
              onViewInvites={goToInvites}
            />
          ) : (
            <div className="px-6 pb-4 pt-2">
              <h3>{t("settings.importUsersDialog.inviteUsersViaCsvUpload")}</h3>
              <p>
                {t("settings.importUsersDialog.inviteMultipleUsersToYour")}{" "}
                <Button
                  variant="link"
                  to="/static/shelf.nu-example-import-users-from-content.csv"
                  target="_blank"
                  download={`${slugify(getAppName())}-example-import-users.csv`}
                >
                  {t("settings.importUsersDialog.downloadOurCsvTemplate")}
                </Button>
              </p>
              <WarningBox className="my-4">
                <>
                  <strong>IMPORTANT</strong>
                  {t("settings.importUsersDialog.useTheProvidedTemplateTo")}
                </>
              </WarningBox>
              <h4>{t("settings.importUsersDialog.baseRulesAndLimitations")}</h4>
              <ul className="list-inside list-disc">
                <li>
                  <Trans
                    t={t}
                    i18nKey="settings.importUsersDialog.youMustUse0Comma"
                    components={[<b key="slot0" />]}
                  />
                </li>
                <li>
                  {t("settings.importUsersDialog.onlyValidRolesAre")}{" "}
                  <b>{INVITABLE_ROLES.join(", ")}</b>.
                </li>
                <li>{t("settings.importUsersDialog.eachRowRepresentsANew")}</li>
                <li>
                  {t("settings.importUsersDialog.invitedUsersWillReceiveAn")}
                </li>
                <li>
                  <Trans
                    t={t}
                    i18nKey="settings.importUsersDialog.text0Optional0YouCan"
                    components={[<b key="slot0" />, <b key="slot1" />]}
                  />
                </li>
              </ul>

              <h4 className="mt-2">
                {t("settings.importUsersDialog.extraConsiderations")}
              </h4>
              <ul className="mb-4 list-inside list-disc">
                <li>{t("settings.importUsersDialog.theFirstRowOfThe")}</li>
                <li>{t("settings.importUsersDialog.theWholeFileIsChecked")}</li>
              </ul>

              <p className="mb-4">
                {t("settings.importUsersDialog.onceYouveUploadedYourFile")}
              </p>

              <fetcher.Form
                action="/api/settings/import-users"
                method="POST"
                encType="multipart/form-data"
              >
                <Input
                  inputType="textarea"
                  label={t("settings.importUsersDialog.enterYourMessageToUser")}
                  name="message"
                  className="mb-2"
                  disabled={disabled}
                  rows={5}
                />

                <Input
                  type="file"
                  name="file"
                  label={t("settings.importUsersDialog.selectACsvFile")}
                  required
                  accept=".csv"
                  className="mb-2"
                  error={error}
                  onChange={handleSelectFile}
                  disabled={disabled}
                />

                <When truthy={!!fetcher?.data?.error}>
                  <p className="mb-2 text-sm  text-error-500">
                    {fetcher.data?.error?.message}
                  </p>
                  {rowErrors ? (
                    <div className="mb-4">
                      <ImportRowErrorsTable
                        rowErrors={rowErrors}
                        totalRowErrors={totalRowErrors}
                      />
                    </div>
                  ) : null}
                </When>

                <Button type="submit" disabled={!selectedFile || disabled}>
                  {t("settings.importUsersDialog.importNow")}
                </Button>
              </fetcher.Form>
            </div>
          )}
        </Dialog>
      </DialogPortal>
    </>
  );
}
