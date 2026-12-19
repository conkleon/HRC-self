/**
 * Workspace Pending page.
 *
 * Displayed when an authenticated user has no workspace membership yet (for
 * example after self-signup with personal workspaces disabled, or when the
 * last workspace access was revoked). The loader re-checks the memberships on
 * every visit so the user is redirected once they are invited. Global Shelf
 * admins also get a link to create a workspace themselves.
 */
import type { Prisma } from "@prisma/client";
import { useTranslation } from "react-i18next";
import type { LoaderFunctionArgs, MetaFunction } from "react-router";
import { Form, redirect, useLoaderData } from "react-router";
import { ShelfSymbolLogo } from "~/components/marketing/logos";
import { Button } from "~/components/shared/button";
import { getAppName } from "~/modules/branding/instance-branding";
import { getUserOrganizations } from "~/modules/organization/service.server";
import { getUserByID } from "~/modules/user/service.server";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { payload } from "~/utils/http.server";
import { isAdmin } from "~/utils/roles.server";

export const meta: MetaFunction = () => [
  { title: appendToMetaTitle("Workspace Pending") },
];

export async function loader({ context }: LoaderFunctionArgs) {
  if (!context.isAuthenticated) {
    return redirect("/login");
  }

  const authSession = context.getSession();
  const { userId } = authSession;

  const user = await getUserByID(userId, {
    select: { sso: true } satisfies Prisma.UserSelect,
  });

  const userOrgs = await getUserOrganizations({ userId });
  const teamOrgs = userOrgs.filter((uo) => uo.organization.type !== "PERSONAL");
  const shelfAdmin = await isAdmin(context);

  if (!shelfAdmin && user.sso && teamOrgs.length === 0) {
    return redirect("/sso-pending-assignment");
  }

  if (userOrgs.length > 0) {
    return redirect("/");
  }

  return payload({ isAdmin: shelfAdmin });
}

export default function WorkspacePending() {
  const { t } = useTranslation();
  const { isAdmin: isShelfAdmin } = useLoaderData<typeof loader>();

  return (
    <div className="flex flex-col items-center px-6 py-12 text-center md:px-12">
      <ShelfSymbolLogo className="mb-6 size-12" />

      <h1 className="mb-2 text-[24px] font-semibold">
        {t("onboarding.workspacePending.noWorkspaceYet")}
      </h1>

      <p className="mx-auto mb-6 max-w-md text-gray-600">
        {t("onboarding.workspacePending.youDontCurrentlyHaveAccess", {
          appName: getAppName(),
        })}
      </p>

      <p className="mx-auto mb-8 max-w-md text-sm text-gray-500">
        {t("onboarding.workspacePending.askAnAdministratorToInvite")}
      </p>

      <div className="flex flex-wrap items-center justify-center gap-3">
        {isShelfAdmin ? (
          <Button
            to="/account-details/workspace/new"
            role="link"
            variant="primary"
            data-test-id="createWorkspaceButton"
          >
            {t("onboarding.workspacePending.createWorkspace")}
          </Button>
        ) : null}

        <Form method="post" action="/logout">
          <Button type="submit" variant="secondary">
            {t("onboarding.workspacePending.logOut")}
          </Button>
        </Form>
      </div>
    </div>
  );
}
