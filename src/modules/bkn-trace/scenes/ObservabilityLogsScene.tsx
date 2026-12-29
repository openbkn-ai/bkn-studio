/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import {
  Alert,
  Button,
  DatePicker,
  Input,
  Select,
  Space,
  Spin,
  Table,
  Tag,
  Tooltip,
  Typography,
} from "antd";
import type { ColumnsType } from "antd/es/table";
import dayjs, { type Dayjs } from "dayjs";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { formatAuditUserDisplay } from "@/framework/audit/audit-user-display";
import { useAppServices } from "@/framework/context/use-app-services";
import { LogDetailDrawer } from "@/modules/bkn-trace/components/LogDetailDrawer";
import {
  presentLogAction,
  presentLogActor,
  presentLogTarget,
} from "@/modules/bkn-trace/components/log-presentation";
import { useAssistantPage } from "@/shared/assistant";
import { filterByNameAction, openDetailAction } from "@/shared/assistant/actions";
import styles from "@/modules/bkn-trace/scenes/ObservabilityWorkspace.module.css";
import {
  isAuditConsumerNotConfigured,
  isLogCursorStale,
  listLogs,
  type AuditOutcome,
  type BusinessModule,
  type LogCategory,
  type LogListQuery,
  type LogListResult,
  type LogRecord,
} from "@/modules/bkn-trace/services/observability.service";
import {
  getAccessProfile,
  type TraceAccessProfile,
} from "@/modules/bkn-trace/services/trace.service";
import { readAuditLogDrilldown } from "@/modules/bkn-trace/utils/audit-log-drilldown";

const BUSINESS_MODULES: BusinessModule[] = [
  "domain_knowledge_network",
  "observability",
  "execution_factory",
  "data_resource_knowledge_network",
  "model_management",
  "system_management",
];

const AUDIT_OUTCOMES: AuditOutcome[] = ["success", "failure", "denied", "canceled", "unknown"];
const SYSTEM_AUDIT_CATEGORIES: LogCategory[] = ["audit.admin"];
const EXACT_ACTOR_MATCH = "exact";

type ObservabilityLogsSceneProps = {
  mode?: "audit" | "logs";
};

type Filters = {
  actorId: string;
  targetUserId: string;
  businessModule?: BusinessModule;
  outcome?: AuditOutcome;
  timeRange: [Dayjs, Dayjs];
};

export function ObservabilityLogsScene({ mode = "logs" }: ObservabilityLogsSceneProps) {
  const { t } = useTranslation();
  const { runtimeConfig } = useAppServices();
  const [associatedScope] = useState(readAssociatedLogScope);
  const [profile, setProfile] = useState<TraceAccessProfile>();
  const [filters, setFilters] = useState<Filters>(() => readInitialFilters(mode));
  const appliedFilters = useRef(filters);
  const pageCursors = useRef<Record<number, string>>({});
  const requestSequence = useRef(0);
  const [selectedEventId, setSelectedEventId] = useState<string>();
  const [result, setResult] = useState<LogListResult>();
  const [pagination, setPagination] = useState({ page: 1, pageSize: 20 });
  const [loading, setLoading] = useState(true);
  const [auditNotConfigured, setAuditNotConfigured] = useState(false);
  const [cursorStale, setCursorStale] = useState(false);
  const [error, setError] = useState<string>();

  const load = useCallback(
    async (
      access: TraceAccessProfile,
      nextFilters: Filters,
      nextPage = 1,
      nextPageSize = 20,
      cursor?: string,
    ) => {
      if (!canSearchLogs(access, associatedScope)) return;
      const request = ++requestSequence.current;
      setLoading(true);
      setError(undefined);
      setAuditNotConfigured(false);
      setCursorStale(false);
      try {
        const scope = userTargetScope(associatedScope, nextFilters, access, mode);
        const query: LogListQuery = {
          page: nextPage,
          pageSize: nextPageSize,
          ...(cursor ? { cursor } : {}),
          timeFrom: nextFilters.timeRange[0].toISOString(),
          timeTo: nextFilters.timeRange[1].toISOString(),
          ...(mode === "audit" ? { categories: SYSTEM_AUDIT_CATEGORIES } : {}),
          ...(mode !== "audit" && nextFilters.businessModule
            ? { businessModule: nextFilters.businessModule }
            : {}),
          ...(nextFilters.actorId.trim() ? { actorQuery: nextFilters.actorId.trim() } : {}),
          ...(nextFilters.outcome ? { outcomes: [nextFilters.outcome] } : {}),
          ...(associatedScope.actorId ? { actorId: associatedScope.actorId } : {}),
          ...(associatedScope.conversationId
            ? { conversationId: associatedScope.conversationId }
            : {}),
          ...(associatedScope.requestId ? { requestId: associatedScope.requestId } : {}),
          ...(scope.targetId ? { targetId: scope.targetId } : {}),
          ...(scope.targetType ? { targetType: scope.targetType } : {}),
          ...(associatedScope.traceId ? { traceId: associatedScope.traceId } : {}),
        };
        const response = await listLogs(query);
        if (request !== requestSequence.current) return;
        // Later cursors belong to the old continuation and must be rediscovered.
        const cursors = Object.fromEntries(
          Object.entries(pageCursors.current).filter(([page]) => Number(page) <= nextPage),
        );
        if (response.nextCursor) cursors[nextPage + 1] = response.nextCursor;
        pageCursors.current = cursors;
        setPagination({ page: nextPage, pageSize: nextPageSize });
        setResult(response);
      } catch (caught: unknown) {
        if (request !== requestSequence.current) return;
        const stale = isLogCursorStale(caught);
        if (stale) pageCursors.current = {};
        setCursorStale(stale);
        setPagination({ page: stale ? 1 : nextPage, pageSize: nextPageSize });
        setResult(undefined);
        const unconfigured = isAuditConsumerNotConfigured(caught);
        setAuditNotConfigured(unconfigured);
        setError(
          stale
            ? t("bknTrace.errors.cursorStale")
            : unconfigured
              ? t("bknTrace.errors.auditNotConfigured")
              : caught instanceof Error
                ? caught.message
                : t("bknTrace.errors.queryFailed"),
        );
      } finally {
        if (request === requestSequence.current) setLoading(false);
      }
    },
    [associatedScope, mode, t],
  );

  useEffect(() => {
    let active = true;
    getAccessProfile()
      .then((access) => {
        if (!active) return;
        setProfile(access);
        if (canSearchLogs(access, associatedScope)) void load(access, appliedFilters.current);
        else setLoading(false);
      })
      .catch((caught: unknown) => {
        if (!active) return;
        setCursorStale(false);
        setAuditNotConfigured(false);
        setError(
          caught instanceof Error ? caught.message : t("bknTrace.errors.accessProfileFailed"),
        );
        setLoading(false);
      });
    return () => {
      active = false;
    };
    // Language changes replay only the committed query, never draft filter edits.
  }, [associatedScope, load, t]);

  const columns = useMemo<ColumnsType<LogRecord>>(
    () => [
      {
        dataIndex: "eventTime",
        key: "time",
        title: t("bknTrace.logs.columns.time"),
        width: "12%",
        render: formatTime,
      },
      {
        dataIndex: "businessModule",
        key: "businessModule",
        title: t("bknTrace.logs.columns.module"),
        width: "12%",
        render: (value: string) => <Tag>{moduleLabel(value, t)}</Tag>,
      },
      {
        dataIndex: "action",
        key: "action",
        title: t("bknTrace.logs.columns.action"),
        width: "14%",
        render: (_value: string, record) => <ClampedText value={presentLogAction(record, t)} />,
      },
      {
        dataIndex: "target",
        key: "target",
        title: t("bknTrace.logs.columns.target"),
        width: "20%",
        render: (_target: LogRecord["target"], record) => {
          const value = presentLogTarget(record, t);
          return <ClampedText secondary={value.secondary} value={value.primary} />;
        },
      },
      {
        dataIndex: "actor",
        key: "actor",
        title: t("bknTrace.logs.columns.actor"),
        width: "18%",
        render: (_actor: LogRecord["actor"], record) => {
          const value = presentLogActor(record, t, runtimeConfig.currentUser);
          return <ClampedText secondary={value.secondary} value={value.primary} />;
        },
      },
      {
        dataIndex: "outcome",
        key: "outcome",
        title: t("bknTrace.logs.columns.outcome"),
        width: "9%",
        render: (value: AuditOutcome) => (
          <Tag color={outcomeColor(value)}>{t(`bknTrace.logs.outcomes.${value}`)}</Tag>
        ),
      },
      {
        dataIndex: "sourceId",
        key: "source",
        title: t("bknTrace.logs.columns.source"),
        width: "15%",
        render: (value: string, record) => (
          <ClampedText secondary={record.sourceChannel} value={value} />
        ),
      },
    ],
    [runtimeConfig.currentUser, t],
  );

  const apply = useCallback(
    (next: Filters) => {
      if (!profile) return;
      appliedFilters.current = next;
      pageCursors.current = {};
      syncFiltersToUrl(next, userTargetScope(associatedScope, next, profile, mode));
      void load(profile, next, 1, pagination.pageSize);
    },
    [associatedScope, load, mode, pagination.pageSize, profile],
  );
  const submit = useCallback(() => apply(filters), [apply, filters]);

  const reset = useCallback(() => {
    if (!profile) return;
    const next = defaultFilters(mode);
    setFilters(next);
    appliedFilters.current = next;
    pageCursors.current = {};
    syncFiltersToUrl(next, userTargetScope(associatedScope, next, profile, mode));
    void load(profile, next, 1, pagination.pageSize);
  }, [associatedScope, load, mode, pagination.pageSize, profile]);

  const changePage = useCallback(
    (page: number, pageSize: number) => {
      if (!profile) return;
      const sizeChanged = pageSize !== pagination.pageSize;
      const nextPage = sizeChanged ? 1 : page;
      const cursor =
        sizeChanged || result?.count.accuracy === "exact"
          ? undefined
          : pageCursors.current[nextPage];
      if (sizeChanged) pageCursors.current = {};
      void load(profile, appliedFilters.current, nextPage, pageSize, cursor);
    },
    [load, pagination.pageSize, profile, result?.count.accuracy],
  );

  useAssistantPage({
    actions: [
      {
        ...filterByNameAction((name) => {
          const next = { ...filters, actorId: name };
          setFilters(next);
          apply(next);
        }),
        description:
          "Filter the records by the name of who acted. An empty name clears that filter.",
      },
      openDetailAction(setSelectedEventId),
    ],
  });

  if (loading && !profile) return <Spin />;
  if (profile && !canSearchLogs(profile, associatedScope)) {
    return <Alert message={t("bknTrace.errors.accessDenied")} showIcon type="warning" />;
  }

  const exactCount = result?.count.accuracy === "exact" && result.count.value !== null;
  const appliedScope = profile
    ? userTargetScope(associatedScope, appliedFilters.current, profile, mode)
    : associatedScope;

  const associated =
    associatedScope.actorId ||
    associatedScope.conversationId ||
    associatedScope.traceId ||
    associatedScope.requestId ||
    appliedScope.targetId;
  return (
    <div className={styles.workspace}>
      <header className={styles.header}>
        <div>
          <Typography.Title level={3}>
            {t(mode === "audit" ? "bknTrace.logs.auditTitle" : "bknTrace.logs.title")}
          </Typography.Title>
          <Typography.Text type="secondary">
            {t(mode === "audit" ? "bknTrace.logs.auditDescription" : "bknTrace.logs.description")}
          </Typography.Text>
        </div>
        <Button
          disabled={loading}
          aria-label={t("bknTrace.actions.refresh")}
          icon={<ReloadOutlined />}
          onClick={() => {
            if (profile)
              void load(
                profile,
                appliedFilters.current,
                pagination.page,
                pagination.pageSize,
                result?.count.accuracy === "exact"
                  ? undefined
                  : pageCursors.current[pagination.page],
              );
          }}
        >
          {t("bknTrace.actions.refresh")}
        </Button>
      </header>

      {error ? (
        <Alert
          message={error}
          showIcon
          type={auditNotConfigured || cursorStale ? "warning" : "error"}
          action={
            cursorStale ? (
              <Button
                disabled={loading}
                onClick={() => {
                  if (profile) void load(profile, appliedFilters.current, 1, pagination.pageSize);
                }}
              >
                {t("bknTrace.actions.restartQuery")}
              </Button>
            ) : undefined
          }
        />
      ) : null}
      {!error &&
      result?.sourceStatus.some((source) => source.reason === "audit_consumer_not_configured") ? (
        <Alert message={t("bknTrace.errors.auditNotConfigured")} showIcon type="warning" />
      ) : null}
      {hasIncompleteQuery(result?.sourceStatus) ? (
        <Alert message={t("bknTrace.logs.partialWarning")} showIcon type="warning" />
      ) : null}
      {hasHistoricalLogLoss(result?.sourceStatus) ? (
        <Alert message={t("bknTrace.logs.historyWarning")} showIcon type="warning" />
      ) : null}
      {result?.sourceStatus.some((source) => source.collectionStatus?.status === "degraded") ? (
        <Alert message={t("bknTrace.logs.collectionWarning")} showIcon type="warning" />
      ) : null}
      {associated ? (
        <div className={styles.sourceStrip}>
          <AssociatedScopeTag currentUser={runtimeConfig.currentUser} scope={appliedScope} t={t} />
        </div>
      ) : null}

      {profile?.globalLogSearch ? (
        <div className={styles.filterPanel}>
          <div className={styles.filterRow}>
            <DatePicker.RangePicker
              allowClear={false}
              onChange={(value) => {
                const [start, end] = value ?? [];
                if (start && end)
                  setFilters((current) => ({ ...current, timeRange: [start, end] }));
              }}
              placeholder={[t("bknTrace.logs.startTime"), t("bknTrace.logs.endTime")]}
              showTime
              value={filters.timeRange}
            />
            {mode !== "audit" ? (
              <Select
                allowClear
                onChange={(businessModule) => setFilters((value) => ({ ...value, businessModule }))}
                options={BUSINESS_MODULES.map((module) => ({
                  label: moduleLabel(module, t),
                  value: module,
                }))}
                placeholder={t("bknTrace.logs.modulePlaceholder")}
                value={filters.businessModule}
              />
            ) : null}
            <Select
              allowClear
              onChange={(outcome) => setFilters((value) => ({ ...value, outcome }))}
              options={AUDIT_OUTCOMES.map((outcome) => ({
                label: t(`bknTrace.logs.outcomes.${outcome}`),
                value: outcome,
              }))}
              placeholder={t("bknTrace.logs.outcomePlaceholder")}
              value={filters.outcome}
            />
            <Input
              allowClear
              onChange={(event) =>
                setFilters((value) => ({ ...value, actorId: event.target.value }))
              }
              onPressEnter={submit}
              placeholder={t("bknTrace.logs.actorPlaceholder")}
              value={filters.actorId}
            />
            {canEditUserTarget(associatedScope, profile, mode) ? (
              <Tooltip title={t("bknTrace.logs.targetUserHint")}>
                <Input
                  allowClear
                  aria-label={t("bknTrace.logs.targetUserPlaceholder")}
                  onChange={(event) =>
                    setFilters((value) => ({ ...value, targetUserId: event.target.value }))
                  }
                  onPressEnter={submit}
                  placeholder={t("bknTrace.logs.targetUserPlaceholder")}
                  value={filters.targetUserId}
                />
              </Tooltip>
            ) : null}
            <Space>
              <Button icon={<SearchOutlined />} onClick={submit} type="primary">
                {t("bknTrace.actions.query")}
              </Button>
              <Button onClick={reset}>{t("bknTrace.actions.reset")}</Button>
            </Space>
          </div>
        </div>
      ) : null}

      {loading && !result && !error ? <Spin /> : null}
      {!error && result ? (
        <>
          <div className={styles.resultSummary}>
            <Typography.Text>
              {!exactCount
                ? t("bknTrace.logs.resultCountUnknown")
                : t("bknTrace.logs.resultCount", { count: result.count.value })}
            </Typography.Text>
          </div>

          <Spin spinning={loading}>
            <Table
              className={styles.auditTable}
              columns={columns}
              dataSource={result.data}
              locale={{
                emptyText: t(
                  mode === "audit"
                    ? "bknTrace.logs.emptyAuditRange"
                    : associated
                      ? "bknTrace.logs.emptyAssociated"
                      : "bknTrace.logs.emptyRange",
                ),
              }}
              onRow={(record) => ({ onClick: () => setSelectedEventId(record.eventId) })}
              pagination={false}
              rowClassName={styles.clickableRow}
              rowKey="eventId"
              tableLayout="fixed"
            />
          </Spin>
          {exactCount ? (
            <TablePaginationBar
              current={pagination.page}
              onChange={changePage}
              pageSize={pagination.pageSize}
              pageSizeOptions={[20, 50, 100, 200]}
              showSizeChanger
              showTotal={(total) => t("common.total", { total })}
              total={result.count.value ?? 0}
              disabled={loading}
            />
          ) : (
            <div className={styles.cursorPagination}>
              <Space>
                <Button
                  disabled={loading || pagination.page <= 1}
                  onClick={() => changePage(pagination.page - 1, pagination.pageSize)}
                >
                  {t("bknTrace.logs.previousPage")}
                </Button>
                <Typography.Text>
                  {t("bknTrace.logs.currentPage", { page: pagination.page })}
                </Typography.Text>
                <Button
                  disabled={loading || !result.nextCursor}
                  onClick={() => changePage(pagination.page + 1, pagination.pageSize)}
                >
                  {t("bknTrace.logs.nextPage")}
                </Button>
              </Space>
              <Select
                aria-label={t("bknTrace.logs.pageSize")}
                disabled={loading}
                value={pagination.pageSize}
                options={[20, 50, 100, 200].map((size) => ({
                  value: size,
                  label: t("bknTrace.logs.rowsPerPage", { size }),
                }))}
                onChange={(size) => changePage(1, size)}
              />
            </div>
          )}
        </>
      ) : null}
      <LogDetailDrawer logId={selectedEventId} onClose={() => setSelectedEventId(undefined)} />
    </div>
  );
}

function ClampedText({ secondary, value }: { secondary?: string; value: string }) {
  const fullText = secondary && secondary !== value ? `${value}\n${secondary}` : value;
  return (
    <Tooltip title={fullText}>
      <span aria-label={fullText} className={styles.clampedCell}>
        <span>{value}</span>
        {secondary && secondary !== value ? (
          <span className={styles.technicalId}> · {secondary}</span>
        ) : null}
      </span>
    </Tooltip>
  );
}

function defaultFilters(mode: "audit" | "logs"): Filters {
  const end = dayjs();
  return {
    actorId: "",
    targetUserId: "",
    timeRange: [end.subtract(mode === "audit" ? 30 : 7, "day"), end],
  };
}

function readInitialFilters(mode: "audit" | "logs"): Filters {
  const defaults = defaultFilters(mode);
  const parameters = new URLSearchParams(window.location.search);
  const businessModule = parameters.get("business_module") ?? "";
  const outcome = parameters.get("outcome") ?? "";
  const timeFrom = dayjs(parameters.get("time_from"));
  const timeTo = dayjs(parameters.get("time_to"));
  const hasValidTimeRange = timeFrom.isValid() && timeTo.isValid() && !timeTo.isBefore(timeFrom);
  const exactActorMatch = parameters.get("actor_match") === EXACT_ACTOR_MATCH;
  const target = readAuditLogDrilldown(parameters);
  return {
    ...defaults,
    actorId:
      parameters.get("actor") ?? (!exactActorMatch ? parameters.get("actor_id") : null) ?? "",
    targetUserId: mode === "audit" && target.apiResourceType === "user" ? target.targetId : "",
    ...(BUSINESS_MODULES.includes(businessModule as BusinessModule)
      ? { businessModule: businessModule as BusinessModule }
      : {}),
    ...(AUDIT_OUTCOMES.includes(outcome as AuditOutcome)
      ? { outcome: outcome as AuditOutcome }
      : {}),
    ...(hasValidTimeRange ? { timeRange: [timeFrom, timeTo] } : {}),
  };
}

type AssociatedLogScope = {
  actorId: string;
  conversationId: string;
  requestId: string;
  targetId: string;
  targetType: string;
  traceId: string;
};

function canEditUserTarget(scope: AssociatedLogScope, access: TraceAccessProfile, mode: string) {
  return (
    mode === "audit" &&
    access.globalLogSearch &&
    (!scope.targetType || scope.targetType === "user") &&
    (!scope.targetId || scope.targetType === "user")
  );
}

function userTargetScope(
  scope: AssociatedLogScope,
  filters: Filters,
  access: TraceAccessProfile,
  mode: string,
) {
  if (!canEditUserTarget(scope, access, mode)) return scope;
  const targetId = filters.targetUserId.trim();
  return {
    ...scope,
    targetId,
    targetType: targetId ? "user" : scope.targetId ? "" : scope.targetType,
  };
}

function readAssociatedLogScope(): AssociatedLogScope {
  const parameters = new URLSearchParams(window.location.search);
  const target = readAuditLogDrilldown(parameters);
  const exactActorMatch = parameters.get("actor_match") === EXACT_ACTOR_MATCH;
  return {
    actorId: exactActorMatch ? (parameters.get("actor_id")?.trim() ?? "") : "",
    conversationId: parameters.get("conversation_id") ?? "",
    requestId: parameters.get("request_id") ?? "",
    targetId: target.targetId,
    targetType: target.apiResourceType,
    traceId: parameters.get("trace_id") ?? "",
  };
}

function syncFiltersToUrl(filters: Filters, scope: AssociatedLogScope) {
  const parameters = new URLSearchParams();
  if (scope.conversationId) parameters.set("conversation_id", scope.conversationId);
  if (scope.requestId) parameters.set("request_id", scope.requestId);
  if (scope.targetId) parameters.set("target_id", scope.targetId);
  if (scope.targetType) parameters.set("target_type", scope.targetType);
  if (scope.traceId) parameters.set("trace_id", scope.traceId);
  if (scope.actorId) {
    parameters.set("actor_id", scope.actorId);
    parameters.set("actor_match", EXACT_ACTOR_MATCH);
  }
  if (filters.businessModule) parameters.set("business_module", filters.businessModule);
  if (filters.actorId.trim()) parameters.set("actor", filters.actorId.trim());
  if (filters.outcome) parameters.set("outcome", filters.outcome);
  parameters.set("time_from", filters.timeRange[0].toISOString());
  parameters.set("time_to", filters.timeRange[1].toISOString());
  const query = parameters.toString();
  window.history.replaceState({}, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
}

type Translate = (key: string, options?: Record<string, unknown>) => string;

function AssociatedScopeTag({
  currentUser,
  scope,
  t,
}: {
  currentUser: { id?: string | null; name?: string | null };
  scope: AssociatedLogScope;
  t: Translate;
}) {
  if (scope.targetId) {
    const displayType = scope.targetType === "user" ? "user" : "resource";
    return (
      <>
        <Tag color="blue">
          <span>
            {t(
              displayType === "user"
                ? "bknTrace.logs.targetUserLabel"
                : "bknTrace.logs.associatedTarget.resource",
            )}
          </span>{" "}
          <span>
            {scope.targetType === "user"
              ? formatAuditUserDisplay({ currentUser, id: scope.targetId })
              : scope.targetId}
          </span>
        </Tag>
        {scope.actorId ? (
          <Tag color="blue">
            <span>{t("bknTrace.logs.actorPlaceholder")}</span>{" "}
            <span>{formatAuditUserDisplay({ currentUser, id: scope.actorId })}</span>
          </Tag>
        ) : null}
      </>
    );
  }
  if (scope.actorId) {
    return (
      <Tag color="blue">
        <span>{t("bknTrace.logs.actorPlaceholder")}</span>{" "}
        <span>{formatAuditUserDisplay({ currentUser, id: scope.actorId })}</span>
      </Tag>
    );
  }
  return <Tag color="blue">{scope.conversationId || scope.traceId || scope.requestId}</Tag>;
}

function hasIncompleteQuery(sources: LogListResult["sourceStatus"] | undefined) {
  return (
    sources?.some((source) => source.status === "unavailable" || source.status === "degraded") ??
    false
  );
}

function hasHistoricalLogLoss(sources: LogListResult["sourceStatus"] | undefined) {
  return (
    sources?.some(
      (source) =>
        source.collectionStatus?.historicalGap === true || (source.droppedRecords ?? 0) > 0,
    ) ?? false
  );
}

function canSearchLogs(profile: TraceAccessProfile, scope: AssociatedLogScope) {
  return (
    profile.globalLogSearch ||
    (profile.businessProvenanceOwn &&
      Boolean(scope.conversationId || scope.requestId || scope.traceId))
  );
}

function formatTime(value?: string) {
  if (!value) return "-";
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? value : date.toLocaleString();
}

function moduleLabel(
  module: string,
  t: (key: string, options?: Record<string, unknown>) => string,
) {
  return BUSINESS_MODULES.includes(module as BusinessModule)
    ? t(`bknTrace.logs.modules.${module}`)
    : module;
}

function outcomeColor(outcome: AuditOutcome) {
  if (outcome === "success") return "green";
  if (outcome === "failure" || outcome === "denied") return "red";
  if (outcome === "unknown") return "default";
  return "orange";
}
