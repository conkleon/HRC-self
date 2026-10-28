import type { TFunction } from "i18next";
import { db } from "~/database/db.server";
import {
  BOOKING_EMAIL_ACTOR_LABEL_KEYS,
  bookingUpdatesTemplateString,
  formatBookingEmailActorDetail,
} from "~/emails/bookings-updates-template";
import { sendEmail } from "~/emails/mail.server";
import type {
  BookingEmailActor,
  BookingEmailActorLabel,
  BookingForEmail,
} from "~/emails/types";
import type { AppLocale } from "~/i18n/config";
import { getLocalesForEmails, getTForLocale } from "~/i18n/i18n.server";
import { getAppName } from "~/modules/branding/instance-branding";
import type { ClientHint } from "~/utils/client-hints";
import { calcTimeDifference } from "~/utils/date-fns";
import type { ResolvedFormatPrefs } from "~/utils/date-format";
import { formatDate, resolveFormatPrefs } from "~/utils/date-format";
import { SERVER_URL } from "~/utils/env";
import { ShelfError } from "~/utils/error";
import { Logger } from "~/utils/logger";
import { resolveUserDisplayName } from "~/utils/user";
import { BOOKING_INCLUDE_FOR_EMAIL } from "./constants";
import { recipientCanOpenBooking } from "./notification-recipient-helpers";
import { getBookingNotificationRecipients } from "./notification-recipients.server";
import { USER_NAME_SELECT } from "../user/fields";

type BasicEmailContentArgs = {
  /** Translates into the recipient's language. */
  t: TFunction;
  bookingName: string;
  assetsCount: number;
  custodian: string;
  from: Date;
  to: Date;
  bookingId: string;
  /** Resolved formatting prefs: the recipient's for the fan-out, the acting user's elsewhere. */
  prefs: ResolvedFormatPrefs;
  customEmailFooter?: string | null;
  /** Who performed the action and when. Leave out for scheduled emails. */
  actor?: BookingEmailActor;
  /**
   * Whether the body ends with the link to the booking page. `false` for a
   * recipient with no account (a non-registered member), who cannot open it.
   * Defaults to `true`.
   */
  showBookingLink?: boolean;
};

/**
 * The plain-text body shared by every booking email: the event sentence, the
 * actor line (when there is an actor) on the line right after it, any
 * event-specific details, then the booking summary and, for a recipient who
 * can sign in, the link to the booking.
 *
 * @param emailContent - The event sentence, e.g. `Your booking has been cancelled: "X".`
 * @param emailDetails - Blocks that follow the actor line, e.g. a cancellation reason
 */
export const baseBookingTextEmailContent = ({
  t,
  bookingName,
  custodian,
  from,
  to,
  bookingId,
  assetsCount,
  emailContent,
  emailDetails,
  prefs,
  customEmailFooter,
  actor,
  showBookingLink = true,
}: BasicEmailContentArgs & { emailContent: string; emailDetails?: string }) => {
  const fromDate = formatDate(from, prefs, { includeTime: true });
  const toDate = formatDate(to, prefs, { includeTime: true });
  const actorLine = actor
    ? `\n${t(
        BOOKING_EMAIL_ACTOR_LABEL_KEYS[actor.label]
      )}: ${formatBookingEmailActorDetail(t, actor, prefs)}`
    : "";
  const details = emailDetails ? `\n\n${emailDetails}` : "";
  const bookingLink = showBookingLink
    ? `\n${t(
        "emails.booking.viewLinkIntro"
      )}\n${SERVER_URL}/bookings/${bookingId}\n`
    : "";
  return `${t("emails.common.howdy")}

${emailContent}${actorLine}${details}

${t("emails.booking.summary", { bookingName, count: assetsCount })}

${t("emails.booking.custodian")}: ${custodian}
${t("emails.booking.from")}: ${fromDate}
${t("emails.booking.to")}: ${toDate}
${bookingLink}${customEmailFooter ? `\n---\n${customEmailFooter}` : ""}
${t("emails.common.thanks")}
${t("emails.common.team", { appName: getAppName() })}
`;
};

/**
 * How long until `date`, in whole hours or minutes, in the recipient's
 * language: "3 hours", "45 minutes".
 *
 * @param t - Translates into the recipient's language
 * @param date - The moment the booking is due
 */
export function bookingTimeRemaining(t: TFunction, date: Date): string {
  const { hours, minutes } = calcTimeDifference(new Date(date), new Date());
  if (hours > 0) return t("emails.booking.hours", { count: hours });
  return t("emails.booking.minutes", { count: Math.max(minutes, 0) });
}

/**
 * One translator per recipient of a booking email fan-out, resolved from each
 * address's saved language in a single query.
 *
 * @param emails - Every recipient's address
 * @returns A lookup from address to that recipient's `t`
 */
export async function getBookingEmailTranslators(
  emails: string[]
): Promise<(email: string) => { t: TFunction; locale: AppLocale }> {
  const localeFor = await getLocalesForEmails(emails);
  return (email) => {
    const locale = localeFor(email);
    return { t: getTForLocale(locale), locale };
  };
}

/**
 * Looks up the person behind a booking action, for the actor line of the
 * emails it sends. The name is their display name; a user with no name at all
 * is shown by email address.
 *
 * `at` is read from the clock here, so call this once per action before the
 * fan-out and every recipient sees the same moment.
 *
 * Best effort: returns `undefined` (the email goes out without the line) when
 * there is no acting user or the lookup fails. A missing detail in a
 * notification must never fail the action that sent it.
 *
 * @param args.userId - The acting user; `undefined` for system-run actions
 * @param args.label - What they did, e.g. "Cancelled by"
 */
export async function resolveBookingEmailActor({
  userId,
  label,
}: {
  userId: string | null | undefined;
  label: BookingEmailActorLabel;
}): Promise<BookingEmailActor | undefined> {
  if (!userId) return undefined;

  try {
    const user = await db.user.findUnique({
      where: { id: userId },
      select: { email: true, ...USER_NAME_SELECT },
    });
    if (!user) return undefined;

    const name = resolveUserDisplayName(user) || user.email;
    return { label, name, at: new Date() };
  } catch (cause) {
    Logger.error(
      new ShelfError({
        cause,
        message: "Failed to look up the acting user for a booking email",
        additionalData: { userId, label },
        label: "Booking",
      })
    );
    return undefined;
  }
}

/**
 * This is the content of the email sent to the custodian when a booking
 * is reserved.
 *
 * Phase 3d (Book-by-Model): when the booking has outstanding
 * `BookingModelRequest` rows, the plain-text email appends a
 * "Requested models" block that mirrors the HTML template. The list is
 * omitted when empty so the plain-text output stays identical for
 * bookings that don't use model-level reservations.
 *
 * @param args.modelRequests - Optional list of `{ quantity, modelName }`
 *   rows. Must be pre-filtered so only entries with `quantity > 0`
 *   reach this helper.
 */
export const assetReservedEmailContent = ({
  modelRequests,
  ...args
}: BasicEmailContentArgs & {
  modelRequests?: { quantity: number; modelName: string }[];
}) => {
  const modelRequestsBlock =
    modelRequests && modelRequests.length > 0
      ? `${args.t("emails.booking.requestedModels")}\n${modelRequests
          .map((req) => `- ${req.quantity} × ${req.modelName}`)
          .join("\n")}`
      : undefined;

  return baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.reserved", {
      custodian: args.custodian,
    }),
    emailDetails: modelRequestsBlock,
  });
};

/**
 * This is the content of the email sent to the custodian when a booking is checked out.
 */
export const checkoutReminderEmailContent = (args: BasicEmailContentArgs) =>
  baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.checkoutDue", {
      time: bookingTimeRemaining(args.t, args.from),
    }),
  });

/**
 * This is the content of the email sent to the custodian when a booking is checked in.
 */

export const checkinReminderEmailContent = (args: BasicEmailContentArgs) =>
  baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.checkinDue", {
      time: bookingTimeRemaining(args.t, args.to),
    }),
  });

/**
 * Sends a check-in reminder email to all resolved notification recipients.
 *
 * Unlike the original implementation (which sent only to the custodian),
 * this function now resolves the full recipient list via
 * `getBookingNotificationRecipients()` and sends a personalized email
 * to each recipient with their specific reason footer.
 *
 * Called from the `checkinReminder` scheduled job handler in
 * `worker.server.ts`, which handles the booking status guard.
 *
 * @param booking - The booking with all email-required relations included
 * @param assetCount - Number of assets in the booking (for display)
 * @param hints - Client hints for date/time formatting
 * @param organizationId - Used to resolve org-level notification settings
 */
export async function sendCheckinReminder(
  booking: BookingForEmail,
  assetCount: number,
  hints: ClientHint,
  organizationId: string
) {
  const recipients = await getBookingNotificationRecipients({
    booking,
    eventType: "CHECKIN_REMINDER",
    organizationId,
    isScheduledJob: true, // Don't exclude editor for scheduled reminders
  });

  if (recipients.length === 0) return;

  const custodian =
    resolveUserDisplayName(booking.custodianUser) ||
    (booking.custodianTeamMember?.name as string);

  const translatorFor = await getBookingEmailTranslators(
    recipients.map((r) => r.email)
  );

  for (const recipient of recipients) {
    const { t, locale } = translatorFor(recipient.email);
    // Recipient prefs resolved from the ALREADY-LOADED row (raw pref fields on
    // NotificationRecipient); hints is the null-field fallback only. Pure —
    // no per-recipient DB fetch (avoids an N+1 in the fan-out).
    const recipientPrefs = resolveFormatPrefs(recipient, hints);
    const canOpenBooking = recipientCanOpenBooking(recipient);

    const text = checkinReminderEmailContent({
      t,
      prefs: recipientPrefs,
      showBookingLink: canOpenBooking,
      bookingName: booking.name,
      assetsCount: assetCount,
      custodian,
      from: booking.from!,
      to: booking.to!,
      bookingId: booking.id,
      customEmailFooter: booking.organization.customEmailFooter,
    });

    const html = await bookingUpdatesTemplateString({
      locale,
      booking,
      heading: t("emails.booking.checkinDue", {
        time: bookingTimeRemaining(t, booking.to!),
      }),
      assetCount,
      prefs: recipientPrefs,
      recipientReason: recipient.reason,
      recipientEmail: recipient.email,
      hideViewButton: !canOpenBooking,
    });

    sendEmail({
      to: recipient.email,
      subject: t("emails.booking.subjectCheckinReminder", {
        bookingName: booking.name,
        appName: getAppName(),
      }),
      text,
      html,
    });
  }
}

/**
 * Booking is overdue
 *
 * This email gets sent when a booking is overdue
 */
export const overdueBookingEmailContent = (args: BasicEmailContentArgs) =>
  baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.overdue", {
      bookingName: args.bookingName,
    }),
  });

/**
 * Booking is completed
 *
 * This email gets sent when a booking is checked-in
 */
export const completedBookingEmailContent = (args: BasicEmailContentArgs) =>
  baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.completed", {
      bookingName: args.bookingName,
    }),
  });

/**
 * Booking is deleted
 *
 * This email gets sent when a booking is checked-in
 */
export const deletedBookingEmailContent = (args: BasicEmailContentArgs) =>
  baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.deleted", {
      bookingName: args.bookingName,
    }),
  });

/**
 * Booking is cancelled
 *
 * This email gets sent when a booking is cancelled
 */
export const cancelledBookingEmailContent = (
  args: BasicEmailContentArgs & { cancellationReason?: string }
) =>
  baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.cancelled", {
      bookingName: args.bookingName,
    }),
    emailDetails: args.cancellationReason
      ? args.t("emails.booking.reason", { reason: args.cancellationReason })
      : undefined,
  });

/**
 * This is the content of the email sent to the custodian when a reserved
 * booking is reverted back to draft (e.g. an admin sends a reservation
 * request back for changes). The booking still exists — the recipient can
 * open it, adjust it and reserve it again.
 */
export const revertedToDraftEmailContent = (args: BasicEmailContentArgs) =>
  baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.revertedToDraft", {
      bookingName: args.bookingName,
    }),
  });

/**
 * Booking is extended
 *
 * This email is sent when a booking's end date is extended.
 */
export function extendBookingEmailContent({
  oldToDate,
  ...args
}: BasicEmailContentArgs & { oldToDate: Date }) {
  const format = (date: Date) =>
    formatDate(date, args.prefs, { includeTime: true });

  return baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.extended", {
      from: format(oldToDate),
      to: format(args.to),
    }),
  });
}

/**
 * Booking is updated
 *
 * This email is sent when a booking's fields or assets are modified.
 */
export const bookingUpdatedEmailContent = (
  args: BasicEmailContentArgs & { changes: string[] }
) =>
  baseBookingTextEmailContent({
    ...args,
    emailContent: args.t("emails.booking.updated", {
      bookingName: args.bookingName,
    }),
    emailDetails: `${args.t("emails.booking.changes")}\n${args.changes
      .map((c) => `- ${c}`)
      .join("\n")}`,
  });

/**
 * Sends a "Booking Updated" email to all resolved notification recipients.
 *
 * Resolves recipients via `getBookingNotificationRecipients()` with the
 * `UPDATE` event type, which excludes the editing user from the list.
 * Each recipient gets a personalized email with their reason footer.
 *
 * **Special case — custodian change:** When `oldCustodianEmail` is provided,
 * the old custodian may no longer appear in the resolved recipient list
 * (since they're no longer the booking's custodian). This function
 * explicitly checks and sends them a notification if they weren't already
 * included and aren't the editor.
 *
 * Every copy, the old custodian's included, carries an "Updated by" line
 * naming `userId`.
 *
 * Skips sending entirely if `changes` is empty (no meaningful update).
 */
export async function sendBookingUpdatedEmail({
  bookingId,
  organizationId,
  userId,
  changes,
  hints,
  oldCustodianEmail,
}: {
  bookingId: string;
  organizationId: string;
  userId: string;
  changes: string[];
  hints: ClientHint;
  oldCustodianEmail?: string;
}) {
  try {
    if (changes.length === 0) return;

    const booking = await db.booking.findUnique({
      where: { id: bookingId, organizationId },
      include: BOOKING_INCLUDE_FOR_EMAIL,
    });

    if (!booking) return;

    // Don't send update emails for draft bookings — the booking hasn't
    // been reserved yet, so emailing about changes is noise.
    // Exception: custodian changes still send emails even in draft,
    // because the new custodian needs to know they've been assigned
    // and the old custodian needs to know they've been removed.
    if (booking.status === "DRAFT" && !oldCustodianEmail) return;

    const custodian =
      (resolveUserDisplayName(booking.custodianUser) ||
        booking.custodianTeamMember?.name) ??
      "";

    const subjectIn = (t: TFunction) =>
      t("emails.booking.subjectUpdated", {
        bookingName: booking.name,
        appName: getAppName(),
      });

    // Shared args for every recipient's plain-text body. `prefs` and `t` are
    // supplied per recipient inside the loop, so they are omitted here.
    const emailArgs: Omit<BasicEmailContentArgs, "prefs" | "t"> = {
      bookingName: booking.name,
      assetsCount: booking._count.bookingAssets,
      custodian,
      from: booking.from!,
      to: booking.to!,
      bookingId: booking.id,
      customEmailFooter: booking.organization.customEmailFooter,
    };

    // Resolve all recipients with editor exclusion.
    // The old custodian (if changed) is handled separately below.
    const recipients = await getBookingNotificationRecipients({
      booking,
      eventType: "UPDATE",
      organizationId,
      editorUserId: userId,
    });

    const actor =
      recipients.length > 0 || oldCustodianEmail
        ? await resolveBookingEmailActor({ userId, label: "Updated by" })
        : undefined;

    // Send to all resolved recipients — the from/to dates and change list are
    // formatted with each recipient's own resolved prefs. The `changes[]`
    // strings themselves were built once by the editor upstream (acting-user
    // compromise), so only the base template dates vary per recipient.
    const translatorFor = await getBookingEmailTranslators([
      ...recipients.map((r) => r.email),
      ...(oldCustodianEmail ? [oldCustodianEmail] : []),
    ]);

    for (const recipient of recipients) {
      const { t, locale } = translatorFor(recipient.email);
      // Pure resolve from the loaded recipient row; hints as null-field
      // fallback only. No per-recipient DB fetch (avoids an N+1).
      const recipientPrefs = resolveFormatPrefs(recipient, hints);
      const canOpenBooking = recipientCanOpenBooking(recipient);

      const text = bookingUpdatedEmailContent({
        ...emailArgs,
        t,
        prefs: recipientPrefs,
        changes,
        actor,
        showBookingLink: canOpenBooking,
      });

      const html = await bookingUpdatesTemplateString({
        locale,
        booking,
        heading: t("emails.booking.updated", { bookingName: booking.name }),
        actor,
        assetCount: booking._count.bookingAssets,
        prefs: recipientPrefs,
        changes,
        recipientReason: recipient.reason,
        recipientEmail: recipient.email,
        hideViewButton: !canOpenBooking,
      });

      sendEmail({
        to: recipient.email,
        subject: subjectIn(t),
        text,
        html,
      });
    }

    // Special case: if custodian changed, notify the OLD custodian too
    // (they might not be in the recipient list anymore since they're no longer the custodian)
    if (oldCustodianEmail) {
      const alreadySent = recipients.some((r) => r.email === oldCustodianEmail);
      if (!alreadySent) {
        // Check the old custodian is not the editor. The four format-pref
        // columns are selected alongside `id` so we can resolve their prefs
        // from this single lookup (already required for the editor check) —
        // no extra round-trip.
        const oldCustodianUser = await db.user.findUnique({
          where: { email: oldCustodianEmail },
          select: {
            id: true,
            dateFormat: true,
            timeFormat: true,
            weekStart: true,
            timeZone: true,
          },
        });

        if (!oldCustodianUser || oldCustodianUser.id !== userId) {
          // Resolve the old custodian's prefs from the row just fetched (or
          // hints/defaults when they have no user account).
          const oldCustodianPrefs = resolveFormatPrefs(oldCustodianUser, hints);
          // An old custodian with no account is a non-registered member
          // reached at their own email: they cannot open the booking.
          const canOpenBooking = Boolean(oldCustodianUser);
          const { t, locale } = translatorFor(oldCustodianEmail);

          const text = bookingUpdatedEmailContent({
            ...emailArgs,
            t,
            prefs: oldCustodianPrefs,
            changes,
            actor,
            showBookingLink: canOpenBooking,
          });

          const html = await bookingUpdatesTemplateString({
            locale,
            booking,
            heading: t("emails.booking.updated", {
              bookingName: booking.name,
            }),
            actor,
            assetCount: booking._count.bookingAssets,
            prefs: oldCustodianPrefs,
            changes,
            recipientReason: "custodian",
            recipientEmail: oldCustodianEmail,
            hideViewButton: !canOpenBooking,
          });

          sendEmail({
            to: oldCustodianEmail,
            subject: subjectIn(t),
            text,
            html,
          });
        }
      }
    }
  } catch (cause) {
    Logger.error(
      new ShelfError({
        cause,
        message: "Failed to send booking updated email",
        additionalData: { bookingId },
        label: "Booking",
      })
    );
  }
}
