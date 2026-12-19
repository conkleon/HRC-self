import { useState } from "react";
import type { Prisma } from "@prisma/client";
import { ChevronDownIcon } from "lucide-react";
import { useTranslation } from "react-i18next";
import type {
  ActionFunctionArgs,
  LoaderFunctionArgs,
  MetaFunction,
} from "react-router";
import {
  data,
  redirect,
  useActionData,
  useLoaderData,
  useNavigation,
} from "react-router";
import { useZorm } from "react-zorm";
import { z } from "zod";

import { Form } from "~/components/custom-form";
import Input from "~/components/forms/input";
import PasswordInput from "~/components/forms/password-input";
import { SelectWithOther } from "~/components/forms/select-with-other";
import { Button } from "~/components/shared/button";
import {
  Collapsible,
  CollapsibleContent,
  CollapsibleTrigger,
} from "~/components/shared/collapsible";
import When from "~/components/when/when";
import { config } from "~/config/shelf.config";
import { sendEmail } from "~/emails/mail.server";
import { onboardingEmailText } from "~/emails/onboarding-email";
import { useInstanceBranding } from "~/hooks/use-instance-branding";
import {
  getAuthUserById,
  signInWithEmail,
} from "~/modules/auth/service.server";
import { getAppName } from "~/modules/branding/instance-branding";
import { upsertBusinessIntel } from "~/modules/business-intel/service.server";
import {
  ROLE_OPTIONS,
  TEAM_SIZE_OPTIONS,
  PRIMARY_USE_CASE_OPTIONS,
  CURRENT_SOLUTION_OPTIONS,
  TIMELINE_OPTIONS,
} from "~/modules/onboarding/constants";
import { setSelectedOrganizationIdCookie } from "~/modules/organization/context.server";
import { getOrganizationById } from "~/modules/organization/service.server";
import {
  clearSignupIntentHeaders,
  readSignupIntent,
  refreshSignupIntentHeaders,
} from "~/modules/signup-intent/cookie.server";
import { resolveOnboardingDestination } from "~/modules/signup-intent/schema";
import { getUserByID, updateUser } from "~/modules/user/service.server";
import { appendToMetaTitle } from "~/utils/append-to-meta-title";
import { setCookie } from "~/utils/cookies.server";
import { ENABLE_PREMIUM_FEATURES } from "~/utils/env";
import { isZodValidationError, makeShelfError } from "~/utils/error";
import { isFormProcessing } from "~/utils/form";
import { getValidationErrors } from "~/utils/http";
import {
  assertIsPost,
  payload,
  error,
  getCurrentSearchParams,
  parseData,
} from "~/utils/http.server";
import { createStripeCustomer } from "~/utils/stripe.server";
import { tw } from "~/utils/tw";
import { resolveUserGreetingName } from "~/utils/user";
import { passwordSchema } from "~/utils/zod";

const trimString = (value: unknown) =>
  typeof value === "string" ? value.trim() : value;

/**
 * Normalizes optional text fields so they return `undefined` instead of empty
 * strings after trimming, allowing Zod to treat whitespace-only answers as
 * missing data.
 */
const optionalTrimmedField = z.preprocess((value) => {
  if (typeof value !== "string") {
    return undefined;
  }

  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : undefined;
}, z.string().optional());

function requiredTrimmedField(message: string) {
  return z.preprocess(trimString, z.string().min(1, { message }));
}

function createOnboardingSchema({
  userSignedUpWithPassword,
  collectBusinessIntel,
  requireCompanyName,
  createdWithInvite,
}: {
  userSignedUpWithPassword: boolean;
  collectBusinessIntel: boolean;
  requireCompanyName: boolean;
  createdWithInvite: boolean;
}) {
  /**
   * Invited users only need name, username, and password.
   * All business intel fields become optional so the form
   * submission succeeds without them.
   */
  const shouldCollectBusinessIntel = collectBusinessIntel && !createdWithInvite;
  return z
    .object({
      username: z
        .string()
        .min(4, { message: "validation.onboarding.mustBeAtLeast4" }),
      firstName: z
        .string()
        .min(1, { message: "validation.onboarding.firstNameIsRequired" }),
      lastName: z
        .string()
        .min(1, { message: "validation.onboarding.lastNameIsRequired" }),
      // When the user already has a password (e.g. signed up via email/pass),
      // the field is optional and unconstrained — they are not setting one here.
      // Only the setter branch enforces the 8–72 char bounds.
      password: userSignedUpWithPassword
        ? z.string().optional()
        : passwordSchema("Password is too short. Minimum 8 characters."),
      confirmPassword: userSignedUpWithPassword
        ? z.string().optional()
        : passwordSchema("Password is too short. Minimum 8 characters."),
      referralSource: shouldCollectBusinessIntel
        ? z.string().min(5, "validation.onboarding.fieldIsRequired")
        : z.string().optional().nullable(),
      jobTitle: shouldCollectBusinessIntel
        ? requiredTrimmedField("Role is required")
        : optionalTrimmedField,
      teamSize: optionalTrimmedField,
      companyName: optionalTrimmedField,
      primaryUseCase: optionalTrimmedField,
      currentSolution: optionalTrimmedField,
      timeline: optionalTrimmedField,
    })
    .superRefine(
      (
        {
          password,
          confirmPassword,
          username,
          firstName,
          lastName,
          jobTitle,
          teamSize,
          companyName,
        },
        ctx
      ) => {
        if (password !== confirmPassword) {
          ctx.addIssue({
            code: z.ZodIssueCode.custom,
            message: "validation.onboarding.passwordAndConfirmPasswordMust",
            path: ["confirmPassword"],
          });
        }

        // Only validate teamSize and companyName if business intel is collected
        // and jobTitle is not "Personal use"
        if (shouldCollectBusinessIntel && jobTitle !== "Personal use") {
          // teamSize is only required for non-invited users
          if (
            requireCompanyName &&
            (!teamSize || teamSize.trim().length === 0)
          ) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: "validation.onboarding.teamSizeIsRequired",
              path: ["teamSize"],
            });
          }

          if (
            requireCompanyName &&
            (!companyName || companyName.trim().length === 0)
          ) {
            ctx.addIssue({
              code: z.ZodIssueCode.custom,
              message: "validation.onboarding.companyOrOrganizationIsRequired",
              path: ["companyName"],
            });
          }
        }

        return { password, confirmPassword, username, firstName, lastName };
      }
    );
}

async function resolveInvitedCompanyName({
  verifiedOrganizationId,
  fallback,
}: {
  verifiedOrganizationId?: string | null;
  fallback?: string | null;
}) {
  if (!verifiedOrganizationId) {
    return fallback ?? undefined;
  }

  try {
    const organization = await getOrganizationById(verifiedOrganizationId);
    return organization.name ?? fallback ?? undefined;
  } catch (error) {
    // eslint-disable-next-line no-console
    console.error(
      `Failed to resolve organization name for ${verifiedOrganizationId}:`,
      error
    );
    return fallback ?? undefined;
  }
}

export async function loader({ context, request }: LoaderFunctionArgs) {
  const authSession = context.getSession();
  const { userId } = authSession;

  try {
    const searchParams = getCurrentSearchParams(request);
    const organizationIdParam = searchParams.get("organizationId") ?? undefined;
    const user = await getUserByID(userId, {
      select: {
        id: true,
        onboarded: true,
        username: true,
        createdWithInvite: true,
        referralSource: true,
        userOrganizations: {
          select: {
            organizationId: true,
            organization: { select: { name: true } },
          },
        },
        businessIntel: {
          select: {
            jobTitle: true,
            teamSize: true,
            companyName: true,
            howDidYouHearAboutUs: true,
            primaryUseCase: true,
            currentSolution: true,
            timeline: true,
          },
        },
      } satisfies Prisma.UserSelect,
    });

    /** If the user is already onboarded, we assume they finished the process so we send them to the index */
    if (user.onboarded) {
      return redirect("/");
    }

    const authUser = await getAuthUserById(userId);

    const userSignedUpWithPassword =
      authUser.user_metadata.signup_method === "email-password";

    const organizationMembership = organizationIdParam
      ? user.userOrganizations?.find(
          (membership) => membership.organizationId === organizationIdParam
        )
      : null;

    /**
     * We only trust the organization context when the user already belongs to
     * that organization. Self-serve users often experiment with the query
     * string, so tying it to the membership list prevents accidental opt-outs
     * of the company field.
     */
    const createdWithInvite = Boolean(
      user.createdWithInvite || organizationMembership
    );

    const requireCompanyName = !createdWithInvite;

    const organizationName =
      organizationMembership?.organization?.name ??
      (user.createdWithInvite ? user.businessIntel?.companyName ?? null : null);

    const verifiedOrganizationId =
      organizationMembership?.organizationId ?? null;

    const OnboardingFormSchema = createOnboardingSchema({
      userSignedUpWithPassword,
      collectBusinessIntel: config.collectBusinessIntel,
      requireCompanyName,
      createdWithInvite,
    });

    const title = "Set up your account";
    const subHeading = `You are almost ready to use ${getAppName()}. We just need some basic information to get you started.`;

    return data(
      payload({
        title,
        subHeading,
        user,
        userSignedUpWithPassword,
        OnboardingFormSchema,
        collectBusinessIntel: config.collectBusinessIntel,
        createdWithInvite,
        requireCompanyName,
        organizationName,
        organizationId: verifiedOrganizationId,
      }),
      {
        // Restart the signup intent's window while the form is open, so the
        // time spent filling it in does not count against the intent.
        headers: await refreshSignupIntentHeaders(request),
      }
    );
  } catch (cause) {
    const reason = makeShelfError(cause, { userId });
    throw data(error(reason), { status: reason.status });
  }
}

export const meta: MetaFunction<typeof loader> = ({ data }) => [
  { title: data ? appendToMetaTitle(data.title) : "" },
];

export async function action({ context, request }: ActionFunctionArgs) {
  const authSession = context.getSession();
  const { userId } = authSession;

  try {
    assertIsPost(request);

    const formData = await request.formData();

    const existingUser = await getUserByID(userId, {
      select: {
        id: true,
        createdWithInvite: true,
        userOrganizations: {
          select: { organizationId: true },
        },
      } satisfies Prisma.UserSelect,
    });

    const metadata = parseData(
      formData,
      z.object({
        userSignedUpWithPassword: z
          .string()
          .transform((value) => value === "true"),
        organizationId: z
          .string()
          .optional()
          .transform((value) => {
            if (!value) {
              return undefined;
            }

            const trimmed = value.trim();
            return trimmed.length > 0 ? trimmed : undefined;
          }),
      })
    );

    /**
     * Similar to the loader, we only honor the organization identifier when
     * the user is already linked to that workspace.
     */
    const organizationMembership = metadata.organizationId
      ? existingUser.userOrganizations?.find(
          (membership) => membership.organizationId === metadata.organizationId
        )
      : null;

    const verifiedOrganizationId =
      organizationMembership?.organizationId ?? null;
    const createdWithInvite = Boolean(
      existingUser.createdWithInvite || verifiedOrganizationId
    );

    /**
     * Use only the trusted DB flag to decide whether to skip business intel
     * validation. The looser `createdWithInvite` (which includes
     * verifiedOrganizationId) is still used for requireCompanyName to
     * preserve the original behavior, but it must not gate the entire
     * business-intel requirement — otherwise a non-invited user could
     * submit any org ID they belong to and bypass validation.
     */
    const OnboardingFormSchema = createOnboardingSchema({
      userSignedUpWithPassword: metadata.userSignedUpWithPassword,
      collectBusinessIntel: config.collectBusinessIntel,
      requireCompanyName: !createdWithInvite,
      createdWithInvite: existingUser.createdWithInvite,
    });

    const payload = parseData(formData, OnboardingFormSchema, {
      // Expected user-input validation (e.g. "Field is required.") — a 400,
      // not a server error. Don't capture to Sentry (was noise:
      // SHELF-WEBAPP-1KV).
      shouldBeCaptured: false,
    });

    const {
      jobTitle,
      teamSize,
      companyName,
      primaryUseCase,
      currentSolution,
      timeline,
      referralSource,
      password,
      confirmPassword,
      ...accountFields
    } = payload;

    // What the signup link asked for, carried here by cookie. This request
    // consumes it: stored for attribution below, used to pick where the user
    // lands, and cleared on the way out. A failed submission leaves it in
    // place for the retry.
    const signupIntent = await readSignupIntent(request);

    // Separate user account fields from business intel fields
    const userUpdatePayload: typeof accountFields & {
      id: string;
      onboarded: true;
      password?: typeof password;
      confirmPassword?: typeof confirmPassword;
    } = {
      ...accountFields,
      id: userId,
      onboarded: true,
    };

    if (!metadata.userSignedUpWithPassword) {
      userUpdatePayload.password = password;
      userUpdatePayload.confirmPassword = confirmPassword;
    }

    /** Update the user */
    const user = await updateUser(userUpdatePayload);

    /** Save business intelligence data separately */
    if (config.collectBusinessIntel) {
      await upsertBusinessIntel({
        userId,
        howDidYouHearAboutUs: referralSource,
        jobTitle,
        teamSize,
        companyName: await resolveInvitedCompanyName({
          verifiedOrganizationId,
          fallback: companyName ?? null,
        }),
        primaryUseCase,
        currentSolution,
        timeline,
        signupPlan: signupIntent?.plan,
        signupTrial: signupIntent?.trial,
        utmSource: signupIntent?.utmSource,
        utmMedium: signupIntent?.utmMedium,
        utmCampaign: signupIntent?.utmCampaign,
        utmContent: signupIntent?.utmContent,
      });
    }

    /**
     * When setting password as part of onboarding, the session gets destroyed as part of the normal password reset flow.
     * In this case, we need to create a new session for the user.
     * We only need to do that if the user didn't sign up using password. In that case the password gets set in the updateUser above
     */
    if (user && !metadata.userSignedUpWithPassword) {
      //making sure new session is created.
      const authSession = await signInWithEmail(user.email, password as string);
      if (authSession) {
        context.setSession(authSession);
      }
    }

    /** We create the stripe customer when the user gets onboarded.
     * This is to make sure that we have a stripe customer for the user.
     * We have to do it at this point, as its the first time we have the user's first and last name
     */
    if (!user.customerId) {
      await createStripeCustomer({
        email: user.email,
        name: `${user.firstName} ${user.lastName}`,
        userId: user.id,
      });
    }

    if (config.sendOnboardingEmail) {
      /** Send onboarding email */
      // Sender and reply-to fall back to SMTP_FROM and SUPPORT_EMAIL in
      // `triggerEmail`, so the instance's own addresses are used.
      sendEmail({
        to: user.email,
        subject: `🏷️ Welcome to ${getAppName()} - can I ask you a question?`,
        text: onboardingEmailText({ firstName: resolveUserGreetingName(user) }),
      });
    }

    const redirectViaInvite = Boolean(
      verifiedOrganizationId || user.createdWithInvite
    );

    const headers = [];

    if (verifiedOrganizationId) {
      headers.push(
        setCookie(await setSelectedOrganizationIdCookie(verifiedOrganizationId))
      );
    }

    if (signupIntent) {
      headers.push(...(await clearSignupIntentHeaders()));
    }

    if (existingUser.userOrganizations.length === 0) {
      return redirect("/workspace-pending", { headers });
    }

    return redirect(
      resolveOnboardingDestination({
        redirectViaInvite,
        signupIntent,
        premiumFeaturesEnabled: ENABLE_PREMIUM_FEATURES,
      }),
      { headers }
    );
  } catch (cause) {
    const reason = makeShelfError(
      cause,
      { userId },
      !isZodValidationError(cause)
    );
    return data(error(reason), { status: reason.status });
  }
}

export default function Onboarding() {
  const { t } = useTranslation();
  const {
    user,
    userSignedUpWithPassword,
    title,
    subHeading,
    collectBusinessIntel,
    createdWithInvite,
    organizationName,
    requireCompanyName,
    organizationId,
  } = useLoaderData<typeof loader>();
  const { appHost } = useInstanceBranding();

  const OnboardingFormSchema = createOnboardingSchema({
    userSignedUpWithPassword,
    collectBusinessIntel,
    requireCompanyName,
    createdWithInvite,
  });

  const zo = useZorm("NewQuestionWizardScreen", OnboardingFormSchema);
  const actionData = useActionData<typeof action>();
  const navigation = useNavigation();
  const disabled = isFormProcessing(navigation.state);

  // Business intel data from new table, fallback to legacy fields for historical data
  const businessIntel = user?.businessIntel;
  const jobTitleDefault = businessIntel?.jobTitle ?? null;
  const teamSizeDefault = businessIntel?.teamSize ?? null;
  const companyNameDefault = requireCompanyName
    ? businessIntel?.companyName ?? ""
    : organizationName ?? businessIntel?.companyName ?? "";
  const referralSourceDefault =
    businessIntel?.howDidYouHearAboutUs ?? user?.referralSource ?? "";

  const [isPersonalUse, setIsPersonalUse] = useState(
    jobTitleDefault === "Personal use"
  );

  const [customizeOpen, setCustomizeOpen] = useState(
    Boolean(
      businessIntel?.primaryUseCase ||
        businessIntel?.currentSolution ||
        businessIntel?.timeline
    )
  );

  return (
    <div className="p-6 sm:p-8">
      <h2 className="mb-1">{title}</h2>
      <p>{subHeading}</p>
      <Form className="mt-6 flex flex-col gap-5" method="post" ref={zo.ref}>
        <input
          type="hidden"
          name="userSignedUpWithPassword"
          value={String(userSignedUpWithPassword)}
        />
        {organizationId ? (
          <input type="hidden" name="organizationId" value={organizationId} />
        ) : null}

        <div className="md:flex md:gap-6">
          <Input
            label={t("onboarding.onboarding.firstName")}
            autoComplete="given-name"
            required
            data-test-id="firstName"
            type="text"
            placeholder={t("onboarding.onboarding.zaans")}
            name={zo.fields.firstName()}
            error={zo.errors.firstName()?.message}
            className="mb-5 md:mb-0 md:flex-1"
          />
          <Input
            label={t("onboarding.onboarding.lastName")}
            autoComplete="family-name"
            required
            data-test-id="lastName"
            type="text"
            placeholder={t("onboarding.onboarding.huisje")}
            name={zo.fields.lastName()}
            error={zo.errors.lastName()?.message}
            className="md:flex-1"
          />
        </div>
        <div>
          <Input
            label={t("onboarding.onboarding.username")}
            addOn={`${appHost}/`}
            autoComplete="username"
            required
            type="text"
            name={zo.fields.username()}
            error={
              getValidationErrors<typeof OnboardingFormSchema>(
                actionData?.error
              )?.username?.message || zo.errors.username()?.message
            }
            defaultValue={user?.username}
            className="w-full"
            inputClassName="flex-1"
          />
        </div>
        {!userSignedUpWithPassword && (
          <>
            <PasswordInput
              required
              label={t("onboarding.onboarding.password")}
              placeholder="********"
              data-test-id="password"
              name={zo.fields.password()}
              type="password"
              autoComplete="new-password"
              inputClassName="w-full"
              error={
                getValidationErrors<typeof OnboardingFormSchema>(
                  actionData?.error
                )?.password?.message || zo.errors.password()?.message
              }
            />

            <PasswordInput
              required
              label={t("onboarding.onboarding.confirmPassword")}
              data-test-id="confirmPassword"
              placeholder="********"
              name={zo.fields.confirmPassword()}
              type="password"
              autoComplete="new-password"
              error={
                getValidationErrors<typeof OnboardingFormSchema>(
                  actionData?.error
                )?.confirmPassword?.message ||
                zo.errors.confirmPassword()?.message
              }
            />
          </>
        )}

        <When truthy={collectBusinessIntel && !createdWithInvite}>
          <>
            <Input
              required
              label={t("onboarding.onboarding.howDidYouHearAbout")}
              placeholder={t(
                "onboarding.onboarding.twitterRedditChatgptGoogleEtc"
              )}
              name={zo.fields.referralSource()}
              defaultValue={referralSourceDefault}
              error={zo.errors.referralSource()?.message}
            />

            <SelectWithOther
              label={t("onboarding.onboarding.whatsYourRole")}
              name={zo.fields.jobTitle()}
              options={ROLE_OPTIONS}
              required
              error={zo.errors.jobTitle()?.message}
              defaultValue={jobTitleDefault}
              otherInputLabel={t("onboarding.onboarding.specifyYourRole")}
              otherInputPlaceholder={t(
                "onboarding.onboarding.tellUsAboutYourRole"
              )}
              onValueChange={(value) => {
                setIsPersonalUse(value === "Personal use");
              }}
            />

            <When truthy={!isPersonalUse && requireCompanyName}>
              <SelectWithOther
                label={t("onboarding.onboarding.howManyPeopleWillUse")}
                name={zo.fields.teamSize()}
                options={TEAM_SIZE_OPTIONS}
                required
                error={zo.errors.teamSize()?.message}
                defaultValue={teamSizeDefault}
                otherInputLabel={t("onboarding.onboarding.specifyTeamSize")}
                otherInputPlaceholder={t(
                  "onboarding.onboarding.enterYourTeamSize"
                )}
              />
            </When>

            <When truthy={!isPersonalUse && requireCompanyName}>
              <Input
                label={t("onboarding.onboarding.companyOrganization")}
                placeholder={t("onboarding.onboarding.shelfInc")}
                name={zo.fields.companyName()}
                error={zo.errors.companyName()?.message}
                defaultValue={companyNameDefault}
                required
              />
            </When>

            <When truthy={isPersonalUse || !requireCompanyName}>
              <input
                type="hidden"
                name={zo.fields.companyName()}
                value={companyNameDefault}
              />
            </When>
          </>
        </When>

        <When truthy={collectBusinessIntel && !createdWithInvite}>
          <Collapsible open={customizeOpen} onOpenChange={setCustomizeOpen}>
            <CollapsibleTrigger asChild>
              <button
                type="button"
                className="flex w-full items-center justify-between rounded-md border border-gray-200 bg-gray-50 px-4 py-3 text-left font-medium text-gray-700 hover:bg-gray-100"
              >
                <span>
                  {t("onboarding.onboarding.helpUsCustomize", {
                    appName: getAppName(),
                  })}
                  <span className="ml-1 text-sm font-normal text-gray-500">
                    {t("onboarding.onboarding.optional")}
                  </span>
                </span>
                <ChevronDownIcon
                  className={tw(
                    "size-4 transition-transform duration-200",
                    customizeOpen ? "rotate-180" : ""
                  )}
                />
              </button>
            </CollapsibleTrigger>
            <CollapsibleContent>
              <div className="mt-4 grid gap-5 md:grid-cols-2">
                <SelectWithOther
                  label={t("onboarding.onboarding.whatWillYouPrimarilyTrack")}
                  name={zo.fields.primaryUseCase()}
                  options={PRIMARY_USE_CASE_OPTIONS}
                  defaultValue={businessIntel?.primaryUseCase ?? null}
                  otherInputLabel={t(
                    "onboarding.onboarding.tellUsWhatYoullTrack"
                  )}
                  otherInputPlaceholder={t(
                    "onboarding.onboarding.describeYourUseCase"
                  )}
                  placeholder={t("onboarding.onboarding.selectAnOption")}
                />
                <SelectWithOther
                  label={t("onboarding.onboarding.howDoYouCurrentlyTrack")}
                  name={zo.fields.currentSolution()}
                  options={CURRENT_SOLUTION_OPTIONS}
                  defaultValue={businessIntel?.currentSolution ?? null}
                  otherInputLabel={t(
                    "onboarding.onboarding.shareYourCurrentSolution"
                  )}
                  otherInputPlaceholder={t(
                    "onboarding.onboarding.letUsKnowWhatYou"
                  )}
                  placeholder={t("onboarding.onboarding.selectAnOption")}
                />
                <div className="md:col-span-2">
                  <SelectWithOther
                    label={t("onboarding.onboarding.whenDoYouNeedThis")}
                    name={zo.fields.timeline()}
                    options={TIMELINE_OPTIONS}
                    defaultValue={businessIntel?.timeline ?? null}
                    otherInputLabel={t(
                      "onboarding.onboarding.specifyYourTimeline"
                    )}
                    otherInputPlaceholder={t(
                      "onboarding.onboarding.tellUsAboutYourTimeline"
                    )}
                    placeholder={t("onboarding.onboarding.selectAnOption")}
                  />
                </div>
              </div>
            </CollapsibleContent>
          </Collapsible>
        </When>

        <div>
          <Button
            data-test-id="onboard"
            type="submit"
            width="full"
            disabled={disabled}
          >
            {t("onboarding.onboarding.submit")}
          </Button>
        </div>
      </Form>
    </div>
  );
}
