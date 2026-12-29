/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { EllipsisOutlined, ReloadOutlined, SearchOutlined } from "@ant-design/icons";
import { Alert, Dropdown, Input, Select, Switch, Tabs, Tooltip, type MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import type {
  DataConnectDiscoverSceneProps,
  DataConnectDiscoverTab,
} from "@/modules/data-connect/contracts/scenes";
import { useAppServices } from "@/framework/context/use-app-services";
import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { PermissionGate } from "@/framework/permission/PermissionGate";
import { hasPermissions } from "@/framework/permission/has-permissions";
import {
  extractRequestErrorMessage,
  isRequestConflict,
  isRequestForbidden,
} from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { EmptyStatePanel } from "@/framework/ui/common/EmptyStatePanel";
import { LightStatusTag, type LightStatusTone } from "@/framework/ui/common/LightStatusTag";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { TableSurface } from "@/framework/ui/common/TableSurface";
import { getLastTablePage } from "@/framework/ui/common/table-pagination";
import { getCatalog, hasCatalogOperation } from "@/shared/catalog";
import {
  createDataConnectDiscoverSchedule,
  deleteDataConnectDiscoverTask,
  deleteDataConnectDiscoverSchedule,
  getDataConnectDiscoverSchedule,
  listDataConnectDiscoverSchedules,
  listDataConnectDiscoverTasks,
  setDataConnectDiscoverScheduleEnabled,
  triggerDataConnectDiscover,
  updateDataConnectDiscoverSchedule,
} from "@/modules/data-connect/services/discover.service";
import type { DataConnectRecord } from "@/modules/data-connect/types/data-connect";
import type {
  DataConnectDiscoverSchedule,
  DataConnectDiscoverSchedulePayload,
  DataConnectDiscoverStrategy,
  DataConnectDiscoverTask,
  DataConnectDiscoverTaskSort,
  DataConnectDiscoverTaskSummary,
  DataConnectDiscoverTaskStatus,
  DataConnectDiscoverTaskTriggerType,
} from "@/modules/data-connect/types/discover";
import { isPartiallyCompletedDiscoverTask } from "@/modules/data-connect/utils/discover-task-status";
import { formatDiscoverTaskTime } from "@/modules/data-connect/utils/discover-task-time";
import {
  DiscoverScheduleFormModal,
  type DiscoverScheduleFormModalSubmitPayload,
} from "@/modules/data-connect/components/DiscoverScheduleFormModal";
import { DiscoverRunNowModal } from "@/modules/data-connect/components/DiscoverRunNowModal";
import { DataConnectDiscoverTaskDrawer } from "@/modules/data-connect/components/DataConnectDiscoverTaskDrawer";
import { DataConnectPageHeader } from "@/modules/data-connect/components/DataConnectPageHeader";
import taskStyles from "@/framework/ui/common/TaskDetailDrawer.module.css";

import { ScheduleRunResultView } from "@/shared/schedule";
import {
  TaskManagementToolbar,
  type TaskFilterValues,
} from "@/shared/task-management/TaskManagementToolbar";
import { getTaskTableColumns } from "@/shared/task-management/task-table-columns";

import { supportsCatalogDiscovery } from "../lib/catalog-discovery";
import { listDataConnectConnectorTypes } from "../services/data-connect.service";

import styles from "./DataConnectDiscoverScene.module.css";
import { useAssistantPage, useAssistantRefresh } from "@/shared/assistant";
import { switchTabAction } from "@/shared/assistant/actions";

type ScheduleModalState =
  { mode: "create"; scheduleId?: undefined } | { mode: "edit"; scheduleId: string } | null;

type EnabledFilterValue = "all" | "disabled" | "enabled";
type TaskStatusFilterValue = DataConnectDiscoverTaskStatus[];
type TaskTriggerTypeFilterValue = "all" | DataConnectDiscoverTask["triggerType"];
type TaskScheduleScope = Pick<DataConnectDiscoverSchedule, "catalogId" | "id" | "name">;

const DISCOVER_STRATEGIES = ["full_sync", "create_only", "cleanup_only", "count_only"] as const;

const SCHEDULE_SORTS = {
  "name:asc": { sort: "name", direction: "asc" },
  "name:desc": { sort: "name", direction: "desc" },
  "next_run:asc": { sort: "next_run", direction: "asc" },
  "next_run:desc": { sort: "next_run", direction: "desc" },
  "update_time:asc": { sort: "update_time", direction: "asc" },
  "update_time:desc": { sort: "update_time", direction: "desc" },
} as const;

const SCHEDULE_SORT_LABELS = {
  name: "common.name",
  next_run: "dataConnect.discoverNextRun",
  update_time: "dataConnect.updateTime",
} as const;

function renderTableTime(value?: number) {
  return <span className={styles.timeText}>{formatDiscoverTaskTime(value)}</span>;
}

function DiscoverTaskProgress({ task }: { task: DataConnectDiscoverTaskSummary }) {
  const percent = Math.max(0, Math.min(100, task.progress));
  const fillClass =
    task.status === "completed"
      ? taskStyles.progressFillDone
      : task.status === "failed"
        ? taskStyles.progressFillFailed
        : task.status === "cancelled" || task.status === "pending"
          ? taskStyles.progressFillMuted
          : taskStyles.progressFillVector;
  return (
    <div className={taskStyles.progressWrapCompact}>
      <div className={taskStyles.progressTrack}>
        <span
          className={[taskStyles.progressFill, fillClass].join(" ")}
          style={{ width: `${percent}%` }}
        />
      </div>
      <div className={taskStyles.progressMetaCompact}>
        <span>{`${percent}%`}</span>
      </div>
    </div>
  );
}

function DiscoverTaskPriority({ priority }: { priority: number }) {
  const { t } = useTranslation();
  const level = priority <= 10 ? "low" : priority >= 30 ? "high" : "normal";
  const tone = level === "high" ? "warning" : "neutral";
  return (
    <LightStatusTag tone={tone}>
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

export function DataConnectDiscoverScene({
  activeTab: controlledActiveTab,
  catalogId,
  taskScheduleId: controlledTaskScheduleId,
  onBackToConnections,
  onTabChange,
}: DataConnectDiscoverSceneProps) {
  const { t } = useTranslation();
  const { message, modal, runtimeConfig } = useAppServices();
  const navigate = useNavigate();
  const [internalActiveTab, setInternalActiveTab] = useState<DataConnectDiscoverTab>("tasks");
  const activeTab = controlledActiveTab ?? internalActiveTab;
  const [selectedScope, setSelectedScope] = useState<TaskScheduleScope>();
  const currentScope = selectedScope?.catalogId === catalogId ? selectedScope : undefined;
  const taskScheduleId =
    controlledTaskScheduleId === undefined
      ? currentScope?.id
      : (controlledTaskScheduleId ?? undefined);
  const changeActiveTab = useCallback(
    (nextTab: DataConnectDiscoverTab, schedule?: TaskScheduleScope) => {
      setInternalActiveTab(nextTab);
      setSelectedScope(schedule);
      onTabChange?.(nextTab, schedule?.id);
    },
    [onTabChange],
  );
  const [keyword, setKeyword] = useState("");
  const debouncedKeyword = useDebouncedValue(keyword.trim());
  const selectedCatalogId = catalogId;
  const [enabledFilter, setEnabledFilter] = useState<EnabledFilterValue>("all");
  const [scheduleStrategyFilter, setScheduleStrategyFilter] =
    useState<DataConnectDiscoverStrategy>();
  const [scheduleSorting, setScheduleSorting] = useState<keyof typeof SCHEDULE_SORTS>("name:asc");
  const [taskStatusFilter, setTaskStatusFilter] = useState<TaskStatusFilterValue>([]);
  const [taskTriggerTypeFilter, setTaskTriggerTypeFilter] =
    useState<TaskTriggerTypeFilterValue>("all");
  const [taskStrategyFilter, setTaskStrategyFilter] = useState<DataConnectDiscoverStrategy>();
  const [taskSort, setTaskSort] = useState<DataConnectDiscoverTaskSort>("create_time");
  const [taskDirection, setTaskDirection] = useState<"asc" | "desc">("desc");
  const [catalogs, setCatalogs] = useState<DataConnectRecord[]>([]);
  const [schedules, setSchedules] = useState<DataConnectDiscoverSchedule[]>([]);
  const [tasks, setTasks] = useState<DataConnectDiscoverTaskSummary[]>([]);
  const [schedulePage, setSchedulePage] = useState(1);
  const [schedulePageSize, setSchedulePageSize] = useState(10);
  const [scheduleTotal, setScheduleTotal] = useState(0);
  const [taskPage, setTaskPage] = useState(1);
  const [taskPageSize, setTaskPageSize] = useState(10);
  const [taskTotal, setTaskTotal] = useState(0);
  const [scheduleRefreshVersion, setScheduleRefreshVersion] = useState(0);
  const [taskRefreshVersion, setTaskRefreshVersion] = useState(0);
  const [loadingSchedules, setLoadingSchedules] = useState(false);
  const [loadingTasks, setLoadingTasks] = useState(false);
  const [catalogsLoaded, setCatalogsLoaded] = useState(false);
  const [catalogDiscoveryUnavailable, setCatalogDiscoveryUnavailable] = useState(false);
  const [catalogAccessDenied, setCatalogAccessDenied] = useState(false);
  const [authorizedCatalogId, setAuthorizedCatalogId] = useState<string | null>(null);
  const [scheduleError, setScheduleError] = useState<string | null>(null);
  const [taskError, setTaskError] = useState<string | null>(null);
  const [catalogError, setCatalogError] = useState<string | null>(null);
  const catalogRequestIdRef = useRef(0);
  const scheduleRequestIdRef = useRef(0);
  const taskRequestIdRef = useRef(0);
  const [scheduleModalState, setScheduleModalState] = useState<ScheduleModalState>(null);
  const [scheduleModalSubmitting, setScheduleModalSubmitting] = useState(false);
  const [editingSchedule, setEditingSchedule] = useState<DataConnectDiscoverSchedule | null>(null);
  const [triggeringScheduleId, setTriggeringScheduleId] = useState<string | null>(null);
  const [runNowOpen, setRunNowOpen] = useState(false);
  const [runNowSubmitting, setRunNowSubmitting] = useState(false);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [selectedTaskKeys, setSelectedTaskKeys] = useState<string[]>([]);
  const catalogInteractionIdentityRef = useRef({ catalogId: selectedCatalogId });
  if (catalogInteractionIdentityRef.current.catalogId !== selectedCatalogId) {
    catalogInteractionIdentityRef.current = { catalogId: selectedCatalogId };
  }
  const canManageCatalogTasks = hasPermissions({
    currentPermissions: runtimeConfig.currentUser.permissions,
    requiredPermissions: "catalog:task_manage",
  });
  const batchDeleteTaskTargets = tasks.filter(
    (task) =>
      selectedTaskKeys.includes(task.id) && task.status !== "pending" && task.status !== "running",
  );

  const handleBatchDeleteTasks = () => {
    if (!batchDeleteTaskTargets.length) return;
    const catalogIdentity = catalogInteractionIdentityRef.current;
    void modal.confirm({
      title: t("dataCatalog.task.batchDeleteDiscoveryConfirmTitle", {
        count: batchDeleteTaskTargets.length,
      }),
      content: t("dataCatalog.task.deleteConfirmContent"),
      okText: t("common.delete"),
      cancelText: t("common.cancel"),
      okButtonProps: { danger: true },
      onOk: async () => {
        if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
        const results = await Promise.allSettled(
          batchDeleteTaskTargets.map((task) => deleteDataConnectDiscoverTask(task.id)),
        );
        if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed) {
          message.error(
            t("dataCatalog.task.batchDeletePartial", {
              failed,
              total: batchDeleteTaskTargets.length,
            }),
          );
        } else {
          message.success(t("common.success"));
        }
        setSelectedTaskKeys([]);
        setTaskRefreshVersion((version) => version + 1);
      },
    });
  };
  const editingScheduleIdentityKey = scheduleModalState
    ? scheduleModalState.mode === "edit"
      ? `${selectedCatalogId}:edit:${scheduleModalState.scheduleId}`
      : `${selectedCatalogId}:create`
    : null;
  const editingScheduleIdentityRef = useRef({
    generation: 0,
    key: editingScheduleIdentityKey,
  });
  if (editingScheduleIdentityRef.current.key !== editingScheduleIdentityKey) {
    editingScheduleIdentityRef.current = {
      generation: editingScheduleIdentityRef.current.generation + 1,
      key: editingScheduleIdentityKey,
    };
  }

  const catalogNameMap = useMemo(
    () => new Map(catalogs.map((item) => [item.id, item.name])),
    [catalogs],
  );

  const selectedCatalogName = selectedCatalogId ? catalogNameMap.get(selectedCatalogId) : undefined;
  const catalogAccessConfirmed = Boolean(
    catalogsLoaded &&
    authorizedCatalogId === selectedCatalogId &&
    !catalogError &&
    !catalogAccessDenied,
  );

  const activeTaskCount = useMemo(
    () => tasks.filter((item) => item.status === "pending" || item.status === "running").length,
    [tasks],
  );
  const loadCatalogs = useCallback(async () => {
    const requestId = ++catalogRequestIdRef.current;
    setCatalogsLoaded(false);
    setCatalogAccessDenied(false);
    setCatalogDiscoveryUnavailable(false);
    setAuthorizedCatalogId(null);
    setCatalogError(null);

    try {
      const catalog = await getCatalog(selectedCatalogId, { skipErrorToast: true });
      if (catalogRequestIdRef.current !== requestId) return;
      if (!catalog || !hasCatalogOperation(catalog, "task_manage")) {
        setCatalogs([]);
        setCatalogAccessDenied(true);
        return;
      }

      const connectorTypes =
        catalog.type === "logical"
          ? []
          : await listDataConnectConnectorTypes({ skipErrorToast: true });
      if (catalogRequestIdRef.current !== requestId) return;

      setCatalogs([catalog]);
      const supported = supportsCatalogDiscovery(catalog, connectorTypes);
      setCatalogDiscoveryUnavailable(!supported);
      if (supported) setAuthorizedCatalogId(selectedCatalogId);
    } catch (error) {
      if (catalogRequestIdRef.current !== requestId) return;
      const accessDenied = isRequestForbidden(error);
      setCatalogs([]);
      setCatalogAccessDenied(accessDenied);
      setAuthorizedCatalogId(null);
      if (!accessDenied) {
        setCatalogError(extractRequestErrorMessage(error));
      }
    } finally {
      if (catalogRequestIdRef.current === requestId) {
        setCatalogsLoaded(true);
      }
    }
  }, [selectedCatalogId]);

  const loadSchedules = useCallback(async () => {
    const catalogIdentity = catalogInteractionIdentityRef.current;
    if (catalogIdentity.catalogId !== selectedCatalogId) return;
    const requestId = ++scheduleRequestIdRef.current;
    const isCurrentRequest = () =>
      scheduleRequestIdRef.current === requestId &&
      catalogInteractionIdentityRef.current === catalogIdentity;
    setLoadingSchedules(true);
    setScheduleError(null);

    try {
      const result = await listDataConnectDiscoverSchedules(
        {
          catalogId: selectedCatalogId,
          enabled: enabledFilter === "all" ? undefined : enabledFilter === "enabled",
          keyword: debouncedKeyword,
          page: schedulePage,
          pageSize: schedulePageSize,
          ...SCHEDULE_SORTS[scheduleSorting],
          strategy: scheduleStrategyFilter,
        },
        { skipErrorToast: true },
      );
      if (!isCurrentRequest()) return;
      setSchedules(result.items);
      setScheduleTotal(result.total);
      const lastPage = getLastTablePage(result.total, schedulePageSize);
      if (schedulePage > lastPage) setSchedulePage(lastPage);
    } catch (error) {
      if (!isCurrentRequest()) return;
      setSchedules([]);
      setScheduleTotal(0);
      setScheduleError(extractRequestErrorMessage(error));
    } finally {
      if (isCurrentRequest()) {
        setLoadingSchedules(false);
      }
    }
  }, [
    debouncedKeyword,
    enabledFilter,
    schedulePage,
    schedulePageSize,
    scheduleSorting,
    scheduleStrategyFilter,
    selectedCatalogId,
  ]);

  const loadTasks = useCallback(async () => {
    const catalogIdentity = catalogInteractionIdentityRef.current;
    if (catalogIdentity.catalogId !== selectedCatalogId) return;
    const requestId = ++taskRequestIdRef.current;
    const isCurrentRequest = () =>
      taskRequestIdRef.current === requestId &&
      catalogInteractionIdentityRef.current === catalogIdentity;
    setLoadingTasks(true);
    setTaskError(null);

    try {
      const result = await listDataConnectDiscoverTasks(
        {
          catalogId: selectedCatalogId,
          page: taskPage,
          pageSize: taskPageSize,
          direction: taskDirection,
          scheduleId: taskScheduleId,
          sort: taskSort,
          statuses: taskStatusFilter.length === 0 ? undefined : taskStatusFilter,
          strategy: taskStrategyFilter,
          triggerType: taskTriggerTypeFilter === "all" ? undefined : taskTriggerTypeFilter,
        },
        { skipErrorToast: true },
      );
      if (!isCurrentRequest()) return;
      setTasks(result.items);
      setTaskTotal(result.total);
      const lastPage = getLastTablePage(result.total, taskPageSize);
      if (taskPage > lastPage) {
        setSelectedTaskKeys([]);
        setTaskPage(lastPage);
      }
    } catch (error) {
      if (!isCurrentRequest()) return;
      setTasks([]);
      setTaskTotal(0);
      setTaskError(extractRequestErrorMessage(error));
    } finally {
      if (isCurrentRequest()) {
        setLoadingTasks(false);
      }
    }
  }, [
    selectedCatalogId,
    taskPage,
    taskPageSize,
    taskDirection,
    taskSort,
    taskScheduleId,
    taskStrategyFilter,
    taskTriggerTypeFilter,
    taskStatusFilter,
  ]);

  const handleTaskFiltersChange = (filters: TaskFilterValues) => {
    setTaskStrategyFilter(filters.strategy?.[0] as DataConnectDiscoverStrategy | undefined);
    setTaskTriggerTypeFilter(
      (filters.triggerType?.[0] as DataConnectDiscoverTaskTriggerType | undefined) ?? "all",
    );
    setTaskStatusFilter((filters.status ?? []).map(String) as TaskStatusFilterValue);
    setSelectedTaskKeys([]);
    setTaskPage(1);
  };

  const handleTaskSortChange = (field: string, order: "asc" | "desc") => {
    setTaskSort(field as DataConnectDiscoverTaskSort);
    setTaskDirection(order);
    setSelectedTaskKeys([]);
    setTaskPage(1);
  };

  const openTasksForSchedule = (schedule: TaskScheduleScope) => {
    setTaskStatusFilter([]);
    setTaskStrategyFilter(undefined);
    setTaskTriggerTypeFilter("all");
    changeActiveTab("tasks", schedule);
  };

  // Reload through the effects so an async mutation always uses the current query.
  const refreshLists = useCallback(() => {
    setScheduleRefreshVersion((version) => version + 1);
    setTaskRefreshVersion((version) => version + 1);
  }, []);

  useAssistantPage({
    context: { selection: catalogId ? [{ type: "catalog", id: catalogId }] : [] },
    actions: [
      switchTabAction(["tasks", "schedules"], (tab) =>
        changeActiveTab(tab as DataConnectDiscoverTab),
      ),
    ],
  });
  useAssistantRefresh([{ type: "discover_task" }, { type: "schedule" }], refreshLists);

  const runDiscover = useCallback(
    async (targetCatalogId: string, strategy?: DataConnectDiscoverSchedule["strategy"]) => {
      const catalogIdentity = catalogInteractionIdentityRef.current;
      if (catalogIdentity.catalogId !== targetCatalogId) return null;
      const result = await triggerDataConnectDiscover(targetCatalogId, strategy);
      if (
        catalogInteractionIdentityRef.current !== catalogIdentity ||
        catalogIdentity.catalogId !== targetCatalogId
      ) {
        return null;
      }
      void message.success(t("dataConnect.discoverTriggerSuccess"));
      setDetailTaskId(result.id);
      changeActiveTab("tasks");
      refreshLists();
      return result;
    },
    [changeActiveTab, message, refreshLists, t],
  );

  useEffect(() => {
    void loadCatalogs();
  }, [loadCatalogs]);

  useEffect(() => {
    scheduleRequestIdRef.current += 1;
    taskRequestIdRef.current += 1;
    setSchedules([]);
    setScheduleTotal(0);
    setScheduleError(null);
    setLoadingSchedules(false);
    setTasks([]);
    setTaskTotal(0);
    setTaskError(null);
    setLoadingTasks(false);
    setSelectedTaskKeys([]);
    setDetailTaskId(null);
    setTaskStatusFilter([]);
    setTaskStrategyFilter(undefined);
    setTaskTriggerTypeFilter("all");
    setTaskPage(1);
    setSelectedScope(undefined);
    setScheduleModalState(null);
    setScheduleModalSubmitting(false);
    setEditingSchedule(null);
    setTriggeringScheduleId(null);
    setRunNowOpen(false);
    setRunNowSubmitting(false);
  }, [selectedCatalogId]);

  useEffect(() => {
    taskRequestIdRef.current += 1;
    setTasks([]);
    setTaskTotal(0);
    setSelectedTaskKeys([]);
    setTaskPage(1);
  }, [taskScheduleId]);

  useEffect(() => {
    if (catalogAccessConfirmed) {
      void loadSchedules();
    }
  }, [catalogAccessConfirmed, loadSchedules, scheduleRefreshVersion]);

  useEffect(() => {
    if (catalogAccessConfirmed) {
      void loadTasks();
    }
  }, [catalogAccessConfirmed, loadTasks, taskRefreshVersion]);

  const scheduleColumns: ColumnsType<DataConnectDiscoverSchedule> = [
    {
      dataIndex: "name",
      width: 240,
      title: t("dataConnect.discoverScheduleName"),
    },
    {
      dataIndex: "strategy",
      width: 180,
      title: t("dataConnect.discoverStrategy"),
      render: (value: DataConnectDiscoverSchedule["strategy"]) =>
        t(`dataConnect.discoverStrategies.${value}`),
    },
    {
      dataIndex: "cronExpr",
      width: 120,
      title: t("dataConnect.discoverCronExpr"),
    },
    {
      dataIndex: "enabled",
      width: 96,
      title: t("dataConnect.discoverStatusFilter"),
      render: (value: boolean, record) => (
        <PermissionGate permissions="catalog:task_manage">
          <Switch
            checked={value}
            onChange={(checked) => {
              const catalogIdentity = catalogInteractionIdentityRef.current;
              void modal.confirm({
                title: checked
                  ? t("dataConnect.discoverScheduleEnableConfirmTitle")
                  : t("dataConnect.discoverScheduleDisableConfirmTitle"),
                content: checked
                  ? t("dataConnect.discoverScheduleEnableConfirmDescription", {
                      name: record.name,
                    })
                  : t("dataConnect.discoverScheduleDisableConfirmDescription", {
                      name: record.name,
                    }),
                okText: checked ? t("common.enable") : t("common.disable"),
                cancelText: t("common.cancel"),
                okButtonProps: checked ? undefined : { danger: true },
                onOk: async () => {
                  if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                  try {
                    await setDataConnectDiscoverScheduleEnabled(record.id, checked);
                    if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                    message.success(t("common.success"));
                    refreshLists();
                  } catch (error) {
                    if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                    void message.error(extractRequestErrorMessage(error));
                    throw error;
                  }
                },
              });
            }}
          />
        </PermissionGate>
      ),
    },
    {
      dataIndex: "lastRun",
      className: styles.timeText,
      width: 180,
      title: t("dataConnect.discoverLastRun"),
    },
    {
      key: "lastResult",
      width: 260,
      title: t("common.schedule.lastResult"),
      render: (_, record) => (
        <ScheduleRunResultView status={record.lastStatus} message={record.lastMessage} />
      ),
    },
    {
      dataIndex: "nextRun",
      className: styles.timeText,
      width: 180,
      title: t("dataConnect.discoverNextRun"),
    },
    {
      dataIndex: "updateTime",
      className: styles.timeText,
      width: 180,
      title: t("dataConnect.updateTime"),
    },
    {
      key: "actions",
      className: styles.taskActionCell,
      title: t("common.actions"),
      align: "center",
      width: 96,
      fixed: "right",
      render: (_, record) => {
        const items: NonNullable<MenuProps["items"]> = [
          {
            key: "view",
            label: t("dataConnect.discoverViewTasks"),
            onClick: () => {
              openTasksForSchedule(record);
            },
          },
        ];
        if (canManageCatalogTasks) {
          items.push(
            {
              key: "edit",
              label: t("common.edit"),
              onClick: () => {
                setScheduleModalState({ mode: "edit", scheduleId: record.id });
              },
            },
            {
              key: "run",
              label: t("dataConnect.discoverRunSchedule"),
              disabled: triggeringScheduleId === record.id,
              onClick: () => {
                const catalogIdentity = catalogInteractionIdentityRef.current;
                void modal.confirm({
                  title: t("dataConnect.discoverRunScheduleConfirmTitle"),
                  content: t("dataConnect.discoverRunScheduleConfirmDescription", {
                    name: record.name,
                  }),
                  okText: t("dataConnect.discoverRunSchedule"),
                  cancelText: t("common.cancel"),
                  onOk: async () => {
                    if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                    try {
                      setTriggeringScheduleId(record.id);
                      await runDiscover(record.catalogId, record.strategy);
                    } catch (error) {
                      if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                      void message.error(extractRequestErrorMessage(error));
                      throw error;
                    } finally {
                      if (catalogInteractionIdentityRef.current === catalogIdentity) {
                        setTriggeringScheduleId(null);
                      }
                    }
                  },
                });
              },
            },
            {
              key: "delete",
              label: t("common.delete"),
              danger: true,
              onClick: () => {
                const catalogIdentity = catalogInteractionIdentityRef.current;
                void modal.confirm({
                  title: t("dataConnect.discoverDeleteConfirmTitle"),
                  content: t("dataConnect.discoverDeleteConfirmDescription", {
                    name: record.name,
                  }),
                  okText: t("common.delete"),
                  cancelText: t("common.cancel"),
                  okButtonProps: { danger: true },
                  onOk: async () => {
                    if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                    try {
                      await deleteDataConnectDiscoverSchedule(record.id);
                      if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                      void message.success(t("common.success"));
                      refreshLists();
                    } catch (error) {
                      if (catalogInteractionIdentityRef.current === catalogIdentity) throw error;
                    }
                  },
                });
              },
            },
          );
        }
        return (
          <Dropdown
            menu={{ items, onClick: ({ domEvent }) => domEvent.stopPropagation() }}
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

  const taskColumns: ColumnsType<DataConnectDiscoverTaskSummary> = [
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
      dataIndex: "resourceId",
      title: t("dataCatalog.taskManagement.columns.resource"),
      width: 160,
      ellipsis: true,
      render: (value: string | undefined, record: DataConnectDiscoverTaskSummary) =>
        value ? (
          <AppButton onClick={() => void navigate(`/data-catalog/resource/${value}`)} type="link">
            {record.resourceName ?? value}
          </AppButton>
        ) : (
          "-"
        ),
    },
    {
      dataIndex: "strategy",
      title: t("dataConnect.discoverStrategy"),
      width: 180,
      filters: DISCOVER_STRATEGIES.map((value) => ({
        text: t(`dataConnect.discoverStrategies.${value}`),
        value,
      })),
      filterMultiple: false,
      filteredValue: taskStrategyFilter ? [taskStrategyFilter] : null,
      render: (value: DataConnectDiscoverTaskSummary["strategy"]) =>
        t(`dataConnect.discoverStrategies.${value}`),
    },
    {
      dataIndex: "triggerType",
      title: t("dataConnect.discoverTriggerType"),
      width: 150,
      filters: ["manual", "scheduled"].map((value) => ({
        text: t(`dataConnect.discoverTriggerTypes.${value}`),
        value,
      })),
      filterMultiple: false,
      filteredValue: taskTriggerTypeFilter === "all" ? null : [taskTriggerTypeFilter],
      render: (value: DataConnectDiscoverTaskSummary["triggerType"]) =>
        t(`dataConnect.discoverTriggerTypes.${value}`),
    },
    {
      dataIndex: "queuePriority",
      title: t("dataConnect.discoverQueuePriority"),
      onHeaderCell: () => ({ className: styles.wrappingHeader }),
      width: 100,
      render: (value: number) => <DiscoverTaskPriority priority={value} />,
    },
    {
      dataIndex: "status",
      title: t("dataConnect.discoverTaskStatus"),
      width: 120,
      filters: ["pending", "running", "completed", "failed", "cancelled"].map((value) => ({
        text: t(`dataConnect.discoverTaskStatuses.${value}`),
        value,
      })),
      filteredValue: taskStatusFilter.length ? taskStatusFilter : null,
      render: (value: DataConnectDiscoverTaskStatus, record) => {
        const partiallyCompleted = isPartiallyCompletedDiscoverTask(value, record.result);
        return (
          <LightStatusTag tone={partiallyCompleted ? "warning" : DISCOVER_TASK_STATUS_TONES[value]}>
            {partiallyCompleted
              ? t("dataConnect.discoverPartialCompletion")
              : t(`dataConnect.discoverTaskStatuses.${value}`)}
          </LightStatusTag>
        );
      },
    },
    {
      dataIndex: "progress",
      title: t("dataConnect.discoverProgress"),
      width: 200,
      render: (_value, record) => <DiscoverTaskProgress task={record} />,
    },
    {
      dataIndex: "lastProgressTime",
      key: "last_progress_time",
      title: t("dataConnect.discoverLastProgressTime"),
      width: 180,
      sorter: true,
      render: renderTableTime,
    },
    {
      dataIndex: "finishTime",
      key: "finish_time",
      title: t("dataCatalog.task.finishedAt"),
      width: 180,
      sorter: true,
      render: renderTableTime,
    },
    {
      dataIndex: "createTime",
      key: "create_time",
      title: t("dataCatalog.task.createTime"),
      width: 180,
      sorter: true,
      render: renderTableTime,
    },
    {
      key: "actions",
      className: styles.taskActionCell,
      title: t("common.actions"),
      align: "center",
      width: 84,
      fixed: "right",
      render: (_, record) => {
        const menuItems: NonNullable<MenuProps["items"]> = [
          { key: "detail", label: t("common.detail") },
        ];
        if (canManageCatalogTasks && record.status !== "pending" && record.status !== "running") {
          menuItems.push({ danger: true, key: "delete", label: t("common.delete") });
        }
        return (
          <Dropdown
            menu={{
              items: menuItems,
              onClick: ({ key, domEvent }) => {
                domEvent.stopPropagation();
                if (key === "detail") setDetailTaskId(record.id);
                if (key === "delete") {
                  const catalogIdentity = catalogInteractionIdentityRef.current;
                  void modal.confirm({
                    title: t("dataConnect.discoverTaskDeleteConfirmTitle"),
                    content: t("dataConnect.discoverTaskDeleteConfirmDescription", {
                      id: record.id,
                    }),
                    okText: t("common.delete"),
                    cancelText: t("common.cancel"),
                    okButtonProps: { danger: true },
                    onOk: async () => {
                      if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                      try {
                        await deleteDataConnectDiscoverTask(record.id);
                        if (catalogInteractionIdentityRef.current !== catalogIdentity) return;
                        void message.success(t("common.success"));
                        if (detailTaskId === record.id) setDetailTaskId(null);
                        setTaskRefreshVersion((version) => version + 1);
                      } catch (error) {
                        if (catalogInteractionIdentityRef.current === catalogIdentity) throw error;
                      }
                    },
                  });
                }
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

  useEffect(() => {
    if (scheduleModalState?.mode !== "edit" || !scheduleModalState.scheduleId) {
      setEditingSchedule(null);
      return;
    }

    let active = true;
    const scheduleId = scheduleModalState.scheduleId;
    void (async () => {
      try {
        const schedule = await getDataConnectDiscoverSchedule(scheduleId);
        if (active) {
          setEditingSchedule(schedule);
        }
      } catch (error) {
        if (active) {
          setEditingSchedule(null);
          void message.error(extractRequestErrorMessage(error));
        }
      }
    })();

    return () => {
      active = false;
    };
  }, [message, scheduleModalState]);

  const handleScheduleSubmit = async (payload: DiscoverScheduleFormModalSubmitPayload) => {
    const submittedScheduleIdentity = editingScheduleIdentityRef.current;
    setScheduleModalSubmitting(true);

    try {
      const requestPayload: DataConnectDiscoverSchedulePayload = {
        ...payload,
        catalogId:
          scheduleModalState?.mode === "edit" && editingSchedule
            ? editingSchedule.catalogId
            : payload.catalogId,
      };

      if (scheduleModalState?.mode === "edit" && scheduleModalState.scheduleId) {
        if (!editingSchedule) {
          throw new Error(t("common.requestFailed"));
        }
        await updateDataConnectDiscoverSchedule(scheduleModalState.scheduleId, {
          ...requestPayload,
          expectedUpdateTime: editingSchedule.expectedUpdateTime,
        });
      } else {
        await createDataConnectDiscoverSchedule(requestPayload);
      }

      if (editingScheduleIdentityRef.current !== submittedScheduleIdentity) {
        return;
      }
      setScheduleModalSubmitting(false);
      setScheduleModalState(null);
      setEditingSchedule(null);
      void message.success(t("common.success"));
      refreshLists();
    } catch (error) {
      if (editingScheduleIdentityRef.current !== submittedScheduleIdentity) {
        return;
      }
      void message.error(extractRequestErrorMessage(error));

      if (isRequestConflict(error) && scheduleModalState?.mode === "edit") {
        const submittedScheduleId = scheduleModalState.scheduleId;
        try {
          const latestSchedule = await getDataConnectDiscoverSchedule(submittedScheduleId);
          if (editingScheduleIdentityRef.current === submittedScheduleIdentity) {
            setEditingSchedule(latestSchedule);
          }
        } catch (refreshError) {
          if (editingScheduleIdentityRef.current === submittedScheduleIdentity) {
            void message.error(extractRequestErrorMessage(refreshError));
          }
        }
      }
    } finally {
      if (editingScheduleIdentityRef.current === submittedScheduleIdentity) {
        setScheduleModalSubmitting(false);
      }
    }
  };

  const handleBackToConnections = () => {
    if (onBackToConnections) {
      onBackToConnections();
      return;
    }

    void navigate("/data-connect");
  };

  const openCreateSchedule = () => {
    setEditingSchedule(null);
    setScheduleModalState({ mode: "create" });
  };

  const scheduleSearchLabel = t("dataConnect.discoverSearchPlaceholder");
  const scheduleStatusLabel = t("dataConnect.discoverStatusFilter");
  const scheduleStrategyLabel = t("dataConnect.discoverStrategy");
  const sortLabel = t("dataCatalog.taskManagement.sort.label");
  const scheduleSortOptions = Object.entries(SCHEDULE_SORTS).map(
    ([value, { sort, direction }]) => ({
      value,
      label: t("dataCatalog.taskManagement.sort." + direction, {
        field: t(SCHEDULE_SORT_LABELS[sort]),
      }),
    }),
  );

  const schedulesPanel = (
    <div className={styles.tabPanel}>
      <div className={styles.toolbar}>
        <PermissionGate permissions="catalog:task_manage">
          <AppButton onClick={openCreateSchedule} type="primary">
            {t("dataConnect.discoverCreate")}
          </AppButton>
        </PermissionGate>
        <Tooltip title={t("common.refresh")}>
          <AppButton
            aria-label={t("common.refresh")}
            icon={<ReloadOutlined aria-hidden />}
            onClick={() => void loadSchedules()}
          />
        </Tooltip>
        <Input
          allowClear
          aria-label={scheduleSearchLabel}
          className={styles.searchInput}
          onChange={(event) => {
            setKeyword(event.target.value);
            setSchedulePage(1);
          }}
          placeholder={scheduleSearchLabel}
          prefix={<SearchOutlined aria-hidden className={styles.searchIcon} />}
          type="search"
          value={keyword}
        />
        <Select<EnabledFilterValue>
          aria-label={scheduleStatusLabel}
          className={styles.filterSelect}
          onChange={(value) => {
            setEnabledFilter(value);
            setSchedulePage(1);
          }}
          options={[
            { label: t("common.all"), value: "all" },
            { label: t("common.enabled"), value: "enabled" },
            { label: t("common.disabled"), value: "disabled" },
          ]}
          popupMatchSelectWidth={false}
          prefix={<span aria-hidden>{scheduleStatusLabel}</span>}
          value={enabledFilter}
        />
        <Select<DataConnectDiscoverStrategy | "">
          aria-label={scheduleStrategyLabel}
          className={styles.filterSelect}
          onChange={(value) => {
            setScheduleStrategyFilter(value || undefined);
            setSchedulePage(1);
          }}
          options={[
            { label: t("common.all"), value: "" },
            ...DISCOVER_STRATEGIES.map((value) => ({
              label: t(`dataConnect.discoverStrategies.${value}`),
              value,
            })),
          ]}
          popupMatchSelectWidth={false}
          prefix={<span aria-hidden>{scheduleStrategyLabel}</span>}
          value={scheduleStrategyFilter ?? ""}
        />
        <Select<keyof typeof SCHEDULE_SORTS>
          aria-label={sortLabel}
          className={styles.sortSelect}
          onChange={(value) => {
            setScheduleSorting(value);
            setSchedulePage(1);
          }}
          options={scheduleSortOptions}
          popupMatchSelectWidth={false}
          prefix={<span aria-hidden>{sortLabel}</span>}
          value={scheduleSorting}
        />
      </div>
      <TableSurface className={styles.panelSection}>
        {scheduleError ? (
          <Alert
            description={t("dataConnect.loadErrorRefreshHint")}
            message={scheduleError}
            showIcon
            type="error"
          />
        ) : !loadingSchedules && schedules.length === 0 ? (
          <EmptyStatePanel
            action={
              <PermissionGate permissions="catalog:task_manage">
                <AppButton onClick={openCreateSchedule} type="primary">
                  {t("dataConnect.discoverCreate")}
                </AppButton>
              </PermissionGate>
            }
            description={t("dataConnect.discoverScheduleEmptyDescription")}
            title={t("dataConnect.discoverScheduleEmpty")}
          />
        ) : (
          <AppTable<DataConnectDiscoverSchedule>
            columns={scheduleColumns}
            dataSource={schedules}
            scroll={{ x: 1300 }}
            loading={loadingSchedules}
            pagination={false}
            rowKey="id"
          />
        )}
      </TableSurface>
      {scheduleTotal > 0 ? (
        <TablePaginationBar
          current={schedulePage}
          onChange={(page, pageSize) => {
            setSchedulePage(page);
            setSchedulePageSize(pageSize);
          }}
          pageSize={schedulePageSize}
          showSizeChanger
          showTotal={(count) => t("common.total", { total: count })}
          total={scheduleTotal}
        />
      ) : null}
    </div>
  );

  const taskScheduleName =
    currentScope?.id === taskScheduleId
      ? currentScope?.name
      : schedules.find((schedule) => schedule.id === taskScheduleId)?.name;

  const tasksPanel = (
    <div className={styles.tabPanel}>
      {taskScheduleId ? (
        <div className={styles.filterChipBar}>
          <span>
            {t("dataConnect.discoverSelectedSchedule", {
              name: taskScheduleName ?? taskScheduleId,
            })}
          </span>
          <AppButton
            className={styles.clearScope}
            onClick={() => changeActiveTab("tasks")}
            size="small"
            type="link"
          >
            {t("dataConnect.discoverClearSelection")}
          </AppButton>
        </div>
      ) : null}
      <TaskManagementToolbar
        batchDeleteCount={batchDeleteTaskTargets.length}
        columns={taskColumns}
        direction={taskDirection}
        onBatchDelete={canManageCatalogTasks ? handleBatchDeleteTasks : undefined}
        onFilterChange={handleTaskFiltersChange}
        onRefresh={() => void loadTasks()}
        onSortChange={handleTaskSortChange}
        primaryAction={
          <PermissionGate permissions="catalog:task_manage">
            <AppButton onClick={() => setRunNowOpen(true)} type="primary">
              {t("dataConnect.discoverRunNow")}
            </AppButton>
          </PermissionGate>
        }
        sort={taskSort}
      />
      <TableSurface className={styles.panelSection}>
        {taskError ? (
          <Alert
            description={t("dataConnect.loadErrorRefreshHint")}
            message={taskError}
            showIcon
            type="error"
          />
        ) : (
          <AppTable<DataConnectDiscoverTaskSummary>
            columns={getTaskTableColumns(taskColumns, taskSort, taskDirection)}
            dataSource={tasks}
            locale={{
              emptyText: (
                <EmptyStatePanel
                  description={t(
                    taskScheduleId
                      ? "dataConnect.discoverTaskEmptyByScheduleDescription"
                      : "dataConnect.discoverTaskEmptyDescription",
                  )}
                  title={t("dataConnect.discoverTaskEmpty")}
                />
              ),
            }}
            loading={loadingTasks}
            pagination={false}
            rowKey="id"
            scroll={{ x: 1800 }}
            rowSelection={
              canManageCatalogTasks
                ? {
                    selectedRowKeys: selectedTaskKeys,
                    onChange: (keys) => setSelectedTaskKeys(keys.map(String)),
                    getCheckboxProps: (task) => ({
                      disabled: task.status === "pending" || task.status === "running",
                    }),
                  }
                : undefined
            }
          />
        )}
      </TableSurface>
      {taskTotal > 0 ? (
        <TablePaginationBar
          current={taskPage}
          onChange={(page, pageSize) => {
            setSelectedTaskKeys([]);
            setTaskPage(page);
            setTaskPageSize(pageSize);
          }}
          pageSize={taskPageSize}
          showSizeChanger
          showTotal={(count) => t("common.total", { total: count })}
          total={taskTotal}
        />
      ) : null}
    </div>
  );

  const blockedMessage = catalogAccessDenied
    ? t("dataConnect.permissionRequired")
    : catalogDiscoveryUnavailable
      ? t("dataConnect.discoverUnavailable")
      : null;
  const blockedPanel = blockedMessage ? (
    <div className={styles.tabPanel}>
      <Alert message={blockedMessage} showIcon type="warning" />
    </div>
  ) : null;

  return (
    <>
      <section className={styles.contentSurface}>
        <DataConnectPageHeader
          description={t("dataConnect.discoverDescription")}
          extra={
            selectedCatalogName ? (
              <div className={styles.contextBar}>
                <span className={styles.contextLabel}>
                  {t("dataConnect.discoverCurrentConnection")}
                </span>
                <strong className={styles.contextName}>{selectedCatalogName}</strong>
              </div>
            ) : null
          }
          layout="inline"
          onBack={handleBackToConnections}
          title={t("dataConnect.discoverTitle")}
          variant="plain"
        />
        {catalogError ? (
          <Alert
            description={t("dataConnect.loadErrorRefreshHint")}
            message={catalogError}
            showIcon
            type="warning"
          />
        ) : null}
        {catalogError ? null : (
          <Tabs
            activeKey={activeTab}
            className={styles.pageTabs}
            items={[
              {
                key: "tasks",
                label:
                  activeTaskCount > 0
                    ? `${t("dataConnect.discoverTabTasks")} (${activeTaskCount})`
                    : t("dataConnect.discoverTabTasks"),
                children: catalogAccessConfirmed ? tasksPanel : blockedPanel,
              },
              {
                key: "schedules",
                label: t("dataConnect.discoverTabSchedules"),
                children: catalogAccessConfirmed ? schedulesPanel : blockedPanel,
              },
            ]}
            onChange={(key) => {
              changeActiveTab(key as DataConnectDiscoverTab);
            }}
          />
        )}
      </section>
      {scheduleModalState && catalogAccessConfirmed ? (
        <DiscoverScheduleFormModal
          catalogs={catalogs}
          defaultCatalogId={scheduleModalState.mode === "create" ? selectedCatalogId : undefined}
          initialValue={scheduleModalState.mode === "edit" ? editingSchedule : null}
          mode={scheduleModalState.mode}
          onCancel={() => {
            setScheduleModalSubmitting(false);
            setScheduleModalState(null);
            setEditingSchedule(null);
          }}
          onSubmit={handleScheduleSubmit}
          open
          submitting={scheduleModalSubmitting}
        />
      ) : null}
      {catalogAccessConfirmed ? (
        <DiscoverRunNowModal
          connectionName={catalogNameMap.get(selectedCatalogId) ?? selectedCatalogId}
          onCancel={() => {
            setRunNowOpen(false);
          }}
          onSubmit={async (strategy) => {
            const catalogIdentity = catalogInteractionIdentityRef.current;
            try {
              setRunNowSubmitting(true);
              const result = await runDiscover(selectedCatalogId, strategy);
              if (!result || catalogInteractionIdentityRef.current !== catalogIdentity) {
                return;
              }
              setRunNowOpen(false);
            } catch (error) {
              if (catalogInteractionIdentityRef.current === catalogIdentity) {
                void message.error(extractRequestErrorMessage(error));
              }
            } finally {
              if (catalogInteractionIdentityRef.current === catalogIdentity) {
                setRunNowSubmitting(false);
              }
            }
          }}
          open={runNowOpen}
          submitting={runNowSubmitting}
        />
      ) : null}
      {detailTaskId ? (
        <DataConnectDiscoverTaskDrawer
          catalogs={catalogs}
          onClose={() => {
            setDetailTaskId(null);
          }}
          open
          schedules={schedules}
          taskId={detailTaskId}
        />
      ) : null}
    </>
  );
}
