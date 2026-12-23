/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { EllipsisOutlined, ExclamationCircleOutlined } from "@ant-design/icons";
import { Alert, Dropdown, Tooltip, type MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { TFunction } from "i18next";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { useAppServices } from "@/framework/context/use-app-services";
import { formatDateTimeYmdHms } from "@/framework/i18n/format";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { TableSurface } from "@/framework/ui/common/TableSurface";
import { BuildProgress } from "@/modules/data-catalog/components/BuildProgress";
import { BuildStatusTag } from "@/modules/data-catalog/components/BuildStatusTag";
import { BuildTaskDetailDrawer } from "@/modules/data-catalog/components/BuildTaskDetailDrawer";
import { BuildSchedulePanel } from "@/modules/data-catalog/components/BuildSchedulePanel";
import { BuildTaskLaunchPanel } from "@/modules/data-catalog/components/BuildTaskLaunchPanel";
import {
  IndexConfigFormPanel,
  type IndexConfigFormPanelProps,
} from "@/modules/data-catalog/components/IndexConfigFormPanel";
import {
  TaskManagementToolbar,
  type TaskFilterValues,
} from "@/shared/task-management/TaskManagementToolbar";
import { useBuildTaskActions } from "@/modules/data-catalog/hooks/use-build-task-actions";
import {
  deleteBuildTask,
  listBuildTaskPage,
} from "@/modules/data-catalog/services/build-task.service";
import { summarizeBuildTaskError } from "@/modules/data-catalog/lib/build-task-error";
import type { ResourceIndexView } from "@/modules/data-catalog/lib/index-build-filters";
import { timeAgo } from "@/modules/data-catalog/lib/format";
import {
  indexStateOf,
  isLocalIndexReadable,
  resourceGateOf,
  sortTasks,
} from "@/modules/data-catalog/lib/index-state";
import { resourceQueryBlockReason } from "@/modules/data-catalog/lib/resource-query-availability";
import {
  canManageResourceBuildTasks,
  canViewResourceIndexTasks,
  supportsIndexBuild,
  isResourceIndexReadOnly,
} from "@/modules/data-catalog/lib/resource-index-access";
import { getTaskTableColumns } from "@/shared/task-management/task-table-columns";
import type {
  BuildMode,
  BuildTask,
  BuildTaskExecuteType,
  BuildTaskSort,
  BuildTaskStatus,
  BuildTaskTriggerType,
  CatalogResource,
} from "@/modules/data-catalog/types/data-catalog";
import {
  BUILD_TASK_EXECUTE_TYPE_LABELS,
  buildTaskExecuteTypeLabelKey,
  isActiveBuildTask,
} from "@/modules/data-catalog/utils/build-task-guards";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import { hasCatalogOperation, type CatalogRecord } from "@/shared/catalog";

import panelStyles from "./ResourceIndexPanel.module.css";

export type { ResourceIndexView };

type ResourceIndexPanelProps = {
  active: boolean;
  catalog: CatalogRecord | null;
  getPublishedIndexVersion?: IndexConfigFormPanelProps["getPublishedIndexVersion"];
  /** When false, panel opens the configuration view once after resource loads. */
  indexViewExplicit?: boolean;
  indexView: ResourceIndexView;
  onIndexViewChange: (view: ResourceIndexView) => void;
  onLatestTaskLoaded?: (resourceId: string, latest: BuildTask | null) => void;
  onRefresh: () => Promise<void> | void;
  resource: CatalogResource;
  taskStatusUnavailable?: boolean;
  tasks: BuildTask[];
};

const CONTROLLABLE_TASK_STATUSES = new Set<BuildTask["status"]>(["pending", "running", "stopped"]);

const RESOURCE_BUILD_BLOCK_MESSAGES = {
  disabled: "dataCatalog.resourceWorkspace.resourceDisabledDescription",
  metadata_unavailable: "dataCatalog.resourceWorkspace.metadataUnavailableDescription",
  missing: "dataCatalog.resourceWorkspace.resourceMissingDescription",
  stale: "dataCatalog.resourceWorkspace.resourceStaleDescription",
} as const;

const STATUS_OPTIONS: BuildTaskStatus[] = [
  "pending",
  "running",
  "stopping",
  "stopped",
  "completed",
  "failed",
  "cancelled",
];

function formatEffectiveState(task: BuildTask, t: TFunction) {
  if (task.mode === "streaming" && task.status === "running") {
    return t("dataCatalog.indexState.listening");
  }
  if (task.status === "stopped") {
    return t("dataCatalog.indexState.paused");
  }
  return t("dataCatalog.resource.effectiveActive");
}

function buildStatusSummary(
  latest: BuildTask | null,
  localIndexStatus: CatalogResource["localIndexStatus"],
  t: TFunction,
  language: string,
) {
  if (
    !isLocalIndexReadable(localIndexStatus) ||
    !latest ||
    (latest.status !== "completed" && latest.status !== "running" && latest.status !== "stopped")
  ) {
    return null;
  }

  const indexLabel =
    localIndexStatus === "readonly"
      ? t("dataCatalog.resource.localIndexStatuses.readonly")
      : formatEffectiveState(latest, t);
  const parts = [indexLabel, t(`dataCatalog.modes.${latest.mode}`)];

  if (latest.mode === "streaming") {
    parts.push(
      t("dataCatalog.indexWorkspace.lastEventShort", {
        time: timeAgo(latest.lastProgressTime ?? latest.createTime, language),
      }),
    );
  } else if (latest.finishTime) {
    parts.push(
      t("dataCatalog.indexWorkspace.finishedAtShort", {
        time: formatDateTimeYmdHms(latest.finishTime),
      }),
    );
  }

  return parts.join(" · ");
}

function progressTask(latest: BuildTask | null) {
  if (latest && CONTROLLABLE_TASK_STATUSES.has(latest.status)) {
    if (latest.status === "running" && latest.mode === "streaming" && latest.syncedCount > 0) {
      return null;
    }
    return latest;
  }

  return null;
}

function renderBuildFailureAlert(task: BuildTask, language: string, rawErrorLabel: string) {
  const summary = summarizeBuildTaskError(task.error, language);
  if (!summary) {
    return null;
  }

  return (
    <div className={panelStyles.failureAlertContent}>
      <strong>{summary.title}</strong>
      <span>{summary.message}</span>
      {summary.suggestion ? (
        <span className={panelStyles.failureSuggestion}>{summary.suggestion}</span>
      ) : null}
      <details className={panelStyles.failureRaw}>
        <summary>{rawErrorLabel}</summary>
        <code>{summary.raw}</code>
      </details>
    </div>
  );
}

export function ResourceIndexPanel({
  active,
  catalog,
  getPublishedIndexVersion,
  indexView,
  indexViewExplicit = false,
  onIndexViewChange,
  onLatestTaskLoaded,
  onRefresh,
  resource,
  taskStatusUnavailable = false,
  tasks,
}: ResourceIndexPanelProps) {
  const { i18n, t } = useTranslation();
  const { message, modal } = useAppServices();
  const navigate = useNavigate();
  const [taskPage, setTaskPage] = useState(1);
  const [taskPageSize, setTaskPageSize] = useState(10);
  const [historyTasks, setHistoryTasks] = useState<BuildTask[]>([]);
  const [historyTotal, setHistoryTotal] = useState(0);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [filtersResourceId, setFiltersResourceId] = useState(resource.id);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [modeFilter, setModeFilter] = useState<BuildMode>();
  const [executeTypeFilter, setExecuteTypeFilter] = useState<BuildTaskExecuteType>();
  const [statusFilter, setStatusFilter] = useState<BuildTaskStatus[]>([]);
  const [triggerTypeFilter, setTriggerTypeFilter] = useState<BuildTaskTriggerType>();
  const [sort, setSort] = useState<BuildTaskSort>("create_time");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const autoPickedRef = useRef(false);
  const historyRequestIdRef = useRef(0);
  const supportsTaskView = supportsIndexBuild(resource, "full");
  const canViewTasks = canViewResourceIndexTasks(resource, catalog);
  const resourceChanged = filtersResourceId !== resource.id;

  const loadHistory = useCallback(
    async (targetPage: number, targetPageSize: number) => {
      if (!canViewTasks) return;
      const requestId = ++historyRequestIdRef.current;
      setHistoryLoading(true);
      setHistoryError(null);
      try {
        const result = await listBuildTaskPage(
          {
            direction,
            executeType: executeTypeFilter,
            mode: modeFilter,
            page: targetPage,
            pageSize: targetPageSize,
            resourceId: resource.id,
            sort,
            statuses: statusFilter.length ? statusFilter : undefined,
            triggerType: triggerTypeFilter,
          },
          { skipErrorToast: true },
        );
        if (requestId === historyRequestIdRef.current) {
          setHistoryTasks(result.items);
          setHistoryTotal(result.total);
          if (
            targetPage === 1 &&
            direction === "desc" &&
            sort === "create_time" &&
            !modeFilter &&
            !executeTypeFilter &&
            !triggerTypeFilter &&
            statusFilter.length === 0
          ) {
            onLatestTaskLoaded?.(resource.id, result.items[0] ?? null);
          }
        }
      } catch (error) {
        if (requestId === historyRequestIdRef.current) {
          setHistoryError(extractRequestErrorMessage(error));
        }
      } finally {
        if (requestId === historyRequestIdRef.current) {
          setHistoryLoading(false);
        }
      }
    },
    [
      canViewTasks,
      direction,
      executeTypeFilter,
      modeFilter,
      onLatestTaskLoaded,
      resource.id,
      sort,
      statusFilter,
      triggerTypeFilter,
    ],
  );

  const refreshTasks = useCallback(async () => {
    await onRefresh();
    await loadHistory(taskPage, taskPageSize);
  }, [loadHistory, onRefresh, taskPage, taskPageSize]);
  const { pauseOrResume, remove, retry } = useBuildTaskActions(refreshTasks);

  useEffect(() => {
    autoPickedRef.current = false;
    historyRequestIdRef.current += 1;
  }, [resource.id]);

  useEffect(
    () => () => {
      historyRequestIdRef.current += 1;
    },
    [],
  );

  const sortedTasks = useMemo(() => sortTasks(tasks), [tasks]);
  const state = useMemo(
    () => indexStateOf(sortedTasks, resource.localIndexStatus),
    [resource.localIndexStatus, sortedTasks],
  );
  const gate = resourceGateOf(catalog);
  const resourceBlockReason = resourceQueryBlockReason(resource);
  let buildDisabledReason: string | undefined;
  if (!gate.ok) {
    buildDisabledReason = t("dataCatalog.gate.catalogDisabledShort");
  } else if (resourceBlockReason) {
    buildDisabledReason = t(RESOURCE_BUILD_BLOCK_MESSAGES[resourceBlockReason]);
  } else if (taskStatusUnavailable) {
    buildDisabledReason = t("dataCatalog.resourceWorkspace.taskStatusUnavailable");
  } else if (
    resource.category !== "table" &&
    !hasCatalogResourceOperation(resource, "query_data")
  ) {
    buildDisabledReason = t("dataCatalog.preview.noQueryPermission");
  }
  const buildActionsDisabled = Boolean(buildDisabledReason);
  const canModifyResource =
    supportsTaskView && resource.category !== "table"
      ? hasCatalogResourceOperation(resource, "modify")
      : hasCatalogOperation(catalog, "resource_manage");
  const canViewResourceDetail = hasCatalogResourceOperation(resource, "view_detail");
  const readOnly = isResourceIndexReadOnly(catalog, canModifyResource);
  const logicalViewReadOnly = resource.category === "logical_view" && !supportsTaskView;
  const configReadOnly = readOnly || logicalViewReadOnly;
  const canManageBuildTasks = canManageResourceBuildTasks(resource, catalog);
  const canManageTaskActions = canManageBuildTasks;
  const latest = taskStatusUnavailable ? null : state.latest;
  const activeTask = latest && CONTROLLABLE_TASK_STATUSES.has(latest.status) ? latest : null;
  const progressSource = progressTask(latest);
  const batchDeleteTargets = historyTasks.filter(
    (task) => selectedKeys.includes(task.id) && !isActiveBuildTask(task),
  );

  const handleBatchDelete = () => {
    if (!batchDeleteTargets.length) return;
    void modal.confirm({
      title: t("dataCatalog.task.batchDeleteConfirmTitle", { count: batchDeleteTargets.length }),
      content: t("dataCatalog.task.batchDeleteConfirmContent"),
      okText: t("common.delete"),
      cancelText: t("common.cancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        const results = await Promise.allSettled(
          batchDeleteTargets.map((task) => deleteBuildTask(task.id)),
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed) {
          void message.error(
            t("dataCatalog.task.batchDeletePartial", {
              failed,
              total: batchDeleteTargets.length,
            }),
          );
        } else {
          message.success(t("common.success"));
        }
        setSelectedKeys([]);
        await refreshTasks();
      },
    });
  };

  useEffect(() => {
    if (!active || indexViewExplicit || autoPickedRef.current) {
      return;
    }
    autoPickedRef.current = true;
    if (indexView !== "config") {
      onIndexViewChange("config");
    }
  }, [active, indexView, indexViewExplicit, onIndexViewChange]);

  useEffect(() => {
    if (!supportsTaskView && indexView !== "config") {
      onIndexViewChange("config");
    }
  }, [indexView, onIndexViewChange, supportsTaskView]);

  useEffect(() => {
    if (!resourceChanged) return;
    setHistoryTasks([]);
    setHistoryTotal(0);
    setHistoryError(null);
    setTaskPage(1);
    setSelectedKeys([]);
    setModeFilter(undefined);
    setExecuteTypeFilter(undefined);
    setStatusFilter([]);
    setTriggerTypeFilter(undefined);
    setSort("create_time");
    setDirection("desc");
    setDetailTaskId(null);
    setFiltersResourceId(resource.id);
  }, [resource.id, resourceChanged]);

  useEffect(() => {
    if (resourceChanged || !active || indexView !== "tasks") return;
    void loadHistory(taskPage, taskPageSize);
  }, [active, indexView, loadHistory, resourceChanged, taskPage, taskPageSize]);

  useEffect(() => {
    const lastPage = Math.max(1, Math.ceil(historyTotal / taskPageSize));
    if (taskPage > lastPage) setTaskPage(lastPage);
  }, [historyTotal, taskPage, taskPageSize]);

  const handleFiltersChange = (filters: TaskFilterValues) => {
    setExecuteTypeFilter(filters.executeType?.[0] as BuildTaskExecuteType | undefined);
    setModeFilter(filters.mode?.[0] as BuildMode | undefined);
    setStatusFilter((filters.status ?? []).map(String) as BuildTaskStatus[]);
    setTriggerTypeFilter(filters.triggerType?.[0] as BuildTaskTriggerType | undefined);
    setSelectedKeys([]);
    setTaskPage(1);
  };
  const handleSortChange = (field: string, order: "asc" | "desc") => {
    setSort(field as BuildTaskSort);
    setDirection(order);
    setSelectedKeys([]);
    setTaskPage(1);
  };

  const pauseResumeLabel =
    activeTask?.status === "stopped"
      ? t(
          activeTask.mode === "streaming"
            ? "dataCatalog.task.resumeListening"
            : "dataCatalog.task.resumeBuild",
        )
      : t(
          activeTask?.mode === "streaming"
            ? "dataCatalog.task.pauseListening"
            : "dataCatalog.task.stopBuild",
        );

  const pauseResumeLabelOf = (task: BuildTask) =>
    task.status === "stopped"
      ? t(
          task.mode === "streaming"
            ? "dataCatalog.task.resumeListening"
            : "dataCatalog.task.resumeBuild",
        )
      : t(
          task.mode === "streaming"
            ? "dataCatalog.task.pauseListening"
            : "dataCatalog.task.stopBuild",
        );

  const taskColumns: ColumnsType<BuildTask> = [
    {
      dataIndex: "id",
      title: t("dataCatalog.taskManagement.columns.task"),
      width: 160,
      render: (value: string) => (
        <button
          className={panelStyles.textLink}
          onClick={() => setDetailTaskId(value)}
          type="button"
        >
          {value}
        </button>
      ),
    },
    {
      dataIndex: "mode",
      title: t("dataCatalog.build.mode"),
      width: 100,
      filters: ["batch", "streaming"].map((value) => ({
        text: t(`dataCatalog.modes.${value}`),
        value,
      })),
      filterMultiple: false,
      filteredValue: modeFilter ? [modeFilter] : null,
      render: (value: BuildTask["mode"]) => t(`dataCatalog.modes.${value}`),
    },
    {
      dataIndex: "executeType",
      title: t("dataCatalog.build.executeType"),
      width: 100,
      filters: Object.entries(BUILD_TASK_EXECUTE_TYPE_LABELS).map(([value, label]) => ({
        text: t(label),
        value,
      })),
      filterMultiple: false,
      filteredValue: executeTypeFilter ? [executeTypeFilter] : null,
      render: (_value, record) => {
        const label = buildTaskExecuteTypeLabelKey(record);
        return label ? t(label) : "-";
      },
    },
    {
      dataIndex: "triggerType",
      title: t("dataCatalog.buildSchedule.taskSource"),
      width: 140,
      filters: (["manual", "scheduled"] as const).map((value) => ({
        text: t(`dataCatalog.buildSchedule.${value}`),
        value,
      })),
      filterMultiple: false,
      filteredValue: triggerTypeFilter ? [triggerTypeFilter] : null,
      render: (value: BuildTask["triggerType"]) =>
        t(`dataCatalog.buildSchedule.${value ?? "manual"}`),
    },
    {
      dataIndex: "status",
      title: t("dataCatalog.task.detailSections.status"),
      width: 120,
      filters: STATUS_OPTIONS.map((value) => ({
        text: t(`dataCatalog.task.statuses.${value}`),
        value,
      })),
      filteredValue: statusFilter.length ? statusFilter : null,
      render: (_value, record) => <BuildStatusTag task={record} />,
    },
    {
      key: "progress",
      title: t("dataCatalog.task.progress"),
      width: 200,
      render: (_value, record) => <BuildProgress compact task={record} />,
    },
    {
      dataIndex: "lastProgressTime",
      key: "last_progress_time",
      title: t("dataCatalog.task.fields.lastProgressTime"),
      width: 180,
      sorter: true,
      render: (value: number | null) => formatDateTimeYmdHms(value || undefined),
    },
    {
      dataIndex: "finishTime",
      key: "finish_time",
      title: t("dataCatalog.task.finishedAt"),
      width: 180,
      sorter: true,
      render: (value: number | null) => formatDateTimeYmdHms(value || undefined),
    },
    {
      dataIndex: "createTime",
      key: "create_time",
      title: t("dataConnect.createTime"),
      width: 180,
      sorter: true,
      render: (value: number) => formatDateTimeYmdHms(value || undefined),
    },
    {
      key: "actions",
      title: t("common.actions"),
      align: "center",
      width: 84,
      fixed: "right",
      render: (_value, record) => {
        const menuItems: NonNullable<MenuProps["items"]> = [
          { key: "detail", label: t("common.detail") },
        ];
        if (canManageTaskActions && CONTROLLABLE_TASK_STATUSES.has(record.status)) {
          menuItems.push({ key: "pauseResume", label: pauseResumeLabelOf(record) });
        }
        if (canManageTaskActions && record.status === "failed") {
          menuItems.push({ key: "retry", label: t("dataCatalog.task.rerun") });
        }
        if (canManageTaskActions && !isActiveBuildTask(record)) {
          menuItems.push({ danger: true, key: "delete", label: t("common.delete") });
        }
        return (
          <Dropdown
            menu={{
              items: menuItems,
              onClick: ({ key, domEvent }) => {
                domEvent.stopPropagation();
                if (key === "detail") setDetailTaskId(record.id);
                if (key === "pauseResume") void pauseOrResume(record);
                if (key === "retry") void retry(record);
                if (key === "delete") void remove(record);
              },
            }}
            trigger={["click"]}
          >
            <AppButton
              aria-label={t("dataConnect.moreActions")}
              icon={<EllipsisOutlined />}
              type="link"
            />
          </Dropdown>
        );
      },
    },
  ];

  const statusSummary = buildStatusSummary(latest, resource.localIndexStatus, t, i18n.language);
  const effectiveIndexLabel =
    resource.localIndexStatus === "readonly"
      ? t("dataCatalog.resource.localIndexStatuses.readonly")
      : t(
          isLocalIndexReadable(resource.localIndexStatus)
            ? "dataCatalog.resource.effectiveActive"
            : "dataCatalog.resource.noEffectiveIndex",
        );

  const gateBanner =
    !gate.ok && catalog ? (
      <div className={panelStyles.calloutWarn}>
        <ExclamationCircleOutlined />
        <span>
          {t("dataCatalog.gate.catalogDisabled", { name: catalog.name })}{" "}
          <button
            className={panelStyles.textLink}
            onClick={() => {
              void navigate("/data-connect");
            }}
            type="button"
          >
            {t("dataCatalog.gate.goEnable")}
          </button>
        </span>
      </div>
    ) : null;

  const renderConfigTab = () =>
    canViewResourceDetail ? (
      <>
        {gateBanner}
        {!canModifyResource ? (
          <Alert message={t("dataCatalog.build.configReadOnly")} showIcon type="warning" />
        ) : null}
        {logicalViewReadOnly ? (
          <Alert
            message={t("dataCatalog.resource.logicalViewIndexReadOnly")}
            showIcon
            type="info"
          />
        ) : null}
        <div className={panelStyles.configureCard}>
          <IndexConfigFormPanel
            active={active && indexView === "config"}
            canViewTasks={canViewTasks}
            getPublishedIndexVersion={getPublishedIndexVersion}
            hideBuildControls={configReadOnly}
            onSaved={onRefresh}
            readOnly={configReadOnly}
            resource={resource}
          />
        </div>
      </>
    ) : (
      <Alert message={t("dataCatalog.permissionRequired")} showIcon type="warning" />
    );

  const renderTasksTab = () => (
    <>
      {gateBanner}

      <div className={panelStyles.opsCard}>
        <div className={panelStyles.statusStrip}>
          <div className={panelStyles.statusStripMain}>
            <span className={panelStyles.statusStripLabel}>
              {t("dataCatalog.indexWorkspace.statusCardTitle")}
            </span>
            <span className={panelStyles.statusStripValue}>
              {taskStatusUnavailable
                ? t("dataCatalog.resourceWorkspace.indexStatusUnavailable")
                : (statusSummary ?? effectiveIndexLabel)}
            </span>
          </div>
          <div className={panelStyles.sectionActions}>
            {canManageBuildTasks &&
            activeTask &&
            (activeTask.status === "running" || activeTask.status === "pending") ? (
              <AppButton onClick={() => void pauseOrResume(activeTask)} size="small">
                {pauseResumeLabel}
              </AppButton>
            ) : null}
            {canManageBuildTasks && activeTask?.status === "stopped" ? (
              <AppButton
                disabled={buildActionsDisabled}
                onClick={() => void pauseOrResume(activeTask)}
                size="small"
              >
                {pauseResumeLabel}
              </AppButton>
            ) : null}
            {canManageBuildTasks && latest?.status === "failed" ? (
              <AppButton
                disabled={buildActionsDisabled}
                onClick={() => {
                  if (latest) {
                    void retry(latest);
                  }
                }}
                size="small"
              >
                {t("dataCatalog.task.rerun")}
              </AppButton>
            ) : null}
          </div>
        </div>

        {progressSource ? (
          <div className={panelStyles.progressBlock}>
            <BuildProgress task={progressSource} />
          </div>
        ) : null}

        {latest?.status === "failed" && latest.error ? (
          <Alert
            className={panelStyles.statusAlert}
            message={renderBuildFailureAlert(latest, i18n.language, t("dataCatalog.task.rawError"))}
            showIcon
            type="error"
          />
        ) : null}

        {canManageBuildTasks ? (
          <div className={panelStyles.launchSection}>
            <div className={panelStyles.launchSectionHead}>
              <h3 className={panelStyles.sectionTitle}>
                {t("dataCatalog.indexWorkspace.launchTitle")}
              </h3>
            </div>
            <BuildTaskLaunchPanel
              active={active && indexView === "tasks"}
              disabledReason={buildDisabledReason}
              onGoConfigure={() => onIndexViewChange("config")}
              onStarted={() => {
                setSelectedKeys([]);
                const alreadyOnFirstPage = taskPage === 1;
                setTaskPage(1);
                void onRefresh();
                if (alreadyOnFirstPage) void loadHistory(1, taskPageSize);
              }}
              resource={resource}
            />
          </div>
        ) : null}
      </div>

      <div className={panelStyles.opsCard}>
        <header className={panelStyles.cardHeader}>
          <h3 className={panelStyles.historyTitle}>
            {t("dataCatalog.resource.historyTasks")}
            {historyTotal > 0 ? (
              <span className={panelStyles.historyCount}> ({historyTotal})</span>
            ) : null}
          </h3>
        </header>
        <div className={panelStyles.historyBody}>
          <TaskManagementToolbar
            batchDeleteCount={batchDeleteTargets.length}
            columns={taskColumns}
            direction={direction}
            onBatchDelete={canManageTaskActions ? handleBatchDelete : undefined}
            onFilterChange={handleFiltersChange}
            onRefresh={() => void refreshTasks()}
            onSortChange={handleSortChange}
            sort={sort}
          />
          {historyError ? (
            <Alert
              description={t("dataCatalog.resourceWorkspace.loadErrorRefreshHint")}
              message={historyError}
              showIcon
              type="error"
            />
          ) : null}
          <TableSurface className={panelStyles.tableSurface}>
            <AppTable<BuildTask>
              columns={getTaskTableColumns(taskColumns, sort, direction)}
              dataSource={historyTasks}
              locale={{ emptyText: t("dataCatalog.resource.historyEmpty") }}
              loading={historyLoading}
              pagination={false}
              rowKey="id"
              rowSelection={
                canManageTaskActions
                  ? {
                      selectedRowKeys: selectedKeys,
                      onChange: (keys) => setSelectedKeys(keys.map(String)),
                      getCheckboxProps: (task) => ({ disabled: isActiveBuildTask(task) }),
                    }
                  : undefined
              }
            />
          </TableSurface>
          {historyTotal > 0 ? (
            <TablePaginationBar
              current={taskPage}
              onChange={(nextPage, nextPageSize) => {
                setSelectedKeys([]);
                setTaskPage(nextPageSize === taskPageSize ? nextPage : 1);
                setTaskPageSize(nextPageSize);
              }}
              pageSize={taskPageSize}
              showSizeChanger
              showTotal={(count) => t("common.total", { total: count })}
              total={historyTotal}
            />
          ) : null}
        </div>
      </div>
    </>
  );

  return (
    <>
      <div className={panelStyles.panelRoot}>
        <div className={panelStyles.viewBar}>
          <div className={panelStyles.viewTabs} role="tablist">
            <button
              className={indexView === "config" ? panelStyles.viewTabActive : panelStyles.viewTab}
              onClick={() => onIndexViewChange("config")}
              role="tab"
              type="button"
            >
              {t("dataCatalog.indexWorkspace.viewConfig")}
            </button>
            {supportsTaskView ? (
              <button
                className={indexView === "tasks" ? panelStyles.viewTabActive : panelStyles.viewTab}
                onClick={() => onIndexViewChange("tasks")}
                role="tab"
                type="button"
              >
                {t("dataCatalog.indexWorkspace.viewTasks")}
              </button>
            ) : resource.category === "dataset" ? (
              <Tooltip title={t("dataCatalog.indexWorkspace.tasksUnavailableForDataset")}>
                <span className={panelStyles.viewTabTooltipWrapper}>
                  <button
                    aria-disabled
                    className={panelStyles.viewTabDisabled}
                    disabled
                    role="tab"
                    type="button"
                  >
                    {t("dataCatalog.indexWorkspace.viewTasks")}
                  </button>
                </span>
              </Tooltip>
            ) : null}
            {supportsTaskView ? (
              <button
                className={
                  indexView === "schedules" ? panelStyles.viewTabActive : panelStyles.viewTab
                }
                onClick={() => onIndexViewChange("schedules")}
                role="tab"
                type="button"
              >
                {t("dataCatalog.buildSchedule.title")}
              </button>
            ) : null}
          </div>
        </div>

        {indexView === "schedules" && supportsTaskView ? (
          canViewTasks ? (
            <BuildSchedulePanel active={active} catalog={catalog} resource={resource} />
          ) : (
            <Alert message={t("dataCatalog.permissionRequired")} showIcon type="warning" />
          )
        ) : !supportsTaskView || indexView === "config" ? (
          renderConfigTab()
        ) : canViewTasks ? (
          renderTasksTab()
        ) : (
          <Alert message={t("dataCatalog.permissionRequired")} showIcon type="warning" />
        )}
      </div>

      {detailTaskId ? (
        <BuildTaskDetailDrawer
          onClose={() => setDetailTaskId(null)}
          open
          resource={resource}
          taskId={detailTaskId}
        />
      ) : null}
    </>
  );
}
