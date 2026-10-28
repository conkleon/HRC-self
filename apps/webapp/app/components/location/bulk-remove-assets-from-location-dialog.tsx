import { useAtomValue } from "jotai";
import { useTranslation } from "react-i18next";
import { useParams } from "react-router";
import { useZorm } from "react-zorm";
import z from "zod";
import { selectedBulkItemsCountAtom } from "~/atoms/list";
import { BulkUpdateDialogContent } from "../bulk-update-dialog/bulk-update-dialog";
import { Button } from "../shared/button";

export const BulkRemoveAssetsFromLocationSchema = z.object({
  assetIds: z
    .array(z.string())
    .min(
      1,
      "validation.bulkRemoveAssetsFromLocationDialog.pleaseSelectAtLeastOne"
    ),
});

export default function BulkRemoveAssetsFromLocationDialog() {
  const { t } = useTranslation();
  const zo = useZorm(
    "BulkRemoveAssetsFromLocation",
    BulkRemoveAssetsFromLocationSchema
  );
  const totalSelectedItems = useAtomValue(selectedBulkItemsCountAtom);
  const { locationId } = useParams<{ locationId: string }>();

  return (
    <BulkUpdateDialogContent
      ref={zo.ref}
      type="trash"
      title={t(
        "locations.bulkRemoveAssetsFromLocationDialog.removeSelectedAssets",
        { totalSelectedItems }
      )}
      arrayFieldId="assetIds"
      description={t(
        "locations.bulkRemoveAssetsFromLocationDialog.areYouSureYouWant",
        { totalSelectedItems }
      )}
      actionUrl={`/locations/${locationId}/assets`}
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
              {t("locations.bulkRemoveAssetsFromLocationDialog.cancel")}
            </Button>
            <Button
              type="submit"
              variant="primary"
              width="full"
              disabled={disabled}
              className="border-error-600 bg-error-600 hover:border-error-800 hover:!bg-error-800"
            >
              {t("locations.bulkRemoveAssetsFromLocationDialog.confirm")}
            </Button>
          </div>
        </>
      )}
    </BulkUpdateDialogContent>
  );
}
