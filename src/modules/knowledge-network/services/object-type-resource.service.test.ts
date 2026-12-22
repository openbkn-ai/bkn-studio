/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.hoisted(() => vi.fn());
const postMock = vi.hoisted(() => vi.fn());

vi.mock("@/framework/request/http", () => ({
  http: { get: getMock, post: postMock },
}));

describe("object-type-resource.service", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    postMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("loads saved mapping fields through the object type and rejects a changed binding", async () => {
    getMock
      .mockResolvedValueOnce({
        data: {
          resource_id: "r-1",
          schema_definition: [{ name: "order_id", display_name: "Order ID", type: "string" }],
        },
      })
      .mockResolvedValueOnce({
        data: { resource_id: "r-2", schema_definition: [] },
      });
    const { listBoundObjectTypeResourceFields } =
      await import("@/modules/knowledge-network/services/object-type-resource.service");

    expect(await listBoundObjectTypeResourceFields("kn-1", "orders", "r-1")).toEqual([
      { displayName: "Order ID", name: "order_id", type: "string" },
    ]);
    expect(getMock).toHaveBeenCalledWith(
      "/bkn-backend/v1/knowledge-networks/kn-1/object-types/orders/mapping-schema",
      { skipErrorToast: true },
    );
    await expect(listBoundObjectTypeResourceFields("kn-1", "orders", "r-1")).rejects.toThrow(
      "The object's bound resource has changed",
    );
  });

  it("uses Vega paging for the object-type resource preview", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            id: "r-1",
            name: "orders",
            operations: ["query_data"],
            schema_definition: [{ name: "id" }],
          },
        ],
      },
    });
    postMock.mockResolvedValue({ data: { entries: [{ id: 1 }], total_count: 1 } });
    const { getObjectTypeResourcePreview } =
      await import("@/modules/knowledge-network/services/object-type-resource.service");
    const { transformPrecisionSafeJSONResponse } =
      await import("@/framework/request/precision-safe-json");

    const result = await getObjectTypeResourcePreview("kn-1", "r-1");

    expect(postMock).toHaveBeenCalledWith(
      "/vega-backend/v1/resources/r-1/data",
      {
        need_total: true,
        paging: { limit: 20, mode: "single", offset: 0 },
      },
      {
        headers: { "X-HTTP-Method-Override": "GET" },
        skipErrorToast: true,
        transformResponse: transformPrecisionSafeJSONResponse,
      },
    );
    expect(result?.rowTotalCount).toBe(1);
  });

  it("retains API category and effect in the resource list and never previews write APIs", async () => {
    const entry = {
      id: "write-api",
      catalog_id: "http",
      name: "Update order",
      category: "api",
      api_effect_type: "write",
      operations: ["query_data"],
    };
    getMock.mockResolvedValue({ data: { entries: [entry], total_count: 1 } });
    const { queryObjectTypeResources, getObjectTypeResourcePreview } =
      await import("@/modules/knowledge-network/services/object-type-resource.service");
    const result = await queryObjectTypeResources("kn-1", {
      dataSourceId: "http",
      category: "api",
    });
    expect(result.items[0]).toMatchObject({ category: "api", apiEffectType: "write" });
    expect(await getObjectTypeResourcePreview("kn-1", entry.id)).toMatchObject({
      queryDenied: true,
      rows: [],
    });
    expect(postMock).not.toHaveBeenCalled();
  });

  it("does not request preview rows when resource operations omit query_data", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            id: "r-1",
            name: "orders",
            operations: ["view_detail"],
            schema_definition: [{ name: "id" }],
          },
        ],
      },
    });
    const { getObjectTypeResourcePreview } =
      await import("@/modules/knowledge-network/services/object-type-resource.service");

    const result = await getObjectTypeResourcePreview("kn-1", "r-1");

    expect(result).toMatchObject({ name: "orders", queryDenied: true, rows: [] });
    expect(postMock).not.toHaveBeenCalled();
  });

  it("keeps backend authorization as the fallback when resource operations are unavailable", async () => {
    getMock.mockResolvedValue({
      data: {
        entries: [{ id: "r-1", name: "orders", schema_definition: [{ name: "id" }] }],
      },
    });
    postMock.mockResolvedValue({ data: { entries: [{ id: 1 }], total_count: 1 } });
    const { getObjectTypeResourcePreview } =
      await import("@/modules/knowledge-network/services/object-type-resource.service");

    const result = await getObjectTypeResourcePreview("kn-1", "r-1");

    expect(result).toMatchObject({ name: "orders", rows: [{ id: 1 }] });
    expect(postMock).toHaveBeenCalledOnce();
  });

  it("preserves resource search name casing for backend requests", async () => {
    getMock.mockResolvedValue({ data: { entries: [], total_count: 0 } });
    const { queryObjectTypeResources } =
      await import("@/modules/knowledge-network/services/object-type-resource.service");

    await queryObjectTypeResources("kn-1", {
      category: "table",
      dataSourceId: "catalog-1",
      name: "  Supply_DEMO  ",
      page: 2,
      pageSize: 20,
    });

    expect(getMock).toHaveBeenCalledWith("/vega-backend/v1/resources", {
      params: {
        catalog_id: "catalog-1",
        category: "table",
        limit: 20,
        name: "Supply_DEMO",
        offset: 20,
        sort: "update_time",
      },
    });
  });
});

describe("API resource preview paging", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });
  it.each([
    { rule: undefined, limit: undefined },
    { rule: null, limit: undefined },
    { rule: { mode: "offset", default_limit: 5, max_limit: 5 }, limit: 5 },
    { rule: { mode: "page", page_base: 1, default_limit: 10, max_limit: 100 }, limit: 20 },
  ])("uses the API paging contract: $rule", async ({ rule, limit }) => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    postMock.mockReset();
    getMock.mockResolvedValue({
      data: {
        entries: [
          {
            id: "api-1",
            name: "supplier",
            category: "api",
            api_effect_type: "read",
            operations: ["query_data"],
            api_definition: { paging_rule: rule },
            schema_definition: [{ name: "id" }],
          },
        ],
      },
    });
    postMock.mockImplementation((_url: string, body: { paging?: { limit: number } }) => {
      // Vega rejects client paging when an API has no paging rule or exceeds its limit.
      if (
        (rule == null && body.paging !== undefined) ||
        (limit !== undefined && body.paging?.limit !== limit)
      ) {
        return Promise.reject(new Error("VegaBackend.Query.InvalidParameter"));
      }
      return Promise.resolve({
        data: { entries: Array.from({ length: 25 }, (_, id) => ({ id })), total_count: 500 },
      });
    });
    const { getObjectTypeResourcePreview } =
      await import("@/modules/knowledge-network/services/object-type-resource.service");
    const result = await getObjectTypeResourcePreview("kn-1", "api-1");
    expect(postMock).toHaveBeenCalledOnce();
    expect(postMock.mock.calls[0][1]).toEqual({
      need_total: true,
      ...(limit ? { paging: { limit, mode: "single", offset: 0 } } : {}),
    });
    expect(result?.rows).toHaveLength(limit ?? 20);
    expect(result?.rowTotalCount).toBe(500);
  });
});
