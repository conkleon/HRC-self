/**
 * Locale-aware Email Rendering
 *
 * Renders a React Email template to HTML inside an `I18nextProvider` for the
 * recipient's language, so templates translate with `useTranslation()` and
 * `<Trans>` exactly as app screens do. Every template's `...TemplateString`
 * export renders through this.
 *
 * @see {@link file://../i18n/i18n.server.ts} `getLocaleForEmail` resolves the locale
 */

import type { ReactElement } from "react";
import { render } from "@react-email/components";
import { I18nextProvider } from "react-i18next";
import type { AppLocale } from "~/i18n/config";
import { createI18n } from "~/i18n/instance";

/**
 * Renders an email template to an HTML string in the given language.
 *
 * @param element - The email template element
 * @param locale - The recipient's language; English when omitted
 * @returns The rendered HTML
 */
export function renderEmail(
  element: ReactElement,
  locale: AppLocale = "en"
): Promise<string> {
  return render(
    <I18nextProvider i18n={createI18n(locale)}>{element}</I18nextProvider>
  );
}
