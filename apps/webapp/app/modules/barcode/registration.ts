/**
 * Barcode Registration Rights
 *
 * What someone may do with a scanned barcode that is not registered yet.
 *
 * @see {@link file://./../../routes/barcode+/$value_.link.tsx}
 */
import type { OrganizationRoles } from "@prisma/client";

import {
  PermissionAction,
  PermissionEntity,
} from "~/utils/permissions/permission.data";
import { userHasPermission } from "~/utils/permissions/permission.validator.client";

/** The two ways to register a barcode, judged separately. */
export type BarcodeRegistrationRights = {
  /** Add it to an item that exists */
  canAssign: boolean;
  /** Create an item that carries it */
  canCreate: boolean;
};

/**
 * Reads the rights from the permission matrix.
 *
 * @param role - The caller's role in the workspace; none grants nothing
 */
export function getBarcodeRegistrationRights(
  role: OrganizationRoles | undefined
): BarcodeRegistrationRights {
  const can = (action: PermissionAction) =>
    userHasPermission({
      roles: role ? [role] : [],
      entity: PermissionEntity.asset,
      action,
    });
  return {
    canAssign: can(PermissionAction.update),
    canCreate: can(PermissionAction.create),
  };
}

/** Whether there is any way for this person to register a barcode. */
export function canRegisterBarcodes({
  canAssign,
  canCreate,
}: BarcodeRegistrationRights): boolean {
  return canAssign || canCreate;
}
