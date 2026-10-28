import {
  Button,
  Html,
  Text,
  Head,
  Container,
  Section,
} from "@react-email/components";
import { Trans, useTranslation } from "react-i18next";
import { config } from "~/config/shelf.config";
import type { AppLocale } from "~/i18n/config";
import { getAppName } from "~/modules/branding/instance-branding";
import type { InviteWithInviterAndOrg } from "~/modules/invite/types";
import { SERVER_URL, SUPPORT_EMAIL } from "~/utils/env";
import { resolveUserDisplayName } from "~/utils/user";
import { CustomEmailFooter } from "./components/custom-footer";
import { LogoForEmail } from "./logo";
import { renderEmail } from "./render-email";
import { styles } from "./styles";

interface Props {
  /** The invitee's language; English when omitted. */
  locale?: AppLocale;
  invite: InviteWithInviterAndOrg;
  token: string;
  extraMessage?: string | null;
}

export function InvitationEmailTemplate({
  invite,
  token,
  extraMessage,
}: Props) {
  const { t } = useTranslation();
  const { emailPrimaryColor } = config;
  const inviterName = resolveUserDisplayName(invite.inviter);
  return (
    <Html>
      <Head>
        <title>{t("emails.invite.title", { appName: getAppName() })}</title>
      </Head>

      <Container
        style={{ padding: "32px 16px", maxWidth: "600px", margin: "0 auto" }}
      >
        <LogoForEmail />

        <div style={{ paddingTop: "8px" }}>
          <Text style={{ marginBottom: "24px", ...styles.p }}>
            {t("emails.common.howdy")}
            <br />
            {t("emails.invite.body", {
              inviterName,
              appName: getAppName(),
              workspace: invite.organization.name,
            })}{" "}
            {t("emails.invite.clickToAccept")}
          </Text>

          {extraMessage ? (
            <Section
              style={{
                padding: "16px",
                borderRadius: "8px",
                border: "1px solid #E5E7EB",
                backgroundColor: "#F9FAFB",
                marginBottom: "24px",
              }}
            >
              <Text
                style={{
                  fontSize: "14px",
                  fontWeight: "600",
                  color: "#6B7280",
                  margin: "0 0 8px 0",
                }}
              >
                {t("emails.invite.messageFrom", { inviterName })}
              </Text>

              <Text
                style={{
                  fontSize: "15px",
                  color: "#111827",
                  margin: "0px",
                  whiteSpace: "pre-wrap",
                  lineHeight: "1.5",
                }}
              >
                {extraMessage}
              </Text>
            </Section>
          ) : null}

          <Button
            href={`${SERVER_URL}/accept-invite/${invite.id}?token=${token}`}
            style={{ ...styles.button, textAlign: "center" }}
          >
            {t("emails.invite.accept")}
          </Button>
          <Text style={{ ...styles.p, marginBottom: "24px" }}>
            {t("emails.invite.afterSetup")}{" "}
            {t("emails.common.contactSupport", { supportEmail: SUPPORT_EMAIL })}
          </Text>

          <Text style={{ marginBottom: "32px", ...styles.p }}>
            {t("emails.common.thanks")} <br />
            {t("emails.common.team", { appName: getAppName() })}
          </Text>

          <CustomEmailFooter
            footerText={invite.organization.customEmailFooter}
          />

          <Text style={{ fontSize: "14px", color: "#344054" }}>
            <Trans
              t={t}
              i18nKey="emails.common.automaticEmail"
              values={{ appName: getAppName(), email: invite.inviteeEmail }}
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
 * Renders the invitation email to an HTML string in the invitee's `locale`,
 * for server code that cannot import a TSX component.
 */
export const invitationTemplateString = ({
  locale,
  token,
  invite,
  extraMessage,
}: Props) =>
  renderEmail(
    <InvitationEmailTemplate
      token={token}
      invite={invite}
      extraMessage={extraMessage}
    />,
    locale
  );
