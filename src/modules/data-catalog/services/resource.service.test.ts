/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const postMock = vi.hoisted(() => vi.fn());
const getMock = vi.hoisted(() => vi.fn());
const putMock = vi.hoisted(() => vi.fn());
const deleteMock = vi.hoisted(() => vi.fn());

vi.mock("@/framework/request/http", () => ({
  http: { delete: deleteMock, get: getMock, post: postMock, put: putMock },
}));

describe("resource.service decimal metadata", () => {
  afterEach(() => vi.unstubAllEnvs());
  it("preserves discovered precision and signed scale for shared build readiness", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockResolvedValueOnce({
      data: {
        entries: [
          {
            id: "resource-1",
            catalog_id: "catalog-1",
            schema_definition: [
              { name: "amount", original_name: "AMOUNT", type: "decimal", original_type: "number" },
            ],
            source_metadata: {
              columns: [
                { name: "AMOUNT", num_precision: 2, num_scale: -3 },
                { name: "ID", num_precision: 10 },
              ],
            },
          },
        ],
      },
    });
    const { getCatalogResource } = await import("./resource.service");
    const { decimalBuildSchemaIssues } = await import("../lib/build-guards");
    const result = await getCatalogResource("resource-1");
    expect(result.sourceMetadata?.columns).toEqual([
      { name: "AMOUNT", numPrecision: 2, numScale: -3 },
      { name: "ID", numPrecision: 10, numScale: 0 },
    ]);
    expect(decimalBuildSchemaIssues(result)).toEqual([]);
  });
});

describe("resource.service · deleteCatalogResource", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    deleteMock.mockReset();
    deleteMock.mockResolvedValue(undefined);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("lets a caller handle delete errors without the global toast", async () => {
    const { deleteCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    await deleteCatalogResource("resource-1", { skipErrorToast: true });

    expect(deleteMock).toHaveBeenCalledWith("/vega-backend/v1/resources/resource-1", {
      skipErrorToast: true,
    });
  });

  it("uses a conditional DELETE only when requested", async () => {
    const { deleteCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    await deleteCatalogResource("resource-1", { onlyIfStale: true, skipErrorToast: true });

    expect(deleteMock).toHaveBeenCalledWith(
      "/vega-backend/v1/resources/resource-1?only_if_stale=true",
      { skipErrorToast: true },
    );
  });
});

describe("resource.service · previewCatalogResource", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    postMock.mockReset();
    putMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("uses Vega paging and the GET method override", async () => {
    postMock.mockResolvedValue({
      data: { query_source: "local_index", entries: [{ id: "r-1" }], total_count: 42 },
    });
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const { transformPrecisionSafeJSONRequest, transformPrecisionSafeJSONResponse } =
      await import("@/framework/request/precision-safe-json");

    const result = await previewCatalogResource("r-1", { limit: 10, offset: 20 });

    expect(postMock).toHaveBeenCalledWith(
      "/vega-backend/v1/resources/r-1/data",
      {
        need_total: true,
        paging: { limit: 10, mode: "single", offset: 20 },
      },
      {
        headers: { "Content-Type": "application/json", "X-HTTP-Method-Override": "GET" },
        skipErrorToast: true,
        transformRequest: transformPrecisionSafeJSONRequest,
        transformResponse: transformPrecisionSafeJSONResponse,
      },
    );
    expect(result).toEqual({ querySource: "local_index", rows: [{ id: "r-1" }], total: 42 });
  });

  it("keeps rows when the preview total is unavailable", async () => {
    postMock.mockResolvedValue({ data: { query_source: "source", entries: [{ id: "r-1" }] } });
    const { previewCatalogResource } = await import("./resource.service");

    const result = await previewCatalogResource("r-1", { limit: 10, offset: 0 });

    expect(result).toEqual({ querySource: "source", rows: [{ id: "r-1" }] });
    expect(result).not.toHaveProperty("total");
  });

  it("opens and continues a preview cursor using Vega's first-page and token-only contracts", async () => {
    postMock
      .mockResolvedValueOnce({
        data: {
          query_source: "source",
          entries: [{ id: 1 }],
          total_count: "2",
          paging: { next_cursor: "next/page" },
        },
      })
      .mockResolvedValueOnce({
        data: {
          query_source: "source",
          entries: [{ id: 2 }],
          total_count: "2",
          paging: { next_cursor: null },
        },
      });
    const { closeCatalogResourcePreviewCursor, previewCatalogResource } =
      await import("./resource.service");
    const filterCondition = { field: "id", operation: ">", value: 0 };
    const query = { limit: 1, offset: 0, filterCondition, ignoreLocalIndex: true };

    const first = await previewCatalogResource("r-1", { ...query, paging: { mode: "cursor" } });
    expect(first).toMatchObject({ rows: [{ id: 1 }], total: "2", nextCursor: "next/page" });
    expect(postMock.mock.calls[0]?.slice(0, 2)).toEqual([
      "/vega-backend/v1/resources/r-1/data",
      {
        filter_condition: filterCondition,
        ignore_local_index: true,
        need_total: true,
        paging: { mode: "cursor", limit: 1, keep_alive_sec: 300 },
      },
    ]);

    const last = await previewCatalogResource("r-1", {
      ...query,
      offset: 1,
      paging: { mode: "cursor", cursor: first.nextCursor },
    });
    expect(postMock.mock.calls[1]?.[1]).toEqual({ paging: { cursor: "next/page" } });
    expect(last).toMatchObject({ querySource: "source", rows: [{ id: 2 }], total: "2" });
    expect(last).not.toHaveProperty("nextCursor");
    await closeCatalogResourcePreviewCursor("next/page");
    expect(deleteMock).toHaveBeenLastCalledWith("/vega-backend/v1/resources/cursors/next%2Fpage", {
      adapter: "fetch",
      fetchOptions: { keepalive: true },
      skipAuthRefresh: true,
      skipErrorToast: true,
    });
  });

  describe("mock preview cursors", () => {
    const resourceId = "res-query-source-union-all";
    const start = Date.parse("2026-11-14T12:00:00Z");
    const query = { limit: 4, offset: 0, paging: { mode: "cursor" } } as const;

    beforeEach(() => {
      vi.stubEnv("VITE_USE_MOCK", "true");
      vi.useFakeTimers({ toFake: ["Date"] });
      vi.setSystemTime(start);
    });

    afterEach(() => vi.useRealTimers());

    it("expires an idle cursor after five minutes and can reopen the first page", async () => {
      const { previewCatalogResource } = await import("./resource.service");
      const first = await previewCatalogResource(resourceId, query);
      expect(first.nextCursor).toBeTypeOf("string");

      vi.setSystemTime(start + 300_000);
      await expect(
        previewCatalogResource(resourceId, {
          ...query,
          paging: { mode: "cursor", cursor: first.nextCursor },
        }),
      ).rejects.toMatchObject({ response: { status: 404 } });

      const restarted = await previewCatalogResource(resourceId, query);
      expect(restarted.rows).toEqual(first.rows);
      expect(restarted.nextCursor).toBeTypeOf("string");
      expect(restarted.nextCursor).not.toBe(first.nextCursor);
    });

    it("replaces the consumed cursor and renews the idle lease on continuation", async () => {
      const { previewCatalogResource } = await import("./resource.service");
      const first = await previewCatalogResource(resourceId, query);
      const continuation = {
        ...query,
        paging: { mode: "cursor", cursor: first.nextCursor },
      } as const;

      vi.setSystemTime(start + 299_000);
      const second = await previewCatalogResource(resourceId, continuation);
      expect(second.nextCursor).toBeTypeOf("string");
      expect(second.nextCursor).not.toBe(first.nextCursor);
      await expect(previewCatalogResource(resourceId, continuation)).rejects.toMatchObject({
        response: { status: 404 },
      });

      vi.setSystemTime(start + 301_000);
      const last = await previewCatalogResource(resourceId, {
        ...query,
        paging: { mode: "cursor", cursor: second.nextCursor },
      });
      expect(last.rows).toHaveLength(4);
      expect(last.nextCursor).toBeUndefined();
    });
  });

  it("preserves a known zero preview total", async () => {
    postMock.mockResolvedValue({ data: { query_source: "source", entries: [], total_count: 0 } });
    const { previewCatalogResource } = await import("./resource.service");

    const result = await previewCatalogResource("r-1", { limit: 10, offset: 0 });

    expect(result).toEqual({ querySource: "source", rows: [], total: 0 });
  });

  it("sends a preview filter with the query without persisting it", async () => {
    postMock.mockResolvedValue({ data: { entries: [], total_count: 0 } });
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const filterCondition = { field: "id", operation: ">", value: 10 };
    await previewCatalogResource("r-1", { filterCondition, limit: 10, offset: 0 });
    expect(postMock.mock.calls[0]?.[1]).toMatchObject({ filter_condition: filterCondition });
  });

  it.each(["like", "not_like"])(
    "preserves SQL LIKE patterns in real %s requests",
    async (operation) => {
      postMock.mockResolvedValue({ data: { entries: [], total_count: 0 } });
      const { previewCatalogResource } = await import("./resource.service");
      for (const value of ["abc", "%abc%", "a_b", "a\\%\\_b", "x\\\\y"]) {
        const filterCondition = { field: "content", operation, value };
        await previewCatalogResource("r-1", { filterCondition, limit: 10, offset: 0 });
        expect(postMock.mock.lastCall?.[1]).toMatchObject({ filter_condition: filterCondition });
      }
    },
  );

  it("applies mock preview filters before pagination and total counting", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const { mockResources } = await import("@/modules/data-catalog/services/mock-db");
    const customers = mockResources.find((item) => item.id === "res-customers")!;
    const originalRowCount = customers.rowCount;
    // Twelve rows include both matches and nonmatching rows without scanning the full demo dataset.
    customers.rowCount = 12;
    try {
      const filterCondition = {
        operation: "and",
        sub_conditions: [
          { field: "customer_id", operation: ">", value: 99999 },
          {
            operation: "or",
            sub_conditions: [
              { field: "customer_id", operation: "==", value: 100000 },
              { field: "customer_id", operation: "==", value: 100007 },
            ],
          },
        ],
      };
      const result = await previewCatalogResource("res-customers", {
        filterCondition,
        limit: 1,
        offset: 0,
      });
      expect(result.total).toBe(2);
      expect(result.rows).toHaveLength(1);
      expect(result.rows[0]?.customer_id).toBe(100000);
      const secondPage = await previewCatalogResource("res-customers", {
        filterCondition,
        limit: 1,
        offset: 1,
      });
      expect(secondPage.total).toBe(2);
      expect(secondPage.rows).toHaveLength(1);
      expect(secondPage.rows[0]?.customer_id).toBe(100007);
      const nextPage = await previewCatalogResource("res-customers", {
        filterCondition,
        limit: 10,
        offset: 2,
      });
      expect(nextPage.rows).toHaveLength(0);
      expect(nextPage.total).toBe(2);
    } finally {
      customers.rowCount = originalRowCount;
    }
  });

  it("applies a mock derived View's fixed filter to its source rows", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const result = await previewCatalogResource("res-high-value-orders-view", {
      limit: 20,
      offset: 0,
    });
    expect(result.total).toBeGreaterThan(0);
    expect(result.rows.length).toBeGreaterThan(0);
    for (const row of result.rows) {
      expect(Number(row.amount)).toBeGreaterThan(1000);
      expect([101, 102]).toContain(row.customer_id);
    }
  });

  it.each([false, true])(
    "previews the channel-switch demo with ignoreLocalIndex=%s and preserves its hidden fixed filter",
    async (ignoreLocalIndex) => {
      vi.resetModules();
      vi.stubEnv("VITE_USE_MOCK", "true");
      const { previewCatalogResource } = await import("./resource.service");
      const result = await previewCatalogResource("res-query-source-switch-view", {
        ignoreLocalIndex,
        limit: 10,
        offset: 0,
      });
      expect(result).toEqual({
        querySource: ignoreLocalIndex ? "source" : "local_index",
        total: 3,
        rows: [
          { record_id: 4, content: null, label: "d" },
          { record_id: 5, content: "alpha searchable", label: "e" },
          { record_id: 6, content: "beta searchable", label: "f" },
        ],
      });
      const filtered = await previewCatalogResource("res-query-source-switch-view", {
        ignoreLocalIndex,
        limit: 10,
        offset: 0,
        filterCondition: { field: "record_id", operation: "==", value: 4 },
      });
      expect(filtered.rows).toEqual([{ record_id: 4, content: null, label: "d" }]);
      expect(filtered.total).toBe(1);
      const excluded = await previewCatalogResource("res-query-source-switch-view", {
        ignoreLocalIndex,
        limit: 10,
        offset: 0,
        filterCondition: { field: "record_id", operation: "<", value: 4 },
      });
      expect(excluded.rows).toEqual([]);
      expect(excluded.total).toBe(0);
      const page = await previewCatalogResource("res-query-source-switch-view", {
        ignoreLocalIndex,
        limit: 1,
        offset: 1,
      });
      expect(page.rows).toEqual([{ record_id: 5, content: "alpha searchable", label: "e" }]);
      expect(page.total).toBe(3);
    },
  );

  it("provides the fulltext demo's known index hits and rejects forcing source queries", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } = await import("./resource.service");
    const result = await previewCatalogResource("res-query-source-fulltext-view", {
      limit: 10,
      offset: 0,
    });
    expect(result).toEqual({
      querySource: "local_index",
      total: 1,
      rows: [{ record_id: 5, content: "alpha searchable", label: "e" }],
    });
    const excluded = await previewCatalogResource("res-query-source-fulltext-view", {
      limit: 10,
      offset: 0,
      filterCondition: { field: "record_id", operation: "==", value: 4 },
    });
    expect(excluded.total).toBe(0);
    expect(excluded.rows).toEqual([]);
    await expect(
      previewCatalogResource("res-query-source-fulltext-view", {
        ignoreLocalIndex: true,
        limit: 10,
        offset: 0,
      }),
    ).rejects.toMatchObject({ response: { status: 400 } });
    await expect(
      previewCatalogResource("res-query-source-fulltext-view", {
        limit: 10,
        offset: 0,
        filterCondition: { field: "content", operation: "match", value: "beta" },
      }),
    ).rejects.toMatchObject({
      response: { status: 400, data: { error_code: "VegaBackend.Query.UnsupportedOperation" } },
    });
  });

  it("preserves the fulltext demo after an unchanged editor save adds default value_from", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { getCatalogResource, updateDerivedView, previewCatalogResource } =
      await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const { parseFilterCondition, filterToBackend } = await import("../lib/filter-tree");
    const index = mockResources.findIndex((item) => item.id === "res-query-source-fulltext-view");
    const original = mockResources[index];
    const view = await getCatalogResource(original.id);
    const sourceId = view.logicalViewDefinition?.sourceResourceId;
    if (!sourceId) throw new Error("Expected a derived view source.");
    const source = await getCatalogResource(sourceId);
    const parsed = parseFilterCondition(view.logicalViewDefinition!.filterCondition, "local_index");
    expect(parsed).not.toBeNull();
    try {
      await updateDerivedView(original.id, {
        catalogId: original.catalogId,
        name: original.name,
        description: original.description,
        enabled: original.enabled !== false,
        expectedUpdateTime: original.expectedUpdateTime,
        sourceResourceId: source.id,
        schema: original.schema,
        tags: original.tags ?? [],
        filterCondition: filterToBackend(parsed!, source.schema, "local_index"),
      });
      const result = await previewCatalogResource(original.id, { limit: 10, offset: 0 });
      expect(result).toEqual({
        querySource: "local_index",
        total: 1,
        rows: [{ record_id: 5, content: "alpha searchable", label: "e" }],
      });
    } finally {
      mockResources[index] = original;
    }
  });

  it("does not reuse precomputed fulltext hits after editing the demo definition", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const view = mockResources.find((item) => item.id === "res-query-source-fulltext-view")!;
    expect(view).toBeDefined();
    const original = view.logicalViewDefinition;
    try {
      view.logicalViewDefinition = {
        sourceResourceId: "res-query-source-table",
        filterCondition: { field: "content", operation: "match", value: "beta" },
      };
      await expect(previewCatalogResource(view.id, { limit: 10, offset: 0 })).rejects.toMatchObject(
        {
          response: { status: 400, data: { error_code: "VegaBackend.Query.UnsupportedOperation" } },
        },
      );
    } finally {
      view.logicalViewDefinition = original;
    }
  });

  it("previews the unindexed-source demo using source rows", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } = await import("./resource.service");
    const result = await previewCatalogResource("res-query-source-no-index-view", {
      limit: 10,
      offset: 0,
    });
    expect(result.querySource).toBe("source");
    expect(result.total).toBe(3);
    expect(result.rows.map((row) => row.record_id)).toEqual([4, 5, 6]);
  });

  it("maps mock derived rows by the source field originalName", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { mockResources } = await import("@/modules/data-catalog/services/mock-db");
    const source = mockResources.find((item) => item.id === "res-customers")!;
    const field = source.schema.find((item) => item.name === "customer_id")!;
    const originalName = field.originalName;
    field.originalName = "db_customer_id";
    const { createDerivedView, deleteCatalogResource, previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    let createdId: string | undefined;
    try {
      const created = await createDerivedView({
        catalogId: source.catalogId,
        description: "",
        enabled: true,
        name: "mock_original_name_view",
        sourceResourceId: source.id,
        filterCondition: { field: "customer_id", operation: "==", value: 100000 },
        tags: [],
        schema: [{ name: "customer_id", originalName: "db_customer_id", type: field.type }],
      });
      createdId = created.id;
      const result = await previewCatalogResource(created.id, { limit: 1, offset: 0 });
      expect(result.total).toBe(1);
      expect(result.rows[0]?.customer_id).toBe(100000);
    } finally {
      field.originalName = originalName;
      if (createdId) await deleteCatalogResource(createdId);
    }
  });

  it("previews rows from a newly created mock derived view", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { createDerivedView, deleteCatalogResource, previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const created = await createDerivedView({
      catalogId: "cat-001",
      description: "",
      enabled: true,
      name: "mock_customers_view",
      sourceResourceId: "res-customers",
      tags: [],
      schema: [
        { name: "customer_id", originalName: "customer_id", type: "integer", displayName: "ID" },
      ],
    });

    try {
      const result = await previewCatalogResource(created.id, { limit: 2, offset: 0 });
      expect(result.total).toBeGreaterThan(0);
      expect(result.rows).toHaveLength(2);
      expect(result.rows[0]).toHaveProperty("customer_id");
    } finally {
      await deleteCatalogResource(created.id);
    }
  });

  it("rejects cross-field aliases in mock derived view previews and writes", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { mockResources } = await import("./mock-db");
    const { createDerivedView, getCatalogResource, previewDerivedView, updateDerivedView } =
      await import("./resource.service");
    const source = mockResources.find((item) => item.id === "res-customers")!;
    const field = source.schema.find((item) => item.name === "customer_id")!;
    const originalName = field.originalName || field.name;
    source.schema.push({ name: "hidden_id", originalName: "db_hidden_id", type: "integer" });
    const input = {
      catalogId: source.catalogId,
      name: "mock_derived_alias_conflicts",
      enabled: true,
      tags: [],
      description: "",
      sourceResourceId: source.id,
      schema: [
        { name: field.name, originalName, type: field.type, displayName: "Customer ID" },
        { name: "customer_key", originalName, type: field.type, displayName: "Customer key" },
      ],
    };
    await expect(previewDerivedView(input)).resolves.toMatchObject({ schema: input.schema });
    const { id } = await createDerivedView(input);
    const { expectedUpdateTime } = await getCatalogResource(id);
    const resourcesBefore = structuredClone(mockResources);
    for (const name of [" hidden_id ", "db_hidden_id"]) {
      const conflict = {
        ...input,
        schema: [{ ...input.schema[0], name, filterable: false }],
      };
      const rejection = {
        status: "rejected",
        reason: {
          response: {
            status: 400,
            data: { error_code: "VegaBackend.LogicalView.InvalidParameter.LogicDefinition" },
          },
        },
      };
      expect(
        await Promise.allSettled([
          previewDerivedView(conflict),
          createDerivedView(conflict),
          updateDerivedView(id, { ...conflict, expectedUpdateTime }),
        ]),
      ).toMatchObject([rejection, rejection, rejection]);
    }
    expect(mockResources).toEqual(resourcesBefore);
  });

  it("refreshes a mock view's source category when changing its source", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { createDerivedView, getCatalogResource, updateDerivedView, deleteCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const { mockResources } = await import("@/modules/data-catalog/services/mock-db");
    const source = mockResources.find((item) => item.id === "res-kn-chunks")!;
    const localTable = mockResources.find((item) => item.id === "res-customers")!;
    const originalCategory = source.category;
    const originalTableCatalog = localTable.catalogId;
    source.category = "index";
    let createdId: string | undefined;
    try {
      const input = {
        catalogId: source.catalogId,
        description: "",
        enabled: true,
        name: "switch_source_view",
        sourceResourceId: source.id,
        tags: [],
        schema: [{ name: "id", originalName: "chunk_id", type: "string" }],
      };
      const { id } = await createDerivedView(input);
      createdId = id;
      const created = await getCatalogResource(id);
      expect(created.sourceMetadata?.sourceCategory).toBe("index");
      const replacement = {
        ...input,
        sourceResourceId: localTable.id,
        schema: [{ name: "id", originalName: "customer_id", type: "integer", filterable: true }],
        expectedUpdateTime: created.expectedUpdateTime,
      };
      await expect(updateDerivedView(created.id, replacement)).rejects.toMatchObject({
        response: {
          status: 400,
          data: { error_code: "VegaBackend.LogicalView.InvalidParameter.LogicDefinition" },
        },
      });
      localTable.catalogId = created.catalogId;
      await updateDerivedView(created.id, replacement);
      const updated = await getCatalogResource(id);
      expect(updated?.sourceMetadata?.sourceCategory).toBe("table");
      await updateDerivedView(created.id, {
        ...input,
        schema: created.schema,
        expectedUpdateTime: updated.expectedUpdateTime,
      });
      const restored = await getCatalogResource(id);
      expect(restored?.sourceMetadata?.sourceCategory).toBe("index");
    } finally {
      source.category = originalCategory;
      localTable.catalogId = originalTableCatalog;
      if (createdId) await deleteCatalogResource(createdId);
    }
  });

  it("round-trips a mock view's unsafe integer fixed filter", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { filterToBackend, parseFilterCondition } =
      await import("@/modules/data-catalog/lib/filter-tree");
    const { createDerivedView, deleteCatalogResource, getCatalogResource, updateDerivedView } =
      await import("@/modules/data-catalog/services/resource.service");
    const filterCondition = filterToBackend(
      {
        kind: "group",
        operation: "and",
        children: [
          { kind: "rule", field: "customer_id", operation: ">", value: "9007199254740993" },
        ],
      },
      [{ name: "customer_id", type: "integer" }],
    );
    const created = await createDerivedView({
      catalogId: "cat-001",
      description: "",
      enabled: true,
      name: "mock_large_integer_view",
      sourceResourceId: "res-customers",
      filterCondition,
      tags: [],
      schema: [
        { name: "customer_id", originalName: "customer_id", type: "integer", displayName: "ID" },
      ],
    });

    try {
      const saved = await getCatalogResource(created.id);
      const parsed = parseFilterCondition(saved?.logicalViewDefinition?.filterCondition);
      expect(parsed?.children[0]).toMatchObject({ value: "9007199254740993" });

      const updatedFilter = filterToBackend(
        {
          kind: "group",
          operation: "and",
          children: [
            { kind: "rule", field: "customer_id", operation: ">", value: "9007199254740995" },
          ],
        },
        [{ name: "customer_id", type: "integer" }],
      );
      await updateDerivedView(created.id, {
        catalogId: saved.catalogId,
        description: saved.description,
        enabled: true,
        expectedUpdateTime: saved.expectedUpdateTime,
        filterCondition: updatedFilter,
        name: saved.name,
        schema: saved.schema,
        sourceResourceId: "res-customers",
        tags: [],
      });
      const updated = await getCatalogResource(created.id);
      expect(
        parseFilterCondition(updated?.logicalViewDefinition?.filterCondition)?.children[0],
      ).toMatchObject({ value: "9007199254740995" });
    } finally {
      await deleteCatalogResource(created.id);
    }
  });

  it("intersects fixed sets and appended OR filters in mock previews", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { createDerivedView, deleteCatalogResource, previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const created = await createDerivedView({
      catalogId: "cat-001",
      description: "",
      enabled: true,
      name: "set_customers_view",
      sourceResourceId: "res-customers",
      tags: [],
      schema: [{ name: "id", originalName: "customer_id", type: "integer", displayName: "ID" }],
      filterCondition: { field: "customer_id", operation: "in", value: [100000, 100014] },
    });
    try {
      const result = await previewCatalogResource(created.id, {
        limit: 10,
        offset: 0,
        filterCondition: {
          operation: "or",
          sub_conditions: [
            { field: "id", operation: ">=", value: 100014 },
            { field: "id", operation: "==", value: 100021 },
          ],
        },
      });
      expect(result.total).toBe(1);
      expect(result.rows).toEqual([{ id: 100014 }]);
      await expect(
        previewCatalogResource(created.id, {
          limit: 10,
          offset: 0,
          filterCondition: { field: "id", operation: "match", value: "test" },
        }),
      ).rejects.toMatchObject({ response: { status: 400 } });
    } finally {
      await deleteCatalogResource(created.id);
    }
  });

  it.each(["and", "or", "empty"])(
    "rejects unsupported mock operations before %s can skip their evaluation",
    async (scenario) => {
      vi.resetModules();
      vi.stubEnv("VITE_USE_MOCK", "true");
      const { previewCatalogResource } =
        await import("@/modules/data-catalog/services/resource.service");
      const { mockResources } = await import("@/modules/data-catalog/services/mock-db");
      const resource = mockResources.find((item) => item.id === "res-customers")!;
      const originalCount = resource.rowCount;
      resource.rowCount = scenario === "empty" ? 0 : 1;
      try {
        const unsupported = { field: "name", operation: "regex", value: ".*" };
        await expect(
          previewCatalogResource(resource.id, {
            limit: 10,
            offset: 0,
            filterCondition:
              scenario === "empty"
                ? unsupported
                : {
                    operation: scenario,
                    sub_conditions: [
                      { field: "customer_id", operation: scenario === "and" ? "<" : ">", value: 0 },
                      { operation: "and", sub_conditions: [unsupported] },
                    ],
                  },
          }),
        ).rejects.toMatchObject({
          response: { status: 400, data: { error_code: "VegaBackend.Query.UnsupportedOperation" } },
        });
      } finally {
        resource.rowCount = originalCount;
      }
    },
  );

  it("rejects unsupported fixed and appended mock filters even when the other filter excludes all rows", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const { mockResources } = await import("@/modules/data-catalog/services/mock-db");
    const resource = mockResources.find((item) => item.id === "res-high-value-orders-view")!;
    const originalDefinition = resource.logicalViewDefinition;
    if (!originalDefinition?.sourceResourceId) throw new Error("Expected a derived view source.");
    const source = mockResources.find((item) => item.id === originalDefinition?.sourceResourceId)!;
    const originalCount = source.rowCount;
    source.rowCount = 1;
    try {
      const unsupported = { field: "created_at", operation: "current", value: "day" };
      const excludesAll = { field: "amount", operation: "<", value: 0 };
      for (const fixedUnsupported of [true, false]) {
        resource.logicalViewDefinition = {
          ...originalDefinition,
          filterCondition: fixedUnsupported ? unsupported : excludesAll,
        };
        await expect(
          previewCatalogResource(resource.id, {
            limit: 10,
            offset: 0,
            filterCondition: fixedUnsupported ? excludesAll : unsupported,
          }),
        ).rejects.toMatchObject({
          response: { status: 400, data: { error_code: "VegaBackend.Query.UnsupportedOperation" } },
        });
      }
    } finally {
      resource.logicalViewDefinition = originalDefinition;
      source.rowCount = originalCount;
    }
  });

  it.each(["dataset", "index"] as const)(
    "uses index collection semantics in a mock %s preview",
    async (category) => {
      vi.resetModules();
      vi.stubEnv("VITE_USE_MOCK", "true");
      const { previewCatalogResource } =
        await import("@/modules/data-catalog/services/resource.service");
      const { mockResources } = await import("@/modules/data-catalog/services/mock-db");
      const resource = mockResources.find((item) => item.id === "res-kn-chunks")!;
      const originalCategory = resource.category;
      const originalCount = resource.rowCount;
      resource.category = category;
      resource.rowCount = 2;
      try {
        const containing = await previewCatalogResource(resource.id, {
          limit: 10,
          offset: 0,
          filterCondition: {
            field: "chunk_id",
            operation: "contain",
            value: ["value_1", "missing"],
            value_from: "const",
          },
        });
        expect(containing.total).toBe(1);
        expect(containing.rows.map((row) => row.chunk_id)).toEqual(["value_1"]);
        const notContaining = await previewCatalogResource(resource.id, {
          limit: 10,
          offset: 0,
          filterCondition: {
            field: "chunk_id",
            operation: "not_contain",
            value: ["value_1", "missing"],
            value_from: "const",
          },
        });
        expect(notContaining.total).toBe(1);
        expect(notContaining.rows.map((row) => row.chunk_id)).toEqual(["value_2"]);
      } finally {
        resource.category = originalCategory;
        resource.rowCount = originalCount;
      }
    },
  );

  it.each(
    (["index", "indexed_table"] as const).flatMap((route) =>
      (["fixed", "dynamic"] as const).flatMap((scope) =>
        (["contain", "not_contain"] as const).map((operation) => ({ route, scope, operation })),
      ),
    ),
  )(
    "uses $route collection semantics for a view's $scope $operation filter",
    async ({ route, scope, operation }) => {
      vi.resetModules();
      vi.stubEnv("VITE_USE_MOCK", "true");
      const { createDerivedView, deleteCatalogResource, previewCatalogResource } =
        await import("@/modules/data-catalog/services/resource.service");
      const { mockResources } = await import("@/modules/data-catalog/services/mock-db");
      const source = mockResources.find((item) => item.id === "res-kn-chunks")!;
      const original = {
        category: source.category,
        rowCount: source.rowCount,
        localIndexName: source.localIndexName,
        localIndexStatus: source.localIndexStatus,
      };
      Object.assign(source, {
        category: route === "index" ? "index" : "table",
        rowCount: 2,
        localIndexName: "idx_chunks",
        localIndexStatus: "available",
      });
      let createdId: string | undefined;
      try {
        const filter = {
          field: scope === "fixed" ? "chunk_id" : "id",
          operation,
          value: ["value_1", "missing"],
          value_from: "const",
        };
        const created = await createDerivedView({
          catalogId: source.catalogId,
          description: "",
          enabled: true,
          name: "index_filtered_view",
          sourceResourceId: source.id,
          tags: [],
          schema: [{ name: "id", originalName: "chunk_id", type: "string" }],
          ...(scope === "fixed" ? { filterCondition: filter } : {}),
        });
        createdId = created.id;
        const result = await previewCatalogResource(created.id, {
          limit: 10,
          offset: 0,
          ...(scope === "dynamic" ? { filterCondition: filter } : {}),
        });
        expect(result.total).toBe(1);
        expect(result.rows.map((row) => row.id)).toEqual([
          operation === "contain" ? "value_1" : "value_2",
        ]);
        expect(result.querySource).toBe(route === "index" ? "source" : "local_index");
        const view = mockResources.find((resource) => resource.id === created.id);
        expect(view?.sourceMetadata?.sourceCategory).toBe(route === "index" ? "index" : "table");
      } finally {
        Object.assign(source, original);
        if (createdId) await deleteCatalogResource(createdId);
      }
    },
  );

  it("preserves an unsafe int64 preview total", async () => {
    postMock.mockImplementation(
      (_url: string, _body: unknown, config: { transformResponse?: (data: unknown) => unknown }) =>
        Promise.resolve({
          data: config.transformResponse?.(
            '{"query_source":"source","entries":[],"total_count":9007199254740993}',
          ),
        }),
    );
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    const result = await previewCatalogResource("r-1", { limit: 10, offset: 0 });

    expect(result.total).toBe("9007199254740993");
  });

  it.each(["in", "knn_vector"])(
    "preserves numeric types in a stored %s filter independently of editor support",
    async (operation) => {
      const rawResponse =
        '{"entries":[{"id":"view-1","catalog_id":"catalog-1","name":"view",' +
        '"category":"logical_view","logical_type":"derived","logical_view_definition":{' +
        '"source_resource_id":"source-1","filter_condition":{' +
        `"field":"id","operation":"${operation}","value":[9007199254740993,"9007199254740995"]}}}]}`;
      getMock.mockImplementation(
        (_url: string, config: { transformResponse?: (data: unknown) => unknown }) =>
          Promise.resolve({ data: config.transformResponse?.(rawResponse) }),
      );
      const { getCatalogResource } =
        await import("@/modules/data-catalog/services/resource.service");
      const { transformPrecisionSafeJSONRequest } =
        await import("@/framework/request/precision-safe-json");

      const view = await getCatalogResource("view-1");

      expect(
        transformPrecisionSafeJSONRequest(view?.logicalViewDefinition?.filterCondition),
      ).toContain('"value":[9007199254740993,"9007199254740995"]');
    },
  );

  it("round-trips extreme Decimal literals through resource detail decoding", async () => {
    const rawResponse =
      '{"entries":[{"id":"view-1","catalog_id":"cat-1","name":"view","category":"logical_view","logical_type":"derived","logical_view_definition":{"source_resource_id":"source-1","filter_condition":{"field":"amount","operation":"in","value":[1e-1000,1e309,"1e309"]}}}]}';
    getMock.mockImplementation(
      (_url: string, config: { transformResponse?: (data: unknown) => unknown }) =>
        Promise.resolve({ data: config.transformResponse?.(rawResponse) }),
    );
    const { getCatalogResource } = await import("./resource.service");
    const { transformPrecisionSafeJSONRequest } =
      await import("@/framework/request/precision-safe-json");
    const view = await getCatalogResource("view-1");
    expect(
      transformPrecisionSafeJSONRequest(view?.logicalViewDefinition?.filterCondition),
    ).toContain('"value":[1e-1000,1e+309,"1e309"]');
  });

  it("requests Binary content only when the caller forces the original source", async () => {
    postMock.mockResolvedValue({ data: { query_source: "source", entries: [], total_count: 0 } });
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    await previewCatalogResource("r-1", {
      binaryMode: "content",
      ignoreLocalIndex: true,
      limit: 10,
      offset: 0,
    });

    expect(postMock.mock.calls[0]?.[1]).toMatchObject({
      binary_mode: "content",
      ignore_local_index: true,
    });
  });

  it("varies mock Binary content between source rows", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    const result = await previewCatalogResource("res-customers", {
      binaryMode: "content",
      ignoreLocalIndex: true,
      limit: 2,
      offset: 1,
    });
    const first = result.rows[0]?.attachment_blob as { byte_length: number; data: string };
    const second = result.rows[1]?.attachment_blob as { byte_length: number; data: string };

    expect(first.byte_length).toBeGreaterThanOrEqual(10);
    expect(first.byte_length).toBeLessThanOrEqual(60);
    expect(second.byte_length).toBeGreaterThanOrEqual(10);
    expect(second.byte_length).toBeLessThanOrEqual(60);
    expect(first.byte_length).not.toBe(second.byte_length);
    expect(first.data).not.toBe(second.data);
  });

  it("returns unavailable Other values from a local-index mock preview", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    const result = await previewCatalogResource("res-customers", { limit: 1, offset: 0 });

    expect(result.querySource).toBe("local_index");
    expect(result.rows[0]?.legacy_profile).toEqual({ mode: "unavailable" });
  });

  it("returns representative Other values from an original-source mock preview", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    const result = await previewCatalogResource("res-index-config-demo", {
      ignoreLocalIndex: true,
      limit: 2,
      offset: 0,
    });

    expect(result.querySource).toBe("source");
    expect(result.rows[0]?.location).toEqual({ x: 116.4, y: 39.9 });
    expect(result.rows[1]?.location).toEqual({ x: 116.41000000000001, y: 39.91 });
    expect(result.rows[0]?.service_area).toEqual(
      "POLYGON((116.0 39.0,116.1 39.0,116.1 39.1,116.0 39.1,116.0 39.0))",
    );
  });

  it("returns Binary metadata when a source mock resource has no local index name", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { mockResources } = await import("@/modules/data-catalog/services/mock-db");
    const customer = mockResources.find((resource) => resource.id === "res-customers")!;
    const localIndexName = customer.localIndexName;
    customer.localIndexName = undefined;

    try {
      const { previewCatalogResource } =
        await import("@/modules/data-catalog/services/resource.service");
      const result = await previewCatalogResource("res-customers", {
        binaryMode: "metadata",
        limit: 2,
        offset: 1,
      });

      expect(result.querySource).toBe("source");
      const binaryValue = result.rows[0]?.attachment_blob as {
        byte_length?: unknown;
        mode?: unknown;
      };
      expect(binaryValue).toMatchObject({
        mode: "metadata",
      });
      expect(binaryValue.byte_length).toEqual(expect.any(Number));
    } finally {
      customer.localIndexName = localIndexName;
    }
  });
});

describe("resource.service · logical view contract", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    postMock.mockReset();
    putMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("returns the current name of a visible mock derived view source", async () => {
    vi.stubEnv("VITE_USE_MOCK", "true");
    vi.stubEnv("VITE_MOCK_USER", "admin");
    const { getCatalogResource } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const viewId = "res-filter-compatible-view";
    const sourceId = "res-filter-orders";
    const sourceIndex = mockResources.findIndex((resource) => resource.id === sourceId);
    const source = mockResources[sourceIndex];

    expect((await getCatalogResource(viewId))?.sourceResources).toEqual([
      { id: sourceId, name: "filter_demo_orders" },
    ]);
    try {
      mockResources[sourceIndex] = { ...source, name: "renamed_orders" };
      expect((await getCatalogResource(viewId))?.sourceResources).toEqual([
        { id: sourceId, name: "renamed_orders" },
      ]);
      mockResources[sourceIndex] = { ...source, operations: ["query_data"] };
      expect((await getCatalogResource(viewId))?.sourceResources).toEqual([{ id: sourceId }]);
    } finally {
      mockResources[sourceIndex] = source;
    }
  });

  it.each([
    { id: "res-query-source-left-join", type: "left_join", total: 6 },
    { id: "res-query-source-union", type: "union", total: 6 },
    { id: "res-query-source-union-all", type: "union_all", total: 12 },
  ])(
    "lists and edits the saved $type composite fixture in mock mode",
    async ({ id, type, total }) => {
      vi.stubEnv("VITE_USE_MOCK", "true");
      vi.stubEnv("VITE_MOCK_USER", "admin");
      const {
        getCatalogResource,
        listCatalogResourcePage,
        previewCatalogResource,
        previewCompositeView,
        updateCompositeView,
      } = await import("./resource.service");
      const list = await listCatalogResourcePage({
        catalogId: "cat-001",
        category: "logical_view",
      });
      expect(list.items.find((resource) => resource.id === id)?.operations).toContain("modify");

      const saved = await getCatalogResource(id);
      const definition = saved.logicalViewDefinition?.composite;
      if (!definition) throw new Error("Composite fixture is missing its definition");
      expect(definition.type).toBe(type);
      expect(saved.operations).toEqual(
        expect.arrayContaining(["view_detail", "query_data", "modify"]),
      );
      expect(saved.sourceResources).toEqual([
        { id: "res-query-source-table", name: "query_source_demo" },
        { id: "res-query-source-unindexed-table", name: "query_source_no_index_demo" },
      ]);

      const initial = await previewCatalogResource(id, { limit: 20, offset: 0 });
      expect(initial.total).toBe(total);
      if (type === "left_join") {
        expect(initial.rows.filter(({ matched_id }) => matched_id === null)).toHaveLength(3);
        const unmatched = await previewCatalogResource(id, {
          limit: 20,
          offset: 0,
          filterCondition: { field: "matched_id", operation: "null" },
        });
        expect(unmatched.rows).toEqual(
          initial.rows.filter(({ matched_id }) => matched_id === null),
        );
      }
      const draft = {
        catalogId: saved.catalogId,
        name: saved.name,
        description: "Edited fixture",
        tags: saved.tags ?? [],
        enabled: saved.enabled !== false,
        definition,
      };
      const preview = await previewCompositeView(draft, id);
      expect(preview.rows).toEqual(initial.rows);
      expect(preview.schema.map(({ name, type }) => ({ name, type }))).toEqual(
        saved.schema.map(({ name, type }) => ({ name, type })),
      );
      const schema = saved.schema.map((field) => ({
        ...field,
        displayName: `Edited ${field.name}`,
        filterable: field.filterable === true,
      }));
      await updateCompositeView(id, {
        ...draft,
        schema,
        expectedUpdateTime: saved.expectedUpdateTime,
      });
      const edited = await getCatalogResource(id);
      expect(edited.description).toBe("Edited fixture");
      expect(edited.schema).toEqual(schema);
      expect(edited.logicalViewDefinition?.composite).toEqual(definition);
    },
  );

  it("lists the MariaDB SQL view fixture and reopens edits saved in mock mode", async () => {
    vi.stubEnv("VITE_USE_MOCK", "true");
    vi.stubEnv("VITE_MOCK_USER", "admin");
    const { getCatalogResource, listCatalogResourcePage, previewQueryView, updateQueryView } =
      await import("./resource.service");
    const id = "res-orders-with-customer-sql";
    const page = await listCatalogResourcePage({
      catalogId: "cat-001",
      category: "logical_view",
      keyword: "orders_with_customer_sql",
    });
    expect(page.items.map(({ id, logicalType }) => ({ id, logicalType }))).toEqual([
      { id, logicalType: "query" },
    ]);
    const initial = await getCatalogResource(id);
    expect(initial?.sourceResources).toEqual([
      { id: "res-orders", name: "orders" },
      { id: "res-customers", name: "customers" },
    ]);
    const draft = {
      catalogId: "cat-001",
      description: "Edited SQL view fixture",
      enabled: true,
      expectedUpdateTime: initial.expectedUpdateTime,
      name: "edited_orders_sql",
      queryFormat: "sql" as const,
      query:
        "SELECT order_id, 'Unknown' AS customer_name, amount FROM {{res-orders}} /* {{res-customers}} */",
      tags: ["demo"],
    };
    const preview = await previewQueryView(draft, id);
    expect(
      preview.schema.map(({ name, type, filterable }) => ({ name, type, filterable })),
    ).toEqual(initial.schema.map(({ name, type, filterable }) => ({ name, type, filterable })));
    expect(preview.rows).toHaveLength(3);
    const input = {
      ...draft,
      schema: preview.schema.map((field) => ({
        ...field,
        filterable: false,
        displayName: "Edited " + field.name,
        description: "Fixture metadata",
      })),
    };
    await expect(
      updateQueryView(id, { ...input, schema: [...input.schema].reverse() }),
    ).rejects.toMatchObject({
      response: { status: 409, data: { error_code: "VegaBackend.LogicalView.SchemaMismatch" } },
    });
    for (const [firstLabel, secondLabel] of [
      [" Shared ", "Shared"],
      [" customer_name ", " "],
    ]) {
      const schema = input.schema.map((field, index) => ({
        ...field,
        displayName: [firstLabel, secondLabel][index] ?? field.displayName,
      }));
      await expect(updateQueryView(id, { ...input, schema })).rejects.toMatchObject({
        response: {
          status: 400,
          data: { error_code: "VegaBackend.LogicalView.Duplicated.FieldDisplayName" },
        },
      });
    }
    await updateQueryView(id, input);
    expect(await getCatalogResource(id)).toMatchObject({
      name: draft.name,
      description: draft.description,
      logicalViewDefinition: { queryFormat: "sql", query: draft.query },
      schema: input.schema,
      sourceResources: [{ id: "res-orders", name: "orders" }],
    });
    await expect(updateQueryView(id, input)).rejects.toMatchObject({ response: { status: 409 } });
  });

  it("rejects foreign sources until a saved view is repaired within its catalog", async () => {
    vi.stubEnv("VITE_USE_MOCK", "true");
    vi.stubEnv("VITE_MOCK_USER", "admin");
    const { mockResources } = await import("./mock-db");
    const { getCatalogResource, previewCatalogResource, previewQueryView, updateQueryView } =
      await import("./resource.service");
    const id = "res-orders-with-customer-sql";
    const foreign = mockResources.find((resource) => resource.id === "res-customers")!;
    foreign.catalogId = "other-catalog";
    const saved = await getCatalogResource(id);
    const draft = {
      catalogId: saved.catalogId,
      description: saved.description,
      enabled: true,
      name: saved.name,
      queryFormat: "sql" as const,
      query: saved.logicalViewDefinition!.query!,
      tags: saved.tags ?? [],
    };
    const request = {
      ...draft,
      expectedUpdateTime: saved.expectedUpdateTime,
      schema: saved.schema.map((field) => ({ ...field, filterable: field.filterable ?? false })),
    };
    const dataPage = { limit: 20, offset: 0 };
    await expect(previewCatalogResource(id, dataPage)).rejects.toMatchObject({
      response: { status: 400, data: { error_code: "VegaBackend.LogicalView.DefinitionInvalid" } },
    });
    for (const write of [() => previewQueryView(draft, id), () => updateQueryView(id, request)]) {
      await expect(write()).rejects.toMatchObject({
        response: {
          status: 400,
          data: { error_code: "VegaBackend.LogicalView.InvalidParameter.LogicDefinition" },
        },
      });
    }
    const query = "SELECT order_id, 'Unknown' AS customer_name, amount FROM {{res-orders}}";
    const preview = await previewQueryView({ ...draft, query }, id);
    expect(preview.schema.map(({ name }) => name)).toEqual(saved.schema.map(({ name }) => name));
    await expect(updateQueryView(id, { ...request, query })).resolves.toEqual({ id });
    expect((await getCatalogResource(id)).sourceResources).toEqual([
      { id: "res-orders", name: "orders" },
    ]);
    await expect(previewCatalogResource(id, dataPage)).resolves.toMatchObject({ total: 3 });
  });

  it("previews an unnamed draft with precise numeric and null results", async () => {
    const { previewQueryView } = await import("./resource.service");
    postMock.mockImplementationOnce(
      (_url: string, _body: unknown, config: { transformResponse: (data: unknown) => unknown }) =>
        Promise.resolve({
          data: config.transformResponse(
            '{"schema_definition":[{"name":"amount","type":"integer"}],"entries":[{"amount":9007199254740993},{"amount":null}]}',
          ),
        }),
    );
    const preview = await previewQueryView({
      catalogId: "cat",
      name: "",
      description: "",
      tags: [],
      enabled: true,
      queryFormat: "sql",
      query: "SELECT amount FROM {{src}}",
    });
    expect(postMock.mock.calls[0][1]).not.toHaveProperty("id");
    expect(postMock.mock.calls[0][1]).not.toHaveProperty("expected_update_time");
    expect(preview.rows).toEqual([{ amount: "9007199254740993" }, { amount: null }]);
  });

  it("round-trips the composite definition and preserves numeric literals in both filter scopes", async () => {
    const { parsePrecisionPreservingJSON } =
      await import("@/framework/request/precision-safe-json");
    const { previewCompositeView, createCompositeView, updateCompositeView, getCatalogResource } =
      await import("./resource.service");
    const filter = parsePrecisionPreservingJSON(
      '{"field":"id","operation":">","value_from":"const","value":9007199254740993}',
    ) as Record<string, unknown>;
    const definition = {
      id: "joined",
      type: "left_join" as const,
      on: [{ left_field: "id", right_field: "id" }],
      left: {
        id: "orders",
        type: "resource" as const,
        resource_id: "res-orders",
        columns: [{ source_field: "id", output_field: "id" }],
        filter_condition: filter,
      },
      right: {
        id: "customers",
        type: "resource" as const,
        resource_id: "res-customers",
        columns: [],
      },
      filter_condition: filter,
    };
    const draft = {
      catalogId: "cat",
      name: "Joined orders",
      description: "",
      tags: [],
      enabled: true,
      definition,
    };
    const schema = [{ name: "id", type: "integer", displayName: "Order ID", filterable: true }];
    const backendSchema = [
      { name: "id", type: "integer", display_name: "Order ID", description: "", filterable: true },
    ];
    postMock.mockResolvedValueOnce({ data: { schema_definition: backendSchema, entries: [] } });
    postMock.mockResolvedValueOnce({ data: { id: "saved" } });
    putMock.mockResolvedValueOnce({ data: {} });

    await expect(previewCompositeView(draft, "saved")).resolves.toMatchObject({ schema, rows: [] });
    await expect(createCompositeView({ ...draft, schema })).resolves.toEqual({ id: "saved" });
    await expect(
      updateCompositeView("saved", { ...draft, schema, expectedUpdateTime: 123 }),
    ).resolves.toEqual({ id: "saved" });

    expect(postMock.mock.calls[0][1]).toMatchObject({
      id: "saved",
      category: "logical_view",
      logical_type: "composite",
      catalog_id: "cat",
      logical_view_definition: definition,
    });
    expect(postMock.mock.calls[0][1]).not.toHaveProperty("schema_definition");
    expect(postMock.mock.calls[1][1]).toMatchObject({
      catalog_id: "cat",
      category: "logical_view",
      logical_type: "composite",
      enabled: true,
      schema_definition: backendSchema,
    });
    expect(putMock.mock.calls[0][1]).toEqual({
      id: "saved",
      name: draft.name,
      description: draft.description,
      tags: draft.tags,
      expected_update_time: 123,
      logical_view_definition: definition,
      schema_definition: backendSchema,
    });
    const [, body, config] = postMock.mock.calls[1] as [
      string,
      unknown,
      { transformRequest: (data: unknown) => string },
    ];
    const payload = config.transformRequest(body);
    expect(payload.match(/"value":9007199254740993/g)).toHaveLength(2);

    const raw = `{"entries":[{"id":"saved","logical_type":"composite","category":"logical_view","catalog_id":"cat","logical_view_definition":${JSON.stringify(definition, (key, value: unknown) => (key === "value" ? "__number__" : value)).replaceAll('"__number__"', "9007199254740993")}}]}`;
    getMock.mockImplementationOnce(
      (_url: string, config: { transformResponse: (data: unknown) => unknown }) =>
        Promise.resolve({ data: config.transformResponse(raw) }),
    );
    const saved = await getCatalogResource("saved");
    expect(saved.logicalViewDefinition?.composite).toEqual(definition);
  });

  it("keeps exact aliases as default field display names when saving composite schema", async () => {
    const { createCompositeView } = await import("./resource.service");
    postMock.mockResolvedValueOnce({ data: { id: "saved" } });
    const source = (id: string, alias: string) => ({
      id,
      type: "resource" as const,
      resource_id: id,
      columns: [{ source_field: "id", output_field: alias }],
    });
    await createCompositeView({
      catalogId: "cat",
      name: "Orders",
      description: "",
      tags: [],
      enabled: true,
      definition: {
        id: "joined",
        type: "inner_join",
        on: [{ left_field: "id", right_field: "id" }],
        left: source("orders", " order_id"),
        right: source("customers", "order_id"),
      },
      schema: [" order_id", "order_id"].map((name) => ({
        name,
        displayName: name,
        type: "integer",
        filterable: true,
      })),
    });
    expect(postMock.mock.lastCall?.[1]).toMatchObject({
      schema_definition: [
        { name: " order_id", display_name: "" },
        { name: "order_id", display_name: "order_id" },
      ],
    });
  });

  it("applies fixed filters before limiting rows in a mock derived draft preview", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewDerivedView, previewCatalogResource } = await import("./resource.service");
    const filterCondition = { field: "order_id", operation: ">=", value: 100280 };
    const source = await previewCatalogResource("res-orders", {
      limit: 20,
      offset: 0,
      filterCondition,
    });
    const draft = await previewDerivedView({
      catalogId: "cat-001",
      description: "",
      enabled: true,
      name: "later_orders",
      sourceResourceId: "res-orders",
      tags: [],
      schema: [{ name: "id", originalName: "order_id", type: "integer" }],
      filterCondition,
    });
    expect(draft.rows).toHaveLength(20);
    expect(draft.rows).toEqual(source.rows.map(({ order_id }) => ({ id: order_id })));
  });

  it("matches mock JOIN keys beyond the first source page", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCompositeView } = await import("./resource.service");
    const input = (id: string, outputField: string) => ({
      id,
      type: "resource" as const,
      resource_id: "res-orders",
      columns: [{ source_field: "order_id", output_field: outputField }],
    });
    const result = await previewCompositeView({
      catalogId: "cat-001",
      enabled: true,
      name: "later_orders",
      description: "",
      tags: [],
      definition: {
        id: "joined",
        type: "inner_join",
        left: {
          ...input("left", "order_id"),
          filter_condition: { field: "order_id", operation: ">=", value: 100280 },
        },
        right: input("right", "matched_id"),
        on: [{ left_field: "order_id", right_field: "order_id" }],
      },
    });
    expect(result.rows).toHaveLength(20);
    expect(result.rows[0]).toEqual({ order_id: 100280, matched_id: 100280 });
  });

  it("previews the saved mock fulltext definition with its indexed hits", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { getCatalogResource, previewDerivedView } = await import("./resource.service");
    const view = await getCatalogResource("res-query-source-fulltext-view");
    const sourceResourceId = view.logicalViewDefinition?.sourceResourceId;
    if (!sourceResourceId) throw new Error("Expected a derived view source.");
    const input = {
      catalogId: view.catalogId,
      name: view.name,
      description: view.description,
      enabled: view.enabled !== false,
      tags: view.tags ?? [],
      sourceResourceId,
      schema: view.schema,
      filterCondition: view.logicalViewDefinition?.filterCondition,
    };
    await expect(previewDerivedView(input, view.id)).resolves.toMatchObject({
      rows: [{ record_id: 5, content: "alpha searchable", label: "e" }],
    });
    await expect(
      previewDerivedView(
        { ...input, filterCondition: { field: "content", operation: "match", value: "beta" } },
        view.id,
      ),
    ).rejects.toMatchObject({
      response: { data: { error_code: "VegaBackend.Query.UnsupportedOperation" } },
    });
  });

  for (const type of ["inner_join", "union"] as const) {
    it(
      `applies temporary filters to a saved ${type} before counting and selecting its result page`,
      { timeout: 20_000 },
      async () => {
        vi.resetModules();
        vi.stubEnv("VITE_USE_MOCK", "true");
        const { previewCatalogResource } = await import("./resource.service");
        const { mockResources } = await import("./mock-db");
        const source = mockResources.find(({ id }) => id === "res-orders")!;
        const input = (id: string, outputField: string) => ({
          id,
          type: "resource" as const,
          resource_id: source.id,
          columns: [{ source_field: "order_id", output_field: outputField }],
        });
        const viewId = "res-query-source-left-join";
        const index = mockResources.findIndex(({ id }) => id === viewId);
        const original = mockResources[index];
        mockResources[index] = {
          ...original,
          logicalViewDefinition: {
            composite:
              type === "inner_join"
                ? {
                    id: "joined",
                    type: "inner_join",
                    left: input("left", "order_id"),
                    right: input("right", "matched_id"),
                    on: [{ left_field: "order_id", right_field: "order_id" }],
                  }
                : {
                    id: "union",
                    type: "union",
                    inputs: [input("left", "order_id"), input("right", "order_id")],
                  },
          },
        };
        try {
          expect(await previewCatalogResource(viewId, { limit: 1, offset: 1600 })).toMatchObject({
            total: 96120,
            rows: [
              type === "inner_join"
                ? { order_id: 111200, matched_id: 111200 }
                : { order_id: 111200 },
            ],
          });
          expect(
            await previewCatalogResource(viewId, {
              filterCondition: { field: "order_id", operation: "in", value: [111200, 111207] },
              limit: 1,
              offset: 1,
            }),
          ).toMatchObject({
            total: 2,
            rows: [
              type === "inner_join"
                ? { order_id: 111207, matched_id: 111207 }
                : { order_id: 111207 },
            ],
          });
        } finally {
          mockResources[index] = original;
        }
      },
    );
  }

  it("joins on binary content without exposing the content in preview cells", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCompositeView } = await import("./resource.service");
    const input = (id: string, outputField: string, ids: number[]) => ({
      id,
      type: "resource" as const,
      resource_id: "res-customers",
      columns: [{ source_field: "customer_id", output_field: outputField }],
      filter_condition: { field: "customer_id", operation: "in", value: ids },
    });
    const result = await previewCompositeView({
      catalogId: "cat-001",
      name: "attachments",
      description: "",
      enabled: true,
      tags: [],
      definition: {
        id: "joined",
        type: "inner_join",
        left: {
          ...input("left", "id", [100007]),
          columns: [
            { source_field: "customer_id", output_field: "id" },
            { source_field: "attachment_blob", output_field: "attachment" },
          ],
        },
        right: input("right", "matched_id", [100007, 100364]),
        on: [{ left_field: "attachment_blob", right_field: "attachment_blob" }],
      },
    });
    expect(result.rows).toEqual([
      { id: 100007, matched_id: 100007, attachment: { mode: "metadata", byte_length: 11 } },
    ]);
  }, 20_000);

  it("counts a many-to-many mock JOIN and only materializes the requested page", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const sourceIndex = mockResources.findIndex(({ id }) => id === "res-orders");
    const source = mockResources[sourceIndex];
    const viewIndex = mockResources.findIndex(({ id }) => id === "res-query-source-left-join");
    const view = mockResources[viewIndex];
    const input = (id: string, outputField: string) => ({
      id,
      type: "resource" as const,
      resource_id: source.id,
      columns: [{ source_field: "order_id", output_field: outputField }],
    });
    mockResources[sourceIndex] = { ...source, rowCount: 200 };
    mockResources[viewIndex] = {
      ...view,
      logicalViewDefinition: {
        composite: {
          id: "joined",
          type: "inner_join",
          left: input("left", "order_id"),
          right: input("right", "matched_id"),
          on: [{ left_field: "customer_id", right_field: "customer_id" }],
        },
      },
    };
    try {
      expect(await previewCatalogResource(view.id, { limit: 1, offset: 19_999 })).toMatchObject({
        total: 20_000,
        rows: [{ order_id: 101393, matched_id: 101393 }],
      });
    } finally {
      mockResources[sourceIndex] = source;
      mockResources[viewIndex] = view;
    }
  });

  it("evaluates a single-side result filter before expanding mock JOIN matches", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCompositeView } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const { default: BigNumber } = await import("bignumber.js");
    const sourceIndex = mockResources.findIndex(({ id }) => id === "res-orders");
    const source = mockResources[sourceIndex];
    const input = (id: string, outputField: string) => ({
      id,
      type: "resource" as const,
      resource_id: source.id,
      columns: [{ source_field: "order_id", output_field: outputField }],
    });
    mockResources[sourceIndex] = { ...source, rowCount: 200 };
    const comparisons = vi.spyOn(BigNumber.prototype, "comparedTo");
    try {
      const result = await previewCompositeView({
        catalogId: source.catalogId,
        name: "joined",
        description: "",
        enabled: true,
        tags: [],
        definition: {
          id: "root",
          type: "inner_join",
          left: input("left", "order_id"),
          right: input("right", "matched_id"),
          on: [{ left_field: "customer_id", right_field: "customer_id" }],
          filter_condition: { field: "order_id", operation: ">", value: 99999999 },
        },
      });
      expect(result.rows).toEqual([]);
      expect(comparisons).toHaveBeenCalledTimes(200);
    } finally {
      comparisons.mockRestore();
      mockResources[sourceIndex] = source;
    }
  });

  it("keeps completed mock JOIN pages when counting hits the pair comparison limit", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCatalogResource, previewCompositeView } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const sourceIndex = mockResources.findIndex(({ id }) => id === "res-orders");
    const source = mockResources[sourceIndex];
    const viewIndex = mockResources.findIndex(({ id }) => id === "res-query-source-left-join");
    const view = mockResources[viewIndex];
    const input = (id: string, alias: string) => ({
      id,
      type: "resource" as const,
      resource_id: source.id,
      columns: [{ source_field: "order_id", output_field: alias }],
    });
    const definition = {
      id: "joined",
      type: "inner_join" as const,
      left: input("left", "order_id"),
      right: input("right", "matched_id"),
      on: [{ left_field: "customer_id", right_field: "customer_id" }],
      filter_condition: {
        field: "order_id",
        operation: "<=",
        value_from: "field",
        value: "matched_id",
      },
    };
    mockResources[sourceIndex] = { ...source, rowCount: 800 };
    mockResources[viewIndex] = { ...view, logicalViewDefinition: { composite: definition } };
    try {
      const draft = await previewCompositeView(
        {
          catalogId: view.catalogId,
          enabled: true,
          name: view.name,
          description: "",
          tags: [],
          definition,
        },
        view.id,
      );
      expect(draft.rows).toHaveLength(20);
      const first = await previewCatalogResource(view.id, { limit: 20, offset: 0 });
      expect(first.rows).toEqual(draft.rows);
      expect(first.total).toBeUndefined();
      const next = await previewCatalogResource(view.id, { limit: 20, offset: 20 });
      expect(next.rows).toHaveLength(20);
      expect(next.rows[0]).toEqual({ order_id: 100000, matched_id: 100280 });
      expect(next.total).toBeUndefined();
      await expect(
        previewCatalogResource(view.id, { limit: 20, offset: 250000 }),
      ).rejects.toMatchObject({
        response: { data: { error_code: "VegaBackend.Query.UnsupportedOperation" } },
      });
    } finally {
      mockResources[sourceIndex] = source;
      mockResources[viewIndex] = view;
    }
  });

  it("reports when a mock JOIN result filter requires too many pair comparisons", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { previewCompositeView } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const index = mockResources.findIndex(({ id }) => id === "res-orders");
    const source = mockResources[index];
    const input = (id: string, outputField: string, operation: string) => ({
      id,
      type: "resource" as const,
      resource_id: source.id,
      columns: [{ source_field: "order_id", output_field: outputField }],
      filter_condition: { field: "order_id", operation, value: 105250 },
    });
    mockResources[index] = { ...source, rowCount: 1500 };
    try {
      await expect(
        previewCompositeView({
          catalogId: source.catalogId,
          name: "joined",
          description: "",
          enabled: true,
          tags: [],
          definition: {
            id: "root",
            type: "inner_join",
            left: input("left", "order_id", "<"),
            right: input("right", "matched_id", ">="),
            on: [{ left_field: "customer_id", right_field: "customer_id" }],
            filter_condition: {
              field: "order_id",
              operation: ">",
              value_from: "field",
              value: "matched_id",
            },
          },
        }),
      ).rejects.toMatchObject({
        response: { data: { error_code: "VegaBackend.Query.UnsupportedOperation" } },
      });
    } finally {
      mockResources[index] = source;
    }
  });

  it("runs derived draft preview with the ordered field mappings and no version field", async () => {
    const { previewDerivedView } = await import("./resource.service");
    postMock.mockResolvedValueOnce({
      data: {
        schema_definition: [{ name: "order_id", type: "integer", filterable: true }],
        entries: [],
      },
    });
    const schema = [
      { name: "order_id", type: "integer", originalName: "id", displayName: "Order ID" },
    ];
    const result = await previewDerivedView(
      {
        catalogId: "cat",
        name: "Orders",
        description: "",
        tags: [],
        enabled: true,
        sourceResourceId: "res-orders",
        schema,
      },
      "view-id",
    );
    expect(postMock.mock.calls[0]?.slice(0, 2)).toEqual([
      "/vega-backend/v1/resources/preview",
      expect.objectContaining({
        id: "view-id",
        logical_type: "derived",
        logical_view_definition: { source_resource_id: "res-orders" },
        schema_definition: [
          expect.objectContaining({
            name: "order_id",
            type: "integer",
            original_name: "id",
            display_name: "Order ID",
          }),
        ],
      }),
    ]);
    expect(postMock.mock.calls[0][1]).not.toHaveProperty("expected_update_time");
    expect(result).toMatchObject({
      schema: [{ name: "order_id", type: "integer", filterable: true }],
      rows: [],
    });
  });

  it("previews SQL without a schema and saves the confirmed ordered metadata", async () => {
    const { previewQueryView, createQueryView, getCatalogResource, updateQueryView } =
      await import("./resource.service");
    const sql =
      "SELECT SUBSTR(code, 1, 2) AS region, amount FROM {{src}} UNION ALL SELECT region, amount FROM {{archive}}";
    const definition = { query_format: "sql", query: sql };
    const sourceResources = [{ id: "src", name: "Orders" }, { id: "archive" }];
    const schema = [
      { name: "region", type: "string", filterable: true },
      { name: "amount", type: "integer", filterable: true },
    ];
    const input = {
      catalogId: "cat",
      enabled: false,
      queryFormat: "sql" as const,
      query: sql,
      name: "regions",
      description: "current definition",
      tags: ["new-tag"],
    };
    const saveInput = {
      ...input,
      schema: [
        {
          name: "region",
          type: "string",
          filterable: false,
          displayName: "Sales Region",
          description: "First two characters",
        },
        { name: "amount", type: "integer", filterable: true },
      ],
    };
    const confirmedSchema = [
      {
        name: "region",
        type: "string",
        filterable: false,
        display_name: "Sales Region",
        description: "First two characters",
      },
      {
        name: "amount",
        type: "integer",
        filterable: true,
        display_name: "amount",
        description: "",
      },
    ];
    postMock.mockResolvedValueOnce({ data: { schema_definition: schema, entries: [] } });
    const result = await previewQueryView(input, "view");
    expect(postMock.mock.calls[0]?.slice(0, 2)).toEqual([
      "/vega-backend/v1/resources/preview",
      {
        id: "view",
        catalog_id: "cat",
        category: "logical_view",
        logical_type: "query",
        logical_view_definition: definition,
        description: input.description,
        enabled: input.enabled,
        name: input.name,
        tags: input.tags,
      },
    ]);
    expect(result).toMatchObject({ schema, rows: [] });
    postMock.mockResolvedValueOnce({ data: { id: "view" } });
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            id: "view",
            name: input.name,
            category: "logical_view",
            logical_type: "query",
            catalog_id: "cat",
            schema_definition: confirmedSchema,
            logical_view_definition: definition,
            source_resources: sourceResources,
          },
        ],
      },
    });
    await expect(createQueryView(saveInput)).resolves.toEqual({ id: "view" });
    expect(getMock).not.toHaveBeenCalled();
    const saved = await getCatalogResource("view");
    expect(saved.logicalType).toBe("query");
    expect(saved.logicalViewDefinition).toEqual({ queryFormat: "sql", query: sql });
    expect(saved.sourceResources).toEqual(sourceResources);
    const updatedSql = sql.replace("{{archive}}", "{{active}}");
    const updatedDefinition = { ...definition, query: updatedSql };
    const updatedSources = [
      { id: "src", name: "Orders" },
      { id: "active", name: "Active orders" },
    ];
    putMock.mockResolvedValueOnce({ data: {} });
    getMock.mockRejectedValueOnce(new Error("Could not read saved view")).mockResolvedValueOnce({
      data: {
        entries: [
          {
            id: "view",
            name: input.name,
            category: "logical_view",
            logical_type: "query",
            catalog_id: "cat",
            schema_definition: confirmedSchema,
            logical_view_definition: updatedDefinition,
            source_resources: updatedSources,
          },
        ],
      },
    });
    await expect(
      updateQueryView("view", { ...saveInput, query: updatedSql, expectedUpdateTime: 123 }),
    ).resolves.toEqual({ id: "view" });
    expect(getMock).toHaveBeenCalledTimes(1);
    await expect(getCatalogResource("view")).rejects.toThrow("Could not read saved view");
    const edited = await getCatalogResource("view");
    expect(edited?.schema).toMatchObject(saveInput.schema);
    expect(edited?.sourceResources).toEqual(updatedSources);
    for (const body of [postMock.mock.calls[1][1], putMock.mock.calls[0][1]]) {
      expect(body).toHaveProperty("schema_definition", confirmedSchema);
      expect(body).not.toHaveProperty("source_resources");
    }
    const createdDraft = postMock.mock.calls[1][1] as Record<string, unknown>;
    expect(postMock.mock.calls[0][1]).not.toHaveProperty("schema_definition");
    expect(createdDraft.enabled).toBe(true);
    expect(putMock.mock.calls[0][1]).toEqual({
      id: "view",
      name: input.name,
      description: input.description,
      tags: input.tags,
      expected_update_time: 123,
      logical_view_definition: updatedDefinition,
      schema_definition: confirmedSchema,
    });
  });

  it("creates a view with source bindings, a custom display name, and tags", async () => {
    postMock.mockResolvedValue({ data: { id: "view-1" } });
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "logical_view",
            id: "view-1",
            name: "orders_view",
            logical_type: "derived",
            logical_view_definition: { source_resource_id: "source-1" },
            schema_definition: [
              { name: "order_id", original_name: "id", type: "integer", display_name: "Order ID" },
            ],
            tags: ["orders"],
          },
        ],
      },
    });
    const { createDerivedView, getCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    const created = await createDerivedView({
      catalogId: "cat-1",
      description: "",
      enabled: false,
      name: "orders_view",
      sourceResourceId: "source-1",
      tags: ["orders"],
      schema: [{ name: "order_id", originalName: "id", type: "integer", displayName: "Order ID" }],
    });

    expect(postMock.mock.calls[0]?.[1]).toMatchObject({
      catalog_id: "cat-1",
      category: "logical_view",
      enabled: true,
      logical_type: "derived",
      logical_view_definition: { source_resource_id: "source-1" },
      tags: ["orders"],
      schema_definition: [
        { name: "order_id", original_name: "id", type: "integer", display_name: "Order ID" },
      ],
    });
    expect(postMock.mock.calls[0]?.[1]).not.toHaveProperty("source_identifier");
    expect(postMock.mock.calls[0]?.[1]).not.toHaveProperty("logic_definition");
    expect(postMock.mock.calls[0]?.[1]).not.toHaveProperty("logic_type");
    const createPayload = postMock.mock.calls[0]?.[1] as {
      schema_definition: Array<Record<string, unknown>>;
    };
    expect(createPayload.schema_definition[0]).not.toHaveProperty("features");
    expect(created).toEqual({ id: "view-1" });
    expect(getMock).not.toHaveBeenCalled();
    const detail = await getCatalogResource(created.id);
    expect(detail.logicalViewDefinition?.sourceResourceId).toBe("source-1");
    expect(detail.schema[0]?.displayName).toBe("Order ID");
  });

  it("preserves a nested fixed filter in a complete PUT", async () => {
    putMock.mockResolvedValue({ data: {} });
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "logical_view",
            id: "view-1",
            name: "orders_view",
            logical_type: "derived",
            logical_view_definition: { source_resource_id: "source-1" },
          },
        ],
      },
    });
    const { updateDerivedView } = await import("@/modules/data-catalog/services/resource.service");
    const filter = {
      operation: "or",
      sub_conditions: [
        { field: "status", operation: "==", value: "active" },
        { field: "status", operation: "==", value: "pending" },
      ],
    };

    await updateDerivedView("view-1", {
      catalogId: "cat-1",
      description: "",
      enabled: true,
      expectedUpdateTime: 123,
      filterCondition: filter,
      name: "orders_view",
      sourceResourceId: "source-1",
      tags: [],
      schema: [
        {
          name: "order_id",
          originalName: "id",
          type: "integer",
          displayName: "Order ID",
          features: [],
        },
      ],
    });

    expect(putMock.mock.calls[0]?.[1]).toEqual({
      id: "view-1",
      name: "orders_view",
      description: "",
      tags: [],
      expected_update_time: 123,
      logical_view_definition: { source_resource_id: "source-1", filter_condition: filter },
      schema_definition: [
        {
          name: "order_id",
          original_name: "id",
          type: "integer",
          display_name: "Order ID",
          features: [],
        },
      ],
    });
  });

  it("keeps Index as a real source category", async () => {
    getMock.mockResolvedValue({
      data: { entries: [{ catalog_id: "cat-1", category: "index", id: "index-1", name: "idx" }] },
    });
    const { getCatalogResource } = await import("@/modules/data-catalog/services/resource.service");
    expect((await getCatalogResource("index-1"))?.category).toBe("index");
  });
});

describe("resource.service · listCatalogResourcePage", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    putMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("omits detail-only schema and scale fields in mock list responses", async () => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { listCatalogResourcePage } =
      await import("@/modules/data-catalog/services/resource.service");

    const result = await listCatalogResourcePage({ limit: 1 });

    expect(result.items[0]).toMatchObject({
      columnCount: null,
      indexConfig: undefined,
      rowCount: null,
      rowCountTime: undefined,
      schema: [],
      sourceMetadata: undefined,
    });
  });

  it("searches mock resource names and source identifiers without matching internal IDs", async () => {
    vi.stubEnv("VITE_USE_MOCK", "true");
    const { listCatalogResourcePage } =
      await import("@/modules/data-catalog/services/resource.service");

    const query = { catalogId: "cat-001" };
    const byName = await listCatalogResourcePage({ ...query, keyword: " CUSTOMERS " });
    expect(byName.items.map(({ id }) => id)).toContain("res-customers");

    const bySource = await listCatalogResourcePage({ ...query, keyword: "crm_core.customers" });
    expect(bySource.items.map(({ id }) => id)).toContain("res-customers");
    await expect(listCatalogResourcePage({ ...query, keyword: "res-customers" })).resolves.toEqual({
      items: [],
      total: 0,
    });
  });

  it.each([
    ["create_time", "asc", ["res-customers", "res-orders"]],
    ["update_time", "desc", ["res-orders", "res-customers"]],
  ] as const)(
    "sorts mock resources by %s %s before paginating",
    async (sort, direction, expectedIds) => {
      vi.stubEnv("VITE_USE_MOCK", "true");
      const { listCatalogResourcePage } =
        await import("@/modules/data-catalog/services/resource.service");

      const query = { catalogId: "cat-001", keyword: "crm_core", limit: -1, sort, direction };
      const { items } = await listCatalogResourcePage(query);
      expect(
        items.map(({ id }) => id).filter((id) => id === "res-customers" || id === "res-orders"),
      ).toEqual(expectedIds);

      const { items: page, total } = await listCatalogResourcePage({
        ...query,
        limit: 1,
        offset: 1,
      });
      expect(total).toBe(items.length);
      expect(page).toEqual(items.slice(1, 2));
    },
  );

  it("sends schema to the server so totals and pages are filtered consistently", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "table",
            create_time: 100,
            id: "res-1",
            last_discover_status: "error",
            last_discover_time: 100,
            index_name: "bkn_res-1",
            local_status: "available",
            name: "orders",
            operations: ["view_detail", "query_data"],
            schema: "external_data",
            status: "stale",
            status_message: "discover metadata failed",
            update_time: 123,
          },
        ],
        total_count: 21,
      },
    });
    const { listCatalogResourcePage } =
      await import("@/modules/data-catalog/services/resource.service");

    const result = await listCatalogResourcePage({
      catalogId: "cat-1",
      direction: "desc",
      limit: 10,
      offset: 10,
      schema: "external_data",
      sort: "create_time",
    });
    expect(result.items[0]?.lastDiscoverTime).toBe(100);
    expect(result.items[0]?.rowCountTime).toBeUndefined();

    expect(getMock).toHaveBeenCalledWith("/vega-backend/v1/resources", {
      params: {
        catalog_id: "cat-1",
        category: undefined,
        direction: "desc",
        limit: 10,
        name: undefined,
        offset: 10,
        schema: "external_data",
        sort: "create_time",
      },
    });
    expect(result).toEqual({
      items: [
        expect.objectContaining({
          columnCount: null,
          id: "res-1",
          expectedUpdateTime: 123,
          lastDiscoverStatus: "error",
          localIndexName: "bkn_res-1",
          localIndexStatus: "available",
          operations: ["view_detail", "query_data"],
          rowCount: null,
          schemaName: "external_data",
          status: "stale",
          statusMessage: "discover metadata failed",
          enabled: true,
        }),
      ],
      total: 21,
    });
    expect(result.items[0]?.createTime).toBeTruthy();
    expect(result.items[0]?.updateTime).not.toBe("");
  });

  it("keeps read-only and stale local index states distinct in API results", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "table",
            id: "readonly-resource",
            index_name: "readonly-index",
            local_status: "readonly",
            name: "orders",
          },
          {
            catalog_id: "cat-1",
            category: "table",
            id: "stale-resource",
            index_name: "stale-index",
            local_status: "stale",
            name: "invoices",
          },
        ],
        total_count: 2,
      },
    });
    const { listCatalogResourcePage } =
      await import("@/modules/data-catalog/services/resource.service");

    const result = await listCatalogResourcePage({ limit: 10 });

    expect(result.items).toMatchObject([
      { id: "readonly-resource", localIndexName: "readonly-index", localIndexStatus: "readonly" },
      { id: "stale-resource", localIndexName: "stale-index", localIndexStatus: "stale" },
    ]);
  });

  it("preserves missing operations for fail-closed authorization checks", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [{ catalog_id: "cat-1", id: "res-1", name: "orders", update_time: 123 }],
        total_count: 1,
      },
    });
    const { listCatalogResourcePage } =
      await import("@/modules/data-catalog/services/resource.service");

    const result = await listCatalogResourcePage({ catalogId: "cat-1", limit: 10, offset: 0 });

    expect(result.items[0]?.operations).toBeUndefined();
  });
});

describe("resource.service · discovery and enabled actions", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    postMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("passes count_only to the existing resource discovery endpoint", async () => {
    postMock.mockResolvedValue({ data: { id: "count-task" } });
    const { discoverCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    await expect(discoverCatalogResource("res-1", "count_only")).resolves.toEqual({
      id: "count-task",
    });
    expect(postMock).toHaveBeenCalledWith("/vega-backend/v1/resources/res-1/discover", {
      strategy: "count_only",
    });
  });

  it("uses dedicated endpoints for resource metadata refresh and enablement", async () => {
    postMock
      .mockResolvedValueOnce({ data: { id: "task-1" } })
      .mockResolvedValue({ data: undefined });
    getMock.mockResolvedValue({
      data: {
        entries: [{ catalog_id: "cat-1", enabled: false, id: "res-1", name: "orders" }],
      },
    });
    const { discoverCatalogResource, setCatalogResourceEnabled } =
      await import("@/modules/data-catalog/services/resource.service");

    await expect(discoverCatalogResource("res-1")).resolves.toEqual({ id: "task-1" });
    await setCatalogResourceEnabled("res-1", false);

    expect(postMock).toHaveBeenNthCalledWith(1, "/vega-backend/v1/resources/res-1/discover");
    expect(postMock).toHaveBeenNthCalledWith(2, "/vega-backend/v1/resources/res-1/disable");
  });
});

describe("resource.service · getCatalogResources", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("preserves the original discovery diagnostic and omits whitespace-only messages", async () => {
    const statusMessage = "  Error 1105: column metadata failed\n    at readColumns\n \n";
    getMock.mockResolvedValue({
      data: {
        entries: [
          { id: "res-error", catalog_id: "cat-1", status_message: statusMessage },
          { id: "res-blank", catalog_id: "cat-1", status_message: " \n\t" },
        ],
      },
    });
    const { getCatalogResources } = await import("./resource.service");

    const resources = await getCatalogResources(["res-error", "res-blank"]);

    expect(resources.map((resource) => resource.statusMessage)).toEqual([statusMessage, undefined]);
  });

  it("uses the same index fields for detail responses", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "table",
            id: "res-1",
            index_name: "bkn_res-1",
            index_config: {
              default_keyword_ignore_above: 512,
              incremental_fields: ["updated_at", "revision"],
              primary_key_fields: ["tenant_id", "order_id"],
            },
            local_status: "available",
            name: "orders",
            operations: ["view_detail", "query_data"],
            row_count: 42,
            last_discover_time: 1000,
            row_count_time: 2000,
            estimated_row_count: 41,
            source_metadata: {
              foreign_keys: [{ name: "fk_orders_customer" }],
              indices: [{ name: "PRIMARY" }, { name: "idx_orders_updated_at" }],
              description: "Orders from the source database",
              name: "orders",
              properties: { row_count: 999 },
              primary_keys: ["tenant_id", "order_id"],
              table_type: "table",
            },
          },
        ],
      },
    });
    const { getCatalogResources } =
      await import("@/modules/data-catalog/services/resource.service");

    await expect(getCatalogResources(["res-1"])).resolves.toEqual([
      expect.objectContaining({
        indexConfig: {
          defaultKeywordIgnoreAbove: 512,
          incrementalFields: ["updated_at", "revision"],
          primaryKeyFields: ["tenant_id", "order_id"],
        },
        localIndexName: "bkn_res-1",
        localIndexStatus: "available",
        operations: ["view_detail", "query_data"],
        rowCount: 42,
        lastDiscoverTime: 1000,
        rowCountTime: 2000,
        estimatedRowCount: 41,
        sourceMetadata: {
          foreignKeyCount: 1,
          indexCount: 2,
          objectType: "table",
          originalDescription: "Orders from the source database",
          originalName: "orders",
          primaryKeys: ["tenant_id", "order_id"],
        },
      }),
    ]);
  });

  it.each([
    { row_count: 0, row_count_time: 2000, expectedCount: 0, expectedTime: 2000 },
    { row_count: 42, expectedCount: 42, expectedTime: undefined },
    { expectedCount: null, expectedTime: undefined },
  ])(
    "reads independent exact statistics without a legacy metadata fallback: %j",
    async (sample) => {
      getMock.mockResolvedValue({
        data: {
          entries: [
            {
              catalog_id: "cat-1",
              category: "table",
              id: "res-1",
              name: "orders",
              row_count: sample.row_count,
              row_count_time: sample.row_count_time,
              estimated_row_count: 41,
              source_metadata: { properties: { row_count: 999, row_count_time: 888 } },
            },
          ],
        },
      });
      const { getCatalogResources } =
        await import("@/modules/data-catalog/services/resource.service");
      const [resource] = await getCatalogResources(["res-1"]);
      expect(resource?.rowCount).toBe(sample.expectedCount);
      expect(resource?.rowCountTime).toBe(sample.expectedTime);
      expect(resource?.estimatedRowCount).toBe(41);
    },
  );

  it.each([
    {
      label: "MariaDB",
      category: "table",
      metadata: { name: 'ord"ers', database: "sales", schema: "sales" },
      expected: 'ord"ers',
    },
    {
      label: "PostgreSQL",
      category: "table",
      metadata: { name: 'ord"ers', database: "app", schema: "public" },
      expected: 'ord"ers',
    },
    {
      label: "index",
      category: "index",
      metadata: { name: "orders_index" },
      expected: "orders_index",
    },
    { label: "ordinary name", category: "table", metadata: { name: "orders" }, expected: "orders" },
    {
      label: "literal spaces and dots",
      category: "table",
      metadata: { name: " order.items " },
      expected: " order.items ",
    },
    {
      label: "new name precedence",
      category: "table",
      metadata: { name: "orders", original_name: "public.old_orders" },
      expected: "orders",
    },
    {
      label: "fileset metadata",
      category: "fileset",
      metadata: { original_name: " public.orders " },
      expected: "public.orders",
    },
    {
      label: "empty new name",
      category: "table",
      metadata: { name: "", original_name: "public.orders" },
      expected: "public.orders",
    },
    { label: "missing name", category: "table", metadata: {}, expected: undefined },
    { label: "missing metadata", category: "table", metadata: undefined, expected: undefined },
    {
      label: "legacy table metadata",
      category: "table",
      metadata: { original_name: "public.orders" },
      expected: "public.orders",
    },
    {
      label: "nested source precedence",
      category: "logical_view",
      metadata: {
        name: "view_name",
        original_name: "view_legacy",
        source_resource: { category: "table", original_name: 'ord"ers' },
      },
      expected: 'ord"ers',
    },
  ])(
    "maps source names for $label without using business names or SQL references",
    async ({ category, metadata, expected }) => {
      getMock.mockResolvedValue({
        data: {
          entries: [
            {
              catalog_id: "cat-1",
              category,
              id: "res-1",
              name: "Business name",
              source_identifier: '"public"."ord""ers"',
              source_metadata: metadata,
            },
          ],
        },
      });
      const { getCatalogResources } =
        await import("@/modules/data-catalog/services/resource.service");
      const [resource] = await getCatalogResources(["res-1"]);
      expect(resource?.sourceMetadata?.originalName).toBe(expected);
    },
  );

  it.each([
    {
      label: "new description",
      metadata: { description: " Source description " },
      expected: "Source description",
    },
    {
      label: "new description precedence",
      metadata: { description: "Current", original_description: "Old" },
      expected: "Current",
    },
    {
      label: "explicitly empty description",
      metadata: { description: "", original_description: "Old" },
      expected: undefined,
    },
    {
      label: "blank description",
      metadata: { description: "  ", original_description: "Old" },
      expected: undefined,
    },
    {
      label: "legacy table description",
      metadata: { original_description: " Legacy description " },
      expected: "Legacy description",
    },
  ])("maps $label", async ({ metadata, expected }) => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "table",
            id: "res-1",
            name: "orders",
            source_metadata: metadata,
          },
        ],
      },
    });
    const { getCatalogResources } =
      await import("@/modules/data-catalog/services/resource.service");
    const [resource] = await getCatalogResources(["res-1"]);
    expect(resource?.sourceMetadata?.originalDescription).toBe(expected);
  });

  it("preserves the fileset description contract", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "fileset",
            id: "res-1",
            name: "Files",
            source_metadata: { original_description: " Source files " },
          },
        ],
      },
    });
    const { getCatalogResources } =
      await import("@/modules/data-catalog/services/resource.service");
    const [resource] = await getCatalogResources(["res-1"]);
    expect(resource?.sourceMetadata?.originalDescription).toBe("Source files");
  });

  it("maps a derived logic view's nested source resource metadata", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "logical_view",
            id: "view-1",
            name: "orders_view",
            source_metadata: {
              properties: {},
              source_resource: {
                catalog_id: "cat-1",
                category: "table",
                original_name: "public.orders",
                table_type: "row",
              },
            },
          },
          {
            catalog_id: "cat-1",
            category: "logical_view",
            id: "view-2",
            name: "search_view",
            source_metadata: {
              properties: {},
              source_resource: {
                catalog_id: "cat-1",
                category: "index",
                original_name: "orders_index",
              },
            },
          },
          {
            catalog_id: "cat-1",
            category: "logical_view",
            id: "view-3",
            name: "unsupported_view",
            source_metadata: {
              source_resource: { category: "logical_view", original_name: "other_view" },
            },
          },
          {
            catalog_id: "cat-1",
            category: "logical_view",
            id: "view-4",
            name: "dataset_view",
            source_metadata: {
              source_resource: { category: "dataset", original_name: "events_dataset" },
            },
          },
        ],
      },
    });
    const { getCatalogResources } =
      await import("@/modules/data-catalog/services/resource.service");

    const resources = await getCatalogResources(["view-1", "view-2", "view-3", "view-4"]);

    expect(resources[0]?.sourceMetadata).toEqual({
      foreignKeyCount: undefined,
      indexCount: undefined,
      objectType: "row",
      originalDescription: undefined,
      originalName: "public.orders",
      primaryKeys: undefined,
      sourceCategory: "table",
    });
    expect(resources[1]?.sourceMetadata?.sourceCategory).toBe("index");
    expect(resources[1]?.sourceMetadata?.objectType).toBe("index");
    expect(resources[1]?.sourceMetadata?.originalName).toBe("orders_index");
    expect(resources[2]?.sourceMetadata?.objectType).toBeUndefined();
    expect(resources[2]?.sourceMetadata?.sourceCategory).toBeUndefined();
    expect(resources[3]?.sourceMetadata?.sourceCategory).toBe("dataset");
    expect(resources[3]?.sourceMetadata?.originalName).toBe("events_dataset");
  });

  it("preserves an unsafe int64 row count from detail responses", async () => {
    const rowCount = "9007199254740993";
    getMock.mockImplementation(
      (_: string, config: { transformResponse?: (data: unknown) => unknown }) =>
        Promise.resolve({
          data: config.transformResponse?.(
            `{"entries":[{"catalog_id":"cat-1","category":"table","id":"res-1","name":"orders","row_count":${rowCount}}]}`,
          ),
        }),
    );
    const { getCatalogResources } =
      await import("@/modules/data-catalog/services/resource.service");

    const [resource] = await getCatalogResources(["res-1"]);

    expect(getMock.mock.calls[0]?.[0]).toBe("/vega-backend/v1/resources/res-1");
    expect(resource?.rowCount).toBe(rowCount);
  });

  it("preserves an unsafe int64 estimated row count when the exact count is missing", async () => {
    const estimatedRowCount = "9007199254740993";
    getMock.mockImplementation(
      (_: string, config: { transformResponse?: (data: unknown) => unknown }) =>
        Promise.resolve({
          data: config.transformResponse?.(
            `{"entries":[{"catalog_id":"cat-1","category":"table","id":"res-1","name":"orders","estimated_row_count":${estimatedRowCount}}]}`,
          ),
        }),
    );
    const { getCatalogResources } =
      await import("@/modules/data-catalog/services/resource.service");

    const [resource] = await getCatalogResources(["res-1"]);

    expect(resource?.rowCount).toBeNull();
    expect(resource?.estimatedRowCount).toBe(estimatedRowCount);
  });

  it("keeps missing source index and foreign-key counts unknown", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            catalog_id: "cat-1",
            category: "index",
            id: "res-1",
            name: "orders",
            source_metadata: { original_name: "orders-v1" },
          },
        ],
      },
    });
    const { getCatalogResources } =
      await import("@/modules/data-catalog/services/resource.service");

    const [resource] = await getCatalogResources(["res-1"]);

    expect(resource?.sourceMetadata?.foreignKeyCount).toBeUndefined();
    expect(resource?.sourceMetadata?.indexCount).toBeUndefined();
  });
});

describe("resource.service · updateCatalogResource", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    putMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("writes basic metadata and clears tags without sending schema or index changes", async () => {
    putMock.mockResolvedValue({});
    getMock.mockResolvedValue({ data: { entries: [{ id: "res-1", category: "table" }] } });
    const { updateCatalogResource } = await import("./resource.service");

    await updateCatalogResource("res-1", {
      catalogId: "cat-1",
      category: "table",
      name: "Order facts",
      description: "Sales orders",
      tags: [],
      enabled: true,
      expectedUpdateTime: 123,
      sourceIdentifier: "orders",
    });

    expect(putMock).toHaveBeenCalledWith(
      "/vega-backend/v1/resources/res-1",
      {
        id: "res-1",
        name: "Order facts",
        description: "Sales orders",
        tags: [],
        expected_update_time: 123,
      },
      { skipErrorToast: undefined },
    );
    expect(putMock.mock.calls[0]?.[1]).not.toHaveProperty("schema_definition");
  });

  it("writes a query view definition together with its index configuration", async () => {
    putMock.mockResolvedValue({});
    getMock.mockResolvedValue({
      data: { entries: [{ id: "view", category: "logical_view" }] },
    });
    const { updateCatalogResource } = await import("./resource.service");
    const query = "SELECT id, region FROM {{orders}}";

    await updateCatalogResource("view", {
      catalogId: "cat-1",
      category: "logical_view",
      name: "Orders",
      description: "",
      tags: [],
      enabled: true,
      expectedUpdateTime: 123,
      sourceIdentifier: "orders-view",
      schema: [
        { name: "id", type: "integer", filterable: true },
        {
          name: "region",
          type: "string",
          filterable: true,
          features: [{ featureType: "keyword" }],
        },
      ],
      logicalViewDefinition: { queryFormat: "sql", query },
      indexConfig: { primaryKeyFields: ["id"] },
    });

    expect(putMock).toHaveBeenCalledWith(
      "/vega-backend/v1/resources/view",
      expect.objectContaining({
        expected_update_time: 123,
        logical_view_definition: { query_format: "sql", query },
        index_config: { primary_key_fields: ["id"] },
        schema_definition: [
          expect.objectContaining({ name: "id" }),
          expect.objectContaining({
            name: "region",
            features: [expect.objectContaining({ feature_type: "keyword" })],
          }),
        ],
      }),
      expect.objectContaining({ headers: { "Content-Type": "application/json" } }),
    );
    expect(putMock.mock.calls[0]?.[2]).toHaveProperty("transformRequest", expect.any(Function));
  });

  it("preserves API schema number literals across index configuration saves and readback", async () => {
    const raw = `{"entries":[{
      "id":"api","category":"api","api_effect_type":"read","api_definition":{},
      "catalog_id":"cat-1","name":"Orders","update_time":123,"operations":[],
      "schema_definition":[
        {"name":"id","original_name":"id","type":"integer"},
        {"name":"amount","original_name":"amount","type":"decimal",
         "attributes":{"precision":9007199254740993,"scale":-3,"label":"9007199254740993"}}
      ]
    }]}`;
    getMock.mockImplementation(
      (_path: string, options: { transformResponse: (data: unknown) => unknown }) =>
        Promise.resolve({ data: options.transformResponse(raw) }),
    );
    const bodies: string[] = [];
    putMock.mockImplementation(
      (_path: string, body: unknown, options: { transformRequest?: (data: unknown) => string }) => {
        bodies.push(options.transformRequest?.(body) ?? JSON.stringify(body));
        return Promise.resolve({});
      },
    );
    const { getApiResource } = await import("./api-resource.service");
    const { mapResource, updateCatalogResource } = await import("./resource.service");
    const resource = mapResource(await getApiResource("api"));
    const save = (detail: typeof resource) =>
      updateCatalogResource(detail.id, {
        ...detail,
        enabled: detail.enabled ?? true,
        tags: detail.tags ?? [],
        indexConfig: { primaryKeyFields: ["id"] },
      });
    const saved = await save(resource);
    if (!saved) throw new Error("Expected the saved API resource");
    await save(saved);

    expect(bodies).toHaveLength(2);
    for (const body of bodies) {
      expect(body).toContain('"precision":9007199254740993');
      expect(body).toContain('"scale":-3');
      expect(body).toContain('"label":"9007199254740993"');
    }
    expect(saved.schema[1].attributes?.precision).toEqual(resource.schema[1].attributes?.precision);
  });

  it.each(["table", "index"])(
    "preserves the business name when renaming a field on a %s resource",
    async (category) => {
      putMock.mockResolvedValue({});
      getMock.mockResolvedValue({
        data: {
          entries: [
            {
              id: "res-1",
              catalog_id: "cat-1",
              category,
              name: "orders",
              update_time: 123,
              schema_definition: [
                {
                  name: "id",
                  original_name: "source_id",
                  display_name: "id",
                  type: "string",
                  filterable: false,
                },
                {
                  name: "other",
                  original_name: "source_other",
                  display_name: "reference",
                  type: "string",
                  filterable: false,
                },
              ],
            },
          ],
        },
      });
      const { getCatalogResource, updateCatalogResource } = await import("./resource.service");
      const resource = await getCatalogResource("res-1");

      await updateCatalogResource(resource.id, {
        catalogId: resource.catalogId,
        category: resource.category,
        description: resource.description,
        expectedUpdateTime: resource.expectedUpdateTime,
        name: resource.name,
        schema: resource.schema.map((field) =>
          field.name === "id" ? { ...field, name: "reference" } : field,
        ),
        sourceIdentifier: resource.sourceIdentifier,
        tags: [],
      });

      expect(putMock.mock.calls[0]?.[1]).toMatchObject({
        schema_definition: [
          { name: "reference", original_name: "source_id", display_name: "id" },
          { name: "other", original_name: "source_other", display_name: "reference" },
        ],
      });
    },
  );

  it("removes self-referencing feature properties while preserving cross-field references", async () => {
    putMock.mockResolvedValue({});
    getMock.mockResolvedValue({
      data: {
        catalog_id: "cat-1",
        category: "table",
        id: "res-1",
        name: "orders",
        schema_definition: [],
      },
    });
    const { updateCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    await updateCatalogResource("res-1", {
      tags: [],
      catalogId: "cat-1",
      category: "table",
      description: "",
      expectedUpdateTime: 123,
      indexConfig: {
        defaultKeywordIgnoreAbove: 512,
        incrementalFields: ["updated_at", "revision"],
        primaryKeyFields: ["tenant_id", "request_no"],
      },
      name: "orders",
      schema: [
        {
          description: "Request identifier generated by semantic understanding",
          displayName: "Request number",
          name: "request_no",
          type: "string",
          features: [
            {
              name: "fulltext",
              featureType: "fulltext",
              refProperty: "request_no",
              isNative: true,
            },
            {
              name: "linked_keyword",
              featureType: "keyword",
              refProperty: "external_keyword",
            },
          ],
        },
      ],
      sourceIdentifier: "orders",
    });

    expect(putMock).toHaveBeenCalledWith(
      "/vega-backend/v1/resources/res-1",
      {
        id: "res-1",
        description: "",
        expected_update_time: 123,
        name: "orders",
        tags: [],
        schema_definition: [
          expect.objectContaining({
            description: "Request identifier generated by semantic understanding",
            display_name: "Request number",
            features: [
              expect.not.objectContaining({ ref_property: "request_no" }),
              expect.objectContaining({ ref_property: "external_keyword" }),
            ],
          }),
        ],
        index_config: {
          default_keyword_ignore_above: 512,
          default_embedding_model: undefined,
          default_fulltext_analyzer: undefined,
          incremental_fields: ["updated_at", "revision"],
          primary_key_fields: ["tenant_id", "request_no"],
        },
      },
      { skipErrorToast: undefined },
    );
  });

  it.each([undefined, true, false])(
    "passes skipErrorToast=%s to resource updates",
    async (skipErrorToast) => {
      const { updateCatalogResource } =
        await import("@/modules/data-catalog/services/resource.service");
      const conflict = new Error("Update rejected");
      putMock.mockRejectedValue(conflict);
      await expect(
        updateCatalogResource(
          "dataset-1",
          {
            tags: [],
            catalogId: "catalog-1",
            category: "dataset",
            description: "",
            expectedUpdateTime: 123,
            name: "documents",
            schema: [],
            sourceIdentifier: "documents",
          },
          skipErrorToast === undefined ? undefined : { skipErrorToast },
        ),
      ).rejects.toBe(conflict);
      expect(putMock).toHaveBeenCalledWith(
        "/vega-backend/v1/resources/dataset-1",
        expect.anything(),
        { skipErrorToast },
      );
      expect(getMock).not.toHaveBeenCalled();
    },
  );

  it.each([undefined, "", "source_title", "document.title"])(
    "sends the Dataset property name as original_name when the stored value is %j",
    async (originalName) => {
      putMock.mockResolvedValue({});
      getMock.mockResolvedValue({
        data: {
          entries: [
            {
              id: "dataset-1",
              catalog_id: "cat-1",
              category: "dataset",
              name: "documents",
              update_time: 123,
              schema_definition: [
                {
                  name: "document.title",
                  original_name: originalName,
                  original_type: "text",
                  type: "string",
                  filterable: false,
                },
              ],
            },
          ],
        },
      });
      const { getCatalogResource, updateCatalogResource } = await import("./resource.service");
      const resource = await getCatalogResource("dataset-1");

      await updateCatalogResource(resource.id, {
        catalogId: resource.catalogId,
        category: resource.category,
        description: resource.description,
        expectedUpdateTime: resource.expectedUpdateTime,
        name: resource.name,
        schema: resource.schema,
        sourceIdentifier: resource.sourceIdentifier,
        tags: [],
      });

      expect(putMock.mock.calls[0]?.[1]).toMatchObject({
        schema_definition: [
          {
            name: "document.title",
            original_name: "document.title",
            original_type: "text",
            filterable: false,
          },
        ],
      });
    },
  );

  it("omits unsupported dataset build keys from the request", async () => {
    putMock.mockResolvedValue({});
    getMock.mockResolvedValue({
      data: {
        catalog_id: "cat-1",
        category: "dataset",
        id: "res-1",
        name: "documents",
        schema_definition: [],
      },
    });
    const { updateCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    await updateCatalogResource("res-1", {
      tags: [],
      catalogId: "cat-1",
      category: "dataset",
      description: "",
      expectedUpdateTime: 123,
      indexConfig: {
        defaultKeywordIgnoreAbove: 512,
      },
      name: "documents",
      schema: [],
      sourceIdentifier: "documents",
    });

    const request = putMock.mock.calls[0]?.[1] as { index_config?: Record<string, unknown> };
    expect(request.index_config).not.toHaveProperty("primary_key_fields");
    expect(request.index_config).not.toHaveProperty("incremental_fields");
  });
});

describe("resource.service · mock update boundaries", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each(["res-orders-with-customer-sql", "res-query-source-left-join"])(
    "preserves a published mock index for metadata edits and marks it stale after editing %s",
    async (id) => {
      const {
        getCatalogResource,
        previewCatalogResource,
        updateCatalogResource,
        updateCompositeView,
        updateQueryView,
      } = await import("./resource.service");
      const { createBuildTask, retryBuildTask } = await import("./build-task.service");
      const current = await getCatalogResource(id);
      if (!current) throw new Error("Expected a mock view");
      await updateCatalogResource(id, {
        ...current,
        tags: current.tags ?? [],
        indexConfig: { primaryKeyFields: [current.schema[0].name] },
      });
      const task = await createBuildTask({ resourceId: id, mode: "batch", executeType: "full" });
      const published = await getCatalogResource(id);
      if (!published) throw new Error("Expected a published mock view");

      const save = async (current: typeof published, changeDefinition: boolean) => {
        const input = {
          ...current,
          description: "Edited description",
          enabled: current.enabled ?? true,
          tags: current.tags ?? [],
          schema: current.schema.map((field) => ({
            ...field,
            filterable: field.filterable === true,
          })),
        };
        const definition = current.logicalViewDefinition;
        if (definition?.composite) {
          await updateCompositeView(id, {
            ...input,
            definition: changeDefinition
              ? {
                  ...definition.composite,
                  filter_condition: { field: "record_id", operation: ">", value: 3 },
                }
              : definition.composite,
          });
        } else if (definition && "query" in definition && typeof definition.query === "string") {
          await updateQueryView(id, {
            ...input,
            queryFormat: "sql",
            query: changeDefinition ? definition.query + " WHERE o.order_id > 0" : definition.query,
          });
        } else {
          throw new Error("Expected a SQL view definition");
        }
        const next = await getCatalogResource(id);
        if (!next) throw new Error("Expected the saved mock view");
        return next;
      };

      const edited = await save(published, false);
      expect(edited.localIndexStatus).toBe("available");
      await expect(previewCatalogResource(id, { offset: 0, limit: 10 })).resolves.toMatchObject({
        querySource: "local_index",
      });

      const changed = await save(edited, true);
      expect(changed.localIndexStatus).toBe("stale");
      expect(changed.localIndexName).toBe(published.localIndexName);
      await expect(previewCatalogResource(id, { offset: 0, limit: 10 })).resolves.toMatchObject({
        querySource: "source",
      });

      task.status = "failed";
      await expect(retryBuildTask(task.id)).resolves.toMatchObject({ status: "completed" });
      expect((await getCatalogResource(id))?.localIndexStatus).toBe("available");
    },
  );

  it("keeps a published API index for metadata edits and falls back after its primary key changes", async () => {
    vi.stubEnv("VITE_MOCK_EDITION", "professional");
    const { getCatalogResource, updateCatalogResource } = await import("./resource.service");
    const { queryApiResource } = await import("./api-resource.service");
    const { createBuildTask } = await import("./build-task.service");
    const id = "res-api-orders-list";
    const current = await getCatalogResource(id);
    if (!current) throw new Error("Expected mock API resource");
    const configured = await updateCatalogResource(id, {
      ...current,
      tags: current.tags ?? [],
      indexConfig: { primaryKeyFields: ["order_id"] },
    });
    await createBuildTask({ resourceId: id, mode: "batch", executeType: "full" });
    const published = await getCatalogResource(id);
    if (!published) throw new Error("Expected published mock API resource");
    expect(published.localIndexStatus).toBe("available");
    expect(published.expectedUpdateTime).toBeGreaterThan(configured.expectedUpdateTime);

    const renamed = await updateCatalogResource(id, {
      ...published,
      tags: published.tags ?? [],
      description: "Updated description",
    });
    expect(renamed.localIndexStatus).toBe("available");

    const updated = await updateCatalogResource(id, {
      ...renamed,
      tags: renamed.tags ?? [],
      indexConfig: { primaryKeyFields: ["order_no"] },
    });
    expect(updated.localIndexStatus).toBe("stale");
    expect(updated.localIndexName).toBe(published.localIndexName);
    await expect(queryApiResource(id, {})).resolves.toMatchObject({ query_source: "source" });
  });

  it("saves table metadata and preserves the source and schema in mock mode", async () => {
    const { getCatalogResource, updateCatalogResource } = await import("./resource.service");
    const current = await getCatalogResource("res-orders");
    const updated = await updateCatalogResource(current.id, {
      catalogId: current.catalogId,
      category: current.category,
      enabled: current.enabled,
      expectedUpdateTime: current.expectedUpdateTime,
      sourceIdentifier: current.sourceIdentifier,
      name: "Order facts",
      description: "Sales orders",
      tags: ["sales"],
    });

    expect(updated).toMatchObject({
      name: "Order facts",
      description: "Sales orders",
      tags: ["sales"],
      schema: current.schema,
      sourceIdentifier: current.sourceIdentifier,
      columnCount: current.columnCount,
    });
  });

  it("exposes canonical Vega operations on mock resources", async () => {
    const { getCatalogResource } = await import("@/modules/data-catalog/services/resource.service");

    const resource = await getCatalogResource("res-orders");

    expect(resource?.operations).toEqual(["view_detail", "query_data", "delete"]);
  });

  it("grants delete on newly created index resources in mock mode", async () => {
    const { createCatalogResource, deleteCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const created = await createCatalogResource({
      catalogId: "cat-001",
      category: "index",
      description: "",
      name: "mock-index-delete-permission",
      schema: [],
      sourceIdentifier: "mock-index-delete-permission",
    });

    try {
      expect(created.operations).toContain("delete");
    } finally {
      await deleteCatalogResource(created.id);
    }
  });

  it("rejects deleting a resource with a running build task without changing mock data", async () => {
    const { deleteCatalogResource, getCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const { mockBuildTasks } = await import("@/modules/data-catalog/services/mock-db");
    const taskIds = mockBuildTasks
      .filter((task) => task.resourceId === "res-orders")
      .map((task) => task.id);

    await expect(deleteCatalogResource("res-orders")).rejects.toMatchObject({
      response: {
        status: 409,
        data: { error_code: "VegaBackend.BuildTask.HasRunningExecution" },
      },
    });
    expect(await getCatalogResource("res-orders")).not.toBeNull();
    expect(
      mockBuildTasks.filter((task) => task.resourceId === "res-orders").map((task) => task.id),
    ).toEqual(taskIds);
  });

  it("keeps an active mock resource when missing-state deletion is required", async () => {
    const { deleteCatalogResource, getCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    await expect(
      deleteCatalogResource("res-customers", { onlyIfStale: true }),
    ).rejects.toMatchObject({
      response: {
        status: 409,
        data: { error_code: "VegaBackend.Resource.DeleteConflict" },
      },
    });
    expect(await getCatalogResource("res-customers")).not.toBeNull();
  });

  it("returns an HTTP-shaped 404 for a missing resource", async () => {
    const { updateCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");

    await expect(
      updateCatalogResource("missing-resource", {
        tags: [],
        catalogId: "cat-001",
        category: "table",
        description: "",
        expectedUpdateTime: 1,
        name: "missing",
        schema: [],
        sourceIdentifier: "missing",
      }),
    ).rejects.toMatchObject({
      response: {
        data: { error_code: "VegaBackend.Resource.NotFound" },
        status: 404,
        statusText: "Not Found",
      },
    });
  });

  it("rejects a stale resource version without changing the resource", async () => {
    const { getCatalogResource, updateCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const current = await getCatalogResource("res-orders");
    expect(current).not.toBeNull();
    if (!current) {
      return;
    }

    await expect(
      updateCatalogResource(current.id, {
        ...current,
        tags: current.tags ?? [],
        expectedUpdateTime: 0,
      }),
    ).rejects.toMatchObject({
      response: {
        data: { error_code: "VegaBackend.InvalidParameter.RequestBody" },
        status: 400,
      },
    });

    await expect(
      updateCatalogResource(current.id, {
        ...current,
        tags: current.tags ?? [],
        description: "stale update",
        expectedUpdateTime: current.expectedUpdateTime - 1,
      }),
    ).rejects.toMatchObject({ response: { status: 409 } });
    await expect(getCatalogResource(current.id)).resolves.toMatchObject({
      description: current.description,
      expectedUpdateTime: current.expectedUpdateTime,
    });
  });

  it("checks catalog and category while ignoring source identifier", async () => {
    const { getCatalogResource, updateCatalogResource } =
      await import("@/modules/data-catalog/services/resource.service");
    const current = await getCatalogResource("res-orders");
    expect(current).not.toBeNull();
    if (!current) {
      return;
    }

    await expect(
      updateCatalogResource(current.id, {
        ...current,
        tags: current.tags ?? [],
        catalogId: "another-catalog",
      }),
    ).rejects.toMatchObject({ response: { status: 400 } });
    await expect(
      updateCatalogResource(current.id, {
        ...current,
        tags: current.tags ?? [],
        category: "dataset",
      }),
    ).rejects.toMatchObject({ response: { status: 400 } });

    const updated = await updateCatalogResource(current.id, {
      ...current,
      tags: current.tags ?? [],
      description: "updated description",
      sourceIdentifier: "ignored.source",
    });
    expect(updated).toMatchObject({
      description: "updated description",
      sourceIdentifier: current.sourceIdentifier,
    });
  });
});

describe("resource.service · mock SQL LIKE", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    vi.useFakeTimers();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each(["like", "not_like"])(
    "uses full SQL LIKE matching for fixed and dynamic %s on both query channels",
    async (operation) => {
      const { previewCatalogResource } = await import("./resource.service");
      const { mockResources, mockQuerySourceRows } = await import("./mock-db");
      const source = mockResources.find((resource) => resource.id === "res-query-source-table")!;
      const view = mockResources.find(
        (resource) => resource.id === "res-query-source-switch-view",
      )!;
      const contents = [
        "abc",
        "xabcx",
        "a😀b",
        "a\nb",
        "a%_b",
        "a[.]b",
        "",
        "x\\y",
        "aqb",
        "abc\n",
        null,
      ];
      mockQuerySourceRows.splice(
        0,
        mockQuerySourceRows.length,
        ...contents.map((content, index) => ({ id: index + 1, content })),
      );
      source.rowCount = contents.length;
      const patterns: [string, number[]][] = [
        ["abc", [1]],
        ["%abc%", [1, 2, 10]],
        ["a_b", [3, 4, 9]],
        ["a\\%\\_b", [5]],
        ["a[.]b", [6]],
        ["%", [1, 2, 3, 4, 5, 6, 7, 8, 9, 10]],
        ["x\\\\y", [8]],
        ["a\\qb", [9]],
      ];
      for (const ignoreLocalIndex of [true, false]) {
        for (const fixed of [true, false]) {
          for (const [value, matchedIds] of patterns) {
            const condition = { field: "content", operation, value };
            view.logicalViewDefinition!.filterCondition = fixed ? condition : undefined;
            const pending = previewCatalogResource(view.id, {
              ignoreLocalIndex,
              ...(fixed ? {} : { filterCondition: condition }),
              limit: 20,
              offset: 0,
            });
            await vi.runAllTimersAsync();
            const result = await pending;
            const expectedIds =
              operation === "like"
                ? matchedIds
                : contents.flatMap((content, index) =>
                    content !== null && !matchedIds.includes(index + 1) ? [index + 1] : [],
                  );
            expect(
              result.rows.map((row) => row.record_id),
              `${value} fixed=${fixed}`,
            ).toEqual(expectedIds);
            expect(result.total).toBe(expectedIds.length);
          }
        }
      }
    },
  );

  it.each(["like", "not_like"])(
    "rejects invalid fixed and dynamic %s escapes even when there are no rows",
    async (operation) => {
      const { previewCatalogResource } = await import("./resource.service");
      const { mockResources } = await import("./mock-db");
      const source = mockResources.find((resource) => resource.id === "res-query-source-table")!;
      const view = mockResources.find(
        (resource) => resource.id === "res-query-source-switch-view",
      )!;
      source.rowCount = 0;
      for (const fixed of [true, false]) {
        const condition = { field: "content", operation, value: "abc\\" };
        view.logicalViewDefinition!.filterCondition = fixed ? condition : undefined;
        await expect(
          previewCatalogResource(view.id, {
            ...(fixed ? {} : { filterCondition: condition }),
            limit: 10,
            offset: 0,
          }),
        ).rejects.toMatchObject({ response: { status: 400 } });
      }
    },
  );

  it.each([
    "like",
    "not_like",
    "regex",
    "prefix",
    "not_prefix",
    "match",
    "match_phrase",
    "multi_match",
  ])("rejects an empty %s before querying fixed or dynamic mock filters", async (operation) => {
    const { previewCatalogResource } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const source = mockResources.find((resource) => resource.id === "res-query-source-table")!;
    const view = mockResources.find((resource) => resource.id === "res-query-source-switch-view")!;
    source.rowCount = 0;
    const condition = {
      operation: "and",
      sub_conditions: [{ field: "content", operation, value: "" }],
    };
    for (const ignoreLocalIndex of [true, false]) {
      for (const fixed of [true, false]) {
        view.logicalViewDefinition!.filterCondition = fixed ? condition : undefined;
        const result = previewCatalogResource(view.id, {
          ignoreLocalIndex,
          ...(fixed ? {} : { filterCondition: condition }),
          limit: 10,
          offset: 0,
        }).catch((error: unknown) => error);
        await vi.runAllTimersAsync();
        expect(await result).toMatchObject({
          response: {
            status: 400,
            data: {
              error_code: fixed
                ? "VegaBackend.LogicalView.DefinitionInvalid"
                : "VegaBackend.Query.InvalidParameter",
            },
          },
        });
      }
      const physicalResult = previewCatalogResource(source.id, {
        ignoreLocalIndex,
        filterCondition: condition,
        limit: 10,
        offset: 0,
      }).catch((error: unknown) => error);
      await vi.runAllTimersAsync();
      expect(await physicalResult).toMatchObject({
        response: {
          status: 400,
          data: { error_code: "VegaBackend.Resource.InvalidParameter" },
        },
      });
    }
  });

  it("reports an invalid saved search before an invalid additional filter", async () => {
    const { previewCatalogResource } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const view = mockResources.find((resource) => resource.id === "res-query-source-switch-view")!;
    view.logicalViewDefinition!.filterCondition = {
      operation: "and",
      sub_conditions: [{ field: "content", operation: "like", value: "" }],
    };
    const result = previewCatalogResource(view.id, {
      filterCondition: { field: "content", operation: "regex", value: "" },
      limit: 10,
      offset: 0,
    }).catch((error: unknown) => error);
    await vi.runAllTimersAsync();
    expect(await result).toMatchObject({
      response: {
        status: 400,
        data: { error_code: "VegaBackend.LogicalView.DefinitionInvalid" },
      },
    });
  });

  it.each([
    "like",
    "not_like",
    "regex",
    "prefix",
    "not_prefix",
    "match",
    "match_phrase",
    "multi_match",
  ])("rejects an empty saved %s before creating or updating a mock view", async (operation) => {
    const { createDerivedView, updateDerivedView } = await import("./resource.service");
    const { mockResources, subscribeMockDb } = await import("./mock-db");
    const view = mockResources.find((resource) => resource.id === "res-query-source-switch-view")!;
    const sourceResourceId = view.logicalViewDefinition?.sourceResourceId;
    if (!sourceResourceId) throw new Error("Expected a derived view source.");
    const before = structuredClone(mockResources);
    const changed = vi.fn();
    const unsubscribe = subscribeMockDb(changed);
    const input = {
      catalogId: view.catalogId,
      name: view.name,
      description: view.description,
      enabled: true,
      sourceResourceId,
      schema: view.schema,
      tags: view.tags ?? [],
      filterCondition: {
        operation: "or",
        sub_conditions: [{ field: "content", operation, value: "" }],
      },
    };
    try {
      for (const update of [false, true]) {
        const pending = update
          ? updateDerivedView(view.id, { ...input, expectedUpdateTime: view.expectedUpdateTime })
          : createDerivedView(input);
        const result = pending.catch((error: unknown) => error);
        await vi.runAllTimersAsync();
        expect(await result).toMatchObject({
          response: {
            status: 400,
            data: { error_code: "VegaBackend.LogicalView.InvalidParameter.LogicDefinition" },
          },
        });
        expect(mockResources).toEqual(before);
        expect(changed).not.toHaveBeenCalled();
      }
    } finally {
      unsubscribe();
    }
  });
});

describe("resource.service · mock filterability", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "true");
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllEnvs();
  });

  it.each(
    ["resource", "view"].flatMap((action) =>
      [undefined, null, "false", 0].map((filterable) => ({ action, filterable })),
    ),
  )(
    "rejects mock $action updates with filterable=$filterable without writing or emitting",
    async ({ action, filterable }) => {
      const service = await import("./resource.service");
      const { mockResources, subscribeMockDb } = await import("./mock-db");
      const current = mockResources.find((resource) =>
        action === "resource" ? resource.category === "table" : resource.logicalType === "derived",
      )!;
      const before = structuredClone(mockResources);
      const changed = vi.fn();
      const unsubscribe = subscribeMockDb(changed);
      const input = {
        ...current,
        enabled: current.enabled !== false,
        sourceResourceId: current.logicalViewDefinition?.sourceResourceId ?? "",
        tags: current.tags ?? [],
        schema: [
          { name: "valid", type: "string", filterable: true },
          { name: "invalid", type: "string", filterable: filterable as unknown as boolean },
        ],
      };
      try {
        const pending =
          action === "resource"
            ? service.updateCatalogResource(current.id, input)
            : service.updateDerivedView(current.id, input);
        await Promise.all([
          expect(pending).rejects.toMatchObject({
            response: {
              status: 400,
              data: { error_code: "VegaBackend.InvalidParameter.RequestBody" },
            },
          }),
          vi.runAllTimersAsync(),
        ]);
        expect(mockResources).toEqual(before);
        expect(changed).not.toHaveBeenCalled();
      } finally {
        unsubscribe();
      }
    },
  );

  it.each(["resource", "view"])("preserves explicit false in mock %s updates", async (action) => {
    const service = await import("./resource.service");
    const { mockResources, subscribeMockDb } = await import("./mock-db");
    const current = mockResources.find((resource) =>
      action === "resource" ? resource.category === "table" : resource.logicalType === "derived",
    )!;
    const changed = vi.fn();
    const unsubscribe = subscribeMockDb(changed);
    const input = {
      ...current,
      enabled: current.enabled !== false,
      sourceResourceId: current.logicalViewDefinition?.sourceResourceId ?? "",
      tags: current.tags ?? [],
      schema: current.schema.map((field) => ({ ...field, filterable: false })),
    };
    try {
      const pending =
        action === "resource"
          ? service.updateCatalogResource(current.id, input)
          : service.updateDerivedView(current.id, input);
      await vi.runAllTimersAsync();
      const updated = await pending;
      expect(updated?.id).toBe(current.id);
      expect(mockResources.find((resource) => resource.id === current.id)?.schema).toEqual(
        input.schema,
      );
      expect(changed).toHaveBeenCalledOnce();
    } finally {
      unsubscribe();
    }
  });

  it("completes create defaults while preserving explicit flags and the input schema", async () => {
    const { createCatalogResource } = await import("./resource.service");
    const schema = [
      { name: "id", type: "integer" },
      { name: "wide", type: "large_integer" },
      { name: "body", type: "text" },
      { name: "embedding", type: "vector" },
      { name: "hidden", type: "string", filterable: false },
      { name: "bytes", type: "binary" },
      { name: "payload", type: "json" },
      { name: "unknown", type: "future_type" },
      { name: "explicit", type: "string", filterable: true },
    ];
    const original = structuredClone(schema);
    const pending = createCatalogResource({
      catalogId: "cat-001",
      category: "dataset",
      description: "",
      name: "mock-filterability",
      schema,
      sourceIdentifier: "mock-filterability",
    });
    await vi.runAllTimersAsync();
    const created = await pending;

    expect(created.schema.map((field) => field.filterable)).toEqual([
      true,
      true,
      true,
      true,
      false,
      false,
      false,
      false,
      true,
    ]);
    expect(schema).toEqual(original);
  });

  it("defaults mock Dataset IP fields to disabled and preserves false on save", async () => {
    const { createCatalogResource, updateCatalogResource } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const schema = [
      { name: "address", type: "ip" },
      { name: "disabled_address", type: "ip", filterable: false },
    ];
    const before = structuredClone(schema);
    const creating = createCatalogResource({
      catalogId: "cat-001",
      category: "dataset",
      description: "",
      name: "mock-ip-filterability",
      schema,
      sourceIdentifier: "mock-ip-filterability",
    });
    await vi.runAllTimersAsync();
    const created = await creating;
    expect(created.schema.map((field) => field.filterable)).toEqual([false, false]);
    expect(schema).toEqual(before);

    const saving = updateCatalogResource(created.id, {
      ...created,
      tags: created.tags ?? [],
      description: "Updated description",
      schema: created.schema,
    });
    await vi.runAllTimersAsync();
    const saved = await saving;
    expect(saved?.schema.map((field) => field.filterable)).toEqual([false, false]);
    expect(mockResources.find((resource) => resource.id === created.id)?.schema).toEqual(
      created.schema,
    );
  });

  it.each(["create resource", "update resource", "create view", "update view"])(
    "rejects unsupported enabled fields during %s without mutating mock state",
    async (action) => {
      const service = await import("./resource.service");
      const { mockResources, subscribeMockDb } = await import("./mock-db");
      const before = structuredClone(mockResources);
      const changed = vi.fn();
      const unsubscribe = subscribeMockDb(changed);
      const schema = [{ name: "bytes", type: "binary", filterable: true }];
      const current = mockResources.find((resource) => resource.category === "table")!;
      const view = mockResources.find((resource) => resource.logicalType === "derived")!;
      const viewInput = {
        catalogId: current.catalogId,
        description: "",
        enabled: true,
        name: "invalid-view",
        schema,
        sourceResourceId: current.id,
        tags: [],
      };
      try {
        const pending =
          action === "create resource"
            ? service.createCatalogResource({ ...current, schema })
            : action === "update resource"
              ? service.updateCatalogResource(current.id, {
                  ...current,
                  schema,
                  tags: current.tags ?? [],
                })
              : action === "create view"
                ? service.createDerivedView(viewInput)
                : service.updateDerivedView(view.id, {
                    ...viewInput,
                    expectedUpdateTime: view.expectedUpdateTime,
                  });
        await Promise.all([expect(pending).rejects.toThrow(/bytes/), vi.runAllTimersAsync()]);
        expect(mockResources).toEqual(before);
        expect(changed).not.toHaveBeenCalled();
      } finally {
        unsubscribe();
      }
    },
  );

  it("completes the automatically generated mock schema", async () => {
    const { createCatalogResource } = await import("./resource.service");
    const pending = createCatalogResource({
      catalogId: "cat-001",
      category: "table",
      description: "",
      name: "mock-default-schema",
      schema: [],
      sourceIdentifier: "mock-default-schema",
    });
    await vi.runAllTimersAsync();
    const created = await pending;

    expect(created.schema).toEqual([
      { name: "id", type: "integer", filterable: true },
      { name: "name", type: "string", filterable: true },
      { name: "updated_at", type: "datetime", filterable: true },
    ]);
  });

  it.each([
    { sourceFlag: false, requestedFlag: undefined, nativeName: "DATABASE_ID", expected: false },
    { sourceFlag: true, requestedFlag: undefined, nativeName: "DATABASE_ID", expected: true },
    { sourceFlag: false, requestedFlag: undefined, nativeName: undefined, expected: false },
    { sourceFlag: true, requestedFlag: undefined, nativeName: undefined, expected: true },
    { sourceFlag: false, requestedFlag: true, nativeName: "DATABASE_ID", expected: true },
    { sourceFlag: true, requestedFlag: false, nativeName: "DATABASE_ID", expected: false },
    { sourceFlag: undefined, requestedFlag: undefined, nativeName: "DATABASE_ID", expected: true },
  ])(
    "inherits mock view source=$sourceFlag request=$requestedFlag native=$nativeName as $expected",
    async ({ sourceFlag, requestedFlag, nativeName, expected }) => {
      const { createDerivedView } = await import("./resource.service");
      const { mockResources } = await import("./mock-db");
      const source = mockResources.find((resource) => resource.id === "res-query-source-table")!;
      const sourceSchema = [
        { name: "source_id", originalName: nativeName, type: "string", filterable: sourceFlag },
      ];
      source.schema = sourceSchema;
      const schema = [
        {
          name: "public_id",
          originalName: nativeName ?? "source_id",
          type: "string",
          ...(requestedFlag === undefined ? {} : { filterable: requestedFlag }),
        },
      ];
      const beforeInput = structuredClone(schema);
      const beforeSource = structuredClone(sourceSchema);
      const pending = createDerivedView({
        catalogId: source.catalogId,
        description: "",
        enabled: true,
        name: "source-filterability-view",
        schema,
        sourceResourceId: source.id,
        tags: [],
      });
      await vi.runAllTimersAsync();
      const { id } = await pending;
      const created = mockResources.find((resource) => resource.id === id);

      expect(created?.schema).toMatchObject([
        { name: "public_id", originalName: nativeName ?? "source_id", filterable: expected },
      ]);
      expect(schema).toEqual(beforeInput);
      expect(source.schema).toEqual(beforeSource);
    },
  );

  it.each(["binary", "future_type"])(
    "rejects inherited unsupported %s filtering without writing a mock view",
    async (type) => {
      const { createDerivedView } = await import("./resource.service");
      const { mockResources, subscribeMockDb } = await import("./mock-db");
      const source = mockResources.find((resource) => resource.id === "res-query-source-table")!;
      source.schema = [
        { name: "source_field", originalName: "NATIVE_FIELD", type, filterable: true },
      ];
      const before = structuredClone(mockResources);
      const changed = vi.fn();
      const unsubscribe = subscribeMockDb(changed);
      try {
        const pending = createDerivedView({
          catalogId: source.catalogId,
          description: "",
          enabled: true,
          name: "invalid-inherited-filterability",
          schema: [{ name: "public_field", originalName: "NATIVE_FIELD", type }],
          sourceResourceId: source.id,
          tags: [],
        });
        await Promise.all([
          expect(pending).rejects.toThrow(/public_field/),
          vi.runAllTimersAsync(),
        ]);
        expect(mockResources).toEqual(before);
        expect(changed).not.toHaveBeenCalled();
      } finally {
        unsubscribe();
      }
    },
  );

  it("completes derived view defaults without reopening an explicitly disabled field", async () => {
    const { createDerivedView } = await import("./resource.service");
    const { mockResources } = await import("./mock-db");
    const pending = createDerivedView({
      catalogId: "cat-001",
      description: "",
      enabled: false,
      name: "mock-filterability-view",
      schema: [
        { name: "record_id", originalName: "id", type: "integer" },
        { name: "content", originalName: "content", type: "text", filterable: false },
      ],
      sourceResourceId: "res-query-source-table",
      tags: [],
    });
    await vi.runAllTimersAsync();
    const { id } = await pending;
    const created = mockResources.find((resource) => resource.id === id);

    expect(created?.enabled).toBe(true);
    expect(created?.schema).toMatchObject([
      { name: "record_id", filterable: true },
      { name: "content", filterable: false },
    ]);
  });
});

describe("resource.service · field filterability", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    putMock.mockReset();
    postMock.mockReset();
    putMock.mockResolvedValue({ data: {} });
  });
  afterEach(() => vi.unstubAllEnvs());

  it("creates an enabled Dataset with the full field path for both names", async () => {
    postMock.mockResolvedValue({ data: {} });
    const { createCatalogResource } = await import("./resource.service");

    await createCatalogResource({
      catalogId: "catalog-1",
      category: "dataset",
      description: "",
      name: "documents",
      schema: [{ name: "document.title", type: "string" }],
      sourceIdentifier: "documents",
    });

    expect(postMock).toHaveBeenCalledWith(
      "/vega-backend/v1/resources",
      expect.objectContaining({
        enabled: true,
        schema_definition: [
          expect.objectContaining({ name: "document.title", original_name: "document.title" }),
        ],
      }),
    );
  });

  it.each([undefined, false, true])(
    "preserves real IP filterable=%s without inferring defaults",
    async (filterable) => {
      getMock.mockResolvedValue({
        data: {
          entries: [
            {
              id: "resource-1",
              category: "table",
              schema_definition: [
                {
                  name: "address",
                  type: "ip",
                  ...(filterable === undefined ? {} : { filterable }),
                },
              ],
            },
          ],
        },
      });
      const { getCatalogResource } = await import("./resource.service");
      const resource = await getCatalogResource("resource-1");
      expect(resource.schema[0]?.filterable).toBe(filterable);
      expect(postMock).not.toHaveBeenCalled();
      expect(putMock).not.toHaveBeenCalled();
    },
  );

  it.each(["create resource", "update resource", "create view", "update view"])(
    "rejects unsupported enabled fields before real requests during %s",
    async (action) => {
      const service = await import("./resource.service");
      const input = {
        catalogId: "catalog-1",
        category: "table" as const,
        description: "",
        enabled: true,
        expectedUpdateTime: 42,
        name: "invalid",
        schema: [{ name: "bytes", type: "binary", filterable: true }],
        sourceIdentifier: "invalid",
        sourceResourceId: "source-1",
        tags: [],
      };
      const pending =
        action === "create resource"
          ? service.createCatalogResource(input)
          : action === "update resource"
            ? service.updateCatalogResource("resource-1", input)
            : action === "create view"
              ? service.createDerivedView(input)
              : service.updateDerivedView("view-1", input);
      await expect(pending).rejects.toThrow(/bytes/);
      expect(postMock).not.toHaveBeenCalled();
      expect(putMock).not.toHaveBeenCalled();
      expect(getMock).not.toHaveBeenCalled();
    },
  );

  it("does not infer missing flags in real backend responses", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            id: "resource-1",
            category: "table",
            schema_definition: [
              { name: "id", type: "integer" },
              { name: "bytes", type: "binary" },
            ],
          },
        ],
      },
    });
    const { getCatalogResource } = await import("./resource.service");
    const resource = await getCatalogResource("resource-1");

    expect(resource?.schema.map((field) => field.filterable)).toEqual([undefined, undefined]);
  });

  it.each([true, false])(
    "preserves filterable=%s through reads and unrelated full updates",
    async (filterable) => {
      getMock.mockResolvedValue({
        data: {
          entries: [
            {
              id: "resource-1",
              catalog_id: "catalog-1",
              name: "orders",
              category: "table",
              source_identifier: "orders",
              update_time: 123,
              schema_definition: [{ name: "id", type: "integer", original_name: "ID", filterable }],
            },
          ],
        },
      });
      const { getCatalogResource, updateCatalogResource } = await import("./resource.service");
      const resource = await getCatalogResource("resource-1");
      expect(resource.schema[0]?.filterable).toBe(filterable);
      await updateCatalogResource(resource.id, {
        tags: [],
        catalogId: resource.catalogId,
        category: resource.category,
        description: "Changed description",
        expectedUpdateTime: resource.expectedUpdateTime,
        name: resource.name,
        schema: resource.schema,
        sourceIdentifier: resource.sourceIdentifier,
      });
      expect(putMock.mock.calls[0]?.[1]).toMatchObject({
        schema_definition: [{ name: "id", filterable }],
      });
    },
  );

  it("submits a changed switch rather than its original raw metadata", async () => {
    const { updateCatalogResource } = await import("./resource.service");
    getMock.mockResolvedValue({ data: { entries: [{ id: "resource-1" }] } });
    await updateCatalogResource("resource-1", {
      tags: [],
      catalogId: "catalog-1",
      category: "table",
      description: "",
      expectedUpdateTime: 123,
      name: "orders",
      sourceIdentifier: "orders",
      schema: [
        {
          name: "id",
          type: "integer",
          filterable: false,
          raw: { name: "id", type: "integer", filterable: true },
        },
      ],
    });
    expect(putMock.mock.calls[0]?.[1]).toMatchObject({
      schema_definition: [{ name: "id", filterable: false }],
    });
  });

  it.each(["raw.path", ""])(
    "serializes a public field rename without replacing the stored source binding %j",
    async (original) => {
      const { updateCatalogResource } = await import("./resource.service");
      getMock.mockResolvedValue({ data: { entries: [{ id: "resource-1" }] } });
      await updateCatalogResource("resource-1", {
        tags: [],
        catalogId: "catalog-1",
        category: "index",
        description: "",
        expectedUpdateTime: 123,
        name: "orders",
        sourceIdentifier: "orders",
        schema: [
          {
            name: "public_id",
            type: "integer",
            filterable: false,
            raw: { name: "old_id", original_name: original, type: "integer", filterable: true },
          },
        ],
      });
      expect(putMock.mock.calls[0]?.[1]).toMatchObject({
        schema_definition: [{ name: "public_id", original_name: original, filterable: false }],
      });
    },
  );

  it("preserves false in derived view schemas", async () => {
    const { updateDerivedView } = await import("./resource.service");
    getMock.mockResolvedValue({ data: { entries: [{ id: "view-1", category: "logical_view" }] } });
    await updateDerivedView("view-1", {
      catalogId: "catalog-1",
      description: "",
      enabled: true,
      expectedUpdateTime: 123,
      name: "view",
      sourceResourceId: "source-1",
      tags: [],
      schema: [{ name: "public_id", originalName: "id", type: "integer", filterable: false }],
    });
    expect(putMock.mock.calls[0]?.[1]).toMatchObject({
      schema_definition: [{ name: "public_id", original_name: "id", filterable: false }],
    });
  });
});
