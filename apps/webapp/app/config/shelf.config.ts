import {
  DEFAULT_PRIMARY_COLOR,
  normalizeHexColor,
} from "~/utils/brand-palette";
import {
  BRAND_PRIMARY_COLOR,
  COLLECT_BUSINESS_INTEL,
  DISABLE_PERSONAL_WORKSPACE,
  DISABLE_SIGNUP,
  DISABLE_SSO,
  ENABLE_PREMIUM_FEATURES,
  ENABLE_RCD_V2_SSO,
  ENABLE_SCIM,
  FREE_TRIAL_DAYS,
  GEOCODING_USER_AGENT,
  SEND_ONBOARDING_EMAIL,
  SHOW_HOW_DID_YOU_FIND_US,
} from "~/utils/env";
import { Config } from "./types";

export const config: Config = {
  sendOnboardingEmail: SEND_ONBOARDING_EMAIL || false,
  enablePremiumFeatures: ENABLE_PREMIUM_FEATURES || false,
  freeTrialDays: Number(FREE_TRIAL_DAYS || 7),
  disableSignup: DISABLE_SIGNUP || false,
  disablePersonalWorkspace: DISABLE_PERSONAL_WORKSPACE || false,
  disableSSO: DISABLE_SSO || false,
  enableScim: ENABLE_SCIM || false,
  enableRcdV2Sso: ENABLE_RCD_V2_SSO || false,

  logoPath: {
    fullLogo: "/static/images/logo-full-color(x2).png",
    symbol: "/static/images/shelf-symbol.png",
  },
  emailPrimaryColor:
    normalizeHexColor(BRAND_PRIMARY_COLOR) ?? DEFAULT_PRIMARY_COLOR,
  showHowDidYouFindUs: SHOW_HOW_DID_YOU_FIND_US || false,
  collectBusinessIntel:
    COLLECT_BUSINESS_INTEL || SHOW_HOW_DID_YOU_FIND_US || false,
  // Debounce window for recording mobile companion-app activity (1 hour).
  mobileActivityDebounceMs: 60 * 60 * 1000,
  // Companion Android package; declared as the App Links target by the
  // assetlinks.json route. Must match apps/companion/app.json android.package.
  companionAndroidPackageName: "org.hrclifeguards.assets",
  geocoding: {
    userAgent: GEOCODING_USER_AGENT || "Self-hosted Asset Management System",
  },
};
