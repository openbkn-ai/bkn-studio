/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { DeleteOutlined, DownOutlined, ReloadOutlined } from "@ant-design/icons";
import { Select, Tooltip } from "antd";
import type { ColumnsType } from "antd/es/table";
import type { FilterValue } from "antd/es/table/interface";
import type { ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { AppButton } from "@/framework/ui/common/AppButton";

import styles from "./TaskManagementToolbar.module.css";

export type TaskFilterValues = Record<string, FilterValue | null>;
type SortDirection = "asc" | "desc";
type SortOption = {
  field: string;
  order: SortDirection;
  value: string;
  label: string;
};

type TaskManagementToolbarProps<Row> = {
  columns: ColumnsType<Row>;
  sort: string;
  direction: SortDirection;
  batchDeleteCount: number;
  primaryAction?: ReactNode;
  onRefresh: () => void;
  onBatchDelete?: () => void;
  onFilterChange: (filters: TaskFilterValues) => void;
  onSortChange: (field: string, direction: SortDirection) => void;
};

const SORT_DIRECTIONS = ["asc", "desc"] as const;

export function TaskManagementToolbar<Row>({
  columns,
  sort,
  direction,
  batchDeleteCount,
  primaryAction,
  onRefresh,
  onBatchDelete,
  onFilterChange,
  onSortChange,
}: TaskManagementToolbarProps<Row>) {
  const { t } = useTranslation();
  const filters = columns.flatMap((column) => {
    if (
      !("dataIndex" in column) ||
      typeof column.dataIndex !== "string" ||
      typeof column.title !== "string" ||
      !column.filters?.length
    ) {
      return [];
    }
    return [
      {
        key: column.dataIndex,
        label: column.title,
        options: column.filters.map(({ text, value }) => ({ label: text, value: String(value) })),
        values: (column.filteredValue ?? []).map(String),
        multiple: column.filterMultiple !== false,
      },
    ];
  });
  const selectedFilters: TaskFilterValues = Object.fromEntries(
    filters.map(({ key, values }) => [key, values]),
  );
  const sortOptions = columns.flatMap((column) => {
    if (
      !("sorter" in column) ||
      !column.sorter ||
      typeof column.key !== "string" ||
      typeof column.title !== "string"
    ) {
      return [];
    }
    const field = column.key;
    return SORT_DIRECTIONS.map((order) => ({
      field,
      order,
      value: `${field}:${order}`,
      label: t(`dataCatalog.taskManagement.sort.${order}`, { field: column.title }),
    }));
  });
  const sortLabel = t("dataCatalog.taskManagement.sort.label");
  const all = t("common.all");

  return (
    <div className={styles.toolbar}>
      {primaryAction}
      <Tooltip title={t("common.refresh")}>
        <AppButton
          aria-label={t("common.refresh")}
          icon={<ReloadOutlined aria-hidden />}
          onClick={onRefresh}
        />
      </Tooltip>
      {onBatchDelete ? (
        <AppButton
          danger
          disabled={batchDeleteCount === 0}
          icon={<DeleteOutlined aria-hidden />}
          onClick={onBatchDelete}
        >
          {batchDeleteCount > 0
            ? `${t("dataCatalog.task.batchDelete")} (${batchDeleteCount})`
            : t("dataCatalog.task.batchDelete")}
        </AppButton>
      ) : null}
      {filters.map(({ key, label, multiple, options, values }) =>
        multiple ? (
          <Select<string[]>
            allowClear
            aria-label={label}
            className={styles.select}
            key={key}
            maxTagCount={0}
            maxTagPlaceholder={(selected) =>
              selected.length === 1
                ? options.find((option) => option.value === selected[0].value)?.label
                : t("dataCatalog.taskManagement.filters.selected", { count: selected.length })
            }
            mode="multiple"
            onChange={(next) =>
              onFilterChange({ ...selectedFilters, [key]: next.includes("") ? [] : next })
            }
            options={[{ label: all, value: "" }, ...options]}
            placeholder={all}
            popupMatchSelectWidth={false}
            prefix={<span aria-hidden>{label}</span>}
            showSearch={false}
            suffixIcon={<DownOutlined aria-hidden />}
            value={values}
          />
        ) : (
          <Select<string>
            aria-label={label}
            className={styles.select}
            key={key}
            onChange={(next) => onFilterChange({ ...selectedFilters, [key]: next ? [next] : [] })}
            options={[{ label: all, value: "" }, ...options]}
            popupMatchSelectWidth={false}
            prefix={<span aria-hidden>{label}</span>}
            value={values[0] ?? ""}
          />
        ),
      )}
      <Select<string, SortOption>
        aria-label={sortLabel}
        className={`${styles.select} ${styles.sort}`}
        onChange={(_, option) => {
          if (option && !Array.isArray(option)) onSortChange(option.field, option.order);
        }}
        options={sortOptions}
        popupMatchSelectWidth={false}
        prefix={<span aria-hidden>{sortLabel}</span>}
        value={`${sort}:${direction}`}
      />
    </div>
  );
}
