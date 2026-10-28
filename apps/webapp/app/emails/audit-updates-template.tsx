import {
  Button,
  Html,
  Head,
  Container,
  Heading,
} from "@react-email/components";
import { Trans, useTranslation } from "react-i18next";
import type { AppLocale } from "~/i18n/config";
import { getAppName } from "~/modules/branding/instance-branding";
import { formatDate, type ResolvedFormatPrefs } from "~/utils/date-format";
import { SERVER_URL } from "~/utils/env";
import type { UserNameFields } from "~/utils/user";
import { resolveUserDisplayName } from "~/utils/user";
import { CustomEmailFooter } from "./components/custom-footer";
import { LogoForEmail } from "./logo";
import { renderEmail } from "./render-email";
import { styles } from "./styles";

/**
 * Audit session data for email template
 * Based on the structure used in audit service
 */
export interface AuditForEmail {
  id: string;
  name: string;
  description?: string | null;
  dueDate?: Date | null;
  organizationId: string;
  organization: {
    name: string;
    customEmailFooter?: string | null;
    owner: {
      email: string;
    };
  };
  _count: {
    assets: number;
  };
  createdBy: UserNameFields;
}

interface Props {
  /** The recipient's language; English when omitted. */
  locale?: AppLocale;
  heading: string;
  audit: AuditForEmail;
  assetCount: number;
  /** Resolved formatting prefs of the email RECIPIENT (locale/timezone). */
  prefs: ResolvedFormatPrefs;
  hideViewButton?: boolean;
  isAdminEmail?: boolean;
  completedAt?: Date;
  wasOverdue?: boolean;
}

/**
 * Email template for audit-related notifications
 * Matches the pattern of bookings-updates-template.tsx
 */
export function AuditUpdatesEmailTemplate({
  audit,
  heading,
  prefs,
  assetCount,
  hideViewButton = false,
  isAdminEmail = false,
  completedAt,
  wasOverdue,
}: Props) {
  const { t } = useTranslation();
  const creatorName =
    resolveUserDisplayName(audit.createdBy) || t("emails.audit.unknownUser");

  const dueDateFormatted = audit.dueDate
    ? formatDate(audit.dueDate as Date, prefs, { includeTime: true })
    : null;
  // Receipt link is only relevant for completion emails.
  const receiptUrl = completedAt
    ? `${SERVER_URL}/audits/${audit.id}/overview?orgId=${audit.organizationId}&receipt=1`
    : null;
  const viewUrl = `${SERVER_URL}/audits/${audit.id}/overview?orgId=${audit.organizationId}`;

  return (
    <Html>
      <Head>
        <title>{t("emails.audit.title", { appName: getAppName() })}</title>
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
            {heading}
          </Heading>
          <Heading as="h2" style={{ ...styles.h2 }}>
            {t("emails.audit.summary", {
              auditName: audit.name,
              count: assetCount,
            })}
          </Heading>
          <p style={{ ...styles.p }}>
            <span style={{ color: "#101828", fontWeight: "600" }}>
              {t("emails.audit.createdBy")}:
            </span>{" "}
            {creatorName}
          </p>
          {dueDateFormatted && (
            <p style={{ ...styles.p }}>
              <span style={{ color: "#101828", fontWeight: "600" }}>
                {t("emails.audit.dueDate")}:
              </span>{" "}
              {dueDateFormatted}
            </p>
          )}
          {completedAt && (
            <p style={{ ...styles.p }}>
              <span style={{ color: "#101828", fontWeight: "600" }}>
                {t("emails.audit.completedOn")}:
              </span>{" "}
              {formatDate(completedAt, prefs, { includeTime: true })}
              {wasOverdue && (
                <span style={{ color: "#D92D20", marginLeft: "8px" }}>⚠️</span>
              )}
              {!wasOverdue && dueDateFormatted && (
                <span style={{ color: "#12B76A", marginLeft: "8px" }}>✅</span>
              )}
            </p>
          )}
          {audit.description && (
            <p style={{ ...styles.p }}>
              <span style={{ color: "#101828", fontWeight: "600" }}>
                {t("emails.audit.description")}:
              </span>{" "}
              {audit.description}
            </p>
          )}
        </div>

        {!hideViewButton && (
          <div style={{ textAlign: "center", marginBottom: "32px" }}>
            <Button
              href={viewUrl}
              style={{
                ...styles.button,
                textAlign: "center",
                display: "inline-block",
                marginRight: receiptUrl ? "12px" : "0",
                marginBottom: "12px",
                width: "100%",
                maxWidth: "240px",
              }}
            >
              {t("emails.audit.viewInApp")}
            </Button>
            {receiptUrl && (
              <Button
                href={receiptUrl}
                style={{
                  ...styles.button,
                  textAlign: "center",
                  display: "inline-block",
                  marginBottom: "12px",
                  width: "100%",
                  maxWidth: "240px",
                }}
              >
                {t("emails.audit.downloadReceipt")}
              </Button>
            )}
          </div>
        )}

        <CustomEmailFooter footerText={audit.organization.customEmailFooter} />

        <div
          style={{
            marginTop: "32px",
            paddingTop: "32px",
            borderTop: "1px solid #E4E4E7",
          }}
        >
          {isAdminEmail ? (
            <p
              style={{
                ...styles.p,
                marginBottom: "16px",
                fontSize: "14px",
                color: "#344054",
              }}
            >
              <Trans
                t={t}
                i18nKey="emails.footers.admin"
                values={{ workspace: audit.organization.name }}
                components={[
                  <span
                    key="slot0"
                    style={{ color: "#101828", fontWeight: "600" }}
                  />,
                  <br key="slot1" />,
                ]}
              />
            </p>
          ) : (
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
          )}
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
 * The HTML content of an email will be accessed by a server file to send email.
 * We cannot import a TSX component in a server file, so this renders the
 * template to an HTML string in the recipient's `locale`.
 */
export const auditUpdatesTemplateString = ({
  locale,
  audit,
  heading,
  prefs,
  assetCount,
  hideViewButton = false,
  isAdminEmail = false,
  completedAt,
  wasOverdue,
}: Props) =>
  renderEmail(
    <AuditUpdatesEmailTemplate
      audit={audit}
      heading={heading}
      prefs={prefs}
      assetCount={assetCount}
      hideViewButton={hideViewButton}
      isAdminEmail={isAdminEmail}
      completedAt={completedAt}
      wasOverdue={wasOverdue}
    />,
    locale
  );
