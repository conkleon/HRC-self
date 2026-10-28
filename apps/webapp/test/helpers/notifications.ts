/**
 * Notifications in the words a user reads.
 *
 * Toasts carry translation keys and values, translated where they are shown.
 * Tests assert on the English text, so they read the same as the toast does.
 *
 * @see {@link file://../../app/i18n/translate-message.ts}
 */

import type { NotificationType } from "~/atoms/notifications";
import { toEnglish } from "~/i18n/translate-message";

type SentNotification = Omit<NotificationType, "open">;

/**
 * Resolves a sent notification's title and message to English.
 *
 * @param notification - The argument `sendNotification` was called with
 * @returns The same notification with English title and message
 */
export function inEnglish<T extends SentNotification | undefined>(
  notification: T
): T {
  if (!notification) return notification;
  return {
    ...notification,
    title: toEnglish(notification.title, notification.values),
    message: notification.message
      ? toEnglish(notification.message, notification.values)
      : notification.message,
  };
}
