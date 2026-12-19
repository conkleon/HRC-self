// @vitest-environment node
/**
 * Tests for self-service custody: what a scan shows (an item or a whole kit),
 * and taking or returning an item without an account.
 *
 * @see {@link file://./custody.server.ts}
 */
import { AssetStatus, AssetType, KitStatus } from "@prisma/client";
import { beforeEach, describe, expect, it, vi } from "vitest";

import { db } from "~/database/db.server";
import { recordEvent } from "~/modules/activity-event/service.server";
import { releaseAssetsToAvailableUnlessCheckedOut } from "~/modules/asset/custody-status.server";
import {
  assertNoKitDerivedCustody,
  assertNotKitMembers,
} from "~/modules/custody/service.server";
import {
  getScannedCodeState,
  getSelfCustodyState,
  selfReturnCustody,
  selfTakeCustody,
} from "./custody.server";
import { sendSelfCustodyAlert } from "./notify.server";

// why: the transaction client stands in for Postgres; every Prisma call it receives is asserted
const tx = {
  asset: { updateMany: vi.fn(), findFirst: vi.fn() },
  custody: { create: vi.fn(), findMany: vi.fn(), deleteMany: vi.fn() },
  teamMember: { findFirst: vi.fn(), findUnique: vi.fn() },
  note: { create: vi.fn() },
  vehicle: { findMany: vi.fn(), update: vi.fn() },
  vehicleReading: { create: vi.fn() },
  $queryRaw: vi.fn(),
};

// why: unit tests run without a database
vi.mock("~/database/db.server", () => ({
  db: {
    qr: { findUnique: vi.fn(), findFirst: vi.fn() },
    barcode: { findFirst: vi.fn() },
    asset: { findFirst: vi.fn() },
    $transaction: vi.fn((callback: (client: unknown) => unknown) =>
      callback(tx)
    ),
  },
}));

// why: the kit guards take row locks with raw SQL; they have their own tests
vi.mock("~/modules/custody/service.server", () => ({
  assertNotKitMembers: vi.fn(),
  assertNoKitDerivedCustody: vi.fn(),
}));

// why: status write shared with the staff release path, covered by its own tests
vi.mock("~/modules/asset/custody-status.server", () => ({
  releaseAssetsToAvailableUnlessCheckedOut: vi.fn(),
}));

// why: the event writer resolves actor snapshots against the database; its input is asserted here
vi.mock("~/modules/activity-event/service.server", () => ({
  recordEvent: vi.fn(),
}));

// why: emails managers; covered by notify.server.test.ts
vi.mock("./notify.server", () => ({ sendSelfCustodyAlert: vi.fn() }));

const ORG = "org-1";
const organization = {
  id: ORG,
  name: "Hellenic Red Cross",
  selfCustodyEnabled: true,
  selfCustodyPinHash: "scrypt$aa$bb",
  selfCustodyPinUpdatedAt: new Date("2026-10-01"),
};

/** An asset as `getSelfCustodyState` selects it, with overrides. */
function assetRow(overrides: Record<string, unknown> = {}) {
  return {
    id: "asset-1",
    title: "Radio #12",
    thumbnailImage: null,
    type: AssetType.INDIVIDUAL,
    status: AssetStatus.AVAILABLE,
    archivedAt: null,
    availableToBook: true,
    assetLocations: [
      { locationId: "loc-1", location: { name: "Warehouse A" } },
    ],
    tags: [],
    assetKits: [],
    custody: [],
    ...overrides,
  };
}

/** A kit as `getSelfCustodyState` selects it, with overrides. */
function kitRow(overrides: Record<string, unknown> = {}) {
  const radio = {
    type: AssetType.INDIVIDUAL,
    status: AssetStatus.AVAILABLE,
    availableToBook: true,
    tags: [],
  };
  return {
    id: "kit-1",
    name: "First aid kit",
    status: KitStatus.AVAILABLE,
    locationId: "loc-depot",
    location: { name: "Depot" },
    custody: null,
    assetKits: [{ asset: radio }, { asset: radio }],
    ...overrides,
  };
}

function qrRow(overrides: Record<string, unknown> = {}) {
  return {
    organizationId: ORG,
    organization,
    asset: assetRow(),
    kit: null,
    ...overrides,
  };
}

const findQr = vi.mocked(db.qr.findUnique);

describe("getSelfCustodyState", () => {
  beforeEach(() => vi.clearAllMocks());

  it("throws 404 for an unknown QR or one no workspace has claimed", async () => {
    findQr.mockResolvedValueOnce(null);
    await expect(getSelfCustodyState({ qrId: "nope" })).rejects.toMatchObject({
      status: 404,
    });

    findQr.mockResolvedValueOnce(
      qrRow({ organizationId: null, organization: null }) as never
    );
    await expect(getSelfCustodyState({ qrId: "x" })).rejects.toMatchObject({
      status: 404,
    });
  });

  it("shows an available item with its location", async () => {
    findQr.mockResolvedValue(qrRow() as never);
    const { organization: org, state } = await getSelfCustodyState({
      qrId: "qr-1",
    });
    expect(org.id).toBe(ORG);
    expect(state).toEqual({
      kind: "available",
      item: {
        kind: "asset",
        id: "asset-1",
        title: "Radio #12",
        thumbnailImage: null,
        locationName: "Warehouse A",
        itemCount: null,
      },
    });
  });

  it("names the holder of an item in custody, for an NRM and for a registered user", async () => {
    findQr.mockResolvedValueOnce(
      qrRow({
        asset: assetRow({
          status: AssetStatus.IN_CUSTODY,
          custody: [
            { kitCustodyId: null, custodian: { name: "Maria P.", user: null } },
          ],
        }),
      }) as never
    );
    const nrm = await getSelfCustodyState({ qrId: "qr-1" });
    expect(nrm.state).toMatchObject({
      kind: "in-custody",
      holderName: "Maria P.",
    });

    findQr.mockResolvedValueOnce(
      qrRow({
        asset: assetRow({
          status: AssetStatus.IN_CUSTODY,
          custody: [
            {
              kitCustodyId: null,
              custodian: {
                name: "eleni k",
                user: {
                  firstName: "Eleni",
                  lastName: "Kara",
                  displayName: "Eleni K.",
                },
              },
            },
          ],
        }),
      }) as never
    );
    const user = await getSelfCustodyState({ qrId: "qr-1" });
    expect(user.state).toMatchObject({
      kind: "in-custody",
      holderName: "Eleni K.",
    });
  });

  it.each([
    ["not-linked", { asset: null }],
    ["archived", { asset: assetRow({ archivedAt: new Date() }) }],
    [
      "quantity-tracked",
      { asset: assetRow({ type: AssetType.QUANTITY_TRACKED }) },
    ],
    ["kit-member", { asset: assetRow({ assetKits: [{ id: "ak-1" }] }) }],
    [
      "kit-custody",
      {
        asset: assetRow({
          status: AssetStatus.IN_CUSTODY,
          custody: [
            {
              kitCustodyId: "kc-1",
              custodian: { name: "Maria P.", user: null },
            },
          ],
        }),
      },
    ],
    ["checked-out", { asset: assetRow({ status: AssetStatus.CHECKED_OUT }) }],
    ["unavailable", { asset: assetRow({ availableToBook: false }) }],
  ])("refers %s items to staff", async (reason, overrides) => {
    findQr.mockResolvedValue(qrRow(overrides) as never);
    const { state } = await getSelfCustodyState({ qrId: "qr-1" });
    expect(state).toMatchObject({ kind: "unsupported", reason });
  });

  it("still lets the holder return an item marked unavailable, such as one that broke", async () => {
    findQr.mockResolvedValue(
      qrRow({
        asset: assetRow({
          availableToBook: false,
          status: AssetStatus.IN_CUSTODY,
          custody: [
            { kitCustodyId: null, custodian: { name: "Maria P.", user: null } },
          ],
        }),
      }) as never
    );
    const { state } = await getSelfCustodyState({ qrId: "qr-1" });
    expect(state).toMatchObject({ kind: "in-custody", holderName: "Maria P." });
  });
});

describe("getSelfCustodyState for a kit's QR", () => {
  beforeEach(() => vi.clearAllMocks());

  it("offers an available kit as a whole, with its size and location", async () => {
    findQr.mockResolvedValue(qrRow({ asset: null, kit: kitRow() }) as never);
    const { state } = await getSelfCustodyState({ qrId: "qr-1" });
    expect(state).toEqual({
      kind: "available",
      item: {
        kind: "kit",
        id: "kit-1",
        title: "First aid kit",
        thumbnailImage: null,
        locationName: "Depot",
        itemCount: 2,
      },
    });
  });

  it("names the holder of a kit in custody", async () => {
    findQr.mockResolvedValue(
      qrRow({
        asset: null,
        kit: kitRow({
          status: KitStatus.IN_CUSTODY,
          custody: { custodian: { name: "Maria P.", user: null } },
        }),
      }) as never
    );
    const { state } = await getSelfCustodyState({ qrId: "qr-1" });
    expect(state).toMatchObject({
      kind: "in-custody",
      item: { kind: "kit", id: "kit-1" },
      holderName: "Maria P.",
    });
  });

  it.each([
    ["kit-checked-out", { status: KitStatus.CHECKED_OUT }],
    ["kit-empty", { assetKits: [] }],
    [
      "kit-item-out",
      {
        assetKits: [
          {
            asset: {
              type: AssetType.INDIVIDUAL,
              status: AssetStatus.IN_CUSTODY,
              availableToBook: true,
            },
          },
        ],
      },
    ],
    [
      "kit-unavailable",
      {
        assetKits: [
          {
            asset: {
              type: AssetType.INDIVIDUAL,
              status: AssetStatus.AVAILABLE,
              availableToBook: false,
            },
          },
        ],
      },
    ],
  ])("refers a %s kit to staff", async (reason, overrides) => {
    findQr.mockResolvedValue(
      qrRow({ asset: null, kit: kitRow(overrides) }) as never
    );
    const { state } = await getSelfCustodyState({ qrId: "qr-1" });
    expect(state).toMatchObject({ kind: "unsupported", reason });
  });

  it("does not let a stock item with units out elsewhere block its kit", async () => {
    findQr.mockResolvedValue(
      qrRow({
        asset: null,
        kit: kitRow({
          assetKits: [
            {
              asset: {
                type: AssetType.QUANTITY_TRACKED,
                status: AssetStatus.IN_CUSTODY,
                availableToBook: true,
              },
            },
          ],
        }),
      }) as never
    );
    const { state } = await getSelfCustodyState({ qrId: "qr-1" });
    expect(state.kind).toBe("available");
  });
});

describe("getScannedCodeState", () => {
  beforeEach(() => vi.clearAllMocks());

  it("finds a QR only among the workspace's own codes", async () => {
    vi.mocked(db.qr.findFirst).mockResolvedValue({
      asset: null,
      kit: kitRow(),
    } as never);
    const state = await getScannedCodeState({
      organizationId: ORG,
      code: "qr-1",
      codeType: "qr",
    });
    expect(db.qr.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({ where: { id: "qr-1", organizationId: ORG } })
    );
    expect(state).toMatchObject({ kind: "available", item: { kind: "kit" } });
  });

  it("finds a barcode by its value in the workspace", async () => {
    vi.mocked(db.barcode.findFirst).mockResolvedValue({
      asset: assetRow(),
      kit: null,
    } as never);
    const state = await getScannedCodeState({
      organizationId: ORG,
      code: "12345678",
      codeType: "barcode",
    });
    expect(db.barcode.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { value: "12345678", organizationId: ORG },
      })
    );
    expect(state).toMatchObject({ kind: "available", item: { kind: "asset" } });
  });

  it("finds an item by its sequential id in the workspace", async () => {
    vi.mocked(db.asset.findFirst).mockResolvedValue(assetRow() as never);
    const state = await getScannedCodeState({
      organizationId: ORG,
      code: "SAM-0012",
      codeType: "samId",
    });
    expect(db.asset.findFirst).toHaveBeenCalledWith(
      expect.objectContaining({
        where: { organizationId: ORG, sequentialId: "SAM-0012" },
      })
    );
    expect(state).toMatchObject({ item: { id: "asset-1" } });
  });

  it("refers a scanned item the offer does not cover to not-offered", async () => {
    vi.mocked(db.qr.findFirst).mockResolvedValue({
      asset: assetRow({ tags: [] }),
      kit: null,
    } as never);

    const state = await getScannedCodeState({
      organizationId: ORG,
      code: "qr-1",
      codeType: "qr",
      requiredOffer: { tagId: "tag-ss", locationIds: [] },
    });
    expect(state).toMatchObject({
      kind: "unsupported",
      reason: "not-offered",
      item: { kind: "asset", id: "asset-1" },
    });
  });

  it("accepts a scanned item the offer covers by tag or by location", async () => {
    const offer = { tagId: "tag-ss", locationIds: ["loc-depot"] };

    vi.mocked(db.qr.findFirst).mockResolvedValueOnce({
      asset: assetRow({ tags: [{ id: "tag-ss" }] }),
      kit: null,
    } as never);
    expect(
      await getScannedCodeState({
        organizationId: ORG,
        code: "qr-1",
        codeType: "qr",
        requiredOffer: offer,
      })
    ).toMatchObject({ kind: "available" });

    vi.mocked(db.qr.findFirst).mockResolvedValueOnce({
      asset: assetRow({
        tags: [],
        assetLocations: [
          { locationId: "loc-depot", location: { name: "Depot" } },
        ],
      }),
      kit: null,
    } as never);
    expect(
      await getScannedCodeState({
        organizationId: ORG,
        code: "qr-1",
        codeType: "qr",
        requiredOffer: offer,
      })
    ).toMatchObject({ kind: "available" });
  });

  it("refers a scanned kit the offer does not cover to not-offered", async () => {
    vi.mocked(db.qr.findFirst).mockResolvedValue({
      asset: null,
      kit: kitRow({
        locationId: "loc-other",
        assetKits: [
          {
            asset: {
              type: AssetType.INDIVIDUAL,
              status: AssetStatus.AVAILABLE,
              availableToBook: true,
              tags: [],
            },
          },
        ],
      }),
    } as never);

    await expect(
      getScannedCodeState({
        organizationId: ORG,
        code: "qr-kit",
        codeType: "qr",
        requiredOffer: { tagId: null, locationIds: ["loc-depot"] },
      })
    ).resolves.toMatchObject({
      kind: "unsupported",
      reason: "not-offered",
      item: { kind: "kit", id: "kit-1" },
    });
  });

  it("accepts a scanned kit stored at an offered location or with every item tagged", async () => {
    vi.mocked(db.qr.findFirst).mockResolvedValueOnce({
      asset: null,
      kit: kitRow({ locationId: "loc-depot" }),
    } as never);
    expect(
      await getScannedCodeState({
        organizationId: ORG,
        code: "qr-kit",
        codeType: "qr",
        requiredOffer: { tagId: "tag-ss", locationIds: ["loc-depot"] },
      })
    ).toMatchObject({ kind: "available" });

    const tagged = {
      type: AssetType.INDIVIDUAL,
      status: AssetStatus.AVAILABLE,
      availableToBook: true,
      tags: [{ id: "tag-ss" }],
    };
    vi.mocked(db.qr.findFirst).mockResolvedValueOnce({
      asset: null,
      kit: kitRow({
        locationId: "loc-other",
        assetKits: [{ asset: tagged }, { asset: tagged }],
      }),
    } as never);
    expect(
      await getScannedCodeState({
        organizationId: ORG,
        code: "qr-kit",
        codeType: "qr",
        requiredOffer: { tagId: "tag-ss", locationIds: [] },
      })
    ).toMatchObject({ kind: "available" });
  });

  it("does not filter public scans by an offer", async () => {
    vi.mocked(db.qr.findFirst).mockResolvedValue({
      asset: assetRow({ tags: [] }),
      kit: null,
    } as never);
    await expect(
      getScannedCodeState({
        organizationId: ORG,
        code: "qr-1",
        codeType: "qr",
      })
    ).resolves.toMatchObject({ kind: "available" });
  });

  it("answers null for a code nothing in the workspace carries", async () => {
    vi.mocked(db.qr.findFirst).mockResolvedValue(null);
    vi.mocked(db.barcode.findFirst).mockResolvedValue({
      asset: null,
      kit: null,
    } as never);
    expect(
      await getScannedCodeState({
        organizationId: ORG,
        code: "other-org-qr",
        codeType: "qr",
      })
    ).toBeNull();
    expect(
      await getScannedCodeState({
        organizationId: ORG,
        code: "ORPHAN",
        codeType: "barcode",
      })
    ).toBeNull();
  });
});

describe("selfTakeCustody", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tx.teamMember.findFirst.mockResolvedValue({
      id: "tm-1",
      name: "Maria P.",
      user: null,
    });
    tx.asset.updateMany.mockResolvedValue({ count: 1 });
    tx.asset.findFirst.mockResolvedValue({
      title: "Radio #12",
      status: AssetStatus.IN_CUSTODY,
    });
    tx.custody.create.mockResolvedValue({ id: "custody-1" });
    tx.vehicle.findMany.mockResolvedValue([]);
    tx.vehicleReading.create.mockResolvedValue({});
    tx.vehicle.update.mockResolvedValue({});
  });

  const take = () =>
    selfTakeCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      teamMemberId: "tm-1",
    });

  it("claims the item only while it is an available, active, individual asset of the workspace", async () => {
    await expect(take()).resolves.toEqual({
      assetTitle: "Radio #12",
      volunteerName: "Maria P.",
    });

    expect(assertNotKitMembers).toHaveBeenCalledWith(tx, ["asset-1"], ORG);
    expect(tx.asset.updateMany).toHaveBeenCalledWith({
      where: {
        id: "asset-1",
        organizationId: ORG,
        status: AssetStatus.AVAILABLE,
        archivedAt: null,
        availableToBook: true,
        type: AssetType.INDIVIDUAL,
      },
      data: { status: AssetStatus.IN_CUSTODY },
    });
    expect(assertNoKitDerivedCustody).toHaveBeenCalledWith(
      tx,
      ["asset-1"],
      ORG
    );
    expect(tx.custody.create).toHaveBeenCalledWith({
      data: {
        custodian: { connect: { id: "tm-1" } },
        asset: { connect: { id: "asset-1" } },
      },
      select: { id: true },
    });
  });

  it("records a self-service activity event and an unauthored note", async () => {
    await take();

    expect(recordEvent).toHaveBeenCalledWith(
      {
        organizationId: ORG,
        actorUserId: null,
        action: "CUSTODY_ASSIGNED",
        entityType: "ASSET",
        entityId: "asset-1",
        assetId: "asset-1",
        teamMemberId: "tm-1",
        meta: { via: "self-service" },
      },
      tx
    );
    expect(tx.note.create).toHaveBeenCalledWith({
      data: {
        content: "**Maria P.** took custody via self-service scan.",
        type: "UPDATE",
        asset: { connect: { id: "asset-1" } },
      },
    });
  });

  it("emails managers after the custody is taken", async () => {
    await take();
    expect(sendSelfCustodyAlert).toHaveBeenCalledWith({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      kind: "taken",
      assetId: "asset-1",
      assetTitle: "Radio #12",
      volunteerName: "Maria P.",
      volunteerTeamMemberId: "tm-1",
      source: "scan",
    });
  });

  it("from the list, claims only an item the offer covers, by tag or location", async () => {
    await selfTakeCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      teamMemberId: "tm-1",
      requiredOffer: { tagId: "tag-ss", locationIds: ["loc-depot"] },
      source: "list",
    });

    expect(tx.asset.updateMany).toHaveBeenCalledWith({
      where: {
        id: "asset-1",
        organizationId: ORG,
        status: AssetStatus.AVAILABLE,
        archivedAt: null,
        availableToBook: true,
        type: AssetType.INDIVIDUAL,
        AND: [
          {
            OR: [
              { tags: { some: { id: "tag-ss" } } },
              {
                assetLocations: {
                  some: { locationId: { in: ["loc-depot"] }, assetKitId: null },
                },
              },
            ],
          },
        ],
      },
      data: { status: AssetStatus.IN_CUSTODY },
    });
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "CUSTODY_ASSIGNED",
        meta: { via: "self-service", source: "list" },
      }),
      tx
    );
    expect(tx.note.create.mock.calls[0][0].data.content).toBe(
      "**Maria P.** took custody from the self-service list."
    );
    expect(sendSelfCustodyAlert).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "taken", source: "list" })
    );
  });

  it("refers an available item the offer does not cover to staff", async () => {
    tx.asset.updateMany.mockResolvedValue({ count: 0 });
    tx.asset.findFirst.mockResolvedValue({
      title: "Radio #12",
      status: AssetStatus.AVAILABLE,
    });
    await expect(
      selfTakeCustody({
        organizationId: ORG,
        workspaceName: "Hellenic Red Cross",
        assetId: "asset-1",
        teamMemberId: "tm-1",
        requiredOffer: { tagId: "tag-ss", locationIds: [] },
        source: "list",
      })
    ).rejects.toMatchObject({ status: 400 });
    expect(tx.custody.create).not.toHaveBeenCalled();
  });

  it("refuses when the item was taken a moment earlier", async () => {
    tx.asset.updateMany.mockResolvedValue({ count: 0 });
    await expect(take()).rejects.toMatchObject({
      status: 409,
      message: "Someone has just taken this item.",
    });
    expect(tx.custody.create).not.toHaveBeenCalled();
    expect(sendSelfCustodyAlert).not.toHaveBeenCalled();
  });

  it("refers a checked-out item to staff", async () => {
    tx.asset.updateMany.mockResolvedValue({ count: 0 });
    tx.asset.findFirst.mockResolvedValue({
      title: "Radio #12",
      status: AssetStatus.CHECKED_OUT,
    });
    await expect(take()).rejects.toMatchObject({ status: 400 });
  });

  it("refuses a team member from another workspace", async () => {
    tx.teamMember.findFirst.mockResolvedValue(null);
    await expect(take()).rejects.toMatchObject({ status: 400 });
    expect(tx.asset.updateMany).not.toHaveBeenCalled();
  });

  it("strips Markdoc tags from the name written into the note", async () => {
    tx.teamMember.findFirst.mockResolvedValue({
      id: "tm-1",
      name: 'Maria {% link to="x" %}',
      user: null,
    });
    await take();
    const content = tx.note.create.mock.calls[0][0].data.content as string;
    expect(content).not.toContain("{%");
  });

  it("records the signed-in actor when one is given", async () => {
    await selfTakeCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      teamMemberId: "tm-1",
      actorUserId: "user-1",
    });
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: "user-1" }),
      tx
    );
  });
});

describe("selfReturnCustody", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tx.asset.findFirst.mockResolvedValue({
      title: "Radio #12",
      type: AssetType.INDIVIDUAL,
      archivedAt: null,
    });
    tx.custody.findMany.mockResolvedValue([
      {
        kitCustodyId: null,
        teamMemberId: "tm-1",
        custodian: { name: "Maria P.", user: null },
      },
    ]);
    tx.custody.deleteMany.mockResolvedValue({ count: 1 });
    tx.vehicle.findMany.mockResolvedValue([]);
    tx.vehicleReading.create.mockResolvedValue({});
    tx.vehicle.update.mockResolvedValue({});
  });

  const giveBack = () =>
    selfReturnCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
    });

  it("releases operator custody and makes the item available again", async () => {
    await expect(giveBack()).resolves.toEqual({
      assetTitle: "Radio #12",
      volunteerName: "Maria P.",
    });
    expect(tx.custody.deleteMany).toHaveBeenCalledWith({
      where: {
        assetId: "asset-1",
        asset: { organizationId: ORG },
        kitCustodyId: null,
      },
    });
    expect(releaseAssetsToAvailableUnlessCheckedOut).toHaveBeenCalledWith(
      tx,
      ["asset-1"],
      ORG
    );
  });

  it("records a self-service activity event, a note and emails managers", async () => {
    await giveBack();
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "CUSTODY_RELEASED",
        actorUserId: null,
        teamMemberId: "tm-1",
        meta: { via: "self-service" },
      }),
      tx
    );
    expect(tx.note.create.mock.calls[0][0].data.content).toBe(
      "**Maria P.** returned the item via self-service scan."
    );
    // The holder gets the receipt, whoever pressed Return on the scan page
    expect(sendSelfCustodyAlert).toHaveBeenCalledWith(
      expect.objectContaining({
        kind: "returned",
        volunteerName: "Maria P.",
        volunteerTeamMemberId: "tm-1",
      })
    );
  });

  it("quotes the volunteer's note under the return note and sends it to managers", async () => {
    await selfReturnCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      note: "Battery is low",
    });
    expect(tx.note.create.mock.calls[0][0].data.content).toBe(
      "**Maria P.** returned the item via self-service scan.\n\n> Battery is low"
    );
    expect(sendSelfCustodyAlert).toHaveBeenCalledWith(
      expect.objectContaining({ kind: "returned", note: "Battery is low" })
    );
  });

  it("returns an item held by a registered user under their display name", async () => {
    tx.custody.findMany.mockResolvedValue([
      {
        kitCustodyId: null,
        teamMemberId: "tm-9",
        custodian: {
          name: "eleni k",
          user: {
            firstName: "Eleni",
            lastName: "Kara",
            displayName: "Eleni K.",
          },
        },
      },
    ]);
    await expect(giveBack()).resolves.toMatchObject({
      volunteerName: "Eleni K.",
    });
  });

  it("refuses custody held through a kit", async () => {
    tx.custody.findMany.mockResolvedValue([
      {
        kitCustodyId: "kc-1",
        teamMemberId: "tm-1",
        custodian: { name: "Maria P.", user: null },
      },
    ]);
    await expect(giveBack()).rejects.toMatchObject({ status: 400 });
    expect(tx.custody.deleteMany).not.toHaveBeenCalled();
  });

  it("refuses when nobody holds the item any more", async () => {
    tx.custody.findMany.mockResolvedValue([]);
    await expect(giveBack()).rejects.toMatchObject({ status: 409 });
  });

  it("refuses when someone returned it a moment earlier", async () => {
    tx.custody.deleteMany.mockResolvedValue({ count: 0 });
    await expect(giveBack()).rejects.toMatchObject({ status: 409 });
    expect(releaseAssetsToAvailableUnlessCheckedOut).not.toHaveBeenCalled();
  });

  it("refuses an item of another workspace", async () => {
    tx.asset.findFirst.mockResolvedValue(null);
    await expect(giveBack()).rejects.toMatchObject({ status: 404 });
  });

  const giveBackFromList = (holderTeamMemberId: string) =>
    selfReturnCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      holderTeamMemberId,
      source: "list",
    });

  it("from the list, releases only the volunteer's own custody", async () => {
    await expect(giveBackFromList("tm-1")).resolves.toEqual({
      assetTitle: "Radio #12",
      volunteerName: "Maria P.",
    });
    expect(tx.custody.deleteMany).toHaveBeenCalledWith({
      where: {
        assetId: "asset-1",
        asset: { organizationId: ORG },
        kitCustodyId: null,
        teamMemberId: "tm-1",
      },
    });
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        action: "CUSTODY_RELEASED",
        meta: { via: "self-service", source: "list" },
      }),
      tx
    );
    expect(tx.note.create.mock.calls[0][0].data.content).toBe(
      "**Maria P.** returned the item from the self-service list."
    );
  });

  it("from the list, refuses an item someone else holds", async () => {
    await expect(giveBackFromList("tm-2")).rejects.toMatchObject({
      status: 403,
      message: "You can only return items in your own custody.",
    });
    expect(tx.custody.deleteMany).not.toHaveBeenCalled();
    expect(sendSelfCustodyAlert).not.toHaveBeenCalled();
  });

  it("records the signed-in actor when one is given", async () => {
    await selfReturnCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      actorUserId: "user-1",
    });
    expect(recordEvent).toHaveBeenCalledWith(
      expect.objectContaining({ actorUserId: "user-1" }),
      tx
    );
  });
});

describe("self-service vehicle odometer readings", () => {
  const vehicleRows = [{ assetId: "asset-1", unit: "km" }];
  const lockedVehicle = [
    {
      id: "vehicle-1",
      assetId: "asset-1",
      currentOdometer: 100 as number | null,
      unit: "km",
    },
  ];

  beforeEach(() => {
    vi.clearAllMocks();
    tx.teamMember.findFirst.mockResolvedValue({
      id: "tm-1",
      name: "Maria P.",
      user: null,
    });
    tx.asset.updateMany.mockResolvedValue({ count: 1 });
    tx.asset.findFirst.mockResolvedValue({
      title: "Van #1",
      status: AssetStatus.IN_CUSTODY,
      type: AssetType.INDIVIDUAL,
      archivedAt: null,
    });
    tx.custody.create.mockResolvedValue({ id: "custody-1" });
    tx.custody.findMany.mockResolvedValue([
      {
        id: "custody-1",
        kitCustodyId: null,
        teamMemberId: "tm-1",
        custodian: { name: "Maria P.", user: null },
      },
    ]);
    tx.custody.deleteMany.mockResolvedValue({ count: 1 });
    tx.vehicle.findMany.mockResolvedValue(vehicleRows);
    tx.$queryRaw.mockResolvedValue(lockedVehicle);
    tx.vehicleReading.create.mockResolvedValue({ id: "reading-1" });
    tx.vehicle.update.mockResolvedValue({});
  });

  it("requires an odometer when taking a vehicle", async () => {
    await expect(
      selfTakeCustody({
        organizationId: ORG,
        workspaceName: "Hellenic Red Cross",
        assetId: "asset-1",
        teamMemberId: "tm-1",
      })
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_REQUIRED",
        assetId: "asset-1",
      },
    });

    expect(tx.vehicleReading.create).not.toHaveBeenCalled();
    expect(tx.vehicle.update).not.toHaveBeenCalled();
  });

  it("records the take reading linked to the custody row", async () => {
    await selfTakeCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      teamMemberId: "tm-1",
      odometer: "145",
    });

    expect(tx.vehicleReading.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        assetId: "asset-1",
        kind: "CHECKOUT",
        source: "SELF_CUSTODY",
        value: 145,
        unit: "km",
        custodyId: "custody-1",
        performedById: null,
      }),
    });
    expect(tx.vehicle.update).toHaveBeenCalledWith({
      where: { assetId: "asset-1" },
      data: { currentOdometer: 145 },
    });
  });

  it("uses the vehicle's unit (hours) and accepts the first reading when no baseline exists", async () => {
    tx.vehicle.findMany.mockResolvedValue([
      { assetId: "asset-1", unit: "hours" },
    ]);
    tx.$queryRaw.mockResolvedValue([
      {
        id: "vehicle-1",
        assetId: "asset-1",
        currentOdometer: null,
        unit: "hours",
      },
    ]);

    await selfTakeCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      teamMemberId: "tm-1",
      odometer: 0,
    });

    expect(tx.vehicleReading.create).toHaveBeenCalledWith({
      data: expect.objectContaining({ value: 0, unit: "hours" }),
    });
  });

  it("requires an odometer when returning a vehicle", async () => {
    await expect(
      selfReturnCustody({
        organizationId: ORG,
        workspaceName: "Hellenic Red Cross",
        assetId: "asset-1",
      })
    ).rejects.toMatchObject({
      status: 400,
      additionalData: {
        reason: "VEHICLE_ODOMETER_REQUIRED",
        assetId: "asset-1",
      },
    });

    expect(tx.custody.deleteMany).not.toHaveBeenCalled();
    expect(tx.vehicleReading.create).not.toHaveBeenCalled();
  });

  it("records the return reading linked to the released custody row", async () => {
    await selfReturnCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      odometer: "160",
      actorUserId: "user-1",
    });

    expect(tx.vehicleReading.create).toHaveBeenCalledWith({
      data: expect.objectContaining({
        assetId: "asset-1",
        kind: "CHECKIN",
        source: "SELF_CUSTODY",
        value: 160,
        unit: "km",
        custodyId: "custody-1",
        performedById: "user-1",
      }),
    });
    expect(tx.vehicle.update).toHaveBeenCalledWith({
      where: { assetId: "asset-1" },
      data: { currentOdometer: 160 },
    });
  });

  it("exempts kit-derived custody: the kit refusal wins with no odometer prompt", async () => {
    tx.custody.findMany.mockResolvedValue([
      {
        id: "custody-kit",
        kitCustodyId: "kc-1",
        teamMemberId: "tm-1",
        custodian: { name: "Maria P.", user: null },
      },
    ]);

    const error = (await selfReturnCustody({
      organizationId: ORG,
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
    }).catch((cause: unknown) => cause)) as Error & { status?: number };

    expect(error.message).not.toMatch(/odometer/i);
    expect(error.status).toBe(400);
    expect(tx.vehicle.findMany).not.toHaveBeenCalled();
    expect(tx.vehicleReading.create).not.toHaveBeenCalled();
    expect(tx.custody.deleteMany).not.toHaveBeenCalled();
  });
});
