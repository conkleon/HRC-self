// @vitest-environment node
import { OrganizationRoles } from "@prisma/client";
import { describe, expect, it, vi } from "vitest";

import {
  canRegisterBarcodes,
  getBarcodeRegistrationRights,
} from "./registration";

// why: the production server build replaces every `.client` module with an
// empty one, so loaders calling this helper must work without them.
vi.mock("~/utils/permissions/permission.validator.client", () => ({
  userHasPermission: undefined,
}));

describe("getBarcodeRegistrationRights on the server", () => {
  it("lets a manager assign and create", () => {
    expect(getBarcodeRegistrationRights(OrganizationRoles.ADMIN)).toEqual({
      canAssign: true,
      canCreate: true,
    });
  });

  it("gives a member and a visitor without a role nothing", () => {
    for (const role of [OrganizationRoles.BASE, undefined]) {
      expect(canRegisterBarcodes(getBarcodeRegistrationRights(role))).toBe(
        false
      );
    }
  });
});
