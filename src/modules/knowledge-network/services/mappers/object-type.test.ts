/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  buildBackendObjectTypePayload,
  mapObjectType,
} from "@/modules/knowledge-network/services/mappers";
import { formatKnowledgeNetworkObjectTypeIndexStateLabel } from "@/modules/knowledge-network/utils/resource-index-state";

describe("mapObjectType index status", () => {
  it("treats a missing response-time status as unknown instead of not indexed", () => {
    const record = mapObjectType({
      data_source: { id: "resource-payment", type: "resource" },
      id: "payment",
      name: "Payment",
    });
    const t = ((key: string) => key) as never;

    expect(record.indexStatus).toEqual({ state: "unknown" });
    expect(record.hasIndex).toBe(false);
    expect(
      formatKnowledgeNetworkObjectTypeIndexStateLabel(record.indexStatus ?? record.hasIndex, t),
    ).toBe("knowledgeNetwork.objectTypeIndexStateUnknown");
  });

  it("keeps an available response-time status as the boolean graph projection", () => {
    const record = mapObjectType({
      id: "payment",
      index_status: { state: "available", source_status: "available" },
      name: "Payment",
    });

    expect(record.indexStatus).toEqual({ state: "available", sourceStatus: "available" });
    expect(record.hasIndex).toBe(true);
  });
});

describe("mapObjectType write marker", () => {
  it("keeps whether actions can write the instances, and why not", () => {
    const writable = mapObjectType({ id: "order", name: "Order", writable: true });
    const readOnly = mapObjectType({
      id: "supplier",
      name: "Supplier",
      read_only_reason: "read_only_data",
      writable: false,
    });

    expect(writable.writable).toBe(true);
    expect(writable).not.toHaveProperty("readOnlyReason");
    expect(readOnly).toMatchObject({ readOnlyReason: "read_only_data", writable: false });
  });

  it("does not guess when the backend does not say", () => {
    expect(mapObjectType({ id: "order", name: "Order" })).not.toHaveProperty("writable");
  });
});

describe("buildBackendObjectTypePayload data source", () => {
  const input = {
    color: "#1677ff",
    conceptGroupIds: [],
    description: "",
    name: "Order",
    tags: [],
  };

  it("names the catalog and the Dataset to make, without a resource ID", () => {
    const payload = buildBackendObjectTypePayload(
      { ...input, newDataset: { catalogId: "catalog-1", name: "Orders" } },
      [],
    );

    expect(payload.data_source).toEqual({
      catalog_id: "catalog-1",
      name: "Orders",
      type: "resource",
    });
  });

  it("sends an existing resource by its ID", () => {
    const payload = buildBackendObjectTypePayload(
      { ...input, dataSource: { id: "resource-1", name: "orders" } },
      [],
    );

    expect(payload.data_source).toEqual({ id: "resource-1", name: "orders", type: "resource" });
  });
});
