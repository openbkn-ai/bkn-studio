/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { hasPermissions, type PermissionCheckMode } from "@/framework/permission/has-permissions";

export type HomeActionAccess = {
  path?: string;
  permissionMode?: PermissionCheckMode;
  permissions?: string | string[];
};

/** Entry paths every viewer may open. */
const NAVIGATION_ENTRY_PATHS = new Set(["/knowledge-network", "/knowledge-network/integration"]);

export function canAccessHomeAction(currentPermissions: string[], action: HomeActionAccess) {
  const navigationPath = action.path?.split("?", 1)[0];
  if (navigationPath && NAVIGATION_ENTRY_PATHS.has(navigationPath)) {
    return true;
  }

  if (!action.permissions) {
    return true;
  }

  return hasPermissions({
    currentPermissions,
    mode: action.permissionMode,
    requiredPermissions: action.permissions,
  });
}
