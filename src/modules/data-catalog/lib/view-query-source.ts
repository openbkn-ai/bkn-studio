/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  CatalogResource,
  DerivedViewSourceCategory,
  ResourceSchemaField,
} from "@/modules/data-catalog/types/data-catalog";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import type { FilterQueryPath } from "./filter-tree";
import { isLocalIndexReadable } from "./index-state";

type SourceBlockReason = "indexRequired" | "unknownFilter";

export const DERIVED_VIEW_SOURCE_CATEGORIES = [
  "table",
  "index",
  "dataset",
] as const satisfies readonly DerivedViewSourceCategory[];

export function isDerivedViewSourceCategory(
  category: unknown,
): category is DerivedViewSourceCategory {
  return DERIVED_VIEW_SOURCE_CATEGORIES.some((sourceCategory) => sourceCategory === category);
}

export function isUsableSource(resource: CatalogResource) {
  return (
    isDerivedViewSourceCategory(resource.category) &&
    resource.enabled !== false &&
    resource.status !== "stale" &&
    resource.lastDiscoverStatus !== "missing" &&
    hasCatalogResourceOperation(resource, "query_data")
  );
}

export function isQueryableTable(table: CatalogResource, catalogId: string) {
  return table.catalogId === catalogId && table.category === "table" && isUsableSource(table);
}

export function isQueryableViewSourceField(field: ResourceSchemaField) {
  return field.type.trim().toLowerCase() !== "other";
}

export function sqlResourceReference(id: string): string {
  return "{{" + id + "}}";
}

/** Fixed filters use the source resource's effective query channel. */
export function sourceFilterQueryPath(
  resource: Pick<CatalogResource, "category" | "localIndexStatus" | "localIndexName"> | null,
): FilterQueryPath {
  if (resource?.category === "index") return "local_index";
  if (resource?.category === "dataset") return "managed_local_index";
  return resource?.category === "table" &&
    isLocalIndexReadable(resource.localIndexStatus) &&
    resource.localIndexName
    ? "managed_local_index"
    : "source";
}

// Keep these in sync with Vega's condition operations and derivedFilterNeedsIndex.
const INDEX_OPERATIONS = new Set(["match", "match_phrase", "multi_match", "knn_vector"]);
const SOURCE_OPERATIONS = new Set([
  "==",
  "!=",
  ">",
  ">=",
  "<",
  "<=",
  "eq",
  "not_eq",
  "gt",
  "gte",
  "lt",
  "lte",
  "in",
  "not_in",
  "like",
  "not_like",
  "contain",
  "not_contain",
  "range",
  "out_range",
  "exist",
  "not_exist",
  "empty",
  "not_empty",
  "regex",
  "prefix",
  "not_prefix",
  "null",
  "not_null",
  "true",
  "false",
  "before",
  "current",
  "between",
]);

function conditionSourceBlockReason(raw: unknown): SourceBlockReason | null {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return "unknownFilter";
  const condition = raw as Record<string, unknown>;
  const operation = condition.operation;
  if (typeof operation !== "string") return "unknownFilter";
  if (INDEX_OPERATIONS.has(operation)) return "indexRequired";
  if (operation === "and" || operation === "or") {
    if (
      Object.keys(condition).some((key) => key !== "operation" && key !== "sub_conditions") ||
      !Array.isArray(condition.sub_conditions) ||
      !condition.sub_conditions.length
    )
      return "unknownFilter";
    for (const child of condition.sub_conditions) {
      const reason = conditionSourceBlockReason(child);
      if (reason) return reason;
    }
    return null;
  }
  if (
    !SOURCE_OPERATIONS.has(operation) ||
    Object.keys(condition).some(
      (key) => !["operation", "field", "value", "value_from"].includes(key),
    ) ||
    (operation !== "true" && operation !== "false" && typeof condition.field !== "string")
  )
    return "unknownFilter";
  return null;
}

/** Check operations only; the backend validates field types against the complete source schema. */
export function fixedFilterSourceBlockReason(raw: unknown): SourceBlockReason | null {
  return raw === null || raw === undefined ? null : conditionSourceBlockReason(raw);
}
