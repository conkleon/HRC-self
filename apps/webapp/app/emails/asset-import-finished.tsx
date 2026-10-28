/**
 * Asset Import Finished Email
 *
 * Tells the person who started a background asset import how it ended: either
 * every row was written (`completed`) or the import stopped part way
 * (`failed`) and can be resumed from the import page.
 *
 * Uses the standard notification layout shared with
 * `audit-updates-template.tsx` and `bookings-updates-template.tsx`: centred
 * logo, h1 heading, h2 subheading, label/value lines, centred buttons, the
 * workspace's custom footer and a bordered footer block. A plain-text twin
 * carries the same information in the same order.
 *
 * @see {@link file://./audit-updates-template.tsx} - Reference layout
 * @see {@link file://./components/custom-footer.tsx} - Workspace footer text
 */

import {
  Button,
  Container,
  Head,
  Heading,
  Html,
} from "@react-email/components";
import type { TFunction } from "i18next";
import { db } from "~/database/db.server";
import type { AppLocale } from "~/i18n/config";
import { getLocaleForEmail } from "~/i18n/i18n.server";
import { tForLocale } from "~/i18n/instance";
import { formatCount } from "~/modules/asset-import/format";
import { getAppName } from "~/modules/branding/instance-branding";
import { USER_NAME_SELECT } from "~/modules/user/fields";
import { SERVER_URL } from "~/utils/env";
import { ShelfError } from "~/utils/error";
import { Logger } from "~/utils/logger";
import { resolveUserDisplayName } from "~/utils/user";
import { CustomEmailFooter } from "./components/custom-footer";
import { LogoForEmail } from "./logo";
import { sendEmail } from "./mail.server";
import { renderEmail } from "./render-email";
import { styles } from "./styles";

/** How an import ended. */
export type AssetImportEmailOutcome = "completed" | "failed";

/** Props shared by the HTML and plain-text renderings. */
export type AssetImportFinishedEmailProps = {
  /** The recipient's language; English when omitted */
  locale?: AppLocale;
  /** Display name of the person who started the import */
  startedBy: string;
  /** Name of the workspace the assets were imported into */
  workspaceName: string;
  /** The workspace's custom email footer, when it has one */
  customEmailFooter?: string | null;
  /** Name of the uploaded CSV; null when it was not recorded */
  fileName?: string | null;
  /** Whether the import finished or stopped early */
  outcome: AssetImportEmailOutcome;
  /** Number of rows in the import */
  totalRows: number;
  /** Number of rows written before the import ended */
  processedRows: number;
  /** Number of rows imported with a warning */
  warningCount: number;
  /** User-facing reason the import stopped; null when it completed */
  errorMessage: string | null;
  /** Absolute link to the import page */
  importUrl: string;
};

/** Subject line (and h1 heading) for an outcome, in the recipient's language. */
const subject = (t: TFunction, outcome: AssetImportEmailOutcome) =>
  outcome === "failed"
    ? t("emails.assetImport.subjectFailed")
    : t("emails.assetImport.subjectCompleted");

/** "1 asset" or "5,000 assets". */
const assetCount = (t: TFunction, count: number) =>
  t("emails.assetImport.assetCount", { count, formatted: formatCount(count) });

/** Text of the h2 subheading: file name (or "CSV import") and row count. */
const subheading = (
  t: TFunction,
  {
    fileName,
    totalRows,
  }: Pick<AssetImportFinishedEmailProps, "fileName" | "totalRows">
) =>
  `${fileName?.trim() || t("emails.assetImport.csvImport")} | ${assetCount(
    t,
    totalRows
  )}`;

/** Value of the "Imported" line, e.g. "965 of 10,000 assets". */
const importedValue = (
  t: TFunction,
  {
    processedRows,
    totalRows,
  }: Pick<AssetImportFinishedEmailProps, "processedRows" | "totalRows">
) =>
  t("emails.assetImport.importedValue", {
    processed: formatCount(processedRows),
    total: assetCount(t, totalRows),
  });

/** Value of the "Rows with warnings" line. */
const warningsValue = (t: TFunction, warningCount: number) =>
  t("emails.assetImport.warningsValue", { count: formatCount(warningCount) });

/**
 * Plain-text version of the asset import finished email.
 *
 * @param props - Import counts, workspace and links
 * @returns Plain text email body
 */
export const assetImportFinishedEmailText = (
  props: AssetImportFinishedEmailProps
) => {
  const { outcome, workspaceName, warningCount, startedBy } = props;
  const t = tForLocale(props.locale);
  const failed = outcome === "failed";

  const lines = [
    subject(t, outcome),
    "",
    subheading(t, props),
    "",
    `${t("emails.assetImport.workspace")}: ${workspaceName}`,
    `${t("emails.assetImport.imported")}: ${importedValue(t, props)}`,
  ];
  if (warningCount > 0) {
    lines.push(
      `${t("emails.assetImport.rowsWithWarnings")}: ${warningsValue(
        t,
        warningCount
      )}`
    );
  }
  lines.push(`${t("emails.assetImport.startedBy")}: ${startedBy}`);
  if (failed) {
    lines.push(
      `${t("emails.assetImport.reason")}: ${
        props.errorMessage ?? t("emails.assetImport.unknownError")
      }`,
      ""
    );
    lines.push(
      t("emails.assetImport.resume"),
      "",
      `${t("emails.assetImport.openImport")}: ${props.importUrl}`
    );
  } else {
    lines.push(
      "",
      `${t("emails.assetImport.viewAssets")}: ${SERVER_URL}/assets`
    );
    if (warningCount > 0) {
      lines.push(`${t("emails.assetImport.viewImport")}: ${props.importUrl}`);
    }
  }
  if (props.customEmailFooter) {
    lines.push("", props.customEmailFooter);
  }
  lines.push(
    "",
    t("emails.assetImport.footerReason", { workspaceName }),
    "",
    t("emails.common.thanks"),
    t("emails.common.team", { appName: getAppName() }),
    "",
    `© ${new Date().getFullYear()} ${getAppName()}`,
    ""
  );
  return lines.join("\n");
};

/** Label/value line in the style of the reference notification templates. */
function DetailLine({ label, value }: { label: string; value: string }) {
  return (
    <p style={{ ...styles.p }}>
      <span style={{ color: "#101828", fontWeight: "600" }}>{label}:</span>{" "}
      {value}
    </p>
  );
}

/**
 * React Email component for the asset import finished email.
 *
 * @param props - Import counts, workspace and links
 */
function AssetImportFinishedEmailTemplate(
  props: AssetImportFinishedEmailProps
) {
  const { outcome, workspaceName, warningCount, startedBy } = props;
  const t = tForLocale(props.locale);
  const failed = outcome === "failed";
  const showImportButton = !failed && warningCount > 0;
  const buttonStyle = {
    ...styles.button,
    textAlign: "center" as const,
    display: "inline-block",
    marginBottom: "12px",
    width: "100%",
    maxWidth: "240px",
  };

  return (
    <Html>
      <Head>
        <title>{subject(t, outcome)}</title>
      </Head>

      <Container
        style={{ padding: "32px 16px", textAlign: "center", maxWidth: "100%" }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
            marginBottom: "32px",
          }}
        >
          <LogoForEmail />
        </div>
        <div style={{ margin: "32px" }}>
          <Heading as="h1" style={{ ...styles.h1 }}>
            {subject(t, outcome)}
          </Heading>
          <Heading as="h2" style={{ ...styles.h2 }}>
            {subheading(t, props)}
          </Heading>
          <DetailLine
            label={t("emails.assetImport.workspace")}
            value={workspaceName}
          />
          <DetailLine
            label={t("emails.assetImport.imported")}
            value={importedValue(t, props)}
          />
          {warningCount > 0 && (
            <DetailLine
              label={t("emails.assetImport.rowsWithWarnings")}
              value={warningsValue(t, warningCount)}
            />
          )}
          <DetailLine
            label={t("emails.assetImport.startedBy")}
            value={startedBy}
          />
          {failed && (
            <>
              <DetailLine
                label={t("emails.assetImport.reason")}
                value={
                  props.errorMessage ?? t("emails.assetImport.unknownError")
                }
              />
              <p style={{ ...styles.p }}>{t("emails.assetImport.resume")}</p>
            </>
          )}
        </div>

        <div style={{ textAlign: "center", marginBottom: "32px" }}>
          {failed ? (
            <Button href={props.importUrl} style={buttonStyle}>
              {t("emails.assetImport.openImport")}
            </Button>
          ) : (
            <>
              <Button
                href={`${SERVER_URL}/assets`}
                style={{
                  ...buttonStyle,
                  marginRight: showImportButton ? "12px" : "0",
                }}
              >
                {t("emails.assetImport.viewAssets")}
              </Button>
              {showImportButton && (
                <Button href={props.importUrl} style={buttonStyle}>
                  {t("emails.assetImport.viewImport")}
                </Button>
              )}
            </>
          )}
        </div>

        <CustomEmailFooter footerText={props.customEmailFooter} />

        <div
          style={{
            marginTop: "32px",
            paddingTop: "32px",
            borderTop: "1px solid #E4E4E7",
          }}
        >
          <p
            style={{
              ...styles.p,
              marginBottom: "16px",
              fontSize: "14px",
              color: "#344054",
            }}
          >
            {t("emails.assetImport.footerReason", { workspaceName })}
          </p>
          <p
            style={{
              ...styles.p,
              marginBottom: "16px",
              fontSize: "14px",
              color: "#71717A",
            }}
          >
            {t("emails.common.thanks")}
            <br />
            {t("emails.common.team", { appName: getAppName() })}
          </p>
          <p
            style={{
              ...styles.p,
              marginBottom: "32px",
              fontSize: "14px",
              color: "#344054",
            }}
          >
            {`© ${new Date().getFullYear()} ${getAppName()}`}
          </p>
        </div>
      </Container>
    </Html>
  );
}

/**
 * Renders the asset import finished email as an HTML string.
 *
 * @param props - Import counts, workspace and links
 * @returns Promise resolving to the rendered HTML string
 */
export const assetImportFinishedEmailHtml = (
  props: AssetImportFinishedEmailProps
) => renderEmail(<AssetImportFinishedEmailTemplate {...props} />, props.locale);

/**
 * Loads an import with its creator and workspace and emails the creator the
 * outcome. Never throws: any failure is logged so a mail problem cannot fail
 * the import job that calls it.
 *
 * @param args.importId - The import that finished
 * @param args.organizationId - Workspace that owns the import (scopes the lookup)
 * @param args.outcome - Whether the import completed or stopped early
 */
export async function sendAssetImportFinishedEmail({
  importId,
  organizationId,
  outcome,
}: {
  importId: string;
  organizationId: string;
  outcome: AssetImportEmailOutcome;
}): Promise<void> {
  try {
    const assetImport = await db.assetImport.findFirst({
      where: { id: importId, organizationId },
      select: {
        fileName: true,
        totalRows: true,
        processedRows: true,
        warningCount: true,
        errorMessage: true,
        organization: { select: { name: true, customEmailFooter: true } },
        createdBy: { select: { email: true, ...USER_NAME_SELECT } },
      },
    });

    if (!assetImport) {
      throw new ShelfError({
        cause: null,
        message: "Asset import not found while sending the finished email",
        additionalData: { importId, organizationId },
        label: "Asset Import",
        shouldBeCaptured: false,
      });
    }

    const { createdBy, organization, ...counts } = assetImport;
    const locale = await getLocaleForEmail(createdBy.email);
    const props: AssetImportFinishedEmailProps = {
      locale,
      ...counts,
      startedBy: resolveUserDisplayName(createdBy) || "Unknown User",
      workspaceName: organization.name,
      customEmailFooter: organization.customEmailFooter,
      outcome,
      importUrl: `${SERVER_URL}/assets/import/${importId}`,
    };

    const html = await assetImportFinishedEmailHtml(props);
    const text = assetImportFinishedEmailText(props);

    sendEmail({
      to: createdBy.email,
      subject: subject(tForLocale(locale), outcome),
      html,
      text,
    });
  } catch (cause) {
    Logger.error(
      new ShelfError({
        cause,
        message: "Something went wrong while sending the asset import email",
        additionalData: { importId, organizationId, outcome },
        label: "Asset Import",
      })
    );
  }
}
