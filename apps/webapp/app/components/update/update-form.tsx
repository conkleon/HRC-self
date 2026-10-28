import { UpdateStatus } from "@prisma/client";
import type { OrganizationRoles } from "@prisma/client";
import { useTranslation } from "react-i18next";
import { Form } from "~/components/custom-form";
import Input from "~/components/forms/input";
import { MarkdownEditor } from "~/components/markdown/markdown-editor";
import { Button } from "~/components/shared/button";
import { DateTimePicker } from "~/components/shared/date-time-picker";
import { useDisabled } from "~/hooks/use-disabled";
import { useFormatPrefs } from "~/hooks/use-format-prefs";
import { targetRoleField } from "~/modules/update/audience";
import { toIsoDateTimeToUserTimezone } from "~/utils/date-fns";
import { ROLE_LABELS, ROLES_BY_RANK } from "~/utils/permissions/role-access";

/** Stable module-scoped default to avoid new array identity on each render */
const EMPTY_TARGET_ROLES: OrganizationRoles[] = [];

interface UpdateFormProps {
  id?: string;
  title?: string;
  content?: string;
  url?: string | null;
  imageUrl?: string | null;
  publishDate?: Date;
  status?: UpdateStatus;
  targetRoles?: OrganizationRoles[];
}

export function UpdateForm({
  id,
  title = "",
  content = "",
  url = null,
  imageUrl = null,
  publishDate,
  status = UpdateStatus.DRAFT,
  targetRoles = EMPTY_TARGET_ROLES,
}: UpdateFormProps) {
  const { t } = useTranslation();
  // Default publish date to now if not provided. Seed the datetime-local input
  // with the wall-clock in the user's RESOLVED timezone preference — the same
  // zone the action parses the submitted value in — so an existing publishDate
  // shows the correct wall-clock and round-trips back to the same instant even
  // when the admin's browser zone differs from their preference.
  const { timeZone } = useFormatPrefs();
  const defaultPublishDate = toIsoDateTimeToUserTimezone(
    publishDate ?? new Date(),
    timeZone
  ).slice(0, 16);

  const isEdit = !!id;
  const disabled = useDisabled();

  return (
    <Form method="post" className="flex flex-col gap-6">
      <Input
        label={t("settings.updateForm.title")}
        name="title"
        defaultValue={title}
        placeholder={t("settings.updateForm.enterUpdateTitle")}
        required
      />

      <div>
        <label
          className="mb-[6px] block text-sm font-medium text-gray-700"
          htmlFor="update-content-editor"
        >
          {t("settings.updateForm.content")}
        </label>
        <MarkdownEditor
          id="update-content-editor"
          defaultValue={content}
          label={t("settings.updateForm.content2")}
          name="content"
          placeholder={t("settings.updateForm.enterUpdateContentInMarkdown")}
          rows={6}
          className="rounded-b-none"
          required
        />
      </div>

      <Input
        label={t("settings.updateForm.urlOptional")}
        name="url"
        type="url"
        defaultValue={url || ""}
        placeholder="https://example.com (leave empty for updates without links)"
      />

      <div>
        <Input
          label={t("settings.updateForm.featuredImageUrlOptional")}
          name="imageUrl"
          type="url"
          defaultValue={imageUrl || ""}
          placeholder="https://example.com/image.jpg (external image URL)"
        />
        <p className="mt-1 text-xs text-gray-500">
          {t("settings.updateForm.addAFeaturedImageTo")}
        </p>
      </div>

      <div>
        <label
          className="mb-[6px] block text-sm font-medium text-gray-700"
          htmlFor="publishDate"
        >
          {t("settings.updateForm.publishDateTime")}
        </label>
        <DateTimePicker
          mode="datetime"
          name="publishDate"
          defaultValue={defaultPublishDate}
          required
        />
      </div>

      <fieldset>
        <legend className="mb-3 block text-sm font-medium text-gray-700">
          {t("settings.updateForm.targetRoles")}
        </legend>
        <div className="space-y-2">
          {ROLES_BY_RANK.map((role) => (
            <label key={role} className="flex items-center gap-2">
              <input
                type="checkbox"
                name={targetRoleField(role)}
                defaultChecked={targetRoles.includes(role)}
                className="rounded"
              />
              <span className="text-sm">{ROLE_LABELS[role]}</span>
            </label>
          ))}
          <p className="text-xs text-gray-500">
            {t("settings.updateForm.leaveAllUncheckedToMake")}
          </p>
        </div>
      </fieldset>

      <div>
        <label
          className="mb-3 block text-sm font-medium text-gray-700"
          htmlFor="status"
        >
          {t("settings.updateForm.status")}
        </label>
        <div className="flex items-center gap-3">
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="status"
              value={UpdateStatus.DRAFT}
              defaultChecked={status === UpdateStatus.DRAFT}
              className="rounded"
            />
            <span className="text-sm">{t("settings.updateForm.draft")}</span>
          </label>
          <label className="flex items-center gap-2">
            <input
              type="radio"
              name="status"
              value={UpdateStatus.PUBLISHED}
              defaultChecked={status === UpdateStatus.PUBLISHED}
              className="rounded"
            />
            <span className="text-sm">
              {t("settings.updateForm.published")}
            </span>
          </label>
        </div>
        <p className="mt-1 text-xs text-gray-500">
          {t("settings.updateForm.draftUpdatesAreNotVisible")}
        </p>
      </div>

      <div className="flex gap-3">
        <Button type="submit" variant="primary" disabled={disabled}>
          {isEdit
            ? t("settings.updateForm.update")
            : t("settings.updateForm.createUpdate")}
        </Button>
        <Button to=".." variant="secondary" disabled={disabled}>
          {t("settings.updateForm.cancel")}
        </Button>
      </div>
    </Form>
  );
}
