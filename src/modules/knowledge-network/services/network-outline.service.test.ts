/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

import {
  loadNetworkOutline,
  OUTLINE_PROMPT_LIMITS,
  outlineForPrompt,
  type NetworkOutline,
} from "./network-outline.service";

const mocks = vi.hoisted(() => ({
  getNetwork: vi.fn(),
  listConceptGroups: vi.fn(),
  listObjectTypes: vi.fn(),
  listRelationTypes: vi.fn(),
}));

vi.mock("@/modules/knowledge-network/services/network.service", () => ({
  getKnowledgeNetwork: mocks.getNetwork,
}));

vi.mock("@/modules/knowledge-network/services/concept-group.service", () => ({
  listKnowledgeNetworkConceptGroups: mocks.listConceptGroups,
}));

vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  listKnowledgeNetworkObjectTypes: mocks.listObjectTypes,
}));

vi.mock("@/modules/knowledge-network/services/relation-type.service", () => ({
  listKnowledgeNetworkRelationTypes: mocks.listRelationTypes,
}));

beforeEach(() => {
  mocks.getNetwork.mockReset().mockResolvedValue({ name: "供应链", description: " 采购到交付 " });
  mocks.listConceptGroups.mockReset().mockResolvedValue([{ id: "g1", name: "采购", tags: [] }]);
  mocks.listObjectTypes.mockReset().mockResolvedValue([
    { id: "order", name: "采购订单", description: "一张订单", color: "#fff" },
    { id: "supplier", name: "供应商", description: "", color: "#fff" },
  ]);
  mocks.listRelationTypes.mockReset().mockResolvedValue([
    {
      id: "order-supplier",
      name: "订单关联供应商",
      description: "",
      sourceObjectTypeId: "order",
      targetObjectTypeId: "supplier",
    },
  ]);
});

describe("loadNetworkOutline", () => {
  it("reads the outline from bkn-backend without toasts", async () => {
    await expect(loadNetworkOutline("kn-1")).resolves.toEqual({
      id: "kn-1",
      name: "供应链",
      comment: "采购到交付",
      object_types: [
        { id: "order", name: "采购订单", comment: "一张订单" },
        { id: "supplier", name: "供应商" },
      ],
      relation_types: [
        { id: "order-supplier", name: "订单关联供应商", sourceId: "order", targetId: "supplier" },
      ],
      concept_groups: [{ id: "g1", name: "采购" }],
    });
    expect(mocks.getNetwork).toHaveBeenCalledWith("kn-1", { skipErrorToast: true });
    expect(mocks.listObjectTypes).toHaveBeenCalledWith("kn-1", { skipErrorToast: true });
    expect(mocks.listRelationTypes).toHaveBeenCalledWith("kn-1", { skipErrorToast: true });
    expect(mocks.listConceptGroups).toHaveBeenCalledWith("kn-1", { skipErrorToast: true });
  });

  it("counts every type of a large network", async () => {
    mocks.listObjectTypes.mockResolvedValue(
      Array.from({ length: 300 }, (_, i) => ({ id: `ot${i}`, name: `类${i}`, description: "" })),
    );

    const outline = await loadNetworkOutline("kn-1");

    expect(outline.object_types).toHaveLength(300);
  });

  it("leaves out the network record and concept groups when they cannot be read", async () => {
    mocks.getNetwork.mockRejectedValue(new Error("403"));
    mocks.listConceptGroups.mockRejectedValue(new Error("403"));

    const outline = await loadNetworkOutline("kn-1");

    expect(outline).toMatchObject({ id: "kn-1", concept_groups: [] });
    expect(outline).not.toHaveProperty("name");
    expect(outline.object_types).toHaveLength(2);
  });

  it("fails when the types cannot be read", async () => {
    mocks.listObjectTypes.mockRejectedValue(new Error("403"));

    await expect(loadNetworkOutline("kn-1")).rejects.toThrow("403");
  });
});

describe("outlineForPrompt", () => {
  it("keeps the first entries of each list and shortens long descriptions", () => {
    const long = "说".repeat(OUTLINE_PROMPT_LIMITS.commentChars + 10);
    const outline: NetworkOutline = {
      id: "kn-1",
      comment: long,
      object_types: Array.from({ length: OUTLINE_PROMPT_LIMITS.objectTypes + 5 }, (_, i) => ({
        id: `ot${i}`,
        name: `类${i}`,
        comment: long,
      })),
      relation_types: Array.from({ length: OUTLINE_PROMPT_LIMITS.relationTypes + 5 }, (_, i) => ({
        id: `r${i}`,
        name: `关系${i}`,
        sourceId: "ot0",
        targetId: "ot1",
      })),
      concept_groups: Array.from({ length: OUTLINE_PROMPT_LIMITS.conceptGroups + 5 }, (_, i) => ({
        id: `g${i}`,
        name: `组${i}`,
      })),
    };

    const sample = outlineForPrompt(outline);

    expect(sample.object_types).toHaveLength(OUTLINE_PROMPT_LIMITS.objectTypes);
    expect(sample.object_types[0].id).toBe("ot0");
    expect(sample.object_types[0].comment).toHaveLength(OUTLINE_PROMPT_LIMITS.commentChars + 1);
    expect(sample.comment).toHaveLength(OUTLINE_PROMPT_LIMITS.commentChars + 1);
    expect(sample.relation_types).toHaveLength(OUTLINE_PROMPT_LIMITS.relationTypes);
    expect(sample.concept_groups).toHaveLength(OUTLINE_PROMPT_LIMITS.conceptGroups);
    expect(outline.object_types).toHaveLength(OUTLINE_PROMPT_LIMITS.objectTypes + 5);
  });
});
