import type { Kit } from "@prisma/client";
import { useTranslation } from "react-i18next";
import { useNavigation } from "react-router";
import { isFormProcessing } from "~/utils/form";
import { Form } from "../custom-form";
import Icon from "../icons/icon";
import { Button } from "../shared/button";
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

export default function RemoveKitFromLocation({
  kit,
}: {
  kit: Pick<Kit, "id" | "name">;
}) {
  const { t } = useTranslation();
  const navigation = useNavigation();
  const disabled = isFormProcessing(navigation.state);

  return (
    <AlertDialog>
      <AlertDialogTrigger asChild>
        <Button
          type="button"
          variant="link"
          className="justify-start rounded-sm px-2 py-1.5 text-sm font-medium text-gray-700 outline-none hover:bg-slate-100 hover:text-gray-700"
          width="full"
          icon="trash"
        >
          {t("locations.removeKitFromLocation.remove")}
        </Button>
      </AlertDialogTrigger>

      <AlertDialogContent>
        <AlertDialogHeader>
          <div className="mx-auto md:m-0">
            <span className="flex size-12 items-center justify-center rounded-full bg-error-50 p-2 text-error-600">
              <Icon icon="trash" />
            </span>
          </div>
          <AlertDialogTitle>
            {t("locations.removeKitFromLocation.removeFromLocation", {
              name: kit.name,
            })}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t("locations.removeKitFromLocation.areYouSureYouWant")}
          </AlertDialogDescription>
        </AlertDialogHeader>

        <AlertDialogFooter>
          <div className="flex justify-center gap-2">
            <AlertDialogCancel asChild>
              <Button type="button" variant="secondary">
                {t("locations.removeKitFromLocation.cancel")}
              </Button>
            </AlertDialogCancel>

            <Form method="post">
              <input type="hidden" name="kitId" value={kit.id} />
              <Button
                type="submit"
                name="intent"
                value="removeKit"
                disabled={disabled}
              >
                {t("locations.removeKitFromLocation.remove")}
              </Button>
            </Form>
          </div>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
