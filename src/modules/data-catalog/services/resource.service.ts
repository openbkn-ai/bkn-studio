/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { filterMockOperations } from "@/framework/runtime/mock-user";
import { findUnsupportedFilterableField } from "@/modules/data-catalog/lib/field-filterability";
import { http } from "@/framework/request/http";
import {
  throwMockRequestError,
  validateMockExpectedUpdateTime,
} from "@/framework/request/mock-error";
import {
  canonicalNumberLiteralJSON,
  parsePrecisionPreservingJSON,
  transformNumberLiteralJSONRequest,
  transformPrecisionSafeJSONRequest,
  transformPrecisionSafeJSONResponse,
} from "@/framework/request/precision-safe-json";
import BigNumber from "bignumber.js";
import {
  filterRequiresNonEmptyString,
  isNumericFilterType,
  isTemporalFilterType,
  parseFilterCondition,
  sqlLikePatternRegex,
} from "@/modules/data-catalog/lib/filter-tree";
import { temporalFilterValue } from "@/modules/data-catalog/lib/filter-temporal";
import i18n from "@/app/locales/i18n";
import { postCatalogDiscover } from "@/shared/catalog";
import { isLocalIndexReadable } from "@/modules/data-catalog/lib/index-state";
import { supportsIndexBuild } from "@/modules/data-catalog/lib/resource-index-access";
import { resourceCountForPagination } from "@/modules/data-catalog/lib/resource-count";
import { resourceQueryBlockReason } from "@/modules/data-catalog/lib/resource-query-availability";
import { analyzeSqlQuery } from "@/modules/data-catalog/lib/sql-query-context";
import {
  duplicateFieldNames,
  findDerivedOutputNameConflict,
  queryViewFieldDisplayName,
} from "@/modules/data-catalog/lib/view-field-names";
import { compositeSources } from "@/modules/data-catalog/lib/composite-view";
import {
  isDerivedViewSourceCategory,
  isUsableSource,
} from "@/modules/data-catalog/lib/view-query-source";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import { getApiResource } from "./api-resource.service";
import {
  emitMockChange,
  formatMockTimestamp,
  mockBuildTasks,
  mockBuildSchedules,
  mockResources,
  mockApiDefinitions,
  mockApiIndexes,
  mockDiscoverRecords,
  mockDiscoveringCatalogs,
  mockIndexConfigSnapshot,
  mockSlug,
  mockStartScan,
  mockQuerySourceRows,
  mockQuerySourceFulltext,
  withMockFilterability,
} from "@/modules/data-catalog/services/mock-db";
import type {
  CatalogResource,
  CatalogDiscoverRecord,
  CompositeSource,
  CompositeViewDefinition,
  CompositeViewDraftInput,
  CompositeViewInput,
  SqlViewPreview,
  DerivedViewInput,
  QueryViewDraftInput,
  QueryViewInput,
  QueryViewUpdateInput,
  DerivedViewUpdateInput,
  ResourceCategory,
  ResourceCreateInput,
  ResourceDiscoverStatus,
  ResourceFieldFeature,
  ResourceFeatureType,
  ResourceIndexConfig,
  ResourceListQuery,
  ResourcePreviewQuery,
  ResourcePreviewResult,
  ResourceSchemaField,
  ViewSourceResource,
  ResourceSourceMetadata,
  ResourceUpdateInput,
} from "@/modules/data-catalog/types/data-catalog";

type BackendFieldFeature = {
  config?: Record<string, unknown>;
  description?: string;
  display_name?: string;
  feature_type?: string;
  is_default?: boolean;
  is_native?: boolean;
  name?: string;
  ref_property?: string;
  type?: string;
};

type BackendSchemaField = {
  attributes?: Record<string, unknown> | null;
  description?: string;
  display_name?: string;
  features?: BackendFieldFeature[] | null;
  filterable?: boolean;
  name?: string;
  original_description?: string;
  original_name?: string;
  original_type?: string;
  type?: string;
};

export type BackendIndexConfig = {
  default_keyword_ignore_above?: number;
  incremental_fields?: string[];
  primary_key_fields?: string[];
  default_embedding_model?: string;
  default_fulltext_analyzer?: string;
};

function isResourceFeatureType(value: string | undefined): value is ResourceFeatureType {
  return value === "keyword" || value === "fulltext" || value === "vector";
}

function mapFeatureToBackend(
  feature: ResourceFieldFeature,
  propertyName: string,
): BackendFieldFeature {
  return {
    name: feature.name,
    display_name: feature.displayName,
    feature_type: feature.featureType,
    description: feature.description,
    ...(feature.refProperty && feature.refProperty !== propertyName
      ? { ref_property: feature.refProperty }
      : {}),
    is_default: feature.isDefault,
    is_native: feature.isNative,
    config: feature.config,
  };
}

function mapFeatureFromBackend(feature: BackendFieldFeature): ResourceFieldFeature | null {
  const featureType = feature.feature_type ?? feature.type;
  if (!isResourceFeatureType(featureType)) {
    return null;
  }

  return {
    name: feature.name,
    displayName: feature.display_name,
    featureType,
    description: feature.description,
    refProperty: feature.ref_property,
    isDefault: feature.is_default,
    isNative: feature.is_native,
    config: feature.config,
  };
}

export function mapIndexConfigToBackend(
  config?: ResourceIndexConfig,
): BackendIndexConfig | undefined {
  if (!config) {
    return undefined;
  }

  return {
    ...(config.defaultKeywordIgnoreAbove !== undefined
      ? { default_keyword_ignore_above: config.defaultKeywordIgnoreAbove }
      : {}),
    ...(config.incrementalFields !== undefined
      ? { incremental_fields: config.incrementalFields }
      : {}),
    ...(config.primaryKeyFields !== undefined
      ? { primary_key_fields: config.primaryKeyFields }
      : {}),
    default_fulltext_analyzer: config.defaultFulltextAnalyzer,
    default_embedding_model: config.defaultEmbeddingModel,
  };
}

function mapIndexConfigFromBackend(
  config?: BackendIndexConfig | null,
): ResourceIndexConfig | undefined {
  if (!config) {
    return undefined;
  }

  return {
    ...(config.default_keyword_ignore_above !== undefined
      ? { defaultKeywordIgnoreAbove: config.default_keyword_ignore_above }
      : {}),
    incrementalFields: config.incremental_fields,
    primaryKeyFields: config.primary_key_fields,
    defaultFulltextAnalyzer: config.default_fulltext_analyzer,
    defaultEmbeddingModel: config.default_embedding_model,
  };
}

function mapSchemaFieldToBackend(field: ResourceSchemaField): BackendSchemaField {
  const displayName = field.displayName?.trim() || field.name;
  const description = field.description?.trim() || "";

  return {
    description,
    display_name: displayName,
    name: field.name,
    original_name: field.name,
    type: field.type,
    filterable: field.filterable,
    features: field.features?.map((feature) => mapFeatureToBackend(feature, field.name)),
  };
}

export function mapSchemaFieldUpdateToBackend(
  field: ResourceSchemaField,
  category: ResourceCategory,
): BackendSchemaField {
  const displayName = field.displayName?.trim() || field.name;
  const description = field.description?.trim() || "";
  const base = field.raw
    ? { ...field.raw }
    : ({
        attributes: field.attributes,
        name: field.name,
        original_description: field.originalDescription ?? "",
        original_name: field.originalName ?? "",
        original_type: field.originalType ?? "",
        type: field.type,
      } satisfies BackendSchemaField);

  return {
    ...base,
    name: field.name,
    ...(category === "dataset" ? { original_name: field.name } : {}),
    filterable: field.filterable,
    description,
    display_name: displayName,
    features: field.features?.map((feature) => mapFeatureToBackend(feature, field.name)) ?? [],
  };
}

function mapSchemaField(field: BackendSchemaField): ResourceSchemaField {
  const name = field.name ?? field.original_name ?? field.display_name ?? "";
  const displayName = field.display_name?.trim();
  const description = field.description?.trim();
  const features = (field.features ?? [])
    .map(mapFeatureFromBackend)
    .filter((item): item is ResourceFieldFeature => item !== null);

  return {
    attributes: field.attributes,
    filterable: field.filterable,
    name,
    type: field.type ?? field.original_type ?? "string",
    displayName: displayName || undefined,
    description: description || undefined,
    features: features.length > 0 ? features : undefined,
    originalDescription: field.original_description,
    originalName: field.original_name,
    originalType: field.original_type,
    raw: { ...field },
  };
}

type BackendResourceSummary = {
  built_in?: boolean;
  catalog_id: string;
  category?: string;
  create_time?: number;
  creator?: { id?: string; name?: string };
  description?: string;
  enabled?: boolean;
  id: string;
  last_discover_status?: string;
  last_discover_time?: number;
  index_name?: string;
  local_status?: string;
  logical_type?: string;
  name: string;
  operations?: string[];
  schema?: string;
  source_identifier?: string;
  status?: string;
  status_message?: string;
  tags?: string[];
  update_time?: number;
  updater?: { id?: string; name?: string };
};

type BackendResourceDetailFields = {
  row_count_time?: number;
  column_count?: number;
  index_config?: BackendIndexConfig | null;
  row_count?: number | string;
  estimated_row_count?: number | string;
  schema_definition?: BackendSchemaField[] | null;
  logical_view_definition?:
    | ({
        source_resource_id?: string;
        query_format?: string;
        query?: unknown;
        filter_condition?: Record<string, unknown> | null;
      } & Partial<CompositeViewDefinition>)
    | null;
  source_resources?: ViewSourceResource[];
  source_metadata?: {
    columns?: Array<{ name: string; num_precision?: number; num_scale?: number }>;
    description?: string;
    foreign_keys?: unknown[];
    indices?: unknown[];
    name?: string;
    original_description?: string;
    original_name?: string;
    primary_keys?: string[];
    source_resource?: {
      category?: string;
      original_name?: string;
      table_type?: string;
    };
    table_type?: string;
  } | null;
};

type BackendResource = BackendResourceSummary & BackendResourceDetailFields;

function transformResourceDetailResponse(data: unknown): unknown {
  const response = transformPrecisionSafeJSONResponse(data);
  if (typeof data !== "string" || !response || typeof response !== "object") return response;

  const safeEntries = (response as { entries?: BackendResource[] }).entries;
  if (
    !safeEntries?.some(
      (entry) =>
        entry.logical_type === "composite" || entry.logical_view_definition?.filter_condition,
    )
  )
    return response;

  // Keep stored condition literals precise regardless of the editor's capabilities.
  // Numeric constants and string literals must remain distinct on a complete PUT.
  const preciseEntries = (parsePrecisionPreservingJSON(data) as { entries?: BackendResource[] })
    .entries;
  safeEntries.forEach((entry, index) => {
    const definition = preciseEntries?.[index]?.logical_view_definition;
    if (entry.logical_type === "composite" && definition) {
      entry.logical_view_definition = definition;
    } else if (definition?.filter_condition && entry.logical_view_definition) {
      entry.logical_view_definition.filter_condition = definition.filter_condition;
    }
  });
  return response;
}

type ListResponse<T> = {
  entries: T[];
  total_count: number;
};

const useMock = import.meta.env.VITE_USE_MOCK !== "false";
const RESOURCE_LIST_PAGE_SIZE = 500;

const wait = async <T>(value: T, delay = 180) =>
  new Promise<T>((resolve) => {
    window.setTimeout(() => resolve(value), delay);
  });

function formatTimestamp(value?: number) {
  if (!value) {
    return "-";
  }
  return formatMockTimestamp(value);
}

function normalizeCategory(value?: string, logicalType?: string): ResourceCategory {
  if (value === "api" || value === "logical_view" || value === "dataset" || value === "index") {
    return value;
  }
  if (logicalType) {
    return "logical_view";
  }
  return "table";
}

function normalizeDiscoverStatus(value?: string): ResourceDiscoverStatus | undefined {
  switch (value) {
    case "error":
    case "missing":
    case "new":
    case "restored":
    case "unchanged":
    case "updated":
      return value;
    default:
      return undefined;
  }
}

function normalizeResourceStatus(value?: string): CatalogResource["status"] {
  switch (value) {
    case "active":
    case "deprecated":
    case "stale":
      return value;
    default:
      return undefined;
  }
}

function normalizeLocalIndexStatus(value?: string): CatalogResource["localIndexStatus"] {
  switch (value) {
    case "available":
    case "readonly":
    case "stale":
    case "unavailable":
      return value;
    default:
      return "unavailable";
  }
}

function mapSourceMetadata(
  metadata?: BackendResourceDetailFields["source_metadata"],
): ResourceSourceMetadata | undefined {
  if (!metadata) {
    return undefined;
  }

  const source = metadata.source_resource;
  const sourceCategory = isDerivedViewSourceCategory(source?.category)
    ? source.category
    : undefined;

  return {
    ...(metadata.columns
      ? {
          columns: metadata.columns.map((column) => ({
            name: column.name,
            numPrecision: column.num_precision ?? 0,
            numScale: column.num_scale ?? 0,
          })),
        }
      : {}),
    sourceCategory,
    foreignKeyCount: metadata.foreign_keys?.length,
    indexCount: metadata.indices?.length,
    objectType:
      source?.table_type?.trim() || sourceCategory || metadata.table_type?.trim() || undefined,
    originalDescription:
      (metadata.description ?? metadata.original_description)?.trim() || undefined,
    originalName:
      source?.original_name?.trim() || metadata.name || metadata.original_name?.trim() || undefined,
    primaryKeys: metadata.primary_keys?.map((key) => key.trim()).filter(Boolean),
  };
}

export function mapResource(
  item: BackendResourceSummary & Partial<BackendResourceDetailFields>,
): CatalogResource {
  return {
    ...(item.built_in === undefined ? {} : { builtIn: item.built_in }),
    id: item.id,
    catalogId: item.catalog_id,
    name: item.name,
    operations: item.operations,
    tags: item.tags ?? [],
    category: normalizeCategory(item.category, item.logical_type),
    sourceIdentifier: item.source_identifier ?? "",
    description: item.description ?? "",
    enabled: item.enabled ?? true,
    schema: (item.schema_definition ?? []).map(mapSchemaField),
    indexConfig: mapIndexConfigFromBackend(item.index_config),
    lastDiscoverStatus: normalizeDiscoverStatus(item.last_discover_status),
    lastDiscoverTime: item.last_discover_time,
    rowCountTime: item.row_count_time,
    localIndexName: item.index_name?.trim() || undefined,
    localIndexStatus: normalizeLocalIndexStatus(item.local_status),
    logicalType:
      item.logical_type === "derived" ||
      item.logical_type === "composite" ||
      item.logical_type === "query"
        ? item.logical_type
        : undefined,
    logicalViewDefinition: mapLogicalViewDefinition(item),
    sourceResources: item.source_resources,
    sourceMetadata: mapSourceMetadata(item.source_metadata),
    // Scale fields and schema_definition are detail-only; list resources map them to null and an empty schema.
    columnCount: item.column_count ?? item.schema_definition?.length ?? null,
    rowCount: item.row_count ?? null,
    estimatedRowCount: item.estimated_row_count ?? null,
    schemaName: item.schema,
    status: normalizeResourceStatus(item.status),
    statusMessage: item.status_message?.trim() ? item.status_message : undefined,
    expectedUpdateTime: item.update_time ?? 0,
    createTime: item.create_time ? formatTimestamp(item.create_time) : undefined,
    creatorName: item.creator?.name ?? item.creator?.id,
    updateTime: formatTimestamp(item.update_time),
    updaterName: item.updater?.name ?? item.updater?.id,
  };
}

function mapLogicalViewDefinition(item: BackendResource): CatalogResource["logicalViewDefinition"] {
  const definition = item.logical_view_definition;
  if (item.logical_type === "composite") {
    if (
      definition?.id &&
      (("inputs" in definition &&
        Array.isArray(definition.inputs) &&
        (definition.type === "union" || definition.type === "union_all")) ||
        ("left" in definition &&
          definition.left &&
          definition.right &&
          Array.isArray(definition.on) &&
          (definition.type === "inner_join" || definition.type === "left_join")))
    )
      return { composite: definition as CompositeViewDefinition };
    return undefined;
  }
  if (item.logical_type === "query") {
    return definition?.query_format === "sql" && typeof definition.query === "string"
      ? { queryFormat: definition.query_format, query: definition.query }
      : undefined;
  }
  if (definition?.source_resource_id) {
    return {
      sourceResourceId: definition.source_resource_id,
      filterCondition: definition.filter_condition,
    };
  }
  return undefined;
}

function mapDerivedViewSchema(field: ResourceSchemaField): BackendSchemaField {
  return {
    name: field.name,
    original_name: field.originalName,
    type: field.type,
    filterable: field.filterable,
    display_name: field.displayName?.trim(),
    ...(field.features === undefined
      ? {}
      : {
          features: field.features.map((feature) =>
            mapFeatureToBackend(feature, field.originalName ?? field.name),
          ),
        }),
  };
}

function mapViewMetadata(
  input: Pick<DerivedViewInput, "catalogId" | "name" | "description" | "tags" | "enabled">,
) {
  return {
    catalog_id: input.catalogId,
    category: "logical_view",
    description: input.description,
    enabled: input.enabled,
    name: input.name,
    tags: input.tags,
  };
}

function mapDerivedViewDraft(input: DerivedViewInput) {
  return {
    ...mapViewMetadata(input),
    logical_type: "derived",
    logical_view_definition: {
      source_resource_id: input.sourceResourceId,
      ...(input.filterCondition == null ? {} : { filter_condition: input.filterCondition }),
    },
    schema_definition: input.schema.map(mapDerivedViewSchema),
  };
}

function mapQueryViewDraft(input: QueryViewDraftInput) {
  return {
    ...mapViewMetadata(input),
    logical_type: "query",
    logical_view_definition: { query_format: input.queryFormat, query: input.query },
  };
}

function mapCompositeViewDraft(input: CompositeViewDraftInput) {
  return {
    ...mapViewMetadata(input),
    logical_type: "composite",
    logical_view_definition: input.definition,
  };
}

function mapCombinedViewFields(schema: QueryViewInput["schema"]) {
  return schema.map((field) => {
    const displayName = queryViewFieldDisplayName(field);
    // An empty display name lets EE use the exact output alias.
    const usesSpacedAlias = displayName === field.name && displayName !== displayName.trim();
    return {
      name: field.name,
      type: field.type,
      display_name: usesSpacedAlias ? "" : displayName,
      description: field.description?.trim() || "",
      filterable: field.filterable,
      ...(field.features
        ? { features: field.features.map((feature) => mapFeatureToBackend(feature, field.name)) }
        : {}),
    };
  });
}

function mapQueryViewSave(input: QueryViewInput) {
  return { ...mapQueryViewDraft(input), schema_definition: mapCombinedViewFields(input.schema) };
}

function mapCompositeViewSave(input: CompositeViewInput) {
  return {
    ...mapCompositeViewDraft(input),
    schema_definition: mapCombinedViewFields(input.schema),
  };
}

function sqlViewNeedsService(): never {
  throwMockRequestError(
    501,
    "VegaBackend.LogicalView.SQLUnavailable",
    i18n.t("dataCatalog.viewEditor.sqlNeedsService"),
  );
}

function sqlQuerySourceIds(query: string) {
  return [...new Set(analyzeSqlQuery(query).references.map(({ resourceId }) => resourceId))];
}

function mockViewSourceIds(resource: CatalogResource) {
  const definition = resource.logicalViewDefinition;
  if (definition?.composite) {
    return [...new Set(compositeSources(definition.composite).map((input) => input.resource_id))];
  }
  if (definition?.sourceResourceId) return [definition.sourceResourceId];
  return definition?.query ? sqlQuerySourceIds(definition.query) : [];
}

function validateMockViewSourceCatalog(
  catalogId: string,
  sourceIds: string[],
  errorCode = "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
) {
  const pending = [...sourceIds];
  const visited = new Set<string>();
  while (pending.length) {
    const id = pending.pop()!;
    if (visited.has(id)) continue;
    visited.add(id);
    const source = mockResources.find((item) => item.id === id);
    if (!source) continue;
    if (source.catalogId !== catalogId) {
      throwMockRequestError(
        400,
        errorCode,
        i18n.t("dataCatalog.viewEditor.viewSourceCatalogMismatch"),
      );
    }
    if (source.category === "logical_view") pending.push(...mockViewSourceIds(source));
  }
}

function validateMockViewCatalogUpdate(view: CatalogResource, requestedCatalogId: string) {
  if (view.catalogId !== requestedCatalogId) {
    throwMockRequestError(
      400,
      "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
      i18n.t("dataCatalog.viewEditor.viewSourceCatalogMismatch"),
    );
  }
}

function validateMockDerivedOutputNames(input: DerivedViewInput, source: CatalogResource) {
  const name = findDerivedOutputNameConflict(input.schema, source.schema);
  if (name) {
    throwMockRequestError(
      400,
      "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
      i18n.t("dataCatalog.viewEditor.sourceFieldNameConflict", { name }),
    );
  }
}

export async function previewQueryView(
  input: QueryViewDraftInput,
  resourceId?: string,
): Promise<SqlViewPreview> {
  if (useMock) {
    const resource = mockResources.find(
      (item) => item.id === resourceId && item.logicalType === "query",
    );
    if (resource) validateMockViewCatalogUpdate(resource, input.catalogId);
    validateMockViewSourceCatalog(input.catalogId, sqlQuerySourceIds(input.query));
    if (!resource) sqlViewNeedsService();
    // The mock fixture provides fixed columns and sample data without SQL execution.
    const sampleQuery = { limit: 20, offset: 0 };
    const length = Math.min(sampleQuery.limit, resourceCountForPagination(resource.rowCount));
    const rows = Array.from({ length }, (_, index) =>
      Object.fromEntries(
        resource.schema.map((field) => [
          field.name,
          mockResourcePreviewCell(resource, field, index, {}, false),
        ]),
      ),
    );
    const schema = withMockFilterability(resource.schema.map(({ name, type }) => ({ name, type })));
    return wait({ schema, rows }, 260);
  }
  return previewLogicalView(mapQueryViewDraft(input), resourceId);
}

async function previewLogicalView(
  draft: ReturnType<
    typeof mapQueryViewDraft | typeof mapDerivedViewDraft | typeof mapCompositeViewDraft
  >,
  resourceId?: string,
): Promise<SqlViewPreview> {
  const { data } = await http.post<{
    schema_definition: BackendSchemaField[];
    entries: Record<string, unknown>[];
  }>(
    "/vega-backend/v1/resources/preview",
    { ...draft, ...(resourceId ? { id: resourceId } : {}) },
    {
      headers: { "Content-Type": "application/json" },
      skipErrorToast: true,
      transformRequest: transformPrecisionSafeJSONRequest,
      transformResponse: transformPrecisionSafeJSONResponse,
    },
  );
  return { schema: data.schema_definition.map(mapSchemaField), rows: data.entries ?? [] };
}

export async function previewCompositeView(input: CompositeViewDraftInput, resourceId?: string) {
  if (useMock) {
    if (resourceId) mockEditableCompositeView(resourceId, input.catalogId);
    const { rows, schema } = mockCompositePreview(input);
    return wait({ rows, schema });
  }
  return previewLogicalView(mapCompositeViewDraft(input), resourceId);
}

export async function previewDerivedView(input: DerivedViewInput, resourceId?: string) {
  if (useMock) {
    const source = mockResources.find((item) => item.id === input.sourceResourceId);
    if (
      !source ||
      !isUsableSource(projectMockResource(source)) ||
      source.catalogId !== input.catalogId
    ) {
      throwMockRequestError(
        400,
        "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
        i18n.t("dataCatalog.viewEditor.invalidSource"),
      );
    }
    validateMockDerivedOutputNames(input, source);
    const usesLocalIndex = mockUsesLocalIndex(source);
    const fulltextDemo = isMockFulltextDemo(
      resourceId,
      source,
      input.filterCondition,
      usesLocalIndex,
    );
    const rows = mockFilteredSourceRows(
      source,
      input.filterCondition,
      20,
      usesLocalIndex,
      fulltextDemo,
    );
    const schema = withMockFilterability(input.schema);
    const bindings = new Map(
      source.schema.map((field) => [field.originalName || field.name, field.name]),
    );
    return wait({
      schema,
      rows: rows.map((row) =>
        Object.fromEntries(
          schema.map((field) => [
            field.name,
            row[bindings.get(field.originalName || field.name) ?? ""] ?? null,
          ]),
        ),
      ),
    });
  }
  return previewLogicalView(mapDerivedViewDraft(input), resourceId);
}

function mockResponseFilterCondition(condition?: Record<string, unknown> | null) {
  if (condition == null) return condition;
  return parsePrecisionPreservingJSON(transformPrecisionSafeJSONRequest(condition)) as Record<
    string,
    unknown
  >;
}

function filterResources(items: CatalogResource[], query: ResourceListQuery) {
  const keyword = (query.keyword ?? "").trim().toLowerCase();

  return items.filter((item) => {
    const matchesKeyword =
      keyword.length === 0 ||
      item.name.toLowerCase().includes(keyword) ||
      item.sourceIdentifier.toLowerCase().includes(keyword);
    const matchesCatalog = !query.catalogId || item.catalogId === query.catalogId;
    const matchesCategory = !query.category || item.category === query.category;
    const matchesStatus = !query.status || item.status === query.status;
    const matchesEnabled =
      query.enabled === undefined || (item.enabled !== false) === query.enabled;
    const matchesDiscoverStatus =
      !query.lastDiscoverStatus || item.lastDiscoverStatus === query.lastDiscoverStatus;
    const matchesSchema = !query.schema || item.schemaName === query.schema;

    return (
      matchesKeyword &&
      matchesCatalog &&
      matchesCategory &&
      matchesStatus &&
      matchesEnabled &&
      matchesDiscoverStatus &&
      matchesSchema
    );
  });
}

function sortResources(items: CatalogResource[], query: ResourceListQuery) {
  const { sort, direction } = query;
  if (!sort) {
    return items;
  }

  const multiplier = direction === "desc" ? -1 : 1;
  return [...items].sort((left, right) => {
    let comparison: number;
    switch (sort) {
      case "name":
        comparison = left.name.localeCompare(right.name);
        break;
      case "create_time":
        comparison = (left.createTime ?? "").localeCompare(right.createTime ?? "");
        break;
      case "update_time":
        comparison = left.expectedUpdateTime - right.expectedUpdateTime;
        break;
    }
    return (comparison || left.id.localeCompare(right.id)) * multiplier;
  });
}

function projectMockResource(resource: CatalogResource): CatalogResource {
  return { ...resource, operations: filterMockOperations(resource.operations ?? []) };
}

function projectMockSourceReference(
  id: string,
  source: CatalogResource | undefined,
): ViewSourceResource {
  return source?.name && hasCatalogResourceOperation(projectMockResource(source), "view_detail")
    ? { id, name: source.name }
    : { id };
}

export type CatalogResourcePage = {
  items: CatalogResource[];
  total: number;
};

export async function listCatalogResourcePage(
  query: ResourceListQuery = {},
): Promise<CatalogResourcePage> {
  const offset = Math.max(0, query.offset ?? 0);
  const limit = query.limit ?? RESOURCE_LIST_PAGE_SIZE;

  if (useMock) {
    const filtered = sortResources(filterResources([...mockResources], query), query);
    const page = limit === -1 ? filtered.slice(offset) : filtered.slice(offset, offset + limit);
    return wait({
      items: page.map((resource) => ({
        ...projectMockResource(resource),
        columnCount: null,
        indexConfig: undefined,
        rowCount: null,
        rowCountTime: undefined,
        schema: [],
        sourceMetadata: undefined,
      })),
      total: filtered.length,
    });
  }

  const response = await http.get<ListResponse<BackendResourceSummary>>(
    "/vega-backend/v1/resources",
    {
      params: {
        catalog_id: query.catalogId || undefined,
        category: query.category || undefined,
        direction: query.direction,
        enabled: query.enabled,
        last_discover_status: query.lastDiscoverStatus,
        schema: query.schema || undefined,
        limit,
        name: query.keyword?.trim() || undefined,
        offset,
        sort: query.sort,
        status: query.status,
      },
    },
  );

  return {
    items: response.data.entries.map(mapResource),
    total: response.data.total_count,
  };
}

export async function countCatalogResources(query: ResourceListQuery = {}): Promise<number> {
  return (await listCatalogResourcePage({ ...query, limit: 1, offset: 0 })).total;
}

export async function getCatalogResource(id: string) {
  const [resource] = await getCatalogResources([id]);
  return resource ?? null;
}

export async function getCatalogResources(ids: string[]) {
  const uniqueIds = Array.from(new Set(ids.map((id) => id.trim()).filter(Boolean)));
  if (uniqueIds.length === 0) {
    return [];
  }

  if (useMock) {
    const byId = new Map(mockResources.map((item) => [item.id, item]));
    return wait(
      uniqueIds
        .map((id) => byId.get(id))
        .filter((resource): resource is CatalogResource => Boolean(resource))
        .map((resource) => {
          const detail = projectMockResource(resource);
          const derivedSourceId =
            resource.logicalType === "derived"
              ? resource.logicalViewDefinition?.sourceResourceId
              : undefined;
          const sources = derivedSourceId ? [{ id: derivedSourceId }] : resource.sourceResources;
          if (sources) {
            detail.sourceResources = sources.map(({ id }) =>
              projectMockSourceReference(id, byId.get(id)),
            );
          }
          return detail;
        }),
    );
  }

  const resources: CatalogResource[] = [];
  for (let index = 0; index < uniqueIds.length; index += 50) {
    const chunk = uniqueIds.slice(index, index + 50);
    const response = await http.get<{ entries?: BackendResource[] }>(
      `/vega-backend/v1/resources/${chunk.join(",")}`,
      {
        skipErrorToast: true,
        transformResponse: transformResourceDetailResponse,
      },
    );
    resources.push(...(response.data.entries ?? []).map(mapResource));
  }

  return resources;
}

function validateFieldFilterability(schema: readonly ResourceSchemaField[]) {
  const unsupported = findUnsupportedFilterableField(schema);
  if (unsupported) {
    throw new Error(
      i18n.t("dataCatalog.resource.unsupportedFilterableField", {
        name: unsupported.name,
        type: unsupported.type,
      }),
    );
  }
}

function validateMockUpdateFilterability(schema: readonly ResourceSchemaField[]) {
  if (schema.some((field) => typeof field.filterable !== "boolean")) {
    throwMockRequestError(
      400,
      "VegaBackend.InvalidParameter.RequestBody",
      "schema_definition fields require a boolean filterable",
    );
  }
}

export async function createCatalogResource(input: ResourceCreateInput) {
  validateFieldFilterability(input.schema);
  if (useMock) {
    const resource: CatalogResource = {
      id: `res-${mockSlug(10)}`,
      catalogId: input.catalogId,
      name: input.name,
      category: input.category,
      sourceIdentifier: input.sourceIdentifier,
      description: input.description,
      enabled: true,
      localIndexStatus: "unavailable",
      operations: ["view_detail", "query_data", "delete"],
      schema: withMockFilterability(
        input.schema.length > 0
          ? input.schema
          : [
              { name: "id", type: "integer" },
              { name: "name", type: "string" },
              { name: "updated_at", type: "datetime" },
            ],
      ),
      columnCount: input.schema.length > 0 ? input.schema.length : 3,
      rowCount: input.category === "dataset" ? 0 : null,
      expectedUpdateTime: Date.now(),
      updateTime: formatMockTimestamp(Date.now()),
    };
    mockResources.unshift(resource);
    emitMockChange();
    return wait(projectMockResource(resource));
  }

  const response = await http.post<{ id?: string } & BackendResource>(
    "/vega-backend/v1/resources",
    {
      catalog_id: input.catalogId,
      category: input.category,
      description: input.description,
      enabled: true,
      name: input.name,
      schema_definition:
        input.schema.length > 0 ? input.schema.map(mapSchemaFieldToBackend) : undefined,
      index_config: mapIndexConfigToBackend(input.indexConfig),
      source_identifier: input.sourceIdentifier,
    },
  );

  const created = response.data.id ? await getCatalogResource(response.data.id) : null;
  return (
    created ?? {
      id: response.data.id ?? "",
      catalogId: input.catalogId,
      name: input.name,
      category: input.category,
      sourceIdentifier: input.sourceIdentifier,
      description: input.description,
      enabled: true,
      localIndexStatus: "unavailable",
      operations: response.data.operations,
      schema: input.schema,
      columnCount: input.schema.length,
      rowCount: input.category === "dataset" ? 0 : null,
      expectedUpdateTime: Date.now(),
      updateTime: formatMockTimestamp(Date.now()),
    }
  );
}

export async function updateCatalogResource(
  id: string,
  input: ResourceUpdateInput,
  options: { skipErrorToast?: boolean } = {},
) {
  if (input.schema) validateFieldFilterability(input.schema);
  if (useMock) {
    if (input.schema) validateMockUpdateFilterability(input.schema);
    const index = mockResources.findIndex((item) => item.id === id);
    if (index < 0) {
      throwMockRequestError(404, "VegaBackend.Resource.NotFound", "Resource not found.");
    }

    const current = mockResources[index];
    if (current.category !== input.category) {
      throwMockRequestError(
        400,
        "VegaBackend.InvalidParameter.RequestBody",
        "Resource catalog and category cannot be changed.",
      );
    }
    validateMockExpectedUpdateTime(input.expectedUpdateTime);
    if (current.catalogId !== input.catalogId) {
      throwMockRequestError(
        400,
        "VegaBackend.InvalidParameter.RequestBody",
        "Resource catalog and category cannot be changed.",
      );
    }
    if (current.expectedUpdateTime !== input.expectedUpdateTime) {
      throwMockRequestError(
        409,
        "VegaBackend.Resource.UpdateConflict",
        "Resource has been updated. Reload it and try again.",
      );
    }
    const expectedUpdateTime = Math.max(Date.now(), current.expectedUpdateTime + 1);
    const nextResource: CatalogResource = {
      ...current,
      description: input.description,
      name: input.name,
      tags: [...input.tags],
      schema: input.schema ?? current.schema,
      indexConfig: input.indexConfig ?? current.indexConfig,
      columnCount: input.schema?.length ?? current.columnCount,
      expectedUpdateTime,
      updateTime: formatMockTimestamp(expectedUpdateTime),
    };
    nextResource.localIndexStatus = mockLocalIndexStatusAfterUpdate(current, nextResource);

    mockResources[index] = nextResource;
    emitMockChange();
    return wait(projectMockResource(nextResource));
  }

  const indexConfig = mapIndexConfigToBackend(input.indexConfig);
  const definition = input.category === "logical_view" ? input.logicalViewDefinition : undefined;
  const sqlDefinition =
    definition?.composite ??
    (definition && "queryFormat" in definition && definition.queryFormat === "sql"
      ? { query_format: definition.queryFormat, query: definition.query }
      : undefined);
  const isApiResource = input.category === "api";
  const transformRequest = isApiResource
    ? transformNumberLiteralJSONRequest
    : sqlDefinition
      ? transformPrecisionSafeJSONRequest
      : undefined;
  await http.put(
    `/vega-backend/v1/resources/${id}`,
    {
      id,
      description: input.description,
      name: input.name,
      tags: input.tags,
      ...(input.schema
        ? {
            schema_definition: input.schema.map((field) =>
              mapSchemaFieldUpdateToBackend(field, input.category),
            ),
          }
        : {}),
      ...(indexConfig ? { index_config: indexConfig } : {}),
      ...(sqlDefinition ? { logical_view_definition: sqlDefinition } : {}),
      expected_update_time: input.expectedUpdateTime,
    },
    {
      skipErrorToast: options.skipErrorToast,
      ...(transformRequest
        ? {
            headers: { "Content-Type": "application/json" },
            transformRequest,
          }
        : {}),
    },
  );

  return isApiResource ? mapResource(await getApiResource(id)) : getCatalogResource(id);
}

function mockLocalIndexStatusAfterUpdate(current: CatalogResource, next: CatalogResource) {
  return isLocalIndexReadable(current.localIndexStatus) &&
    supportsIndexBuild(current, "full") &&
    !supportsIndexBuild(current, "incremental") &&
    (mockIndexConfigSnapshot(current) !== mockIndexConfigSnapshot(next) ||
      canonicalNumberLiteralJSON(current.logicalViewDefinition) !==
        canonicalNumberLiteralJSON(next.logicalViewDefinition))
    ? "stale"
    : current.localIndexStatus;
}

type LogicalViewWriteResult = Pick<CatalogResource, "id">;

/** Derived views use a dedicated write path so generic resource field mapping cannot lose source bindings. */
export async function createDerivedView(input: DerivedViewInput): Promise<LogicalViewWriteResult> {
  validateFieldFilterability(input.schema);
  if (useMock) {
    assertMockSearchValues(
      input.filterCondition,
      "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
    );
    const source = mockResources.find((item) => item.id === input.sourceResourceId);
    if (!source || !isDerivedViewSourceCategory(source.category)) {
      throwMockRequestError(
        400,
        "VegaBackend.LogicalView.InvalidSource",
        "Invalid source resource.",
      );
    }
    validateMockViewSourceCatalog(input.catalogId, [source.id]);
    validateMockDerivedOutputNames(input, source);
    const schema = withMockFilterability(
      input.schema.map((field) => ({
        ...field,
        filterable:
          field.filterable ??
          source.schema.find(
            (sourceField) => (sourceField.originalName || sourceField.name) === field.originalName,
          )?.filterable,
      })),
    );
    validateFieldFilterability(schema);
    const timestamp = Date.now();
    const resource: CatalogResource = {
      catalogId: input.catalogId,
      category: "logical_view",
      columnCount: input.schema.length,
      description: input.description,
      enabled: true,
      expectedUpdateTime: timestamp,
      id: `res-${mockSlug(10)}`,
      localIndexStatus: "unavailable",
      logicalViewDefinition: {
        sourceResourceId: input.sourceResourceId,
        filterCondition: mockResponseFilterCondition(input.filterCondition),
      },
      logicalType: "derived",
      name: input.name,
      operations: ["view_detail", "query_data", "delete"],
      rowCount: null,
      schema,
      sourceIdentifier: "",
      sourceMetadata: { sourceCategory: source.category },
      tags: input.tags,
      updateTime: formatMockTimestamp(timestamp),
    };
    mockResources.unshift(resource);
    emitMockChange();
    return wait({ id: resource.id });
  }

  return postLogicalView(mapDerivedViewDraft(input));
}

export async function createQueryView(input: QueryViewInput): Promise<LogicalViewWriteResult> {
  if (useMock) {
    validateMockViewSourceCatalog(input.catalogId, sqlQuerySourceIds(input.query));
    sqlViewNeedsService();
  }
  return postLogicalView(mapQueryViewSave(input));
}

export async function createCompositeView(
  input: CompositeViewInput,
): Promise<LogicalViewWriteResult> {
  if (useMock) return writeMockCompositeView(input);
  return postLogicalView(mapCompositeViewSave(input));
}

export async function updateCompositeView(
  id: string,
  input: CompositeViewInput & { expectedUpdateTime: number },
): Promise<LogicalViewWriteResult> {
  if (useMock) {
    const current = mockEditableCompositeView(id, input.catalogId);
    validateMockExpectedUpdateTime(input.expectedUpdateTime);
    if (current.expectedUpdateTime !== input.expectedUpdateTime) {
      throwMockRequestError(409, "VegaBackend.Resource.UpdateConflict", "View has changed.");
    }
    return writeMockCompositeView(input, current);
  }
  return putLogicalView(id, mapCompositeViewSave(input), input.expectedUpdateTime);
}

function mockEditableCompositeView(id: string, catalogId: string) {
  const view = mockResources.find((item) => item.id === id);
  if (view?.logicalType !== "composite") {
    throwMockRequestError(404, "VegaBackend.Resource.NotFound", "View not found.");
  }
  if (!hasCatalogResourceOperation(projectMockResource(view), "modify")) {
    throwMockRequestError(
      403,
      "VegaBackend.Resource.Forbidden",
      "Resource modify permission is required.",
    );
  }
  validateMockViewCatalogUpdate(view, catalogId);
  return view;
}

function writeMockCompositeView(input: CompositeViewInput, current?: CatalogResource) {
  const preview = mockCompositePreview(input, { schemaOnly: true });
  if (
    input.schema.length !== preview.schema.length ||
    input.schema.some(
      (field, index) =>
        field.name !== preview.schema[index].name || field.type !== preview.schema[index].type,
    )
  ) {
    throwMockRequestError(
      409,
      "VegaBackend.LogicalView.SchemaMismatch",
      i18n.t("dataCatalog.viewEditor.composite.schemaChanged"),
    );
  }
  const timestamp = Math.max(Date.now(), (current?.expectedUpdateTime ?? 0) + 1);
  const id = current?.id ?? `res-composite-${mockSlug(10)}-${timestamp}`;
  const definition = mockResponseFilterCondition(input.definition) as CompositeViewDefinition;
  const sourceResources = [
    ...new Set(compositeSources(definition).map((source) => source.resource_id)),
  ].map((sourceId) =>
    projectMockSourceReference(
      sourceId,
      mockResources.find((resource) => resource.id === sourceId),
    ),
  );
  const savedFields = new Map(current?.schema.map((field) => [field.name, field]));
  const view: CatalogResource = {
    ...current,
    id,
    name: input.name,
    catalogId: input.catalogId,
    description: input.description,
    enabled: current?.enabled ?? true,
    tags: input.tags,
    category: "logical_view",
    logicalType: "composite",
    logicalViewDefinition: { composite: definition },
    localIndexStatus: "unavailable",
    operations: current?.operations ?? ["view_detail", "query_data", "modify", "delete"],
    sourceIdentifier: id,
    sourceResources,
    schema: input.schema.map((field) => {
      const saved = savedFields.get(field.name);
      return saved?.type === field.type
        ? { ...saved, ...field, features: field.features ?? saved.features }
        : field;
    }),
    columnCount: input.schema.length,
    rowCount: null,
    expectedUpdateTime: timestamp,
    createTime: current?.createTime ?? formatMockTimestamp(timestamp),
    updateTime: formatMockTimestamp(timestamp),
  };
  if (current) {
    view.localIndexStatus = mockLocalIndexStatusAfterUpdate(current, view);
    mockResources[mockResources.indexOf(current)] = view;
  } else {
    mockResources.unshift(view);
  }
  emitMockChange();
  return wait({ id });
}

async function postLogicalView(
  draft: ReturnType<
    typeof mapDerivedViewDraft | typeof mapQueryViewSave | typeof mapCompositeViewSave
  >,
): Promise<LogicalViewWriteResult> {
  const { data } = await http.post<LogicalViewWriteResult>(
    "/vega-backend/v1/resources",
    { ...draft, enabled: true },
    {
      headers: { "Content-Type": "application/json" },
      transformRequest: transformPrecisionSafeJSONRequest,
    },
  );
  if (!data?.id) {
    throw new Error(i18n.t("dataCatalog.viewEditor.saveError"));
  }
  return { id: data.id };
}

export async function updateDerivedView(
  id: string,
  input: DerivedViewUpdateInput,
): Promise<LogicalViewWriteResult> {
  validateFieldFilterability(input.schema);
  if (useMock) {
    assertMockSearchValues(
      input.filterCondition,
      "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
    );
    validateMockUpdateFilterability(input.schema);
    const index = mockResources.findIndex((item) => item.id === id);
    const current = mockResources[index];
    if (!current || current.category !== "logical_view" || current.logicalType !== "derived") {
      throwMockRequestError(404, "VegaBackend.Resource.NotFound", "View not found.");
    }
    validateMockExpectedUpdateTime(input.expectedUpdateTime);
    if (current.expectedUpdateTime !== input.expectedUpdateTime) {
      throwMockRequestError(409, "VegaBackend.Resource.UpdateConflict", "View has changed.");
    }
    validateMockViewCatalogUpdate(current, input.catalogId);
    validateMockViewSourceCatalog(current.catalogId, [input.sourceResourceId]);
    const source = mockResources.find((item) => item.id === input.sourceResourceId);
    if (source) validateMockDerivedOutputNames(input, source);
    const timestamp = Date.now();
    const next: CatalogResource = {
      ...current,
      description: input.description,
      enabled: input.enabled,
      expectedUpdateTime: timestamp,
      logicalViewDefinition: {
        sourceResourceId: input.sourceResourceId,
        filterCondition: mockResponseFilterCondition(input.filterCondition),
      },
      name: input.name,
      schema: input.schema,
      sourceMetadata: {
        ...current.sourceMetadata,
        sourceCategory: isDerivedViewSourceCategory(source?.category) ? source.category : undefined,
      },
      tags: input.tags,
      updateTime: formatMockTimestamp(timestamp),
    };
    mockResources[index] = next;
    emitMockChange();
    return wait({ id });
  }

  return putLogicalView(id, mapDerivedViewDraft(input), input.expectedUpdateTime);
}

export async function updateQueryView(
  id: string,
  input: QueryViewUpdateInput,
): Promise<LogicalViewWriteResult> {
  if (useMock) {
    const index = mockResources.findIndex((item) => item.id === id);
    const current = mockResources[index];
    if (current?.category !== "logical_view" || current.logicalType !== "query") {
      throwMockRequestError(404, "VegaBackend.Resource.NotFound", "View not found.");
    }
    if (!hasCatalogResourceOperation(projectMockResource(current), "modify")) {
      throwMockRequestError(
        403,
        "VegaBackend.Resource.Forbidden",
        "Resource modify permission is required.",
      );
    }
    validateMockExpectedUpdateTime(input.expectedUpdateTime);
    if (current.expectedUpdateTime !== input.expectedUpdateTime) {
      throwMockRequestError(409, "VegaBackend.Resource.UpdateConflict", "View has changed.");
    }
    validateMockViewCatalogUpdate(current, input.catalogId);
    const sourceIds = sqlQuerySourceIds(input.query);
    validateMockViewSourceCatalog(current.catalogId, sourceIds);
    if (
      input.schema.length !== current.schema.length ||
      input.schema.some(
        (field, index) =>
          field.name !== current.schema[index].name || field.type !== current.schema[index].type,
      )
    ) {
      throwMockRequestError(
        409,
        "VegaBackend.LogicalView.SchemaMismatch",
        i18n.t("dataCatalog.viewEditor.sqlSchemaChanged"),
      );
    }
    validateFieldFilterability(input.schema);
    const [duplicateDisplayName] = duplicateFieldNames(input.schema.map(queryViewFieldDisplayName));
    if (duplicateDisplayName !== undefined) {
      throwMockRequestError(
        400,
        "VegaBackend.LogicalView.Duplicated.FieldDisplayName",
        i18n.t("dataCatalog.viewEditor.duplicateDisplayName", { name: duplicateDisplayName }),
      );
    }
    const sourceResources = sourceIds.map((id) =>
      projectMockSourceReference(
        id,
        mockResources.find((resource) => resource.id === id),
      ),
    );
    const timestamp = Math.max(Date.now(), current.expectedUpdateTime + 1);
    const updated: CatalogResource = {
      ...current,
      description: input.description,
      expectedUpdateTime: timestamp,
      logicalViewDefinition: { queryFormat: input.queryFormat, query: input.query },
      name: input.name,
      schema: current.schema.map((field, index) => ({
        ...field,
        displayName: queryViewFieldDisplayName(input.schema[index]),
        description: input.schema[index].description?.trim() || undefined,
        filterable: input.schema[index].filterable,
        features: input.schema[index].features ?? field.features,
      })),
      sourceResources,
      tags: input.tags,
      updateTime: formatMockTimestamp(timestamp),
    };
    updated.localIndexStatus = mockLocalIndexStatusAfterUpdate(current, updated);
    mockResources[index] = updated;
    emitMockChange();
    return wait({ id });
  }
  return putLogicalView(id, mapQueryViewSave(input), input.expectedUpdateTime);
}

async function putLogicalView(
  id: string,
  {
    name,
    description,
    tags,
    logical_view_definition,
    schema_definition,
  }: ReturnType<typeof mapDerivedViewDraft | typeof mapQueryViewSave | typeof mapCompositeViewSave>,
  expectedUpdateTime: number,
) {
  await http.put(
    `/vega-backend/v1/resources/${id}`,
    {
      id,
      name,
      description,
      tags,
      logical_view_definition,
      schema_definition,
      expected_update_time: expectedUpdateTime,
    },
    {
      headers: { "Content-Type": "application/json" },
      transformRequest: transformPrecisionSafeJSONRequest,
    },
  );
  return { id };
}

export async function deleteCatalogResource(
  id: string,
  options: { onlyIfStale?: boolean; skipErrorToast?: boolean } = {},
) {
  if (useMock) {
    if (
      mockBuildTasks.some(
        (task) =>
          task.resourceId === id && (task.status === "running" || task.status === "stopping"),
      )
    ) {
      throwMockRequestError(
        409,
        "VegaBackend.BuildTask.HasRunningExecution",
        "Resource has a running build task; wait until it finishes.",
      );
    }
    const index = mockResources.findIndex((item) => item.id === id);
    if (index < 0) {
      throwMockRequestError(404, "VegaBackend.Resource.NotFound", "Resource not found.");
    }
    const resource = mockResources[index];
    if (
      resource.category === "api" &&
      !hasCatalogResourceOperation(projectMockResource(resource), "delete")
    ) {
      throwMockRequestError(
        403,
        "VegaBackend.Resource.Forbidden",
        "Resource delete permission is required.",
      );
    }
    if (
      options.onlyIfStale &&
      (resource.status !== "stale" || resource.lastDiscoverStatus !== "missing")
    ) {
      throwMockRequestError(
        409,
        "VegaBackend.Resource.DeleteConflict",
        "Resource is no longer stale and missing.",
      );
    }
    if (index >= 0) {
      mockResources.splice(index, 1);
      mockApiDefinitions.delete(id);
      mockApiIndexes.delete(id);
    }
    for (let cursor = mockBuildSchedules.length - 1; cursor >= 0; cursor -= 1) {
      if (mockBuildSchedules[cursor].resourceId === id) {
        mockBuildSchedules.splice(cursor, 1);
      }
    }
    emitMockChange();
    await wait(undefined);
    return;
  }

  const url = `/vega-backend/v1/resources/${id}${options.onlyIfStale ? "?only_if_stale=true" : ""}`;
  await http.delete(url, {
    skipErrorToast: options.skipErrorToast,
  });
}

/** Trigger asynchronous metadata refresh for one Resource. */
export async function discoverCatalogResource(
  id: string,
  strategy?: "full_sync" | "count_only",
): Promise<{ id: string }> {
  if (useMock) {
    const resource = mockResources.find((item) => item.id === id);
    if (!resource) {
      throwMockRequestError(404, "VegaBackend.Resource.NotFound", "Resource not found.");
    }
    await wait(undefined);
    return { id: `discover-resource-${id}` };
  }

  const response = await http.post<{ id: string }>(
    `/vega-backend/v1/resources/${id}/discover`,
    ...(strategy ? [{ strategy }] : []),
  );
  return response.data;
}

/** Change Resource access state through its dedicated action endpoint. */
export async function setCatalogResourceEnabled(id: string, enabled: boolean) {
  if (useMock) {
    const index = mockResources.findIndex((item) => item.id === id);
    if (index < 0) {
      throwMockRequestError(404, "VegaBackend.Resource.NotFound", "Resource not found.");
    }
    const resource = mockResources[index];
    if (
      resource.category === "api" &&
      !hasCatalogResourceOperation(projectMockResource(resource), "modify")
    ) {
      throwMockRequestError(
        403,
        "VegaBackend.Resource.Forbidden",
        "Resource modify permission is required.",
      );
    }
    const expectedUpdateTime = Date.now();
    const updated = {
      ...resource,
      enabled,
      expectedUpdateTime,
      updateTime: formatMockTimestamp(expectedUpdateTime),
    };
    mockResources[index] = updated;
    emitMockChange();
    return wait(projectMockResource(updated));
  }

  await http.post(`/vega-backend/v1/resources/${id}/${enabled ? "enable" : "disable"}`);
  return getCatalogResource(id);
}

const PREVIEW_CELL_POOL: Record<string, (row: number) => unknown> = {
  bigint: (row) => 100000 + row * 7,
  decimal: (row) => ((row * 137) % 9000) + Math.round(row * 0.37 * 100) / 100,
  datetime: (row) => formatMockTimestamp(Date.now() - row * 3_600_000),
  text: (row) =>
    row % 7 === 0 ? null : i18n.t("dataCatalog.preview.mockLongText", { row: row + 1 }),
  varchar: (row) => `value_${row + 1}`,
};
function mockCell(field: ResourceSchemaField, row: number) {
  const type = field.type.toLowerCase();
  if (type === "boolean") return row % 7 === 0 ? null : row % 2 === 0;
  if (type === "date") return formatMockTimestamp(Date.now() - row * 86_400_000).slice(0, 10);
  if (type === "large_integer") return String(PREVIEW_CELL_POOL.bigint(row));
  if (type.startsWith("bigint") || type.startsWith("int") || type === "unsigned integer") {
    return PREVIEW_CELL_POOL.bigint(row);
  }
  if (type.startsWith("decimal") || type.startsWith("numeric") || type === "float") {
    return PREVIEW_CELL_POOL.decimal(row);
  }
  if (type.startsWith("datetime") || type.startsWith("timestamp")) {
    return PREVIEW_CELL_POOL.datetime(row);
  }
  if (type === "text") {
    return PREVIEW_CELL_POOL.text(row);
  }
  return PREVIEW_CELL_POOL.varchar(row);
}

function mockPreviewCell(
  field: ResourceSchemaField,
  row: number,
  query: Pick<ResourcePreviewQuery, "binaryMode">,
  usesLocalIndex: boolean,
) {
  const type = field.type.toLowerCase();
  if (type === "other") {
    return usesLocalIndex ? { mode: "unavailable" } : mockOtherContent(field, row);
  }
  if (type !== "binary") {
    return mockCell(field, row);
  }
  if (usesLocalIndex) {
    return { mode: "unavailable" };
  }
  if (row % 7 === 0) {
    return null;
  }

  const byteLength = 10 + (row % 51);
  if (query.binaryMode === "content") {
    return {
      byte_length: byteLength,
      data: mockBinaryContent(row, byteLength),
      mode: "content",
    };
  }
  return { byte_length: byteLength, mode: "metadata" };
}

function mockResourcePreviewCell(
  resource: CatalogResource,
  field: ResourceSchemaField,
  row: number,
  query: Pick<ResourcePreviewQuery, "binaryMode">,
  usesLocalIndex: boolean,
) {
  if (
    resource.id === "res-query-source-table" ||
    resource.id === "res-query-source-unindexed-table"
  ) {
    return mockQuerySourceRows[row]?.[field.name] ?? null;
  }
  if (resource.id === "res-orders" && field.name === "customer_id") {
    return 101 + (row % 2);
  }
  return mockPreviewCell(field, row, query, usesLocalIndex);
}

function mockUsesLocalIndex(source: CatalogResource) {
  return (
    source.category === "dataset" ||
    (supportsIndexBuild(source, "full") &&
      isLocalIndexReadable(source.localIndexStatus) &&
      Boolean(source.localIndexName))
  );
}

function isMockFulltextDemo(
  id: string | undefined,
  source: CatalogResource | null | undefined,
  filter: unknown,
  usesLocalIndex: boolean,
) {
  return (
    id === "res-query-source-fulltext-view" &&
    source?.id === "res-query-source-table" &&
    usesLocalIndex &&
    JSON.stringify(parseFilterCondition(filter, "local_index")) ===
      JSON.stringify(
        parseFilterCondition(
          parsePrecisionPreservingJSON(mockQuerySourceFulltext.fixedFilterJSON),
          "local_index",
        ),
      )
  );
}

function* mockMatchingSourceRows(
  source: CatalogResource,
  filter: Record<string, unknown> | null | undefined,
  usesLocalIndex: boolean,
  fulltextDemo = false,
  includeBinaryContent = false,
) {
  if (!fulltextDemo) assertMockFilterSupported(filter);
  const total = resourceCountForPagination(source.rowCount);
  const usesIndexFilters = usesLocalIndex || source.category === "index";
  const binaryFields = includeBinaryContent
    ? source.schema.filter(({ type }) => type.toLowerCase() === "binary")
    : [];
  for (let index = 0; index < total; index++) {
    const row = Object.fromEntries(
      source.schema.map((field) => [
        field.name,
        mockResourcePreviewCell(source, field, index, {}, usesLocalIndex),
      ]),
    );
    if (
      fulltextDemo
        ? mockQuerySourceFulltext.rowIds.includes(Number(row.id))
        : mockFilterMatches(filter, row, source.schema, usesIndexFilters)
    ) {
      for (const field of binaryFields) {
        row[field.name] = mockResourcePreviewCell(
          source,
          field,
          index,
          { binaryMode: "content" },
          usesLocalIndex,
        );
      }
      yield row;
    }
  }
}

function mockFilteredSourceRows(
  source: CatalogResource,
  filter: Record<string, unknown> | null | undefined,
  limit: number,
  usesLocalIndex = false,
  fulltextDemo = false,
) {
  const rows = [];
  for (const row of mockMatchingSourceRows(source, filter, usesLocalIndex, fulltextDemo)) {
    rows.push(row);
    if (rows.length === limit) break;
  }
  return rows;
}

const MOCK_JOIN_FILTER_PAIR_LIMIT = 250_000;

function mockFilterConjuncts(condition: unknown): unknown[] {
  if (condition == null) return [];
  const node = condition as Record<string, unknown>;
  return node.operation === "and" && Array.isArray(node.sub_conditions)
    ? node.sub_conditions.flatMap(mockFilterConjuncts)
    : [condition];
}

function mockFilterFields(condition: unknown): string[] {
  if (condition == null) return [];
  const node = condition as Record<string, unknown>;
  if (["and", "or"].includes(String(node.operation)) && Array.isArray(node.sub_conditions)) {
    return node.sub_conditions.flatMap(mockFilterFields);
  }
  if (typeof node.field !== "string") return [];
  return node.value_from === "field" && typeof node.value === "string"
    ? [node.field, node.value]
    : [node.field];
}

function mockCompositePreview(
  input: Pick<CompositeViewDraftInput, "catalogId" | "definition">,
  { page, schemaOnly }: { page?: ResourcePreviewQuery; schemaOnly?: boolean } = {},
): SqlViewPreview & { total?: number } {
  const { definition, catalogId } = input;
  const inputs = compositeSources(definition).map((node) => {
    const source = mockResources.find((resource) => resource.id === node.resource_id);
    if (
      !source ||
      source.category !== "table" ||
      source.catalogId !== catalogId ||
      resourceQueryBlockReason(source) ||
      (!page && !hasCatalogResourceOperation(projectMockResource(source), "query_data"))
    ) {
      throwMockRequestError(
        400,
        "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
        i18n.t("dataCatalog.viewEditor.invalidSource"),
      );
    }
    const schema = node.columns.map(({ source_field, output_field }) => {
      const field = source.schema.find(({ name }) => name === source_field);
      if (!field)
        throwMockRequestError(
          400,
          "VegaBackend.LogicalView.InvalidParameter.LogicDefinition",
          i18n.t("dataCatalog.viewEditor.composite.invalidColumns"),
        );
      return { name: output_field, type: field.type };
    });
    assertMockFilterSupported(node.filter_condition);
    return { node, source, schema };
  });
  const project = (node: CompositeSource, row: Record<string, unknown> | undefined) =>
    Object.fromEntries(
      node.columns.map((column) => [column.output_field, row?.[column.source_field] ?? null]),
    );
  const join = "on" in definition;
  const schema = withMockFilterability(
    join ? inputs.flatMap((input) => input.schema) : inputs[0].schema,
  );
  assertMockFilterSupported(definition.filter_condition);
  assertMockFilterSupported(page?.filterCondition);
  const filters = [definition.filter_condition, page?.filterCondition];
  const offset = page?.offset ?? 0;
  const limit = page?.limit ?? 20;
  const rows: Record<string, unknown>[] = [];
  let total = 0;
  if (schemaOnly) return { schema, rows, total };
  const binaryOutputs = schema.filter(({ type }) => type.toLowerCase() === "binary");
  const wantsBinaryContent = page?.binaryMode === "content";
  const append = (row: Record<string, unknown>) => {
    if (!wantsBinaryContent) {
      for (const { name } of binaryOutputs) {
        const value = row[name] as { mode?: string; byte_length?: number } | undefined;
        if (value?.mode === "content") {
          row[name] = { mode: "metadata", byte_length: value.byte_length };
        }
      }
    }
    rows.push(row);
  };
  const matches = (conditions: unknown[], row: Record<string, unknown>) =>
    conditions.every((condition) => mockFilterMatches(condition, row, schema, false));
  if (join) {
    const [left, right] = inputs;
    const leftNames = new Set(left.schema.map(({ name }) => name));
    const rightNames = new Set(right.schema.map(({ name }) => name));
    const leftFilters = [];
    const rightFilters = [];
    const pairFilters = [];
    for (const filter of filters.flatMap(mockFilterConjuncts)) {
      const fields = mockFilterFields(filter);
      if (
        fields.length &&
        fields.every((field) => leftNames.has(field) && !rightNames.has(field))
      ) {
        leftFilters.push(filter);
      } else if (
        fields.length &&
        fields.every((field) => rightNames.has(field) && !leftNames.has(field))
      ) {
        rightFilters.push(filter);
      } else {
        pairFilters.push(filter);
      }
    }
    const leftKeys = definition.on.map(({ left_field }) => left_field);
    const rightKeys = definition.on.map(({ right_field }) => right_field);
    const hasBinaryKey = (source: CatalogResource, keys: string[]) =>
      source.schema.some(
        ({ name, type }) => keys.includes(name) && type.toLowerCase() === "binary",
      );
    const joinKey = (row: Record<string, unknown>, fields: string[]) => {
      const values = fields.map((field) => row[field]);
      return values.some((value) => value == null) ? undefined : JSON.stringify(values);
    };
    const rightMatches = new Map<string, Record<string, unknown>[]>();
    for (const row of mockMatchingSourceRows(
      right.source,
      right.node.filter_condition,
      false,
      false,
      wantsBinaryContent || hasBinaryKey(right.source, rightKeys),
    )) {
      const key = joinKey(row, rightKeys);
      if (key === undefined) continue;
      let group = rightMatches.get(key);
      if (!group) {
        // A matched right row that fails the result filter must still suppress a LEFT JOIN null row.
        group = [];
        rightMatches.set(key, group);
      }
      const projected = project(right.node, row);
      if (matches(rightFilters, projected)) group.push(projected);
    }
    const nullRight = project(right.node, undefined);
    const noMatch =
      definition.type === "left_join" && matches(rightFilters, nullRight) ? [nullRight] : [];
    let comparedPairs = 0;
    for (const row of mockMatchingSourceRows(
      left.source,
      left.node.filter_condition,
      false,
      false,
      wantsBinaryContent || hasBinaryKey(left.source, leftKeys),
    )) {
      const projected = project(left.node, row);
      if (!matches(leftFilters, projected)) continue;
      const key = joinKey(row, leftKeys);
      const matching = (key === undefined ? undefined : rightMatches.get(key)) ?? noMatch;
      if (!pairFilters.length) {
        // Every row in this group matches. Count the group and only build rows on the requested page.
        const first = Math.max(0, offset - total);
        const end = Math.min(matching.length, offset + limit - total);
        for (let i = first; i < end; i++) append({ ...projected, ...matching[i] });
        total += matching.length;
        if (!page && rows.length === limit) break;
        continue;
      }
      for (const rightRow of matching) {
        if (++comparedPairs > MOCK_JOIN_FILTER_PAIR_LIMIT) {
          // A complete page remains usable even when its total cannot be computed.
          if (page && rows.length === limit) return { schema, rows };
          throwMockRequestError(
            400,
            "VegaBackend.Query.UnsupportedOperation",
            i18n.t("dataCatalog.viewEditor.composite.mockJoinFilterLimit"),
          );
        }
        const joined = { ...projected, ...rightRow };
        if (!matches(pairFilters, joined)) continue;
        if (total >= offset && rows.length < limit) append(joined);
        total++;
        if (!page && rows.length === limit) return { schema, rows, total };
      }
    }
    return { schema, rows, total };
  }
  const distinct = definition.type === "union" ? new Set<string>() : undefined;
  const includeBinaryContent =
    wantsBinaryContent || (distinct !== undefined && binaryOutputs.length > 0);
  for (const { node, source } of inputs) {
    for (const row of mockMatchingSourceRows(
      source,
      node.filter_condition,
      false,
      false,
      includeBinaryContent,
    )) {
      const projected = project(node, row);
      if (!matches(filters, projected)) continue;
      if (distinct) {
        const key = transformPrecisionSafeJSONRequest(schema.map(({ name }) => projected[name]));
        if (distinct.has(key)) continue;
        distinct.add(key);
      }
      if (total >= offset && rows.length < limit) append(projected);
      total++;
      if (!page && rows.length === limit) return { schema, rows, total };
    }
  }
  return { schema, rows, total };
}

function mockOtherContent(field: ResourceSchemaField, row: number) {
  const originalType = field.originalType ?? "unknown";
  switch (originalType.toLowerCase()) {
    case "point":
      return { x: 116.4 + row * 0.01, y: 39.9 + row * 0.01 };
    case "geometry":
      return `POLYGON((116.${row} 39.${row},116.${row + 1} 39.${row},116.${row + 1} 39.${row + 1},116.${row} 39.${row + 1},116.${row} 39.${row}))`;
    default:
      return { original_type: originalType, value: `unsupported_value_${row + 1}` };
  }
}

function mockBinaryContent(row: number, byteLength: number) {
  const bytes = Array.from({ length: byteLength }, (_, index) => (row + index) % 256);
  return btoa(String.fromCharCode(...bytes));
}

function assertMockSearchValues(condition: unknown, errorCode: string): void {
  if (!condition || typeof condition !== "object" || Array.isArray(condition)) return;
  const node = condition as Record<string, unknown>;
  if (filterRequiresNonEmptyString(String(node.operation)) && node.value === "") {
    throwMockRequestError(400, errorCode, "Search filter values must not be empty strings.");
  }
  if (Array.isArray(node.sub_conditions)) {
    for (const child of node.sub_conditions) assertMockSearchValues(child, errorCode);
  }
}

export function assertMockFilterSupported(condition: unknown): void {
  if (!condition || typeof condition !== "object" || Array.isArray(condition)) return;
  const node = condition as Record<string, unknown>;
  if (
    ["like", "not_like"].includes(String(node.operation)) &&
    (typeof node.value !== "string" || sqlLikePatternRegex(node.value) === null)
  ) {
    throwMockRequestError(
      400,
      "VegaBackend.InvalidParameter.RequestBody",
      "LIKE patterns require a string without an incomplete trailing escape.",
    );
  }
  // Do not silently simulate backend-specific search or calendar semantics as an empty result.
  if (
    ["regex", "match", "match_phrase", "multi_match", "knn_vector", "before", "current"].includes(
      String(node.operation),
    )
  ) {
    throwMockRequestError(
      400,
      "VegaBackend.Query.UnsupportedOperation",
      "This filter requires a connected data service; the mock preview does not simulate it.",
    );
  }
  if (Array.isArray(node.sub_conditions)) {
    for (const child of node.sub_conditions) assertMockFilterSupported(child);
  }
}

export function mockFilterMatches(
  condition: unknown,
  row: Record<string, unknown>,
  fields: ResourceSchemaField[],
  localIndex: boolean,
): boolean {
  if (!condition || typeof condition !== "object" || Array.isArray(condition)) return true;
  const node = condition as Record<string, unknown>;
  if (node.operation === "and" || node.operation === "or") {
    const children = Array.isArray(node.sub_conditions) ? node.sub_conditions : [];
    return node.operation === "and"
      ? children.every((child) => mockFilterMatches(child, row, fields, localIndex))
      : children.some((child) => mockFilterMatches(child, row, fields, localIndex));
  }
  if (typeof node.field !== "string") return false;
  const actual = row[node.field];
  const absent = actual === null || actual === undefined;
  if (node.operation === "null" || node.operation === "not_exist") return absent;
  if (node.operation === "not_null" || node.operation === "exist") return !absent;
  if (absent) return false;
  if (typeof actual !== "string" && typeof actual !== "number" && typeof actual !== "boolean")
    return false;
  const expected =
    node.value_from === "field" && typeof node.value === "string" ? row[node.value] : node.value;
  const type = fields.find((field) => field.name === node.field)?.type ?? "string";
  const compare = (value: unknown): number | null => {
    if (
      typeof value !== "string" &&
      typeof value !== "number" &&
      typeof value !== "boolean" &&
      !BigNumber.isBigNumber(value)
    )
      return null;
    if (isNumericFilterType(type) && !(localIndex && type === "large_integer"))
      return new BigNumber(String(actual)).comparedTo(String(value));
    if (isTemporalFilterType(type)) {
      const left = temporalFilterValue(type, String(actual)),
        right = temporalFilterValue(type, String(value));
      if (!left || !right || left.absolute !== right.absolute) return null;
      return left.nanoseconds === right.nanoseconds
        ? 0
        : left.nanoseconds < right.nanoseconds
          ? -1
          : 1;
    }
    return String(actual) === String(value) ? 0 : String(actual) < String(value) ? -1 : 1;
  };
  const comparison = compare(expected);
  const values = Array.isArray(expected) ? (expected as unknown[]) : [];
  switch (node.operation) {
    case "==":
      return comparison === 0;
    case "!=":
      return comparison !== null && comparison !== 0;
    case ">":
      return comparison !== null && comparison > 0;
    case ">=":
      return comparison !== null && comparison >= 0;
    case "<":
      return comparison !== null && comparison < 0;
    case "<=":
      return comparison !== null && comparison <= 0;
    case "in":
      return values.some((value) => compare(value) === 0);
    case "not_in":
      return values.every((value) => compare(value) !== 0);
    case "range":
    case "between":
    case "out_range": {
      const lower = compare(values[0]),
        upper = compare(values[1]);
      if (lower === null || upper === null) return false;
      return node.operation === "out_range" ? lower < 0 || upper > 0 : lower >= 0 && upper <= 0;
    }
    case "empty":
      return actual === "";
    case "not_empty":
      return actual !== "";
    case "prefix":
      return String(actual).startsWith(String(expected));
    case "not_prefix":
      return !String(actual).startsWith(String(expected));
    case "like":
    case "not_like": {
      const matches = sqlLikePatternRegex(String(expected))!.test(String(actual));
      return node.operation === "like" ? matches : !matches;
    }
    case "contain":
    case "not_contain": {
      const items = localIndex ? [String(actual)] : String(actual).split(",");
      if (node.operation === "not_contain")
        return localIndex
          ? values.every((value) => !items.includes(String(value)))
          : values.some((value) => !items.includes(String(value)));
      return localIndex
        ? values.some((value) => items.includes(String(value)))
        : values.every((value) => items.includes(String(value)));
    }
    default:
      return false;
  }
}

const PREVIEW_CURSOR_KEEP_ALIVE_SEC = 5 * 60;
const mockPreviewCursors = new Map<
  string,
  { resourceId: string; query: ResourcePreviewQuery; expiresAt: number }
>();

async function previewMockCursor(
  id: string,
  query: ResourcePreviewQuery,
): Promise<ResourcePreviewResult> {
  const cursor = query.paging?.cursor;
  let session = cursor ? mockPreviewCursors.get(cursor) : undefined;
  if (cursor && session && session.expiresAt <= Date.now()) {
    mockPreviewCursors.delete(cursor);
    session = undefined;
  }
  if (cursor && session?.resourceId !== id) {
    throwMockRequestError(
      404,
      "VegaBackend.Query.InvalidParameter",
      "Cursor not found or expired.",
    );
  }
  const page = session?.query ?? { ...query, paging: undefined };
  const result = await previewCatalogResource(id, page);
  const offset = page.offset + result.rows.length;
  const hasMore =
    result.total === undefined
      ? result.rows.length === page.limit
      : resourceCountForPagination(result.total) > offset;
  if (cursor) {
    // A close or another continuation can consume the token while this page is loading.
    if (mockPreviewCursors.get(cursor) !== session) return result;
    mockPreviewCursors.delete(cursor);
  }
  if (!hasMore) return result;

  const nextCursor = `mock-preview-${mockSlug()}`;
  mockPreviewCursors.set(nextCursor, {
    resourceId: id,
    query: { ...page, offset },
    expiresAt: Date.now() + PREVIEW_CURSOR_KEEP_ALIVE_SEC * 1000,
  });
  return { ...result, nextCursor };
}

export async function closeCatalogResourcePreviewCursor(cursor: string): Promise<void> {
  if (useMock) {
    mockPreviewCursors.delete(cursor);
    return;
  }
  await http.delete(`/vega-backend/v1/resources/cursors/${encodeURIComponent(cursor)}`, {
    adapter: "fetch",
    fetchOptions: { keepalive: true },
    skipAuthRefresh: true,
    skipErrorToast: true,
  });
}

export async function previewCatalogResource(
  id: string,
  query: ResourcePreviewQuery,
): Promise<ResourcePreviewResult> {
  if (useMock) {
    if (query.paging) return previewMockCursor(id, query);
    const resource = mockResources.find((item) => item.id === id);
    if (!resource) {
      return wait({ rows: [], total: 0 });
    }
    if (resource.category === "logical_view") {
      validateMockViewSourceCatalog(
        resource.catalogId,
        mockViewSourceIds(resource),
        "VegaBackend.LogicalView.DefinitionInvalid",
      );
    }

    const composite = resource.logicalViewDefinition?.composite;
    if (composite) {
      const { rows, total } = mockCompositePreview(
        {
          catalogId: resource.catalogId,
          definition: composite,
        },
        { page: query },
      );
      return wait({
        rows,
        total,
        querySource:
          !query.ignoreLocalIndex && mockUsesLocalIndex(resource) ? "local_index" : "source",
      });
    }
    const source = resource.logicalViewDefinition?.sourceResourceId
      ? mockResources.find((item) => item.id === resource.logicalViewDefinition?.sourceResourceId)
      : null;
    const physicalResource = source ?? resource;
    const usesLocalIndex =
      (physicalResource.category === "dataset" || !query.ignoreLocalIndex) &&
      mockUsesLocalIndex(physicalResource);
    const usesIndexFilters =
      physicalResource.category === "dataset" ||
      physicalResource.category === "index" ||
      usesLocalIndex;
    const fixed = resource.logicalViewDefinition?.filterCondition;
    const dynamic = query.filterCondition;
    assertMockSearchValues(fixed, "VegaBackend.LogicalView.DefinitionInvalid");
    assertMockSearchValues(
      dynamic,
      resource.category === "logical_view"
        ? "VegaBackend.Query.InvalidParameter"
        : "VegaBackend.Resource.InvalidParameter",
    );
    const fulltextDemo = isMockFulltextDemo(resource.id, source, fixed, usesLocalIndex);
    if (!fulltextDemo) assertMockFilterSupported(fixed);
    assertMockFilterSupported(dynamic);
    const total = resourceCountForPagination(source?.rowCount ?? resource.rowCount);
    const makeRow = (rowIndex: number) => {
      const sourceCells = source?.schema.map((field) => ({
        field,
        value: mockResourcePreviewCell(source, field, rowIndex, query, usesLocalIndex),
      }));
      const sourceRow = sourceCells
        ? Object.fromEntries(sourceCells.map(({ field, value }) => [field.name, value]))
        : null;
      const sourceBindings = sourceCells
        ? Object.fromEntries(
            sourceCells.map(({ field, value }) => [field.originalName || field.name, value]),
          )
        : null;
      const row = Object.fromEntries(
        resource.schema.map((field) => [
          field.name,
          sourceBindings
            ? sourceBindings[field.originalName || field.name]
            : mockResourcePreviewCell(resource, field, rowIndex, query, usesLocalIndex),
        ]),
      );
      return { row, sourceRow };
    };
    let rows: Record<string, unknown>[] = [];
    let matchingTotal = total;
    if (!fixed && !dynamic) {
      const count = Math.max(0, Math.min(query.limit, total - query.offset));
      rows = Array.from({ length: count }, (_, index) => makeRow(query.offset + index).row);
    } else {
      matchingTotal = 0;
      for (let rowIndex = 0; rowIndex < total; rowIndex++) {
        const { row, sourceRow } = makeRow(rowIndex);
        if (
          !(fulltextDemo
            ? mockQuerySourceFulltext.rowIds.includes(Number(sourceRow?.id))
            : mockFilterMatches(
                fixed,
                sourceRow ?? row,
                source?.schema ?? resource.schema,
                usesIndexFilters,
              )) ||
          !mockFilterMatches(dynamic, row, resource.schema, usesIndexFilters)
        )
          continue;
        if (matchingTotal >= query.offset && rows.length < query.limit) rows.push(row);
        matchingTotal++;
      }
    }

    return wait(
      {
        querySource: usesLocalIndex ? "local_index" : "source",
        rows,
        total: matchingTotal,
      },
      260,
    );
  }

  // POST /resources/:id/data with X-HTTP-Method-Override: GET performs the data query.
  const response = await http.post<{
    query_source?: "local_index" | "source";
    entries?: Record<string, unknown>[];
    total_count?: number | string;
    paging?: { next_cursor?: string | null };
  }>(
    `/vega-backend/v1/resources/${id}/data`,
    query.paging?.cursor
      ? { paging: { cursor: query.paging.cursor } }
      : {
          ...(query.ignoreLocalIndex ? { ignore_local_index: true } : {}),
          ...(query.binaryMode ? { binary_mode: query.binaryMode } : {}),
          ...(query.filterCondition ? { filter_condition: query.filterCondition } : {}),
          need_total: true,
          paging: query.paging
            ? { mode: "cursor", limit: query.limit, keep_alive_sec: PREVIEW_CURSOR_KEEP_ALIVE_SEC }
            : { mode: "single", limit: query.limit, offset: query.offset },
        },
    {
      headers: { "Content-Type": "application/json", "X-HTTP-Method-Override": "GET" },
      skipErrorToast: true,
      transformRequest: transformPrecisionSafeJSONRequest,
      transformResponse: transformPrecisionSafeJSONResponse,
    },
  );

  return {
    querySource: response.data.query_source,
    rows: response.data.entries ?? [],
    ...(response.data.total_count !== undefined ? { total: response.data.total_count } : {}),
    ...(query.paging && response.data.paging?.next_cursor
      ? { nextCursor: response.data.paging.next_cursor }
      : {}),
  };
}

/* ---------------- Discovery ---------------- */

type BackendDiscoverTask = {
  create_time?: number;
  finish_time?: number;
  id: string;
  result?: {
    new_count?: number;
    restored_count?: number;
    stale_count?: number;
    unchanged_count?: number;
    updated_count?: number;
  } | null;
  start_time?: number;
  status?: string;
  trigger_type?: string;
};

export function isCatalogDiscovering(catalogId: string) {
  return mockDiscoveringCatalogs.has(catalogId);
}

export async function listCatalogDiscovers(catalogId: string): Promise<CatalogDiscoverRecord[]> {
  if (useMock) {
    return wait([...(mockDiscoverRecords.get(catalogId) ?? [])]);
  }

  const response = await http.get<ListResponse<BackendDiscoverTask>>(
    "/vega-backend/v1/discover-tasks",
    {
      params: { catalog_id: catalogId, limit: 6, offset: 0 },
    },
  );

  return response.data.entries.map((item) => {
    const startedAt = item.start_time ?? item.create_time ?? 0;
    // Backend enum: pending, running, completed, failed.
    const status: CatalogDiscoverRecord["status"] =
      item.status === "running" || item.status === "pending"
        ? "running"
        : item.status === "failed"
          ? "failed"
          : "succeeded";
    const result = item.result;
    const foundResources = result
      ? (result.new_count ?? 0) +
        (result.unchanged_count ?? 0) +
        (result.updated_count ?? 0) +
        (result.restored_count ?? 0)
      : null;

    return {
      id: item.id,
      status,
      trigger: item.trigger_type === "scheduled" ? "scheduled" : "manual",
      startedAt,
      startTime: formatTimestamp(startedAt),
      durationSec:
        item.finish_time && startedAt
          ? Math.max(0, Math.round((item.finish_time - startedAt) / 1000))
          : null,
      foundResources,
      newResources: result?.new_count ?? null,
    };
  });
}

export async function triggerCatalogScan(catalogId: string) {
  if (useMock) {
    mockStartScan(catalogId);
    await wait(undefined, 120);
    return;
  }

  await postCatalogDiscover(catalogId, { wait: false });
}
