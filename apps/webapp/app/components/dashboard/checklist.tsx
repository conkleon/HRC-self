import { useTranslation } from "react-i18next";
import { Link, useFetcher, useLoaderData } from "react-router";
import { getAppName } from "~/modules/branding/instance-branding";
import type { loader } from "~/routes/_layout+/home";
import { helpSiteUrl } from "~/utils/help-site";
import { tw } from "~/utils/tw";
import {
  AddUserIcon,
  AssetsIcon,
  CategoriesIcon,
  CheckmarkIcon,
  CustomFiedIcon,
  TagsIcon,
  UserIcon,
} from "../icons/library";
import { Button } from "../shared/button";
import Heading from "../shared/heading";
import SubHeading from "../shared/sub-heading";

/**
 * "Learn more" link to a knowledge-base article on the help site. Renders
 * nothing when the instance has no help site.
 *
 * @param props.path - Article path on the help site
 */
function LearnMoreLink({ path }: { path: string }) {
  const { t } = useTranslation();
  const href = helpSiteUrl(path);
  if (!href) return null;
  return (
    <Link to={href} target="_blank" className=" font-semibold text-gray-600">
      {t("shared.checklist.learnMore")}
    </Link>
  );
}

export default function OnboardingChecklist() {
  const { t } = useTranslation();
  const fetcher = useFetcher();
  const { checklistOptions } = useLoaderData<typeof loader>();

  return (
    <div className="mt-6 rounded border bg-white px-4 py-5 lg:px-20 lg:py-16">
      <div className="mb-8">
        <Heading
          as="h2"
          className="break-all text-display-xs font-semibold md:text-display-sm"
        >
          {t("shared.checklist.welcome")}
        </Heading>
        <SubHeading>
          {t("shared.checklist.completeAllTasksToUnlock")}
        </SubHeading>
      </div>
      <div className="mb-8">
        <div className="mb-4">
          <h4 className=" text-lg font-semibold">
            {t("shared.checklist.stayOrganized")}
          </h4>
          <p className="text-[14px] text-gray-600">
            {t("shared.checklist.organizingYourAssetsImprovesOverview")}
          </p>
        </div>
        <ul className="onboarding-checklist -mx-1 xl:flex xl:flex-wrap">
          <li
            className={tw(
              " mx-1 mb-2 xl:w-[49%]",
              checklistOptions.hasAssets && "completed"
            )}
          >
            <div className="flex h-full items-start justify-between gap-1 rounded border p-4">
              <div className="flex items-start">
                <div className="mr-3 inline-flex items-center justify-center rounded-full border-[5px] border-solid border-primary-50 bg-primary-100 p-1.5 text-primary">
                  <AssetsIcon />
                </div>
                <div className="text-[14px]">
                  <div className="mb-3">
                    <h6 className="font-medium text-gray-700">
                      {t("shared.checklist.createYourFirstAsset")}
                    </h6>
                    <p className=" text-gray-600">
                      {t("shared.checklist.eachAssetGetsItsOwn")}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <LearnMoreLink path="/knowledge-base/adding-new-assets" />
                    <Button variant="link" to="/assets/new">
                      {t("shared.checklist.newAsset")}
                    </Button>
                  </div>
                </div>
              </div>
              <i className="hidden text-primary">
                <CheckmarkIcon />
              </i>
            </div>
          </li>
          <li
            className={tw(
              " mx-1 mb-2 xl:w-[49%]",
              checklistOptions.hasCategories && "completed"
            )}
          >
            <div className="flex h-full items-start justify-between gap-1 rounded border p-4">
              <div className="flex items-start">
                <div className="mr-3 inline-flex items-center justify-center rounded-full border-[5px] border-solid border-primary-50 bg-primary-100 p-1.5 text-primary">
                  <CategoriesIcon />
                </div>
                <div className="text-[14px]">
                  <div className="mb-3">
                    <h6 className="font-medium text-gray-700">
                      {t("shared.checklist.createACustomCategory")}
                    </h6>
                    <p className=" text-gray-600">
                      {t("shared.checklist.viewEditOrDeleteOur")}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <LearnMoreLink path="/knowledge-base/using-categories-to-organize-your-asset-inventory" />
                    <Button variant="link" to="/categories/new">
                      {t("shared.checklist.newCategory")}
                    </Button>
                  </div>
                </div>
              </div>
              <i className="hidden text-primary">
                <CheckmarkIcon />
              </i>
            </div>
          </li>
          <li
            className={tw(
              " mx-1 mb-2 xl:w-[49%]",
              checklistOptions.hasTags && "completed"
            )}
          >
            <div className="flex h-full items-start justify-between gap-1 rounded border p-4">
              <div className="flex items-start">
                <div className="mr-3 inline-flex items-center justify-center rounded-full border-[5px] border-solid border-primary-50 bg-primary-100 p-1.5 text-primary">
                  <TagsIcon />
                </div>
                <div className="text-[14px]">
                  <div className="mb-3">
                    <h6 className="font-medium text-gray-700">
                      {t("shared.checklist.createATag")}
                    </h6>
                    <p className=" text-gray-600">
                      {t("shared.checklist.tagsAreSmallPiecesOf")}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <Button variant="link" to="/tags/new">
                      {t("shared.checklist.newTag")}
                    </Button>
                  </div>
                </div>
              </div>
              <i className="hidden text-primary">
                <CheckmarkIcon />
              </i>
            </div>
          </li>
        </ul>
      </div>
      <div className="mb-8">
        <div className="mb-4">
          <h4 className=" text-lg font-semibold">
            {t("shared.checklist.teamCustodyAndBookings")}
          </h4>
          <p className="text-[14px] text-gray-600">
            {t("shared.checklist.assignCustodyToYourTeam")}
          </p>
        </div>
        <ul className="onboarding-checklist -mx-1 xl:flex xl:flex-wrap">
          <li
            className={tw(
              " mx-1 mb-2 xl:w-[49%]",
              checklistOptions.hasTeamMembers && "completed"
            )}
          >
            <div className="flex h-full items-start justify-between gap-1 rounded border p-4">
              <div className="flex items-start">
                <div className="mr-3 inline-flex items-center justify-center rounded-full border-[5px] border-solid border-primary-50 bg-primary-100 p-1.5 text-primary">
                  <UserIcon />
                </div>
                <div className="text-[14px]">
                  <div className="mb-3">
                    <h6 className="font-medium text-gray-700">
                      {t("shared.checklist.addATeamMember")}
                    </h6>
                    <p className=" text-gray-600">
                      {t("shared.checklist.trackWhoHasCustodyOver")}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <LearnMoreLink path="/knowledge-base/onboarding-your-team-members" />
                    <Button variant="link" to="/settings/team">
                      {t("shared.checklist.newTeamMember")}
                    </Button>
                  </div>
                </div>
              </div>
              <i className="hidden text-primary">
                <CheckmarkIcon />
              </i>
            </div>
          </li>
          <li
            className={tw(
              " mx-1 mb-2 xl:w-[49%]",
              checklistOptions.hasCustodies && "completed"
            )}
          >
            <div className="flex h-full items-start justify-between gap-1 rounded border p-4">
              <div className="flex items-start">
                <div className="mr-3 inline-flex items-center justify-center rounded-full border-[5px] border-solid border-primary-50 bg-primary-100 p-1.5 text-primary">
                  <AddUserIcon />
                </div>
                <div className="text-[14px]">
                  <div className="mb-3">
                    <h6 className="font-medium text-gray-700">
                      {t("shared.checklist.assignCustodyOverAnAsset")}
                    </h6>
                    <p className=" text-gray-600">
                      {t("shared.checklist.viewEditOrDeleteOur")}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <LearnMoreLink path="/knowledge-base/custody-feature-for-long-term-equipment-lend-outs" />
                  </div>
                </div>
              </div>
              <i className="hidden text-primary">
                <CheckmarkIcon />
              </i>
            </div>
          </li>
        </ul>
      </div>
      <div className="mb-8">
        <div className="mb-4">
          <h4 className=" text-lg font-semibold">
            {t("shared.checklist.customizeYourExperience")}
          </h4>
          <p className="text-[14px] text-gray-600">
            {t("shared.checklist.optimizeYourWorkflowAndUse", {
              appName: getAppName(),
            })}
          </p>
        </div>
        <ul className="onboarding-checklist -mx-1 xl:flex xl:flex-wrap">
          <li
            className={tw(
              " mx-1 mb-2 xl:w-[49%]",
              checklistOptions.hasCustomFields && "completed"
            )}
          >
            <div className="flex h-full items-start justify-between gap-1 rounded border p-4">
              <div className="flex items-start">
                <div className="mr-3 inline-flex items-center justify-center rounded-full border-[5px] border-solid border-primary-50 bg-primary-100 p-1.5 text-primary">
                  <CustomFiedIcon />
                </div>
                <div className="text-[14px]">
                  <div className="mb-3">
                    <h6 className="font-medium text-gray-700">
                      {t("shared.checklist.createACustomField")}
                    </h6>
                    <p className=" text-gray-600">
                      {t("shared.checklist.improveYourAssetDatabaseWith")}
                    </p>
                  </div>
                  <div className="flex gap-3">
                    <LearnMoreLink path="/knowledge-base/adding-additional-fields-to-assets" />
                    <Button variant="link" to="/settings/custom-fields/new">
                      {t("shared.checklist.newCustomField")}
                    </Button>
                  </div>
                </div>
              </div>
              <i className="hidden text-primary">
                <CheckmarkIcon />
              </i>
            </div>
          </li>
        </ul>
      </div>
      <fetcher.Form
        method="post"
        action="/api/user/prefs/skip-onboarding-checklist"
      >
        <input type="hidden" name="skipOnboardingChecklist" value="skipped" />
        <Button variant="link" type="submit">
          {t("shared.checklist.skipTourContinueToDashboard")}
        </Button>
      </fetcher.Form>
    </div>
  );
}
