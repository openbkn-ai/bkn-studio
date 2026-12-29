/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { EllipsisOutlined, UnorderedListOutlined } from "@ant-design/icons";
import { Alert, Dropdown, type MenuProps } from "antd";
import type { ColumnsType, TableProps } from "antd/es/table";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { useAppServices } from "@/framework/context/use-app-services";
import { formatDateTimeYmdHms } from "@/framework/i18n/format";
import { hasPermissions } from "@/framework/permission/has-permissions";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { EmptyStatePanel } from "@/framework/ui/common/EmptyStatePanel";
import { LightStatusTag, type LightStatusTone } from "@/framework/ui/common/LightStatusTag";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { getLastTablePage } from "@/framework/ui/common/table-pagination";
import { TableSurface } from "@/framework/ui/common/TableSurface";
import { SemanticUnderstandingTaskDetailDrawer } from "@/modules/data-catalog/components/SemanticUnderstandingTaskDetailDrawer";
import {
  SemanticTaskAppliedTag,
  SemanticTaskStatusTag,
} from "@/modules/data-catalog/components/SemanticTaskPresentation";
import {
  TaskManagementToolbar,
  type TaskFilterValues,
} from "@/shared/task-management/TaskManagementToolbar";
import { getTaskTableColumns } from "@/shared/task-management/task-table-columns";
import sharedStyles from "@/modules/data-catalog/components/shared.module.css";
import { useLinkedTaskId } from "@/modules/data-catalog/lib/linked-task";
import {
  deleteDataConnectDiscoverTask,
  listDataConnectDiscoverSchedules,
  listDataConnectDiscoverTasks,
} from "@/modules/data-connect/services/discover.service";
import { DataConnectDiscoverTaskDrawer } from "@/modules/data-connect/components/DataConnectDiscoverTaskDrawer";
import type {
  DataConnectDiscoverSchedule,
  DataConnectDiscoverStrategy,
  DataConnectDiscoverTaskSort,
  DataConnectDiscoverTaskStatus,
  DataConnectDiscoverTaskSummary,
  DataConnectDiscoverTaskTriggerType,
} from "@/modules/data-connect/types/discover";
import {
  deleteSemanticUnderstandingTask,
  listSemanticUnderstandingTasks,
  type SemanticUnderstandingTaskListFilters,
  type SemanticUnderstandingTaskSummary,
} from "@/modules/data-catalog/services/semantic-understanding-task.service";
import { isPartiallyCompletedDiscoverTask } from "@/modules/data-connect/utils/discover-task-status";
import { listCatalogs } from "@/shared/catalog";
import type { CatalogRecord } from "@/shared/catalog";

import styles from "./TaskManagementTaskPanels.module.css";
import { useAssistantRefresh } from "@/shared/assistant";

type SemanticTaskStatus = SemanticUnderstandingTaskSummary["status"];
type SemanticTask = SemanticUnderstandingTaskSummary;
type SemanticTaskFilters = SemanticUnderstandingTaskListFilters;

function formatTime(value?: number) {
  if (!value) {
    return "-";
  }
  const timestamp = value < 100_000_000_000 ? value * 1000 : value;
  return formatDateTimeYmdHms(timestamp);
}

function TaskPanel({ children }: { children: React.ReactNode }) {
  return <section className={styles.contentSurface}>{children}</section>;
}

function DiscoverTaskProgress({ task }: { task: DataConnectDiscoverTaskSummary }) {
  const percent = Math.max(0, Math.min(100, task.progress));
  const fillClass =
    task.status === "completed"
      ? sharedStyles.progressFillDone
      : task.status === "failed"
        ? sharedStyles.progressFillFailed
        : task.status === "cancelled" || task.status === "pending"
          ? sharedStyles.progressFillMuted
          : sharedStyles.progressFillVector;

  return (
    <div className={sharedStyles.progressWrapCompact}>
      <div className={sharedStyles.progressTrack}>
        <span
          className={[sharedStyles.progressFill, fillClass].join(" ")}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className={sharedStyles.progressMetaCompact}>
        <span>{`${percent}%`}</span>
      </div>
    </div>
  );
}

function DiscoverTaskPriority({ priority }: { priority: number }) {
  const { t } = useTranslation();
  const level = priority <= 10 ? "low" : priority >= 30 ? "high" : "normal";
  return (
    <LightStatusTag tone={level === "high" ? "warning" : "neutral"}>
      {t(`dataConnect.discoverTaskPriorities.${level}`, { priority })}
    </LightStatusTag>
  );
}

const DISCOVER_TASK_STATUS_TONES: Record<DataConnectDiscoverTaskStatus, LightStatusTone> = {
  cancelled: "neutral",
  completed: "success",
  failed: "error",
  pending: "neutral",
  running: "info",
};

function DiscoverTaskStatusTag({
  status,
  result,
}: {
  status: DataConnectDiscoverTaskStatus;
  result?: DataConnectDiscoverTaskSummary["result"];
}) {
  const { t } = useTranslation();
  const partiallyCompleted = isPartiallyCompletedDiscoverTask(status, result);
  return (
    <LightStatusTag tone={partiallyCompleted ? "warning" : DISCOVER_TASK_STATUS_TONES[status]}>
      {partiallyCompleted
        ? t("dataConnect.discoverPartialCompletion")
        : t(`dataConnect.discoverTaskStatuses.${status}`)}
    </LightStatusTag>
  );
}

export function DiscoverTaskListPanel() {
  const { t } = useTranslation();
  const { message, modal, runtimeConfig } = useAppServices();
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<DataConnectDiscoverTaskSummary[]>([]);
  const [catalogs, setCatalogs] = useState<CatalogRecord[]>([]);
  const [schedules, setSchedules] = useState<DataConnectDiscoverSchedule[]>([]);
  const [statuses, setStatuses] = useState<DataConnectDiscoverTaskStatus[]>([]);
  const [strategy, setStrategy] = useState<DataConnectDiscoverStrategy>();
  const [triggerType, setTriggerType] = useState<DataConnectDiscoverTaskTriggerType>();
  const [sort, setSort] = useState<DataConnectDiscoverTaskSort>("create_time");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const { forgetLinkedTask, linkedTaskId } = useLinkedTaskId("discover");
  const shownTaskId = detailTaskId ?? linkedTaskId;
  const closeDetail = () => {
    setDetailTaskId(null);
    forgetLinkedTask();
  };
  const taskRequestIdRef = useRef(0);
  const canManageCatalogTasks = hasPermissions({
    currentPermissions: runtimeConfig.currentUser.permissions,
    requiredPermissions: "catalog:task_manage",
  });

  const load = useCallback(async () => {
    const requestId = ++taskRequestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listDataConnectDiscoverTasks(
        {
          direction,
          page,
          pageSize,
          sort,
          statuses: statuses.length === 0 ? undefined : statuses,
          strategy,
          triggerType,
        },
        { skipErrorToast: true },
      );
      if (requestId === taskRequestIdRef.current) {
        setTasks(result.items);
        setTotal(result.total);
        const lastPage = getLastTablePage(result.total, pageSize);
        if (page > lastPage) {
          setSelectedKeys([]);
          setPage(lastPage);
        }
      }
    } catch (loadError) {
      if (requestId === taskRequestIdRef.current) {
        setError(extractRequestErrorMessage(loadError));
      }
    } finally {
      if (requestId === taskRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [direction, page, pageSize, sort, statuses, strategy, triggerType]);

  const refreshTasks = useCallback(() => setRefreshVersion((version) => version + 1), []);
  useAssistantRefresh([{ type: "discover_task" }], refreshTasks);

  useEffect(() => {
    void load();
    return () => {
      taskRequestIdRef.current += 1;
    };
  }, [load, refreshVersion]);
  useEffect(() => {
    void listCatalogs({ keyword: "", page: 1, pageSize: 50, type: "physical" })
      .then((result) => setCatalogs(result.items))
      .catch(() => setCatalogs([]));
  }, []);
  useEffect(() => {
    void listDataConnectDiscoverSchedules({ keyword: "", page: 1, pageSize: 200 })
      .then((result) => setSchedules(result.items))
      .catch(() => setSchedules([]));
  }, []);
  const batchDeleteTargets = tasks.filter(
    (task) =>
      selectedKeys.includes(task.id) && task.status !== "pending" && task.status !== "running",
  );
  const handleBatchDelete = () => {
    if (batchDeleteTargets.length === 0) return;
    void modal.confirm({
      title: t("dataCatalog.task.batchDeleteDiscoveryConfirmTitle", {
        count: batchDeleteTargets.length,
      }),
      content: t("dataCatalog.task.deleteConfirmContent"),
      okText: t("common.delete"),
      cancelText: t("common.cancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        const results = await Promise.allSettled(
          batchDeleteTargets.map((task) => deleteDataConnectDiscoverTask(task.id)),
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed)
          message.error(
            t("dataCatalog.task.batchDeletePartial", { failed, total: batchDeleteTargets.length }),
          );
        else message.success(t("common.success"));
        setSelectedKeys([]);
        refreshTasks();
      },
    });
  };
  const handleFiltersChange = (filters: TaskFilterValues) => {
    setStrategy(filters.strategy?.[0] as DataConnectDiscoverStrategy | undefined);
    setTriggerType(filters.triggerType?.[0] as DataConnectDiscoverTaskTriggerType | undefined);
    setStatuses((filters.status ?? []).map(String) as DataConnectDiscoverTaskStatus[]);
    setSelectedKeys([]);
    setPage(1);
  };
  const handleSortChange = (field: string, order: "asc" | "desc") => {
    setSort(field as DataConnectDiscoverTaskSort);
    setDirection(order);
    setSelectedKeys([]);
    setPage(1);
  };

  const columns: ColumnsType<DataConnectDiscoverTaskSummary> = [
    {
      dataIndex: "id",
      title: t("dataCatalog.taskManagement.columns.task"),
      width: 160,
      ellipsis: true,
      render: (value: string) => (
        <button className={styles.textLink} onClick={() => setDetailTaskId(value)} type="button">
          {value}
        </button>
      ),
    },
    {
      dataIndex: "catalogId",
      title: t("dataCatalog.taskManagement.columns.catalog"),
      width: 160,
      ellipsis: true,
      render: (value: string, record) => (
        <button
          className={styles.textLink}
          onClick={() => void navigate(`/data-catalog/catalog/${value}`)}
          type="button"
        >
          {record.catalogName ?? value}
        </button>
      ),
    },
    {
      // Let the resource column absorb extra space so the outer columns keep their widths.
      dataIndex: "resourceId",
      title: t("dataCatalog.taskManagement.columns.resource"),
      ellipsis: true,
      render: (value: string | undefined, record: DataConnectDiscoverTaskSummary) =>
        value ? (
          <button
            className={styles.textLink}
            onClick={() => void navigate(`/data-catalog/resource/${value}`)}
            type="button"
          >
            {record.resourceName ?? value}
          </button>
        ) : (
          "-"
        ),
    },
    {
      dataIndex: "strategy",
      title: t("dataCatalog.taskManagement.columns.strategy"),
      width: 180,
      filters: ["full_sync", "create_only", "cleanup_only", "count_only"].map((value) => ({
        text: t(`dataConnect.discoverStrategies.${value}`),
        value,
      })),
      filterMultiple: false,
      filteredValue: strategy ? [strategy] : null,
      render: (value) => t(`dataConnect.discoverStrategies.${value}`),
    },
    {
      dataIndex: "triggerType",
      title: t("dataCatalog.taskManagement.columns.trigger"),
      width: 150,
      filters: ["manual", "scheduled"].map((value) => ({
        text: t(`dataConnect.discoverTriggerTypes.${value}`),
        value,
      })),
      filterMultiple: false,
      filteredValue: triggerType ? [triggerType] : null,
      render: (value) => t(`dataConnect.discoverTriggerTypes.${value}`),
    },
    {
      dataIndex: "queuePriority",
      title: t("dataConnect.discoverQueuePriority"),
      width: 160,
      onHeaderCell: () => ({ className: styles.singleLineHeader }),
      render: (value: number) => <DiscoverTaskPriority priority={value} />,
    },
    {
      dataIndex: "status",
      title: t("dataCatalog.task.detailSections.status"),
      width: 120,
      filters: ["pending", "running", "completed", "failed", "cancelled"].map((value) => ({
        text: t(`dataConnect.discoverTaskStatuses.${value}`),
        value,
      })),
      filteredValue: statuses.length ? statuses : null,
      render: (value: DataConnectDiscoverTaskStatus, record) => (
        <DiscoverTaskStatusTag status={value} result={record.result} />
      ),
    },
    {
      dataIndex: "progress",
      title: t("dataCatalog.task.progress"),
      width: 200,
      onCell: () => ({ className: styles.progressCell }),
      render: (_, record) => <DiscoverTaskProgress task={record} />,
    },
    {
      dataIndex: "lastProgressTime",
      key: "last_progress_time",
      title: t("dataConnect.discoverLastProgressTime"),
      width: 180,
      sorter: true,
      render: formatTime,
    },
    {
      dataIndex: "finishTime",
      key: "finish_time",
      title: t("dataCatalog.task.finishedAt"),
      width: 180,
      sorter: true,
      render: formatTime,
    },
    {
      dataIndex: "createTime",
      key: "create_time",
      title: t("dataCatalog.task.createTime"),
      width: 180,
      sorter: true,
      render: formatTime,
    },
    {
      align: "center",
      fixed: "right",
      key: "actions",
      title: t("common.actions"),
      width: 84,
      render: (_, record) => {
        const menuItems: NonNullable<MenuProps["items"]> = [
          { key: "detail", label: t("common.detail") },
        ];
        if (canManageCatalogTasks && record.status !== "pending" && record.status !== "running") {
          menuItems.push({
            danger: true,
            key: "delete",
            label: t("common.delete"),
          });
        }
        return (
          <Dropdown
            menu={{
              items: menuItems,
              onClick: ({ key, domEvent }) => {
                domEvent.stopPropagation();
                if (key === "detail") {
                  setDetailTaskId(record.id);
                  return;
                }
                if (key === "delete") {
                  void modal.confirm({
                    title: t("dataConnect.discoverTaskDeleteConfirmTitle"),
                    content: t("dataConnect.discoverTaskDeleteConfirmDescription", {
                      id: record.id,
                    }),
                    okButtonProps: { danger: true },
                    onOk: async () => {
                      await deleteDataConnectDiscoverTask(record.id);
                      message.success(t("common.success"));
                      refreshTasks();
                    },
                  });
                }
              },
            }}
            trigger={["click"]}
          >
            <AppButton
              aria-label={t("dataConnect.moreActions")}
              className={styles.actionMore}
              icon={<EllipsisOutlined />}
              type="link"
            />
          </Dropdown>
        );
      },
    },
  ];

  return (
    <TaskPanel>
      <TaskManagementToolbar
        batchDeleteCount={batchDeleteTargets.length}
        columns={columns}
        direction={direction}
        onBatchDelete={canManageCatalogTasks ? handleBatchDelete : undefined}
        onFilterChange={handleFiltersChange}
        onRefresh={refreshTasks}
        onSortChange={handleSortChange}
        sort={sort}
      />
      <TaskTable
        canSelect={canManageCatalogTasks}
        error={error}
        loading={loading}
        data={tasks}
        columns={getTaskTableColumns(columns, sort, direction)}
        scroll={{ x: 2000 }}
        emptyTitle={t("dataCatalog.taskManagement.discover.empty")}
        isSelectionDisabled={(task) => task.status === "pending" || task.status === "running"}
        selectedKeys={selectedKeys}
        onSelectionChange={setSelectedKeys}
      />
      <Pagination
        page={page}
        pageSize={pageSize}
        total={total}
        onChange={(nextPage, nextSize) => {
          setSelectedKeys([]);
          if (nextSize !== pageSize) {
            setPage(1);
            setPageSize(nextSize);
            return;
          }
          setPage(nextPage);
        }}
      />
      {shownTaskId ? (
        <DataConnectDiscoverTaskDrawer
          catalogs={catalogs}
          onClose={closeDetail}
          open
          schedules={schedules}
          taskId={shownTaskId}
        />
      ) : null}
    </TaskPanel>
  );
}

async function listSemanticTasks(page: number, pageSize: number, filters: SemanticTaskFilters) {
  return listSemanticUnderstandingTasks(
    filters,
    { limit: pageSize, offset: (page - 1) * pageSize },
    { skipErrorToast: true },
  );
}

async function deleteSemanticTask(id: string) {
  return deleteSemanticUnderstandingTask(id);
}

export function SemanticUnderstandingTaskListPanel() {
  const { t } = useTranslation();
  const { message, modal, runtimeConfig } = useAppServices();
  const navigate = useNavigate();
  const [tasks, setTasks] = useState<SemanticTask[]>([]);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [total, setTotal] = useState(0);
  const [scope, setScope] = useState<SemanticTask["scope"]>();
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [statuses, setStatuses] = useState<SemanticTaskStatus[]>([]);
  const [applyMode, setApplyMode] = useState<string>();
  const [applied, setApplied] = useState<boolean>();
  const [sort, setSort] = useState<NonNullable<SemanticTaskFilters["sort"]>>("create_time");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const { forgetLinkedTask, linkedTaskId } = useLinkedTaskId("semantic-understanding");
  const shownTaskId = detailTaskId ?? linkedTaskId;
  const closeDetail = () => {
    setDetailTaskId(null);
    forgetLinkedTask();
  };
  const taskRequestIdRef = useRef(0);
  const canManageCatalogTasks = hasPermissions({
    currentPermissions: runtimeConfig.currentUser.permissions,
    requiredPermissions: "catalog:task_manage",
  });
  const load = useCallback(async () => {
    const requestId = ++taskRequestIdRef.current;
    setLoading(true);
    setError(null);
    try {
      const result = await listSemanticTasks(page, pageSize, {
        scope,
        statuses: statuses.length === 0 ? undefined : statuses,
        applyMode,
        applied,
        sort,
        direction,
      });
      if (requestId === taskRequestIdRef.current) {
        setTasks(result.items);
        setTotal(result.total);
        const lastPage = getLastTablePage(result.total, pageSize);
        if (page > lastPage) {
          setSelectedKeys([]);
          setPage(lastPage);
        }
      }
    } catch (loadError) {
      if (requestId === taskRequestIdRef.current) {
        setError(extractRequestErrorMessage(loadError));
      }
    } finally {
      if (requestId === taskRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [applied, applyMode, direction, page, pageSize, scope, sort, statuses]);
  const refreshTasks = useCallback(() => setRefreshVersion((version) => version + 1), []);

  useEffect(() => {
    void load();
    return () => {
      taskRequestIdRef.current += 1;
    };
  }, [load, refreshVersion]);
  const batchDeleteTargets = tasks.filter(
    (task) =>
      selectedKeys.includes(task.id) && task.status !== "pending" && task.status !== "running",
  );
  const handleBatchDelete = () => {
    if (batchDeleteTargets.length === 0) return;
    void modal.confirm({
      title: t("dataCatalog.task.batchDeleteSemanticConfirmTitle", {
        count: batchDeleteTargets.length,
      }),
      content: t("dataCatalog.task.deleteConfirmContent"),
      okText: t("common.delete"),
      cancelText: t("common.cancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        const results = await Promise.allSettled(
          batchDeleteTargets.map((task) => deleteSemanticTask(task.id)),
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed)
          message.error(
            t("dataCatalog.task.batchDeletePartial", { failed, total: batchDeleteTargets.length }),
          );
        else message.success(t("common.success"));
        setSelectedKeys([]);
        refreshTasks();
      },
    });
  };
  const handleFiltersChange = (filters: TaskFilterValues) => {
    setScope(filters.scope?.[0] as SemanticTask["scope"] | undefined);
    setApplyMode(filters.applyMode?.[0] as string | undefined);
    setStatuses((filters.status ?? []).map(String) as SemanticTaskStatus[]);
    setApplied(filters.applied?.[0] === undefined ? undefined : filters.applied[0] === "true");
    setSelectedKeys([]);
    setPage(1);
  };
  const handleSortChange = (field: string, order: "asc" | "desc") => {
    setSort(field as NonNullable<SemanticTaskFilters["sort"]>);
    setDirection(order);
    setSelectedKeys([]);
    setPage(1);
  };

  const columns: ColumnsType<SemanticTask> = [
    {
      dataIndex: "id",
      title: t("dataCatalog.taskManagement.columns.task"),
      width: 160,
      ellipsis: true,
      render: (value: string) => (
        <button className={styles.textLink} onClick={() => setDetailTaskId(value)} type="button">
          {value}
        </button>
      ),
    },
    {
      dataIndex: "catalogId",
      title: t("dataCatalog.taskManagement.columns.catalog"),
      width: 160,
      ellipsis: true,
      render: (value: string, record) => (
        <button
          className={styles.textLink}
          onClick={() => void navigate(`/data-catalog/catalog/${value}`)}
          type="button"
        >
          {record.catalogName ?? value}
        </button>
      ),
    },
    {
      // Let the resource column absorb extra space so the outer columns keep their widths.
      dataIndex: "resourceId",
      title: t("dataCatalog.taskManagement.columns.resource"),
      ellipsis: true,
      render: (value: string | undefined, record) =>
        value ? (
          <button
            className={styles.textLink}
            onClick={() => void navigate(`/data-catalog/resource/${value}`)}
            type="button"
          >
            {record.resourceName ?? value}
          </button>
        ) : (
          "-"
        ),
    },
    {
      dataIndex: "scope",
      title: t("dataCatalog.taskManagement.columns.scope"),
      width: 144,
      onHeaderCell: () => ({ className: styles.singleLineHeader }),
      filters: ["catalog", "resource"].map((value) => ({
        text: t(`dataCatalog.taskManagement.scope.${value}`),
        value,
      })),
      filterMultiple: false,
      filteredValue: scope ? [scope] : null,
      render: (value) => t(`dataCatalog.taskManagement.scope.${value}`),
    },
    {
      dataIndex: "applyMode",
      title: t("dataCatalog.taskManagement.columns.applyMode"),
      width: 144,
      onHeaderCell: () => ({ className: styles.singleLineHeader }),
      filters: ["dry_run", "fill_empty", "force"].map((value) => ({
        text: t(
          `dataCatalog.taskManagement.applyMode.${value === "dry_run" ? "dryRun" : value === "fill_empty" ? "fillEmpty" : "force"}`,
        ),
        value,
      })),
      filterMultiple: false,
      filteredValue: applyMode ? [applyMode] : null,
      render: (value: string) =>
        value === "dry_run"
          ? t("dataCatalog.taskManagement.applyMode.dryRun")
          : value === "force"
            ? t("dataCatalog.taskManagement.applyMode.force")
            : value === "fill_empty"
              ? t("dataCatalog.taskManagement.applyMode.fillEmpty")
              : value,
    },
    {
      dataIndex: "status",
      title: t("dataCatalog.task.detailSections.status"),
      width: 120,
      filters: ["pending", "running", "completed", "failed", "cancelled"].map((value) => ({
        text: t(`dataCatalog.taskManagement.semanticStatus.${value}`),
        value,
      })),
      filteredValue: statuses.length ? statuses : null,
      render: (value: SemanticTaskStatus) => <SemanticTaskStatusTag status={value} />,
    },
    {
      dataIndex: "applied",
      title: t("dataCatalog.taskManagement.columns.applied"),
      width: 160,
      filters: [true, false].map((value) => ({
        text: t(
          value
            ? "dataCatalog.taskManagement.applied.applied"
            : "dataCatalog.taskManagement.applied.notApplied",
        ),
        value: String(value),
      })),
      filterMultiple: false,
      filteredValue: applied === undefined ? null : [String(applied)],
      render: (value: boolean) => <SemanticTaskAppliedTag applied={value} />,
    },
    {
      dataIndex: "confidence",
      title: t("dataCatalog.taskManagement.columns.confidence"),
      width: 140,
      render: (value) => `${Math.round(value * 100)}%`,
    },
    {
      dataIndex: "finishTime",
      key: "finish_time",
      title: t("dataCatalog.task.finishedAt"),
      width: 180,
      sorter: true,
      render: formatTime,
    },
    {
      dataIndex: "createTime",
      key: "create_time",
      title: t("dataCatalog.task.createTime"),
      width: 180,
      sorter: true,
      render: formatTime,
    },
    {
      align: "center",
      fixed: "right",
      key: "actions",
      title: t("common.actions"),
      width: 84,
      render: (_, record) => {
        const menuItems: NonNullable<MenuProps["items"]> = [
          { key: "detail", label: t("common.detail") },
        ];
        if (canManageCatalogTasks && record.status !== "pending" && record.status !== "running") {
          menuItems.push({
            danger: true,
            key: "delete",
            label: t("common.delete"),
          });
        }
        return (
          <Dropdown
            menu={{
              items: menuItems,
              onClick: ({ key, domEvent }) => {
                domEvent.stopPropagation();
                if (key === "detail") {
                  setDetailTaskId(record.id);
                  return;
                }
                if (key === "delete") {
                  void modal.confirm({
                    title: t("dataCatalog.taskManagement.semantic.deleteTitle"),
                    content: t("dataCatalog.taskManagement.semantic.deleteDescription", {
                      id: record.id,
                    }),
                    okButtonProps: { danger: true },
                    onOk: async () => {
                      await deleteSemanticTask(record.id);
                      message.success(t("common.success"));
                      refreshTasks();
                    },
                  });
                }
              },
            }}
            trigger={["click"]}
          >
            <AppButton
              aria-label={t("dataConnect.moreActions")}
              className={styles.actionMore}
              icon={<EllipsisOutlined />}
              type="link"
            />
          </Dropdown>
        );
      },
    },
  ];
  return (
    <TaskPanel>
      <TaskManagementToolbar
        batchDeleteCount={batchDeleteTargets.length}
        columns={columns}
        direction={direction}
        onBatchDelete={canManageCatalogTasks ? handleBatchDelete : undefined}
        onFilterChange={handleFiltersChange}
        onRefresh={refreshTasks}
        onSortChange={handleSortChange}
        sort={sort}
      />
      <TaskTable
        canSelect={canManageCatalogTasks}
        error={error}
        loading={loading}
        data={tasks}
        columns={getTaskTableColumns(columns, sort, direction)}
        scroll={{ x: 1800 }}
        emptyTitle={t("dataCatalog.taskManagement.semantic.empty")}
        isSelectionDisabled={(task) => task.status === "pending" || task.status === "running"}
        selectedKeys={selectedKeys}
        onSelectionChange={setSelectedKeys}
      />
      <Pagination
        page={page}
        pageSize={pageSize}
        total={total}
        onChange={(nextPage, nextSize) => {
          setSelectedKeys([]);
          if (nextSize !== pageSize) {
            setPage(1);
            setPageSize(nextSize);
            return;
          }
          setPage(nextPage);
        }}
      />
      <SemanticUnderstandingTaskDetailDrawer
        onApplied={refreshTasks}
        onClose={closeDetail}
        open={Boolean(shownTaskId)}
        taskId={shownTaskId ?? ""}
      />
    </TaskPanel>
  );
}

function TaskTable<T extends { id: string; status: string }>({
  canSelect,
  error,
  loading,
  data,
  columns,
  emptyTitle,
  isSelectionDisabled,
  selectedKeys,
  onSelectionChange,
  scroll,
}: {
  scroll?: TableProps<T>["scroll"];
  canSelect: boolean;
  error: string | null;
  loading: boolean;
  data: T[];
  columns: ColumnsType<T>;
  emptyTitle: string;
  isSelectionDisabled: (task: T) => boolean;
  selectedKeys?: string[];
  onSelectionChange?: (keys: string[]) => void;
}) {
  const { t } = useTranslation();
  return (
    <TableSurface className={styles.tableSurface}>
      {error ? (
        <Alert
          description={t("dataCatalog.loadErrorRefreshHint")}
          message={error}
          showIcon
          type="error"
        />
      ) : (
        <AppTable
          columns={columns}
          dataSource={data}
          locale={{
            emptyText: <EmptyStatePanel icon={<UnorderedListOutlined />} title={emptyTitle} />,
          }}
          loading={loading}
          pagination={false}
          rowKey="id"
          rowSelection={
            canSelect && selectedKeys && onSelectionChange
              ? {
                  columnWidth: 32,
                  selectedRowKeys: selectedKeys,
                  onChange: (keys) => onSelectionChange(keys.map(String)),
                  getCheckboxProps: (task) => ({ disabled: isSelectionDisabled(task) }),
                }
              : undefined
          }
          scroll={scroll}
          tableLayout="fixed"
        />
      )}
    </TableSurface>
  );
}

function Pagination({
  page,
  pageSize,
  total,
  onChange,
}: {
  page: number;
  pageSize: number;
  total: number;
  onChange: (page: number, pageSize: number) => void;
}) {
  const { t } = useTranslation();
  return total > 0 || page > 1 ? (
    <TablePaginationBar
      current={page}
      pageSize={pageSize}
      total={total}
      showSizeChanger
      showTotal={() => t("dataCatalog.task.totalCount", { count: total })}
      onChange={onChange}
    />
  ) : null;
}
