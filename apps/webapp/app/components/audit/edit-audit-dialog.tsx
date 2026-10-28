import { useEffect, useMemo } from "react";
import type { AuditStatus } from "@prisma/client";
import { AlertTriangleIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import { Form } from "react-router";
import { useZorm } from "react-zorm";
import { z } from "zod";

import AuditTeamMemberSelector from "~/components/audit/audit-team-member-selector";
import Input from "~/components/forms/input";
import { Dialog, DialogPortal } from "~/components/layout/dialog";
import { Button } from "~/components/shared/button";
import { DateTimePicker } from "~/components/shared/date-time-picker";
import { Separator } from "~/components/shared/separator";
import When from "~/components/when/when";
import { useDisabled } from "~/hooks/use-disabled";
import { useFormatPrefs } from "~/hooks/use-format-prefs";
import { toIsoDateTimeToUserTimezone } from "~/utils/date-fns";
import { AUDIT_ANY_PERFORMER_SENTENCE } from "~/utils/permissions/role-audience";

export const EditAuditSchema = z.object({
  name: z
    .string()
    .trim()
    .min(1, "validation.editAuditDialog.auditNameIsRequired"),
  description: z
    .string()
    .max(1000, "validation.editAuditDialog.descriptionMustBe1000Characters")
    .optional(),
  dueDate: z.string().optional(),
  assignee: z.string().optional(),
});

type EditAuditDialogProps = {
  audit: {
    id: string;
    name: string;
    description: string | null;
    dueDate: Date | null;
    status: AuditStatus;
    /** Only `userId` is read — it maps back to the assignee's team member. */
    assignments: Array<{ userId: string }>;
  };
  teamMembers: Array<{
    id: string;
    name: string;
    userId: string | null;
  }>;
  open: boolean;
  onClose: () => void;
  actionData?: any;
};

export function EditAuditDialog({
  audit,
  teamMembers,
  open,
  onClose,
  actionData,
}: EditAuditDialogProps) {
  const { t } = useTranslation();
  const disabled = useDisabled();
  const zo = useZorm("EditAudit", EditAuditSchema);

  const nameField = zo.fields.name();
  const descriptionField = zo.fields.description();
  const dueDateField = zo.fields.dueDate();
  const nameError = zo.errors.name()?.message;
  const descriptionError = zo.errors.description()?.message;
  const dueDateError = zo.errors.dueDate()?.message;
  const assigneeError = zo.errors.assignee()?.message;

  // Resolved timezone preference — the SAME zone date DISPLAY uses. Seed the
  // datetime-local default from the stored UTC instant in this zone (not the
  // browser/runtime zone) so the wall-clock shown matches what the user sees
  // everywhere else and round-trips back to the correct UTC on submit.
  const { timeZone } = useFormatPrefs();

  // Format due date for datetime-local input in the user's preferred timezone.
  const defaultDueDate = useMemo(() => {
    if (!audit.dueDate) return undefined;
    // toIsoDateTimeToUserTimezone → "YYYY-MM-DDTHH:mm:ss±hh:mm"; slice(0, 16)
    // yields the "YYYY-MM-DDTHH:mm" wall-clock the datetime input expects.
    return toIsoDateTimeToUserTimezone(new Date(audit.dueDate), timeZone).slice(
      0,
      16
    );
  }, [audit.dueDate, timeZone]);

  // Get current assignee's team member ID (convert from user ID)
  const defaultAssigneeTeamMemberId = useMemo(() => {
    if (audit.assignments.length === 0) {
      return undefined;
    }
    const currentUserId = audit.assignments[0].userId;
    const teamMember = teamMembers.find((tm) => tm.userId === currentUserId);
    return teamMember?.id;
  }, [teamMembers, audit.assignments]);

  const isActiveAudit = audit.status === "ACTIVE";

  // Close dialog on success
  useEffect(() => {
    if (actionData?.success) {
      onClose();
    }
  }, [actionData, onClose]);

  return (
    <DialogPortal>
      <Dialog
        open={open}
        onClose={onClose}
        title={
          <div className="-mb-3 w-full pb-6">
            <h3>{t("audits.editAuditDialog.editAuditDetails")}</h3>
            <p className="text-gray-600">
              {t("audits.editAuditDialog.updateTheNameDescriptionDue")}
            </p>
          </div>
        }
        headerClassName="border-b"
        className="md:w-[800px] [&_.dialog-header>button]:mt-1"
      >
        <Form ref={zo.ref} method="post">
          <input type="hidden" name="intent" value="edit-audit" />

          <div className="grid grid-cols-1 border-t px-6 pb-4 md:grid-cols-2 md:divide-x">
            {/* Left column: Basic fields */}
            <div className="py-4 pr-6">
              <Input
                name={nameField}
                label={t("audits.editAuditDialog.auditName")}
                placeholder={t(
                  "audits.editAuditDialog.quarterlyWarehouseAudit"
                )}
                defaultValue={audit.name}
                error={nameError || actionData?.error}
                required
                disabled={disabled}
                className="mb-4"
                data-dialog-initial-focus
              />

              <Input
                name={descriptionField}
                label={t("audits.editAuditDialog.description")}
                placeholder={t("audits.editAuditDialog.addContextThatWillHelp")}
                inputType="textarea"
                rows={5}
                defaultValue={audit.description || ""}
                error={descriptionError}
                disabled={disabled}
                className="mb-4"
              />

              <DateTimePicker
                mode="datetime"
                name={dueDateField}
                label={t("audits.editAuditDialog.dueDate")}
                defaultValue={defaultDueDate}
                error={dueDateError}
                disabled={disabled}
                // Due date is optional (schema: dueDate optional) — allow
                // clearing an existing value, matching the old native input.
                clearable
              />

              <When truthy={isActiveAudit}>
                <div className="mt-4 flex gap-3 rounded border border-amber-200 bg-amber-50 p-4">
                  <AlertTriangleIcon className="size-5 shrink-0 text-amber-600" />
                  <div>
                    <p className="text-sm font-medium text-amber-900">
                      {t("audits.editAuditDialog.activeAudit")}
                    </p>
                    <p className="mt-1 text-sm text-amber-700">
                      {t("audits.editAuditDialog.thisAuditIsCurrentlyActive")}
                    </p>
                  </div>
                </div>
              </When>
            </div>

            {/* Right column: Team member selector */}
            <div className="!border-r">
              <Separator className="md:hidden" />
              <p className="p-3 pb-0 font-medium">
                {t("audits.editAuditDialog.selectAssigneeOptional")}
              </p>
              <p className="border-b p-3">
                {t("audits.editAuditDialog.choosingAssigneesAlsoLetsThose", {
                  AUDIT_ANY_PERFORMER_SENTENCE,
                })}
              </p>
              <AuditTeamMemberSelector
                error={assigneeError}
                defaultValue={defaultAssigneeTeamMemberId}
              />
            </div>
          </div>

          {/* Footer buttons */}
          <div className="flex items-center justify-end gap-2 border-t p-4 md:col-span-2">
            <Button
              type="button"
              variant="secondary"
              onClick={onClose}
              disabled={disabled}
            >
              {t("audits.editAuditDialog.cancel")}
            </Button>
            <Button type="submit" disabled={disabled}>
              {disabled ? "Saving..." : t("audits.editAuditDialog.saveChanges")}
            </Button>
          </div>
        </Form>
      </Dialog>
    </DialogPortal>
  );
}
