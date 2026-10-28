import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { useLoaderData } from "react-router";
import { useZorm } from "react-zorm";
import z from "zod";
import { selectedBulkItemsCountAtom } from "~/atoms/list";
import { BulkUpdateDialogContent } from "../bulk-update-dialog/bulk-update-dialog";
import { Button } from "../shared/button";

export const BulkRemoveAssetsFromAuditSchema = z.object({
  assetIds: z
    .array(z.string())
    .min(
      1,
      "validation.bulkRemoveAssetsFromAuditDialog.pleaseSelectAtLeastOne"
    ),
});

export default function BulkRemoveAssetsFromAuditDialog() {
  const { t } = useTranslation();
  const zo = useZorm(
    "BulkRemoveAssetsFromAudit",
    BulkRemoveAssetsFromAuditSchema
  );
  const totalSelectedItems = useAtomValue(selectedBulkItemsCountAtom);
  const { session } = useLoaderData<{
    session: { id: string };
  }>();

  return (
    <BulkUpdateDialogContent
      ref={zo.ref}
      type="trash"
      title={t("audits.bulkRemoveAssetsFromAuditDialog.title", {
        count: totalSelectedItems,
      })}
      arrayFieldId="assetIds"
      description={t("audits.bulkRemoveAssetsFromAuditDialog.description", {
        count: totalSelectedItems,
      })}
      actionUrl={`/audits/${session.id}/overview`}
    >
      {({ fetcherError, disabled, handleCloseDialog }) => (
        <>
          <input type="hidden" name="intent" value="bulk-remove-assets" />

          {fetcherError ? (
            <p className="text-sm text-error-500">{fetcherError}</p>
          ) : null}

          <div className="flex gap-3">
            <Button
              type="button"
              variant="secondary"
              width="full"
              disabled={disabled}
              onClick={handleCloseDialog}
            >
              {t("audits.bulkRemoveAssetsFromAuditDialog.cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              width="full"
              disabled={disabled}
              className="border-error-600 bg-error-600 hover:border-error-800 hover:!bg-error-800"
            >
              {t("audits.bulkRemoveAssetsFromAuditDialog.confirm")}
            </Button>
          </div>
        </>
      )}
    </BulkUpdateDialogContent>
  );
}
