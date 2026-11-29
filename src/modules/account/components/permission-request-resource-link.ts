/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { PermissionRequestResourceCheck } from "@/modules/account/services/permission-request-resource.service";

/** A resource check that has not finished yet, besides the final answers. */
export type PermissionRequestResourceCheckState = PermissionRequestResourceCheck | "checking";

/**
 * The URL of a resource's detail page. Detail paths are relative to the app base; an extension
 * that returns one with a leading slash would otherwise yield `//host/...`, a protocol-relative
 * URL that leaves the app.
 */
export function resourceDetailUrl(baseUrl: string, path: string): string {
  return `${baseUrl}${path.replace(/^\/+/, "")}`;
}

/** What clicking a resource in a permission request does, given the check and the detail path. */
export type ResourceLinkAction =
  { kind: "open"; path: string } | { kind: "checking" } | { kind: "message"; key: string };

export function resourceLinkAction(
  result: PermissionRequestResourceCheckState,
  path: string | undefined,
): ResourceLinkAction {
  if (result === "checking") return { kind: "checking" };
  if (result === "exists") {
    // The resource is there, but this build has no page for it.
    return path
      ? { kind: "open", path }
      : { kind: "message", key: "account.permissionRequests.resourceDetailsUnavailable" };
  }
  if (result === "not_found")
    return { kind: "message", key: "account.permissionRequests.resourceDeletedNotice" };
  if (result === "forbidden")
    return { kind: "message", key: "account.permissionRequests.resourceDetailsForbidden" };
  if (result === "unsupported")
    return { kind: "message", key: "account.permissionRequests.resourceDetailsUnavailable" };
  return { kind: "message", key: "account.permissionRequests.resourceCheckFailed" };
}
