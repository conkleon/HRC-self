import { useTranslation } from "react-i18next";
import type { MetaFunction, LoaderFunctionArgs } from "react-router";
import {
  data,
  redirect,
  Outlet,
  useLoaderData,
  useMatches,
} from "react-router";
import { z } from "zod";
import { UnlinkIcon } from "~/components/icons/library";
import HorizontalTabs from "~/components/layout/horizontal-tabs";

import { Button } from "~/components/shared/button";

import { db } from "~/database/db.server";
import { useSearchParams } from "~/hooks/search-params";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { makeShelfError, ShelfError } from "~/utils/error";
import { payload, error, getParams } from "~/utils/http.server";
import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";
import { requirePermission } from "~/utils/roles.server";

export async function loader({ context, request, params }: LoaderFunctionArgs) {
  const authSession = context.getSession();
  const { userId } = authSession;
  const { qrId } = getParams(params, z.object({ qrId: z.string() }));
  try {
    const { organizationId, organizations, currentOrganization } =
      await requirePermission({
        userId,
        request,
        entity: PermissionEntity.qr,
        action: PermissionAction.update,
      });

    const qr = await db.qr.findUnique({
      // eslint-disable-next-line local-rules/require-org-scope-on-id-queries -- idor-safe: query is intentionally unscoped so the loader can distinguish three cases — unclaimed code (line 62: redirect to /claim), code owned by another org (line 66: throw 403), and code owned by the caller's org (proceed). Org ownership IS enforced at lines 62-74; scoping would collapse the unclaimed case and break the redirect-to-claim flow
      where: {
        id: qrId,
      },
    });

    /**
     * If for some reason this code doesnt have an org(shouldnt happen in this view)
     * we redirect to the claim page
     */
    if (!qr?.organizationId) {
      return redirect(`/qr/${qrId}/claim`);
    }

    if (qr?.organizationId && qr.organizationId !== organizationId) {
      throw new ShelfError({
        message: "This QR code doesn't belong to your current organization.",
        title: "Not allowed",
        label: "QR",
        status: 403,
        cause: null,
      });
    }

    return payload({
      header: {
        title: "Link QR with asset",
      },
      qrId,
      organizations,
      currentOrganizationId: currentOrganization.id,
    });
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    throw data(error(reason), { status: reason.status });
  }
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: appendToMetaTitle(data?.header.title) },
];

export default function QrLink() {
  const { t } = useTranslation();
  const { qrId } = useLoaderData<typeof loader>();
  const [searchParams] = useSearchParams();
  const comesFromClaim = searchParams.get("ref") === "claim";
  const matches = useMatches();
  const currentRoute = matches[matches.length - 1];

  const isLinkPage = currentRoute?.id === "routes/qr+/_private+/$qrId_.link";

  return (
    <>
      {isLinkPage ? (
        <div className="flex flex-1 justify-center py-8">
          <div className="my-auto">
            <div className="mb-4 inline-flex items-center justify-center rounded-full border-8 border-solid border-primary-50 bg-primary-100 p-2 text-primary">
              <UnlinkIcon />
            </div>
            <div className="mb-8">
              <h1 className="mb-2 text-[24px] font-semibold">
                {t("qr.qridLink.unlinkedQrCode")}
              </h1>
              <p className="text-gray-600">
                {comesFromClaim
                  ? t("qr.qridLink.thanksForClaimingTheCode")
                  : t("qr.qridLink.thisCodeIsPartOf")}
              </p>
            </div>
            <div className="flex flex-col justify-center gap-2">
              <Button
                variant="primary"
                className=" max-w-full"
                to={`/assets/new?qrId=${qrId}`}
              >
                {t("qr.qridLink.createANewAssetAnd")}
              </Button>
              <Button
                variant="primary"
                className=" max-w-full"
                to={`/kits/new?qrId=${qrId}`}
              >
                {t("qr.qridLink.createANewKitAnd")}
              </Button>

              <Button
                variant="secondary"
                className=" max-w-full"
                to={`/qr/${qrId}/link/asset`}
              >
                {t("qr.qridLink.linkToExistingAssetKit")}
              </Button>

              <Button variant="secondary" className="max-w-full" to={"/"}>
                {t("qr.qridLink.cancel")}
              </Button>
            </div>
          </div>
        </div>
      ) : (
        <div className="flex flex-col">
          <HorizontalTabs
            items={[
              {
                to: "asset",
                content: "Assets",
              },
              {
                to: "kit",
                content: "Kits",
              },
            ]}
            className="mb-0 justify-center pl-0 [&>a]:w-full"
          />
          <div className="max-h-full">
            <Outlet />
          </div>
        </div>
      )}
    </>
  );
}
