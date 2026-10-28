import { useState, useRef } from "react";
import { CheckCircle2, X } from "lucide-react";
import { Trans, useTranslation } from "react-i18next";
import { Form } from "react-router";
import { AuditImageUploadSection } from "~/components/audit/audit-image-upload-box";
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
import { useDisabled } from "~/hooks/use-disabled";

type CompleteAuditDialogProps = {
  /** Whether the button should be disabled */
  disabled?: boolean;
  /** Audit session name for display */
  auditName: string;
  /** Container for portal rendering */
  portalContainer?: HTMLElement;
  /** Stats for display in confirmation */
  stats: {
    expectedCount: number;
    foundCount: number;
    missingCount: number;
    unexpectedCount: number;
  };
};

/**
 * Dialog component for completing an audit with optional completion note.
 *
 * This component:
 * - Shows a confirmation dialog with audit statistics
 * - Allows user to add an optional text note
 * - Submits with intent="complete-audit"
 * - Dialog closes automatically on redirect after successful submission
 */
export default function CompleteAuditDialog({
  disabled,
  auditName,
  portalContainer,
  stats,
}: CompleteAuditDialogProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const textareaRef = useRef<HTMLTextAreaElement>(null);
  const formDisabled = useDisabled();

  return (
    <AlertDialog open={open} onOpenChange={setOpen}>
      <AlertDialogTrigger asChild>
        <Button disabled={disabled} variant="primary" type="button">
          {t("audits.completeAuditDialog.completeAudit")}
        </Button>
      </AlertDialogTrigger>

      <AlertDialogContent
        portalProps={{ container: portalContainer }}
        className="max-w-2xl"
        onOpenAutoFocus={(e) => {
          e.preventDefault();
          requestAnimationFrame(() => {
            textareaRef.current?.focus();
          });
        }}
      >
        <Form method="post" encType="multipart/form-data">
          <input type="hidden" name="intent" value="complete-audit" />

          <AlertDialogHeader>
            <div className="flex items-center gap-2">
              <CheckCircle2 className="size-5 text-success-500" />
              <AlertDialogTitle>
                {t("audits.completeAuditDialog.completeAudit")}
              </AlertDialogTitle>
            </div>
            <button
              type="button"
              onClick={() => setOpen(false)}
              className="absolute right-6 top-6 rounded-sm opacity-70 ring-offset-white transition-opacity hover:opacity-100 focus:outline-none focus:ring-2 focus:ring-gray-400 focus:ring-offset-2 disabled:pointer-events-none"
              disabled={formDisabled}
            >
              <X className="size-4" />
              <span className="sr-only">
                {t("audits.completeAuditDialog.close")}
              </span>
            </button>
          </AlertDialogHeader>

          <AlertDialogDescription asChild>
            <div className="space-y-4">
              <p>
                <Trans
                  t={t}
                  i18nKey="audits.completeAuditDialog.youAreAboutToComplete"
                  values={{ auditName }}
                  components={[
                    <span
                      key="slot0"
                      className="font-semibold text-gray-900"
                    />,
                  ]}
                />
              </p>

              {stats.foundCount + stats.unexpectedCount === 0 ? (
                <div className="rounded-lg border border-warning-300 bg-warning-25 p-3 text-sm text-warning-700">
                  <Trans
                    t={t}
                    i18nKey="audits.completeAuditDialog.noAssetsWereScannedCompleting"
                    values={{ expectedCount: stats.expectedCount }}
                    components={[
                      <span key="slot0" className="font-semibold" />,
                    ]}
                  />
                </div>
              ) : null}

              <div className="rounded-lg bg-gray-50 p-4">
                <h4 className="mb-2 text-sm font-semibold text-gray-700">
                  {t("audits.completeAuditDialog.auditSummary")}
                </h4>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div className="flex justify-between">
                    <span className="text-gray-600">
                      {t("audits.completeAuditDialog.expected")}
                    </span>
                    <span className="font-medium">{stats.expectedCount}</span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">
                      {t("audits.completeAuditDialog.found")}
                    </span>
                    <span className="font-medium text-success-600">
                      {stats.foundCount}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">
                      {t("audits.completeAuditDialog.missing")}
                    </span>
                    <span className="font-medium text-error-600">
                      {stats.missingCount}
                    </span>
                  </div>
                  <div className="flex justify-between">
                    <span className="text-gray-600">
                      {t("audits.completeAuditDialog.unexpected")}
                    </span>
                    <span className="font-medium text-warning-600">
                      {stats.unexpectedCount}
                    </span>
                  </div>
                </div>
              </div>

              <div className="space-y-2">
                <label
                  htmlFor="completion-note"
                  className="text-sm font-medium text-gray-700"
                >
                  {t("audits.completeAuditDialog.completionNoteOptional")}
                </label>
                <p className="text-sm text-gray-500">
                  {t("audits.completeAuditDialog.addAnyFinalObservationsOr")}
                </p>
                <textarea
                  ref={textareaRef}
                  id="completion-note"
                  name="note"
                  placeholder={t(
                    "audits.completeAuditDialog.addCompletionNotesHere"
                  )}
                  className="min-h-[120px] w-full rounded-md border border-gray-300 px-3 py-2 text-sm placeholder:text-gray-400 focus:border-primary-300 focus:outline-none focus:ring-2 focus:ring-primary-300/20"
                  rows={5}
                />
              </div>

              <AuditImageUploadSection maxCount={5} disabled={formDisabled} />
            </div>
          </AlertDialogDescription>

          <AlertDialogFooter className="mt-4">
            <AlertDialogCancel asChild>
              <Button variant="secondary" type="button">
                {t("audits.completeAuditDialog.cancel")}
              </Button>
            </AlertDialogCancel>
            <Button type="submit" variant="primary" disabled={formDisabled}>
              {formDisabled
                ? "Completing..."
                : t("audits.completeAuditDialog.completeAudit")}
            </Button>
          </AlertDialogFooter>
        </Form>
      </AlertDialogContent>
    </AlertDialog>
  );
}
