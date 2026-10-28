import { Trans } from "react-i18next";
import { Link, Outlet } from "react-router";
import { ErrorContent } from "~/components/errors";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";

export const meta = () => [{ title: appendToMetaTitle("Workspaces") }];

export const handle = {
  breadcrumb: () => (
    <Link to="/account-details/workspace">
      <Trans i18nKey="settings.accountDetailsWorkspace.workspaces" />
    </Link>
  ),
};

export default function WorkspacesIndex() {
  return <Outlet />;
}

export const ErrorBoundary = () => <ErrorContent />;
