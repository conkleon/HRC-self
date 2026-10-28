import {
  Button,
  Html,
  Head,
  Container,
    Heading,
  Link,
} from "@react-email/components";
import type { TFunction } from "i18next";
import { Trans, useTranslation } from "react-i18next";
import { config } from "~/config/shelf.config";
import type { AppLocale } from "~/i18n/config";
import {
  BOOKING_EMAIL_ASSETS_DISPLAY_LIMIT,
  type ReservationEmailAsset,
  type ReservationEmailModelRequest,
} from "~/modules/booking/constants";
import { getAppName } from "~/modules/branding/instance-branding";
import { formatDate, type ResolvedFormatPrefs } from "~/utils/date-format";
import { SERVER_URL } from "~/utils/env";
import { resolveUserDisplayName } from "~/utils/user";
import { CustomEmailFooter } from "./components/custom-footer";
import {
  AdminFooter,
  NotificationReasonFooter,
  UserFooter,
} from "./components/footers";
import { LogoForEmail } from "./logo";
import { renderEmail } from "./render-email";
import { styles } from "./styles";
import type {
  BookingEmailActor,
  BookingEmailActorLabel,
  BookingForEmail,
} from "./types";

/** The translation key for each actor line label. */
export const BOOKING_EMAIL_ACTOR_LABEL_KEYS: Record<
  BookingEmailActorLabel,
  string
> = {
  "Reserved by": "emails.booking.actorReservedBy",
  "Completed by": "emails.booking.actorCompletedBy",
  "Extended by": "emails.booking.actorExtendedBy",
  "Reverted by": "emails.booking.actorRevertedBy",
  "Cancelled by": "emails.booking.actorCancelledBy",
  "Deleted by": "emails.booking.actorDeletedBy",
  "Updated by": "emails.booking.actorUpdatedBy",
};

/**
 * The actor line's text after the label: "<name> on <date, time>", with the
 * moment in the recipient's own date, time and time zone preferences. The HTML
 * template and the plain-text body both use it, so the two always agree.
 */
export function formatBookingEmailActorDetail(
  t: TFunction,
  actor: BookingEmailActor,
  prefs: ResolvedFormatPrefs
) {
  return t("emails.booking.actorDetail", {
    name: actor.name,
    date: formatDate(actor.at, prefs, { includeTime: true }),
  });
}

interface Props {
  /** The recipient's language; English when omitted. */
  locale?: AppLocale;
  heading: string;
  booking: BookingForEmail;
  /**
   * Who performed the action and when, shown directly under the heading.
   * Leave it out for emails nobody triggered, such as scheduled reminders.
   */
  actor?: BookingEmailActor;
  assetCount: number;
  /** Resolved formatting prefs — the recipient's, for recipient-specific dates. */
  prefs: ResolvedFormatPrefs;
  /**
   * Leaves out every link to the booking page: for a booking that no longer
   * exists, and for a recipient with no account (a non-registered member).
   */
  hideViewButton?: boolean;
  isAdminEmail?: boolean;
  cancellationReason?: string;
  changes?: string[];
  /** Only provided for reservation emails */
  assets?: ReservationEmailAsset[];
  /**
   * Outstanding model-level reservations (Phase 3d — Book-by-Model).
   * Only provided for reservation emails. When absent or empty, the
   * "Requested models" section is not rendered.
   */
  modelRequests?: ReservationEmailModelRequest[];
  /**
   * The reason why this recipient is receiving the notification
   * (e.g., "custodian", "creator", "admin"). When provided, the email
   * renders a `NotificationReasonFooter` instead of the legacy
   * `UserFooter`/`AdminFooter`. Optional for backward compatibility
   * with callers that haven't adopted the granular notification system.
   */
  recipientReason?: string;
  /**
   * The email address of the specific recipient. Displayed in the
   * `NotificationReasonFooter` so the user knows which address
   * received the email. Optional for backward compatibility — only
   * meaningful when `recipientReason` is also provided.
   */
  recipientEmail?: string;
}

/**
 * The HTML email sent for booking lifecycle events: reserved, completed,
 * extended, reverted, cancelled, deleted, updated, and the scheduled
 * reminders. One template serves them all; `heading` names the event and the
 * optional sections (actor line, booked items, requested models, cancellation
 * reason, change list) appear only when their prop is given.
 *
 * Every date is formatted with `prefs`, which are the RECIPIENT's resolved
 * preferences, so each person sees times in their own format and time zone.
 */
export function BookingUpdatesEmailTemplate({
  booking,
  heading,
  actor,
  prefs,
  assetCount,
  hideViewButton = false,
  isAdminEmail = false,
  cancellationReason,
  changes,
  assets,
  modelRequests,
  recipientReason,
  recipientEmail,
}: Props) {
  const { t } = useTranslation();
  // Phase 3d (Book-by-Model): only surface outstanding model-level
  // reservations. Fulfilled rows carry a `fulfilledAt` timestamp and
  // represent historical fulfilment — they shouldn't appear in a
  // reservation notification email.
  const outstandingModelRequests = (modelRequests ?? []).filter(
    (req) => req.fulfilledAt === null
  );
  const fromDate = formatDate(booking.from as Date, prefs, {
    includeTime: true,
  });
  const toDate = formatDate(booking.to as Date, prefs, {
    includeTime: true,
  });
  return (
    <Html>
      <Head>
        <title>{t("emails.booking.title", { appName: getAppName() })}</title>
      </Head>

      <Container
        style={{
          padding: "32px 16px",
          textAlign: "center",
          maxWidth: "600px",
          margin: "0 auto",
        }}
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
          {actor ? (
            <p style={{ ...styles.p }}>
              <span style={{ color: "#101828", fontWeight: "600" }}>
                {`${t(BOOKING_EMAIL_ACTOR_LABEL_KEYS[actor.label])}:`}
              </span>{" "}
              {formatBookingEmailActorDetail(t, actor, prefs)}
            </p>
          ) : null}
          <Heading as="h2" style={{ ...styles.h2 }}>
            {t("emails.booking.summary", {
              bookingName: booking.name,
              count: assetCount,
            })}
          </Heading>
          <p style={{ ...styles.p }}>
            <span style={{ color: "#101828", fontWeight: "600" }}>
              {t("emails.booking.custodian")}:
            </span>{" "}
            {resolveUserDisplayName(booking.custodianUser) ||
              booking.custodianTeamMember?.name}
          </p>
          <p style={{ ...styles.p }}>
            <span style={{ color: "#101828", fontWeight: "600" }}>
              {t("emails.booking.from")}:
            </span>{" "}
            {fromDate}
          </p>
          <p style={{ ...styles.p }}>
            <span style={{ color: "#101828", fontWeight: "600" }}>
              {t("emails.booking.to")}:
            </span>{" "}
            {toDate}
          </p>
        </div>

        {assets && assets.length > 0 && (
          <div
            style={{
              textAlign: "left",
              margin: "24px 32px",
              backgroundColor: "#F9FAFB",
              borderRadius: "8px",
              border: "1px solid #EAECF0",
              padding: "16px 20px",
            }}
          >
            <p
              style={{
                ...styles.p,
                fontWeight: "600",
                color: "#101828",
                marginBottom: "12px",
              }}
            >
              {t("emails.booking.bookedItems")}
            </p>
            {assets
              .slice(0, BOOKING_EMAIL_ASSETS_DISPLAY_LIMIT)
              .map((bookingAsset) => (
                <div
                  key={bookingAsset.id}
                  style={{
                    padding: "6px 0",
                    borderBottom: "1px solid #EAECF0",
                  }}
                >
                  <span
                    style={{
                      ...styles.p,
                      margin: "0",
                      color: "#101828",
                      fontWeight: "500",
                    }}
                  >
                    {bookingAsset.asset.title}
                    {bookingAsset.quantity > 1 && ` × ${bookingAsset.quantity}`}
                  </span>
                  {bookingAsset.asset.category?.name && (
                    <span
                      style={{
                        ...styles.p,
                        margin: "0 0 0 8px",
                        color: "#667085",
                        fontSize: "13px",
                      }}
                    >
                      · {bookingAsset.asset.category.name}
                    </span>
                  )}
                </div>
              ))}
            {assets.length > BOOKING_EMAIL_ASSETS_DISPLAY_LIMIT && (
              <p
                style={{
                  ...styles.p,
                  color: "#667085",
                  fontSize: "13px",
                  marginTop: "8px",
                }}
              >
                {hideViewButton ? (
                  t("emails.booking.andMore", {
                    count: assets.length - BOOKING_EMAIL_ASSETS_DISPLAY_LIMIT,
                  })
                ) : (
                  <Trans
                    t={t}
                    i18nKey="emails.booking.andMoreWithLink"
                    values={{
                      count: assets.length - BOOKING_EMAIL_ASSETS_DISPLAY_LIMIT,
                    }}
                    components={[
                                            <Link
                        key="slot0"
                        href={`${SERVER_URL}/bookings/${booking.id}?orgId=${booking.organizationId}`}
                        style={{ color: config.emailPrimaryColor }}
                      />,
                    ]}
                  />
                )}
              </p>
            )}
          </div>
        )}

        {/*
         * Phase 3d (Book-by-Model): outstanding model-level reservations
         * that have yet to be fulfilled by scanning a concrete asset.
         * Rendered as a sibling block after "Booked items" using the
         * shared list style so the two sections read as a pair.
         */}
        {outstandingModelRequests.length > 0 && (
          <div
            style={{
              textAlign: "left",
              margin: "24px 32px",
              backgroundColor: "#F9FAFB",
              borderRadius: "8px",
              border: "1px solid #EAECF0",
              padding: "16px 20px",
            }}
          >
            <p
              style={{
                ...styles.p,
                fontWeight: "600",
                color: "#101828",
                marginBottom: "12px",
              }}
            >
              {t("emails.booking.requestedModels")}
            </p>
            <ul style={{ margin: "0", paddingLeft: "20px" }}>
              {outstandingModelRequests.map((req) => (
                <li
                  key={req.id}
                  style={{
                    ...styles.li,
                    marginBottom: "4px",
                  }}
                >
                  <span style={{ fontWeight: 500, color: "#101828" }}>
                    {req.quantity - req.fulfilledQuantity} ×
                  </span>{" "}
                  {req.assetModel.name}
                </li>
              ))}
            </ul>
          </div>
        )}

        {cancellationReason && (
          <div
            style={{
              margin: "0 0 24px",
              padding: "16px",
              borderBottom: "3px solid #F79009",
              backgroundColor: "#FFFAEB",
              textAlign: "left",
              borderRadius: "4px",
            }}
          >
            <p
              style={{
                ...styles.p,
                margin: "0 0 4px",
                fontWeight: "600",
              }}
            >
              {t("emails.booking.cancellationReason")}
            </p>
            <p style={{ ...styles.p, margin: "0" }}>{cancellationReason}</p>
          </div>
        )}

        {changes && changes.length > 0 && (
          <div
            style={{
              textAlign: "left",
              margin: "24px 0",
              backgroundColor: "#F9FAFB",
              borderRadius: "8px",
              border: "1px solid #EAECF0",
              padding: "16px 20px",
            }}
          >
            <p
              style={{
                ...styles.p,
                fontWeight: "600",
                color: "#101828",
                marginBottom: "8px",
              }}
            >
              {t("emails.booking.whatChanged")}
            </p>
            <ul style={{ margin: "0", paddingLeft: "20px" }}>
              {changes.map((change, i, arr) => {
                // why: duplicate change strings would collide on `key={change}`,
                // so disambiguate with an occurrence counter. Keeps the key
                // content-derived (no array-index-as-key) while handling the
                // rare case where the server reports the same change twice.
                const occurrence = arr
                  .slice(0, i)
                  .filter((c) => c === change).length;
                return (
                  <li
                    key={`${change}#${occurrence}`}
                    style={{ ...styles.li, marginBottom: "4px" }}
                  >
                    {change}
                  </li>
                );
              })}
            </ul>
          </div>
        )}

        {!hideViewButton && (
          <Button
            href={`${SERVER_URL}/bookings/${booking.id}?orgId=${booking.organizationId}`}
            style={{
              ...styles.button,
              textAlign: "center",
              marginBottom: "32px",
            }}
          >
            {t("emails.booking.viewInApp")}
          </Button>
        )}

        <CustomEmailFooter
          footerText={booking.organization.customEmailFooter}
        />

        {recipientReason && recipientEmail ? (
          <NotificationReasonFooter
            booking={booking}
            recipientEmail={recipientEmail}
            reason={recipientReason}
          />
        ) : isAdminEmail ? (
          <AdminFooter booking={booking} />
        ) : (
          <UserFooter booking={booking} />
        )}
      </Container>
    </Html>
  );
}

/**
 * Renders {@link BookingUpdatesEmailTemplate} to an HTML string, for server
 * code that sends the email and cannot import a TSX component, in the
 * recipient's `locale`. Every prop is passed through unchanged.
 */
export const bookingUpdatesTemplateString = (props: Props) =>
  renderEmail(<BookingUpdatesEmailTemplate {...props} />, props.locale);
