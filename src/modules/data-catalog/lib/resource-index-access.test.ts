/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  canManageResourceBuildTasks,
  canViewResourceIndexTasks,
  isResourceIndexReadOnly,
} from "@/modules/data-catalog/lib/resource-index-access";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";
import type { CatalogRecord } from "@/shared/catalog";

const catalog = (builtin: boolean, operations = builtin ? [] : ["task_manage", "view_detail"]) =>
  ({
    builtin,
    operations,
  }) as CatalogRecord;
const resource = (category: CatalogResource["category"]) => ({ category }) as CatalogResource;

describe("resource index access", () => {
  it("keeps internal catalog resources read-only", () => {
    expect(isResourceIndexReadOnly(catalog(true))).toBe(true);
    expect(isResourceIndexReadOnly(catalog(false))).toBe(false);
  });
  it("keeps resources read-only without catalog resource management permission", () => {
    expect(isResourceIndexReadOnly(catalog(false), false)).toBe(true);
    expect(isResourceIndexReadOnly(catalog(false), true)).toBe(false);
  });

  it("does not allow dataset resources to create build tasks", () => {
    expect(canManageResourceBuildTasks(resource("dataset"), catalog(false))).toBe(false);
    expect(canViewResourceIndexTasks(resource("dataset"))).toBe(false);
  });

  it("does not manage tasks when the current catalog omits task_manage", () => {
    expect(
      canManageResourceBuildTasks(resource("table"), {
        ...catalog(false),
        operations: ["view_detail"],
      }),
    ).toBe(false);
  });

  it("allows published SQL views and APIs to manage full build tasks", () => {
    for (const target of [
      resource("api"),
      { ...resource("logical_view"), logicalType: "query" as const },
      { ...resource("logical_view"), logicalType: "composite" as const },
    ]) {
      expect(canManageResourceBuildTasks(target, catalog(false))).toBe(true);
      expect(canViewResourceIndexTasks(target, catalog(false))).toBe(true);
    }
    const derived = { ...resource("logical_view"), logicalType: "derived" as const };
    expect(canManageResourceBuildTasks(derived, catalog(false))).toBe(false);
    expect(canViewResourceIndexTasks(derived, catalog(false))).toBe(false);
    expect(canManageResourceBuildTasks(resource("table"), catalog(true))).toBe(false);
    expect(canViewResourceIndexTasks(resource("api"), catalog(false, []))).toBe(false);
  });
});
