import { Html, Text, Head, Container } from "@react-email/components";
import { Trans, useTranslation } from "react-i18next";
import { config } from "~/config/shelf.config";
import type { AppLocale } from "~/i18n/config";
import { getAppName } from "~/modules/branding/instance-branding";
import { SUPPORT_EMAIL } from "~/utils/env";
import { CustomEmailFooter } from "./components/custom-footer";
import { LogoForEmail } from "./logo";
import { renderEmail } from "./render-email";
import { styles } from "./styles";

interface Props {
  /** The recipient's language; English when omitted. */
  locale?: AppLocale;
  orgName: string;
  previousRole: string;
  newRole: string;
  recipientEmail: string;
  customEmailFooter?: string | null;
}

export function RoleChangeEmailTemplate({
  orgName,
  previousRole,
  newRole,
  recipientEmail,
  customEmailFooter,
}: Props) {
  const { t } = useTranslation();
  const { emailPrimaryColor } = config;
  return (
    <Html>
      <Head>
        <title>{t("emails.access.roleChangedTitle")}</title>
      </Head>

      <Container
        style={{ padding: "32px 16px", maxWidth: "600px", margin: "0 auto" }}
      >
        <LogoForEmail />

        <div style={{ paddingTop: "8px" }}>
          <Text style={{ marginBottom: "24px", ...styles.p }}>
            {t("emails.common.howdy")}
            <br />
            <Trans
              t={t}
              i18nKey="emails.access.roleChangedHtml"
              values={{ orgName, previousRole, newRole }}
              components={[
                <strong key="slot0" />,
                <strong key="slot1" />,
                <strong key="slot2" />,
              ]}
            />
          </Text>

          <Text style={{ ...styles.p, marginBottom: "24px" }}>
            {t("emails.access.roleChangedMistake")}{" "}
            {t("emails.common.contactSupport", { supportEmail: SUPPORT_EMAIL })}
          </Text>

          <Text style={{ marginBottom: "32px", ...styles.p }}>
            {t("emails.common.thanks")} <br />
            {t("emails.common.team", { appName: getAppName() })}
          </Text>

          <CustomEmailFooter footerText={customEmailFooter} />

          <Text style={{ fontSize: "14px", color: "#344054" }}>
            <Trans
              t={t}
              i18nKey="emails.common.automaticEmail"
              values={{ appName: getAppName(), email: recipientEmail }}
              components={[
                <span key="slot0" style={{ color: emailPrimaryColor }} />,
              ]}
            />
          </Text>
        </div>
      </Container>
    </Html>
  );
}

/**
 * Renders the role-change email to an HTML string in the recipient's
 * `locale`, for server code that cannot import a TSX component.
 */
export const roleChangeTemplateString = (props: Props) =>
  renderEmail(<RoleChangeEmailTemplate {...props} />, props.locale);
