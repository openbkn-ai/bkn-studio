/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { EllipsisOutlined, PlusOutlined } from "@ant-design/icons";
import { Alert, Checkbox, Dropdown, Form, InputNumber, Modal, Select, type MenuProps } from "antd";
import type { ColumnsType } from "antd/es/table";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import { formatDateTimeYmdHms } from "@/framework/i18n/format";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { AppButton } from "@/framework/ui/common/AppButton";
import { AppTable } from "@/framework/ui/common/AppTable";
import { EmptyStatePanel } from "@/framework/ui/common/EmptyStatePanel";
import { TablePaginationBar } from "@/framework/ui/common/TablePaginationBar";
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
import {
  createResourceSemanticUnderstandingTask,
  deleteSemanticUnderstandingTask,
  listSemanticUnderstandingTasks,
  type CreateSemanticUnderstandingTaskPayload,
  type SemanticUnderstandingTaskSummary,
} from "@/modules/data-catalog/services/semantic-understanding-task.service";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";
import { hasCatalogResourceOperation } from "@/modules/data-catalog/utils/resource-operations";
import { hasCatalogOperation, type CatalogRecord } from "@/shared/catalog";

import styles from "./ResourceSemanticUnderstandingPanel.module.css";
import { useSemanticUnderstandingTaskFormDefaults } from "./semantic-understanding-task-form";
import {
  isValidSemanticUnderstandingSampleRows,
  MAX_SEMANTIC_UNDERSTANDING_SAMPLE_ROWS,
  MIN_SEMANTIC_UNDERSTANDING_SAMPLE_ROWS,
  parseSemanticUnderstandingSampleRowsInput,
} from "./semantic-understanding-task-validation";

type SummaryState =
  | { status: "loading" | "success"; task: SemanticUnderstandingTaskSummary | null }
  | { status: "error"; message: string };

function formatTime(value: number) {
  if (!value) return "-";
  return formatDateTimeYmdHms(value < 100_000_000_000 ? value * 1000 : value);
}

export function ResourceSemanticUnderstandingPanel({
  active,
  catalog,
  onApplied,
  resource,
}: {
  active: boolean;
  catalog: CatalogRecord | null;
  onApplied?: () => void;
  resource: CatalogResource;
}) {
  const { t } = useTranslation();
  const { message, modal, runtimeConfig } = useAppServices();
  const [form] = Form.useForm<CreateSemanticUnderstandingTaskPayload>();
  const includeSampleRows = Form.useWatch("includeSampleRows", form) ?? false;
  const [tasks, setTasks] = useState<SemanticUnderstandingTaskSummary[]>([]);
  const [summaryState, setSummaryState] = useState<SummaryState>({ status: "loading", task: null });
  const [total, setTotal] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [open, setOpen] = useState(false);
  const [languageOverride, setLanguageOverride] =
    useState<CreateSemanticUnderstandingTaskPayload["language"]>();
  const outputLanguage = languageOverride ?? runtimeConfig.locale;
  const [creating, setCreating] = useState(false);
  const [sampleRowsError, setSampleRowsError] = useState<string | null>(null);
  const [detailTaskId, setDetailTaskId] = useState<string | null>(null);
  const [filtersResourceId, setFiltersResourceId] = useState(resource.id);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const [applyModeFilter, setApplyModeFilter] = useState<string>();
  const [statusFilter, setStatusFilter] = useState<SemanticUnderstandingTaskSummary["status"][]>(
    [],
  );
  const [appliedFilter, setAppliedFilter] = useState<boolean>();
  const [sort, setSort] = useState<"create_time" | "finish_time">("create_time");
  const [direction, setDirection] = useState<"asc" | "desc">("desc");
  const [page, setPage] = useState(1);
  const [pageSize, setPageSize] = useState(10);
  const pageRequestIdRef = useRef(0);
  const summaryRequestRef = useRef({ resourceId: resource.id });
  const resourceChanged = filtersResourceId !== resource.id;
  const canManageTasks = hasCatalogOperation(catalog, "task_manage");
  const canQueryData = hasCatalogResourceOperation(resource, "query_data");

  const loadPage = useCallback(
    async (targetPage: number, targetPageSize: number) => {
      if (!canManageTasks) return;
      const requestId = ++pageRequestIdRef.current;
      setLoading(true);
      setError(null);
      try {
        const result = await listSemanticUnderstandingTasks(
          {
            applied: appliedFilter,
            applyMode: applyModeFilter,
            direction,
            resourceId: resource.id,
            scope: "resource",
            sort,
            statuses: statusFilter.length === 0 ? undefined : statusFilter,
          },
          { limit: targetPageSize, offset: (targetPage - 1) * targetPageSize },
        );
        if (requestId === pageRequestIdRef.current) {
          setTasks(result.items);
          setTotal(result.total);
        }
      } catch (e) {
        if (requestId === pageRequestIdRef.current) {
          setError(extractRequestErrorMessage(e));
        }
      } finally {
        if (requestId === pageRequestIdRef.current) {
          setLoading(false);
        }
      }
    },
    [appliedFilter, applyModeFilter, canManageTasks, direction, resource.id, sort, statusFilter],
  );

  const loadSummary = useCallback(async () => {
    if (!canManageTasks || summaryRequestRef.current.resourceId !== resource.id) return;
    const request = { resourceId: resource.id };
    summaryRequestRef.current = request;
    setSummaryState((current) => ({
      status: "loading",
      task: current.status === "error" ? null : current.task,
    }));
    const baseFilters = {
      direction: "desc" as const,
      resourceId: resource.id,
      scope: "resource" as const,
      sort: "create_time" as const,
    };
    try {
      const appliedResult = await listSemanticUnderstandingTasks(
        {
          ...baseFilters,
          applied: true,
          statuses: ["completed"],
        },
        { limit: 1, offset: 0 },
      );
      if (summaryRequestRef.current !== request) return;
      const result =
        appliedResult.items.length > 0
          ? appliedResult
          : await listSemanticUnderstandingTasks(baseFilters, { limit: 1, offset: 0 });
      if (summaryRequestRef.current === request) {
        setSummaryState({ status: "success", task: result.items[0] ?? null });
      }
    } catch (e) {
      if (summaryRequestRef.current === request) {
        setSummaryState({ status: "error", message: extractRequestErrorMessage(e) });
      }
    }
  }, [canManageTasks, resource.id]);

  useEffect(() => {
    if (!resourceChanged) return;
    pageRequestIdRef.current += 1;
    summaryRequestRef.current = { resourceId: resource.id };
    setTasks([]);
    setSummaryState({ status: "loading", task: null });
    setTotal(0);
    setSelectedKeys([]);
    setApplyModeFilter(undefined);
    setStatusFilter([]);
    setAppliedFilter(undefined);
    setSort("create_time");
    setDirection("desc");
    setPage(1);
    setDetailTaskId(null);
    setFiltersResourceId(resource.id);
  }, [resource.id, resourceChanged]);

  useEffect(() => {
    if (active && canManageTasks && !resourceChanged) void loadPage(page, pageSize);
  }, [active, canManageTasks, loadPage, page, pageSize, resourceChanged]);

  useEffect(() => {
    if (active && canManageTasks && !resourceChanged) void loadSummary();
  }, [active, canManageTasks, loadSummary, resourceChanged]);

  useEffect(() => {
    const lastPage = Math.max(1, Math.ceil(total / pageSize));
    if (page > lastPage) setPage(lastPage);
  }, [page, pageSize, total]);

  const summary = summaryState.status === "error" ? null : summaryState.task;
  const summaryRefreshing =
    !resourceChanged && summaryState.status === "loading" && summary !== null;
  let summaryPresentation: { className: string; label: string };
  if (resourceChanged || (summaryState.status === "loading" && !summary)) {
    summaryPresentation = {
      className: styles.summaryValueMuted,
      label: t("dataCatalog.semanticWorkspace.loading"),
    };
  } else if (summaryState.status === "error") {
    summaryPresentation = { className: styles.summaryValueError, label: summaryState.message };
  } else if (!summary) {
    summaryPresentation = {
      className: styles.summaryValueMuted,
      label: t("dataCatalog.semanticWorkspace.noResult"),
    };
  } else if (summary.status === "completed" && summary.applied) {
    summaryPresentation = {
      className: styles.summaryValueSuccess,
      label: t("dataCatalog.semanticWorkspace.applied"),
    };
  } else if (summary.status === "completed") {
    summaryPresentation = {
      className: styles.summaryValueMuted,
      label: t("dataCatalog.semanticWorkspace.generatedNotApplied"),
    };
  } else if (summary.status === "pending") {
    summaryPresentation = {
      className: styles.summaryValueMuted,
      label: t("dataCatalog.semanticWorkspace.pending"),
    };
  } else if (summary.status === "running") {
    summaryPresentation = {
      className: styles.summaryValueProcessing,
      label: t("dataCatalog.semanticWorkspace.running"),
    };
  } else if (summary.status === "failed") {
    summaryPresentation = {
      className: styles.summaryValueError,
      label: t("dataCatalog.semanticWorkspace.failed"),
    };
  } else {
    summaryPresentation = {
      className: styles.summaryValueMuted,
      label: t("dataCatalog.semanticWorkspace.cancelled"),
    };
  }

  useSemanticUnderstandingTaskFormDefaults(form, open);

  useEffect(() => {
    if (!canQueryData) form.setFieldValue("includeSampleRows", false);
  }, [canQueryData, form]);

  const start = async () => {
    let values: CreateSemanticUnderstandingTaskPayload;
    try {
      values = await form.validateFields();
    } catch (error) {
      const errorFields = (
        error as { errorFields?: Array<{ errors: string[]; name: Array<string | number> }> }
      ).errorFields;
      const sampleRowsError = errorFields?.find((field) => field.name[0] === "sampleMaxRows")
        ?.errors[0];
      setSampleRowsError(sampleRowsError ?? null);
      return;
    }
    setSampleRowsError(null);
    const { sampleMaxRows, ...taskValues } = values;
    const createTask = async () => {
      setCreating(true);
      try {
        await createResourceSemanticUnderstandingTask({
          ...taskValues,
          language: outputLanguage,
          ...(taskValues.includeSampleRows ? { sampleMaxRows } : {}),
          resourceId: resource.id,
        });
        message.success(t("dataCatalog.semanticWorkspace.started"));
        setOpen(false);
        form.resetFields();
        setSelectedKeys([]);
        setPage(1);
        await Promise.all([loadPage(1, pageSize), loadSummary()]);
      } finally {
        setCreating(false);
      }
    };
    void modal.confirm({
      cancelText: t("common.cancel"),
      content: t(
        taskValues.includeSampleRows
          ? "dataCatalog.semanticWorkspace.startConfirmWithSamplesDescription"
          : "dataCatalog.semanticWorkspace.startConfirmDescription",
      ),
      okText: t("dataCatalog.semanticWorkspace.start"),
      onOk: createTask,
      title: t("dataCatalog.semanticWorkspace.startConfirmTitle"),
    });
  };

  const batchDeleteTargets = tasks.filter(
    (task) =>
      selectedKeys.includes(task.id) && task.status !== "pending" && task.status !== "running",
  );
  const handleBatchDelete = () => {
    if (!batchDeleteTargets.length) return;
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
          batchDeleteTargets.map((task) => deleteSemanticUnderstandingTask(task.id)),
        );
        const failed = results.filter((result) => result.status === "rejected").length;
        if (failed) {
          message.error(
            t("dataCatalog.task.batchDeletePartial", {
              failed,
              total: batchDeleteTargets.length,
            }),
          );
        } else {
          message.success(t("common.success"));
        }
        setSelectedKeys([]);
        await Promise.all([loadPage(page, pageSize), loadSummary()]);
      },
    });
  };

  const handleFiltersChange = (filters: TaskFilterValues) => {
    setApplyModeFilter(filters.applyMode?.[0] as string | undefined);
    setStatusFilter(
      (filters.status ?? []).map(String) as SemanticUnderstandingTaskSummary["status"][],
    );
    const applied = filters.applied?.[0];
    setAppliedFilter(applied === undefined ? undefined : applied === "true");
    setSelectedKeys([]);
    setPage(1);
  };

  const handleSortChange = (field: string, order: "asc" | "desc") => {
    setSort(field as typeof sort);
    setDirection(order);
    setSelectedKeys([]);
    setPage(1);
  };

  const columns: ColumnsType<SemanticUnderstandingTaskSummary> = [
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
      filteredValue: applyModeFilter ? [applyModeFilter] : null,
      render: (value: string) =>
        t(
          `dataCatalog.taskManagement.applyMode.${value === "dry_run" ? "dryRun" : value === "fill_empty" ? "fillEmpty" : "force"}`,
        ),
    },
    {
      dataIndex: "status",
      title: t("dataCatalog.task.detailSections.status"),
      width: 120,
      filters: ["pending", "running", "completed", "failed", "cancelled"].map((value) => ({
        text: t(`dataCatalog.taskManagement.semanticStatus.${value}`),
        value,
      })),
      filteredValue: statusFilter.length ? statusFilter : null,
      render: (value: SemanticUnderstandingTaskSummary["status"]) => (
        <SemanticTaskStatusTag status={value} />
      ),
    },
    {
      dataIndex: "applied",
      title: t("dataCatalog.taskManagement.columns.applied"),
      width: 200,
      onHeaderCell: () => ({ className: styles.singleLineHeader }),
      filters: [true, false].map((value) => ({
        text: t(
          value
            ? "dataCatalog.taskManagement.applied.applied"
            : "dataCatalog.taskManagement.applied.notApplied",
        ),
        value: String(value),
      })),
      filterMultiple: false,
      filteredValue: appliedFilter === undefined ? null : [String(appliedFilter)],
      render: (value: boolean) => <SemanticTaskAppliedTag applied={value} />,
    },
    {
      dataIndex: "confidence",
      title: t("dataCatalog.taskManagement.columns.confidence"),
      width: 132,
      onHeaderCell: () => ({ className: styles.singleLineHeader }),
      render: (value: number) => `${Math.round(value * 100)}%`,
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
      align: "center" as const,
      key: "actions",
      title: t("common.actions"),
      width: 84,
      fixed: "right" as const,
      render: (_: unknown, task: SemanticUnderstandingTaskSummary) => {
        const menuItems: NonNullable<MenuProps["items"]> = [
          { key: "detail", label: t("common.detail") },
        ];
        if (canManageTasks && task.status !== "pending" && task.status !== "running") {
          menuItems.push({ danger: true, key: "delete", label: t("common.delete") });
        }
        return (
          <Dropdown
            menu={{
              items: menuItems,
              onClick: ({ key, domEvent }) => {
                domEvent.stopPropagation();
                if (key === "detail") setDetailTaskId(task.id);
                if (key === "delete")
                  void modal.confirm({
                    title: t("dataCatalog.taskManagement.semantic.deleteTitle"),
                    content: t("dataCatalog.taskManagement.semantic.deleteDescription", {
                      id: task.id,
                    }),
                    okButtonProps: { danger: true },
                    onOk: async () => {
                      await deleteSemanticUnderstandingTask(task.id);
                      message.success(t("common.success"));
                      await Promise.all([loadPage(page, pageSize), loadSummary()]);
                    },
                  });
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

  if (!canManageTasks) {
    return <Alert message={t("dataCatalog.permissionRequired")} showIcon type="warning" />;
  }

  return (
    <div className={styles.root}>
      <section className={styles.summaryCard}>
        <div className={styles.summaryContent}>
          <span className={styles.summaryLabel}>{t("dataCatalog.semanticWorkspace.summary")}</span>
          <div aria-atomic="true" aria-live="polite" className={styles.summaryResult}>
            <strong className={`${styles.summaryValue} ${summaryPresentation.className}`}>
              {summaryPresentation.label}
            </strong>
            {summaryRefreshing && (
              <span className={styles.summaryRefreshing}>
                {t("dataCatalog.semanticWorkspace.refreshing")}
              </span>
            )}
          </div>
        </div>
        <AppButton
          icon={<PlusOutlined />}
          type="primary"
          onClick={() => {
            setLanguageOverride(undefined);
            setOpen(true);
          }}
        >
          {t("dataCatalog.semanticWorkspace.create")}
        </AppButton>
      </section>
      <TaskManagementToolbar
        batchDeleteCount={batchDeleteTargets.length}
        columns={columns}
        direction={direction}
        onBatchDelete={handleBatchDelete}
        onFilterChange={handleFiltersChange}
        onRefresh={() => void Promise.all([loadPage(page, pageSize), loadSummary()])}
        onSortChange={handleSortChange}
        sort={sort}
      />
      {error ? (
        <Alert message={error} showIcon type="error" />
      ) : (
        <TableSurface className={styles.tableSurface}>
          <AppTable
            columns={getTaskTableColumns(columns, sort, direction)}
            dataSource={tasks}
            locale={{
              emptyText: <EmptyStatePanel title={t("dataCatalog.semanticWorkspace.empty")} />,
            }}
            loading={loading}
            pagination={false}
            rowKey="id"
            rowSelection={
              canManageTasks
                ? {
                    selectedRowKeys: selectedKeys,
                    onChange: (keys) => setSelectedKeys(keys.map(String)),
                    getCheckboxProps: (task) => ({
                      disabled: task.status === "pending" || task.status === "running",
                    }),
                  }
                : undefined
            }
            scroll={{ x: 1232 }}
          />
        </TableSurface>
      )}
      {total > 0 ? (
        <TablePaginationBar
          current={page}
          onChange={(nextPage, nextPageSize) => {
            setSelectedKeys([]);
            setPage(nextPageSize === pageSize ? nextPage : 1);
            setPageSize(nextPageSize);
          }}
          pageSize={pageSize}
          showSizeChanger
          showTotal={(count) => t("common.total", { total: count })}
          total={total}
        />
      ) : null}
      <Modal
        cancelText={t("common.cancel")}
        confirmLoading={creating}
        okText={t("dataCatalog.semanticWorkspace.start")}
        onCancel={() => {
          setOpen(false);
          setSampleRowsError(null);
        }}
        onOk={() => void start()}
        open={open}
        title={t("dataCatalog.semanticWorkspace.createTitle")}
      >
        <Form form={form} layout="vertical">
          <Form.Item
            label={t("dataCatalog.semanticWorkspace.outputLanguage")}
            htmlFor="semantic-output-language"
          >
            <Select
              id="semantic-output-language"
              value={outputLanguage}
              onChange={(value: "zh-CN" | "en-US") => setLanguageOverride(value)}
              options={[
                { value: "zh-CN", label: t("shell.language.zhCN") },
                { value: "en-US", label: t("shell.language.enUS") },
              ]}
            />
          </Form.Item>
          <Form.Item
            label={t("dataCatalog.taskManagement.columns.applyMode")}
            name="applyMode"
            rules={[{ required: true }]}
          >
            <Select
              options={["dry_run", "fill_empty", "force"].map((value) => ({
                value,
                label: t(
                  `dataCatalog.taskManagement.applyMode.${value === "dry_run" ? "dryRun" : value === "fill_empty" ? "fillEmpty" : "force"}`,
                ),
              }))}
            />
          </Form.Item>
          <Form.Item
            label={t("dataCatalog.semanticWorkspace.confidenceThreshold")}
            name="confidenceThreshold"
            rules={[{ required: true }]}
          >
            <InputNumber max={1} min={0} precision={2} style={{ width: "100%" }} step={0.05} />
          </Form.Item>
          <Form.Item
            extra={t(
              canQueryData
                ? "dataCatalog.semanticWorkspace.includeSamplesHint"
                : "dataCatalog.semanticWorkspace.includeSamplesPermissionHint",
            )}
            name="includeSampleRows"
            valuePropName="checked"
          >
            <Checkbox disabled={!canQueryData}>
              {t("dataCatalog.semanticWorkspace.includeSamples")}
            </Checkbox>
          </Form.Item>
          {includeSampleRows ? (
            <Form.Item
              label={t("dataCatalog.semanticWorkspace.sampleRows")}
              name="sampleMaxRows"
              help={sampleRowsError}
              validateStatus={sampleRowsError ? "error" : undefined}
              rules={[
                { required: true, message: t("dataCatalog.semanticWorkspace.sampleRowsRequired") },
                {
                  validator: (_rule, value: number | null | undefined) => {
                    if (value == null) return Promise.resolve();
                    return isValidSemanticUnderstandingSampleRows(value)
                      ? Promise.resolve()
                      : Promise.reject(
                          new Error(t("dataCatalog.semanticWorkspace.sampleRowsInvalid")),
                        );
                  },
                },
              ]}
            >
              <InputNumber
                max={MAX_SEMANTIC_UNDERSTANDING_SAMPLE_ROWS}
                min={MIN_SEMANTIC_UNDERSTANDING_SAMPLE_ROWS}
                onChange={() => setSampleRowsError(null)}
                onInput={(value) => {
                  const parsed = parseSemanticUnderstandingSampleRowsInput(value);
                  if (value === "" || parsed !== undefined)
                    form.setFieldValue("sampleMaxRows", parsed);
                }}
                precision={0}
                style={{ width: "100%" }}
              />
            </Form.Item>
          ) : null}
        </Form>
      </Modal>
      <SemanticUnderstandingTaskDetailDrawer
        canApply={canManageTasks && hasCatalogResourceOperation(resource, "modify")}
        onApplied={() => {
          void loadPage(page, pageSize);
          void loadSummary();
          onApplied?.();
        }}
        onClose={() => setDetailTaskId(null)}
        open={Boolean(detailTaskId)}
        taskId={detailTaskId ?? ""}
      />
    </div>
  );
}
