import { UpdateStatus } from "@prisma/client";
import { useTranslation } from "react-i18next";
import type { ActionFunctionArgs, LoaderFunctionArgs } from "react-router";
import { data, Outlet, useFetcher, useLoaderData } from "react-router";
import { z } from "zod";
import { Switch } from "~/components/forms/switch";
import { Badge } from "~/components/shared/badge";
import { Button } from "~/components/shared/button";
import { DateS } from "~/components/shared/date";
import { Table, Td, Th, Tr } from "~/components/table";
import {
  getAllUpdatesForAdmin,
  updateUpdate,
} from "~/modules/update/service.server";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { makeShelfError } from "~/utils/error";
import { payload, error, parseData } from "~/utils/http.server";
import { requireAdmin } from "~/utils/roles.server";
import { resolveUserDisplayName } from "~/utils/user";

export const meta = () => [{ title: appendToMetaTitle("Updates") }];

export const loader = async ({ context }: LoaderFunctionArgs) => {
  const authSession = context.getSession();
  const { userId } = authSession;

  try {
    await requireAdmin(userId);

    const updates = await getAllUpdatesForAdmin();

    return payload({ updates });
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

    const { status, id: updateId } = parseData(
      await request.formData(),
      z.object({
        status: z.nativeEnum(UpdateStatus),
        id: z.string(),
      })
    );

    await updateUpdate({
      id: updateId,
      status,
    });

    return payload(null);
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    return data(error(reason), { status: reason.status });
  }
};

export default function Updates() {
  const { t } = useTranslation();
  const { updates } = useLoaderData<typeof loader>();
  const fetcher = useFetcher();

  const getRoleBadges = (targetRoles: string[]) => {
    if (targetRoles.length === 0) {
      return <Badge color="gray">{t("admin.updates.allRoles")}</Badge>;
    }
    return targetRoles.map((role) => (
      <Badge key={role} color="blue" className="mr-1">
        {role}
      </Badge>
    ));
  };

  return (
    <div>
      <div className="flex justify-between">
        <h2>{t("admin.updates.updates")}</h2>
        <Button variant="primary" to="new">
          {t("admin.updates.newUpdate")}
        </Button>
      </div>
      <p className="mb-8 text-left">
        {t("admin.updates.manageUpdatesThatAppearIn")}
      </p>
      <Outlet />

      <div className="mt-8">
        <Table>
          <thead>
            <Tr className="text-left">
              <Th>{t("admin.updates.title")}</Th>
              <Th>{t("admin.updates.content")}</Th>
              <Th>URL</Th>
              <Th>{t("admin.updates.targetRoles")}</Th>
              <Th>{t("admin.updates.publishDate")}</Th>
              <Th>{t("admin.updates.analytics")}</Th>
              <Th>{t("admin.updates.status")}</Th>
              <Th>{t("admin.updates.createdBy")}</Th>
              <Th>{t("admin.updates.actions")}</Th>
            </Tr>
          </thead>
          <tbody>
            {updates.map((update) => (
              <Tr key={update.id}>
                <Td className="max-w-48">
                  <div className="truncate font-medium">{update.title}</div>
                </Td>
                <Td className="max-w-64">
                  <div className="truncate text-sm">
                    {update.content.substring(0, 100)}
                    {update.content.length > 100 && "..."}
                  </div>
                </Td>
                <Td className="max-w-48">
                  {update.url ? (
                    <a
                      href={update.url}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="block truncate text-blue-600 underline hover:text-blue-800"
                    >
                      {update.url}
                    </a>
                  ) : (
                    <span className="text-sm text-gray-400">
                      {t("admin.updates.noUrl")}
                    </span>
                  )}
                </Td>
                <Td>{getRoleBadges(update.targetRoles)}</Td>
                <Td className="text-sm">
                  <DateS date={update.publishDate} />
                </Td>
                <Td className="text-sm">
                  <div>
                    {t("admin.updates.views", { viewCount: update.viewCount })}
                  </div>
                  <div>
                    {t("admin.updates.clicks", {
                      clickCount: update.clickCount,
                    })}
                  </div>
                  <div>
                    {t("admin.updates.readBy", {
                      userReads: update._count.userReads,
                    })}
                  </div>
                </Td>
                <Td>
                  <fetcher.Form
                    method="post"
                    onChange={(e) => {
                      e.preventDefault();
                      void fetcher.submit(e.currentTarget);
                    }}
                  >
                    <input type="hidden" name="id" value={update.id} />
                    <Switch
                      name="status"
                      value={UpdateStatus.PUBLISHED}
                      defaultChecked={update.status === UpdateStatus.PUBLISHED}
                      required
                    />
                    <input
                      type="hidden"
                      name="status"
                      value={
                        update.status === UpdateStatus.PUBLISHED
                          ? UpdateStatus.DRAFT
                          : UpdateStatus.PUBLISHED
                      }
                    />
                  </fetcher.Form>
                </Td>
                <Td className="text-sm">
                  {resolveUserDisplayName(update.createdBy)}
                </Td>
                <Td>
                  <Button
                    variant="secondary"
                    size="sm"
                    to={`${update.id}/edit`}
                  >
                    {t("admin.updates.edit")}
                  </Button>
                </Td>
              </Tr>
            ))}
          </tbody>
        </Table>

        {updates.length === 0 && (
          <div className="py-8 text-center text-gray-500">
            <p>{t("admin.updates.noUpdatesCreatedYet")}</p>
            <Button variant="primary" to="new" className="mt-4">
              {t("admin.updates.createYourFirstUpdate")}
            </Button>
          </div>
        )}
      </div>
    </div>
  );
}
