import { createHash } from "node:crypto";
import {
  AssetIndexMode,
  OrganizationRoles,
  OrganizationType,
} from "@prisma/client";
import type { Prisma } from "@prisma/client";
import { LRUCache } from "lru-cache";
import { z } from "zod";
import type { RcdAuthSession } from "@server/session";
import { db } from "~/database/db.server";
import { defaultFields } from "~/modules/asset-index-settings/helpers";
import { defaultUserCategories } from "~/modules/category/default-categories";
import {
  caseInsensitiveEmailFilter,
  splitName,
} from "~/modules/invite/helpers";
import {
  createUserFromRcd,
  ensureUserTeamMember,
} from "~/modules/user/service.server";
import { getDefaultWeeklySchedule } from "~/modules/working-hours/service.server";
import type { DetectedFormatPrefs } from "~/utils/date-format";
import { RCD_V2_SSO_SECRET, RCD_V2_SSO_VERIFY_URL } from "~/utils/env";
import { isLikeShelfError, ShelfError } from "~/utils/error";
import { isWorkspaceOwner } from "~/utils/permissions/role-access";

export const RCD_IDENTITY_PROVIDER = "rcd";

/** 12 hours, bounded by the 3-day session cookie maxAge. */
export const RCD_SESSION_TTL_SECONDS = 12 * 60 * 60;

const RCD_VERIFY_TIMEOUT_MS = 10_000;
const RCD_SSO_REPLAY_TTL_MS = 120_000;
const RCD_SSO_REPLAY_MAX_ENTRIES = 1000;
const RCD_SSO_LABEL = "Auth" as const;

export const RCD_DEPARTMENT_ROLES = ["missionAdmin", "volunteer"] as const;

export const RCD_DEPARTMENT_SCHEMA = z.object({
  // why: RCD V2 emits department ids as numbers, while Shelf keys
  // organizations on the string externalDepartmentId.
  id: z.preprocess(
    (value) =>
      typeof value === "number"
        ? String(value)
        : typeof value === "string"
        ? value.trim()
        : value,
    z.string().min(1)
  ),
  name: z.string().trim().min(1),
  role: z.enum(RCD_DEPARTMENT_ROLES),
});

export type RcdDepartment = z.infer<typeof RCD_DEPARTMENT_SCHEMA>;

export const RCD_V2_CLAIMS_SCHEMA = z
  .object({
    sub: z.preprocess(
      (value) =>
        typeof value === "number"
          ? String(value)
          : typeof value === "string"
          ? value.trim()
          : value,
      z.string().min(1)
    ),
    email: z.string().trim().min(1).email(),
    forename: z.string().trim().nullish(),
    surname: z.string().trim().nullish(),
    name: z.string().trim().nullish(),
    departments: z
      .array(RCD_DEPARTMENT_SCHEMA)
      .nullish()
      .transform((value) => value ?? []),
  })
  .passthrough();

export type RcdV2Claims = z.infer<typeof RCD_V2_CLAIMS_SCHEMA>;

const RCD_V2_VERIFY_RESPONSE_SCHEMA = z.object({
  valid: z.literal(true),
  claims: RCD_V2_CLAIMS_SCHEMA,
});

const RCD_LINKED_USER_SELECT = {
  id: true,
  email: true,
  deletedAt: true,
} satisfies Prisma.UserSelect;

type ResolvedRcdUser = { id: string; email: string };

function invalidTokenError() {
  return new ShelfError({
    cause: null,
    status: 401,
    title: "Sign-in failed",
    message:
      "This sign-in link is invalid or has expired. Please return to RCD V2 and try again.",
    label: RCD_SSO_LABEL,
    shouldBeCaptured: false,
  });
}

function deletedUserError(userId: string) {
  return new ShelfError({
    cause: null,
    status: 403,
    title: "Account deleted",
    message: "This account has been deleted.",
    additionalData: { userId },
    label: RCD_SSO_LABEL,
    shouldBeCaptured: false,
  });
}

const verificationCache = new LRUCache<string, RcdV2Claims>({
  max: RCD_SSO_REPLAY_MAX_ENTRIES,
  ttl: RCD_SSO_REPLAY_TTL_MS,
  ttlAutopurge: true,
  updateAgeOnGet: false,
});

const inFlightVerifications = new Map<string, Promise<RcdV2Claims>>();

function hashRcdToken(token: string) {
  return createHash("sha256").update(token).digest("hex");
}

/**
 * Performs the outbound verification call for an RCD V2 SSO handoff token. The
 * token is single-use on the RCD side, so this call consumes it.
 *
 * Invalid, replayed or expired tokens and malformed verify responses are
 * expected outcomes (401, not captured). Only configuration and transport
 * failures are captured. The token is never placed in an error, its data or
 * logs.
 */
async function requestRcdV2Verification(token: string): Promise<RcdV2Claims> {
  const verifyUrl = RCD_V2_SSO_VERIFY_URL;
  const secret = RCD_V2_SSO_SECRET;

  if (!verifyUrl || !secret) {
    throw new ShelfError({
      cause: null,
      status: 503,
      title: "Sign-in unavailable",
      message: "RCD V2 sign-in is not configured on this instance.",
      label: RCD_SSO_LABEL,
      shouldBeCaptured: true,
    });
  }

  let response: Response;
  try {
    response = await fetch(verifyUrl, {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        "X-SSO-Secret": secret,
      },
      body: JSON.stringify({ token, target: "assets" }),
      signal: AbortSignal.timeout(RCD_VERIFY_TIMEOUT_MS),
    });
  } catch (cause) {
    throw new ShelfError({
      cause,
      status: 503,
      title: "Sign-in unavailable",
      message:
        "Could not verify your RCD V2 sign-in right now. Please try again.",
      label: RCD_SSO_LABEL,
      shouldBeCaptured: true,
    });
  }

  if (!response.ok) {
    throw invalidTokenError();
  }

  let body: unknown;
  try {
    body = await response.json();
  } catch (cause) {
    if (cause instanceof SyntaxError) {
      // why: a 2xx with a non-JSON body is an invalid verify response, not a server failure.
      throw invalidTokenError();
    }
    throw new ShelfError({
      cause,
      status: 503,
      title: "Sign-in unavailable",
      message:
        "Could not verify your RCD V2 sign-in right now. Please try again.",
      label: RCD_SSO_LABEL,
      shouldBeCaptured: true,
    });
  }

  const parsed = RCD_V2_VERIFY_RESPONSE_SCHEMA.safeParse(body);
  if (!parsed.success) {
    throw invalidTokenError();
  }

  return parsed.data.claims;
}

/**
 * Briefly memoizes successful verifications and coalesces concurrent calls for
 * the same token: RCD tokens are single-use, so a retried or concurrently
 * fetched `/auth/sso` request must not fail the second lookup. Failures are
 * never cached, and keying by token hash keeps raw tokens out of memory keys.
 */
export async function verifyRcdV2Token(token: string): Promise<RcdV2Claims> {
  const key = hashRcdToken(token);

  const cached = verificationCache.get(key);
  if (cached) {
    return cached;
  }

  const pending = inFlightVerifications.get(key);
  if (pending) {
    return pending;
  }

  const verification = requestRcdV2Verification(token)
    .then((claims) => {
      verificationCache.set(key, claims);
      return claims;
    })
    .finally(() => {
      inFlightVerifications.delete(key);
    });

  inFlightVerifications.set(key, verification);
  return verification;
}

/** Test-only: clears the verification cache and any pending verifications. */
export function resetRcdV2TokenCache() {
  verificationCache.clear();
  inFlightVerifications.clear();
}

async function findLinkedUser(
  subject: string
): Promise<ResolvedRcdUser | null> {
  const identity = await db.externalIdentity.findUnique({
    where: {
      provider_subject: { provider: RCD_IDENTITY_PROVIDER, subject },
    },
    include: { user: { select: RCD_LINKED_USER_SELECT } },
  });

  if (!identity) {
    return null;
  }

  if (identity.user.deletedAt) {
    throw deletedUserError(identity.user.id);
  }

  return { id: identity.user.id, email: identity.user.email };
}

function isUniqueConstraintViolation(cause: unknown): boolean {
  if (typeof cause === "object" && cause !== null && "code" in cause) {
    return (cause as { code?: unknown }).code === "P2002";
  }

  if (isLikeShelfError(cause)) {
    return isUniqueConstraintViolation(cause.cause);
  }

  if (typeof cause === "object" && cause !== null && "cause" in cause) {
    return isUniqueConstraintViolation((cause as { cause: unknown }).cause);
  }

  return false;
}

async function resolveUniqueRace(
  cause: unknown,
  subject: string
): Promise<ResolvedRcdUser> {
  if (!isUniqueConstraintViolation(cause)) {
    throw cause;
  }

  const winner = await findLinkedUser(subject);
  if (!winner) {
    throw cause;
  }
  return winner;
}

function namesFromClaims(claims: RcdV2Claims) {
  const fromName = splitName(claims.name ?? "");
  const firstName = (claims.forename || fromName.firstName).trim();
  const lastName = (claims.surname || fromName.lastName).trim();
  const displayName =
    claims.name?.trim() ||
    [firstName, lastName].filter(Boolean).join(" ") ||
    null;

  return { firstName, lastName, displayName };
}

function ambiguousEmailError(userIds: string[]) {
  return new ShelfError({
    cause: null,
    status: 409,
    title: "Account needs attention",
    message:
      "More than one Shelf account uses this email address. Please contact our support team so we can sign you in to the right one.",
    additionalData: { userIds },
    label: RCD_SSO_LABEL,
    shouldBeCaptured: false,
  });
}

/**
 * Resolves the Shelf user for an RCD V2 SSO login:
 * 1. an existing ExternalIdentity link (deleted user -> 403, never re-created)
 * 2. an unlinked active Shelf user matched by email (links the identity; does
 *    not flip `sso`, change roles, or attach organizations)
 * 3. an auto-created Shelf user with a personal workspace and the identity
 *
 * Department workspaces are reconciled separately by
 * {@link syncRcdDepartmentWorkspaces}. Specializations, rank and isAdmin are
 * deliberately ignored; only department roles map to Shelf roles.
 */
export async function resolveRcdV2User({
  claims,
  formatPrefs,
}: {
  claims: RcdV2Claims;
  formatPrefs?: DetectedFormatPrefs;
}): Promise<ResolvedRcdUser> {
  const linked = await findLinkedUser(claims.sub);
  if (linked) {
    return linked;
  }

  const email = claims.email.trim().toLowerCase();

  const activeMatches = await db.user.findMany({
    where: { email: caseInsensitiveEmailFilter(email), deletedAt: null },
    select: { id: true, email: true },
    take: 2,
  });

  if (activeMatches.length > 1) {
    throw ambiguousEmailError(activeMatches.map((match) => match.id));
  }

  if (activeMatches.length === 1) {
    const existing = activeMatches[0];
    try {
      await db.externalIdentity.create({
        data: {
          provider: RCD_IDENTITY_PROVIDER,
          subject: claims.sub,
          userId: existing.id,
        },
      });
      return { id: existing.id, email: existing.email };
    } catch (cause) {
      return resolveUniqueRace(cause, claims.sub);
    }
  }

  const deletedMatch = await db.user.findFirst({
    where: {
      email: caseInsensitiveEmailFilter(email),
      deletedAt: { not: null },
    },
    select: { id: true },
  });

  if (deletedMatch) {
    throw deletedUserError(deletedMatch.id);
  }

  const { firstName, lastName, displayName } = namesFromClaims(claims);

  try {
    const created = await createUserFromRcd({
      email,
      firstName,
      lastName,
      displayName,
      formatPrefs,
      subject: claims.sub,
    });
    return { id: created.id, email: created.email };
  } catch (cause) {
    return resolveUniqueRace(cause, claims.sub);
  }
}

export type RcdDepartmentWorkspace = {
  id: string;
  departmentId: string;
  name: string;
  role: RcdDepartment["role"];
  organizationRole: OrganizationRoles;
};

export type RcdDepartmentSyncResult = {
  /** Workspaces in the order the departments appeared in the claims. */
  organizations: RcdDepartmentWorkspace[];
  /** First department's workspace, used as the landing workspace. */
  landingOrganizationId: string | null;
};

export function organizationRoleForRcdDepartmentRole(
  role: RcdDepartment["role"]
): OrganizationRoles {
  return role === "missionAdmin"
    ? OrganizationRoles.ADMIN
    : OrganizationRoles.BASE;
}

function rcdMemberName(claims: RcdV2Claims, fallback: string) {
  return (
    claims.name?.trim() ||
    [claims.forename, claims.surname]
      .map((part) => part?.trim())
      .filter(Boolean)
      .join(" ") ||
    claims.email.trim() ||
    fallback
  );
}

function existingMembershipRoles(
  existingRoles: OrganizationRoles[] | undefined,
  mappedRole: OrganizationRoles
): OrganizationRoles[] {
  // why: an existing OWNER must never be downgraded by RCD role sync.
  if (existingRoles && isWorkspaceOwner(existingRoles)) {
    return existingRoles;
  }
  return [mappedRole];
}

async function findOrCreateDepartmentOrganization({
  department,
  userId,
  memberName,
}: {
  department: RcdDepartment;
  userId: string;
  memberName: string;
}) {
  const existing = await db.organization.findUnique({
    where: { externalDepartmentId: department.id },
    select: { id: true },
  });
  if (existing) {
    return existing;
  }

  try {
    return await db.organization.create({
      data: {
        name: department.name,
        type: OrganizationType.TEAM,
        externalDepartmentId: department.id,
        hasSequentialIdsMigrated: true,
        // why: Organization.userId/owner is required by the schema. The first
        // RCD user who triggers creation is recorded there, but the membership
        // below only receives the mapped department role (never OWNER).
        owner: { connect: { id: userId } },
        categories: {
          create: defaultUserCategories.map((category) => ({
            ...category,
            userId,
          })),
        },
        members: {
          create: {
            name: memberName,
            user: { connect: { id: userId } },
          },
        },
        assetIndexSettings: {
          create: {
            mode: AssetIndexMode.ADVANCED,
            columns: defaultFields,
            user: { connect: { id: userId } },
          },
        },
        workingHours: {
          create: {
            enabled: false,
            weeklySchedule: getDefaultWeeklySchedule(),
          },
        },
        bookingSettings: {
          create: {
            bufferStartTime: 0,
          },
        },
      },
      select: { id: true },
    });
  } catch (cause) {
    if (!isUniqueConstraintViolation(cause)) {
      throw cause;
    }
    const winner = await db.organization.findUnique({
      where: { externalDepartmentId: department.id },
      select: { id: true },
    });
    if (!winner) {
      throw cause;
    }
    return winner;
  }
}

async function syncDepartmentMembership({
  userId,
  organizationId,
  department,
  memberName,
}: {
  userId: string;
  organizationId: string;
  department: RcdDepartment;
  memberName: string;
}) {
  const mappedRole = organizationRoleForRcdDepartmentRole(department.role);
  const existing = await db.userOrganization.findUnique({
    where: { userId_organizationId: { userId, organizationId } },
    select: { roles: true },
  });

  await db.userOrganization.upsert({
    where: { userId_organizationId: { userId, organizationId } },
    create: {
      userId,
      organizationId,
      roles: [mappedRole],
    },
    update: {
      roles: existingMembershipRoles(existing?.roles, mappedRole),
    },
  });

  await ensureUserTeamMember(db, {
    userId,
    organizationId,
    name: memberName,
  });
}

/**
 * Adds the user as Base to every other workspace opened to their departments
 * (`Organization.rcdMemberDepartmentIds`), whatever their department role.
 *
 * Create-only: existing memberships are skipped by the database, so roles given
 * there by hand are kept and simultaneous sign-ins cannot collide.
 */
async function joinWorkspacesOpenToDepartments({
  userId,
  departmentIds,
  departmentOrganizationIds,
  memberName,
}: {
  userId: string;
  departmentIds: string[];
  /** The departments' own workspaces, whose roles are synced separately. */
  departmentOrganizationIds: string[];
  memberName: string;
}) {
  const workspaces = await db.organization.findMany({
    where: {
      type: OrganizationType.TEAM,
      rcdMemberDepartmentIds: { hasSome: departmentIds },
      id: { notIn: departmentOrganizationIds },
    },
    select: { id: true },
  });
  if (workspaces.length === 0) return;

  await db.userOrganization.createMany({
    data: workspaces.map(({ id }) => ({
      userId,
      organizationId: id,
      roles: [OrganizationRoles.BASE],
    })),
    skipDuplicates: true,
  });

  for (const { id } of workspaces) {
    await ensureUserTeamMember(db, {
      userId,
      organizationId: id,
      name: memberName,
    });
  }
}

/**
 * Maps RCD V2 departments to Shelf TEAM workspaces and reconciles the signing-in
 * user's memberships:
 * - missing workspaces are created with `externalDepartmentId = department.id`
 * - missionAdmin -> ADMIN, volunteer -> BASE
 * - an existing OWNER role is preserved
 * - every department workspace gets a live TeamMember for the user
 * - other workspaces opened to a department are joined as BASE
 *
 * Missing/empty departments return an empty result so the caller falls back to
 * the existing landing behaviour.
 */
export async function syncRcdDepartmentWorkspaces({
  userId,
  claims,
}: {
  userId: string;
  claims: RcdV2Claims;
}): Promise<RcdDepartmentSyncResult> {
  const seenDepartmentIds = new Set<string>();
  const departments = claims.departments.filter((department) => {
    if (seenDepartmentIds.has(department.id)) {
      return false;
    }
    seenDepartmentIds.add(department.id);
    return true;
  });

  if (departments.length === 0) {
    return { organizations: [], landingOrganizationId: null };
  }

  const memberName = rcdMemberName(claims, userId);
  const organizations: RcdDepartmentWorkspace[] = [];

  for (const department of departments) {
    const organization = await findOrCreateDepartmentOrganization({
      department,
      userId,
      memberName,
    });

    await syncDepartmentMembership({
      userId,
      organizationId: organization.id,
      department,
      memberName,
    });

    organizations.push({
      id: organization.id,
      departmentId: department.id,
      name: department.name,
      role: department.role,
      organizationRole: organizationRoleForRcdDepartmentRole(department.role),
    });
  }

  await joinWorkspacesOpenToDepartments({
    userId,
    departmentIds: departments.map((department) => department.id),
    departmentOrganizationIds: organizations.map(({ id }) => id),
    memberName,
  });

  return {
    organizations,
    landingOrganizationId: organizations[0].id,
  };
}

/**
 * Persists the workspace an RCD V2 login should land in. Browser sign-ins use
 * the organisation cookie; the companion app has no cookie jar, so the choice is
 * stored on the user for `getUserOrganizations` to order first.
 *
 * @param userId - The Shelf `User.id`
 * @param organizationId - The department workspace the sign-in landed in
 */
export async function setRcdLandingOrganization(
  userId: string,
  organizationId: string
): Promise<void> {
  await db.user.update({
    where: { id: userId },
    data: { lastSelectedOrganizationId: organizationId },
  });
}

export function createRcdV2Session(user: {
  id: string;
  email: string;
}): RcdAuthSession {
  return {
    provider: "rcd",
    userId: user.id,
    email: user.email,
    expiresAt: Math.floor(Date.now() / 1000) + RCD_SESSION_TTL_SECONDS,
  };
}

export async function validateRcdV2Session(
  auth: RcdAuthSession
): Promise<boolean> {
  const now = Math.floor(Date.now() / 1000);
  if (auth.expiresAt <= now) {
    return false;
  }

  try {
    const user = await db.user.findFirst({
      where: { id: auth.userId, deletedAt: null },
      select: { id: true },
    });
    return Boolean(user);
  } catch {
    // why: an unreadable session is treated as invalid, matching validateSession.
    return false;
  }
}
