/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { objectValue } from "@/shared/api-definition/model";
import {
  parsePrecisionPreservingJSON,
  transformPrecisionSafeJSONRequest,
} from "@/framework/request/precision-safe-json";
import { createApiResourceInput, validateApiResourceInput } from "../lib/api-resource";

const { get, post, put } = vi.hoisted(() => ({ get: vi.fn(), post: vi.fn(), put: vi.fn() }));
vi.mock("@/framework/request/http", () => ({ http: { get, post, put } }));

const listId = "res-api-orders-list";
const detailId = "res-api-order-detail";
async function services() {
  return { ...(await import("./api-resource.service")), ...(await import("./resource.service")) };
}

describe("API Resource demo mocks", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.clearAllMocks();
    vi.stubEnv("VITE_USE_MOCK", "true");
    vi.stubEnv("VITE_MOCK_EDITION", "professional");
    vi.stubEnv("VITE_MOCK_USER", "admin");
  });
  afterEach(() => {
    expect(get).not.toHaveBeenCalled();
    expect(post).not.toHaveBeenCalled();
    expect(put).not.toHaveBeenCalled();
    vi.unstubAllEnvs();
  });

  it("seeds two compatible resources visible in api_demo and loads full valid definitions without network requests", async () => {
    const api = await services();
    const page = await api.listCatalogResourcePage({ catalogId: "cat-api-demo", category: "api" });
    expect(page.total).toBe(2);
    expect(page.items.map((item) => item.name).sort()).toEqual(["order_detail", "orders_list"]);
    for (const item of page.items) {
      const resource = await api.getApiResource(item.id);
      expect(item.sourceIdentifier).toBe(item.id);
      expect(resource.source_identifier).toBe(resource.id);
      expect(resource.catalog_id).toBe("cat-api-demo");
      expect(resource.operations).toContain("query_data");
      expect(resource.operations).toContain("modify");
      expect(validateApiResourceInput(resource, undefined, resource)).toBeUndefined();
      expect(resource.schema_definition.length).toBeGreaterThan(0);
    }
    expect(await api.getApiResourceConnector("http")).toEqual({
      category: "api",
      available: true,
      enabled: true,
    });
  });

  it("returns one mapped page with exact IDs, optional totals and legal empty results", async () => {
    const api = await services();
    const first = await api.queryApiResource(listId, {});
    expect(first.entries).toHaveLength(2);
    expect(first.entries[0]).toMatchObject({
      order_id: "9007199254740993",
      order_no: "SO-2026-001",
      amount: "1280.50",
    });
    expect(first).not.toHaveProperty("total_count");
    expect(first.paging).toEqual({ next_cursor: null, expires_at_sec: null });
    const last = await api.queryApiResource(listId, {
      paging: { mode: "single", offset: 2, limit: 1 },
      need_total: true,
    });
    expect(last.entries[0].order_no).toBe("SO-2026-003");
    expect(last.total_count).toBe(3);
    expect(last.paging).toEqual({ next_cursor: null, expires_at_sec: null });
    expect(
      (await api.queryApiResource(listId, { paging: { mode: "single", offset: 3, limit: 1 } }))
        .entries,
    ).toEqual([]);
  });

  it("previews an unsaved draft without changing stored resources", async () => {
    const api = await services();
    const input = createApiResourceInput("cat-api-demo");
    input.api_definition.request = { method: "GET", path: "orders" };
    const result = await api.previewApiResource(input);
    expect(result.api_preview).toMatchObject({ status_code: 200, state: "ready" });
    expect(result.api_definition?.response.statuses["200"].result_rows).toBe("data.items");
    expect(result.entries[0]).toMatchObject({ order_id: "9007199254740993" });
    expect(result.schema_definition.length).toBeGreaterThan(0);
    expect(input.schema_definition).toEqual([]);
    expect(
      (await api.listCatalogResourcePage({ catalogId: "cat-api-demo", category: "api" })).total,
    ).toBe(2);
  });

  it("drops an incompatible keyword when previewing and saving a changed API field type", async () => {
    const api = await services();
    const original = await api.getApiResource(listId);
    await api.saveApiResource(
      {
        ...original,
        schema_definition: original.schema_definition.map((field) =>
          field.name === "amount"
            ? {
                ...field,
                type: "string",
                features: [
                  { name: "keyword", feature_type: "keyword", config: { ignore_above: 256 } },
                ],
              }
            : field,
        ),
      },
      original,
    );
    const previous = await api.getApiResource(listId);
    const draft = {
      ...previous,
      schema_definition: previous.schema_definition.map((field) =>
        field.name === "amount" ? { ...field, type: "decimal" } : field,
      ),
    };
    const preview = await api.previewApiResource(draft, previous);
    await api.saveApiResource(draft, previous);
    const saved = await api.getApiResource(listId);

    expect(preview.schema_definition.find(({ name }) => name === "amount")?.features).toEqual([]);
    expect(saved.schema_definition.find(({ name }) => name === "amount")?.features).toEqual([]);
  });

  it("rejects a full build of an API with a single-object response before creating a task", async () => {
    const api = await services();
    const { createBuildTask, listBuildTaskPage } = await import("./build-task.service");
    const resource = await api.getCatalogResource(detailId);
    if (!resource) throw new Error("Expected the mock API resource");
    await api.updateCatalogResource(detailId, {
      ...resource,
      tags: resource.tags ?? [],
      indexConfig: { primaryKeyFields: ["order_id"] },
    });

    await expect(
      createBuildTask({ resourceId: detailId, mode: "batch", executeType: "full" }),
    ).rejects.toMatchObject({
      response: { status: 400, data: { error_code: "VegaBackend.Resource.InvalidParameter" } },
    });
    expect((await listBuildTaskPage({ resourceId: detailId })).items).toEqual([]);
    await expect(api.queryApiResource(detailId, {})).resolves.toMatchObject({
      query_source: "source",
    });
  });

  it("records a failed first full build when the API returns duplicate primary keys", async () => {
    const api = await services();
    const { createBuildTask } = await import("./build-task.service");
    const resource = await api.getCatalogResource(listId);
    if (!resource) throw new Error("Expected the mock API resource");
    const configured = await api.updateCatalogResource(listId, {
      ...resource,
      tags: resource.tags ?? [],
      indexConfig: { primaryKeyFields: ["status"] },
    });

    const task = await createBuildTask({ resourceId: listId, mode: "batch", executeType: "full" });
    expect(task).toMatchObject({ status: "failed", syncedCount: 0 });
    expect(task.error).toMatch(/duplicate primary key/i);
    expect(await api.getCatalogResource(listId)).toMatchObject({
      localIndexStatus: "unavailable",
      expectedUpdateTime: configured.expectedUpdateTime,
    });
    await expect(api.queryApiResource(listId, {})).resolves.toMatchObject({
      query_source: "source",
    });
  });

  it("keeps published API rows after a failed rebuild and replaces them after a successful retry", async () => {
    const api = await services();
    const { createBuildTask, retryBuildTask } = await import("./build-task.service");
    const { mockApiOrderRows } = await import("./api-resource-mock-data");
    const resource = await api.getCatalogResource(listId);
    if (!resource) throw new Error("Expected the mock API resource");
    await api.updateCatalogResource(listId, {
      ...resource,
      tags: resource.tags ?? [],
      // The repeated status is valid when the complete composite key is unique.
      indexConfig: { primaryKeyFields: ["status", "order_id"] },
    });
    const input = { resourceId: listId, mode: "batch", executeType: "full" } as const;
    await expect(createBuildTask(input)).resolves.toMatchObject({
      status: "completed",
      totalCount: 3,
    });
    const before = await api.getCatalogResource(listId);
    const publishedRows = await api.queryApiResource(listId, { need_total: true });
    expect(publishedRows).toMatchObject({ query_source: "local_index", total_count: 3 });

    const row = mockApiOrderRows.at(-1)!;
    const originalId = row.order_id;
    try {
      row.order_id = mockApiOrderRows[0].order_id;
      const failed = await createBuildTask(input);
      expect(failed.status).toBe("failed");
      expect(failed.error).toMatch(/duplicate primary key/i);
      expect(await api.getCatalogResource(listId)).toEqual(before);
      expect(await api.queryApiResource(listId, { need_total: true })).toEqual(publishedRows);
      const source = await api.queryApiResource(listId, {
        ignore_local_index: true,
        paging: { mode: "single", offset: 2, limit: 1 },
      });
      expect(source.entries[0]?.order_id).toBe(row.order_id);

      row.order_id = "9007199254740999";
      await expect(retryBuildTask(failed.id)).resolves.toMatchObject({
        status: "completed",
        totalCount: 3,
      });
      const published = await api.queryApiResource(listId, { need_total: true });
      expect(published.entries.at(-1)?.order_id).toBe(row.order_id);
    } finally {
      row.order_id = originalId;
    }
  });

  it("rejects unsupported full-text filters on a published mock index", async () => {
    const api = await services();
    const { createBuildTask } = await import("./build-task.service");
    const resource = await api.getCatalogResource(listId);
    if (!resource) throw new Error("Expected the mock API resource");
    await api.updateCatalogResource(listId, {
      ...resource,
      tags: resource.tags ?? [],
      indexConfig: { primaryKeyFields: ["order_id"] },
    });
    await createBuildTask({ resourceId: listId, mode: "batch", executeType: "full" });
    const baseline = await api.queryApiResource(listId, { need_total: true });
    expect(baseline).toMatchObject({ query_source: "local_index", total_count: 3 });

    await expect(
      api.queryApiResource(listId, {
        filter_condition: {
          operation: "and",
          sub_conditions: [
            {
              field: "customer_name",
              operation: "match",
              value: baseline.entries[0].customer_name,
            },
          ],
        },
      }),
    ).rejects.toMatchObject({
      response: { status: 400, data: { error_code: "VegaBackend.Query.UnsupportedOperation" } },
    });
  });

  it("rejects nonzero paging on an unpaged resource and accepts explicit zeros", async () => {
    const api = await services();
    for (const paging of [{ limit: 1 }, { offset: 1 }]) {
      await expect(
        api.queryApiResource(detailId, { paging: { mode: "single", ...paging } }),
      ).rejects.toMatchObject({ response: { status: 400 } });
    }
    expect(
      (await api.queryApiResource(detailId, { paging: { mode: "single", offset: 0, limit: 0 } }))
        .entries,
    ).toEqual((await api.queryApiResource(detailId, {})).entries);
  });

  it.each(["offset", "page"])(
    "uses the default limit for zero and omitted limits in %s mode",
    async (mode) => {
      const api = await services();
      if (mode === "page") {
        const previous = await api.getApiResource(listId);
        await api.saveApiResource(
          {
            ...previous,
            api_definition: {
              ...previous.api_definition,
              paging_rule: { mode, default_limit: 2, max_limit: 100, page_base: 1 },
            },
          },
          previous,
        );
      }
      const query = (limit?: number) =>
        api.queryApiResource(listId, {
          paging: { mode: "single", offset: 2, ...(limit === undefined ? {} : { limit }) },
        });
      const implicit = await query();
      expect(implicit.entries).toHaveLength(1);
      expect(await query(0)).toEqual(implicit);
    },
  );

  it("shows a read-only POST detail with variables and nested Body, and does not alias returned row data", async () => {
    const api = await services();
    const detail = await api.getApiResource(detailId);
    expect(detail.api_definition.request).toMatchObject({
      method: "POST",
      path: "orders/detail",
      body: {
        properties: { order_no: { value: "{{ order_number }}" }, context: { type: "object" } },
      },
    });
    const result = await api.queryApiResource(detailId, {});
    expect(result.entries).toHaveLength(1);
    expect(result.entries[0].items).toEqual([
      { sku: "SKU-DEMO-001", quantity: 2, unit_price: "640.25" },
    ]);
    expect(result).not.toHaveProperty("total_count");
    expect(result.paging).toEqual({ next_cursor: null, expires_at_sec: null });
    (result.entries[0].items as Record<string, unknown>[])[0].sku = "changed";
    expect((await api.queryApiResource(detailId, {})).entries[0].items).toEqual([
      { sku: "SKU-DEMO-001", quantity: 2, unit_price: "640.25" },
    ]);
  });

  it("only returns requested totals when the saved API supports them for all successful statuses", async () => {
    const api = await services();
    await expect(api.queryApiResource(detailId, { need_total: true })).rejects.toMatchObject({
      response: { status: 400 },
    });

    const saved = await api.getApiResource(listId);
    const response = objectValue(saved.api_definition.response);
    const statuses = objectValue(response.statuses);
    await api.saveApiResource(
      {
        ...saved,
        api_definition: {
          ...saved.api_definition,
          response: {
            ...response,
            statuses: {
              ...statuses,
              "206": { ...objectValue(statuses["200"]), result_total: undefined },
            },
          },
          success_rule: {
            ...objectValue(saved.api_definition.success_rule),
            http_status: [200, 206],
          },
        },
      },
      saved,
    );
    await expect(api.queryApiResource(listId, { need_total: true })).rejects.toMatchObject({
      response: { status: 400 },
    });
    expect((await api.queryApiResource(listId, {})).entries).toHaveLength(2);
  });

  it("keeps metadata, saved versions and directory summaries consistent and rejects stale edits", async () => {
    const api = await services();
    const previous = await api.getApiResource(listId);
    const input = { ...previous, name: "renamed_orders", source_identifier: "manual-source" };
    await api.saveApiResource(input, previous);
    const current = await api.getApiResource(listId);
    expect(current.name).toBe("renamed_orders");
    expect(current.source_identifier).toBe(previous.source_identifier);
    expect(current.update_time).toBeGreaterThan(previous.update_time);
    const page = await api.listCatalogResourcePage({
      catalogId: "cat-api-demo",
      keyword: "renamed_orders",
    });
    expect(page.items).toHaveLength(1);
    expect(page.items[0].expectedUpdateTime).toBe(current.update_time);
    await expect(api.saveApiResource(previous, previous)).rejects.toMatchObject({
      response: { status: 409 },
    });
    expect((await api.getApiResource(listId)).name).toBe("renamed_orders");
  });

  it("creates a demo copy and applies saved field mappings while preserving exact schema metadata", async () => {
    const api = await services();
    const source = await api.getApiResource(listId);
    const input = {
      ...source,
      name: "orders_copy",
      schema_definition: source.schema_definition.map((field) => ({
        ...field,
        ...(field.name === "amount"
          ? {
              attributes: {
                ...field.attributes,
                exact_hint: parsePrecisionPreservingJSON("1234567890.123456789"),
              },
            }
          : {}),
      })),
    };
    const id = await api.saveApiResource(input);
    expect(id).not.toBe(listId);
    const saved = await api.getApiResource(id);
    expect(saved.source_identifier).toBe(id);
    expect(saved.operations).toContain("modify");
    expect(transformPrecisionSafeJSONRequest(saved)).toContain('"exact_hint":1234567890.123456789');
    const total = source.schema_definition.find((field) => field.name === "amount")!;
    expect((await api.queryApiResource(id, {})).entries[0][total.original_name]).toBe("1280.50");
    expect((await api.listCatalogResourcePage({ catalogId: "cat-api-demo" })).total).toBe(3);
    saved.name = "not persisted";
    expect((await api.getApiResource(id)).name).toBe("orders_copy");
  });

  it("round-trips structured ordinary Resource variables without losing numeric precision", async () => {
    const api = await services();
    const previous = await api.getApiResource(listId);
    const precise = parsePrecisionPreservingJSON("9007199254740993.00001");
    await api.saveApiResource(
      {
        ...previous,
        api_definition: {
          ...previous.api_definition,
          variables: {
            ...objectValue(previous.api_definition.variables),
            payload: { value: { items: [null, false, precise], templateText: "{{ ignored }}" } },
          },
        },
      },
      previous,
    );
    const latest = await api.getApiResource(listId);
    expect(transformPrecisionSafeJSONRequest(latest.api_definition.variables)).toContain(
      '"payload":{"value":{"items":[null,false,9007199254740993.00001],"templateText":"{{ ignored }}"}}',
    );
  });

  it("preserves protected credentials when saving only metadata or output fields", async () => {
    const api = await services();
    const previous = await api.getApiResource(detailId);
    await api.saveApiResource(
      {
        ...previous,
        api_definition: {
          ...previous.api_definition,
          variables: {
            ...objectValue(previous.api_definition.variables),
            secret: { value: "demo-only-private-value", sensitive: true },
          },
        },
      },
      previous,
    );
    const redacted = await api.getApiResource(detailId);
    expect(objectValue(redacted.api_definition.variables).secret).toEqual({ sensitive: true });
    expect(transformPrecisionSafeJSONRequest(redacted)).not.toContain("demo-only-private-value");
    await api.saveApiResource({ ...redacted, description: "metadata edit" }, redacted);
    const latest = await api.getApiResource(detailId);
    expect(objectValue(latest.api_definition.variables).secret).toEqual({ sensitive: true });
    const { mockApiDefinitions } = await import("./mock-db");
    expect(objectValue(mockApiDefinitions.get(detailId)!.api_definition.variables).secret).toEqual({
      value: "demo-only-private-value",
      sensitive: true,
    });
    const schema = latest.schema_definition.map((field) => ({
      ...field,
      display_name: "Updated field",
    }));
    await api.saveApiResource({ ...latest, schema_definition: schema }, latest);
    expect((await api.getApiResource(detailId)).schema_definition).toMatchObject(schema);
    expect(objectValue(mockApiDefinitions.get(detailId)!.api_definition.variables).secret).toEqual({
      value: "demo-only-private-value",
      sensitive: true,
    });
  });

  it("allows display changes without query permission and validates mappings while disabled", async () => {
    const api = await services();
    const { mockResources } = await import("./mock-db");
    await api.setCatalogResourceEnabled(detailId, false);
    mockResources.find((entry) => entry.id === detailId)!.operations = ["view_detail", "modify"];
    const restricted = await api.getApiResource(detailId);
    const schema = restricted.schema_definition.map((field) => ({
      ...field,
      display_name: "Label",
    }));
    await api.saveApiResource({ ...restricted, schema_definition: schema }, restricted);
    const resource = await api.getApiResource(detailId);
    const mapped = resource.schema_definition.map((field, index) =>
      index === 0 ? { ...field, name: "new_id" } : field,
    );
    await expect(
      api.saveApiResource({ ...resource, schema_definition: mapped }, resource),
    ).rejects.toMatchObject({ response: { status: 403 } });
    mockResources.find((entry) => entry.id === detailId)!.operations = [
      "view_detail",
      "modify",
      "query_data",
    ];
    const granted = await api.getApiResource(detailId);
    await expect(
      api.saveApiResource({ ...granted, schema_definition: mapped }, granted),
    ).rejects.toMatchObject({ response: { status: 400 } });
    expect(await api.getApiResource(detailId)).toMatchObject({
      enabled: false,
      schema_definition: granted.schema_definition,
    });
  });

  it("shares enable/disable and deletion state with ordinary Resource actions", async () => {
    const api = await services();
    await api.setCatalogResourceEnabled(listId, false);
    expect((await api.getApiResource(listId)).enabled).toBe(false);
    await expect(api.queryApiResource(listId, {})).rejects.toMatchObject({
      response: { status: 403 },
    });
    await api.setCatalogResourceEnabled(listId, true);
    expect((await api.queryApiResource(listId, {})).entries).toHaveLength(2);
    await api.deleteCatalogResource(listId);
    const { mockApiDefinitions } = await import("./mock-db");
    expect(mockApiDefinitions.has(listId)).toBe(false);
    expect((await api.listCatalogResourcePage({ catalogId: "cat-api-demo" })).total).toBe(1);
    await expect(api.getApiResource(listId)).rejects.toMatchObject({ response: { status: 404 } });
  });

  it("uses effective resource grants for existing resources independently of catalog management", async () => {
    const api = await services();
    const { updateMockCatalog } = await import("@/shared/catalog/catalog-mock");
    const { mockResources } = await import("./mock-db");
    updateMockCatalog("cat-api-demo", { operations: ["view_detail"] });
    const summary = mockResources.find((resource) => resource.id === listId)!;
    summary.operations = ["view_detail", "modify", "query_data"];

    const resource = await api.getApiResource(listId);
    await expect(api.saveApiResource({ ...resource, name: "orders_copy" })).rejects.toMatchObject({
      response: { status: 403 },
    });
    await api.saveApiResource({ ...resource, description: "Edited metadata" }, resource);
    expect((await api.getApiResource(listId)).description).toBe("Edited metadata");
    expect((await api.queryApiResource(listId, {})).entries).toHaveLength(2);
    await api.setCatalogResourceEnabled(listId, false);
    await expect(api.deleteCatalogResource(listId)).rejects.toMatchObject({
      response: { status: 403 },
    });

    const current = mockResources.find((resource) => resource.id === listId)!;
    current.operations = ["view_detail", "delete"];
    const deletable = await api.getApiResource(listId);
    expect(deletable.enabled).toBe(false);
    await expect(api.saveApiResource(deletable, deletable)).rejects.toMatchObject({
      response: { status: 403 },
    });
    await expect(api.setCatalogResourceEnabled(listId, true)).rejects.toMatchObject({
      response: { status: 403 },
    });
    await api.deleteCatalogResource(listId);
    await expect(api.getApiResource(listId)).rejects.toMatchObject({ response: { status: 404 } });
  });

  it("respects mock edition, viewer permissions, disabled Catalogs and cancellation", async () => {
    const api = await services();
    const resource = await api.getApiResource(listId);
    vi.stubEnv("VITE_MOCK_EDITION", "community");
    expect((await api.getApiResourceConnector("http")).available).toBe(false);
    await expect(api.queryApiResource(listId, {})).rejects.toMatchObject({
      response: { status: 403 },
    });
    vi.stubEnv("VITE_MOCK_EDITION", "professional");
    vi.stubEnv("VITE_MOCK_USER", "viewer");
    expect((await api.getApiResource(listId)).operations).toEqual(["view_detail"]);
    await expect(api.queryApiResource(listId, {})).rejects.toMatchObject({
      response: { status: 403 },
    });
    await expect(api.saveApiResource(resource, resource)).rejects.toMatchObject({
      response: { status: 403 },
    });
    vi.stubEnv("VITE_MOCK_USER", "admin");
    const { updateMockCatalog } = await import("@/shared/catalog/catalog-mock");
    updateMockCatalog("cat-api-demo", { enabled: false, status: "disabled" });
    await expect(api.queryApiResource(listId, {})).rejects.toMatchObject({
      response: { status: 403 },
    });
    const controller = new AbortController();
    controller.abort();
    await expect(api.getApiResource(listId, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
    await expect(api.queryApiResource(listId, {}, controller.signal)).rejects.toMatchObject({
      name: "AbortError",
    });
  });

  it.each([
    { id: listId, needTotal: true },
    { id: detailId, needTotal: false },
  ])(
    "accepts exact order ID filters for $id, including empty results",
    async ({ id, needTotal }) => {
      const api = await services();
      const query = (value: string) =>
        api.queryApiResource(id, {
          filter_condition: {
            operation: "and",
            sub_conditions: [{ field: "order_id", operation: "==", value_from: "const", value }],
          },
          ...(needTotal ? { need_total: true } : {}),
        });
      const empty = await query("1");
      expect(empty.entries).toEqual([]);
      const matched = await query("9007199254740993");
      expect(matched).toMatchObject({
        entries: [expect.objectContaining({ order_id: "9007199254740993" })],
      });
      if (needTotal) {
        expect(empty.total_count).toBe(0);
        expect(matched.total_count).toBe(1);
      } else {
        expect(empty).not.toHaveProperty("total_count");
        expect(matched).not.toHaveProperty("total_count");
      }
    },
  );

  it("applies the demonstration AND filters before paging and validates transient inputs before saving", async () => {
    const api = await services();
    const previous = await api.getApiResource(listId);
    const filter_condition = {
      operation: "and",
      sub_conditions: [
        { field: "order_no", operation: "==", value: "SO-2026-002", value_from: "const" },
        { field: "customer_name", operation: "==", value: "示例客户 B", value_from: "const" },
      ],
    };
    const validation = { filter_condition, paging: { mode: "single" as const, limit: 1 } };
    expect(await api.queryApiResource(listId, { ...validation, need_total: true })).toMatchObject({
      entries: [expect.objectContaining({ order_no: "SO-2026-002" })],
      total_count: 1,
    });
    expect(
      await api.queryApiResource(listId, {
        filter_condition: {
          ...filter_condition,
          sub_conditions: [
            filter_condition.sub_conditions[0],
            {
              ...filter_condition.sub_conditions[1],
              value: "示例客户 C",
            },
          ],
        },
      }),
    ).toMatchObject({ entries: [] });

    const candidate = {
      ...previous,
      api_definition: {
        ...previous.api_definition,
        variables: {
          ...objectValue(previous.api_definition.variables),
          example_label: { value: "edited" },
        },
      },
    };
    await expect(
      api.saveApiResource(candidate, previous, {
        ...validation,
        paging: { mode: "single", limit: 101 },
      }),
    ).rejects.toMatchObject({ response: { status: 400 } });
    expect((await api.getApiResource(listId)).update_time).toBe(previous.update_time);
    await api.saveApiResource(candidate, previous, validation);
    const saved = await api.getApiResource(listId);
    expect(saved).not.toHaveProperty("validation");
    expect(saved.api_definition).not.toHaveProperty("validation");
    expect((await api.queryApiResource(listId, {})).entries).toHaveLength(2);
  });

  it("uses the final system name to validate a provisional field in a mock save", async () => {
    const api = await services();
    const { mockApiOrderRows } = await import("./api-resource-mock-data");
    const row = mockApiOrderRows[0];
    row._score = "match";
    try {
      const previous = await api.getApiResource(listId);
      const request = objectValue(previous.api_definition.request);
      const candidate = {
        ...previous,
        api_definition: {
          ...previous.api_definition,
          request: {
            ...request,
            parameters: [{ name: "_score", value: "{{ __filter_values.field_score_2 }}" }],
          },
        },
        schema_definition: [
          {
            name: "field_score_2",
            original_name: "_score",
            display_name: "Score",
            type: "string",
            filterable: true,
          },
        ],
      };
      const filter_condition = { field: "field_score_2", operation: "==", value: "match" };

      await api.saveApiResource(candidate, previous, { filter_condition });
      const saved = await api.getApiResource(listId);
      expect(saved.schema_definition[0].name).toBe("field_score");
      expect(saved.api_definition.request).toMatchObject({
        parameters: [{ name: "_score", value: "{{ __filter_values.field_score }}" }],
      });
      await expect(
        api.queryApiResource(listId, {
          filter_condition: { ...filter_condition, field: "field_score" },
        }),
      ).resolves.toMatchObject({ entries: [{ field_score: "match" }] });
    } finally {
      delete row._score;
    }
  });

  it("rejects unsupported filters, paths and paging instead of returning a false success or calling upstream", async () => {
    const api = await services();
    await expect(
      api.queryApiResource(listId, { filter_condition: { operation: "and", sub_conditions: [] } }),
    ).rejects.toMatchObject({ response: { status: 400 } });
    await expect(
      api.queryApiResource(listId, { paging: { mode: "single", limit: 101 } }),
    ).rejects.toMatchObject({ response: { status: 400 } });
    await expect(
      api.queryApiResource(listId, { paging: { mode: "single", offset: -1 } }),
    ).rejects.toMatchObject({ response: { status: 400 } });
    const resource = await api.getApiResource(listId);
    await api.saveApiResource(
      {
        ...resource,
        api_definition: {
          ...resource.api_definition,
          request: { method: "GET", path: "unsupported" },
        },
      },
      resource,
    );
    await expect(api.queryApiResource(listId, {})).rejects.toMatchObject({
      response: { status: 400 },
    });
  });
});
