/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import axios from "axios";

const OBSERVABILITY_API_PREFIX = "/observability/v1";

export function isAuditConsumerNotConfigured(error: unknown): boolean {
  return (
    axios.isAxiosError<{ error?: { code?: string } }>(error) &&
    error.response?.data?.error?.code === "audit_consumer_not_configured"
  );
}

export function isLogCursorStale(error: unknown): boolean {
  return (
    axios.isAxiosError<{ error?: { code?: string } }>(error) &&
    error.response?.status === 409 &&
    error.response?.data?.error?.code === "cursor_stale"
  );
}

export type LogCategory =
  "access.user" | "audit.admin" | "audit.security" | "runtime.business" | "runtime.model";

type BackendLogRecord = {
  actor_id: string;
  actor_name_snapshot: string;
  actor_type?: "anonymous" | "service_account" | "user";
  auth_method: "api_key" | "oauth" | "password" | "session" | "unknown";
  credential_id?: string;
  credential_name?: string;
  event_id: string;
  event_name: string;
  event_time: string;
  failure_code?: string;
  failure_message?: string;
  facts: {
    action: string;
    business_context?: string;
    client_ip?: string;
    detail?: Record<string, unknown>;
    method?: string;
    operation_status?: string;
    operation_type?: string;
    status_code?: number;
    target_id: string;
    target_name_snapshot: string;
    target_type: string;
  };
  correlation: {
    conversation_id?: string;
    interaction_id?: string;
    operation_id?: string;
    request_id?: string;
    task_id?: string;
    trace_id?: string;
  };
  business_module: BusinessModule;
  log_category: LogCategory;
  outcome: AuditOutcome;
  recorded_at: string;
  source_channel: SourceChannel;
  source_id: string;
  attributes: Record<string, unknown>;
};

export type AuditOutcome = "canceled" | "denied" | "failure" | "success" | "unknown";

export type BusinessModule =
  | "domain_knowledge_network"
  | "observability"
  | "execution_factory"
  | "data_resource_knowledge_network"
  | "model_management"
  | "system_management";

export const BUSINESS_MODULES: BusinessModule[] = [
  "domain_knowledge_network",
  "data_resource_knowledge_network",
  "execution_factory",
  "model_management",
  "system_management",
  "observability",
];

export type SourceChannel = "api" | "cli" | "mcp" | "sdk" | "studio" | "unknown";

export type LogFacts = {
  action: string;
  businessContext?: string;
  clientIp?: string;
  detail?: Record<string, unknown>;
  method?: string;
  operationStatus?: string;
  operationType?: string;
  statusCode?: number;
  targetId: string;
  targetNameSnapshot: string;
  targetType: string;
};

export type LogRecord = {
  action: string;
  actor: { id: string; name: string; type: "anonymous" | "service_account" | "user" };
  authMethod: BackendLogRecord["auth_method"];
  conversationId?: string;
  credential?: { id: string; name?: string };
  eventId: string;
  eventName: string;
  eventTime: string;
  failure?: { code: string; message?: string };
  interactionId?: string;
  facts: LogFacts;
  logCategory: LogCategory;
  businessModule: BusinessModule;
  operationId?: string;
  outcome: AuditOutcome;
  recordedAt: string;
  requestId?: string;
  sourceChannel: SourceChannel;
  sourceId: string;
  target: { id: string; name: string; type: string };
  taskId?: string;
  traceId?: string;
  attributes: Record<string, unknown>;
};

export type PublisherCollectionStatus = {
  scope: "bkn-safe-publisher-instance";
  instanceId?: string;
  status: "unknown" | "healthy" | "degraded";
  reason: string;
  observedAt: string | null;
  lastDeliveredAt: string | null;
  lastFailureAt: string | null;
  droppedRecords: number | null;
  historicalGap: boolean | null;
  historicalGapSince: string | null;
};

export type LogSourceStatus = {
  statusScope?: "query";
  collectionStatus?: PublisherCollectionStatus;
  droppedRecords?: number | null;
  droppedRecordsSince?: string | null;
  collectionMethod?: string;
  countAccuracy?: string;
  coveredModules: string[];
  reason?: string;
  reliability: string;
  sourceId: string;
  status: string;
};

export type RegisteredLogSource = {
  sourceId: string;
  owner: string;
  modules?: string[];
  declaredCollectionMethod: string;
  declaredReliability: string;
  queryStatus: string;
  queryReason?: string;
  coverageStatus: string;
};

export type LogSourceInventory = {
  registryVersion: string;
  data: RegisteredLogSource[];
};

export type LogPolicy = {
  category: LogCategory;
  legalHold: boolean;
  policyKind: "audit" | "runtime";
  policyRevision: string;
  readOnly: true;
  retentionDays: number;
  scope: Record<string, unknown>;
  storageTargetRef?: string;
};

export type ArchiveKind = "log" | "trace";

export type ArchiveRunStatus = "queued" | "running" | "retry_wait" | "completed" | "failed";

/** A background archive run; batches stay ordinary archive jobs. */
export type ArchiveRun = {
  id: string;
  kind: ArchiveKind;
  trigger: "archive" | "retry_cleanup";
  status: ArchiveRunStatus;
  eligibleAtStart: number;
  processedCount: number;
  pendingCleanupCount?: number;
  retainedCount: number;
  batchCount: number;
  retryCount: number;
  nextAttemptAt?: string;
  lastFailureCode?: string;
  createdAt: string;
  startedAt?: string;
  finishedAt?: string;
};

export type RetainedInteraction = {
  interactionId: string;
  runId: string;
  stage: string;
  measured: number;
  atLeast: boolean;
  budget: number;
  unit: string;
  retainedAt: string;
};

/** One page of retained interactions and how many there are in total. */
export type RetainedPage = { items: RetainedInteraction[]; total: number };

export const RETAINED_PAGE_SIZE = 20;

export type ArchiveOverview = {
  candidateCount: number;
  cutoffAt: string;
  kind: ArchiveKind;
  retentionDays: number;
  storageStatus?: "ready" | "unavailable";
  /** Latest run of this kind; absent before the first run or on older services. */
  currentRun?: ArchiveRun;
  retainedCount: number;
  reevaluateCount?: number;
};

export function isArchiveRunActive(run?: ArchiveRun): boolean {
  return run?.status === "queued" || run?.status === "running" || run?.status === "retry_wait";
}

export type ArchiveBlockage = {
  interaction_id: string;
  stage: string;
  actual: number;
  limit: number;
  unit: string;
  at_least?: boolean;
};

export type ArchiveBatchProgress = {
  run_id: string;
  batch_number: number;
  cleaned_in_run: number;
  remaining_at_selection: number;
  run_complete: boolean;
  stage?: string;
  blocked?: ArchiveBlockage;
};

export type ArchiveJob = {
  batchProgress?: ArchiveBatchProgress;
  errorMessage?: string;
  candidateCount: number;
  id: string;
  kind: ArchiveKind;
  range: { from?: string; to: string };
  status: "cleanup_incomplete" | "completed" | "failed";
};

export type LogListQuery = {
  action?: string;
  actorId?: string;
  actorQuery?: string;
  categories?: LogCategory[];
  conversationId?: string;
  cursor?: string;
  failedOnly?: boolean;
  limit?: number;
  businessModule?: BusinessModule;
  outcomes?: AuditOutcome[];
  page?: number;
  pageSize?: number;
  query?: string;
  requestId?: string;
  sourceId?: string;
  targetId?: string;
  targetType?: string;
  timeFrom?: string;
  timeTo?: string;
  traceId?: string;
};

type BackendPublisherCollectionStatus = {
  scope: "bkn-safe-publisher-instance";
  instance_id?: string;
  status: string;
  reason: string;
  observed_at: string | null;
  last_delivered_at: string | null;
  last_failure_at: string | null;
  dropped_records: number | null;
  historical_gap: boolean | null;
  historical_gap_since: string | null;
};

type BackendSourceStatus = {
  status_scope?: "query";
  collection_status?: BackendPublisherCollectionStatus;
  dropped_records?: number | null;
  dropped_records_since?: string | null;
  collection_method?: string;
  count_accuracy?: string;
  covered_modules?: string[];
  reason?: string;
  reliability: string;
  source_id: string;
  status: string;
};

type BackendLogPolicy = {
  category: LogCategory;
  legal_hold?: boolean;
  policy_kind: "audit" | "runtime";
  policy_revision: string;
  retention_days: number;
  scope: Record<string, unknown>;
  storage_target_ref?: string;
};

type BackendLogList = {
  count: { accuracy: string; value: number | null };
  data: BackendLogRecord[];
  next_cursor: string | null;
  partial: boolean;
  pagination?: { page?: number; page_size?: number };
  source_status: BackendSourceStatus[];
};

export type LogListResult = {
  count: { accuracy: string; value: number | null };
  data: LogRecord[];
  nextCursor?: string;
  partial: boolean;
  page?: number;
  pageSize?: number;
  sourceStatus: LogSourceStatus[];
};

export type LogDetailResult = {
  data: LogRecord;
  policyRevision: string;
  redactedFields: string[];
  relatedTraceIds: string[];
};

export async function listLogs(query: LogListQuery): Promise<LogListResult> {
  const params = logQueryParams(query);

  const response = await http.get<BackendLogList>(`${OBSERVABILITY_API_PREFIX}/logs`, {
    params,
    // The Log Query contract uses repeated keys (`outcomes=failure&outcomes=denied`).
    // Axios otherwise emits `outcomes[]=...`, which the Go handler deliberately
    // does not interpret and would silently turn the UI filter into an unfiltered query.
    paramsSerializer: { indexes: null },
    skipErrorToast: true,
  });
  return {
    count: response.data.count,
    data: response.data.data.map(mapLogRecord),
    ...(response.data.next_cursor ? { nextCursor: response.data.next_cursor } : {}),
    partial: response.data.partial,
    page: response.data.pagination?.page ?? 1,
    pageSize: response.data.pagination?.page_size ?? query.pageSize ?? query.limit ?? 50,
    sourceStatus: response.data.source_status.map(mapSourceStatus),
  };
}

export async function getLogDetail(logId: string): Promise<LogDetailResult> {
  const response = await http.get<{
    data: BackendLogRecord;
    field_projection: { policy_revision: string; redacted_fields: string[] };
    request_trace_context: { related_trace_ids?: string[] };
  }>(`${OBSERVABILITY_API_PREFIX}/logs/${encodeURIComponent(logId)}`, {
    skipErrorToast: true,
  });
  return {
    data: mapLogRecord(response.data.data),
    policyRevision: response.data.field_projection.policy_revision,
    redactedFields: response.data.field_projection.redacted_fields,
    relatedTraceIds: response.data.request_trace_context.related_trace_ids ?? [],
  };
}

export async function listLogSources(): Promise<LogSourceStatus[]> {
  const response = await http.get<{ data: BackendSourceStatus[] }>(
    `${OBSERVABILITY_API_PREFIX}/log-sources`,
    {
      skipErrorToast: true,
    },
  );
  return response.data.data.map(mapSourceStatus);
}

export async function listLogSourceInventory(): Promise<LogSourceInventory> {
  const response = await http.get<{
    registry_version: string;
    data: Array<{
      source_id: string;
      owner: string;
      modules?: string[];
      declared_collection_method: string;
      declared_reliability: string;
      query_status: string;
      query_reason?: string;
      coverage_status: string;
    }>;
  }>(`${OBSERVABILITY_API_PREFIX}/log-source-inventory`, { skipErrorToast: true });
  return {
    registryVersion: response.data.registry_version,
    data: response.data.data.map((source) => ({
      sourceId: source.source_id,
      owner: source.owner,
      modules: source.modules,
      declaredCollectionMethod: source.declared_collection_method,
      declaredReliability: source.declared_reliability,
      queryStatus: source.query_status,
      ...(source.query_reason ? { queryReason: source.query_reason } : {}),
      coverageStatus: source.coverage_status,
    })),
  };
}

export async function listLogPolicies(): Promise<LogPolicy[]> {
  const response = await http.get<{ data: BackendLogPolicy[] }>(
    `${OBSERVABILITY_API_PREFIX}/log-policies`,
    {
      skipErrorToast: true,
    },
  );
  return response.data.data.map((policy) => ({
    category: policy.category,
    legalHold: Boolean(policy.legal_hold),
    policyKind: policy.policy_kind,
    policyRevision: policy.policy_revision,
    readOnly: true,
    retentionDays: policy.retention_days,
    scope: policy.scope,
    ...(policy.storage_target_ref ? { storageTargetRef: policy.storage_target_ref } : {}),
  }));
}

export async function getArchiveOverview(kind: ArchiveKind): Promise<ArchiveOverview> {
  const resource = kind === "log" ? "log-archive-overview" : "trace-archive-overview";
  const response = await http.get<{
    archive_kind: ArchiveKind;
    retention_days: number;
    cutoff_at: string;
    candidate_count: number;
    storage?: { status?: "ready" | "unavailable" };
    current_run?: BackendArchiveRun;
    retained_count?: number;
    reevaluate_count?: number;
  }>(`${OBSERVABILITY_API_PREFIX}/${resource}`, { skipErrorToast: true });
  return {
    candidateCount: response.data.candidate_count,
    cutoffAt: response.data.cutoff_at,
    kind: response.data.archive_kind,
    retentionDays: response.data.retention_days,
    storageStatus: response.data.storage?.status,
    retainedCount: response.data.retained_count ?? 0,
    ...(response.data.reevaluate_count ? { reevaluateCount: response.data.reevaluate_count } : {}),
    ...(response.data.current_run ? { currentRun: mapArchiveRun(response.data.current_run) } : {}),
  };
}

type BackendArchiveRun = {
  run_id: string;
  archive_kind: ArchiveKind;
  trigger: ArchiveRun["trigger"];
  status: ArchiveRunStatus;
  eligible_at_start: number;
  processed_count: number;
  pending_cleanup_count?: number;
  retained_count: number;
  batch_count: number;
  retry_count: number;
  next_attempt_at?: string;
  last_failure_code?: string;
  created_at: string;
  started_at?: string;
  finished_at?: string;
};

type BackendRetainedInteraction = {
  interaction_id: string;
  run_id: string;
  stage: string;
  measured: number;
  at_least?: boolean;
  budget: number;
  unit: string;
  retained_at: string;
};

function mapArchiveRun(run: BackendArchiveRun): ArchiveRun {
  return {
    id: run.run_id,
    kind: run.archive_kind,
    trigger: run.trigger,
    status: run.status,
    eligibleAtStart: run.eligible_at_start,
    processedCount: run.processed_count,
    ...(run.pending_cleanup_count ? { pendingCleanupCount: run.pending_cleanup_count } : {}),
    retainedCount: run.retained_count,
    batchCount: run.batch_count,
    retryCount: run.retry_count,
    createdAt: run.created_at,
    ...(run.next_attempt_at ? { nextAttemptAt: run.next_attempt_at } : {}),
    ...(run.last_failure_code ? { lastFailureCode: run.last_failure_code } : {}),
    ...(run.started_at ? { startedAt: run.started_at } : {}),
    ...(run.finished_at ? { finishedAt: run.finished_at } : {}),
  };
}

function mapRetainedInteraction(item: BackendRetainedInteraction): RetainedInteraction {
  return {
    interactionId: item.interaction_id,
    runId: item.run_id,
    stage: item.stage,
    measured: item.measured,
    atLeast: Boolean(item.at_least),
    budget: item.budget,
    unit: item.unit,
    retainedAt: item.retained_at,
  };
}

export async function getArchiveRunResult(runId: string): Promise<ArchiveRun> {
  const response = await http.get<BackendArchiveRun>(
    `${OBSERVABILITY_API_PREFIX}/archive-runs/${encodeURIComponent(runId)}`,
    { skipErrorToast: true },
  );
  return mapArchiveRun(response.data);
}

async function getRetainedPage(path: string, offset: number): Promise<RetainedPage> {
  const response = await http.get<{ items: BackendRetainedInteraction[]; total: number }>(
    `${OBSERVABILITY_API_PREFIX}/${path}`,
    { params: { offset, limit: RETAINED_PAGE_SIZE }, skipErrorToast: true },
  );
  return { items: response.data.items.map(mapRetainedInteraction), total: response.data.total };
}

/** Pages every interaction kept online under the current archive limit. */
export function listRetainedInteractions(offset: number): Promise<RetainedPage> {
  return getRetainedPage("trace-archive-retained", offset);
}

/** Pages the interactions one run kept online. */
export function listRunRetainedInteractions(runId: string, offset: number): Promise<RetainedPage> {
  return getRetainedPage(`archive-runs/${encodeURIComponent(runId)}/retained`, offset);
}

type BackendArchiveJob = {
  archive_job_id: string;
  archive_kind: ArchiveKind;
  candidate_count: number;
  range: ArchiveJob["range"];
  status: ArchiveJob["status"];
  batch_progress?: ArchiveBatchProgress;
  error_message?: string;
};

function mapArchiveJob(job: BackendArchiveJob): ArchiveJob {
  return {
    candidateCount: job.candidate_count,
    id: job.archive_job_id,
    kind: job.archive_kind,
    range: job.range,
    status: job.status,
    ...(job.batch_progress ? { batchProgress: job.batch_progress } : {}),
    ...(job.error_message ? { errorMessage: job.error_message } : {}),
  };
}

/** Submits an archive; progress is read back from the overview. */
export async function createArchive(kind: ArchiveKind): Promise<void> {
  const resource = kind === "log" ? "log-archive-jobs" : "trace-archive-jobs";
  await http.post(`${OBSERVABILITY_API_PREFIX}/${resource}`, {}, { skipErrorToast: true });
}

export async function listArchiveJobs(kind: ArchiveKind): Promise<ArchiveJob[]> {
  const resource = kind === "log" ? "log-archive-jobs" : "trace-archive-jobs";
  const response = await http.get<BackendArchiveJob[]>(`${OBSERVABILITY_API_PREFIX}/${resource}`, {
    skipErrorToast: true,
  });
  return response.data.map(mapArchiveJob);
}

export type ArchiveHistoryFilter = "all" | ArchiveKind;
export type ArchiveHistoryPage = { items: ArchiveJob[]; total: number };
export const ARCHIVE_HISTORY_PAGE_SIZE = 20;

/** Returns null when connected to a service without paged history. */
export async function getArchiveHistory(
  filter: ArchiveHistoryFilter,
  page: number,
): Promise<ArchiveHistoryPage | null> {
  try {
    const response = await http.get<{ items: BackendArchiveJob[]; total: number }>(
      `${OBSERVABILITY_API_PREFIX}/archive-history`,
      {
        params: {
          ...(filter !== "all" ? { kind: filter } : {}),
          offset: (page - 1) * ARCHIVE_HISTORY_PAGE_SIZE,
          limit: ARCHIVE_HISTORY_PAGE_SIZE,
        },
        skipErrorToast: true,
      },
    );
    return { items: response.data.items.map(mapArchiveJob), total: response.data.total };
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) return null;
    throw error;
  }
}

export type ArchiveHistoryRun = {
  id: string;
  kind: ArchiveKind;
  started_at: string;
  cutoff_at: string;
  status: ArchiveRunStatus | "incomplete";
  batch_count: number;
  cleaned_count: number;
  pending_cleanup: boolean;
};
export type ArchiveRunHistoryPage = { items: ArchiveHistoryRun[]; total: number };

export async function getArchiveRunHistory(
  filter: ArchiveHistoryFilter,
  page: number,
): Promise<ArchiveRunHistoryPage | null> {
  try {
    const response = await http.get<ArchiveRunHistoryPage>(
      `${OBSERVABILITY_API_PREFIX}/archive-history/runs`,
      {
        params: {
          ...(filter !== "all" ? { kind: filter } : {}),
          offset: (page - 1) * ARCHIVE_HISTORY_PAGE_SIZE,
          limit: ARCHIVE_HISTORY_PAGE_SIZE,
        },
        skipErrorToast: true,
      },
    );
    return response.data;
  } catch (error) {
    if (axios.isAxiosError(error) && error.response?.status === 404) return null;
    throw error;
  }
}

export async function getArchiveRunBatches(
  run: ArchiveHistoryRun,
  page: number,
): Promise<ArchiveHistoryPage> {
  const response = await http.get<{ items: BackendArchiveJob[]; total: number }>(
    `${OBSERVABILITY_API_PREFIX}/archive-history/batches`,
    {
      params: {
        kind: run.kind,
        run_id: run.id,
        offset: (page - 1) * ARCHIVE_HISTORY_PAGE_SIZE,
        limit: ARCHIVE_HISTORY_PAGE_SIZE,
      },
      skipErrorToast: true,
    },
  );
  return { items: response.data.items.map(mapArchiveJob), total: response.data.total };
}

export type ArchiveDownload = { content: Blob; fileName?: string };

export async function downloadArchive(id: string): Promise<ArchiveDownload> {
  const response = await http.get<Blob>(`${OBSERVABILITY_API_PREFIX}/archive-jobs/${id}/download`, {
    responseType: "blob",
    skipErrorToast: true,
  });
  const disposition = response.headers?.["content-disposition"] as string | undefined;
  const fileName = disposition?.match(/filename="?([^";]+)"?/i)?.[1];
  return { content: response.data, ...(fileName ? { fileName } : {}) };
}

/** Submits verified cleanup of one job; progress is read back from the overview. */
export async function retryArchiveCleanup(id: string): Promise<void> {
  await http.post(
    `${OBSERVABILITY_API_PREFIX}/archive-jobs/${id}/retry-cleanup`,
    {},
    { skipErrorToast: true },
  );
}

function mapLogRecord(record: BackendLogRecord): LogRecord {
  return {
    action: record.facts.action,
    actor: {
      id: record.actor_id,
      name: record.actor_name_snapshot,
      type: record.actor_type ?? "user",
    },
    authMethod: record.auth_method,
    ...(record.correlation.conversation_id
      ? { conversationId: record.correlation.conversation_id }
      : {}),
    ...(record.credential_id
      ? {
          credential: {
            id: record.credential_id,
            ...(record.credential_name ? { name: record.credential_name } : {}),
          },
        }
      : {}),
    eventId: record.event_id,
    eventName: record.event_name,
    eventTime: record.event_time,
    ...(record.failure_code
      ? {
          failure: {
            code: record.failure_code,
            ...(record.failure_message ? { message: record.failure_message } : {}),
          },
        }
      : {}),
    facts: {
      action: record.facts.action,
      targetId: record.facts.target_id,
      targetNameSnapshot: record.facts.target_name_snapshot,
      targetType: record.facts.target_type,
      ...(record.facts.business_context ? { businessContext: record.facts.business_context } : {}),
      ...(record.facts.client_ip ? { clientIp: record.facts.client_ip } : {}),
      ...(record.facts.detail ? { detail: record.facts.detail } : {}),
      ...(record.facts.method ? { method: record.facts.method } : {}),
      ...(record.facts.operation_status ? { operationStatus: record.facts.operation_status } : {}),
      ...(record.facts.operation_type ? { operationType: record.facts.operation_type } : {}),
      ...(record.facts.status_code !== undefined ? { statusCode: record.facts.status_code } : {}),
    },
    logCategory: record.log_category,
    ...(record.correlation.interaction_id
      ? { interactionId: record.correlation.interaction_id }
      : {}),
    businessModule: record.business_module,
    ...(record.correlation.operation_id ? { operationId: record.correlation.operation_id } : {}),
    outcome: record.outcome,
    recordedAt: record.recorded_at,
    ...(record.correlation.request_id ? { requestId: record.correlation.request_id } : {}),
    sourceChannel: record.source_channel,
    sourceId: record.source_id,
    target: {
      id: record.facts.target_id,
      name: record.facts.target_name_snapshot,
      type: record.facts.target_type,
    },
    ...(record.correlation.task_id ? { taskId: record.correlation.task_id } : {}),
    ...(record.correlation.trace_id ? { traceId: record.correlation.trace_id } : {}),
    attributes: record.attributes,
  };
}

function mapSourceStatus(source: BackendSourceStatus): LogSourceStatus {
  const collection = source.collection_status;
  const collectionStatus: PublisherCollectionStatus["status"] =
    collection?.status === "healthy" ||
    collection?.status === "degraded" ||
    collection?.status === "unknown"
      ? collection.status
      : "unknown";
  return {
    ...(source.status_scope ? { statusScope: source.status_scope } : {}),
    ...(source.dropped_records !== undefined ? { droppedRecords: source.dropped_records } : {}),
    ...(source.dropped_records_since !== undefined
      ? { droppedRecordsSince: source.dropped_records_since }
      : {}),
    ...(collection
      ? {
          collectionStatus: {
            scope: collection.scope,
            ...(collection.instance_id ? { instanceId: collection.instance_id } : {}),
            status: collectionStatus,
            reason:
              collection.status === collectionStatus
                ? collection.reason
                : "unsupported_publisher_status",
            observedAt: collection.observed_at,
            lastDeliveredAt: collection.last_delivered_at,
            lastFailureAt: collection.last_failure_at,
            droppedRecords: collection.dropped_records,
            historicalGap: collection.historical_gap,
            historicalGapSince: collection.historical_gap_since,
          },
        }
      : {}),
    ...(source.collection_method ? { collectionMethod: source.collection_method } : {}),
    ...(source.count_accuracy ? { countAccuracy: source.count_accuracy } : {}),
    coveredModules: source.covered_modules ?? [],
    ...(source.reason ? { reason: source.reason } : {}),
    reliability: source.reliability,
    sourceId: source.source_id,
    status: source.status,
  };
}

function logQueryParams(query: LogListQuery) {
  const params: Record<string, boolean | number | string | string[]> = {};
  if (query.action) params.action = query.action;
  if (query.actorId) params.actor_id = query.actorId;
  if (query.actorQuery) params.actor = query.actorQuery;
  if (query.categories?.length) params.categories = query.categories;
  if (query.conversationId) params.conversation_id = query.conversationId;
  if (query.cursor) params.cursor = query.cursor;
  if (query.failedOnly) params.failed_only = true;
  if (query.limit !== undefined) params.limit = query.limit;
  if (query.businessModule) params.business_module = query.businessModule;
  if (query.outcomes?.length) params.outcomes = query.outcomes;
  if (query.page !== undefined) params.page = query.page;
  if (query.pageSize !== undefined) params.page_size = query.pageSize;
  if (query.query) params.q = query.query;
  if (query.requestId) params.request_id = query.requestId;
  if (query.sourceId) params.source_id = query.sourceId;
  if (query.targetId) params.target_id = query.targetId;
  if (query.targetType) params.target_type = query.targetType;
  if (query.timeFrom) params.time_from = query.timeFrom;
  if (query.timeTo) params.time_to = query.timeTo;
  if (query.traceId) params.trace_id = query.traceId;
  return params;
}
