/**
 * Self-Service Custody
 *
 * What a volunteer's scan shows, and taking or returning an item without an
 * account, from a QR scan or from the workspace's browse list. The volunteer
 * is a team member of the workspace (normally an NRM), so custody, notes, activity events and reports look exactly like custody a
 * staff member assigned. Records carry no actor user; the activity event is
 * marked `meta.via = "self-service"` and names the volunteer through
 * `teamMemberId`.
 *
 * A scanned code (a Shelf QR, a barcode or a sequential id) resolves to an
 * INDIVIDUAL asset or a whole kit. Kit members, kit-held custody,
 * quantity-tracked, archived and checked-out assets are referred to staff,
 * and so is an asset marked unavailable for bookings (`availableToBook`,
 * e.g. awaiting repair) while nobody holds it. A volunteer who holds one can
 * still return it. Items in a kit go out with the kit: scanning the kit's own
 * code takes and returns it through `kit-custody.server.ts`.
 * The same kit guards as the staff custody routes run inside the transaction,
 * so the two paths cannot disagree about what may be taken.
 *
 * @see {@link file://./../../routes/_layout+/assets.$assetId.overview.assign-custody.tsx}
 * @see {@link file://./../../routes/qr+/_public+/$qrId_.self-custody.tsx}
 * @see {@link file://./../../routes/self-service+/$token.tsx}
 * @see {@link file://./kit-custody.server.ts}
 */
import { AssetStatus, AssetType, KitStatus } from "@prisma/client";

import { db } from "~/database/db.server";
import { recordEvent } from "~/modules/activity-event/service.server";
import { releaseAssetsToAvailableUnlessCheckedOut } from "~/modules/asset/custody-status.server";
import {
  assertNoKitDerivedCustody,
  assertNotKitMembers,
} from "~/modules/custody/service.server";
import { assertAndRecordVehicleReadings } from "~/modules/vehicle/service.server";
import { ShelfError } from "~/utils/error";
import { stripMarkdocDelimiters } from "~/utils/markdoc-sanitize";
import { assertTeamMemberBelongsToOrg } from "~/utils/org-validation.server";
import { resolveTeamMemberName } from "~/utils/user";
import { sendSelfCustodyAlert } from "./notify.server";
import { offeredAssetMatch } from "./offer.server";
import type { SelfCustodyOffer } from "./offer.server";
import { returnNoteSuffix } from "./return-note";

/** The item or kit card on the self-service page. */
export type SelfCustodyTarget = {
  /** A single item or a whole kit: decides which take and return run. */
  kind: "asset" | "kit";
  id: string;
  title: string;
  thumbnailImage: string | null;
  locationName: string | null;
  /** How many active items a kit holds; null for a single item. */
  itemCount: number | null;
  /** Vehicle profile on a single asset, for the odometer prompt. */
  vehicle?: { unit: string; currentOdometer: number | null };
};

/** Why an item or kit cannot be taken or returned on the self-service page. */
export type SelfCustodyUnsupportedReason =
  | "not-linked"
  | "archived"
  | "quantity-tracked"
  | "kit-member"
  | "kit-custody"
  | "checked-out"
  | "unavailable"
  | "kit-empty"
  | "kit-checked-out"
  | "kit-item-out"
  | "kit-unavailable"
  | "not-offered";

/** What the self-service page offers for a scanned code. */
export type SelfCustodyState =
  | { kind: "available"; item: SelfCustodyTarget }
  | { kind: "in-custody"; item: SelfCustodyTarget; holderName: string }
  | {
      kind: "unsupported";
      item: SelfCustodyTarget | null;
      reason: SelfCustodyUnsupportedReason;
    };

/** The workspace fields the self-service page and its guards need. */
export type SelfCustodyOrganization = {
  id: string;
  name: string;
  selfCustodyEnabled: boolean;
  selfCustodyPinHash: string | null;
  selfCustodyPinUpdatedAt: Date | null;
};

/** How a scanned code reads: a Shelf QR, a barcode, or an asset's sequential id. */
export type ScannedCodeType = "qr" | "barcode" | "samId";

const NAME_FIELDS = { firstName: true, lastName: true, displayName: true };

/** The team member fields `resolveTeamMemberName` reads. */
export const CUSTODIAN_SELECT = {
  name: true,
  user: { select: NAME_FIELDS },
} as const;

/** The refusal for anything self-service cannot handle. */
export const STAFF_MESSAGE =
  "This item can't be handled here. Please ask a staff member.";

/**
 * The asset fields its state reads. A label stays on an item when it is
 * archived, so a scan must still resolve it and explain why it cannot be taken.
 */
const ASSET_STATE_SELECT = {
  id: true,
  title: true,
  thumbnailImage: true,
  type: true,
  status: true,
  archivedAt: true,
  availableToBook: true,
  assetLocations: {
    where: { assetKitId: null },
    select: { locationId: true, location: { select: { name: true } } },
    take: 1,
  },
  tags: { select: { id: true } },
  assetKits: { select: { id: true }, take: 1 },
  vehicle: { select: { unit: true, currentOdometer: true } },
  custody: {
    select: {
      kitCustodyId: true,
      custodian: { select: CUSTODIAN_SELECT },
    },
  },
} as const;

/**
 * The kit fields its state reads. Archived items are left out of kit custody,
 * so they neither block nor count.
 */
const KIT_STATE_SELECT = {
  id: true,
  name: true,
  status: true,
  locationId: true,
  location: { select: { name: true } },
  custody: { select: { custodian: { select: CUSTODIAN_SELECT } } },
  assetKits: {
    where: { asset: { archivedAt: null } },
    select: {
      asset: {
        select: {
          type: true,
          status: true,
          availableToBook: true,
          tags: { select: { id: true } },
        },
      },
    },
  },
} as const;

/**
 * Resolves a scanned QR to its workspace and what the page may offer.
 *
 * @param args.qrId - The scanned QR code id
 * @returns The workspace (including the self-service settings) and the state
 * @throws {ShelfError} 404 when the QR does not exist or no workspace owns it
 */
export async function getSelfCustodyState({ qrId }: { qrId: string }): Promise<{
  organization: SelfCustodyOrganization;
  state: SelfCustodyState;
}> {
  const qr = await db.qr.findUnique({
    // eslint-disable-next-line local-rules/require-org-scope-on-id-queries -- idor-safe: public scan; the QR id is what resolves the workspace
    where: { id: qrId },
    select: {
      organizationId: true,
      organization: {
        select: {
          id: true,
          name: true,
          selfCustodyEnabled: true,
          selfCustodyPinHash: true,
          selfCustodyPinUpdatedAt: true,
        },
      },
      asset: { select: ASSET_STATE_SELECT },
      kit: { select: KIT_STATE_SELECT },
    },
  });

  if (!qr?.organizationId || !qr.organization) {
    throw new ShelfError({
      cause: null,
      title: "QR code not found",
      message: "This QR code is not linked to any workspace.",
      additionalData: { qrId },
      label: "QR",
      status: 404,
      shouldBeCaptured: false,
    });
  }

  return { organization: qr.organization, state: stateOf(qr) };
}

/**
 * Resolves a code scanned on the self-service page to the item or kit it
 * labels in this workspace. A QR or barcode of another workspace resolves to
 * nothing, exactly like an unknown code.
 *
 * @param args.organizationId - The workspace of the browse link (server-resolved)
 * @param args.code - The QR id, barcode value or sequential id the scanner read
 * @param args.codeType - How the scanner classified the code
 * @param args.requiredOffer - When set, an item or kit the offer does not cover
 *   resolves to unsupported `not-offered`; public scans omit it and accept any
 *   eligible item or kit
 * @returns The state, or null when no item or kit of this workspace carries the code
 */
export async function getScannedCodeState({
  organizationId,
  code,
  codeType,
  requiredOffer,
}: {
  organizationId: string;
  code: string;
  codeType: ScannedCodeType;
  requiredOffer?: SelfCustodyOffer;
}): Promise<SelfCustodyState | null> {
  const select = {
    asset: { select: ASSET_STATE_SELECT },
    kit: { select: KIT_STATE_SELECT },
  };

  if (codeType === "samId") {
    const asset = await db.asset.findFirst({
      // eslint-disable-next-line local-rules/require-archived-at-check-on-asset-queries -- why: a scanned archived item is shown with the reason it cannot be taken
      where: { organizationId, sequentialId: code },
      select: ASSET_STATE_SELECT,
    });
    return asset ? stateOf({ asset, kit: null }, requiredOffer) : null;
  }

  const row =
    codeType === "qr"
      ? await db.qr.findFirst({ where: { id: code, organizationId }, select })
      : await db.barcode.findFirst({
          where: { value: code, organizationId },
          select,
        });
  return row && (row.asset || row.kit) ? stateOf(row, requiredOffer) : null;
}

/** The asset row `ASSET_STATE_SELECT` returns. */
type AssetStateRow = {
  id: string;
  title: string;
  thumbnailImage: string | null;
  type: AssetType;
  status: AssetStatus;
  archivedAt: Date | null;
  availableToBook: boolean;
  assetLocations: { locationId: string; location: { name: string } }[];
  tags?: { id: string }[];
  assetKits: { id: string }[];
  vehicle?: { unit: string; currentOdometer: number | null } | null;
  custody: {
    kitCustodyId: string | null;
    custodian: Parameters<typeof resolveTeamMemberName>[0];
  }[];
};

/** The kit row `KIT_STATE_SELECT` returns. */
type KitStateRow = {
  id: string;
  name: string;
  status: KitStatus;
  locationId?: string | null;
  location: { name: string } | null;
  custody: { custodian: Parameters<typeof resolveTeamMemberName>[0] } | null;
  assetKits: {
    asset: {
      type: AssetType;
      status: AssetStatus;
      availableToBook: boolean;
      tags?: { id: string }[];
    };
  }[];
};

/** Whether an item matches the workspace's offer, by tag or by location. */
function assetOffered(asset: AssetStateRow, offer: SelfCustodyOffer) {
  if (offer.tagId && asset.tags?.some((tag) => tag.id === offer.tagId)) {
    return true;
  }
  return asset.assetLocations.some((entry) =>
    offer.locationIds.includes(entry.locationId)
  );
}

/** Whether a kit matches the offer: stored at an offered location, or every active item tagged. */
function kitOffered(kit: KitStateRow, offer: SelfCustodyOffer) {
  if (
    kit.locationId &&
    offer.locationIds.length > 0 &&
    offer.locationIds.includes(kit.locationId)
  ) {
    return true;
  }
  if (!offer.tagId) return false;
  return kit.assetKits.every(
    ({ asset }) => asset.tags?.some((tag) => tag.id === offer.tagId)
  );
}

/** Maps the code's item or kit to what the page may offer. */
function stateOf(
  row: {
    asset: AssetStateRow | null;
    kit: KitStateRow | null;
  },
  requiredOffer?: SelfCustodyOffer
): SelfCustodyState {
  if (row.asset) return assetStateOf(row.asset, requiredOffer);
  if (row.kit) return kitStateOf(row.kit, requiredOffer);
  return { kind: "unsupported", item: null, reason: "not-linked" };
}

/** What the page may offer for a single item. */
function assetStateOf(
  asset: AssetStateRow,
  requiredOffer?: SelfCustodyOffer
): SelfCustodyState {
  const card: SelfCustodyTarget = {
    kind: "asset",
    id: asset.id,
    title: asset.title,
    thumbnailImage: asset.thumbnailImage,
    locationName: asset.assetLocations[0]?.location.name ?? null,
    itemCount: null,
    ...(asset.vehicle ? { vehicle: asset.vehicle } : {}),
  };
  const refer = (reason: SelfCustodyUnsupportedReason): SelfCustodyState => ({
    kind: "unsupported",
    item: card,
    reason,
  });

  if (asset.archivedAt) return refer("archived");
  if (asset.type !== AssetType.INDIVIDUAL) return refer("quantity-tracked");
  if (asset.assetKits.length > 0) return refer("kit-member");
  if (asset.custody.some((c) => c.kitCustodyId)) return refer("kit-custody");
  if (asset.status === AssetStatus.CHECKED_OUT) return refer("checked-out");

  const holder = asset.custody[0];
  if (holder) {
    return {
      kind: "in-custody",
      item: card,
      holderName: resolveTeamMemberName(holder.custodian),
    };
  }
  if (!asset.availableToBook) return refer("unavailable");
  if (requiredOffer && !assetOffered(asset, requiredOffer)) {
    return refer("not-offered");
  }
  return { kind: "available", item: card };
}

/**
 * What the page may offer for a whole kit. Mirrors the eligibility half of
 * `offeredKitWhere`, which `selfTakeKitCustody` re-checks inside its
 * transaction, so this only decides what to show.
 */
function kitStateOf(
  kit: KitStateRow,
  requiredOffer?: SelfCustodyOffer
): SelfCustodyState {
  const card: SelfCustodyTarget = {
    kind: "kit",
    id: kit.id,
    title: kit.name,
    thumbnailImage: null,
    locationName: kit.location?.name ?? null,
    itemCount: kit.assetKits.length,
  };
  const refer = (reason: SelfCustodyUnsupportedReason): SelfCustodyState => ({
    kind: "unsupported",
    item: card,
    reason,
  });

  if (kit.custody) {
    return {
      kind: "in-custody",
      item: card,
      holderName: resolveTeamMemberName(kit.custody.custodian),
    };
  }
  if (kit.status === KitStatus.CHECKED_OUT) return refer("kit-checked-out");
  if (kit.assetKits.length === 0) return refer("kit-empty");
  const items = kit.assetKits.map(({ asset }) => asset);
  if (
    items.some(
      (a) =>
        a.type === AssetType.INDIVIDUAL && a.status !== AssetStatus.AVAILABLE
    )
  ) {
    return refer("kit-item-out");
  }
  if (items.some((a) => !a.availableToBook)) return refer("kit-unavailable");
  if (kit.status !== KitStatus.AVAILABLE) return refer("kit-unavailable");
  if (requiredOffer && !kitOffered(kit, requiredOffer)) {
    return refer("not-offered");
  }
  return { kind: "available", item: card };
}

/**
 * Where the volunteer acted: by scanning the item's QR code, or from the
 * workspace's browse list. Named in the note, the activity event and the
 * manager email.
 */
export type SelfCustodySource = "scan" | "list";

/** Arguments shared by take and return. */
type SelfCustodyActionArgs = {
  /** The workspace of the scanned QR or browse link, resolved on the server. */
  organizationId: string;
  /** Workspace name, for the manager email. */
  workspaceName: string;
  assetId: string;
  /** Defaults to "scan". */
  source?: SelfCustodySource;
};

/** Result of a take or return, for the confirmation screen. */
export type SelfCustodyResult = { assetTitle: string; volunteerName: string };

/** How the note phrases the channel, after "took custody" / "returned the item". */
export const NOTE_CHANNEL: Record<SelfCustodySource, string> = {
  scan: "via self-service scan",
  list: "from the self-service list",
};

/**
 * Activity event meta. Every self-service event carries `via`; list actions
 * add `source` so reports can tell them from scans.
 */
export const eventMeta = (source: SelfCustodySource): Record<string, string> =>
  source === "list"
    ? { via: "self-service", source: "list" }
    : { via: "self-service" };

/**
 * Puts an available item into a volunteer's custody.
 *
 * @param args.organizationId - The workspace of the QR or browse link (server-resolved)
 * @param args.workspaceName - For the manager email
 * @param args.assetId - The item
 * @param args.teamMemberId - The volunteer, from search or "add me"
 * @param args.requiredOffer - When set, only an item this offer covers (by
 *   tag or location) can be claimed: the browse list offers those items only,
 *   and the claim enforces it
 * @param args.source - Scan or browse list; defaults to scan
 * @param args.actorUserId - Signed-in user performing the action, when there is one
 * @returns The item's title and the volunteer's name
 * @throws {ShelfError} 400 for a team member of another workspace or an item
 *   staff must handle, 404 for an unknown item, 409 when someone took it first
 */
export async function selfTakeCustody({
  organizationId,
  workspaceName,
  assetId,
  teamMemberId,
  requiredOffer,
  source = "scan",
  actorUserId = null,
  odometer,
}: SelfCustodyActionArgs & {
  teamMemberId: string;
  requiredOffer?: SelfCustodyOffer;
  actorUserId?: string | null;
  /** Odometer / engine-hour reading; required when the item is a vehicle. */
  odometer?: unknown;
}): Promise<SelfCustodyResult> {
  const result = await db.$transaction(async (tx) => {
    await assertTeamMemberBelongsToOrg({ teamMemberId, organizationId }, tx);
    const volunteer = await tx.teamMember.findFirst({
      where: { id: teamMemberId, organizationId },
      select: CUSTODIAN_SELECT,
    });
    const volunteerName = resolveTeamMemberName(volunteer);

    await assertNotKitMembers(tx, [assetId], organizationId);

    // The predicate makes the claim atomic: of two volunteers taking the same
    // item at once, exactly one UPDATE matches. Taking never reassigns custody
    // someone else holds.
    const claimed = await tx.asset.updateMany({
      where: {
        id: assetId,
        organizationId,
        status: AssetStatus.AVAILABLE,
        archivedAt: null,
        availableToBook: true,
        type: AssetType.INDIVIDUAL,
        ...(requiredOffer ? { AND: [offeredAssetMatch(requiredOffer)] } : {}),
      },
      data: { status: AssetStatus.IN_CUSTODY },
    });

    if (claimed.count === 0) {
      const blocked = await tx.asset.findFirst({
        // eslint-disable-next-line local-rules/require-archived-at-check-on-asset-queries -- why: explains a refused claim, archived items included
        where: { id: assetId, organizationId },
        select: { title: true, status: true },
      });
      throw new ShelfError({
        cause: null,
        title: blocked ? "Item not available" : "Item not found",
        message: !blocked
          ? "This item could not be found."
          : blocked.status === AssetStatus.IN_CUSTODY
          ? "Someone has just taken this item."
          : STAFF_MESSAGE,
        additionalData: { organizationId, assetId, teamMemberId },
        label: "Custody",
        status: !blocked
          ? 404
          : blocked.status === AssetStatus.IN_CUSTODY
          ? 409
          : 400,
        shouldBeCaptured: false,
      });
    }

    await assertNoKitDerivedCustody(tx, [assetId], organizationId);

    const custody = await tx.custody.create({
      data: {
        custodian: { connect: { id: teamMemberId } },
        asset: { connect: { id: assetId } },
      },
      select: { id: true },
    });

    await assertAndRecordVehicleReadings({
      tx,
      organizationId,
      kind: "CHECKOUT",
      source: "SELF_CUSTODY",
      readings: new Map([[assetId, odometer]]),
      context: {
        assetIds: [assetId],
        custodyId: custody.id,
        performedById: actorUserId,
      },
    });

    await recordEvent(
      {
        organizationId,
        actorUserId,
        action: "CUSTODY_ASSIGNED",
        entityType: "ASSET",
        entityId: assetId,
        assetId,
        teamMemberId,
        meta: eventMeta(source),
      },
      tx
    );

    await tx.note.create({
      data: {
        content: `**${stripMarkdocDelimiters(volunteerName)}** took custody ${
          NOTE_CHANNEL[source]
        }.`,
        type: "UPDATE",
        asset: { connect: { id: assetId } },
      },
    });
    const asset = await tx.asset.findFirst({
      // eslint-disable-next-line local-rules/require-archived-at-check-on-asset-queries -- why: the claim above proved the item active
      where: { id: assetId, organizationId },
      select: { title: true },
    });
    return { assetTitle: asset?.title ?? "", volunteerName };
  });

  alertManagers({
    organizationId,
    workspaceName,
    assetId,
    kind: "taken",
    source,
    volunteerTeamMemberId: teamMemberId,
    ...result,
  });
  return result;
}

/**
 * Releases a volunteer's custody of an item and makes it available again.
 *
 * @param args.organizationId - The workspace of the QR or browse link (server-resolved)
 * @param args.workspaceName - For the manager email
 * @param args.assetId - The item
 * @param args.holderTeamMemberId - When set, only custody held by this team
 *   member is released: the browse list returns the volunteer's own items only
 * @param args.source - Scan or browse list; defaults to scan
 * @param args.note - The volunteer's note on the item, quoted under the
 *   return note and sent to the managers
 * @param args.actorUserId - Signed-in user performing the action, when there is one
 * @returns The item's title and the name of whoever held it
 * @throws {ShelfError} 400 for an item staff must handle, 403 for an item held
 *   by someone other than `holderTeamMemberId`, 404 for an unknown item, 409
 *   when nobody holds it any more
 */
export async function selfReturnCustody({
  organizationId,
  workspaceName,
  assetId,
  holderTeamMemberId,
  source = "scan",
  note,
  actorUserId = null,
  odometer,
}: SelfCustodyActionArgs & {
  holderTeamMemberId?: string;
  note?: string;
  actorUserId?: string | null;
  /** Odometer / engine-hour reading; required when the item is a vehicle. */
  odometer?: unknown;
}): Promise<SelfCustodyResult> {
  const result = await db.$transaction(async (tx) => {
    const asset = await tx.asset.findFirst({
      // eslint-disable-next-line local-rules/require-archived-at-check-on-asset-queries -- why: refuses archived items with a reason instead of a 404
      where: { id: assetId, organizationId },
      select: { title: true, type: true, archivedAt: true },
    });
    if (!asset) {
      throw new ShelfError({
        cause: null,
        title: "Item not found",
        message: "This item could not be found.",
        additionalData: { organizationId, assetId },
        label: "Custody",
        status: 404,
        shouldBeCaptured: false,
      });
    }

    const holds = await tx.custody.findMany({
      where: { assetId, asset: { organizationId } },
      select: {
        id: true,
        kitCustodyId: true,
        teamMemberId: true,
        custodian: { select: CUSTODIAN_SELECT },
      },
    });

    const refuse = (status: 400 | 403 | 409, message: string) =>
      new ShelfError({
        cause: null,
        title: "Item can't be returned here",
        message,
        additionalData: { organizationId, assetId },
        label: "Custody",
        status,
        shouldBeCaptured: false,
      });

    if (
      asset.archivedAt ||
      asset.type !== AssetType.INDIVIDUAL ||
      holds.some((h) => h.kitCustodyId)
    ) {
      throw refuse(400, STAFF_MESSAGE);
    }

    const hold = holds[0];
    if (!hold) throw refuse(409, "This item is not in anyone's custody.");
    if (holderTeamMemberId && hold.teamMemberId !== holderTeamMemberId) {
      throw refuse(403, "You can only return items in your own custody.");
    }

    await assertAndRecordVehicleReadings({
      tx,
      organizationId,
      kind: "CHECKIN",
      source: "SELF_CUSTODY",
      readings: new Map([[assetId, odometer]]),
      context: {
        assetIds: [assetId],
        custodyId: hold.id,
        note,
        performedById: actorUserId,
      },
    });

    // The holder in the predicate keeps the check atomic: custody that moved
    // to someone else since the read above is not released.
    const released = await tx.custody.deleteMany({
      where: {
        assetId,
        asset: { organizationId },
        kitCustodyId: null,
        ...(holderTeamMemberId ? { teamMemberId: holderTeamMemberId } : {}),
      },
    });
    if (released.count === 0) {
      throw refuse(409, "Someone has just returned this item.");
    }

    await releaseAssetsToAvailableUnlessCheckedOut(
      tx,
      [assetId],
      organizationId
    );

    await recordEvent(
      {
        organizationId,
        actorUserId,
        action: "CUSTODY_RELEASED",
        entityType: "ASSET",
        entityId: assetId,
        assetId,
        teamMemberId: hold.teamMemberId,
        meta: eventMeta(source),
      },
      tx
    );

    const volunteerName = resolveTeamMemberName(hold.custodian);
    await tx.note.create({
      data: {
        content: `**${stripMarkdocDelimiters(
          volunteerName
        )}** returned the item ${NOTE_CHANNEL[source]}.${returnNoteSuffix(
          note
        )}`,
        type: "UPDATE",
        asset: { connect: { id: assetId } },
      },
    });

    // The holder goes to the emails only: the page shows title and name.
    return {
      assetTitle: asset.title,
      volunteerName,
      holderId: hold.teamMemberId,
    };
  });

  alertManagers({
    organizationId,
    workspaceName,
    assetId,
    kind: "returned",
    source,
    note,
    assetTitle: result.assetTitle,
    volunteerName: result.volunteerName,
    volunteerTeamMemberId: result.holderId,
  });
  return { assetTitle: result.assetTitle, volunteerName: result.volunteerName };
}

/**
 * Emails managers and the volunteer after the transaction committed, without waiting, so the
 * volunteer's confirmation never depends on SMTP. `sendSelfCustodyAlert`
 * logs its own failures and never rejects.
 */
function alertManagers(alert: Parameters<typeof sendSelfCustodyAlert>[0]) {
  void sendSelfCustodyAlert(alert);
}
