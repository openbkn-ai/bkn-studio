/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { statementPreview } from "@/modules/knowledge-network/components/object-type/logic-attribute/constants";
import type { ObjectTypeLogicDataSource } from "@/modules/knowledge-network/types/knowledge-network";

/** What a table shows of a logic property's source: a badge, a one-line text and the full text. */
export function logicPropertySourceSummary(dataSource: ObjectTypeLogicDataSource): {
  badge: "C" | "T";
  text: string;
  title?: string;
} {
  if (dataSource.type === "cypher") {
    return {
      badge: "C",
      text: statementPreview(dataSource.statement) || "--",
      title: dataSource.statement,
    };
  }
  return { badge: "T", text: dataSource.name || "--" };
}
