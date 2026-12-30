// @vitest-environment node
/**
 * Public self-service custody page (`/qr/:qrId/self-custody`): the HTTP
 * wiring between a volunteer's phone and the self-custody services. The PIN,
 * lockout and unlock cookie run for real; the database-backed services are
 * stubbed and have their own tests.
 *
 * @see {@link file://./../../../../app/routes/qr+/_public+/$qrId_.self-custody.tsx}
 */
import { beforeEach, describe, expect, it, vi } from "vitest";

const {
  mockGetState,
  mockTake,
  mockReturn,
  mockTakeKit,
  mockReturnKit,
  mockSearch,
  mockFindOrCreate,
} = vi.hoisted(() => ({
  mockGetState: vi.fn(),
  mockTake: vi.fn(),
  mockReturn: vi.fn(),
  mockTakeKit: vi.fn(),
  mockReturnKit: vi.fn(),
  mockSearch: vi.fn(),
  mockFindOrCreate: vi.fn(),
}));

// why: state, take and return read and write the database; covered by custody.server.test.ts
vi.mock("~/modules/self-custody/custody.server", () => ({
  getSelfCustodyState: mockGetState,
  selfTakeCustody: mockTake,
  selfReturnCustody: mockReturn,
}));

// why: kit take and return write the database; covered by kit-custody.server.test.ts
vi.mock("~/modules/self-custody/kit-custody.server", () => ({
  selfTakeKitCustody: mockTakeKit,
  selfReturnKitCustody: mockReturnKit,
}));

// why: lookups read the database; the name schema stays real
vi.mock("~/modules/self-custody/volunteers.server", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/modules/self-custody/volunteers.server")
  >()),
  searchVolunteers: mockSearch,
  findOrCreateVolunteer: mockFindOrCreate,
}));

// why: importing the route pulls in `db.server`, whose initialization would
// otherwise open a real PostgreSQL connection.
vi.mock("~/database/db.server", () => ({ db: { $connect: vi.fn() } }));

const rcd = vi.hoisted(() => ({ available: true }));
// why: whether RCD sign-in is set up is deployment configuration.
vi.mock("~/modules/auth/rcd-return.server", async (importOriginal) => ({
  ...(await importOriginal<
    typeof import("~/modules/auth/rcd-return.server")
  >()),
  isRcdSignInAvailable: () => rcd.available,
}));

import { resetLockoutsForTests } from "~/modules/self-custody/lockout.server";
import { hashPin } from "~/modules/self-custody/pin.server";
import { action, loader } from "~/routes/qr+/_public+/$qrId_.self-custody";

const PIN = "4821";
let pinHash = "";

const organization = () => ({
  id: "org-1",
  name: "Hellenic Red Cross",
  selfCustodyEnabled: true,
  selfCustodyPinHash: pinHash,
  selfCustodyPinUpdatedAt: new Date("2026-10-01"),
});

const asset = {
  kind: "asset",
  id: "asset-1",
  title: "Radio #12",
  thumbnailImage: null,
  locationName: "Warehouse A",
  itemCount: null,
};

const kit = {
  kind: "kit",
  id: "kit-1",
  title: "First aid kit",
  thumbnailImage: null,
  locationName: "Depot",
  itemCount: 3,
};

const URL_ = "http://localhost/qr/qr-1/self-custody";
const args = (request: Request, context: Record<string, unknown> = {}) =>
  ({ request, params: { qrId: "qr-1" }, context }) as never;

/** A POST from the given client, optionally carrying a cookie. */
function post(
  fields: Record<string, string>,
  { cookie, ip = "203.0.113.7" }: { cookie?: string; ip?: string } = {}
) {
  const headers = new Headers({ "X-Forwarded-For": ip });
  if (cookie) headers.set("Cookie", cookie);
  return new Request(URL_, {
    method: "POST",
    headers,
    body: new URLSearchParams(fields),
  });
}

/** The status and body of a `data(...)` result, or of a Response. */
function read(result: unknown) {
  if (result instanceof Response) return { status: result.status, body: null };
  const r = result as { data: Record<string, any>; init?: { status?: number } };
  return { status: r.init?.status ?? 200, body: r.data };
}

/** Unlocks with the right PIN and returns the cookie a browser would send back. */
async function unlock() {
  const response = (await action(
    args(post({ intent: "unlock", pin: PIN }))
  )) as Response;
  const setCookie = response.headers.get("Set-Cookie") ?? "";
  return setCookie.split(";")[0];
}

beforeEach(async () => {
  vi.clearAllMocks();
  rcd.available = true;
  resetLockoutsForTests();
  pinHash ||= await hashPin(PIN);
  mockGetState.mockResolvedValue({
    organization: organization(),
    state: { kind: "available", item: asset },
  });
});

describe("GET /qr/:qrId/self-custody", () => {
  it("redirects to the not-logged-in page when self-service is off", async () => {
    mockGetState.mockResolvedValue({
      organization: { ...organization(), selfCustodyEnabled: false },
      state: { kind: "available", item: asset },
    });
    const response = (await loader(args(new Request(URL_)))) as Response;
    expect(response.status).toBe(302);
    expect(response.headers.get("Location")).toBe(
      "/qr/qr-1/not-logged-in?redirectTo=%2Fqr%2Fqr-1"
    );
  });

  it("hides who holds the item until the phone is unlocked", async () => {
    mockGetState.mockResolvedValue({
      organization: organization(),
      state: { kind: "in-custody", item: asset, holderName: "Maria P." },
    });

    const locked = read(await loader(args(new Request(URL_))));
    expect(locked.body?.unlocked).toBe(false);
    expect(JSON.stringify(locked.body)).not.toContain("Maria P.");

    const cookie = await unlock();
    const open = read(
      await loader(args(new Request(URL_, { headers: { Cookie: cookie } })))
    );
    expect(open.body?.unlocked).toBe(true);
    expect(open.body?.state).toMatchObject({ holderName: "Maria P." });
  });
});

describe("RCD sign-in on the PIN page", () => {
  const get = async (context?: Record<string, unknown>) =>
    read(await loader(args(new Request(URL_), context))).body;

  it("is offered to signed-out visitors and returns to the scan", async () => {
    expect((await get())?.rcdSignInPath).toBe(
      "/auth/rcd?redirectTo=%2Fqr%2Fqr-1&pin=1"
    );
  });

  it("is hidden when signed in or not set up", async () => {
    expect((await get({ isAuthenticated: true }))?.rcdSignInPath).toBeNull();
    rcd.available = false;
    expect((await get())?.rcdSignInPath).toBeNull();
  });
});

describe("POST /qr/:qrId/self-custody", () => {
  it("sets the unlock cookie on the right PIN", async () => {
    const response = (await action(
      args(post({ intent: "unlock", pin: PIN }))
    )) as Response;
    expect(response.status).toBe(302);
    expect(response.headers.get("Set-Cookie")).toContain(
      "__selfCustodyUnlock="
    );
  });

  it("answers 400 on a wrong PIN and 429 once locked out", async () => {
    for (let i = 0; i < 4; i++) {
      const wrong = read(
        await action(args(post({ intent: "unlock", pin: "0000" })))
      );
      expect(wrong.status).toBe(400);
      expect(wrong.body?.error?.message).toBe("Wrong PIN. Please try again.");
    }
    await action(args(post({ intent: "unlock", pin: "0000" })));

    const locked = read(
      await action(args(post({ intent: "unlock", pin: PIN })))
    );
    expect(locked.status).toBe(429);
    expect(locked.body?.error?.message).toMatch(/Too many wrong PINs/);
  });

  it("refuses take without a valid unlock cookie", async () => {
    const result = read(
      await action(args(post({ intent: "take", teamMemberId: "tm-1" })))
    );
    expect(result.status).toBe(401);
    expect(mockTake).not.toHaveBeenCalled();
  });

  it("refuses take when self-service was turned off mid-session", async () => {
    const cookie = await unlock();
    mockGetState.mockResolvedValue({
      organization: { ...organization(), selfCustodyEnabled: false },
      state: { kind: "available", item: asset },
    });
    const result = read(
      await action(
        args(post({ intent: "take", teamMemberId: "tm-1" }, { cookie }))
      )
    );
    expect(result.status).toBe(403);
    expect(result.body?.error?.message).toBe(
      "Self-service is turned off for this workspace."
    );
    expect(mockTake).not.toHaveBeenCalled();
  });

  it("searches volunteers of the scanned QR's workspace once unlocked", async () => {
    const cookie = await unlock();
    mockSearch.mockResolvedValue([{ id: "tm-1", name: "Maria P." }]);
    const result = read(
      await action(args(post({ intent: "search", q: "mar" }, { cookie })))
    );
    expect(mockSearch).toHaveBeenCalledWith({
      organizationId: "org-1",
      query: "mar",
    });
    expect(result.body?.volunteers).toEqual([{ id: "tm-1", name: "Maria P." }]);
  });

  it("takes the scanned item for the chosen volunteer", async () => {
    const cookie = await unlock();
    mockTake.mockResolvedValue({
      assetTitle: "Radio #12",
      volunteerName: "Maria P.",
    });
    const result = read(
      await action(
        args(
          post(
            { intent: "take", teamMemberId: "tm-1", assetId: "other" },
            { cookie }
          )
        )
      )
    );
    expect(mockTake).toHaveBeenCalledWith({
      organizationId: "org-1",
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
      teamMemberId: "tm-1",
    });
    expect(result.body?.done).toEqual({
      kind: "taken",
      assetTitle: "Radio #12",
      volunteerName: "Maria P.",
    });
  });

  it("take-new creates the volunteer then takes custody", async () => {
    const cookie = await unlock();
    mockFindOrCreate.mockResolvedValue({
      id: "tm-9",
      name: "Giorgos K.",
      created: true,
    });
    mockTake.mockResolvedValue({
      assetTitle: "Radio #12",
      volunteerName: "Giorgos K.",
    });
    await action(
      args(post({ intent: "take-new", name: "  Giorgos   K. " }, { cookie }))
    );
    expect(mockFindOrCreate).toHaveBeenCalledWith({
      organizationId: "org-1",
      name: "Giorgos K.",
    });
    expect(mockTake).toHaveBeenCalledWith(
      expect.objectContaining({ teamMemberId: "tm-9" })
    );
  });

  it("take-new passes a new volunteer's optional email through", async () => {
    const cookie = await unlock();
    mockFindOrCreate.mockResolvedValue({
      id: "tm-9",
      name: "Giorgos K.",
      created: true,
    });
    mockTake.mockResolvedValue({
      assetTitle: "Radio #12",
      volunteerName: "Giorgos K.",
    });
    await action(
      args(
        post(
          { intent: "take-new", name: "Giorgos K.", email: "g@example.com" },
          { cookie }
        )
      )
    );
    expect(mockFindOrCreate).toHaveBeenCalledWith({
      organizationId: "org-1",
      name: "Giorgos K.",
      email: "g@example.com",
    });
  });

  it("shows a name error for a 1-character name", async () => {
    const cookie = await unlock();
    const result = read(
      await action(args(post({ intent: "take-new", name: "G" }, { cookie })))
    );
    expect(result.status).toBe(400);
    expect(mockFindOrCreate).not.toHaveBeenCalled();
  });

  it("returns an item that is in custody", async () => {
    const cookie = await unlock();
    mockGetState.mockResolvedValue({
      organization: organization(),
      state: { kind: "in-custody", item: asset, holderName: "Maria P." },
    });
    mockReturn.mockResolvedValue({
      assetTitle: "Radio #12",
      volunteerName: "Maria P.",
    });
    const result = read(
      await action(args(post({ intent: "return" }, { cookie })))
    );
    expect(mockReturn).toHaveBeenCalledWith({
      organizationId: "org-1",
      workspaceName: "Hellenic Red Cross",
      assetId: "asset-1",
    });
    expect(result.body?.done).toMatchObject({ kind: "returned" });
  });

  it("takes a scanned kit as a whole, without needing an offer", async () => {
    const cookie = await unlock();
    mockGetState.mockResolvedValue({
      organization: organization(),
      state: { kind: "available", item: kit },
    });
    mockTakeKit.mockResolvedValue({
      assetTitle: "First aid kit",
      volunteerName: "Maria P.",
    });
    const result = read(
      await action(
        args(post({ intent: "take", teamMemberId: "tm-1" }, { cookie }))
      )
    );
    expect(mockTakeKit).toHaveBeenCalledWith({
      organizationId: "org-1",
      workspaceName: "Hellenic Red Cross",
      kitId: "kit-1",
      teamMemberId: "tm-1",
      source: "scan",
    });
    expect(mockTake).not.toHaveBeenCalled();
    expect(result.body?.done).toMatchObject({
      kind: "taken",
      assetTitle: "First aid kit",
    });
  });

  it("returns a scanned kit for whoever holds it", async () => {
    const cookie = await unlock();
    mockGetState.mockResolvedValue({
      organization: organization(),
      state: { kind: "in-custody", item: kit, holderName: "Maria P." },
    });
    mockReturnKit.mockResolvedValue({
      assetTitle: "First aid kit",
      volunteerName: "Maria P.",
    });
    const result = read(
      await action(args(post({ intent: "return" }, { cookie })))
    );
    expect(mockReturnKit).toHaveBeenCalledWith({
      organizationId: "org-1",
      workspaceName: "Hellenic Red Cross",
      kitId: "kit-1",
      source: "scan",
    });
    expect(result.body?.done).toMatchObject({ kind: "returned" });
  });

  it("refuses to take an item that is referred to staff", async () => {
    const cookie = await unlock();
    mockGetState.mockResolvedValue({
      organization: organization(),
      state: { kind: "unsupported", item: asset, reason: "checked-out" },
    });
    const result = read(
      await action(
        args(post({ intent: "take", teamMemberId: "tm-1" }, { cookie }))
      )
    );
    expect(result.status).toBe(400);
    expect(mockTake).not.toHaveBeenCalled();
  });
});
