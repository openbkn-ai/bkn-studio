/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { filterMockOperations } from "@/framework/runtime/mock-user";
import { http } from "@/framework/request/http";
import { throwIfStillReferenced } from "@/modules/knowledge-network/services/shared/definition-refusals";
import { withMockDefinitionDeclarations } from "@/modules/knowledge-network/services/shared/mock-declarations";
import {
  transformPrecisionSafeJSONRequest,
  transformPrecisionSafeJSONResponse,
} from "@/framework/request/precision-safe-json";
import { unwrapSingleEntryResponse, type SingleEntryResponse } from "@/framework/request/normalize";
import { ensureKnowledgeNetworkChildOperations } from "@/modules/knowledge-network/services/child-resource-operations.service";
import type {
  KnowledgeNetworkImportMode,
  KnowledgeNetworkObjectTypeMutationPayload,
  KnowledgeNetworkObjectTypeRecord,
  ObjectTypeDataProperty,
  ObjectTypeResourcePreview,
} from "@/modules/knowledge-network/types/knowledge-network";
import type {
  BackendDataProperty,
  BackendListResponse,
  BackendObjectType,
} from "@/modules/knowledge-network/services/mappers/backend-types";
import {
  buildBackendObjectTypePayload,
  mapMaskRuleFromBackend,
  mapMaskRuleToBackend,
  mapObjectType,
  mapObjectTypeDetail,
} from "@/modules/knowledge-network/services/mappers";
import {
  buildMockObjectTypeDetail,
  cloneDataProperties,
  mockConceptGroups,
  mockKnowledgeNetworkChildOperations,
  mockObjectTypes,
  mockRecentObjects,
  persistMockObjectTypeProperties,
  removeMockObjectTypeProperties,
  syncKnowledgeNetworkStatistics,
  syncMockConceptGroups,
} from "@/modules/knowledge-network/services/mock/state";
import {
  formatTimestamp,
  rethrowImportConflict,
  useMock,
  wait,
} from "@/modules/knowledge-network/services/shared/runtime";
import { listKnowledgeNetworkConceptGroups } from "@/modules/knowledge-network/services/concept-group.service";
import { resolveKnReadParams } from "@/modules/knowledge-network/services/shared/kn-version-context";
import { randomUUID } from "@/framework/compat/random-uuid";

function resolveObjectTypeMutationResultId(value: unknown, fallbackId?: string): string | null {
  if (typeof fallbackId === "string" && fallbackId.trim()) {
    return fallbackId.trim();
  }

  if (Array.isArray(value)) {
    const firstId =
      typeof value[0] === "object" && value[0] !== null && "id" in value[0]
        ? (value[0] as { id?: unknown }).id
        : undefined;

    return typeof firstId === "string" && firstId.trim() ? firstId.trim() : null;
  }

  if (typeof value === "object" && value !== null && "id" in value) {
    const id = (value as { id?: unknown }).id;
    return typeof id === "string" && id.trim() ? id.trim() : null;
  }

  return null;
}

function isBackendObjectTypeRecord(value: unknown): value is BackendObjectType {
  return typeof value === "object" && value !== null && "id" in value && "name" in value;
}

type BackendObjectTypeSampleDataResponse = {
  columns?: Array<{
    data_index?: string;
    title?: string;
  }>;
  entries?: Array<Record<string, unknown>>;
  name?: string;
  total_count?: number;
};

function normalizeSampleCellValue(value: unknown): string | number {
  if (value == null) {
    return "";
  }

  if (typeof value === "boolean") {
    return String(value);
  }

  if (typeof value === "number" || typeof value === "string") {
    return value;
  }

  try {
    const serialized = JSON.stringify(value);
    return serialized.length > 120 ? `${serialized.slice(0, 120)}...` : serialized;
  } catch {
    return "[object]";
  }
}

export function normalizeSampleRows(rows: Array<Record<string, unknown>> | undefined) {
  return (rows ?? []).map((row) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [key, normalizeSampleCellValue(value)]),
    ),
  );
}

async function resolveObjectTypeConceptGroups(
  networkId: string,
  conceptGroupIds: string[],
): Promise<Array<{ id: string; name: string }>> {
  const groups = await listKnowledgeNetworkConceptGroups(networkId);

  return groups
    .filter((group) => conceptGroupIds.includes(group.id))
    .map((group) => ({ id: group.id, name: group.name }));
}

export async function listKnowledgeNetworkObjectTypes(
  networkId: string,
  options: { allPages?: boolean; pageConcurrency?: number; skipErrorToast?: boolean } = {},
) {
  if (useMock) {
    return wait(
      (mockObjectTypes[networkId] ?? []).map((item) => ({
        ...item,
        operations: filterMockOperations(mockKnowledgeNetworkChildOperations),
      })),
    );
  }

  // Object types are reused as lookup data throughout the workspace. Returning only the first
  // server page makes valid types disappear from forms and detail views once a network has more
  // than 100 types. Callers may still opt into a bounded read explicitly.
  const allPages = options.allPages ?? true;
  const pageSize = 100;
  const entries: BackendObjectType[] = [];
  let offset = 0;
  let hasMore = true;
  const loadPage = (pageOffset: number) =>
    http.get<BackendListResponse<BackendObjectType>>(
      `/bkn-backend/v1/knowledge-networks/${networkId}/object-types`,
      {
        params: {
          direction: "desc",
          limit: pageSize,
          offset: pageOffset,
          sort: "update_time",
        },
        skipErrorToast: options.skipErrorToast,
      },
    );

  while (hasMore) {
    const response = await loadPage(offset);
    const pageEntries = response.data.entries;
    entries.push(...pageEntries);

    hasMore = Boolean(
      allPages && pageEntries.length === pageSize && entries.length < response.data.total_count,
    );
    if (!hasMore) {
      break;
    }
    const concurrency = Math.min(4, Math.max(1, Math.floor(options.pageConcurrency ?? 1)));
    if (offset === 0 && concurrency > 1) {
      const remainingOffsets = Array.from(
        { length: Math.ceil((response.data.total_count - entries.length) / pageSize) },
        (_, index) => (index + 1) * pageSize,
      );
      for (let index = 0; index < remainingOffsets.length; index += concurrency) {
        const batch = await Promise.all(
          remainingOffsets.slice(index, index + concurrency).map(loadPage),
        );
        batch.forEach((page) => entries.push(...page.data.entries));
      }
      break;
    }
    offset += pageEntries.length;
  }

  return entries.map(mapObjectType);
}

export type KnowledgeNetworkObjectTypePageQuery = {
  direction?: "asc" | "desc";
  /** Leaves out the object types of this kind: `event` lists the ones that are not event classes. */
  excludeKind?: "event";
  /** Keeps only the object types of this kind: `event` lists the event classes. */
  kind?: "event";
  limit: number;
  namePattern?: string;
  offset: number;
  sort?: "name" | "update_time";
  tag?: string;
};

export type KnowledgeNetworkObjectTypePage = {
  entries: KnowledgeNetworkObjectTypeRecord[];
  totalCount: number;
};

/** Reads one authorization-filtered server page for the object-type workspace. */
export async function listKnowledgeNetworkObjectTypePage(
  networkId: string,
  query: KnowledgeNetworkObjectTypePageQuery,
  options: { skipErrorToast?: boolean } = {},
): Promise<KnowledgeNetworkObjectTypePage> {
  if (useMock) {
    const keyword = query.namePattern?.trim().toLowerCase() ?? "";
    const filtered = (mockObjectTypes[networkId] ?? []).filter((item) => {
      const matchesKeyword =
        !keyword ||
        item.id.toLowerCase().includes(keyword) ||
        item.name.toLowerCase().includes(keyword);
      // The mock network has no event classes.
      return matchesKeyword && (!query.tag || item.tags.includes(query.tag)) && !query.kind;
    });
    const sorted = [...filtered].sort((left, right) => {
      const leftValue = query.sort === "name" ? left.name : left.updateTime;
      const rightValue = query.sort === "name" ? right.name : right.updateTime;
      const result = leftValue.localeCompare(rightValue, undefined, {
        numeric: true,
        sensitivity: "base",
      });
      return query.direction === "asc" ? result : -result;
    });
    return wait({
      entries: sorted.slice(query.offset, query.offset + query.limit).map((item) => ({
        ...item,
        operations: filterMockOperations(mockKnowledgeNetworkChildOperations),
      })),
      totalCount: sorted.length,
    });
  }

  const response = await http.get<BackendListResponse<BackendObjectType>>(
    `/bkn-backend/v1/knowledge-networks/${networkId}/object-types`,
    {
      params: {
        direction: query.direction ?? "desc",
        limit: query.limit,
        name_pattern: query.namePattern?.trim() || undefined,
        offset: query.offset,
        sort: query.sort ?? "update_time",
        tag: query.tag?.trim() || undefined,
        kind: query.kind,
        exclude_kind: query.excludeKind,
      },
      skipErrorToast: options.skipErrorToast,
    },
  );

  return {
    entries: response.data.entries.map(mapObjectType),
    totalCount: response.data.total_count,
  };
}

export async function getKnowledgeNetworkObjectType(
  networkId: string,
  objectTypeId: string,
  options: { skipErrorToast?: boolean } = {},
) {
  if (useMock) {
    const record = (mockObjectTypes[networkId] ?? []).find((item) => item.id === objectTypeId);
    return wait(
      record
        ? { ...record, operations: filterMockOperations(mockKnowledgeNetworkChildOperations) }
        : null,
    );
  }

  const response = await http.get<SingleEntryResponse<BackendObjectType>>(
    `/bkn-backend/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}`,
    { skipErrorToast: options.skipErrorToast },
  );

  const record = unwrapSingleEntryResponse(response.data);
  return record ? mapObjectType(record) : null;
}

export async function getKnowledgeNetworkObjectTypeDetail(
  networkId: string,
  objectTypeId: string,
  options: { skipErrorToast?: boolean; includeOperations?: boolean } = {},
) {
  if (useMock) {
    const detail = buildMockObjectTypeDetail(networkId, objectTypeId);
    return wait(
      detail
        ? { ...detail, operations: filterMockOperations(mockKnowledgeNetworkChildOperations) }
        : null,
    );
  }

  const response = await http.get<SingleEntryResponse<BackendObjectType>>(
    `/bkn-backend/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}`,
    { skipErrorToast: options.skipErrorToast },
  );

  const record = unwrapSingleEntryResponse(response.data);
  if (record && options.includeOperations === false) return mapObjectTypeDetail(record);
  return record
    ? ensureKnowledgeNetworkChildOperations(
        networkId,
        "object-types",
        mapObjectTypeDetail(record),
        options,
      )
    : null;
}

export async function getObjectTypeSampleData(
  networkId: string,
  objectTypeId: string,
): Promise<ObjectTypeResourcePreview | null> {
  if (useMock) {
    const detail = buildMockObjectTypeDetail(networkId, objectTypeId);
    if (!detail) {
      return wait(null);
    }

    const rows = detail.dataProperties.slice(0, 3).map((property, index) => ({
      [property.name]: `${property.displayName || property.name}-${index + 1}`,
    }));

    return wait({
      columns: detail.dataProperties.map((property) => ({
        dataIndex: property.name,
        title: property.displayName || property.name,
      })),
      name: detail.name,
      rowTotalCount: rows.length > 0 ? rows.length : 0,
      rows,
    });
  }

  const response = await http.get<BackendObjectTypeSampleDataResponse>(
    `/ontology-query/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}/sample-data`,
    {
      params: {
        ...(await resolveKnReadParams(networkId)),
        limit: 20,
        need_total: true,
        offset: 0,
      },
      skipErrorToast: true,
      transformResponse: transformPrecisionSafeJSONResponse,
    },
  );

  const rows = normalizeSampleRows(response.data.entries);

  return {
    columns: (response.data.columns ?? []).map((column) => ({
      dataIndex: column.data_index ?? "",
      title: column.title ?? column.data_index ?? "",
    })),
    name: response.data.name ?? objectTypeId,
    rowTotalCount: response.data.total_count,
    rows,
  };
}

/** One condition on a data property: `like` takes a SQL LIKE pattern. */
export type ObjectTypeInstanceCondition = {
  field: string;
  operation: "==" | "!=" | ">" | ">=" | "<" | "<=" | "like";
  /** A precise number parsed from user input (a BigNumber) is sent with its exact digits. */
  value: unknown;
};

/**
 * One condition, or several of which all must hold (a composite primary key, say) or any may
 * hold (a text search over several properties).
 */
export type ObjectTypeInstanceFilter =
  | ObjectTypeInstanceCondition
  | { operation: "and" | "or"; sub_conditions: ObjectTypeInstanceCondition[] };

/** The filter as ontology-query takes it: every compared value is a constant. */
function instanceConditionBody(filter: ObjectTypeInstanceFilter) {
  return "sub_conditions" in filter
    ? {
        operation: filter.operation,
        sub_conditions: filter.sub_conditions.map((leaf) => ({ ...leaf, value_from: "const" })),
      }
    : { ...filter, value_from: "const" };
}

/**
 * A page of an object type's instances, optionally those meeting a condition, and how many meet
 * it when the source can tell. Pass `cursor` back as given to read the next page; none means the
 * last page. Read as the caller, through the network's authorization.
 */
export async function queryObjectTypeInstances(
  networkId: string,
  objectTypeId: string,
  input: {
    condition?: ObjectTypeInstanceFilter;
    cursor?: string;
    limit: number;
    /** Skip counting the matches when only the rows are wanted. Defaults to counting. */
    needTotal?: boolean;
    signal?: AbortSignal;
  },
): Promise<{ rows: Array<Record<string, unknown>>; total?: number; nextCursor?: string }> {
  if (useMock) {
    const preview = await getObjectTypeSampleData(networkId, objectTypeId);
    const rows = (preview?.rows ?? []).slice(0, input.limit);
    return { rows, total: preview?.rows.length };
  }

  const response = await http.post<{
    cursor?: string;
    datas?: Array<Record<string, unknown>>;
    total_count?: number;
  }>(
    `/ontology-query/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}`,
    {
      ...(input.condition ? { condition: instanceConditionBody(input.condition) } : {}),
      ...(input.cursor ? { cursor: input.cursor } : {}),
      limit: input.limit,
      need_total: input.needTotal ?? true,
    },
    {
      // A custom request transform leaves the body a plain string, so name its type.
      headers: { "Content-Type": "application/json", "X-HTTP-Method-Override": "GET" },
      params: await resolveKnReadParams(networkId),
      signal: input.signal,
      skipErrorToast: true,
      transformRequest: transformPrecisionSafeJSONRequest,
      transformResponse: transformPrecisionSafeJSONResponse,
    },
  );
  return {
    rows: response.data.datas ?? [],
    total: response.data.total_count,
    nextCursor: response.data.cursor || undefined,
  };
}

/** Fetch one authorized object by its exact primary-key identity. */
export async function getObjectTypeInstanceData(
  networkId: string,
  objectTypeId: string,
  identity: Record<string, string | number | boolean>,
  properties: string[],
): Promise<Record<string, unknown> | null> {
  if (properties.length === 0) return null;
  if (useMock) return wait(null);

  const response = await http.post<{ datas?: Array<Record<string, unknown>> }>(
    `/ontology-query/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}/properties`,
    { _instance_identities: [identity], properties },
    {
      headers: { "X-HTTP-Method-Override": "GET" },
      params: await resolveKnReadParams(networkId),
      skipErrorToast: true,
      transformResponse: transformPrecisionSafeJSONResponse,
    },
  );
  return response.data.datas?.[0] ?? null;
}

export async function createKnowledgeNetworkObjectType(
  networkId: string,
  input: KnowledgeNetworkObjectTypeMutationPayload,
) {
  if (useMock) {
    const relatedGroups = (mockConceptGroups[networkId] ?? []).filter((group) =>
      input.conceptGroupIds.includes(group.id),
    );
    const objectTypeId = input.id?.trim() || randomUUID();
    const dataProperties = cloneDataProperties(input.dataProperties ?? []);
    const logicProperties = (input.logicProperties ?? []).map((item) => ({ ...item }));
    const nextItem: KnowledgeNetworkObjectTypeRecord = {
      id: objectTypeId,
      name: input.name,
      description: input.description,
      color: input.color,
      icon: input.icon,
      tags: input.tags,
      conceptGroupIds: input.conceptGroupIds,
      conceptGroupNames: relatedGroups.map((group) => group.name),
      ...withMockDefinitionDeclarations(undefined, input.definitionDeclarationEdit),
      hasIndex: false,
      updateTime: formatTimestamp(Date.now()),
      updaterName: "Local Admin",
    };

    mockObjectTypes[networkId] = [nextItem, ...(mockObjectTypes[networkId] ?? [])];
    persistMockObjectTypeProperties(
      networkId,
      objectTypeId,
      dataProperties,
      logicProperties,
      input.dataSource,
    );
    mockRecentObjects[networkId] = [
      {
        id: nextItem.id,
        name: nextItem.name,
        comment: nextItem.description,
        color: nextItem.color,
        icon: nextItem.icon,
        tags: nextItem.tags,
        updateTime: nextItem.updateTime,
        updaterName: nextItem.updaterName,
      },
      ...(mockRecentObjects[networkId] ?? []),
    ].slice(0, 5);
    syncMockConceptGroups(networkId);
    syncKnowledgeNetworkStatistics(networkId);
    await wait(undefined);
    return nextItem;
  }

  const conceptGroups = await resolveObjectTypeConceptGroups(networkId, input.conceptGroupIds);
  const payload = buildBackendObjectTypePayload(input, conceptGroups);

  const response = await http.post<SingleEntryResponse<BackendObjectType> | Array<{ id?: string }>>(
    `/bkn-backend/v1/knowledge-networks/${networkId}/object-types`,
    {
      entries: [payload],
    },
    // The form shows the refusal itself, next to the property a declaration refusal names.
    { skipErrorToast: true },
  );

  const record = unwrapSingleEntryResponse(response.data);
  if (isBackendObjectTypeRecord(record)) {
    return mapObjectType(record);
  }

  const createdId = resolveObjectTypeMutationResultId(response.data, input.id);
  return createdId ? getKnowledgeNetworkObjectType(networkId, createdId) : null;
}

function maskRulePath(networkId: string, objectTypeId: string, name: string) {
  return `/bkn-backend/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}/data_properties/${encodeURIComponent(name)}/mask-rule`;
}

export async function getObjectTypePropertyMask(
  networkId: string,
  objectTypeId: string,
  name: string,
) {
  if (useMock) {
    const property = buildMockObjectTypeDetail(networkId, objectTypeId)?.dataProperties.find(
      (item) => item.name === name,
    );
    if (!property) throw new Error("Property unavailable");
    return { type: property.type, maskRule: property.maskRule, revision: undefined };
  }
  const { data } = await http.get<{
    type: string;
    mask_rule: BackendDataProperty["mask_rule"] | null;
    revision?: string;
  }>(maskRulePath(networkId, objectTypeId, name), { skipErrorToast: true });
  return {
    type: data.type,
    maskRule: data.mask_rule ? mapMaskRuleFromBackend(data.mask_rule) : undefined,
    revision: data.revision,
  };
}

export async function updateObjectTypePropertyMask(
  networkId: string,
  objectTypeId: string,
  property: ObjectTypeDataProperty,
  target: { revision?: string },
) {
  if (useMock) {
    const detail = buildMockObjectTypeDetail(networkId, objectTypeId);
    if (!detail) throw new Error("Object type unavailable");
    const updated = detail.dataProperties.map((item) =>
      item.name === property.name ? { ...item, maskRule: property.maskRule } : item,
    );
    persistMockObjectTypeProperties(
      networkId,
      objectTypeId,
      updated,
      detail.logicProperties,
      detail.dataSource,
    );
    return;
  }

  await http.put(
    maskRulePath(networkId, objectTypeId, property.name),
    { type: property.type, mask_rule: mapMaskRuleToBackend(property.maskRule) ?? null },
    {
      skipErrorToast: true,
      headers: target.revision ? { "If-Match": `"${target.revision}"` } : undefined,
    },
  );
}

export async function updateKnowledgeNetworkObjectType(
  networkId: string,
  objectTypeId: string,
  input: KnowledgeNetworkObjectTypeMutationPayload,
) {
  if (useMock) {
    const relatedGroups = (mockConceptGroups[networkId] ?? []).filter((group) =>
      input.conceptGroupIds.includes(group.id),
    );
    const dataProperties = cloneDataProperties(input.dataProperties ?? []);
    const logicProperties = (input.logicProperties ?? []).map((item) => ({ ...item }));
    mockObjectTypes[networkId] = (mockObjectTypes[networkId] ?? []).map((item) =>
      item.id === objectTypeId
        ? {
            ...item,
            name: input.name,
            description: input.description,
            color: input.color,
            icon: input.icon,
            tags: input.tags,
            conceptGroupIds: input.conceptGroupIds,
            conceptGroupNames: relatedGroups.map((group) => group.name),
            ...withMockDefinitionDeclarations(item.declarations, input.definitionDeclarationEdit),
            updateTime: formatTimestamp(Date.now()),
            updaterName: "Local Admin",
          }
        : item,
    );
    persistMockObjectTypeProperties(
      networkId,
      objectTypeId,
      dataProperties,
      logicProperties,
      input.dataSource,
    );
    mockRecentObjects[networkId] = (mockRecentObjects[networkId] ?? []).map((item) =>
      item.id === objectTypeId
        ? {
            ...item,
            name: input.name,
            comment: input.description,
            color: input.color,
            icon: input.icon,
            tags: input.tags,
            updateTime: formatTimestamp(Date.now()),
            updaterName: "Local Admin",
          }
        : item,
    );
    syncMockConceptGroups(networkId);
    syncKnowledgeNetworkStatistics(networkId);
    await wait(undefined);
    return (mockObjectTypes[networkId] ?? []).find((item) => item.id === objectTypeId) ?? null;
  }

  const conceptGroups = await resolveObjectTypeConceptGroups(networkId, input.conceptGroupIds);
  const payload = buildBackendObjectTypePayload(input, conceptGroups, objectTypeId);

  const response = await http.put<SingleEntryResponse<BackendObjectType>>(
    `/bkn-backend/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}`,
    payload,
    { skipErrorToast: true },
  );

  const record = unwrapSingleEntryResponse(response.data);
  return isBackendObjectTypeRecord(record)
    ? mapObjectType(record)
    : getKnowledgeNetworkObjectType(networkId, objectTypeId);
}

export async function validateKnowledgeNetworkObjectType(
  networkId: string,
  input: KnowledgeNetworkObjectTypeMutationPayload,
  objectTypeId?: string,
) {
  if (useMock) {
    await wait(undefined);
    return;
  }

  const conceptGroups = await resolveObjectTypeConceptGroups(networkId, input.conceptGroupIds);
  const payload = buildBackendObjectTypePayload(input, conceptGroups, objectTypeId);
  await http.post(
    `/bkn-backend/v1/knowledge-networks/${networkId}/object-types/validation`,
    { entries: [payload] },
    { skipErrorToast: true },
  );
}

export async function deleteKnowledgeNetworkObjectType(networkId: string, objectTypeId: string) {
  if (useMock) {
    mockObjectTypes[networkId] = (mockObjectTypes[networkId] ?? []).filter(
      (item) => item.id !== objectTypeId,
    );
    removeMockObjectTypeProperties(networkId, objectTypeId);
    mockRecentObjects[networkId] = (mockRecentObjects[networkId] ?? []).filter(
      (item) => item.id !== objectTypeId,
    );
    syncMockConceptGroups(networkId);
    syncKnowledgeNetworkStatistics(networkId);
    await wait(undefined);
    return;
  }

  try {
    await http.delete(
      `/bkn-backend/v1/knowledge-networks/${networkId}/object-types/${objectTypeId}`,
      // The caller shows the refusal, with the definitions that still name this one.
      { skipErrorToast: true },
    );
  } catch (error) {
    throwIfStillReferenced(error, { id: objectTypeId, kind: "object_type" });
    throw error;
  }
}

export async function importKnowledgeNetworkObjectTypes(
  networkId: string,
  payload: Record<string, unknown>,
  importMode?: KnowledgeNetworkImportMode,
) {
  const entries = Array.isArray(payload.entries) ? payload.entries : [payload];

  if (useMock) {
    await wait(undefined);
    return;
  }

  try {
    await http.post(
      `/bkn-backend/v1/knowledge-networks/${networkId}/object-types`,
      { entries },
      {
        params: {
          import_mode: importMode,
          validate_dependency: false,
        },
      },
    );
  } catch (error) {
    rethrowImportConflict(error);
  }
}
