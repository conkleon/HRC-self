import type { Asset, AssetReminder, User } from "@prisma/client";
import {
  Button,
  Column,
  Container,
  Head,
  Html,
  Row,
  Text,
} from "@react-email/components";
import type { TFunction } from "i18next";
import colors from "tailwindcss/colors";
import { CustomEmailFooter } from "~/emails/components/custom-footer";
import { LogoForEmail } from "~/emails/logo";
import { renderEmail } from "~/emails/render-email";
import { styles } from "~/emails/styles";
import type { AppLocale } from "~/i18n/config";
import { tForLocale } from "~/i18n/instance";
import { getAppName } from "~/modules/branding/instance-branding";
import { SERVER_URL } from "~/utils/env";
import { resolveUserDisplayName } from "~/utils/user";

type AssetAlertEmailProps = {
  /** The recipient's language; English when omitted. */
  locale?: AppLocale;
  user: Pick<User, "email" | "firstName" | "lastName" | "displayName">;
  asset: Pick<Asset, "id" | "title" | "mainImage" | "mainImageExpiration">;
  reminder: AssetReminder;
  workspaceName: string;
  isOwner?: boolean;
  customEmailFooter?: string | null;
};

/** Why the recipient gets this reminder, as the closing note. */
function reasonNote(
  t: TFunction,
  { user, workspaceName, isOwner }: AssetAlertEmailProps
) {
  return isOwner
    ? t("emails.reminder.ownerNote", { workspaceName })
    : t("emails.reminder.memberNote", {
        email: user.email,
        appName: getAppName(),
        workspaceName,
      });
}

/**
 * The plain-text asset reminder, in the recipient's language.
 *
 * @param props - The reminder, asset and recipient
 * @returns The text body
 */
export function assetAlertEmailText({
  locale,
  user,
  asset,
  reminder,
  workspaceName,
  isOwner,
  customEmailFooter,
}: AssetAlertEmailProps) {
  const t = tForLocale(locale);
  const userName = resolveUserDisplayName(user);
  const note = reasonNote(t, { user, asset, reminder, workspaceName, isOwner });

  return `${t("emails.reminder.title")}

${t("emails.reminder.intro", { userName })}

${asset.title}
${asset.id}

${t("emails.reminder.reminderLabel")} - ${reminder.name}

${reminder.message}

${SERVER_URL}/assets/${asset.id}

${note}
${customEmailFooter ? `\n---\n${customEmailFooter}` : ""}
${t("emails.common.thanks")}
${t("emails.common.team", { appName: getAppName() })}
`;
}

function isAssetImageExpired(expiry: Asset["mainImageExpiration"]) {
  if (!expiry) {
    return false;
  }

  const now = new Date();
  const expiration = new Date(expiry);

  return now > expiration;
}

function AssetAlertEmailTemplate({
  locale,
  asset,
  reminder,
  user,
  workspaceName,
  isOwner,
  customEmailFooter,
}: AssetAlertEmailProps) {
  const t = tForLocale(locale);
  const userName = resolveUserDisplayName(user);
  const note = reasonNote(t, { user, asset, reminder, workspaceName, isOwner });

  const isEmailExpired = isAssetImageExpired(asset.mainImageExpiration);

  return (
    <Html>
      <Head>
        <title>{t("emails.reminder.title")}</title>
      </Head>

      <Container
        style={{
          padding: "32px 16px",
          maxWidth: "600px",
          textAlign: "center",
        }}
      >
        <div
          style={{
            display: "flex",
            justifyContent: "center",
            alignItems: "center",
          }}
        >
          <LogoForEmail />
        </div>

        <div style={{ paddingTop: "8px" }}>
          <Text style={styles.h1}>{t("emails.reminder.title")}</Text>

          <Text style={{ marginBottom: "20px", ...styles.p }}>
            {t("emails.reminder.intro", { userName })}
          </Text>

          <Row
            style={{
              marginBottom: "32px",
              padding: "12px",
              border: `1px solid ${colors.gray["300"]}`,
              borderRadius: "4px",
            }}
          >
            {asset?.mainImage && !isEmailExpired ? (
              <Column>
                <img
                  src={asset.mainImage}
                  alt="asset"
                  style={{
                    width: "50px",
                    height: "50px",
                    borderRadius: "4px",
                    objectFit: "cover",
                    marginRight: "12px",
                  }}
                />
              </Column>
            ) : null}

            <Column>
              <Text
                style={{
                  ...styles.h2,
                  textAlign: "left",
                  margin: "0px !important",
                }}
              >
                {asset.title}
              </Text>
              <Text style={{ ...styles.p, textAlign: "left", margin: 0 }}>
                {asset.id}
              </Text>
            </Column>
          </Row>

          <Text
            style={{ ...styles.h2, marginBottom: "4px", textAlign: "left" }}
          >
            {reminder.name}
          </Text>
          <Text
            style={{ ...styles.p, marginBottom: "32px", textAlign: "left" }}
          >
            {reminder.message}
          </Text>

          <Button
            href={`${SERVER_URL}/assets/${asset.id}`}
            style={{
              ...styles.button,
              textAlign: "center",
              marginBottom: "30px",
            }}
          >
            {t("emails.reminder.openAsset")}
          </Button>

          <Text
            style={{
              ...styles.p,
              marginBottom: "48px",
              whiteSpace: "pre-line",
            }}
          >
            {note}
          </Text>

          <CustomEmailFooter footerText={customEmailFooter} />

          <div
            style={{
              display: "flex",
              justifyContent: "center",
              alignItems: "center",
            }}
          >
            <LogoForEmail />
          </div>
        </div>
      </Container>
    </Html>
  );
}

/**
 * Renders the asset reminder to an HTML string in the recipient's `locale`.
 *
 * @param props - The reminder, asset and recipient
 * @returns The rendered HTML
 */
export function assetAlertEmailHtmlString(props: AssetAlertEmailProps) {
  return renderEmail(<AssetAlertEmailTemplate {...props} />, props.locale);
}
