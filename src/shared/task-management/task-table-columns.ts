/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ColumnsType } from "antd/es/table";

export function getTaskTableColumns<Row>(
  columns: ColumnsType<Row>,
  sort: string,
  direction: "asc" | "desc",
): ColumnsType<Row> {
  return columns.map((column) => {
    // The original column definitions supply filter and sort options to the toolbar.
    const tableColumn = { ...column };
    delete tableColumn.filters;
    delete tableColumn.filteredValue;
    delete tableColumn.filterMultiple;
    delete tableColumn.sorter;

    if (column.key === sort) {
      tableColumn.onHeaderCell = (headerColumn) => ({
        ...column.onHeaderCell?.(headerColumn),
        "aria-sort": direction === "asc" ? "ascending" : "descending",
      });
    }
    return tableColumn;
  });
}
