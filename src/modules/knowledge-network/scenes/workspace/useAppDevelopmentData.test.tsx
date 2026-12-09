/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { renderHook, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { useAppDevelopmentData } from "./useAppDevelopmentData";

const mocks = vi.hoisted(() => ({
  fetchKnDetailRest: vi.fn(),
  fetchObjectInstances: vi.fn(),
  fetchOAuthEndpoints: vi.fn(),
  fetchPlatformVersion: vi.fn(),
  getObjectTypeDefinitions: vi.fn(),
  listKnowledgeNetworkObjectTypes: vi.fn(),
  listKnowledgeNetworkRelationTypes: vi.fn(),
  listMcpTools: vi.fn(),
  queryObjectTypeInstances: vi.fn(),
  runtimeConfig: {
    auth: {
      tokenManager: { getAccessToken: () => "token", refreshAccessToken: () => Promise.resolve() },
    },
  },
}));

vi.mock("@/framework/context/use-runtime-config", () => ({
  useRuntimeConfig: () => mocks.runtimeConfig,
}));
vi.mock("@/framework/entitlement/use-entitlement", () => ({
  useCapability: () => "unavailable",
}));
vi.mock("@/framework/extension/registry", () => ({ extensionSlot: () => undefined }));
vi.mock("@/modules/knowledge-network/services/app-development.service", () => ({
  fetchOAuthEndpoints: mocks.fetchOAuthEndpoints,
  fetchPlatformVersion: mocks.fetchPlatformVersion,
}));
vi.mock("@/modules/knowledge-network/services/context-loader.service", () => ({
  fetchKnDetailRest: mocks.fetchKnDetailRest,
  fetchObjectInstances: mocks.fetchObjectInstances,
  listMcpTools: mocks.listMcpTools,
}));
vi.mock("@/modules/knowledge-network/services/network-schema.service", () => ({
  getObjectTypeDefinitions: mocks.getObjectTypeDefinitions,
}));
vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  listKnowledgeNetworkObjectTypes: mocks.listKnowledgeNetworkObjectTypes,
  queryObjectTypeInstances: mocks.queryObjectTypeInstances,
}));
vi.mock("@/modules/knowledge-network/services/relation-type.service", () => ({
  listKnowledgeNetworkRelationTypes: mocks.listKnowledgeNetworkRelationTypes,
}));

function objectType(id: string, options: { data?: boolean; indexed?: boolean } = {}) {
  return {
    dataSource:
      options.data === false ? undefined : { id: `view-${id}`, name: "", type: "data_view" },
    id,
    indexStatus: { state: options.indexed ? "available" : "unknown" },
    name: `${id} name`,
  };
}

beforeEach(() => {
  mocks.fetchPlatformVersion.mockResolvedValue("0.3.0");
  mocks.fetchOAuthEndpoints.mockResolvedValue(null);
  mocks.listMcpTools.mockResolvedValue([]);
  mocks.listKnowledgeNetworkObjectTypes.mockResolvedValue([
    objectType("no_data", { data: false }),
    objectType("order", { indexed: true }),
    objectType("customer"),
  ]);
  mocks.listKnowledgeNetworkRelationTypes.mockResolvedValue([
    {
      id: "placed_by",
      name: "Placed by",
      sourceObjectTypeId: "order",
      targetObjectTypeId: "customer",
    },
  ]);
  mocks.getObjectTypeDefinitions.mockResolvedValue([
    { data_properties: [{ name: "order_no" }, { name: "amount" }], id: "order" },
    { data_properties: [{ name: "customer_name" }], id: "customer" },
  ]);
  mocks.queryObjectTypeInstances.mockImplementation((_networkId: string, objectTypeId: string) =>
    Promise.resolve({
      rows:
        objectTypeId === "order"
          ? [{ _instance_identity: { order_no: "SO-1" }, amount: 12, order_no: "SO-1" }]
          : [{ _instance_identity: { customer_id: 7 }, customer_name: "Ada" }],
    }),
  );
});

afterEach(() => {
  vi.clearAllMocks();
});

describe("useAppDevelopmentData", () => {
  it("reads the network's model and sample rows from the product, not Context Loader", async () => {
    const { result } = renderHook(() => useAppDevelopmentData("network-1", "kn-agent-1"));

    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    const { state } = result.current;
    if (state.status !== "ready") throw new Error("not ready");

    expect(mocks.listKnowledgeNetworkObjectTypes).toHaveBeenCalledWith("network-1", {
      skipErrorToast: true,
    });
    expect(mocks.listKnowledgeNetworkRelationTypes).toHaveBeenCalledWith("network-1", {
      skipErrorToast: true,
    });
    expect(mocks.getObjectTypeDefinitions).toHaveBeenCalledWith("network-1", ["order", "customer"]);
    expect(mocks.queryObjectTypeInstances).toHaveBeenCalledWith(
      "network-1",
      "order",
      expect.objectContaining({ limit: 1 }),
    );
    expect(mocks.fetchKnDetailRest).not.toHaveBeenCalled();
    expect(mocks.fetchObjectInstances).not.toHaveBeenCalled();

    expect(state.data.objectTypes).toEqual([
      { id: "order", name: "order name" },
      { id: "customer", name: "customer name" },
    ]);
    expect(state.data.queryObjects).toMatchObject({
      call: { knId: "kn-agent-1", query: { kn_id: "kn-agent-1", ot_id: "order" } },
      filtered: true,
      objectTypeId: "order",
      properties: ["order_no", "amount"],
      relation: {
        id: "placed_by",
        name: "Placed by",
        targetName: "customer name",
        targetProperties: ["customer_name"],
      },
    });
    expect(state.data.cypher).toMatchObject({ anchored: true, name: "Placed by" });
    expect(state.data.search).toMatchObject({ name: "order name" });
  });

  it("keeps every object type of a network too large for get_kn_detail's full answer", async () => {
    // Past 200 object types get_kn_detail answers with counts only; the page must not depend on it.
    mocks.fetchKnDetailRest.mockResolvedValue({ object_types: [], relation_types: [] });
    mocks.listKnowledgeNetworkObjectTypes.mockResolvedValue(
      Array.from({ length: 250 }, (_, index) => objectType(`ot_${String(index)}`)),
    );
    mocks.listKnowledgeNetworkRelationTypes.mockResolvedValue([]);

    const { result } = renderHook(() => useAppDevelopmentData("network-1", "kn-agent-1"));

    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    const { state } = result.current;
    if (state.status !== "ready") throw new Error("not ready");
    expect(state.data.objectTypes).toHaveLength(250);
    expect(state.data.queryObjects?.objectTypeId).toBe("ot_0");
    expect(mocks.fetchKnDetailRest).not.toHaveBeenCalled();
  });

  it("shows the error when the object types cannot be read", async () => {
    mocks.listKnowledgeNetworkObjectTypes.mockRejectedValue(new Error("forbidden"));

    const { result } = renderHook(() => useAppDevelopmentData("network-1", "kn-agent-1"));

    await waitFor(() =>
      expect(result.current.state).toEqual({ message: "forbidden", status: "error" }),
    );
  });

  it("still shows the examples when a sample row or the definitions cannot be read", async () => {
    mocks.queryObjectTypeInstances.mockRejectedValue(new Error("no rows"));
    mocks.getObjectTypeDefinitions.mockRejectedValue(new Error("no definitions"));

    const { result } = renderHook(() => useAppDevelopmentData("network-1", "kn-agent-1"));

    await waitFor(() => expect(result.current.state.status).toBe("ready"));
    const { state } = result.current;
    if (state.status !== "ready") throw new Error("not ready");
    expect(state.data.queryObjects).toMatchObject({
      filtered: false,
      objectTypeId: "order",
      properties: [],
      row: null,
    });
  });
});
