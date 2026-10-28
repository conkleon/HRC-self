import { useTranslation } from "react-i18next";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data, redirect } from "react-router";
import { z } from "zod";
import { Form } from "~/components/custom-form";
import Input from "~/components/forms/input";
import { Switch } from "~/components/forms/switch";
import { MarkdownEditor } from "~/components/markdown/markdown-editor";
import { Button } from "~/components/shared/button";
import { db } from "~/database/db.server";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { makeShelfError, ShelfError } from "~/utils/error";
import { payload, error, parseData } from "~/utils/http.server";
import { requireAdmin } from "~/utils/roles.server";

export const meta = () => [{ title: appendToMetaTitle("New announcement") }];

export const loader = async ({ context }: LoaderFunctionArgs) => {
  const authSession = context.getSession();
  const { userId } = authSession;

  try {
    await requireAdmin(userId);

    return payload(null);
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    throw data(error(reason), { status: reason.status });
  }
};

export const action = async ({ context, request }: ActionFunctionArgs) => {
  const authSession = context.getSession();
  const { userId } = authSession;

  try {
    await requireAdmin(userId);

    const payload = parseData(
      await request.formData(),
      z.object({
        name: z.string(),
        content: z.string(),
        link: z.string(),
        linkText: z.string(),
        published: z.coerce.boolean(),
      })
    );

    await db.announcement
      .create({
        data: payload,
      })
      .catch((cause) => {
        throw new ShelfError({
          cause,
          message: "Failed to create announcement",
          additionalData: { userId, payload },
          label: "Admin dashboard",
        });
      });

    return redirect("/admin-dashboard/announcements");
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    return data(error(reason), { status: reason.status });
  }
};

export default function NewAnnouncement() {
  const { t } = useTranslation();
  return (
    <div>
      <Form method="post" className="flex flex-col gap-4">
        <Input label={t("admin.announcementsNew.name")} name="name" required />
        <div>
          <label
            className="mb-[6px] text-text-sm font-medium text-gray-700"
            htmlFor="content"
          >
            {t("admin.announcementsNew.announcementContent")}
          </label>
          <MarkdownEditor
            id="content"
            defaultValue=""
            label={t("admin.announcementsNew.content")}
            name="content"
            placeholder={t("admin.announcementsNew.announcementContent2")}
            rows={4}
            className="rounded-b-none"
            required
          />
        </div>
        <Input label={t("admin.announcementsNew.link")} name="link" required />
        <Input
          label={t("admin.announcementsNew.linkText")}
          name="linkText"
          required
        />
        <div className="">
          <label className="font-medium text-gray-700" htmlFor="published">
            <span>{t("admin.announcementsNew.published")}</span>
          </label>
          <div>
            <Switch id="published" name={`published`} defaultChecked={false} />
          </div>
        </div>
        <div className="flex gap-1">
          <Button type="submit">{t("admin.announcementsNew.save")}</Button>
          <Button to=".." variant="secondary">
            {t("admin.announcementsNew.cancel")}
          </Button>
        </div>
      </Form>
    </div>
  );
}
