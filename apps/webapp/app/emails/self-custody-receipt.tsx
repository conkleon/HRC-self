/**
 * Self-Service Custody Receipt Email
 *
 * Sent to the volunteer themselves after they take or return an item on a
 * public self-service page, when their non-registered member record has an
 * email. It is their confirmation of what they now hold (or no longer hold).
 * A volunteer has no account, so the email carries no links into the app.
 *
 * The manager-facing counterpart is `self-custody-alert.tsx`.
 *
 * @see {@link file://./../modules/self-custody/notify.server.ts}
 * @see {@link file://./self-custody-alert.tsx}
 */
import { Container, Head, Html, Text } from "@react-email/components";
import type { TFunction } from "i18next";
import type { AppLocale } from "~/i18n/config";
import { tForLocale } from "~/i18n/instance";
import { getAppName } from "~/modules/branding/instance-branding";
import { emailGreeting } from "./custody-notice";
import { LogoForEmail } from "./logo";
import { renderEmail } from "./render-email";
import { styles } from "./styles";

/** What one receipt email confirms, to the volunteer. */
export type SelfCustodyReceiptProps = {
  /** The volunteer's language; English when omitted */
  locale?: AppLocale;
  /** The volunteer's NRM name, used in the greeting */
  volunteerName: string;
  /** Whether the volunteer took the item or returned it */
  kind: "taken" | "returned";
  /** The item, kit or unit count, as the self-service page named it */
  assetTitle: string;
  workspaceName: string;
};

/**
 * Subject line, e.g. "You took Radio #12".
 *
 * @param props - The receipt
 * @returns The subject
 */
export function selfCustodyReceiptSubject({
  locale,
  kind,
  assetTitle,
}: SelfCustodyReceiptProps): string {
  const t = tForLocale(locale);
  return kind === "taken"
    ? t("emails.selfCustody.receiptSubjectTaken", { assetTitle })
    : t("emails.selfCustody.receiptSubjectReturned", { assetTitle });
}

/** The one sentence that confirms what happened. */
function summary(
  t: TFunction,
  { kind, assetTitle, workspaceName }: SelfCustodyReceiptProps
) {
  return kind === "taken"
    ? t("emails.selfCustody.receiptTaken", { assetTitle, workspaceName })
    : t("emails.selfCustody.receiptReturned", { assetTitle, workspaceName });
}

/**
 * Plain-text version of the receipt.
 *
 * @param props - The receipt
 * @returns The text body
 */
export function selfCustodyReceiptText(props: SelfCustodyReceiptProps): string {
  const t = tForLocale(props.locale);
  return `${emailGreeting(t, props.volunteerName)}

${summary(t, props)}

${t("emails.selfCustody.notYou")}

${t("emails.selfCustody.receiptWhy", { workspaceName: props.workspaceName })}

${t("emails.common.team", { appName: getAppName() })}
`;
}

/** React Email template for the receipt. */
function SelfCustodyReceiptTemplate(props: SelfCustodyReceiptProps) {
  const t = tForLocale(props.locale);
  return (
    <Html>
      <Head>
        <title>{selfCustodyReceiptSubject(props)}</title>
      </Head>

      <Container style={{ padding: "32px 16px", maxWidth: "100%" }}>
        <LogoForEmail />

        <div style={{ paddingTop: "8px" }}>
          <Text style={{ ...styles.p }}>
            {emailGreeting(t, props.volunteerName)}
          </Text>

          <Text style={{ ...styles.p }}>{summary(t, props)}</Text>

          <div
            style={{
              backgroundColor: "#FFF8E1",
              border: "1px solid #FFE082",
              borderRadius: "8px",
              padding: "12px 16px",
              marginBottom: "16px",
            }}
          >
            <Text style={{ ...styles.p, margin: 0 }}>
              {t("emails.selfCustody.notYou")}
            </Text>
          </div>

          <Text style={{ ...styles.p }}>
            {t("emails.selfCustody.receiptWhy", {
              workspaceName: props.workspaceName,
            })}
          </Text>

          <Text style={{ ...styles.p, marginBottom: "32px" }}>
            {t("emails.common.team", { appName: getAppName() })}
          </Text>
        </div>
      </Container>
    </Html>
  );
}

/**
 * HTML version of the receipt.
 *
 * @param props - The receipt
 * @returns The rendered HTML
 */
export function selfCustodyReceiptHtml(
  props: SelfCustodyReceiptProps
): Promise<string> {
  return renderEmail(<SelfCustodyReceiptTemplate {...props} />, props.locale);
}
