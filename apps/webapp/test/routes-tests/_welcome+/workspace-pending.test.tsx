/**
 * Workspace pending page and the SSO pending page's admin handoff.
 *
 * An authenticated user with no workspace lands on `/workspace-pending`; the
 * page redirects once they gain a membership and gives global Shelf admins a
 * way to create the first workspace. Non-admin SSO users belong on the
 * SSO-specific pending page, and a global admin on that page is forwarded to
 * `/workspace-pending`.
 *
 * @see {@link file://./../../../app/routes/_welcome+/workspace-pending.tsx}
 * @see {@link file://./../../../app/routes/_welcome+/sso-pending-assignment.tsx}
 */
import { render, screen } from "@testing-library/react";
import { createRoutesStub } from "react-router";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { createLoaderArgs } from "@mocks/remix";

import { getUserOrganizations } from "~/modules/organization/service.server";
import { getUserByID } from "~/modules/user/service.server";
import { loader as ssoPendingLoader } from "~/routes/_welcome+/sso-pending-assignment";
import WorkspacePending, { loader } from "~/routes/_welcome+/workspace-pending";
import { isAdmin } from "~/utils/roles.server";

const USER_ID = "user-1";

// why: importing the routes pulls Prisma transitively; every query is behind
// the mocked services below.
vi.mock("~/database/db.server", () => ({ db: {} }));

// why: the user row supplies the SSO flag; each test sets it.
vi.mock("~/modules/user/service.server", () => ({ getUserByID: vi.fn() }));

// why: memberships decide whether the pending page renders or redirects.
vi.mock("~/modules/organization/service.server", () => ({
  getUserOrganizations: vi.fn(),
}));

// why: the global admin role decides whether the create-workspace link shows.
vi.mock("~/utils/roles.server", () => ({ isAdmin: vi.fn() }));

function workspaceLoaderArgs(isAuthenticated = true) {
  return createLoaderArgs({
    request: new Request("http://localhost/workspace-pending"),
    context: {
      isAuthenticated,
      getSession: () => ({ userId: USER_ID }),
    } as never,
  });
}

function ssoLoaderArgs() {
  return createLoaderArgs({
    request: new Request("http://localhost/sso-pending-assignment"),
    context: {
      getSession: () => ({ userId: USER_ID }),
    } as never,
  });
}

beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getUserByID).mockResolvedValue({ sso: false } as never);
  vi.mocked(getUserOrganizations).mockResolvedValue([] as never);
  vi.mocked(isAdmin).mockResolvedValue(false);
});

describe("workspace-pending loader", () => {
  it("redirects an anonymous visitor to /login", async () => {
    const result = (await loader(
      workspaceLoaderArgs(false)
    )) as unknown as Response;

    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe("/login");
    expect(getUserOrganizations).not.toHaveBeenCalled();
  });

  it("renders for a non-admin with no workspace", async () => {
    const result = await loader(workspaceLoaderArgs());

    expect(result).toMatchObject({ isAdmin: false });
  });

  it("renders for a global admin with no workspace", async () => {
    vi.mocked(isAdmin).mockResolvedValue(true);

    const result = await loader(workspaceLoaderArgs());

    expect(result).toMatchObject({ isAdmin: true });
  });

  it("redirects to / once the user has a membership", async () => {
    vi.mocked(getUserOrganizations).mockResolvedValue([
      { organization: { type: "TEAM" } },
    ] as never);

    const result = (await loader(workspaceLoaderArgs())) as Response;

    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe("/");
  });

  it("redirects a non-admin SSO user with no team workspace to /sso-pending-assignment", async () => {
    vi.mocked(getUserByID).mockResolvedValue({ sso: true } as never);
    vi.mocked(getUserOrganizations).mockResolvedValue([
      { organization: { type: "PERSONAL" } },
    ] as never);

    const result = (await loader(workspaceLoaderArgs())) as Response;

    expect(result.headers.get("Location")).toBe("/sso-pending-assignment");
  });
});

describe("workspace-pending page", () => {
  async function renderPage(isShelfAdmin: boolean) {
    const Stub = createRoutesStub([
      {
        path: "/workspace-pending",
        Component: WorkspacePending,
        loader: () => ({ error: null, isAdmin: isShelfAdmin }),
      },
    ]);
    render(<Stub initialEntries={["/workspace-pending"]} />);
    await screen.findByRole("heading", { name: "No workspace yet" });
  }

  it("shows a create-workspace link to a global admin", async () => {
    await renderPage(true);

    const link = screen.getByRole("link", { name: "Create workspace" });
    expect(link).toHaveAttribute("href", "/account-details/workspace/new");
  });

  it("does not show the create-workspace link to a non-admin", async () => {
    await renderPage(false);

    expect(
      screen.queryByRole("link", { name: "Create workspace" })
    ).not.toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Log out" })).toBeInTheDocument();
  });
});

describe("sso-pending-assignment loader", () => {
  it("forwards a global admin with no team workspace to /workspace-pending", async () => {
    vi.mocked(getUserByID).mockResolvedValue({ sso: true } as never);
    vi.mocked(getUserOrganizations).mockResolvedValue([] as never);
    vi.mocked(isAdmin).mockResolvedValue(true);

    const result = (await ssoPendingLoader(ssoLoaderArgs())) as Response;

    expect(result.status).toBe(302);
    expect(result.headers.get("Location")).toBe("/workspace-pending");
  });

  it("still renders for a non-admin SSO user with no team workspace", async () => {
    vi.mocked(getUserByID).mockResolvedValue({ sso: true } as never);
    vi.mocked(getUserOrganizations).mockResolvedValue([] as never);
    vi.mocked(isAdmin).mockResolvedValue(false);

    await expect(ssoPendingLoader(ssoLoaderArgs())).resolves.toBeNull();
  });
});
