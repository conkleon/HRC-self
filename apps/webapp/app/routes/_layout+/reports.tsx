/**
 * Reports Layout Route
 *
 * Parent layout for all report routes. Provides breadcrumb navigation.
 *
 * @see {@link file://./reports._index.tsx}
 * @see {@link file://./reports.$reportId.tsx}
 */

import { Trans } from "react-i18next";
import { Link, Outlet, type MetaFunction } from "react-router";
import { ErrorContent } from "~/components/errors";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";

export const meta: MetaFunction = () => [
  { title: appendToMetaTitle("Reports") },
];

export const handle = {
  breadcrumb: () => (
    <Link to="/reports">
      <Trans i18nKey="reports.reports.reports" />
    </Link>
  ),
};

export default function ReportsLayout() {
  return <Outlet />;
}

export const ErrorBoundary = () => <ErrorContent />;
