/**
 * Own Plan Options
 *
 * Shown on the Subscription page to users who pay for nothing but work in a
 * workspace someone else pays for. It offers the two ways to get a plan of
 * their own: start a new Team workspace they own, or upgrade their personal
 * workspace to Plus. Neither changes their access in the workspace they are
 * in today, and the copy says so.
 *
 * Both CTAs open the full pricing table, which owns checkout.
 *
 * @see {@link file://./prices.tsx}
 * @see {@link file://./../../routes/_layout+/account-details.subscription.tsx}
 */
import { useTranslation } from "react-i18next";
import { Button } from "~/components/shared/button";
import type { PriceWithProduct } from "./prices";
import { WorkspacePlanBadge } from "./workspace-plans-table";

/** Stripe `shelf_tier` values of the plans offered here */
type OfferedTier = "tier_1" | "tier_2";

/**
 * Finds the yearly price shown in the pricing table for a tier.
 *
 * Applies the same filters as `Prices`: only prices flagged `show_on_table`
 * and not flagged `legacy`, so the amount quoted here matches the table the
 * CTA opens.
 *
 * @param prices - Stripe prices grouped by recurring interval
 * @param tier - The `shelf_tier` product metadata value to match
 * @returns The matching yearly price, or `undefined` when none is listed
 */
export function findYearlyPriceForTier(
  prices: { [key: string]: PriceWithProduct[] },
  tier: OfferedTier
): PriceWithProduct | undefined {
  return (prices["year"] ?? []).find(
    (p) =>
      p.metadata.show_on_table === "true" &&
      p.metadata.legacy !== "true" &&
      p.product.metadata.shelf_tier === tier
  );
}

/**
 * Formats a price as "from $X/yr", or returns `null` when it has no amount.
 *
 * @param price - The yearly price to format
 */
function formatYearlyFrom(price: PriceWithProduct | undefined) {
  if (!price || price.unit_amount == null) {
    return null;
  }
  const amount = (price.unit_amount / 100).toLocaleString("en-US", {
    style: "currency",
    currency: price.currency,
    maximumFractionDigits: 0,
  });
  return `from ${amount}/yr`;
}

/**
 * Two cards offering the user a plan of their own.
 *
 * @param prices - Stripe prices grouped by recurring interval
 * @param currentWorkspaceName - The workspace the user is working in, named
 * in the copy to make clear it is unaffected
 * @param onComparePlans - Opens the full pricing table
 */
export function OwnPlanOptions({
  prices,
  currentWorkspaceName,
  showPersonalUpgrade = true,
  onComparePlans,
}: {
  prices: { [key: string]: PriceWithProduct[] };
  currentWorkspaceName: string;
  /** Hide the Plus card for users without a personal workspace (SSO users). */
  showPersonalUpgrade?: boolean;
  onComparePlans: () => void;
}) {
  const { t } = useTranslation();
  const teamPrice = formatYearlyFrom(findYearlyPriceForTier(prices, "tier_2"));
  const plusPrice = formatYearlyFrom(findYearlyPriceForTier(prices, "tier_1"));

  return (
    <section>
      <div className="mb-3 flex flex-wrap items-center justify-between gap-2">
        <p className="text-sm text-gray-600">
          {t("settings.ownPlanOptions.youDontPayForAny")}
        </p>
        <Button
          type="button"
          variant="link"
          className="w-auto"
          onClick={onComparePlans}
        >
          {t("settings.ownPlanOptions.compareAllPlans")}
        </Button>
      </div>

      <div className="grid grid-cols-1 gap-4 md:grid-cols-2">
        <div className="flex flex-col gap-3 rounded border border-gray-300 bg-white p-4">
          <div className="flex items-center gap-2">
            <h4 className="font-semibold text-gray-900">
              {t("settings.ownPlanOptions.startYourOwnTeamWorkspace")}
            </h4>
            <WorkspacePlanBadge label={"Team" as const} />
          </div>
          <p className="text-sm text-gray-600">
            {t("settings.ownPlanOptions.aNewWorkspaceThatYou", {
              currentWorkspaceName,
            })}
          </p>
          <div className="mt-auto flex flex-wrap items-center gap-3">
            <Button type="button" variant="primary" onClick={onComparePlans}>
              {t("settings.ownPlanOptions.startATeamWorkspace")}
            </Button>
            {teamPrice ? (
              <span className="text-sm text-gray-500">{teamPrice}</span>
            ) : null}
          </div>
        </div>

        {showPersonalUpgrade ? (
          <div className="flex flex-col gap-3 rounded border border-gray-300 bg-white p-4">
            <div className="flex items-center gap-2">
              <h4 className="font-semibold text-gray-900">
                {t("settings.ownPlanOptions.upgradeYourPersonalWorkspace")}
              </h4>
              <WorkspacePlanBadge label={"Plus" as const} />
            </div>
            <p className="text-sm text-gray-600">
              {t("settings.ownPlanOptions.moreFeaturesForTheWorkspace", {
                currentWorkspaceName,
              })}
            </p>
            <div className="mt-auto flex flex-wrap items-center gap-3">
              <Button
                type="button"
                variant="secondary"
                onClick={onComparePlans}
              >
                {t("settings.ownPlanOptions.upgradeToPlus")}
              </Button>
              {plusPrice ? (
                <span className="text-sm text-gray-500">{plusPrice}</span>
              ) : null}
            </div>
          </div>
        ) : null}
      </div>
    </section>
  );
}
