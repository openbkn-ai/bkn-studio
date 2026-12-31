/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  GrantAuthoritySource,
  GrantEffect,
  GrantRecord,
  ObjectGrant,
} from "@/modules/system-admin/types/authz";

export function isDelegatedSelfViewDeny(details: unknown): boolean {
  return (
    typeof details === "object" &&
    details !== null &&
    "reason" in details &&
    details.reason === "delegated_self_view_deny"
  );
}

/** The subject bkn-safe writes when the execution factory publishes something to everyone. */
export const PUBLIC_ACCESSOR_ID = "00000000-0000-0000-0000-000000000000";

/**
 * New records carry the authenticated user's ID in `createdBy`. Historical
 * records sometimes stored the authority kind there instead; synthetic system
 * actors are also not directory users. Only concrete user IDs should trigger a
 * user lookup.
 */
export function grantCreatorUserId(source: GrantRecord): string | undefined {
  const createdBy = source.createdBy?.trim();
  if (!createdBy || createdBy === source.authoritySource || createdBy.startsWith("system:")) {
    return undefined;
  }
  return createdBy;
}

/**
 * New object-scoped responses identify role subjects explicitly. The source
 * fallback keeps Studio safe during a rolling deployment against an older
 * bkn-safe: direct role permissions always carry the protected role source.
 */
export function isRoleGrantSubject(grant: ObjectGrant) {
  if (grant.accessorType) return grant.accessorType === "role";
  return (grant.grants ?? []).some(
    (source) => source.policySource === "role_permission" && !source.inherited,
  );
}

export type ObjectGrantSubjectType = "user" | "role";

/** Match one grouped grant without confusing equal user and role identifiers. */
export function objectGrantMatchesSubject(
  grant: ObjectGrant,
  accessorId: string | undefined,
  subjectType: ObjectGrantSubjectType | "department",
  includeDescendants = false,
) {
  if (!accessorId || grant.accessorId !== accessorId) return false;
  if (subjectType === "department") {
    return grant.accessorType === "department" && !!grant.includeDescendants === includeDescendants;
  }
  if (subjectType === "role") return isRoleGrantSubject(grant);
  return isUserDirectorySubject(grant) && grant.accessorId !== PUBLIC_ACCESSOR_ID;
}

/**
 * Sources replaced by one fine-grained object-grant write. Effective or inherited permissions and
 * independently authored source slices must never be copied into this editable draft.
 */
export function managedObjectGrantSources({
  authoritySource,
  createdBy,
  effect = "allow",
  grant,
}: {
  authoritySource: GrantAuthoritySource;
  createdBy: string | null | undefined;
  effect?: GrantEffect;
  grant: ObjectGrant | undefined;
}) {
  if (!createdBy) return [];
  return (grant?.grants ?? []).filter(
    (source) =>
      source.active &&
      !source.inherited &&
      source.effect === effect &&
      source.policySource === "professional_rule" &&
      source.authoritySource === authoritySource &&
      source.createdBy === createdBy,
  );
}

export function managedObjectGrantOperations(
  input: Parameters<typeof managedObjectGrantSources>[0],
) {
  return [...new Set(managedObjectGrantSources(input).map((source) => source.operation))];
}

/** Only real users may be resolved through the user-directory API. */
export function isUserDirectorySubject(grant: ObjectGrant) {
  return (
    grant.accessorType !== "department" &&
    grant.accessorType !== "public" &&
    grant.accessorId !== PUBLIC_ACCESSOR_ID &&
    !isRoleGrantSubject(grant)
  );
}

/**
 * Whether bkn-safe will refuse a non-administrator write against this target
 * regardless of source ownership.
 *
 * Source-scoped writes no longer erase every permission held by the grantee, so
 * an unrelated `authorize` source must not lock the caller's own ordinary
 * source. The public accessor remains target-wide protected because changing it
 * publishes or unpublishes the object for everyone.
 */
export function isDelegateProtectedGrant(grant: ObjectGrant) {
  return grant.accessorId === PUBLIC_ACCESSOR_ID;
}

/**
 * A delegated writer can manage only source records it created, including an
 * ordinary authorization it approved through the permission-request workflow.
 * Older records without a concrete creator are deliberately read-only for
 * delegates: their ownership cannot be reconstructed safely. Platform
 * authorization admins may manage every source through the administrator route.
 */
export function canManageGrantSource({
  allowDelegatedDeny = false,
  currentUserId,
  isPlatformAuthzAdmin,
  source,
}: {
  allowDelegatedDeny?: boolean;
  currentUserId: string | null | undefined;
  isPlatformAuthzAdmin: boolean;
  source: GrantRecord;
}) {
  if (source.policySource === "automatic_template") return false;
  const delegatedRule =
    source.authoritySource === "owner_delegate" &&
    source.policySource === "professional_rule" &&
    (source.effect === "allow" || (allowDelegatedDeny && source.effect === "deny"));
  const approvedAllow =
    source.authoritySource === "permission_request" &&
    source.effect === "allow" &&
    (source.policySource === "professional_rule" || source.policySource === "community_bundle");
  return (
    isPlatformAuthzAdmin ||
    (Boolean(currentUserId) &&
      source.createdBy === currentUserId &&
      (delegatedRule || approvedAllow) &&
      source.operation !== "authorize")
  );
}

/**
 * Whether erasing this row would strip the caller's own `authorize` with nothing in the UI to put
 * it back: the row is theirs, it carries `authorize`, and they hold no `admin-authz:grant`.
 *
 * Restoring `authorize` is a grant. Without that point the only other route is the object-level
 * `authorize` itself — and that dies with the row — so the caller lands outside the object and
 * needs a second administrator to let them back in. bkn-safe would take the write; the guard is
 * about what the caller can undo, which is why it holds for an administrator too.
 *
 * It deliberately does not cover `authorize` reached through a department grant: the same trap,
 * but membership is not resolved on these surfaces.
 */
export function isSelfAuthorizeLockout({
  currentUserId,
  grant,
  isAdminGrantor,
}: {
  currentUserId: string | null;
  grant: ObjectGrant;
  isAdminGrantor: boolean;
}) {
  return (
    !isAdminGrantor &&
    currentUserId !== null &&
    isUserDirectorySubject(grant) &&
    grant.accessorId === currentUserId &&
    grant.operations.includes("authorize")
  );
}
