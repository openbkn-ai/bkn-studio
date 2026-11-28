/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { extensionPermissionGranted } from "@/framework/extension/registry";

/**
 * Translates resource grants issued by bkn-safe into permission points declared by Studio modules.
 *
 * The two sides use different naming schemes: bkn-safe emits `<resource_type>:<operation>`
 * (such as `catalog:view_detail`), while Studio declares `<module>:<entity>:<action>`.
 * Comparing flattened `type:op` values directly with module permissions could never match.
 *
 * Modules the public Studio does not carry declare their own translation through
 * `StudioExtension.permissionRule`; a point none of them resolves is denied.
 */

/**
 * Model-manager resource operations use the bkn-safe catalog vocabulary rather than the
 * Studio module vocabulary. Both large and small model grants open the shared model list.
 */
const MODEL_RESOURCE_PERMISSIONS: Record<string, string[]> = {
  "model-resources:model:view": ["large_model:display", "small_model:display"],
  "model-resources:large-model:view": ["large_model:display"],
  "model-resources:small-model:view": ["small_model:display"],
  "model-resources:model:create": ["large_model:create", "small_model:create"],
  "model-resources:model:edit": ["large_model:modify", "small_model:modify"],
  "model-resources:model:delete": ["large_model:delete", "small_model:delete"],
  "model-resources:quota:view": ["large_model:display", "small_model:display"],
  "model-resources:quota:edit": ["large_model:modify", "small_model:modify"],
  "model-resources:statistics:view": ["large_model:display"],
};

/**
 * Under the compact grant contract, bkn-safe emits global wildcard `*:*` grants (equivalent
 * to super admin) and type-level `${type}:*` grants (all operations for that type). Both
 * wildcards must be considered when checking a `type:op`; otherwise, an account with
 * is_admin=false but a wildcard grant could miss navigation entries.
 */
function safeGrantsCover(safeGrants: Set<string>, type: string, operation: string): boolean {
  return (
    safeGrants.has(`${type}:${operation}`) || safeGrants.has(`${type}:*`) || safeGrants.has("*:*")
  );
}

/**
 * Flattens bkn-safe grant entries into a `type:op` set.
 *
 * This intentionally ignores `resource.id`: the set drives menus, routes, and button guards,
 * answering whether a user can view or modify any resource of this type rather than this exact
 * resource. Therefore, backend-aggregated `instance_operations` (operations granted only on
 * particular instances) must also be included for scope=type; otherwise, users granted access
 * to only a few objects would not see the entry point at all.
 *
 * The trade-off is permissive button visibility: a modify grant on any instance enables edit
 * buttons for every resource of that type, and the backend returns 403 when necessary. Exact
 * per-object visibility requires scoped authorization checks, as model-resources does with
 * getResourceOperations; this set cannot provide that precision.
 */
export function flattenSafeGrants(
  grants:
    | {
        instance_operations?: string[];
        operations?: string[];
        resource?: { id?: string; type?: string };
      }[]
    | undefined,
): Set<string> {
  const flat = new Set<string>();
  for (const entry of grants ?? []) {
    const type = entry.resource?.type;
    if (!type) {
      continue;
    }
    for (const operation of [...(entry.operations ?? []), ...(entry.instance_operations ?? [])]) {
      flat.add(`${type}:${operation}`);
    }
  }
  return flat;
}

/**
 * Knowledge-network creation is type-scoped in bkn-safe. Instance-scoped actions
 * deliberately stay out of this map and must use the backend-provided operations.
 */
const KNOWLEDGE_NETWORK_TYPE_PERMISSIONS: Record<string, string> = {
  "knowledge-network:create": "create",
  "knowledge-network:view": "view_detail",
};

/**
 * Checks whether a Studio permission point is granted by a given bkn-safe grant set.
 *
 * Evaluation order:
 *   1. Direct name match with a bkn-safe `type:op`, preserving existing behavior for every module.
 *   2. Model-resource translation rules.
 *   3. Extension translation rules.
 *
 * Permissions that cannot be resolved are denied (fail closed): under-grant rather than over-grant.
 */
export function isStudioPermissionGranted(
  studioPermission: string,
  safeGrants: Set<string>,
  _isAdmin: boolean,
): boolean {
  // Keep the public helper signature stable while permissions are being migrated away from
  // is_admin-based authorization. A resource wildcard is handled by fetchCurrentUser instead.
  void _isAdmin;
  const knowledgeNetworkOperation = KNOWLEDGE_NETWORK_TYPE_PERMISSIONS[studioPermission];
  if (knowledgeNetworkOperation) {
    return safeGrantsCover(safeGrants, "knowledge_network", knowledgeNetworkOperation);
  }

  // 1. Native bkn-safe permission points use exactly `<resource_type>:<operation>`.
  //    Honor compact type/global wildcards for those points as well as exact matches. Module
  //    permissions contain additional segments and continue through their explicit mappings, so
  //    intentionally blocked entries stay blocked.
  const nativeSegments = studioPermission.split(":");
  if (nativeSegments.length === 2) {
    return (
      safeGrants.has(studioPermission) ||
      safeGrantsCover(safeGrants, nativeSegments[0], nativeSegments[1])
    );
  }

  const modelResourceOperations = MODEL_RESOURCE_PERMISSIONS[studioPermission];
  if (modelResourceOperations) {
    return modelResourceOperations.some((operation) => {
      const [resourceType, resourceOperation] = operation.split(":");
      return safeGrantsCover(safeGrants, resourceType, resourceOperation);
    });
  }

  // 3. Points of modules this build does not carry are translated by their extension.
  return extensionPermissionGranted(studioPermission, (type, operation) =>
    safeGrantsCover(safeGrants, type, operation),
  );
}

/**
 * Derives the Studio permission points actually held by the current user from bkn-safe grants.
 *
 * knownPermissions contains every permission point declared by module manifests. Derive only
 * within this set to avoid producing permission strings that no module declares.
 */
export function deriveStudioPermissions(
  knownPermissions: readonly string[],
  safeGrants: Set<string>,
  isAdmin: boolean,
): string[] {
  return knownPermissions.filter((permission) =>
    isStudioPermissionGranted(permission, safeGrants, isAdmin),
  );
}
