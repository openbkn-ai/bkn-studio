/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  DataPermissionConfiguration,
  DimensionIdentity,
  ObjectMapping,
  PermissionRelease,
  PermissionScope,
  PermissionTemplate,
  PublishedDataPermissions,
} from "@/modules/knowledge-network/services/data-permission.service";

export function parseConfig(text: string): DataPermissionConfiguration | undefined {
  try {
    const parsed = JSON.parse(text) as DataPermissionConfiguration;
    if (
      !parsed ||
      !Array.isArray(parsed.objects) ||
      !Array.isArray(parsed.templates) ||
      !Array.isArray(parsed.bindings)
    )
      return undefined;
    if (
      !parsed.objects.every(
        (object) =>
          object &&
          typeof object.object_type_ref === "string" &&
          object.namespace &&
          object.dimensions &&
          object.property_categories,
      ) ||
      !parsed.templates.every((template) => template && typeof template.id === "string") ||
      !parsed.bindings.every(
        (binding) =>
          binding &&
          typeof binding.id === "string" &&
          Array.isArray(binding.object_type_refs) &&
          binding.subject,
      )
    )
      return undefined;
    return parsed;
  } catch {
    return undefined;
  }
}

function scopeFor(identity: DimensionIdentity): PermissionScope {
  if (identity === "user_id" || identity === "external_user_id") return "current_user";
  if (identity === "organization_id") return "member_organizations";
  return "direct_departments";
}

export function releasesFor(
  previous: PublishedDataPermissions,
  config: DataPermissionConfiguration,
): PermissionRelease[] {
  return previous.configuration.objects.flatMap((object) => {
    const next = config.objects.find((item) => item.object_type_ref === object.object_type_ref);
    const rows = object.row_managed && !next?.row_managed;
    const columns = object.column_managed && !next?.column_managed;
    return rows || columns ? [{ object_type_ref: object.object_type_ref, rows, columns }] : [];
  });
}

// A removed or unknown dimension must never silently broaden an AND group.
export function buildRowRule(
  mapping: ObjectMapping,
  dimensions: string[],
  allData: boolean,
  descendants: boolean,
): PermissionTemplate["rows"] {
  if (allData) return { all_data: true };
  if (!dimensions.length || dimensions.some((dimension) => !mapping.dimensions[dimension]))
    return undefined;
  return {
    groups: [
      dimensions.map((dimension) => {
        const scope = scopeFor(mapping.dimensions[dimension].identity);
        return {
          dimension,
          scope: descendants && scope === "direct_departments" ? "department_descendants" : scope,
        };
      }),
    ],
  };
}
