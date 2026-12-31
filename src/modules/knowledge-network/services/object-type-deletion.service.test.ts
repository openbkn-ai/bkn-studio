/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  delete: vi.fn(),
  get: vi.fn(),
  getResources: vi.fn(),
}));

vi.mock("@/framework/request/http", () => ({
  http: { delete: mocks.delete, get: mocks.get },
}));

vi.mock("@/modules/data-catalog/services/resource.service", () => ({
  getCatalogResources: mocks.getResources,
}));

vi.mock("@/modules/knowledge-network/services/shared/runtime", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/knowledge-network/services/shared/runtime")>()),
  useMock: false,
}));

import {
  deleteKnowledgeNetworkObjectType,
  getDataResourceUsages,
  getObjectTypeDeletionImpact,
  listBoundDatasets,
} from "./knowledge-network.service";

const usage = {
  branch: "main",
  id: "order",
  kind: "object_type",
  kn_id: "network-2",
  kn_name: "Sales",
  name: "Order",
};
const mappedUsage = {
  branch: "main",
  id: "order",
  kind: "object_type",
  name: "Order",
  networkId: "network-2",
  networkName: "Sales",
};

const dataset = (id: string, overrides: Record<string, unknown> = {}) => ({
  category: "dataset",
  id,
  name: id,
  rowCount: 1,
  ...overrides,
});

const boundTo = (...ids: string[]) =>
  ids.map((id) => ({ dataSource: { id, name: id, type: "resource" as const } }));

describe("object type deletion service", () => {
  beforeEach(() => {
    vi.resetAllMocks();
  });

  it("reads who uses the object type and what its Dataset holds", async () => {
    mocks.get.mockResolvedValue({
      data: {
        action_types: [{ blocks_deletion: false, id: "ship", name: "Ship" }],
        dataset: {
          catalog_name: "Purchasing",
          deletable: false,
          id: "dataset-1",
          kept_reason: "in_use",
          name: "Orders",
          row_count: 1284,
          usages: { entries: [usage], has_hidden: true },
        },
        relation_types: [{ blocks_deletion: true, id: "has_line", name: "Has line" }],
      },
    });

    await expect(getObjectTypeDeletionImpact("network-1", "order")).resolves.toEqual({
      actionTypes: [{ blocksDeletion: false, id: "ship", name: "Ship" }],
      dataset: {
        catalogName: "Purchasing",
        deletable: false,
        id: "dataset-1",
        keptReason: "in_use",
        name: "Orders",
        rowCount: 1284,
        usages: { entries: [mappedUsage], hasHidden: true },
      },
      relationTypes: [{ blocksDeletion: true, id: "has_line", name: "Has line" }],
    });
    expect(mocks.get).toHaveBeenCalledWith(
      "/bkn-backend/v1/knowledge-networks/network-1/object-types/order/deletion-impact",
      { skipErrorToast: true },
    );
  });

  it("reads who uses a data resource", async () => {
    mocks.get.mockResolvedValue({ data: { entries: [usage], has_hidden: false } });

    await expect(getDataResourceUsages("dataset-1")).resolves.toEqual({
      entries: [mappedUsage],
      hasHidden: false,
    });
  });

  it("asks for the deletion of the Dataset only when told to", async () => {
    mocks.delete.mockResolvedValueOnce({ data: "" });
    await expect(deleteKnowledgeNetworkObjectType("network-1", "order")).resolves.toBeUndefined();
    expect(mocks.delete).toHaveBeenLastCalledWith(
      "/bkn-backend/v1/knowledge-networks/network-1/object-types/order",
      { params: undefined, skipErrorToast: true },
    );

    mocks.delete.mockResolvedValueOnce({
      data: { dataset: { deleted: false, id: "dataset-1", kept_reason: "failed", name: "Orders" } },
    });
    await expect(
      deleteKnowledgeNetworkObjectType("network-1", "order", { deleteDataset: true }),
    ).resolves.toEqual({ deleted: false, keptReason: "failed" });
    expect(mocks.delete).toHaveBeenLastCalledWith(
      "/bkn-backend/v1/knowledge-networks/network-1/object-types/order",
      { params: { delete_dataset: true }, skipErrorToast: true },
    );
  });

  it("lists the Datasets of the object types, not their tables or the platform's own data", async () => {
    mocks.getResources.mockResolvedValue([
      dataset("orders"),
      dataset("suppliers", { category: "table" }),
      dataset("events", { builtIn: true }),
    ]);

    const result = await listBoundDatasets("network-1", [
      ...boundTo("orders", "suppliers", "events", "orders"),
      {},
    ]);

    expect(mocks.getResources).toHaveBeenCalledWith(["orders", "suppliers", "events"]);
    expect(result.complete).toBe(true);
    expect(result.datasets.map(({ id }) => id)).toEqual(["orders"]);
  });

  it("lists the others when one of the resources cannot be read", async () => {
    mocks.getResources.mockImplementation((ids: string[]) =>
      ids.includes("hidden")
        ? Promise.reject(new Error("forbidden"))
        : Promise.resolve(ids.map((id) => dataset(id))),
    );

    const result = await listBoundDatasets("network-1", boundTo("orders", "hidden"));

    expect(result.complete).toBe(false);
    expect(result.datasets.map(({ id }) => id)).toEqual(["orders"]);
  });
});
