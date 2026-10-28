/**
 * Translate Message
 *
 * Text that is produced away from the viewer (a toast sent by an action, a
 * validation message from a shared schema) travels as a translation key and
 * is translated where it is shown, in the viewer's language. Anything that is
 * not a known key is shown unchanged, so plain English text still renders.
 *
 * @see {@link file://../components/shared/toast.tsx}
 */

import type { TFunction } from "i18next";
import { createI18n } from "./instance";

/** The shape of a translation key: area.group.name (and deeper). */
const KEY_PATTERN = /^[a-z][A-Za-z]*\.[A-Za-z0-9_]+(\.[A-Za-z0-9_]+)+$/;

/**
 * Translates a message that may be a translation key.
 *
 * @param t - The viewer's translation function
 * @param message - A key such as "toasts.assets.updated", or plain text
 * @param values - Values for the key's placeholders
 * @returns The translated text, or the message itself when it is not a key
 */
export function translateMessage(
  t: TFunction,
  message: string,
  values?: Record<string, string | number>
): string {
  if (!KEY_PATTERN.test(message)) return message;
  return t(message, { ...values, defaultValue: message });
}

let english: TFunction | null = null;

/**
 * Resolves a message key to its English text, for places that pass a message
 * on as plain text rather than showing it to a viewer: an error's main
 * `message` (logged, returned to the mobile app) stays English.
 *
 * @param message - A key or plain text
 * @param values - Values for the key's placeholders
 * @returns The English text, or the message itself when it is not a key
 */
export function toEnglish(
  message: string,
  values?: Record<string, string | number>
): string {
  if (!english) english = createI18n("en").t;
  return translateMessage(english, message, values);
}
