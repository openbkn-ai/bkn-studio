/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const getMock = vi.hoisted(() => vi.fn());
const postMock = vi.hoisted(() => vi.fn());
const putMock = vi.hoisted(() => vi.fn());

vi.mock("@/framework/request/http", () => ({
  http: { get: getMock, post: postMock, put: putMock },
}));

describe("relation-type.service · listKnowledgeNetworkRelationTypePage", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("requests one server page with relation and endpoint filters", async () => {
    getMock.mockResolvedValueOnce({
      data: {
        entries: [
          {
            id: "relation-101",
            name: "Ordered by",
            operations: ["view_detail"],
            source_object_type: { id: "order", name: "Order" },
            target_object_type: { id: "customer", name: "Customer" },
          },
        ],
        total_count: 137,
      },
    });
    const { listKnowledgeNetworkRelationTypePage } =
      await import("@/modules/knowledge-network/services/relation-type.service");

    const result = await listKnowledgeNetworkRelationTypePage("kn-1", {
      direction: "asc",
      limit: 10,
      namePattern: "  Order  ",
      offset: 100,
      sort: "name",
      sourceObjectTypeId: "order",
      targetObjectTypeId: "customer",
    });

    expect(getMock).toHaveBeenCalledTimes(1);
    expect(getMock).toHaveBeenCalledWith("/bkn-backend/v1/knowledge-networks/kn-1/relation-types", {
      params: {
        direction: "asc",
        limit: 10,
        name_pattern: "Order",
        offset: 100,
        sort: "name",
        source_object_type_id: "order",
        target_object_type_id: "customer",
      },
    });
    expect(result).toMatchObject({
      entries: [
        {
          id: "relation-101",
          name: "Ordered by",
          operations: ["view_detail"],
          sourceObjectTypeId: "order",
          sourceObjectTypeName: "Order",
          targetObjectTypeId: "customer",
          targetObjectTypeName: "Customer",
        },
      ],
      totalCount: 137,
    });
  });
});

describe("relation-type.service · saving", () => {
  const mapped = [{ sourcePropertyName: "customer_id", targetPropertyName: "id" }];
  const blank = [{ sourcePropertyName: "", targetPropertyName: "" }];
  const saved = { data: { entries: [{ id: "rt-1", name: "Ordered by" }] } };

  function input(propertyMappings: typeof mapped) {
    return {
      color: "#1677ff",
      description: "",
      mappingMode: "direct" as const,
      mappingRules: {
        backingDataSourceId: "",
        propertyMappings,
        resourceMappings: [],
        sourceObjectTypeId: "order",
        targetObjectTypeId: "customer",
      },
      name: "Ordered by",
      sourceObjectTypeId: "order",
      tags: [],
      targetObjectTypeId: "customer",
    };
  }

  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset().mockResolvedValue(saved);
    postMock.mockReset().mockResolvedValue(saved);
    putMock.mockReset().mockResolvedValue(saved);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it.each([
    ["leaves strict mode only without a mapping", blank, { strict_mode: false }],
    ["keeps strict mode with a mapping", mapped, undefined],
  ])("%s", async (_name, propertyMappings, params) => {
    const { createKnowledgeNetworkRelationType, updateKnowledgeNetworkRelationType } =
      await import("@/modules/knowledge-network/services/relation-type.service");

    await createKnowledgeNetworkRelationType("kn-1", input(propertyMappings));
    await updateKnowledgeNetworkRelationType("kn-1", "rt-1", input(propertyMappings));

    const config = { params, skipErrorToast: true };
    const path = "/bkn-backend/v1/knowledge-networks/kn-1/relation-types";
    expect(postMock).toHaveBeenCalledWith(path, expect.any(Object), config);
    expect(putMock).toHaveBeenCalledWith(`${path}/rt-1`, expect.any(Object), config);
  });
});
