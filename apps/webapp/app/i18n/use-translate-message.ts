/**
 * The viewer's translator for messages that may be translation keys, such as
 * validation errors from a shared schema.
 *
 * @see {@link file://./translate-message.ts}
 */

import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { translateMessage } from "./translate-message";

/**
 * Returns a function translating message keys in the current language; any
 * non-string node, and any text that is not a key, is returned unchanged.
 *
 * @returns `(message) => translated`
 */
export function useTranslateMessage() {
  const { t } = useTranslation();
  return <T extends ReactNode>(message: T): T | string =>
    typeof message === "string" ? translateMessage(t, message) : message;
}
