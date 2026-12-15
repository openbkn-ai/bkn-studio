/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  loadNetworkBrowseData,
  loadObjectTypeSampleRows,
} from "@/modules/knowledge-network/services/network-browse.service";

const mocks = vi.hoisted(() => ({
  getObjectTypeDefinitions: vi.fn(),
  listConceptGroups: vi.fn(),
  listObjectTypes: vi.fn(),
  listRelationTypes: vi.fn(),
  queryObjectTypeInstances: vi.fn(),
}));

vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  listKnowledgeNetworkObjectTypes: mocks.listObjectTypes,
  queryObjectTypeInstances: mocks.queryObjectTypeInstances,
}));
vi.mock("@/modules/knowledge-network/services/relation-type.service", () => ({
  listKnowledgeNetworkRelationTypes: mocks.listRelationTypes,
}));
vi.mock("@/modules/knowledge-network/services/concept-group.service", () => ({
  listKnowledgeNetworkConceptGroups: mocks.listConceptGroups,
}));
vi.mock("@/modules/knowledge-network/services/network-schema.service", () => ({
  getObjectTypeDefinitions: mocks.getObjectTypeDefinitions,
}));

beforeEach(() => {
  vi.clearAllMocks();
  mocks.listObjectTypes.mockResolvedValue([
    {
      id: "order",
      name: "Order",
      description: "",
      operations: ["view_detail"],
      dataSource: { id: "res_orders", name: "orders", type: "resource" },
    },
    { id: "note", name: "Note", description: "Free text", operations: ["*"] },
  ]);
  mocks.listRelationTypes.mockResolvedValue([
    { id: "places", name: "Places", sourceObjectTypeId: "customer", targetObjectTypeId: "order" },
    { id: "dangling", name: "Dangling", sourceObjectTypeId: "", targetObjectTypeId: "order" },
  ]);
  mocks.listConceptGroups.mockResolvedValue([
    { id: "sales", name: "Sales" },
    { id: "empty", name: "Empty" },
  ]);
  mocks.getObjectTypeDefinitions.mockResolvedValue([
    {
      id: "order",
      name: "Order",
      comment: "Customer orders",
      concept_groups: [{ id: "sales", name: "Sales" }],
      data_source: { id: "res_orders", name: "orders", type: "resource" },
      data_properties: [
        {
          name: "order_no",
          display_name: "Order No",
          type: "string",
          comment: "Business key",
          mapped_field: { name: "ORDER_NO" },
        },
      ],
    },
  ]);
});

describe("loadNetworkBrowseData", () => {
  it("reads the network from bkn-backend's lists and definitions", async () => {
    const data = await loadNetworkBrowseData("network-1");

    expect(mocks.listObjectTypes).toHaveBeenCalledWith("network-1", { skipErrorToast: true });
    expect(mocks.listRelationTypes).toHaveBeenCalledWith("network-1", { skipErrorToast: true });
    expect(mocks.listConceptGroups).toHaveBeenCalledWith("network-1", { skipErrorToast: true });
    expect(mocks.getObjectTypeDefinitions).toHaveBeenCalledWith("network-1", ["order", "note"]);
    expect(data).toEqual({
      object_types: [
        {
          id: "order",
          name: "Order",
          comment: "Customer orders",
          operations: ["view_detail"],
          data_source: { id: "res_orders", name: "orders", type: "resource" },
          data_properties: [
            { name: "order_no", display_name: "Order No", type: "string", comment: "Business key" },
          ],
        },
        // A type the definitions leave out still lists, from its list record.
        {
          id: "note",
          name: "Note",
          comment: "Free text",
          operations: ["*"],
          data_source: null,
          data_properties: [],
        },
      ],
      concept_groups: [
        { id: "sales", name: "Sales", object_type_ids: ["order"] },
        { id: "empty", name: "Empty", object_type_ids: [] },
      ],
      relation_types: [{ id: "places", name: "Places", sourceId: "customer", targetId: "order" }],
    });
  });

  it("stops waiting once the signal aborts", async () => {
    mocks.getObjectTypeDefinitions.mockReturnValue(new Promise(() => {}));
    const controller = new AbortController();
    const loading = loadNetworkBrowseData("network-1", controller.signal);
    await vi.waitFor(() => expect(mocks.getObjectTypeDefinitions).toHaveBeenCalled());
    controller.abort();

    await expect(loading).rejects.toMatchObject({ name: "AbortError" });
  });

  it("fails when a list read fails", async () => {
    mocks.listConceptGroups.mockRejectedValue(new Error("forbidden"));

    await expect(loadNetworkBrowseData("network-1")).rejects.toThrow("forbidden");
  });
});

describe("loadObjectTypeSampleRows", () => {
  it("reads the first rows through ontology-query without counting them", async () => {
    const signal = new AbortController().signal;
    mocks.queryObjectTypeInstances.mockResolvedValue({ rows: [{ order_no: "A-1" }] });

    await expect(loadObjectTypeSampleRows("network-1", "order", 5, signal)).resolves.toEqual([
      { order_no: "A-1" },
    ]);
    expect(mocks.queryObjectTypeInstances).toHaveBeenCalledWith("network-1", "order", {
      limit: 5,
      needTotal: false,
      signal,
    });
  });
});
