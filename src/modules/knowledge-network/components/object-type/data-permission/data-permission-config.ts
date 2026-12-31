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
  PublishedPermissionModel,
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
          (object.dimensions === null || object.dimensions),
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
    // The backend encodes unset Go maps as null for base-only permissions.
    for (const object of parsed.objects) {
      object.dimensions ??= {};
    }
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

export function identityMatchesScope(identity: DimensionIdentity, scope: PermissionScope) {
  return scopeFor(identity) === (scope === "department_descendants" ? "direct_departments" : scope);
}

// Recommendations use existing mappings and unambiguous technical field names.
// Business codes such as factory_code need administrator-confirmed matching.
export type RowMatchField = { property: string; identity: DimensionIdentity };

export function rowMatchFields(
  mapping: Pick<ObjectMapping, "namespace" | "dimensions">,
  model: PublishedPermissionModel | undefined,
  scope: PermissionScope | "all",
  selectedProperty?: string,
) {
  if (!model || scope === "all") return { mapped: [], named: [] };

  const sso = mapping.namespace.source === "sso";
  const candidates: Array<[DimensionIdentity, string[]]> =
    scope === "current_user"
      ? sso
        ? [
            ["external_user_id", ["external_user_id", "external_account_id"]],
            ["user_id", ["platform_user_id", "unified_user_id"]],
          ]
        : [["user_id", ["user_id", "owner_id", "creator_id", "created_by_id"]]]
      : scope === "member_organizations"
        ? [["organization_id", ["organization_id", "org_id", "business_organization_id"]]]
        : sso
          ? [
              ["external_department_id", ["external_department_id", "external_dept_id"]],
              ["department_id", ["platform_department_id", "unified_department_id"]],
            ]
          : [
              ["department_id", ["department_id", "dept_id"]],
              ["department_code", ["department_code", "dept_code"]],
            ];
  const validProperty = (name: string) =>
    Boolean(
      model.properties[name]?.exact_filterable &&
      ["string", "integer"].includes(model.properties[name].type),
    );
  const existing = Object.values(mapping.dimensions).filter(
    (item) =>
      !item.relation_path &&
      identityMatchesScope(item.identity, scope) &&
      (sso ? item.identity !== "department_code" : !item.identity.startsWith("external_")) &&
      validProperty(item.property) &&
      model.properties[item.property].type === item.type &&
      (!selectedProperty || item.property === selectedProperty),
  );
  const labels: Partial<Record<DimensionIdentity, string[]>> = {
    user_id: ["用户ID", "负责人ID", "创建人ID", "平台用户ID", "统一用户ID"],
    external_user_id: ["外部用户ID", "外部账号ID", "源系统用户编号"],
    department_id: ["部门ID", "所属部门ID", "平台部门ID", "统一部门ID", "统一目录部门编号"],
    external_department_id: ["外部部门ID", "外部部门编号", "源系统部门编号"],
    department_code: ["部门编码", "所属部门编码"],
    organization_id: ["组织ID", "所属组织ID", "业务组织ID", "业务组织编号"],
  };
  const normalize = (value: string) => value.toLowerCase().replace(/[\s_-]/g, "");
  const named = candidates.flatMap(([identity, names]) =>
    Object.entries(model.properties)
      .filter(([name, property]) => {
        if (!validProperty(name) || (selectedProperty && name !== selectedProperty)) return false;
        if (names.includes(name)) return true;
        // A display name is only a suggestion. Generic SSO department IDs do not identify a namespace.
        const label = normalize(property.display_name ?? "");
        return (labels[identity] ?? []).some(
          (candidate) =>
            (!sso ||
              identity !== "department_id" ||
              candidate.startsWith("统一") ||
              candidate.startsWith("平台")) &&
            normalize(candidate) === label,
        );
      })
      .map(([property]) => ({ property, identity })),
  );
  return {
    mapped: existing.map(({ property, identity }) => ({ property, identity })),
    named,
  };
}

export function rowNamespace(object: ObjectMapping, selected?: ObjectMapping["namespace"]) {
  if (!selected || sameRowIdentityNamespace(object.namespace, selected)) return object.namespace;
  return (
    object.row_sources?.find((source) => sameRowIdentityNamespace(source, selected)) ?? selected
  );
}

export function sameRowIdentityNamespace(
  left: ObjectMapping["namespace"],
  right: ObjectMapping["namespace"],
) {
  return (
    left.source === right.source &&
    (left.source === "local" ||
      (left.provider_id === right.provider_id &&
        left.system_key === right.system_key &&
        left.organization === right.organization))
  );
}

export const grantSubjectTypes = ["user", "department", "role"] as const;

export function recommendRowMatch(
  mapping: ObjectMapping,
  model: PublishedPermissionModel | undefined,
  scope: PermissionScope | "all",
  selectedProperty?: string,
): RowMatchField | undefined {
  const { mapped, named } = rowMatchFields(mapping, model, scope, selectedProperty);
  if (mapped.length === 1) return mapped[0];
  return named.length === 1 ? named[0] : undefined;
}

// Suggest the shortest unambiguous path. The backend still validates its join keys and execution mode.
export function recommendRelationPath(
  relations: readonly { id: string; sourceId: string; targetId: string }[],
  start: string,
  target: string,
): DataPermissionRelationPath["edges"] | undefined {
  if (!start || !target || start === target) return undefined;
  type Path = DataPermissionRelationPath["edges"];
  const adjacency = new Map<string, Array<{ node: string; edge: Path[number] }>>();
  for (const { id, sourceId, targetId } of relations) {
    const forward = adjacency.get(sourceId) ?? [];
    forward.push({ node: targetId, edge: { relation_type_id: id, direction: "forward" } });
    adjacency.set(sourceId, forward);
    const reverse = adjacency.get(targetId) ?? [];
    reverse.push({ node: sourceId, edge: { relation_type_id: id, direction: "reverse" } });
    adjacency.set(targetId, reverse);
  }
  const seen = new Set([start]);
  let frontier = new Map<string, { path: Path; count: number }>([[start, { path: [], count: 1 }]]);
  for (let depth = 0; depth < 3; depth++) {
    const next = new Map<string, { path: Path; count: number }>();
    for (const [node, candidate] of frontier) {
      for (const { node: neighbor, edge } of adjacency.get(node) ?? []) {
        if (seen.has(neighbor)) continue;
        const existing = next.get(neighbor);
        if (existing) existing.count = 2;
        else next.set(neighbor, { path: [...candidate.path, edge], count: candidate.count });
      }
    }
    const match = next.get(target);
    if (match) return match.count === 1 ? match.path : undefined;
    for (const node of next.keys()) seen.add(node);
    frontier = next;
  }
  return undefined;
}

export type RowConditionGroup = NonNullable<
  NonNullable<PermissionTemplate["rows"]>["groups"]
>[number];
export function buildGroupedRowRule(
  mapping: ObjectMapping,
  groups: RowConditionGroup[],
  memberSubject: boolean,
): PermissionTemplate["rows"] {
  if (
    !groups.length ||
    groups.length > 32 ||
    groups.some((group) => !group.length || group.length > 8)
  )
    return undefined;
  for (const group of groups) {
    if (
      group.some(
        (condition) =>
          !mapping.dimensions[condition.dimension] ||
          !identityMatchesScope(mapping.dimensions[condition.dimension].identity, condition.scope),
      )
    )
      return undefined;
    const externalUser = group.some(
      (condition) => mapping.dimensions[condition.dimension].identity === "external_user_id",
    );
    if (
      externalUser &&
      (memberSubject || group.some((condition) => condition.scope !== "current_user"))
    )
      return undefined;
  }
  return { groups };
}

export type RowFieldConfirmation = {
  id: string;
  label?: string;
  dimension: ObjectMapping["dimensions"][string];
  namespace: ObjectMapping["namespace"];
};

// Keep unreferenced draft fields out of the shared object mapping.
export function withConditionFields(
  mapping: ObjectMapping,
  conditions: RowConditionGroup,
  confirmed: Record<string, RowFieldConfirmation>,
  activePath?: RowFieldConfirmation,
) {
  const fields = conditions.map(({ dimension }) => confirmed[dimension]);
  if (activePath) fields.push(activePath);
  const dimensions = { ...mapping.dimensions };
  let changed = false;
  for (const field of fields) {
    if (!field) continue;
    const existing = dimensions[field.id];
    if (!existing) {
      dimensions[field.id] = field.dimension;
      changed = true;
      continue;
    }
    const next = field.dimension;
    if (
      existing.identity !== next.identity ||
      existing.property !== next.property ||
      existing.type !== next.type ||
      existing.relation_path?.version !== next.relation_path?.version
    )
      return { mapping, conflict: true };
  }
  return { mapping: changed ? { ...mapping, dimensions } : mapping, conflict: false };
}

export function rowFieldsNeedingConfirmation(
  mapping: ObjectMapping,
  groups: RowConditionGroup[],
  saved: ObjectMapping | undefined,
  confirmed: Record<string, RowFieldConfirmation>,
  model?: PublishedPermissionModel,
) {
  const ids = new Set(groups.flat().map((condition) => condition.dimension));
  const pending: RowFieldConfirmation[] = [];
  for (const id of ids) {
    const dimension = mapping.dimensions[id];
    if (!dimension) continue;
    const previous = confirmed[id];
    // An existing shared mapping may have been configured for a different
    // purpose. Check unusual user ID fields before applying them to a new rule.
    const unrecognizedUserField =
      model &&
      !previous &&
      !dimension.relation_path &&
      dimension.identity === "user_id" &&
      !rowMatchFields(mapping, model, "current_user", dimension.property).named.some(
        (field) => field.identity === dimension.identity,
      );
    const original = previous?.dimension ?? saved?.dimensions[id];
    const namespace = previous?.namespace ?? saved?.namespace;
    if (
      unrecognizedUserField ||
      !namespace ||
      !original ||
      !sameRowIdentityNamespace(namespace, mapping.namespace) ||
      original.property !== dimension.property ||
      original.identity !== dimension.identity ||
      original.type !== dimension.type ||
      original.relation_path?.version !== dimension.relation_path?.version
    ) {
      pending.push({ id, dimension, namespace: mapping.namespace });
    }
  }
  return pending;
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
