/**
 * Tests that emails speak their recipient's language: the React template
 * through `renderEmail`, and the subject and plain text through the same
 * locale, so the three parts of one email never disagree.
 *
 * @see {@link file://./render-email.tsx}
 */
import { useTranslation } from "react-i18next";
import { describe, expect, it, vi } from "vitest";

// why: env vars are read at import time; shelf.config.ts also imports from this module
vi.mock("~/utils/env", () => ({
  APP_NAME: "",
  INSTANCE_NAME: "",
  BRANDING_DIR: "",
  BRAND_PRIMARY_COLOR: "",
  SERVER_URL: "https://assets.example.org",
  SUPPORT_EMAIL: "it@example.org",
  DEFAULT_LOCALE: "en",
  SEND_ONBOARDING_EMAIL: false,
  ENABLE_PREMIUM_FEATURES: false,
  FREE_TRIAL_DAYS: "7",
  DISABLE_SIGNUP: false,
  DISABLE_PERSONAL_WORKSPACE: false,
  DISABLE_SSO: false,
  ENABLE_SCIM: false,
  ENABLE_RCD_V2_SSO: false,
  SHOW_HOW_DID_YOU_FIND_US: false,
  COLLECT_BUSINESS_INTEL: false,
  GEOCODING_USER_AGENT: "",
}));

import {
  custodyNoticeHtml,
  custodyNoticeSubject,
  custodyNoticeText,
  type CustodyNoticeProps,
} from "./custody-notice";
import { renderEmail } from "./render-email";

/** A template that reads its text from the translation provider. */
function Thanks() {
  const { t } = useTranslation();
  return <p>{t("emails.common.thanks")}</p>;
}

const notice: CustodyNoticeProps = {
  greetingName: "Eleni",
  kind: "assigned",
  actorName: "Sam Lee",
  workspaceName: "Patras Branch",
  items: [{ title: "Radio #12", url: null }],
};

describe("renderEmail", () => {
  it("renders a template in the given language", async () => {
    expect(await renderEmail(<Thanks />, "el")).toContain("Ευχαριστούμε,");
  });

  it("renders in English when no language is given", async () => {
    expect(await renderEmail(<Thanks />)).toContain("Thanks,");
  });
});

describe("an email in the recipient's language", () => {
  it("words the subject, text and HTML of one notice in Greek", async () => {
    const greek = { ...notice, locale: "el" as const };

    expect(custodyNoticeSubject(greek)).toBe("Σας χρεώθηκε: Radio #12");
    expect(custodyNoticeText(greek)).toContain(
      "Ο/Η Sam Lee σας χρέωσε αυτό το αντικείμενο στο Patras Branch:"
    );
    expect(await custodyNoticeHtml(greek)).toContain("Γεια σου Eleni,");
  });

  it("keeps the English wording without a locale", () => {
    expect(custodyNoticeSubject(notice)).toBe(
      "You now have custody of Radio #12"
    );
  });
});
