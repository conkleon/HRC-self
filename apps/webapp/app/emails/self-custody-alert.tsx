/**
 * Self-Service Custody Alert Email
 *
 * Sent to every member whose role has `notifications.selfCustodyAlerts`
 * (Owner, Administrator, Manager) when a volunteer takes or returns an item on
 * a public self-service page: by scanning its QR code, or from the workspace's
 * browse list. A return carries the volunteer's note, when they left one.
 *
 * @see {@link file://./../modules/self-custody/notify.server.ts}
 */
import { Button, Container, Head, Html, Text } from "@react-email/components";
import type { TFunction } from "i18next";
import type { AppLocale } from "~/i18n/config";
import { tForLocale } from "~/i18n/instance";
import { getAppName } from "~/modules/branding/instance-branding";
import { emailGreeting } from "./custody-notice";
import { LogoForEmail } from "./logo";
import { renderEmail } from "./render-email";
import { styles } from "./styles";

/** What one alert email reports, for one recipient. */
export type SelfCustodyAlertProps = {
  /** The recipient's language; English when omitted. */
  locale?: AppLocale;
  /** The recipient's greeting name, empty or null when unknown. */
  firstName: string | null;
  /** Whether the volunteer took the item or returned it. */
  kind: "taken" | "returned";
  assetTitle: string;
  /** Absolute link to the asset in Shelf. */
  assetUrl: string;
  /** The volunteer's NRM name. */
  volunteerName: string;
  workspaceName: string;
  /** How the volunteer reached the item. Defaults to "scan". */
  source?: "scan" | "list";
  /** The volunteer's note on a return; null or omitted when they left none. */
  note?: string | null;
};

/**
 * Subject line, e.g. "Maria P. took Radio #12".
 *
 * @param props - The alert
 * @returns The subject
 */
export function selfCustodyAlertSubject({
  locale,
  kind,
  assetTitle,
  volunteerName,
}: SelfCustodyAlertProps): string {
  const t = tForLocale(locale);
  const values = { volunteerName, assetTitle };
  return kind === "taken"
    ? t("emails.selfCustody.alertSubjectTaken", values)
    : t("emails.selfCustody.alertSubjectReturned", values);
}

/** The one sentence that says what happened. */
function summary(
  t: TFunction,
  { kind, assetTitle, volunteerName, source = "scan" }: SelfCustodyAlertProps
) {
  const values = { volunteerName, assetTitle };
  if (kind === "taken") {
    return source === "list"
      ? t("emails.selfCustody.alertTakenFromList", values)
      : t("emails.selfCustody.alertTakenByScan", values);
  }
  return source === "list"
    ? t("emails.selfCustody.alertReturnedFromList", values)
    : t("emails.selfCustody.alertReturnedByScan", values);
}

/**
 * Plain-text version of the alert.
 *
 * @param props - The alert
 * @returns The text body
 */
export function selfCustodyAlertText(props: SelfCustodyAlertProps): string {
  const t = tForLocale(props.locale);
  return `${emailGreeting(t, props.firstName ?? "")}

${summary(t, props)}
${props.note ? `\n${t("emails.selfCustody.theirNote")}:\n${props.note}\n` : ""}
${t("emails.selfCustody.workspace")}: ${props.workspaceName}
${t("emails.selfCustody.viewItem")}: ${props.assetUrl}

${t("emails.selfCustody.alertWhy")}

${t("emails.common.team", { appName: getAppName() })}
`;
}

/** React Email template for the alert. */
function SelfCustodyAlertTemplate(props: SelfCustodyAlertProps) {
  const t = tForLocale(props.locale);
  return (
    <Html>
      <Head>
        <title>{selfCustodyAlertSubject(props)}</title>
      </Head>

      <Container style={{ padding: "32px 16px", maxWidth: "100%" }}>
        <LogoForEmail />

        <div style={{ paddingTop: "8px" }}>
          <Text style={{ ...styles.p }}>
            {emailGreeting(t, props.firstName ?? "")}
          </Text>

          <Text style={{ ...styles.p }}>{summary(t, props)}</Text>

          {props.note ? (
            <div
              style={{
                backgroundColor: "#FFF8E1",
                border: "1px solid #FFE082",
                borderRadius: "6px",
                padding: "12px 16px",
                marginBottom: "16px",
              }}
            >
              <Text style={{ ...styles.p, margin: 0 }}>
                <strong>{t("emails.selfCustody.theirNote")}</strong>
              </Text>
              <Text style={{ ...styles.p, margin: 0, whiteSpace: "pre-wrap" }}>
                {props.note}
              </Text>
            </div>
          ) : null}

          <Text style={{ ...styles.p }}>
            {t("emails.selfCustody.workspace")}:{" "}
            <strong>{props.workspaceName}</strong>
          </Text>

          <Button
            href={props.assetUrl}
            style={{
              ...styles.button,
              textAlign: "center" as const,
              maxWidth: "200px",
              marginBottom: "24px",
            }}
          >
            {t("emails.selfCustody.viewItem")}
          </Button>

          <Text style={{ ...styles.p }}>
            {t("emails.selfCustody.alertWhy")}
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
 * HTML version of the alert.
 *
 * @param props - The alert
 * @returns The rendered HTML
 */
export function selfCustodyAlertHtml(
  props: SelfCustodyAlertProps
): Promise<string> {
  return renderEmail(<SelfCustodyAlertTemplate {...props} />, props.locale);
}
