/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type BigNumber from "bignumber.js";

export type ResourceCategory = "api" | "dataset" | "index" | "logical_view" | "table";
export type DerivedViewSourceCategory = Extract<ResourceCategory, "dataset" | "index" | "table">;

export type ResourceDiscoverStatus =
  "error" | "missing" | "new" | "restored" | "unchanged" | "updated";

export type ResourceStatus = "active" | "deprecated" | "stale";

/** Query and incremental build availability for the Resource's local OpenSearch index. */
export type ResourceLocalIndexStatus = "available" | "readonly" | "stale" | "unavailable";

/** Safe integers stay numeric; int64 values outside JavaScript's safe range stay decimal strings. */
export type ResourceRowCount = number | string;

/** Field-level indexing capabilities: keyword, fulltext, and vector (aligned with Vega feature_type). */
export type ResourceFeatureType = "keyword" | "fulltext" | "vector";

export type ResourceFieldFeature = {
  config?: Record<string, unknown>;
  description?: string;
  displayName?: string;
  featureType: ResourceFeatureType;
  isDefault?: boolean;
  isNative?: boolean;
  name?: string;
  refProperty?: string;
};

export type ResourceSchemaField = {
  attributes?: Record<string, unknown> | null;
  /** Business field name (backend display_name). */
  displayName?: string;
  /** Field description (backend description). */
  description?: string;
  /** Effective filtering switch supplied by Vega; independent of projection and index features. */
  filterable?: boolean;
  /** Field-level index features, such as full text and vectors. */
  features?: ResourceFieldFeature[];
  name: string;
  originalDescription?: string;
  originalName?: string;
  originalType?: string;
  raw?: Record<string, unknown>;
  type: string;
};

/** Resource-level defaults and cross-field build strategy, excluding per-field index participation. */
export type ResourceIndexConfig = {
  defaultKeywordIgnoreAbove?: number;
  incrementalFields?: string[];
  primaryKeyFields?: string[];
  defaultEmbeddingModel?: string;
  defaultFulltextAnalyzer?: string;
};

export type ResourceSourceMetadata = {
  columns?: Array<{ name: string; numPrecision: number; numScale: number }>;
  sourceCategory?: DerivedViewSourceCategory;
  foreignKeyCount?: number;
  indexCount?: number;
  objectType?: string;
  originalDescription?: string;
  originalName?: string;
  primaryKeys?: string[];
};

export type CatalogResource = {
  builtIn?: boolean;
  catalogId: string;
  category: ResourceCategory;
  /** Field count from a detail schema or list summary; null when the list response omits it. */
  columnCount: number | null;
  createTime?: string;
  creatorName?: string;
  description: string;
  /** Resource access state, independent from discovery lifecycle status. */
  enabled?: boolean;
  id: string;
  /** Current index configuration. List endpoints may omit it; use the detail response on configuration pages. */
  indexConfig?: ResourceIndexConfig;
  /** Latest source-discovery observation reported by Vega. */
  lastDiscoverStatus?: ResourceDiscoverStatus;
  lastDiscoverTime?: number;
  /** Exact count collection time from the independent detail field; omitted when unknown. */
  rowCountTime?: number;
  /** Name of the Resource's current local index, when one has been published. */
  localIndexName?: string;
  /** Authoritative query availability of the Resource's local index. */
  localIndexStatus: ResourceLocalIndexStatus;
  /** Present on a logic view detail response. List results may only carry logicalType. */
  logicalViewDefinition?:
    DerivedLogicalViewDefinition | QueryLogicalViewDefinition | CompositeLogicalViewDefinition;
  logicalType?: "derived" | "composite" | "query";
  sourceResources?: ViewSourceResource[];
  name: string;
  /** Effective operations for the current account on this Resource. */
  operations?: string[];
  /** Exact count from the independent Vega detail field; null means unknown and zero is valid. */
  rowCount: ResourceRowCount | null;
  /** Estimated source count returned by Vega; null means unavailable. */
  estimatedRowCount?: ResourceRowCount | null;
  /** Schema in the physical data source; named distinctly from the field-definition schema. */
  schemaName?: string;
  schema: ResourceSchemaField[];
  sourceIdentifier: string;
  /** Stable, user-facing source metadata normalized from connector-specific data. */
  sourceMetadata?: ResourceSourceMetadata;
  /** Resource lifecycle status reported by Vega. */
  status?: ResourceStatus;
  /** Resource lifecycle/discovery detail reported by Vega. */
  statusMessage?: string;
  tags?: string[];
  updateTime: string;
  updaterName?: string;
  expectedUpdateTime: number;
};

export type ResourceListQuery = {
  catalogId?: string;
  category?: ResourceCategory;
  direction?: "asc" | "desc";
  enabled?: boolean;
  keyword?: string;
  lastDiscoverStatus?: CatalogResource["lastDiscoverStatus"];
  limit?: number;
  offset?: number;
  schema?: string;
  sort?: "name" | "create_time" | "update_time";
  status?: ResourceStatus;
};

export type ResourceCreateInput = {
  catalogId: string;
  category: ResourceCategory;
  description: string;
  indexConfig?: ResourceIndexConfig;
  name: string;
  schema: ResourceSchemaField[];
  sourceIdentifier: string;
};

export type ResourceUpdateInput = Omit<ResourceCreateInput, "schema"> & {
  /** Preserved by full PUT; changes use the enable/disable action endpoints. */
  enabled?: boolean;
  expectedUpdateTime: number;
  logicalViewDefinition?: CatalogResource["logicalViewDefinition"];
  schema?: ResourceSchemaField[];
  /** Full updates replace tags. Include existing tags when editing other fields. */
  tags: string[];
};

export type DerivedLogicalViewDefinition = {
  sourceResourceId: string;
  filterCondition?: Record<string, unknown> | null;
  query?: never;
  composite?: never;
};

export type QueryLogicalViewDefinition = {
  queryFormat: "sql";
  query: string;
  sourceResourceId?: never;
  filterCondition?: never;
  composite?: never;
};

export type CompositeColumn = { source_field: string; output_field: string };
export type CompositeJoinKey = { left_field: string; right_field: string };
export type CompositeSource = {
  id: string;
  type: "resource";
  resource_id: string;
  columns: CompositeColumn[];
  filter_condition?: Record<string, unknown> | null;
};

export type CompositeViewDefinition = {
  id: string;
  filter_condition?: Record<string, unknown> | null;
} & (
  | {
      type: "inner_join" | "left_join";
      left: CompositeSource;
      right: CompositeSource;
      on: CompositeJoinKey[];
    }
  | { type: "union" | "union_all"; inputs: CompositeSource[] }
);

export type CompositeLogicalViewDefinition = {
  composite: CompositeViewDefinition;
  sourceResourceId?: never;
  filterCondition?: never;
  query?: never;
};

export type ViewSourceResource = {
  id: string;
  name?: string;
};

type LogicalViewMetadataInput = {
  catalogId: string;
  description: string;
  enabled: boolean;
  name: string;
  tags: string[];
};

export type DerivedViewInput = LogicalViewMetadataInput & {
  sourceResourceId: string;
  schema: ResourceSchemaField[];
  filterCondition?: Record<string, unknown> | null;
};

export type QueryViewDraftInput = LogicalViewMetadataInput & QueryLogicalViewDefinition;
export type CompositeViewDraftInput = LogicalViewMetadataInput & {
  definition: CompositeViewDefinition;
};

export type QueryViewSchemaField = Pick<
  ResourceSchemaField,
  "name" | "type" | "displayName" | "description" | "features"
> & { filterable: boolean };

export type QueryViewInput = QueryViewDraftInput & {
  schema: QueryViewSchemaField[];
};

export type CompositeViewInput = CompositeViewDraftInput & { schema: QueryViewSchemaField[] };

export type DerivedViewUpdateInput = DerivedViewInput & {
  expectedUpdateTime: number;
};

export type QueryViewUpdateInput = QueryViewInput & {
  expectedUpdateTime: number;
};

export type SqlViewPreview = {
  schema: ResourceSchemaField[];
  rows: Record<string, unknown>[];
};

export type ResourcePreviewQuery = {
  filterCondition?: Record<string, unknown> | null;
  /** Bypass the local index and query the original data source. */
  ignoreLocalIndex?: boolean;
  /** Only valid when querying the original source. */
  binaryMode?: "metadata" | "content";
  limit: number;
  offset: number;
  paging?: { mode: "cursor"; cursor?: string };
};

export type ResourcePreviewResult = {
  querySource?: "local_index" | "source";
  rows: Record<string, unknown>[];
  total?: ResourceRowCount;
  nextCursor?: string;
};

export type BuildMode = "batch" | "streaming";
export type BuildTaskLaunchExecuteType = "full" | "incremental";
export type BuildTaskExecuteType = BuildTaskLaunchExecuteType | "keys";

export type BuildTaskTriggerType = "manual" | "scheduled";

export type BuildTaskStatus =
  "cancelled" | "completed" | "failed" | "pending" | "running" | "stopping" | "stopped";

export type BuildTaskCreator = {
  id: string;
  name?: string;
  type: string;
};

export type EmbeddingFieldConfig = {
  batchSize?: number;
  dimensions: number;
  modelId: string;
  modelName?: string;
  modelType?: string;
  maxTokens?: number;
};

export type BuildTask = {
  /** Server-maintained origin; manual creation cannot set these fields. */
  readonly scheduleId?: string;
  /** Current schedule name returned with task details; absent for deleted schedules and older servers. */
  readonly scheduleName?: string;
  readonly triggerType?: BuildTaskTriggerType;
  incrementalFields: string[];
  /** Catalog containing the backend task record. Legacy mock data may omit it and derive it from the resource. */
  catalogId?: string;
  /** Catalog display field returned with task lists to avoid loading all catalogs again. */
  catalogName?: string;
  /** Creator information; backend list and detail endpoints both populate the name. */
  creator?: BuildTaskCreator;
  createTime: number;
  embeddingFields: string[];
  /** Execution type selected when creating a batch task; not applicable to streaming. */
  executeType?: BuildTaskExecuteType;
  /** Model and dimensions actually used for each vector field in the task snapshot. */
  embeddingConfigs?: Record<string, EmbeddingFieldConfig>;
  embeddingModel: string;
  fulltextAnalyzer: string;
  /** Analyzer ultimately used for each full-text field in the task snapshot. */
  fulltextAnalyzers?: Record<string, string>;
  fulltextFields: string[];
  error: string | null;
  /** Time at which the task entered a terminal state. */
  finishTime: number | null;
  id: string;
  /** Complete primary keys returned with a key-scoped task detail. Large integers retain precision. */
  keys?: Record<string, string | number | BigNumber>[];
  primaryKeyFields: string[];
  /** Most recent externally observable progress update. */
  lastProgressTime: number | null;
  mode: BuildMode;
  modelDimensions: number;
  resourceId: string;
  /** Resource name returned with task lists to avoid loading all resources again. */
  resourceName?: string;
  status: BuildTaskStatus;
  /** Time at which the worker started this execution. */
  startTime: number | null;
  syncedCount: number;
  /** Synchronization checkpoint used to resume unfinished tasks. */
  syncedMark?: string;
  totalCount: number;
};

/** Server-side sort dimension for the build-task list API. */
export type BuildTaskSort = "create_time" | "start_time" | "finish_time" | "last_progress_time";

export type BuildTaskPageQuery = {
  scheduleId?: string;
  triggerType?: BuildTaskTriggerType;
  catalogId?: string;
  executeType?: BuildTaskExecuteType;
  mode?: BuildMode;
  direction?: "asc" | "desc";
  /** Server pagination window; Vega applies task visibility and filters before limit and offset. */
  limit?: number;
  offset?: number;
  /** Page coordinates, kept for callers that read a fixed page. Ignored when offset/limit are given. */
  page?: number;
  pageSize?: number;
  resourceId?: string;
  sort?: BuildTaskSort;
  statuses?: BuildTaskStatus[];
};

export type BuildTaskPageResult = {
  items: BuildTask[];
  /** Count of tasks visible to the current caller after the server-side filters are applied. */
  total: number;
};

/** Creates a task. Index configuration belongs to the resource, so this only starts the build. */
export type BuildTaskCreateInput = {
  /** Batch only; defaults to full. Do not send unsupported values for streaming. */
  executeType?: BuildTaskLaunchExecuteType;
  mode: BuildMode;
  resourceId: string;
};

export type FulltextAnalyzer = "hanlp_index" | "ik_max_word" | "standard";

/**
 * @deprecated Index configuration now uses resource updates; do not PUT task configuration.
 * This type remains only for transition-period UI construction of resource write payloads.
 */
export type BuildTaskUpdateInput = {
  incrementalFields: string[];
  embeddingFields: string[];
  embeddingModel: string;
  fulltextAnalyzer?: string;
  fulltextFields: string[];
  modelDimensions: number;
  primaryKeyFields: string[];
};

/** Start or rerun: reset=true reruns only full tasks from scratch, ignoring the checkpoint. */
export type BuildTaskStartInput = {
  reset?: boolean;
};

export type CatalogDiscoverStatus = "failed" | "running" | "succeeded";

export type CatalogDiscoverRecord = {
  durationSec: number | null;
  foundResources: number | null;
  id: string;
  newResources: number | null;
  startTime: string;
  startedAt: number;
  status: CatalogDiscoverStatus;
  trigger: "manual" | "scheduled";
};

export type IndexStateKey =
  "building" | "built" | "failed" | "failed-stale" | "listening" | "none" | "paused" | "rebuilding";

export type IndexState = {
  effective: BuildTask | null;
  key: IndexStateKey;
  latest: BuildTask | null;
};

export type ResourceGate = {
  catalogName?: string;
  ok: boolean;
};

export type EmbeddingModelOption = {
  dimensions: number;
  id: string;
  name: string;
};
