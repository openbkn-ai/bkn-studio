/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  BuildTaskExecuteType,
  CatalogResource,
} from "@/modules/data-catalog/types/data-catalog";
import { hasCatalogOperation, type CatalogRecord } from "@/shared/catalog";

export function supportsIndexBuild(
  resource: Pick<CatalogResource, "category" | "logicalType">,
  executeType: BuildTaskExecuteType,
) {
  return (
    resource.category === "table" ||
    (executeType === "full" &&
      (resource.category === "api" ||
        (resource.category === "logical_view" &&
          (resource.logicalType === "query" || resource.logicalType === "composite"))))
  );
}

export function hasResourceIndexTab(resource: Pick<CatalogResource, "category" | "logicalType">) {
  // Datasets also expose index configuration in this tab.
  return resource.category !== "logical_view" || supportsIndexBuild(resource, "full");
}

export function isResourceIndexReadOnly(catalog: CatalogRecord | null, canModifyResource = true) {
  return Boolean(catalog?.builtin) || !canModifyResource;
}

export function canManageResourceBuildTasks(
  resource: CatalogResource,
  catalog: CatalogRecord | null,
) {
  return (
    supportsIndexBuild(resource, "full") &&
    !isResourceIndexReadOnly(catalog) &&
    hasCatalogOperation(catalog, "task_manage")
  );
}

export function canViewResourceIndexTasks(
  resource: CatalogResource,
  catalog?: CatalogRecord | null,
) {
  return supportsIndexBuild(resource, "full") && hasCatalogOperation(catalog, "task_manage");
}
