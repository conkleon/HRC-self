import { Trans } from "react-i18next";
import { Link, Outlet } from "react-router";
import { ErrorContent } from "~/components/errors";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";

export const meta = () => [{ title: appendToMetaTitle("Kits") }];

export function loader() {
  return null;
}

export const handle = {
  breadcrumb: () => (
    <Link to="/kits">
      <Trans i18nKey="kits.kits.kits" />
    </Link>
  ),
};

export default function Kits() {
  return <Outlet />;
}

export const ErrorBoundary = () => <ErrorContent />;
