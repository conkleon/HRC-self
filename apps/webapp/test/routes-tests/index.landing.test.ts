/**
 * `/` sends a signed-in member to their role's landing page.
 *
 * @see {@link file://../../app/routes/_index.tsx}
 */
// @vitest-environment node
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLoaderArgs } from "@mocks/remix";

const state = vi.hoisted(() => ({
  roles: ["ADMIN"] as string[],
  fail: false,
  isAdmin: false,
  noVisibleOrganizations: false,
}));

// why: the membership read needs the session cookie and the database
vi.mock("~/modules/organization/context.server", () => ({
  getSelectedOrganization: vi.fn(async () => {
    if (state.fail) throw new Error("no organization yet");
    return {
      organizationId: state.noVisibleOrganizations ? "" : "org-1",
      userOrganizations: state.noVisibleOrganizations
        ? []
        : [{ organization: { id: "org-1" }, roles: state.roles }],
      noVisibleOrganizations: state.noVisibleOrganizations,
    };
  }),
}));

// why: the global Shelf admin flag reads the user's roles from the database
vi.mock("~/utils/roles.server", () => ({
  isAdmin: vi.fn(async () => state.isAdmin),
}));

const { loader } = await import("~/routes/_index");

const run = (isAuthenticated: boolean) =>
  loader(
    createLoaderArgs({
      request: new Request("http://localhost/"),
      context: {
        isAuthenticated,
        getSession: () => ({ userId: "u" }),
      } as never,
    })
  ) as unknown as Promise<Response>;

beforeEach(() => {
  state.roles = ["ADMIN"];
  state.fail = false;
  state.isAdmin = false;
  state.noVisibleOrganizations = false;
});

describe("/ landing", () => {
  it.each([["OWNER"], ["ADMIN"], ["BASE"]])(
    "%s lands on /my-equipment",
    async (role) => {
      state.roles = [role];
      expect((await run(true)).headers.get("Location")).toBe("/my-equipment");
    }
  );

  it.each([
    ["SELF_SERVICE", "/assets"],
    ["MANAGER", "/bookings"],
  ])("%s lands on %s", async (role, landing) => {
    state.roles = [role];
    expect((await run(true)).headers.get("Location")).toBe(landing);
  });

  it("uses the most privileged role when a membership holds several", async () => {
    state.roles = ["SELF_SERVICE", "BASE"];
    expect((await run(true)).headers.get("Location")).toBe("/assets");

    state.roles = ["SELF_SERVICE", "MANAGER"];
    expect((await run(true)).headers.get("Location")).toBe("/bookings");

    state.roles = ["BASE", "ADMIN"];
    expect((await run(true)).headers.get("Location")).toBe("/my-equipment");
  });

  it("sends a global admin with a non-/my-equipment org role to /my-equipment", async () => {
    state.roles = ["MANAGER"];
    state.isAdmin = true;
    expect((await run(true)).headers.get("Location")).toBe("/my-equipment");

    state.roles = ["SELF_SERVICE"];
    expect((await run(true)).headers.get("Location")).toBe("/my-equipment");
  });

  it("falls back to /assets when the membership cannot be read (onboarding)", async () => {
    state.fail = true;
    state.isAdmin = true;
    expect((await run(true)).headers.get("Location")).toBe("/assets");
  });

  it("does not apply the admin override to the no-visible-organizations sentinel", async () => {
    state.noVisibleOrganizations = true;
    state.isAdmin = true;
    expect((await run(true)).headers.get("Location")).toBe("/assets");
  });

  it("sends anonymous visitors to /login", async () => {
    expect((await run(false)).headers.get("Location")).toBe("/login");
  });
});
