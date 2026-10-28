import { Trans } from "react-i18next";
import { Link, Outlet } from "react-router";
import { ErrorContent } from "~/components/errors";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";

export const meta = () => [{ title: appendToMetaTitle("Reminders") }];

export function loader() {
  return null;
}

export const handle = {
  breadcrumb: () => (
    <Link to="/reminders">
      <Trans i18nKey="catalog.reminders.reminders" />
    </Link>
  ),
};

export default function RemindersPage() {
  return <Outlet />;
}

export const ErrorBoundary = () => <ErrorContent />;
