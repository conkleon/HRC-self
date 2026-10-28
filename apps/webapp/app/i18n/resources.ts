/**
 * Translation Resources
 *
 * Every language's strings, bundled into the app so the server render and the
 * client hydrate from the same text with no extra request. One namespace,
 * `translation`, split into one JSON file per area of the app; each file is a
 * top-level key, so `t("assets.index.title")` reads `locales/<lang>/assets.json`.
 *
 * English is the source of truth: every key the source uses must exist in it
 * (`used-keys.test.ts`), and every other language must mirror it exactly.
 *
 * @see {@link file://./locale-parity.test.ts}
 */

import type { AppLocale } from "./config";
import elAdmin from "./locales/el/admin.json";
import elAssets from "./locales/el/assets.json";
import elAudits from "./locales/el/audits.json";
import elAuth from "./locales/el/auth.json";
import elBookings from "./locales/el/bookings.json";
import elCatalog from "./locales/el/catalog.json";
import elCommon from "./locales/el/common.json";
import elCustody from "./locales/el/custody.json";
import elEmails from "./locales/el/emails.json";
import elKits from "./locales/el/kits.json";
import elLabels from "./locales/el/labels.json";
import elLocations from "./locales/el/locations.json";
import elNav from "./locales/el/nav.json";
import elOnboarding from "./locales/el/onboarding.json";
import elQr from "./locales/el/qr.json";
import elReports from "./locales/el/reports.json";
import elScanner from "./locales/el/scanner.json";
import elSettings from "./locales/el/settings.json";
import elShared from "./locales/el/shared.json";
import elToasts from "./locales/el/toasts.json";
import elValidation from "./locales/el/validation.json";
import enAdmin from "./locales/en/admin.json";
import enAssets from "./locales/en/assets.json";
import enAudits from "./locales/en/audits.json";
import enAuth from "./locales/en/auth.json";
import enBookings from "./locales/en/bookings.json";
import enCatalog from "./locales/en/catalog.json";
import enCommon from "./locales/en/common.json";
import enCustody from "./locales/en/custody.json";
import enEmails from "./locales/en/emails.json";
import enKits from "./locales/en/kits.json";
import enLabels from "./locales/en/labels.json";
import enLocations from "./locales/en/locations.json";
import enNav from "./locales/en/nav.json";
import enOnboarding from "./locales/en/onboarding.json";
import enQr from "./locales/en/qr.json";
import enReports from "./locales/en/reports.json";
import enScanner from "./locales/en/scanner.json";
import enSettings from "./locales/en/settings.json";
import enShared from "./locales/en/shared.json";
import enToasts from "./locales/en/toasts.json";
import enValidation from "./locales/en/validation.json";

/** English strings: the shape every other language must match. */
export const en = {
  reports: enReports,
  admin: enAdmin,
  audits: enAudits,
  locations: enLocations,
  catalog: enCatalog,
  onboarding: enOnboarding,
  qr: enQr,
  shared: enShared,
  toasts: enToasts,
  validation: enValidation,
  assets: enAssets,
  auth: enAuth,
  bookings: enBookings,
  common: enCommon,
  custody: enCustody,
  emails: enEmails,
  kits: enKits,
  labels: enLabels,
  nav: enNav,
  scanner: enScanner,
  settings: enSettings,
};

/** All languages, keyed by locale, in i18next's resource format. */
export const resources: Record<AppLocale, { translation: object }> = {
  en: { translation: en },
  el: {
    translation: {
      reports: elReports,
      admin: elAdmin,
      audits: elAudits,
      locations: elLocations,
      catalog: elCatalog,
      onboarding: elOnboarding,
      qr: elQr,
      shared: elShared,
      toasts: elToasts,
      validation: elValidation,
      assets: elAssets,
      auth: elAuth,
      bookings: elBookings,
      common: elCommon,
      custody: elCustody,
      emails: elEmails,
      kits: elKits,
      labels: elLabels,
      nav: elNav,
      scanner: elScanner,
      settings: elSettings,
    },
  },
};
