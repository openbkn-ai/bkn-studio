/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { EllipsisOutlined, UnorderedListOutlined } from "@ant-design/icons";
import { Alert, Dropdown, Tooltip, type MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate, useSearchParams } from "react-router-dom";

import { useAppServices } from "@/framework/context/use-app-services";
import { formatDateTimeYmdHms } from "@/framework/i18n/format";
import { hasPermissions } from "@/framework/permission/has-permissions";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { EmptyStatePanel } from "@/framework/ui/common/EmptyStatePanel";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
import { getLastTablePage } from "@/framework/ui/common/table-pagination";
import { TableSurface } from "@/framework/ui/common/TableSurface";
import { BuildProgress } from "@/modules/data-catalog/components/BuildProgress";
import { BuildStatusTag } from "@/modules/data-catalog/components/BuildStatusTag";
import { BuildTaskDetailDrawer } from "@/modules/data-catalog/components/BuildTaskDetailDrawer";
import {
  TaskManagementToolbar,
  type TaskFilterValues,
} from "@/shared/task-management/TaskManagementToolbar";
import { useBuildTaskActions } from "@/modules/data-catalog/hooks/use-build-task-actions";
import { useLinkedTaskId } from "@/modules/data-catalog/lib/linked-task";
import {
  applyIndexBuildListFilters,
  readIndexBuildListFilters,
} from "@/modules/data-catalog/lib/index-build-filters";
import { getTaskTableColumns } from "@/shared/task-management/task-table-columns";
import {
  deleteBuildTask,
  listBuildTaskPage,
} from "@/modules/data-catalog/services/build-task.service";
import { subscribeMockDb } from "@/modules/data-catalog/services/mock-db";
import type {
  BuildMode,
  BuildTask,
  BuildTaskExecuteType,
  BuildTaskSort,
  BuildTaskStatus,
  BuildTaskTriggerType,
} from "@/modules/data-catalog/types/data-catalog";
import {
  BUILD_TASK_EXECUTE_TYPE_LABELS,
  buildTaskExecuteTypeLabelKey,
  isActiveBuildTask,
} from "@/modules/data-catalog/utils/build-task-guards";

import sceneStyles from "./IndexBuildListScene.module.css";
import { useAssistantRefresh } from "@/shared/assistant";

const STATUS_OPTIONS: BuildTaskStatus[] = [
  "pending",
  "running",
  "stopping",
  "stopped",
  "completed",
  "failed",
  "cancelled",
];

function EllipsisText({ text, title }: { text: string; title?: string }) {
  return (
    <Tooltip title={title ?? text}>
      <span className={sceneStyles.cellEllipsis}>{text}</span>
    </Tooltip>
  );
}

export function IndexBuildListScene() {
  const { t } = useTranslation();
  const { message, modal, runtimeConfig } = useAppServices();
  const navigate = useNavigate();
  const [searchParams, setSearchParams] = useSearchParams();
  const listFilters = useMemo(() => readIndexBuildListFilters(searchParams), [searchParams]);

  const [tasks, setTasks] = useState<BuildTask[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const [sort, setSort] = useState<BuildTaskSort>("create_time");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [total, setTotal] = useState(0);
  const [refreshVersion, setRefreshVersion] = useState(0);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const { forgetLinkedTask, linkedTaskId } = useLinkedTaskId("index-build");
  const shownTaskId = detailTaskId ?? linkedTaskId;
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const taskRequestIdRef = useRef(0);
  const canManageResourceTasks = hasPermissions({
    currentPermissions: runtimeConfig.currentUser.permissions,
    requiredPermissions: "catalog:task_manage",
  });

  // Query parameters for server pagination, sorting, and status filtering.
  const taskQuery = useMemo(
    () => ({
      page,
      pageSize,
      sort,
      direction,
      executeType: listFilters.executeType,
      mode: listFilters.mode,
      scheduleId: listFilters.scheduleId,
      triggerType: listFilters.triggerType,
      statuses: listFilters.statuses.length === 0 ? undefined : listFilters.statuses,
    }),
    [
      direction,
      listFilters.executeType,
      listFilters.mode,
      listFilters.scheduleId,
      listFilters.triggerType,
      listFilters.statuses,
      page,
      pageSize,
      sort,
    ],
  );

  const updateListFilters = useCallback(
    (patch: Partial<typeof listFilters>) => {
      const next = applyIndexBuildListFilters(searchParams, {
        executeType: "executeType" in patch ? patch.executeType : listFilters.executeType,
        mode: "mode" in patch ? patch.mode : listFilters.mode,
        scheduleId: "scheduleId" in patch ? patch.scheduleId : listFilters.scheduleId,
        triggerType: "triggerType" in patch ? patch.triggerType : listFilters.triggerType,
        statuses: "statuses" in patch ? patch.statuses! : listFilters.statuses,
      });
      setSearchParams(next, { replace: true });
      setSelectedKeys([]);
      setPage(1);
    },
    [listFilters, searchParams, setSearchParams],
  );

  const loadTasks = useCallback(async () => {
    const requestId = ++taskRequestIdRef.current;
    setLoading(true);
    setLoadError(null);
    try {
      const result = await listBuildTaskPage(taskQuery, { skipErrorToast: true });
      if (requestId === taskRequestIdRef.current) {
        setTasks(result.items);
        setTotal(result.total);
        const lastPage = getLastTablePage(result.total, taskQuery.pageSize);
        if (taskQuery.page > lastPage) {
          setSelectedKeys([]);
          setPage(lastPage);
        }
      }
    } catch (error) {
      if (requestId === taskRequestIdRef.current) {
        setLoadError(extractRequestErrorMessage(error));
      }
    } finally {
      if (requestId === taskRequestIdRef.current) {
        setLoading(false);
      }
    }
  }, [taskQuery]);

  const refreshTasks = useCallback(() => setRefreshVersion((version) => version + 1), []);
  useAssistantRefresh([{ type: "build_task" }], refreshTasks);

  useEffect(() => {
    void loadTasks();
    return () => {
      taskRequestIdRef.current += 1;
    };
  }, [loadTasks, refreshVersion]);

  useEffect(() => subscribeMockDb(refreshTasks), [refreshTasks]);

  const {
    pauseOrResume: handlePauseResume,
    remove: handleDelete,
    retry: handleRetry,
  } = useBuildTaskActions(refreshTasks);

  const batchDeleteTargets = tasks.filter(
    (task) => selectedKeys.includes(task.id) && !isActiveBuildTask(task),
  );

  const handleBatchDelete = () => {
    if (!batchDeleteTargets.length) {
      return;
    }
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
            t("dataCatalog.task.batchDeletePartial", { failed, total: batchDeleteTargets.length }),
          );
        } else {
          message.success(t("common.success"));
        }
        setSelectedKeys([]);
        refreshTasks();
      },
    });
  };

  const handleFiltersChange = (filters: TaskFilterValues) => {
    updateListFilters({
      executeType: filters.executeType?.[0] as BuildTaskExecuteType | undefined,
      mode: filters.mode?.[0] as BuildMode | undefined,
      triggerType: filters.triggerType?.[0] as BuildTaskTriggerType | undefined,
      statuses: (filters.status ?? []).map(String) as BuildTaskStatus[],
    });
  };

  const handleSortChange = (field: string, order: "asc" | "desc") => {
    setSort(field as BuildTaskSort);
    setDirection(order);
    setSelectedKeys([]);
    setPage(1);
  };

  const columns: ColumnsType<BuildTask> = [
    {
      dataIndex: "id",
      width: 160,
      title: t("dataCatalog.taskManagement.columns.task"),
      render: (value: string) => (
        <button
          className={sceneStyles.textLink}
          onClick={() => setDetailTaskId(value)}
          type="button"
        >
          <span className={sceneStyles.cellEllipsis}>{value}</span>
        </button>
      ),
    },
    {
      dataIndex: "catalogId",
      title: t("dataCatalog.taskManagement.columns.catalog"),
      width: 160,
      render: (value: string | undefined, record) => {
        const catalogId = value ?? record.catalogId;
        if (!catalogId) {
          return "-";
        }
        const label = record.catalogName ?? catalogId;
        return (
          <Tooltip title={label}>
            <button
              className={sceneStyles.textLink}
              onClick={() => void navigate(`/data-catalog/catalog/${catalogId}`)}
              type="button"
            >
              <span className={sceneStyles.cellEllipsis}>{label}</span>
            </button>
          </Tooltip>
        );
      },
    },
    {
      // Let the resource column absorb extra space so the outer columns keep their widths.
      dataIndex: "resourceId",
      title: t("dataCatalog.taskManagement.columns.resource"),
      render: (value: string, record) => {
        const label = record.resourceName ?? value;
        return value ? (
          <Tooltip title={label}>
            <button
              className={sceneStyles.textLink}
              onClick={() => {
                void navigate(`/data-catalog/resource/${value}?tab=index`);
              }}
              type="button"
            >
              <span className={sceneStyles.cellEllipsis}>{label}</span>
            </button>
          </Tooltip>
        ) : (
          <EllipsisText text={label} />
        );
      },
    },
    {
      dataIndex: "status",
      title: t("dataCatalog.task.detailSections.status"),
      width: 120,
      filters: STATUS_OPTIONS.map((value) => ({
        text: t(`dataCatalog.task.statuses.${value}`),
        value,
      })),
      filteredValue: listFilters.statuses.length ? listFilters.statuses : null,
      render: (_value: BuildTaskStatus, record) => <BuildStatusTag task={record} />,
    },
    {
      key: "progress",
      title: t("dataCatalog.task.progress"),
      width: 200,
      onCell: () => ({ className: sceneStyles.progressCell }),
      render: (_, record) => <BuildProgress compact task={record} />,
    },
    {
      dataIndex: "mode",
      title: t("dataCatalog.build.mode"),
      width: 140,
      filters: ["batch", "streaming"].map((value) => ({
        text: t(`dataCatalog.modes.${value}`),
        value,
      })),
      filterMultiple: false,
      filteredValue: listFilters.mode ? [listFilters.mode] : null,
      render: (value: BuildTask["mode"]) => <EllipsisText text={t(`dataCatalog.modes.${value}`)} />,
    },
    {
      dataIndex: "executeType",
      title: t("dataCatalog.build.executeType"),
      width: 150,
      filters: Object.entries(BUILD_TASK_EXECUTE_TYPE_LABELS).map(([value, label]) => ({
        text: t(label),
        value,
      })),
      filterMultiple: false,
      filteredValue: listFilters.executeType ? [listFilters.executeType] : null,
      render: (_value: BuildTask["executeType"], record) => {
        const label = buildTaskExecuteTypeLabelKey(record);
        return <EllipsisText text={label ? t(label) : "-"} />;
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
      filteredValue: listFilters.triggerType ? [listFilters.triggerType] : null,
      render: (value: BuildTask["triggerType"]) => (
        <EllipsisText text={t(`dataCatalog.buildSchedule.${value ?? "manual"}`)} />
      ),
    },
    {
      dataIndex: "lastProgressTime",
      key: "last_progress_time",
      title: t("dataCatalog.task.fields.lastProgressTime"),
      width: 180,
      sorter: true,
      render: (value: number | null) => (
        <EllipsisText text={formatDateTimeYmdHms(value || undefined)} />
      ),
    },
    {
      dataIndex: "finishTime",
      key: "finish_time",
      title: t("dataCatalog.task.finishedAt"),
      width: 180,
      sorter: true,
      render: (value: number | null) => (
        <EllipsisText text={formatDateTimeYmdHms(value || undefined)} />
      ),
    },
    {
      dataIndex: "createTime",
      key: "create_time",
      title: t("dataConnect.createTime"),
      width: 180,
      sorter: true,
      render: (value: number) => <EllipsisText text={formatDateTimeYmdHms(value || undefined)} />,
    },
    {
      align: "center",
      key: "actions",
      title: t("common.actions"),
      width: 84,
      fixed: "right",
      render: (_, record) => {
        const pauseResumeLabel =
          record.status === "stopped"
            ? t(
                record.mode === "streaming"
                  ? "dataCatalog.task.resumeListening"
                  : "dataCatalog.task.resumeBuild",
              )
            : t(
                record.mode === "streaming"
                  ? "dataCatalog.task.pauseListening"
                  : "dataCatalog.task.stopBuild",
              );

        const menuItems: NonNullable<MenuProps["items"]> = [
          { key: "detail", label: t("common.detail") },
        ];
        if (
          canManageResourceTasks &&
          (record.status === "running" ||
            record.status === "pending" ||
            record.status === "stopped")
        ) {
          menuItems.push({ key: "pauseResume", label: pauseResumeLabel });
        }
        if (canManageResourceTasks && record.status === "failed") {
          menuItems.push({ key: "retry", label: t("dataCatalog.task.rerun") });
        }
        if (canManageResourceTasks && !isActiveBuildTask(record)) {
          menuItems.push({ danger: true, key: "delete", label: t("common.delete") });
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
                if (key === "pauseResume") {
                  void handlePauseResume(record);
                  return;
                }
                if (key === "retry") {
                  void handleRetry(record);
                  return;
                }
                if (key === "delete") {
                  handleDelete(record);
                }
              },
            }}
            trigger={["click"]}
          >
            <AppButton
              aria-label={t("dataConnect.moreActions")}
              className={sceneStyles.actionMore}
              icon={<EllipsisOutlined />}
              type="link"
            />
          </Dropdown>
        );
      },
    },
  ];

  return (
    <section className={sceneStyles.contentSurface}>
      {listFilters.scheduleId ? (
        <Alert
          message={t("dataCatalog.buildSchedule.taskScope", { id: listFilters.scheduleId })}
          showIcon
          type="info"
        />
      ) : null}
      <TaskManagementToolbar
        batchDeleteCount={batchDeleteTargets.length}
        columns={columns}
        direction={direction}
        onBatchDelete={canManageResourceTasks ? handleBatchDelete : undefined}
        onFilterChange={handleFiltersChange}
        onRefresh={refreshTasks}
        onSortChange={handleSortChange}
        sort={sort}
      />

      <TableSurface className={sceneStyles.tableSurface}>
        {loadError ? (
          <Alert
            description={t("dataCatalog.loadErrorRefreshHint")}
            message={loadError}
            showIcon
            type="error"
          />
        ) : (
          <AppTable<BuildTask>
            columns={getTaskTableColumns(columns, sort, direction)}
            dataSource={tasks}
            locale={{
              emptyText: (
                <EmptyStatePanel
                  description={t("dataCatalog.task.emptyDescription")}
                  icon={<UnorderedListOutlined />}
                  title={t("dataCatalog.task.empty")}
                />
              ),
            }}
            loading={loading}
            pagination={false}
            rowKey="id"
            rowSelection={
              canManageResourceTasks
                ? {
                    columnWidth: 32,
                    selectedRowKeys: selectedKeys,
                    onChange: (keys) => setSelectedKeys(keys.map(String)),
                    getCheckboxProps: (task) => ({ disabled: isActiveBuildTask(task) }),
                  }
                : undefined
            }
            scroll={{ x: 1940 }}
            tableLayout="fixed"
          />
        )}
      </TableSurface>
      {total > 0 || page > 1 ? (
        <TablePaginationBar
          current={page}
          onChange={(nextPage, nextPageSize) => {
            setSelectedKeys([]);
            if (nextPageSize !== pageSize) {
              setPage(1);
              setPageSize(nextPageSize);
              return;
            }
            setPage(nextPage);
          }}
          pageSize={pageSize}
          showSizeChanger
          showTotal={() => t("dataCatalog.task.totalCount", { count: total })}
          total={total}
        />
      ) : null}

      {shownTaskId ? (
        <BuildTaskDetailDrawer
          onClose={() => {
            setDetailTaskId(null);
            forgetLinkedTask();
          }}
          open
          resource={null}
          taskId={shownTaskId}
        />
      ) : null}
    </section>
  );
}
