/**
 * Change Email Address Email
 *
 * Carries the one-time code that confirms a user's new email address, in the
 * user's language: a plain-text body and an HTML version.
 *
 * @see {@link file://../routes/_layout+/account-details.general.tsx} sends it
 */
import { Container, Head, Html, Text } from "@react-email/components";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";
import type { AppLocale } from "~/i18n/config";
import { getAppName } from "~/modules/branding/instance-branding";
import type { UserNameFields } from "~/utils/user";
import { resolveUserDisplayName } from "~/utils/user";
import { renderEmail } from "./render-email";
import { styles } from "./styles";

/** "Howdy Sam," or, for a user with no name, "Howdy,". */
function greeting(t: TFunction, user: UserNameFields) {
  const name = resolveUserDisplayName(user);
  return name
    ? t("emails.changeEmail.greeting", { name })
    : t("emails.changeEmail.greetingNoName");
}

/**
 * The plain-text version of the change email address email.
 *
 * @param args.t - Translates into the user's language
 */
export const changeEmailAddressTextEmail = ({
  t,
  otp,
  user,
}: {
  t: TFunction;
  otp: string;
  user: UserNameFields & { email: string };
}) => `${greeting(t, user)}

${t("emails.changeEmail.codeIs")} ${otp}

${t("emails.changeEmail.dontShare")}

${t("emails.changeEmail.expires")}

${t("emails.common.kindRegards")}
${t("emails.common.team", { appName: getAppName() })}`;

function ChangeEmailAddressHtmlEmailTemplate({
  otp,
  user,
}: {
  otp: string;
  user: UserNameFields & { email: string };
}) {
  const { t } = useTranslation();
  return (
    <Html>
      <Head>
        <title>{`🔐 ${t("emails.changeEmail.codeIs")} ${otp}`}</title>
      </Head>

      <Container style={{ maxWidth: "100%" }}>
        <div style={{ paddingTop: "8px" }}>
          <Text style={{ ...styles.p }}>{greeting(t, user)}</Text>
          <Text style={{ ...styles.p }}>{t("emails.changeEmail.codeIs")}</Text>
          <h2>
            <b>{otp}</b>
          </h2>
          <Text style={{ ...styles.p }}>
            {t("emails.changeEmail.dontShare")}
          </Text>
          <Text style={{ ...styles.p }}>
            {t("emails.changeEmail.expires")}
            <br />
            <br />
            {t("emails.common.kindRegards")}
            <br />
            {t("emails.common.team", { appName: getAppName() })}
          </Text>
        </div>
      </Container>
    </Html>
  );
}

/**
 * Renders the change email address email to an HTML string in the user's
 * `locale`, for server code that cannot import a TSX component.
 */
export const changeEmailAddressHtmlEmail = (
  otp: string,
  user: UserNameFields & { email: string },
  locale?: AppLocale
) =>
  renderEmail(
    <ChangeEmailAddressHtmlEmailTemplate otp={otp} user={user} />,
    locale
  );
