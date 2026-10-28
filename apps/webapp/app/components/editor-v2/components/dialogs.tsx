import type { ChangeEvent } from "react";

import { useTranslation } from "react-i18next";
import { Button } from "~/components/shared/button";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from "~/components/shared/modal";

import type { LinkDialogState, RawBlockDialogState } from "../types";

interface LinkDialogProps {
  state: LinkDialogState;
  onClose: () => void;
  onHrefChange: (href: string) => void;
  onApply: () => void;
}

export function LinkDialog({
  state,
  onClose,
  onHrefChange,
  onApply,
}: LinkDialogProps) {
  const { t } = useTranslation();
  return (
    <AlertDialog
      open={state.open}
      onOpenChange={(open) => (open ? null : onClose())}
    >
      <AlertDialogContent>
        <AlertDialogHeader>
          <AlertDialogTitle>{t("shared.dialogs.editLink")}</AlertDialogTitle>
          <AlertDialogDescription>
            {t("shared.dialogs.enterTheUrlForThe")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <label className="block text-sm font-medium text-gray-700">
            {t("shared.dialogs.url")}
            <input
              type="url"
              value={state.href}
              onChange={(event: ChangeEvent<HTMLInputElement>) =>
                onHrefChange(event.target.value)
              }
              className="mt-1 w-full rounded border border-gray-300 px-2 py-1 text-[16px] focus:border-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-200"
              placeholder="https://example.com"
            />
          </label>
        </div>
        <AlertDialogFooter className="gap-2">
          <AlertDialogCancel asChild>
            <Button variant="secondary" type="button">
              {t("shared.dialogs.cancel")}
            </Button>
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button type="button" onClick={onApply} className={"ml-0"}>
              {t("shared.dialogs.apply")}
            </Button>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}

interface RawBlockDialogProps {
  state: RawBlockDialogState;
  onClose: () => void;
  onChange: (raw: string) => void;
  onSave: () => void;
}

export function RawBlockDialog({
  state,
  onClose,
  onChange,
  onSave,
}: RawBlockDialogProps) {
  const { t } = useTranslation();
  return (
    <AlertDialog
      open={state.open}
      onOpenChange={(open) => (open ? null : onClose())}
    >
      <AlertDialogContent className="max-w-2xl">
        <AlertDialogHeader>
          <AlertDialogTitle>
            {t("shared.dialogs.editRawMarkdocBlock")}
          </AlertDialogTitle>
          <AlertDialogDescription>
            {t("shared.dialogs.unsupportedMarkdocContentIsPreserved")}
          </AlertDialogDescription>
        </AlertDialogHeader>
        <div className="space-y-3">
          <textarea
            className="h-48 w-full rounded border border-gray-300 p-2 font-mono text-sm focus:border-gray-500 focus:outline-none focus:ring-2 focus:ring-gray-200"
            value={state.raw}
            onChange={(event: ChangeEvent<HTMLTextAreaElement>) =>
              onChange(event.target.value)
            }
          />
        </div>
        <AlertDialogFooter>
          <AlertDialogCancel asChild>
            <Button variant="secondary" type="button">
              {t("shared.dialogs.cancel")}
            </Button>
          </AlertDialogCancel>
          <AlertDialogAction asChild>
            <Button type="button" onClick={onSave}>
              {t("shared.dialogs.saveRawBlock")}
            </Button>
          </AlertDialogAction>
        </AlertDialogFooter>
      </AlertDialogContent>
    </AlertDialog>
  );
}
