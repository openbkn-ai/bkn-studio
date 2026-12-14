/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  Alert,
  Button,
  Descriptions,
  Empty,
  Modal,
  Progress,
  Segmented,
  Space,
  Spin,
  Table,
  Tag,
  Typography,
} from "antd";
import axios from "axios";
import type { ColumnsType } from "antd/es/table";
import type { ReactNode } from "react";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { TFunction } from "i18next";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { formatDateTime, formatFileSize, formatNumber } from "@/framework/i18n/format";
import styles from "@/modules/bkn-trace/scenes/ObservabilityWorkspace.module.css";
import {
  ARCHIVE_HISTORY_PAGE_SIZE,
  BUSINESS_MODULES,
  createArchive,
  downloadArchive,
  getArchiveHistory,
  getArchiveOverview,
  getArchiveRunBatches,
  getArchiveRunHistory,
  getArchiveRunResult,
  isArchiveRunActive,
  listArchiveJobs,
  listRetainedInteractions,
  listRunRetainedInteractions,
  RETAINED_PAGE_SIZE,
  listLogPolicies,
  listLogSources,
  retryArchiveCleanup,
  type ArchiveHistoryFilter,
  type ArchiveHistoryPage,
  type ArchiveHistoryRun,
  type ArchiveRunHistoryPage,
  type ArchiveJob,
  type ArchiveKind,
  type ArchiveOverview,
  type ArchiveRun,
  type RetainedPage,
  type BusinessModule,
  type RetainedInteraction,
  type LogPolicy,
  type LogSourceStatus,
} from "@/modules/bkn-trace/services/observability.service";
import {
  changeTraceEvidenceConfiguration,
  getAccessProfile,
  getTraceEvidenceConfiguration,
  getTraceEvidenceOperation,
  type CapturePolicyConfiguration,
  type CapturePolicyOperation,
} from "@/modules/bkn-trace/services/trace.service";

type StorageRow = {
  dataKind: string;
  description: string;
  key: string;
  retention?: number;
  status: "known" | "unknown";
};
type SourceLoadState = "loaded" | "not_requested" | "unavailable";
type ModuleSourceRow = {
  module: BusinessModule;
  sourceIds: string[];
  status: "integrated" | "not_integrated";
};

const SHARED_LOG_SOURCE_ID = "otel-runtime";
const MANAGEMENT_AUDIT_SOURCE_ID = "audit-ledger";

export function ObservabilitySettingsScene() {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const [sources, setSources] = useState<LogSourceStatus[]>([]);
  const [sourceLoadState, setSourceLoadState] = useState<SourceLoadState>("not_requested");
  const [policies, setPolicies] = useState<LogPolicy[]>([]);
  const [archives, setArchives] = useState<ArchiveOverview[]>([]);
  const [archiveJobs, setArchiveJobs] = useState<ArchiveJob[]>([]);
  const [archiveHistoryUnavailable, setArchiveHistoryUnavailable] = useState<ArchiveKind[]>([]);
  const [refreshingArchives, setRefreshingArchives] = useState(false);
  const [archiveFilter, setArchiveFilter] = useState<ArchiveHistoryFilter>("all");
  const [archivePage, setArchivePage] = useState(1);
  const [historyResult, setHistoryResult] = useState<{
    filter: ArchiveHistoryFilter;
    page: number;
    runs?: ArchiveRunHistoryPage | null;
    data?: ArchiveHistoryPage | null;
  }>();
  const [historyFailure, setHistoryFailure] = useState<{
    filter: ArchiveHistoryFilter;
    page: number;
  }>();
  const unavailableHistory = useRef({ runs: false, batches: false });

  const [selectedRun, setSelectedRun] = useState<ArchiveHistoryRun>();
  const [batchPage, setBatchPage] = useState(1);
  const [batchRequest, setBatchRequest] = useState(0);
  const [batchResult, setBatchResult] = useState<{
    run: ArchiveHistoryRun;
    page: number;
    request: number;
    data?: ArchiveHistoryPage;
    failed?: boolean;
  }>();

  const [retryingJob, setRetryingJob] = useState<string>();
  const [archiveManage, setArchiveManage] = useState(false);
  const [capturePolicy, setCapturePolicy] = useState<CapturePolicyConfiguration>();
  const [capturePolicyOperation, setCapturePolicyOperation] = useState<CapturePolicyOperation>();
  const [capturePolicyUnavailable, setCapturePolicyUnavailable] = useState(false);
  const [capturePolicyOperationUnavailable, setCapturePolicyOperationUnavailable] = useState(false);
  const [capturePolicyWrite, setCapturePolicyWrite] = useState(false);
  const [pollingOperationId, setPollingOperationId] = useState<string>();
  const [loading, setLoading] = useState(true);
  const [denied, setDenied] = useState(false);
  const [error, setError] = useState<string>();

  useEffect(() => {
    if (!archiveManage || loading || refreshingArchives) return;
    let active = true;
    const request = { filter: archiveFilter, page: archivePage };
    const load = async () => {
      const unavailable = unavailableHistory.current;
      const runs = unavailable.runs ? null : await getArchiveRunHistory(archiveFilter, archivePage);
      if (!active) return;
      if (runs === null) unavailable.runs = true;
      const data = runs
        ? undefined
        : unavailable.batches
          ? null
          : await getArchiveHistory(archiveFilter, archivePage);
      if (!active) return;
      if (data === null) unavailable.batches = true;
      setHistoryFailure(undefined);
      const lastPage = Math.max(
        1,
        Math.ceil(((runs ?? data)?.total ?? 0) / ARCHIVE_HISTORY_PAGE_SIZE),
      );
      if (archivePage > lastPage) {
        setArchivePage(lastPage);
        return;
      }
      setHistoryResult({ ...request, runs, data });
    };
    void load().catch(() => {
      if (active) setHistoryFailure(request);
    });
    return () => {
      active = false;
    };
  }, [archiveManage, archiveFilter, archivePage, archiveJobs, loading, refreshingArchives]);

  const sameFilterHistory = historyResult?.filter === archiveFilter ? historyResult : undefined;
  const currentHistory = sameFilterHistory?.page === archivePage ? sameFilterHistory : undefined;
  const historyFailed =
    historyFailure?.filter === archiveFilter && historyFailure.page === archivePage;
  const displayedHistory = historyFailed ? sameFilterHistory : currentHistory;
  const historyPage = displayedHistory?.data;
  const runHistory = displayedHistory?.runs;
  const showRunHistory = Boolean(
    runHistory ?? (!currentHistory && !historyFailed && historyResult?.runs),
  );
  const historyTotal = (sameFilterHistory?.runs ?? sameFilterHistory?.data)?.total;
  const displayedArchivePage = displayedHistory?.page ?? archivePage;
  const legacyJobs = archiveJobs
    .filter((job) => archiveFilter === "all" || job.kind === archiveFilter)
    .sort(
      (left, right) => Number(archiveNeedsAttention(right)) - Number(archiveNeedsAttention(left)),
    );
  const visibleHistory = historyPage?.items ?? (historyPage === null ? legacyJobs : []);
  const historyLoading = archiveManage && !loading && !currentHistory && !historyFailed;

  useEffect(() => {
    if (!selectedRun) return;
    let active = true;
    const request = { run: selectedRun, page: batchPage, request: batchRequest };
    void getArchiveRunBatches(selectedRun, batchPage).then(
      (data) => {
        if (active) setBatchResult({ ...request, data });
      },
      () => {
        if (active) setBatchResult({ ...request, failed: true });
      },
    );
    return () => {
      active = false;
    };
  }, [selectedRun, batchPage, batchRequest, archiveJobs]);

  useEffect(() => {
    let active = true;
    getAccessProfile()
      .then(async (profile) => {
        if (
          !profile.globalLogSearch &&
          !profile.logPolicyRead &&
          !profile.traceEvidenceConfigurationRead
        ) {
          if (active) {
            setDenied(true);
            setLoading(false);
          }
          return;
        }
        setArchiveManage(profile.observabilityArchiveManage);
        setCapturePolicyWrite(profile.traceEvidenceConfigurationWrite);
        const [
          sourceResult,
          policyResult,
          logArchiveResult,
          traceArchiveResult,
          logJobsResult,
          traceJobsResult,
          capturePolicyResult,
        ] = await Promise.allSettled([
          profile.globalLogSearch ? listLogSources() : Promise.resolve([]),
          profile.logPolicyRead ? listLogPolicies() : Promise.resolve([]),
          profile.observabilityArchiveManage
            ? getArchiveOverview("log")
            : Promise.resolve<ArchiveOverview | undefined>(undefined),
          profile.observabilityArchiveManage
            ? getArchiveOverview("trace")
            : Promise.resolve<ArchiveOverview | undefined>(undefined),
          profile.observabilityArchiveManage
            ? listArchiveJobs("log")
            : Promise.resolve<ArchiveJob[]>([]),
          profile.observabilityArchiveManage
            ? listArchiveJobs("trace")
            : Promise.resolve<ArchiveJob[]>([]),
          profile.traceEvidenceConfigurationRead
            ? getTraceEvidenceConfiguration()
            : Promise.resolve<CapturePolicyConfiguration | undefined>(undefined),
        ]);
        if (!active) return;
        if (sourceResult.status === "fulfilled") {
          setSources(sourceResult.value);
          setSourceLoadState(profile.globalLogSearch ? "loaded" : "not_requested");
        } else {
          setSourceLoadState("unavailable");
        }
        if (policyResult.status === "fulfilled") setPolicies(policyResult.value);
        const archiveData = [logArchiveResult, traceArchiveResult].flatMap((result) =>
          result.status === "fulfilled" && result.value ? [result.value] : [],
        );
        setArchives(archiveData);
        setArchiveHistoryUnavailable([
          ...(logJobsResult.status === "rejected" ? ["log" as const] : []),
          ...(traceJobsResult.status === "rejected" ? ["trace" as const] : []),
        ]);
        setArchiveJobs([
          ...(logJobsResult.status === "fulfilled" ? logJobsResult.value : []),
          ...(traceJobsResult.status === "fulfilled" ? traceJobsResult.value : []),
        ]);
        if (capturePolicyResult.status === "fulfilled" && capturePolicyResult.value) {
          setCapturePolicy(capturePolicyResult.value);
          setCapturePolicyUnavailable(false);
          if (capturePolicyResult.value.activeOperationId) {
            setPollingOperationId(capturePolicyResult.value.activeOperationId);
            const operationResult = await Promise.allSettled([
              getTraceEvidenceOperation(capturePolicyResult.value.activeOperationId),
            ]);
            if (!active) return;
            if (operationResult[0]?.status === "fulfilled") {
              setCapturePolicyOperation(operationResult[0].value);
              if (isSettledCapturePolicy(capturePolicyResult.value, operationResult[0].value))
                setPollingOperationId(undefined);
              setCapturePolicyOperationUnavailable(false);
            } else {
              setCapturePolicyOperation(undefined);
              setCapturePolicyOperationUnavailable(true);
            }
          } else {
            setCapturePolicyOperation(undefined);
            setCapturePolicyOperationUnavailable(false);
          }
        } else if (profile.traceEvidenceConfigurationRead) {
          setCapturePolicy(undefined);
          setCapturePolicyOperation(undefined);
          setCapturePolicyUnavailable(true);
          setCapturePolicyOperationUnavailable(false);
        }
        if (sourceResult.status === "rejected" || policyResult.status === "rejected")
          setError(t("bknTrace.errors.queryFailed"));
        setLoading(false);
      })
      .catch(() => {
        if (active) {
          setError(t("bknTrace.errors.accessProfileFailed"));
          setLoading(false);
        }
      });
    return () => {
      active = false;
    };
  }, [t]);

  // A background archive keeps running after the page closes; while one is
  // active, refresh its overview and job list so progress stays current.
  const activeArchiveKinds = archives
    .filter((archive) => isArchiveRunActive(archive.currentRun))
    .map((archive) => archive.kind)
    .join(",");
  useEffect(() => {
    if (!activeArchiveKinds || refreshingArchives) return;
    let inFlight = false;
    const timer = window.setInterval(() => {
      // Skip a tick while the previous refresh is still pending on a slow network.
      if (inFlight) return;
      inFlight = true;
      void Promise.allSettled(
        (activeArchiveKinds.split(",") as ArchiveKind[]).map((kind) =>
          refreshArchive(kind, setArchives, setArchiveJobs, setArchiveHistoryUnavailable, {
            keepOnFailure: true,
          }),
        ),
      ).finally(() => {
        inFlight = false;
      });
    }, ARCHIVE_POLL_INTERVAL_MS);
    return () => window.clearInterval(timer);
  }, [activeArchiveKinds, refreshingArchives]);

  useEffect(() => {
    if (!pollingOperationId) return;
    let active = true;
    let timer: number;
    let consecutiveFailures = 0;
    const poll = async () => {
      let terminal = false;
      const [operationResult, configurationResult] = await Promise.allSettled([
        getTraceEvidenceOperation(pollingOperationId),
        getTraceEvidenceConfiguration(),
      ]);
      if (!active) return;
      if (operationResult.status === "fulfilled") {
        setCapturePolicyOperation(operationResult.value);
        setCapturePolicyOperationUnavailable(false);
      } else {
        setCapturePolicyOperation(undefined);
        setCapturePolicyOperationUnavailable(true);
      }
      if (configurationResult.status === "fulfilled") {
        setCapturePolicy(configurationResult.value);
        setCapturePolicyUnavailable(false);
        terminal =
          operationResult.status === "fulfilled"
            ? isSettledCapturePolicy(configurationResult.value, operationResult.value)
            : !configurationResult.value.activeOperationId;
      } else {
        setCapturePolicyUnavailable(true);
      }
      consecutiveFailures =
        operationResult.status === "rejected" || configurationResult.status === "rejected"
          ? consecutiveFailures + 1
          : 0;
      if (terminal || consecutiveFailures >= 5) setPollingOperationId(undefined);
      else timer = window.setTimeout(() => void poll(), 2000);
    };
    timer = window.setTimeout(() => void poll(), 2000);
    return () => {
      active = false;
      window.clearTimeout(timer);
    };
  }, [pollingOperationId]);

  const moduleSources = useMemo<ModuleSourceRow[]>(
    () =>
      sourceLoadState === "loaded"
        ? BUSINESS_MODULES.map((module) => {
            const directSourceIds = sources
              .filter(
                (source) =>
                  source.coveredModules.includes(module) && source.status !== "not_integrated",
              )
              .map((source) => source.sourceId);
            const sharedSourceIds =
              module === "observability"
                ? []
                : sources
                    .filter(
                      (source) =>
                        source.sourceId === SHARED_LOG_SOURCE_ID &&
                        source.status !== "not_integrated",
                    )
                    .map((source) => source.sourceId);
            const maintenanceSourceIds =
              module === "observability"
                ? sources
                    .filter(
                      (source) =>
                        source.sourceId === MANAGEMENT_AUDIT_SOURCE_ID &&
                        source.status !== "not_integrated",
                    )
                    .map((source) => source.sourceId)
                : [];
            const sourceIds = [
              ...new Set([...directSourceIds, ...sharedSourceIds, ...maintenanceSourceIds]),
            ];
            return {
              module,
              sourceIds,
              status: sourceIds.length ? "integrated" : "not_integrated",
            };
          })
        : [],
    [sourceLoadState, sources],
  );

  const overview = useMemo(
    () => ({
      integrated: moduleSources.filter((source) => source.status === "integrated").length,
      notIntegrated: moduleSources.filter((source) => source.status === "not_integrated").length,
    }),
    [moduleSources],
  );

  const sourceColumns: ColumnsType<ModuleSourceRow> = [
    {
      dataIndex: "module",
      key: "module",
      title: t("bknTrace.settings.columns.module"),
      render: (module: BusinessModule) => t(`bknTrace.logs.modules.${module}`),
    },
    {
      dataIndex: "sourceIds",
      key: "sourceIds",
      title: t("bknTrace.settings.independentQuerySource"),
      render: (sourceIds: string[]) =>
        sourceIds.length
          ? sourceIds
              .map((sourceId) =>
                t(`bknTrace.settings.sourceLabels.${sourceId}`, { defaultValue: sourceId }),
              )
              .join("、")
          : t("bknTrace.settings.sourceNotIntegrated"),
    },
    {
      dataIndex: "status",
      key: "status",
      title: t("bknTrace.settings.integrationStatus"),
      render: (value: ModuleSourceRow["status"]) => (
        <Tag color={value === "integrated" ? "green" : "default"}>
          {t(`bknTrace.settings.integration.${value}`)}
        </Tag>
      ),
    },
  ];

  const storageRows = useMemo<StorageRow[]>(() => {
    const retention = (category: LogPolicy["category"]) =>
      policies.find((policy) => policy.category === category)?.retentionDays;
    return [
      {
        dataKind: t("bknTrace.settings.storage.runtimeLogs"),
        description: t("bknTrace.settings.storage.defaultValue"),
        key: "runtime",
        retention: retention("runtime.business"),
        status: retention("runtime.business") === undefined ? "unknown" : "known",
      },
      {
        dataKind: t("bknTrace.settings.storage.auditLogs"),
        description: t("bknTrace.settings.storage.defaultValue"),
        key: "audit",
        retention: retention("audit.admin"),
        status: retention("audit.admin") === undefined ? "unknown" : "known",
      },
    ];
  }, [policies, t]);

  const storageColumns: ColumnsType<StorageRow> = [
    { dataIndex: "dataKind", key: "dataKind", title: t("bknTrace.settings.columns.dataKind") },
    {
      key: "retention",
      title: t("bknTrace.settings.columns.retention"),
      render: (_, row) =>
        row.retention === undefined
          ? t("bknTrace.settings.notReturned")
          : `${row.retention} ${t("bknTrace.settings.days")}`,
    },
    {
      dataIndex: "description",
      key: "description",
      title: t("bknTrace.settings.columns.description"),
    },
    {
      dataIndex: "status",
      key: "status",
      title: t("bknTrace.settings.columns.status"),
      render: (value: StorageRow["status"]) => (
        <Tag color={value === "known" ? "green" : "default"}>
          {t(`bknTrace.settings.status.${value}`)}
        </Tag>
      ),
    },
  ];

  if (loading) return <Spin />;
  if (denied) return <Alert message={t("bknTrace.errors.accessDenied")} showIcon type="warning" />;
  const batchColumns = (detail: boolean): ColumnsType<ArchiveJob> => [
    {
      title: t("bknTrace.settings.archive.jobKind"),
      dataIndex: "kind",
      key: "kind",
      width: 96,
      render: (kind: ArchiveKind) => t(`bknTrace.settings.archive.kinds.${kind}`),
    },
    {
      title: t(
        detail ? "bknTrace.settings.archive.historyBatch" : "bknTrace.settings.archive.jobRange",
      ),
      key: "range",
      render: (_, job) =>
        detail
          ? (job.batchProgress?.batch_number ?? "—")
          : `${job.range.from || "-"} ~ ${job.range.to}`,
    },
    {
      title: t("bknTrace.settings.archive.jobCount"),
      dataIndex: "candidateCount",
      key: "candidateCount",
      width: 100,
    },
    {
      title: t("bknTrace.settings.archive.jobStatus"),
      dataIndex: "status",
      key: "status",
      render: (_: ArchiveJob["status"], job) => (
        <ArchiveJobStatus job={job} showRunProgress={!detail} />
      ),
    },
    {
      title: t("bknTrace.settings.archive.jobAction"),
      key: "action",
      width: 140,
      render: (_, job) => (
        <>
          {job.status === "completed" || job.status === "cleanup_incomplete" ? (
            <Button
              size="small"
              onClick={() => {
                void downloadArchiveBundle(job).catch(() =>
                  message.error(t("bknTrace.settings.archive.actionFailed")),
                );
              }}
            >
              {t("bknTrace.settings.archive.download")}
            </Button>
          ) : null}
          {job.status === "cleanup_incomplete" && !job.batchProgress?.blocked ? (
            <Button
              size="small"
              loading={retryingJob === job.id}
              disabled={
                Boolean(retryingJob) ||
                archiveHistoryUnavailable.includes(job.kind) ||
                isArchiveRunActive(
                  archives.find((archive) => archive.kind === job.kind)?.currentRun,
                )
              }
              onClick={() => {
                setRetryingJob(job.id);
                void retryArchiveCleanup(job.id)
                  .catch(() => message.error(t("bknTrace.settings.archive.actionUnconfirmed")))
                  .finally(async () => {
                    await refreshArchive(
                      job.kind,
                      setArchives,
                      setArchiveJobs,
                      setArchiveHistoryUnavailable,
                    );
                    setRetryingJob(undefined);
                  });
              }}
            >
              {t("bknTrace.settings.archive.retryCleanup")}
            </Button>
          ) : null}
        </>
      ),
    },
  ];
  const currentBatch =
    batchResult?.run === selectedRun &&
    batchResult?.page === batchPage &&
    batchResult.request === batchRequest
      ? batchResult
      : undefined;

  return (
    <div className={styles.workspace}>
      <header className={styles.header}>
        <div>
          <Typography.Title level={3}>{t("bknTrace.settings.title")}</Typography.Title>
          <Typography.Text type="secondary">{t("bknTrace.settings.description")}</Typography.Text>
        </div>
      </header>
      {error ? <Alert message={error} showIcon type="error" /> : null}

      {capturePolicy || capturePolicyUnavailable ? (
        <CapturePolicySection
          configuration={capturePolicy}
          operation={capturePolicyOperation}
          operationUnavailable={capturePolicyOperationUnavailable}
          unavailable={capturePolicyUnavailable}
          canWrite={capturePolicyWrite}
          onChange={async (desiredState, expectedRevision) => {
            const configuration = await changeTraceEvidenceConfiguration(
              desiredState,
              expectedRevision,
            );
            setCapturePolicy(configuration);
            setCapturePolicyOperation(undefined);
            setCapturePolicyOperationUnavailable(false);
            setPollingOperationId(configuration.activeOperationId);
          }}
        />
      ) : null}

      {sourceLoadState === "loaded" ? (
        <>
          <SettingsSection title={t("bknTrace.settings.overview")}>
            <div className={styles.metricGrid}>
              <Metric
                label={t("bknTrace.settings.metrics.integrated")}
                value={overview.integrated}
              />
              <Metric
                label={t("bknTrace.settings.metrics.notIntegrated")}
                value={overview.notIntegrated}
              />
            </div>
          </SettingsSection>

          <SettingsSection title={t("bknTrace.settings.sources")}>
            <Table
              columns={sourceColumns}
              dataSource={moduleSources}
              pagination={false}
              rowKey="module"
              tableLayout="fixed"
            />
          </SettingsSection>
        </>
      ) : null}

      <SettingsSection title={t("bknTrace.settings.storageRetention")}>
        <div className={styles.storageSummary}>
          <Typography.Text strong>{t("bknTrace.settings.storage.archiveTarget")}</Typography.Text>
          {archiveManage ? (
            <div className={styles.storageStatuses}>
              {(["log", "trace"] as const).map((kind) => {
                const status = archives.find((archive) => archive.kind === kind)?.storageStatus;
                return (
                  <span className={styles.statusPair} key={kind}>
                    <Typography.Text>
                      {t(`bknTrace.settings.archive.kinds.${kind}`)}
                    </Typography.Text>
                    <Tag
                      color={
                        status === "ready"
                          ? "success"
                          : status === "unavailable"
                            ? "error"
                            : undefined
                      }
                    >
                      {t(`bknTrace.settings.storage.archiveStatuses.${status ?? "unknown"}`)}
                    </Tag>
                  </span>
                );
              })}
            </div>
          ) : (
            <Typography.Text type="secondary">
              {t("bknTrace.settings.storage.archiveStatusDenied")}
            </Typography.Text>
          )}
        </div>
        <Table
          columns={storageColumns}
          dataSource={storageRows}
          pagination={false}
          rowKey="key"
          tableLayout="fixed"
        />
      </SettingsSection>

      <SettingsSection title={t("bknTrace.settings.archive.title")}>
        <div className={styles.archiveGrid}>
          <ArchivePanel
            archive={archives.find((archive) => archive.kind === "log")}
            canManage={archiveManage}
            blockedByCleanup={archiveJobs.some(
              (job) => job.kind === "log" && job.status === "cleanup_incomplete",
            )}
            historyUnavailable={archiveHistoryUnavailable.includes("log")}
            kind="log"
            onSettled={(kind) =>
              refreshArchive(kind, setArchives, setArchiveJobs, setArchiveHistoryUnavailable)
            }
          />
          <ArchivePanel
            archive={archives.find((archive) => archive.kind === "trace")}
            canManage={archiveManage}
            blockedByCleanup={archiveJobs.some(
              (job) => job.kind === "trace" && job.status === "cleanup_incomplete",
            )}
            historyUnavailable={archiveHistoryUnavailable.includes("trace")}
            kind="trace"
            onSettled={(kind) =>
              refreshArchive(kind, setArchives, setArchiveJobs, setArchiveHistoryUnavailable)
            }
          />
        </div>
      </SettingsSection>

      <SettingsSection title={t("bknTrace.settings.recentArchives")}>
        {archiveManage ? (
          <Space wrap>
            <Segmented<ArchiveHistoryFilter>
              aria-label={t("bknTrace.settings.archive.historyFilter")}
              value={archiveFilter}
              onChange={(kind) => {
                setArchiveFilter(kind);
                setArchivePage(1);
              }}
              options={[
                { value: "all", label: t("bknTrace.settings.archive.historyAllKinds") },
                { value: "log", label: t("bknTrace.settings.archive.kinds.log") },
                { value: "trace", label: t("bknTrace.settings.archive.kinds.trace") },
              ]}
            />
            <Button
              loading={refreshingArchives}
              disabled={refreshingArchives}
              onClick={() => {
                setRefreshingArchives(true);
                void Promise.allSettled(
                  (["log", "trace"] as const).map((kind) =>
                    refreshArchive(kind, setArchives, setArchiveJobs, setArchiveHistoryUnavailable),
                  ),
                ).finally(() => setRefreshingArchives(false));
              }}
            >
              {t("bknTrace.settings.archive.refresh")}
            </Button>
          </Space>
        ) : null}
        {archiveHistoryUnavailable.map((kind) => (
          <Alert
            key={kind}
            type="warning"
            showIcon
            message={t("bknTrace.settings.archive.historyUnavailable", {
              kind: t(`bknTrace.settings.archive.kinds.${kind}`),
            })}
          />
        ))}
        {historyPage === null ? (
          <Typography.Text type="secondary">
            {t("bknTrace.settings.archive.historyLimited")}
          </Typography.Text>
        ) : null}
        {historyFailed ? (
          <Alert
            type="warning"
            showIcon
            message={t("bknTrace.settings.archive.historyPageUnavailable")}
          />
        ) : null}
        {showRunHistory ? (
          <Table<ArchiveHistoryRun>
            loading={historyLoading}
            rowKey={(run) => `${run.kind}:${run.id}`}
            dataSource={runHistory?.items ?? []}
            pagination={{
              current: displayedArchivePage,
              pageSize: ARCHIVE_HISTORY_PAGE_SIZE,
              total: historyTotal ?? 0,
              showSizeChanger: false,
              onChange: setArchivePage,
            }}
            columns={[
              {
                title: t("bknTrace.settings.archive.jobKind"),
                key: "kind",
                render: (_, run) => t(`bknTrace.settings.archive.kinds.${run.kind}`),
              },
              {
                title: t("bknTrace.settings.archive.run.fields.startedAt"),
                key: "started",
                render: (_, run) => formatArchiveDateTime(run.started_at),
              },
              {
                title: t("bknTrace.settings.archive.historyCutoff"),
                key: "cutoff",
                render: (_, run) => formatArchiveDateTime(run.cutoff_at),
              },
              {
                title: t("bknTrace.settings.archive.run.fields.status"),
                key: "status",
                render: (_, run) =>
                  run.pending_cleanup
                    ? t("bknTrace.settings.archive.run.fields.pendingCleanup")
                    : t(`bknTrace.settings.archive.run.statuses.${run.status}`),
              },
              {
                title: t("bknTrace.settings.archive.run.fields.processed"),
                key: "cleaned",
                render: (_, run) => formatNumber(run.cleaned_count),
              },
              {
                title: t("bknTrace.settings.archive.historyBatchCount"),
                key: "batches",
                render: (_, run) => formatNumber(run.batch_count),
              },
              {
                title: t("bknTrace.settings.archive.jobAction"),
                key: "action",
                render: (_, run) => (
                  <Button
                    size="small"
                    disabled={!run.batch_count}
                    onClick={() => {
                      setBatchPage(1);
                      setSelectedRun(run);
                    }}
                  >
                    {t("bknTrace.settings.archive.historyViewBatches")}
                  </Button>
                ),
              },
            ]}
          />
        ) : visibleHistory.length || historyLoading ? (
          <Table
            loading={historyLoading}
            pagination={
              historyTotal !== undefined
                ? {
                    current: displayedArchivePage,
                    pageSize: ARCHIVE_HISTORY_PAGE_SIZE,
                    total: historyTotal,
                    showSizeChanger: false,
                    onChange: setArchivePage,
                  }
                : false
            }
            rowKey="id"
            dataSource={visibleHistory}
            columns={batchColumns(false)}
          />
        ) : !historyFailed && archiveHistoryUnavailable.length === 0 ? (
          <Empty
            description={t("bknTrace.settings.archive.noHistory")}
            image={Empty.PRESENTED_IMAGE_SIMPLE}
          />
        ) : null}
      </SettingsSection>
      <Modal
        open={Boolean(selectedRun)}
        onCancel={() => setSelectedRun(undefined)}
        title={t("bknTrace.settings.archive.historyViewBatches")}
        footer={null}
        width={900}
      >
        {selectedRun ? (
          <Typography.Paragraph type="secondary">
            {t(`bknTrace.settings.archive.kinds.${selectedRun.kind}`)}
            {" · "}
            {t("bknTrace.settings.archive.historyCutoff")}{" "}
            {formatArchiveDateTime(selectedRun.cutoff_at)}
          </Typography.Paragraph>
        ) : null}
        {currentBatch?.failed ? (
          <Alert
            type="warning"
            showIcon
            message={t("bknTrace.settings.archive.historyPageUnavailable")}
            action={
              <Button size="small" onClick={() => setBatchRequest((value) => value + 1)}>
                {t("bknTrace.settings.archive.run.retryLoad")}
              </Button>
            }
          />
        ) : null}
        <Table<ArchiveJob>
          rowKey="id"
          columns={batchColumns(true)}
          dataSource={currentBatch?.data?.items ?? []}
          loading={Boolean(selectedRun) && !currentBatch}
          pagination={{
            current: batchPage,
            pageSize: ARCHIVE_HISTORY_PAGE_SIZE,
            total:
              batchResult?.run === selectedRun
                ? (batchResult?.data?.total ?? selectedRun?.batch_count ?? 0)
                : (selectedRun?.batch_count ?? 0),
            showSizeChanger: false,
            onChange: setBatchPage,
          }}
        />
      </Modal>
    </div>
  );
}

async function downloadArchiveBundle(job: ArchiveJob) {
  const { content, fileName } = await downloadArchive(job.id);
  const url = URL.createObjectURL(content);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName || `archive-${job.kind}-${job.id}.jsonl`;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 0);
}

async function refreshArchive(
  kind: ArchiveKind,
  setArchives: (
    value: ArchiveOverview[] | ((previous: ArchiveOverview[]) => ArchiveOverview[]),
  ) => void,
  setJobs: (value: ArchiveJob[] | ((previous: ArchiveJob[]) => ArchiveJob[])) => void,
  setUnavailable: (value: ArchiveKind[] | ((previous: ArchiveKind[]) => ArchiveKind[])) => void,
  { keepOnFailure = false }: { keepOnFailure?: boolean } = {},
) {
  const [overview, jobs] = await Promise.allSettled([
    getArchiveOverview(kind),
    listArchiveJobs(kind),
  ]);
  // Background polling keeps the last known state through a transient
  // failure, so one failed request neither hides progress nor stops polling.
  if (keepOnFailure && (overview.status === "rejected" || jobs.status === "rejected")) {
    if (overview.status === "fulfilled") {
      setArchives((previous) => [...previous.filter((item) => item.kind !== kind), overview.value]);
    }
    if (jobs.status === "fulfilled") {
      setJobs((previous) => [...previous.filter((job) => job.kind !== kind), ...jobs.value]);
    }
    return;
  }
  setArchives((previous) => [
    ...previous.filter((item) => item.kind !== kind),
    ...(overview.status === "fulfilled" ? [overview.value] : []),
  ]);
  setUnavailable((previous) => [
    ...previous.filter((item) => item !== kind),
    ...(jobs.status === "rejected" ? [kind] : []),
  ]);
  if (jobs.status === "fulfilled") {
    setJobs((previous) => [...previous.filter((job) => job.kind !== kind), ...jobs.value]);
  }
}

function archiveNeedsAttention(job: ArchiveJob): boolean {
  return job.status === "cleanup_incomplete" || Boolean(job.batchProgress?.blocked);
}

function formatArchiveAmount(value: number, unit: string, t: TFunction): string {
  if (unit === "bytes") return formatFileSize(value);
  if (unit === "rows") return t("bknTrace.settings.archive.recordCount", { count: value });
  return formatNumber(value);
}

function ArchiveJobStatus({ job, showRunProgress }: { job: ArchiveJob; showRunProgress: boolean }) {
  const { t } = useTranslation();
  const progress = job.batchProgress;
  const blocked = progress?.blocked;
  return (
    <div>
      <Typography.Text>
        {t(
          blocked
            ? "bknTrace.settings.archive.blocked"
            : `bknTrace.settings.archive.statuses.${job.status}`,
        )}
      </Typography.Text>
      {progress && showRunProgress ? (
        <Typography.Paragraph type="secondary">
          {t(
            progress.run_complete
              ? "bknTrace.settings.archive.runComplete"
              : "bknTrace.settings.archive.runIncomplete",
            {
              cleaned: formatNumber(progress.cleaned_in_run),
              remaining: formatNumber(progress.remaining_at_selection),
            },
          )}
        </Typography.Paragraph>
      ) : null}
      {blocked ? (
        <>
          <Typography.Paragraph>
            {t(
              blocked.at_least
                ? "bknTrace.settings.archive.blockedDetailsAtLeast"
                : "bknTrace.settings.archive.blockedDetails",
              {
                interaction: blocked.interaction_id,
                actual: formatArchiveAmount(blocked.actual, blocked.unit, t),
                limit: formatArchiveAmount(blocked.limit, blocked.unit, t),
              },
            )}
          </Typography.Paragraph>
          <Typography.Text type="secondary">
            {t("bknTrace.settings.archive.blockedAdvice")}
          </Typography.Text>
        </>
      ) : job.status === "cleanup_incomplete" ? (
        <Typography.Paragraph type="secondary">
          {t("bknTrace.settings.archive.cleanupAdvice")}
        </Typography.Paragraph>
      ) : null}
    </div>
  );
}

function formatArchiveDateTime(value: string | null | undefined) {
  return formatDateTime(value, {
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "2-digit",
    minute: "2-digit",
    second: "2-digit",
    timeZoneName: "shortOffset",
  });
}

function ArchivePanel({
  archive,
  blockedByCleanup,
  canManage,
  historyUnavailable,
  kind,
  onSettled,
}: {
  archive?: ArchiveOverview;
  blockedByCleanup: boolean;
  canManage: boolean;
  historyUnavailable: boolean;
  kind: ArchiveKind;
  onSettled: (kind: ArchiveKind) => Promise<void>;
}) {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [creating, setCreating] = useState(false);
  const [createError, setCreateError] = useState<string>();
  const [resultRunId, setResultRunId] = useState<string>();
  const [retainedOpen, setRetainedOpen] = useState(false);
  const run = archive?.currentRun;
  const running = isArchiveRunActive(run);
  const label =
    kind === "log"
      ? t("bknTrace.settings.archive.logTitle")
      : t("bknTrace.settings.archive.traceTitle");
  const rule =
    kind === "log"
      ? t("bknTrace.settings.archive.logRule")
      : t("bknTrace.settings.archive.traceRule");
  const start = () => {
    setCreateError(undefined);
    setConfirmOpen(true);
  };
  const confirm = async () => {
    setCreating(true);
    try {
      await createArchive(kind);
    } catch (error) {
      const code = axios.isAxiosError<{ error?: { code?: string } }>(error)
        ? error.response?.data?.error?.code
        : undefined;
      const key =
        code === "archive_cleanup_required"
          ? "cleanupAdvice"
          : code === "archive_busy"
            ? "busy"
            : code === "archive_incomplete_candidates"
              ? "inspectHistory"
              : code === "archive_capacity_exceeded" || code === "archive_configuration_invalid"
                ? "capacityAdvice"
                : "actionUnconfirmed";
      setCreateError(t(`bknTrace.settings.archive.${key}`));
    } finally {
      // Close on every outcome: the refreshed panel gates the next archive and
      // the job list behind the dialog shows what actually happened.
      await onSettled(kind);
      setCreating(false);
      setConfirmOpen(false);
    }
  };
  return (
    <div className={styles.archivePanel}>
      <div>
        <Typography.Text strong>{label}</Typography.Text>
        <div className={styles.archiveSummary}>
          {archive ? (
            <Typography.Text type="secondary">
              {t("bknTrace.settings.archive.candidates", {
                count: archive.candidateCount,
                formattedCount: formatNumber(archive.candidateCount),
              })}
            </Typography.Text>
          ) : (
            <Typography.Text type="secondary">
              {t(
                canManage
                  ? "bknTrace.settings.archive.unavailable"
                  : "bknTrace.settings.archive.permissionDenied",
              )}
            </Typography.Text>
          )}
          {kind === "trace" && archive && archive.retainedCount > 0 ? (
            <Typography.Link onClick={() => setRetainedOpen(true)}>
              {t("bknTrace.settings.archive.run.viewRetained", {
                count: archive.retainedCount,
                formattedCount: formatNumber(archive.retainedCount),
              })}
            </Typography.Link>
          ) : null}
        </div>
      </div>
      <Button
        disabled={
          !canManage ||
          historyUnavailable ||
          blockedByCleanup ||
          creating ||
          running ||
          !archive ||
          archive.candidateCount === 0 ||
          archive.storageStatus !== "ready"
        }
        onClick={start}
        type="primary"
      >
        {t("bknTrace.settings.archive.action")}
      </Button>
      {run ? <ArchiveRunLine run={run} onShowResult={() => setResultRunId(run.id)} /> : null}
      {createError ? (
        <Alert message={createError} showIcon type="error" />
      ) : blockedByCleanup && !running ? (
        <Typography.Text type="warning">
          {t("bknTrace.settings.archive.cleanupAdvice")}
        </Typography.Text>
      ) : null}
      <Modal
        cancelText={t("common.cancel")}
        closable={!creating}
        maskClosable={!creating}
        cancelButtonProps={{ disabled: creating }}
        confirmLoading={creating}
        okText={t("bknTrace.settings.archive.action")}
        onCancel={() => setConfirmOpen(false)}
        onOk={() => void confirm()}
        open={confirmOpen}
        title={t("bknTrace.settings.archive.confirmTitle")}
      >
        <Typography.Paragraph>
          {t("bknTrace.settings.archive.confirm", { rule })}
        </Typography.Paragraph>
        {archive?.cutoffAt ? (
          <Typography.Paragraph type="secondary">
            {t("bknTrace.settings.archive.historyCutoff")} {formatArchiveDateTime(archive.cutoffAt)}
          </Typography.Paragraph>
        ) : null}
        {kind === "trace" && archive?.reevaluateCount ? (
          <Typography.Paragraph type="secondary">
            {t("bknTrace.settings.archive.run.reevaluate", {
              count: archive.reevaluateCount,
              formattedCount: formatNumber(archive.reevaluateCount),
            })}
          </Typography.Paragraph>
        ) : null}
      </Modal>
      <ArchiveRunResultModal runId={resultRunId} onClose={() => setResultRunId(undefined)} />
      <RetainedInteractionsModal open={retainedOpen} onClose={() => setRetainedOpen(false)} />
    </div>
  );
}

const ARCHIVE_POLL_INTERVAL_MS = 3000;

function archiveReason(t: TFunction, code?: string): string {
  return t(`bknTrace.settings.archive.run.reasons.${code ?? "temporarily_unavailable"}`, {
    defaultValue: t("bknTrace.settings.archive.run.reasons.temporarily_unavailable"),
  });
}

function ArchiveRunLine({ run, onShowResult }: { run: ArchiveRun; onShowResult: () => void }) {
  const { t } = useTranslation();
  const active = isArchiveRunActive(run);
  const total = Math.max(run.eligibleAtStart, run.processedCount);
  const percent = total > 0 ? Math.min(100, Math.round((run.processedCount / total) * 100)) : 0;
  let text: string;
  let type: "secondary" | "warning" | "danger" | undefined;
  switch (run.status) {
    case "queued":
      text = t("bknTrace.settings.archive.run.queued");
      break;
    case "running":
      text = t("bknTrace.settings.archive.run.running", {
        done: formatNumber(run.processedCount),
        total: formatNumber(total),
      });
      break;
    case "retry_wait":
      type = "warning";
      text = t("bknTrace.settings.archive.run.retryWait", {
        reason: archiveReason(t, run.lastFailureCode),
        time: formatArchiveDateTime(run.nextAttemptAt),
        attempt: run.retryCount,
      });
      break;
    case "completed":
      type = run.retainedCount > 0 ? "warning" : "secondary";
      text =
        run.retainedCount > 0
          ? t("bknTrace.settings.archive.run.completedRetained", {
              archived: formatNumber(run.processedCount),
              retained: formatNumber(run.retainedCount),
            })
          : t("bknTrace.settings.archive.run.completed", {
              archived: formatNumber(run.processedCount),
            });
      break;
    default:
      type = "danger";
      text = t("bknTrace.settings.archive.run.failed", {
        reason: archiveReason(t, run.lastFailureCode),
      });
  }
  return (
    <div className={styles.archiveRun} role="status">
      <div className={styles.archiveSummary}>
        {!active || run.startedAt ? (
          <Typography.Text type="secondary">
            {t("bknTrace.settings.archive.run.latest")}
            {run.startedAt ? (
              <>
                {" "}
                <time dateTime={run.startedAt}>{formatArchiveDateTime(run.startedAt)}</time>
              </>
            ) : null}
          </Typography.Text>
        ) : null}
        <Typography.Text {...(type ? { type } : {})}>{text}</Typography.Text>
        {active ? null : (
          <Typography.Link onClick={onShowResult}>
            {t("bknTrace.settings.archive.run.viewResult")}
          </Typography.Link>
        )}
      </div>
      {active && total > 0 ? <Progress percent={percent} showInfo={false} size="small" /> : null}
    </div>
  );
}

function retainedAmount(t: TFunction, value: number, unit: string): string {
  return unit === "bytes"
    ? formatFileSize(value, { maximumFractionDigits: 2 })
    : unit === "rows"
      ? t("bknTrace.settings.archive.recordCount", { count: value })
      : formatNumber(value);
}

function retainedSize(t: TFunction, item: RetainedInteraction): string {
  const size = retainedAmount(t, item.measured, item.unit);
  if (item.atLeast) return t("bknTrace.settings.archive.run.atLeast", { size });
  // Rounding can make a size just over the limit read as equal to it.
  return size === retainedAmount(t, item.budget, item.unit)
    ? t("bknTrace.settings.archive.run.justOver", { size })
    : size;
}

/** Retained interactions, 20 per page; a shared limit is stated once above the table. */
function RetainedTable({ load }: { load: (offset: number) => Promise<RetainedPage> }) {
  const { t } = useTranslation();
  const [page, setPage] = useState(1);
  const [data, setData] = useState<RetainedPage>();
  const [failed, setFailed] = useState(false);
  const [loading, setLoading] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    let active = true;
    setFailed(false);
    setLoading(true);
    load((page - 1) * RETAINED_PAGE_SIZE)
      .then((value) => {
        if (active) setData(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [attempt, load, page]);
  const failure = failed ? (
    <Alert
      action={
        <Button size="small" onClick={() => setAttempt((value) => value + 1)}>
          {t("bknTrace.settings.archive.run.retryLoad")}
        </Button>
      }
      message={t("bknTrace.settings.archive.run.loadFailed")}
      showIcon
      type="warning"
    />
  ) : null;
  // Before any page has loaded there is no table to keep.
  if (!data) return failure ?? <Spin />;
  const limits = new Set(data.items.map((item) => `${item.budget}:${item.unit}`));
  const shared = limits.size === 1 ? data.items[0] : undefined;
  const columns: ColumnsType<RetainedInteraction> = [
    {
      title: t("bknTrace.settings.archive.run.columns.interaction"),
      dataIndex: "interactionId",
      key: "interactionId",
    },
    {
      title: t("bknTrace.settings.archive.run.columns.size"),
      key: "size",
      render: (_, item) => retainedSize(t, item),
    },
    ...(shared
      ? []
      : [
          {
            title: t("bknTrace.settings.archive.run.columns.reason"),
            key: "reason",
            render: (_: unknown, item: RetainedInteraction) =>
              t("bknTrace.settings.archive.run.overLimit", {
                limit: retainedAmount(t, item.budget, item.unit),
              }),
          },
        ]),
    {
      title: t("bknTrace.settings.archive.run.columns.time"),
      dataIndex: "retainedAt",
      key: "retainedAt",
      render: (value: string) => formatDateTime(value),
    },
  ];
  return (
    <>
      {failure}
      {shared ? (
        <Typography.Paragraph type="secondary">
          {t("bknTrace.settings.archive.run.allOverLimit", {
            limit: retainedAmount(t, shared.budget, shared.unit),
          })}
        </Typography.Paragraph>
      ) : null}
      <Table
        columns={columns}
        dataSource={data.items}
        loading={loading}
        pagination={{
          current: page,
          pageSize: RETAINED_PAGE_SIZE,
          total: data.total,
          showSizeChanger: false,
          hideOnSinglePage: true,
          onChange: setPage,
        }}
        rowKey="interactionId"
        size="small"
      />
    </>
  );
}

function ArchiveRunResultModal({ runId, onClose }: { runId?: string; onClose: () => void }) {
  const { t } = useTranslation();
  const [result, setResult] = useState<ArchiveRun>();
  const [failed, setFailed] = useState(false);
  const loadRetained = useCallback(
    (offset: number) => listRunRetainedInteractions(runId ?? "", offset),
    [runId],
  );
  useEffect(() => {
    if (!runId) return;
    let active = true;
    setResult(undefined);
    setFailed(false);
    getArchiveRunResult(runId)
      .then((value) => {
        if (active) setResult(value);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [runId]);
  return (
    <Modal
      destroyOnHidden
      footer={null}
      onCancel={onClose}
      open={Boolean(runId)}
      title={t("bknTrace.settings.archive.run.resultTitle")}
      width={720}
    >
      {failed ? (
        <Alert message={t("bknTrace.settings.archive.run.loadFailed")} showIcon type="warning" />
      ) : !result ? (
        <Spin />
      ) : (
        <>
          <Descriptions column={2} size="small">
            <Descriptions.Item label={t("bknTrace.settings.archive.run.fields.status")}>
              {t(`bknTrace.settings.archive.run.statuses.${result.status}`)}
            </Descriptions.Item>
            <Descriptions.Item label={t("bknTrace.settings.archive.run.fields.processed")}>
              {formatNumber(result.processedCount)}
            </Descriptions.Item>
            {result.pendingCleanupCount ? (
              <Descriptions.Item label={t("bknTrace.settings.archive.run.fields.pendingCleanup")}>
                {formatNumber(result.pendingCleanupCount)}
              </Descriptions.Item>
            ) : null}
            <Descriptions.Item label={t("bknTrace.settings.archive.run.fields.startedAt")}>
              {formatArchiveDateTime(result.startedAt)}
            </Descriptions.Item>
            <Descriptions.Item label={t("bknTrace.settings.archive.run.fields.finishedAt")}>
              {formatArchiveDateTime(result.finishedAt)}
            </Descriptions.Item>
            <Descriptions.Item label={t("bknTrace.settings.archive.run.fields.retained")}>
              {formatNumber(result.retainedCount)}
            </Descriptions.Item>
            <Descriptions.Item
              label={t("bknTrace.settings.archive.run.fields.retries")}
              span="filled"
            >
              {result.retryCount > 0
                ? t("bknTrace.settings.archive.run.retriesValue", {
                    attempts: result.retryCount,
                    reason: archiveReason(t, result.lastFailureCode),
                  })
                : t("bknTrace.settings.archive.run.none")}
            </Descriptions.Item>
            {result.status === "failed" ? (
              <Descriptions.Item label={t("bknTrace.settings.archive.run.fields.reason")} span={2}>
                {archiveReason(t, result.lastFailureCode)}
              </Descriptions.Item>
            ) : null}
          </Descriptions>
          {result.retainedCount > 0 ? <RetainedTable load={loadRetained} /> : null}
        </>
      )}
    </Modal>
  );
}

function RetainedInteractionsModal({ open, onClose }: { open: boolean; onClose: () => void }) {
  const { t } = useTranslation();
  return (
    <Modal
      destroyOnHidden
      footer={null}
      onCancel={onClose}
      open={open}
      title={t("bknTrace.settings.archive.run.retainedTitle")}
      width={720}
    >
      {open ? <RetainedTable load={listRetainedInteractions} /> : null}
    </Modal>
  );
}

function SettingsSection({ children, title }: { children: ReactNode; title: string }) {
  return (
    <section className={styles.section}>
      <Typography.Title level={4}>{title}</Typography.Title>
      {children}
    </section>
  );
}

function CapturePolicySection({
  canWrite,
  configuration,
  onChange,
  operation,
  operationUnavailable,
  unavailable,
}: {
  canWrite: boolean;
  configuration?: CapturePolicyConfiguration;
  onChange: (desiredState: "enabled" | "disabled", expectedRevision: number) => Promise<void>;
  operation?: CapturePolicyOperation;
  operationUnavailable: boolean;
  unavailable: boolean;
}) {
  const { t } = useTranslation();
  const [confirmOpen, setConfirmOpen] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [changeError, setChangeError] = useState(false);
  const nextState = configuration?.desiredState === "enabled" ? "disabled" : "enabled";
  const stable =
    configuration &&
    configuration.desiredState === configuration.effectiveState &&
    (configuration.desiredState === "enabled" || configuration.desiredState === "disabled");
  const change = async () => {
    if (!configuration || !stable) return;
    setSubmitting(true);
    setChangeError(false);
    try {
      await onChange(nextState, configuration.policyRevision);
      setConfirmOpen(false);
    } catch {
      setChangeError(true);
    } finally {
      setSubmitting(false);
    }
  };
  return (
    <SettingsSection title={t("bknTrace.settings.capturePolicy.title")}>
      {unavailable || !configuration ? (
        <Alert message={t("bknTrace.settings.capturePolicy.unavailable")} showIcon type="warning" />
      ) : (
        <>
          <div className={styles.capturePanel}>
            <div className={styles.captureHeading}>
              <div className={styles.statusPair}>
                <Typography.Text strong>
                  {t("bknTrace.settings.capturePolicy.effectiveState")}
                </Typography.Text>
                <Tag color={configuration.effectiveState === "enabled" ? "success" : undefined}>
                  {t(`bknTrace.settings.capturePolicy.states.${configuration.effectiveState}`)}
                </Tag>
              </div>
              {canWrite ? (
                <Button
                  className={nextState === "disabled" ? styles.captureWarningAction : undefined}
                  disabled={!stable || Boolean(configuration.activeOperationId) || submitting}
                  onClick={() => {
                    setChangeError(false);
                    setConfirmOpen(true);
                  }}
                  type={nextState === "disabled" ? "default" : "primary"}
                >
                  {t(
                    `bknTrace.settings.capturePolicy.${nextState === "enabled" ? "enable" : "disable"}`,
                  )}
                </Button>
              ) : null}
            </div>
            <dl className={styles.captureDetails}>
              {configuration.desiredState !== configuration.effectiveState ? (
                <div>
                  <dt>{t("bknTrace.settings.capturePolicy.desiredState")}</dt>
                  <dd>
                    {t(`bknTrace.settings.capturePolicy.states.${configuration.desiredState}`)}
                  </dd>
                </div>
              ) : null}
              <div>
                <dt>{t("bknTrace.settings.capturePolicy.phase")}</dt>
                <dd>
                  {operation
                    ? t(`bknTrace.settings.capturePolicy.phases.${operation.phase}`)
                    : operationUnavailable
                      ? t("bknTrace.settings.capturePolicy.dataUnavailable")
                      : configuration.activeOperationId
                        ? t("bknTrace.settings.capturePolicy.phases.pending")
                        : t("bknTrace.settings.capturePolicy.noActiveOperation")}
                </dd>
              </div>
              <div>
                <dt>{t("bknTrace.settings.capturePolicy.revision")}</dt>
                <dd>{configuration.policyRevision}</dd>
              </div>
              {configuration.lastStableRevision !== configuration.policyRevision ? (
                <div>
                  <dt>{t("bknTrace.settings.capturePolicy.lastStableRevision")}</dt>
                  <dd>{configuration.lastStableRevision}</dd>
                </div>
              ) : null}
            </dl>
          </div>
          {!stable &&
          !configuration.activeOperationId &&
          (operation?.phase === "failed" || operation?.phase === "rollback_failed") ? (
            <Alert
              message={t("bknTrace.settings.capturePolicy.reconcileRequired")}
              showIcon
              type="warning"
            />
          ) : null}
          <Modal
            cancelText={t("common.cancel")}
            confirmLoading={submitting}
            okText={t("bknTrace.settings.capturePolicy.confirmAction")}
            onCancel={() => {
              setChangeError(false);
              setConfirmOpen(false);
            }}
            onOk={() => void change()}
            open={confirmOpen}
            title={t("bknTrace.settings.capturePolicy.confirmTitle")}
          >
            <Typography.Paragraph>
              {t("bknTrace.settings.capturePolicy.confirmWarning")}
            </Typography.Paragraph>
            {changeError ? (
              <Alert
                message={t("bknTrace.settings.capturePolicy.changeFailed")}
                showIcon
                type="error"
              />
            ) : null}
          </Modal>
          {operationUnavailable ? (
            <Alert
              message={t("bknTrace.settings.capturePolicy.operationUnavailable")}
              showIcon
              type="info"
            />
          ) : null}
        </>
      )}
    </SettingsSection>
  );
}

function isTerminalCapturePolicyPhase(phase: CapturePolicyOperation["phase"]): boolean {
  return ["succeeded", "failed", "rollback_completed", "rollback_failed"].includes(phase);
}

function isSettledCapturePolicy(
  configuration: CapturePolicyConfiguration,
  operation: CapturePolicyOperation,
): boolean {
  return isTerminalCapturePolicyPhase(operation.phase) && !configuration.activeOperationId;
}

function Metric({ label, value }: { label: string; value: number | string }) {
  return (
    <div className={styles.metric}>
      <Typography.Text type="secondary">{label}</Typography.Text>
      <Typography.Text strong>{value}</Typography.Text>
    </div>
  );
}
