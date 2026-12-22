/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { validateDataPermissionRelation } from "@/modules/knowledge-network/services/data-permission.service";
import type {
  DataPermissionRelationPath,
  DataPermissionConfiguration,
  DimensionIdentity,
  ObjectMapping,
  PermissionScope,
  PermissionTemplate,
  Selector,
  TemplateBinding,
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

export { releasesFor } from "@/modules/knowledge-network/services/data-permission.service";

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

export function unmatchedRowDimensions(mapping: ObjectMapping, rows: PermissionTemplate["rows"]) {
  if (!rows || rows.all_data) return [];
  return (rows.groups ?? []).flat().filter(({ dimension, scope }) => {
    const identity = mapping.dimensions[dimension]?.identity;
    if (!identity) return true;
    const expected = scope === "department_descendants" ? "direct_departments" : scope;
    return scopeFor(identity) !== expected;
  });
}

export function identityMatchesScope(identity: DimensionIdentity, scope: PermissionScope) {
  return scopeFor(identity) === (scope === "department_descendants" ? "direct_departments" : scope);
}

// Reuse a compatible mapping or add a new dimension without changing existing grants.
export function directRowRule(
  mapping: ObjectMapping,
  scope: PermissionScope,
  property: string,
  identity: DimensionIdentity,
  type: "string" | "integer",
) {
  const existing = Object.entries(mapping.dimensions).find(
    ([, dimension]) =>
      dimension.property === property &&
      dimension.identity === identity &&
      dimension.type === type &&
      (!dimension.execution_mode || dimension.execution_mode === "direct"),
  );
  const preferred =
    scope === "current_user"
      ? "owner"
      : scope === "member_organizations"
        ? "organization"
        : "department";
  let name = existing?.[0] ?? preferred;
  if (!existing && mapping.dimensions[name]) {
    let index = 2;
    while (mapping.dimensions[`${preferred}_${index}`]) index++;
    name = `${preferred}_${index}`;
  }
  return {
    mapping: existing
      ? mapping
      : {
          ...mapping,
          dimensions: { ...mapping.dimensions, [name]: { property, identity, type } },
        },
    rows: { groups: [[{ dimension: name, scope }]] },
  };
}

// Editing one object's grant must preserve the other objects on a shared binding.
export function replaceObjectBinding(
  bindings: TemplateBinding[],
  objectTypeRef: string,
  originalId: string | undefined,
  next?: TemplateBinding,
): TemplateBinding[] {
  const original = bindings.find((binding) => binding.id === originalId);
  const sameSelector = (left?: Selector, right?: Selector) =>
    left?.type === right?.type &&
    left?.id === right?.id &&
    Boolean(left?.descendants) === Boolean(right?.descendants);
  if (
    original &&
    next &&
    original.object_type_refs.includes(objectTypeRef) &&
    original.template_id === next.template_id &&
    sameSelector(original.subject, next.subject) &&
    sameSelector(original.limit, next.limit) &&
    original.namespace?.source === next.namespace?.source &&
    original.namespace?.provider_id === next.namespace?.provider_id &&
    original.namespace?.system_key === next.namespace?.system_key &&
    original.namespace?.organization === next.namespace?.organization
  ) {
    return bindings;
  }
  const remaining = bindings.flatMap((binding) => {
    if (binding.id !== originalId) return [binding];
    const refs = binding.object_type_refs.filter((ref) => ref !== objectTypeRef);
    return refs.length ? [{ ...binding, object_type_refs: refs }] : [];
  });
  return next ? [...remaining, next] : remaining;
}

export async function validatedRelationDimension(
  objectTypeRef: string,
  dimension: ObjectMapping["dimensions"][string],
  path: DataPermissionRelationPath,
): Promise<ObjectMapping["dimensions"][string]> {
  const { version } = await validateDataPermissionRelation({
    object_type_ref: objectTypeRef,
    property: dimension.property,
    type: dimension.type,
    path,
  });
  return { ...dimension, execution_mode: "relation_path", relation_path: { ...path, version } };
}
