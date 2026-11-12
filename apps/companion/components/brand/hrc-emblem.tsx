/**
 * Hellenic Red Cross emblem and product name, as the app shows them.
 *
 * The emblem is the same file the webapp serves as its icon
 * (`deploy/branding/icon.png`), and the launcher icon, native launch screen,
 * animated splash and login screen all draw it from here, so the app carries
 * one logo everywhere.
 *
 * @see {@link file://./../animated-splash.tsx}
 * @see {@link file://./../../app/(auth)/login.tsx}
 */

import { Image, type ImageSourcePropType } from "react-native";

/** Product name shown beside the emblem; matches the webapp's APP_NAME. */
export const HRC_APP_NAME = "HRC Assets";

/** Organisation name shown under the product name. */
export const HRC_ORGANIZATION_NAME = "Hellenic Red Cross";

/** Red Cross red, the same value as the webapp's BRAND_PRIMARY_COLOR. */
export const HRC_RED = "#CF000C";

/** The emblem asset; also the native splash image in app.json. */
export const HRC_EMBLEM: ImageSourcePropType = require("../../assets/images/hrc-emblem.png");

type HrcEmblemProps = {
  /** Rendered width and height in points. */
  size: number;
};

/**
 * The round Red Cross emblem. Decorative: screens name the app in text beside
 * it, so it is hidden from screen readers.
 */
export default function HrcEmblem({ size }: HrcEmblemProps) {
  return (
    <Image
      source={HRC_EMBLEM}
      style={{ width: size, height: size }}
      resizeMode="contain"
      accessible={false}
      accessibilityIgnoresInvertColors
    />
  );
}
