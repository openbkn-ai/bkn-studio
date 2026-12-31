/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { isAxiosError } from "axios";
import type { TFunction } from "i18next";
import {
  getDataPermissionModel,
  validateDataPermissionRelation,
  type DataPermissionRelationPath,
  type DimensionIdentity,
  type Namespace,
  type ObjectMapping,
  type PermissionScope,
  type PublishedPermissionModel,
} from "@/modules/knowledge-network/services/data-permission.service";
import type { NetworkSchema } from "@/modules/knowledge-network/services/network-schema.service";
import {
  identityMatchesScope,
  rowMatchFields,
  sameRowIdentityNamespace,
} from "./data-permission-config";

const MAX_PATHS = 96;
const MAX_OBJECTS = 24;
const MAX_VALIDATIONS = 12;
const REQUEST_CONCURRENCY = 4;

type RelatedPath = {
  /** Target first, for display. Edges run from the last object back to the target. */
  objectIds: string[];
  edges: DataPermissionRelationPath["edges"];
  targetProperty: string;
};

type RelationStep = {
  id: string;
  name: string;
  from: string;
  to: string;
  fromProperty: string;
  toProperty: string;
  fromLabel?: string;
  toLabel?: string;
};

type Recommendation = {
  objectIds: string[];
  dimension: ObjectMapping["dimensions"][string] & { relation_path: DataPermissionRelationPath };
  sourceLabel: string;
  steps: RelationStep[];
  reason: "savedPath" | "mappedField" | "matchingField";
};

export type RowRelationRecommendation = Recommendation;
export function viewerFieldText(
  t: TFunction,
  identity: DimensionIdentity,
  scope: PermissionScope | "all",
  namespace: Pick<Namespace, "source" | "system_key"> | undefined,
  compact = false,
) {
  const descendants = scope === "department_descendants";
  const field =
    identity === "department_code"
      ? descendants
        ? "descendantCodes"
        : "departmentCode"
      : identity === "department_id" || identity === "external_department_id"
        ? descendants
          ? "descendantIds"
          : "departmentId"
        : identity === "organization_id"
          ? "organizationId"
          : "userId";
  const label = t(
    compact
      ? `knowledgeNetwork.dataPermissionViewerFieldNames.${field}`
      : `knowledgeNetwork.dataPermissionViewerFields.${field}`,
  );
  if (namespace?.source !== "sso" || identity === "organization_id") return label;
  const source = identity.startsWith("external_")
    ? namespace.system_key || t("knowledgeNetwork.dataPermissionExternalDirectory")
    : t("knowledgeNetwork.dataPermissionPlatformDirectory");
  return t("knowledgeNetwork.dataPermissionViewerFieldSource", { label, source });
}

export function rowRuleEffect(
  t: TFunction,
  recipient: string,
  source: string,
  target: string,
  scopeLabel: string,
  field: string,
  scope: PermissionScope,
  steps: RowRelationRecommendation["steps"],
) {
  const isOwner = scope === "current_user" && /^(负责人\s*ID|owner[ _-]?id)$/i.test(field);
  const signing = steps.length === 1 && /^(.+)签订(.+)$/.exec(steps[0].name);
  if (signing && source?.includes(signing[1]) && target.includes(signing[2])) {
    if (isOwner)
      return t("knowledgeNetwork.dataPermissionSignedRecordEffect", {
        recipient,
        source: signing[1],
        target: signing[2],
      });
    if (scope === "direct_departments" && /^(所属)?部门\s*ID$/i.test(field)) {
      return t("knowledgeNetwork.dataPermissionSignedDepartmentEffect", {
        recipient,
        source: signing[1],
        target: signing[2],
      });
    }
  }
  if (isOwner) {
    return t("knowledgeNetwork.dataPermissionOwnerEffect", {
      recipient,
      source,
    });
  }
  return t("knowledgeNetwork.dataPermissionRecommendationEffect", {
    recipient,
    field: `${source} · ${field}`,
    scope: scopeLabel,
  });
}

export const matchOperatorText = (t: TFunction, scope: PermissionScope | "all") =>
  t(
    scope === "department_descendants" || scope === "member_organizations"
      ? "knowledgeNetwork.dataPermissionMatchIn"
      : "knowledgeNetwork.dataPermissionMatchEquals",
  );

export function rowRecommendationKey({ dimension }: RowRelationRecommendation) {
  const path = dimension.relation_path;
  return JSON.stringify([
    dimension.property,
    dimension.identity,
    path.start_object_type_id,
    path.start_property,
    path.strategy ?? "auto",
    path.edges,
    path.version,
  ]);
}

export type RowRelationRecommendations = {
  recommendations: Recommendation[];
  budgetReached: boolean;
  checkFailed: boolean;
  selectedCheck?: "valid" | "invalid" | "pending";
  emptyReason?: "noPath" | "noField" | "invalid";
};

// Edges follow the permission from the matching object to the queried object.
export function resolveSteps(
  relations: Map<string, NetworkSchema["relationTypes"][number]>,
  start: string,
  edges: DataPermissionRelationPath["edges"],
) {
  const steps: RelationStep[] = [];
  const visited = new Set([start]);
  let current = start;
  for (const edge of edges) {
    const relation = relations.get(edge.relation_type_id);
    if (!relation?.join) return;
    const forward = edge.direction === "forward";
    const from = forward ? relation.sourceId : relation.targetId;
    const to = forward ? relation.targetId : relation.sourceId;
    if (from !== current || visited.has(to)) return;
    steps.push({
      id: relation.id,
      name: relation.name || relation.id,
      from,
      to,
      fromProperty: forward ? relation.join.sourceProperty : relation.join.targetProperty,
      toProperty: forward ? relation.join.targetProperty : relation.join.sourceProperty,
    });
    visited.add(to);
    current = to;
  }
  return steps;
}

export function discoverRowRelationPaths(
  schema: NetworkSchema,
  targetId: string,
): { paths: RelatedPath[]; incomplete: boolean } {
  const visible = new Set(schema.objectTypes.map(({ id }) => id));
  if (!visible.has(targetId)) return { paths: [], incomplete: false };
  const incoming = new Map<
    string,
    Array<{
      objectId: string;
      edge: RelatedPath["edges"][number];
      targetProperty: string;
    }>
  >();
  for (const relation of schema.relationTypes) {
    if (!relation.join || !visible.has(relation.sourceId) || !visible.has(relation.targetId))
      continue;
    for (const [current, objectId, direction, targetProperty] of [
      [relation.targetId, relation.sourceId, "forward", relation.join.targetProperty],
      [relation.sourceId, relation.targetId, "reverse", relation.join.sourceProperty],
    ] as const) {
      const adjacent = incoming.get(current) ?? [];
      adjacent.push({
        objectId,
        edge: { relation_type_id: relation.id, direction },
        targetProperty,
      });
      incoming.set(current, adjacent);
    }
  }
  const paths: RelatedPath[] = [];
  let frontier: RelatedPath[] = [{ objectIds: [targetId], edges: [], targetProperty: "" }];
  for (let depth = 0; depth < 3; depth++) {
    const next: RelatedPath[] = [];
    for (const path of frontier) {
      for (const step of incoming.get(path.objectIds.at(-1)!) ?? []) {
        if (path.objectIds.includes(step.objectId)) continue;
        if (paths.length >= MAX_PATHS) return { paths, incomplete: true };
        const candidate = {
          objectIds: [...path.objectIds, step.objectId],
          edges: [step.edge, ...path.edges],
          targetProperty: path.targetProperty || step.targetProperty,
        };
        next.push(candidate);
        paths.push(candidate);
      }
    }
    frontier = next;
  }
  return { paths, incomplete: false };
}

async function readInBatches<T, R>(
  entries: readonly T[],
  read: (entry: T) => Promise<R>,
  signal: AbortSignal,
) {
  const results: PromiseSettledResult<R>[] = [];
  for (let index = 0; index < entries.length; index += REQUEST_CONCURRENCY) {
    signal.throwIfAborted();
    results.push(
      ...(await Promise.allSettled(entries.slice(index, index + REQUEST_CONCURRENCY).map(read))),
    );
  }
  signal.throwIfAborted();
  return results;
}

function filterableType(model: PublishedPermissionModel, property: string) {
  const field = model.properties[property];
  return field?.exact_filterable && (field.type === "string" || field.type === "integer")
    ? field.type
    : undefined;
}

export async function findRowRelationRecommendations({
  schema,
  networkId,
  target,
  mapping,
  savedObjects,
  scope,
  preferredIdentity,
  identities,
  selected,
  signal,
}: {
  schema: NetworkSchema;
  networkId: string;
  target: PublishedPermissionModel;
  mapping: ObjectMapping;
  savedObjects: ObjectMapping[];
  scope: PermissionScope;
  preferredIdentity: DimensionIdentity;
  identities: DimensionIdentity[];
  selected?: RowRelationRecommendation;
  signal: AbortSignal;
}): Promise<RowRelationRecommendations> {
  const targetId = target.object_type_ref.slice(networkId.length + 1);
  const saved = new Map(
    savedObjects
      .filter((object) => sameRowIdentityNamespace(object.namespace, mapping.namespace))
      .map((object) => [object.object_type_ref, object]),
  );
  const savedTarget = saved.get(target.object_type_ref);
  const { paths: discovered, incomplete: pathLimit } = discoverRowRelationPaths(schema, targetId);
  const names = new Map(schema.objectTypes.map((object) => [object.id, object.name]));
  const relations = new Map(schema.relationTypes.map((relation) => [relation.id, relation]));
  const byPath = new Map<string, RelatedPath>();
  const addPath = (path: RelatedPath) => {
    const key = JSON.stringify([path.objectIds, path.edges, path.targetProperty]);
    if (!byPath.has(key)) byPath.set(key, path);
  };
  // Keep already configured paths in the budget before filling it with newly discovered paths.
  for (const dimension of Object.values(savedTarget?.dimensions ?? {})) {
    const path = dimension.relation_path;
    if (!path?.edges.length || path.edges.length > 3 || !identities.includes(dimension.identity))
      continue;
    const steps = resolveSteps(relations, path.start_object_type_id, path.edges);
    const last = steps?.at(-1);
    if (!steps || last?.to !== targetId || last.toProperty !== dimension.property) continue;
    const ids = [path.start_object_type_id, ...steps.map(({ to }) => to)];
    if (ids.every((id) => names.has(id)))
      addPath({ objectIds: ids.reverse(), edges: path.edges, targetProperty: last.toProperty });
  }
  discovered.forEach(addPath);
  const paths = [...byPath.values()].slice(0, MAX_PATHS);
  const sourceIds = [...new Set(paths.map((path) => path.objectIds.at(-1)!))];
  const models = new Map<string, PublishedPermissionModel>();
  const modelReads = await readInBatches(
    sourceIds.slice(0, MAX_OBJECTS),
    (id) => getDataPermissionModel(`${networkId}/${id}`, signal, { skipErrorToast: true }),
    signal,
  );
  let budgetReached = pathLimit || byPath.size > MAX_PATHS || sourceIds.length > MAX_OBJECTS;
  let checkFailed = false;
  for (const result of modelReads) {
    if (result.status === "fulfilled") models.set(result.value.object_type_ref, result.value);
    else checkFailed = true;
  }

  const displayName = (objectId: string, property: string) => {
    const model = objectId === targetId ? target : models.get(`${networkId}/${objectId}`);
    return (
      model?.properties[property]?.display_name || model?.all_properties?.[property]?.display_name
    );
  };
  const candidates: Recommendation[] = [];
  for (const path of paths) {
    const startId = path.objectIds.at(-1)!;
    const steps = resolveSteps(relations, startId, path.edges);
    if (!steps) continue;
    const startRef = `${networkId}/${startId}`;
    const model = models.get(startRef);
    const targetType = filterableType(target, path.targetProperty);
    if (!model?.published || !targetType) continue;

    const add = (
      property: string,
      identity: DimensionIdentity,
      reason: Recommendation["reason"],
      stored?: DataPermissionRelationPath,
    ) => {
      const startType = filterableType(model, property);
      if (!startType || !identities.includes(identity) || !identityMatchesScope(identity, scope))
        return;
      candidates.push({
        objectIds: path.objectIds,
        steps: steps.map((step) => ({
          ...step,
          fromLabel: displayName(step.from, step.fromProperty),
          toLabel: displayName(step.to, step.toProperty),
        })),
        sourceLabel: model.properties[property].display_name || property,
        reason,
        dimension: {
          property: path.targetProperty,
          type: targetType,
          identity,
          execution_mode: "relation_path",
          relation_path: stored ?? {
            start_object_type_id: startId,
            start_property: property,
            start_type: startType,
            edges: path.edges,
          },
        },
      });
    };

    for (const entry of Object.values(savedTarget?.dimensions ?? {})) {
      const savedPath = entry.relation_path;
      if (
        savedPath?.start_object_type_id === startId &&
        entry.property === path.targetProperty &&
        savedPath.edges.length === path.edges.length &&
        savedPath.edges.every(
          (edge, index) =>
            edge.relation_type_id === path.edges[index].relation_type_id &&
            edge.direction === path.edges[index].direction,
        )
      )
        add(savedPath.start_property, entry.identity, "savedPath", savedPath);
    }
    const { mapped, named } = rowMatchFields(
      saved.get(startRef) ?? { namespace: mapping.namespace, dimensions: {} },
      model,
      scope,
    );
    mapped.forEach(({ property, identity }) => add(property, identity, "mappedField"));
    named.forEach(({ property, identity }) => add(property, identity, "matchingField"));
    // An ID on an explicitly named directory object is only a candidate.
    const directoryNames =
      scope === "member_organizations"
        ? /^(organi[sz]ations?|org|组织|业务组织|组织目录)$/i
        : scope === "current_user"
          ? /^(users?|employees?|用户|员工)$/i
          : /^(departments?|dept|部门|部门目录)$/i;
    if (directoryNames.test(startId) || directoryNames.test(names.get(startId) ?? "")) {
      add("id", preferredIdentity, "matchingField");
    }
  }
  const reasonOrder = { savedPath: 0, mappedField: 1, matchingField: 2 };
  candidates.sort(
    (left, right) =>
      reasonOrder[left.reason] - reasonOrder[right.reason] ||
      left.dimension.relation_path.edges.length - right.dimension.relation_path.edges.length ||
      Number(right.dimension.identity === preferredIdentity) -
        Number(left.dimension.identity === preferredIdentity),
  );
  // A retry must check the chosen version even if other candidates exhaust the budget.
  if (selected) candidates.unshift(selected);
  const keys = new Set<string>();
  const distinct = candidates.filter((candidate) => {
    const key = rowRecommendationKey(candidate);
    if (keys.has(key)) return false;
    keys.add(key);
    return true;
  });
  budgetReached ||= distinct.length > MAX_VALIDATIONS;
  const checked = await readInBatches(
    distinct.slice(0, MAX_VALIDATIONS),
    async (candidate) => {
      const dimension = candidate.dimension;
      const { version } = await validateDataPermissionRelation(
        {
          object_type_ref: target.object_type_ref,
          property: dimension.property,
          type: dimension.type,
          path: dimension.relation_path,
        },
        { signal, skipErrorToast: true },
      );
      return {
        ...candidate,
        dimension: { ...dimension, relation_path: { ...dimension.relation_path, version } },
      };
    },
    signal,
  );
  const recommendations = new Map<string, Recommendation>();
  let selectedCheck: RowRelationRecommendations["selectedCheck"];
  for (const [index, result] of checked.entries()) {
    const checkingSelected = selected && index === 0;
    if (result.status === "fulfilled") {
      if (checkingSelected) {
        if (
          result.value.dimension.relation_path.version !== selected.dimension.relation_path.version
        ) {
          selectedCheck = "invalid";
          continue;
        }
        selectedCheck = "valid";
      }
      const key = rowRecommendationKey(result.value);
      if (!recommendations.has(key)) recommendations.set(key, result.value);
    } else if (
      isAxiosError(result.reason) &&
      [400, 403, 404, 409, 422].includes(result.reason.response?.status ?? 0)
    ) {
      if (checkingSelected) selectedCheck = "invalid";
    } else {
      if (checkingSelected) selectedCheck = "pending";
      checkFailed = true;
    }
  }
  return {
    recommendations: [...recommendations.values()],
    budgetReached,
    checkFailed,
    selectedCheck,
    emptyReason: recommendations.size
      ? undefined
      : !paths.length
        ? "noPath"
        : !distinct.length
          ? "noField"
          : "invalid",
  };
}
