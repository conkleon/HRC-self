import { Text } from "@react-email/components";
import { Trans, useTranslation } from "react-i18next";
import { getAppName } from "~/modules/branding/instance-branding";
import type { BookingForEmail } from "../types";

/** The bold workspace name inside a footer sentence. */
const WORKSPACE_NAME = (
  <span key="slot0" style={{ color: "#101828", fontWeight: "600" }} />
);

/** Copyright line closing every booking email. */
function CopyrightLine() {
  return (
    <Text style={{ marginBottom: "32px", fontSize: "14px", color: "#344054" }}>
      {" "}
      {`© ${new Date().getFullYear()} ${getAppName()}`}
    </Text>
  );
}

/** Footer used when sending normal user emails */
export const UserFooter = ({ booking }: { booking: BookingForEmail }) => {
  const { t } = useTranslation();
  return (
    <>
      <Text style={{ fontSize: "14px", color: "#344054" }}>
        <Trans
          t={t}
          i18nKey="emails.footers.user"
          values={{
            email: booking.custodianUser!.email,
            workspace: booking.organization.name,
            ownerEmail: booking.organization.owner.email,
          }}
          components={[WORKSPACE_NAME, <br key="slot1" />]}
        />
      </Text>
      <CopyrightLine />
    </>
  );
};

/** Footer used when sending admin user emails */
export const AdminFooter = ({ booking }: { booking: BookingForEmail }) => {
  const { t } = useTranslation();
  return (
    <>
      <Text style={{ fontSize: "14px", color: "#344054" }}>
        <Trans
          t={t}
          i18nKey="emails.footers.admin"
          values={{ workspace: booking.organization.name }}
          components={[WORKSPACE_NAME, <br key="slot1" />]}
        />
      </Text>
      <CopyrightLine />
    </>
  );
};

/** The translation key of each notification reason's clause. */
const REASON_KEYS: Record<string, string> = {
  custodian: "emails.footers.reasonCustodian",
  creator: "emails.footers.reasonCreator",
  admin: "emails.footers.reasonAdmin",
  always_notify: "emails.footers.reasonAlwaysNotify",
  booking_recipient: "emails.footers.reasonBookingRecipient",
};

/**
 * Footer that provides contextual "why you received this" messaging
 * in booking notification emails.
 *
 * The `reason` parameter maps directly to the `NotificationRecipient.reason`
 * field resolved by `getBookingNotificationRecipients()`:
 *   - `"custodian"`: "you are the custodian of this booking"
 *   - `"creator"`: "you created this booking"
 *   - `"admin"`: "you manage bookings in the workspace" (every role in the
 *     workspace's booking-broadcast audience, Managers included)
 *   - `"always_notify"`: "you are set to always receive booking notifications"
 *   - `"booking_recipient"`: "you were added as a notification recipient"
 *
 * Falls back to a generic message for any unrecognized reason value,
 * providing forward compatibility if new reason types are added.
 *
 * @param booking - Used to display workspace name and owner contact email
 * @param recipientEmail - Shown in the footer so the user knows which
 *   address received the email
 * @param reason - The notification recipient reason string
 */
export const NotificationReasonFooter = ({
  booking,
  recipientEmail,
  reason,
}: {
  booking: BookingForEmail;
  recipientEmail: string;
  reason: string;
}) => {
  const { t } = useTranslation();
  const reasonText = t(REASON_KEYS[reason] ?? "emails.footers.reasonOther", {
    workspace: booking.organization.name,
  });

  return (
    <>
      <Text style={{ fontSize: "14px", color: "#344054" }}>
        <Trans
          t={t}
          i18nKey="emails.footers.reason"
          values={{
            email: recipientEmail,
            reason: reasonText,
            ownerEmail: booking.organization.owner.email,
          }}
          components={[<br key="slot0" />]}
        />
      </Text>
      <CopyrightLine />
    </>
  );
};
