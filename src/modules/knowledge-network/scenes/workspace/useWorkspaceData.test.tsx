/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";

import type { KnowledgeNetworkRecord } from "@/modules/knowledge-network/types/knowledge-network";

import { useWorkspaceData } from "./useWorkspaceData";

const { getKnowledgeNetwork, getKnowledgeNetworkStatistics } = vi.hoisted(() => ({
  getKnowledgeNetwork: vi.fn<() => Promise<KnowledgeNetworkRecord | null>>(),
  getKnowledgeNetworkStatistics: vi.fn(),
}));

vi.mock("@/modules/knowledge-network/services/knowledge-network.service", () => ({
  getKnowledgeNetwork,
  getKnowledgeNetworkStatistics,
  listKnowledgeNetworkRecentObjects: vi.fn(() => []),
}));

function createDetail(metricsTotal = 0): KnowledgeNetworkRecord {
  return {
    color: "#1677ff",
    createTime: "2026-01-01",
    creatorName: "admin",
    description: "",
    id: "kn-1",
    identifier: "kn-1",
    name: "Test KN",
    operations: [],
    statistics: {
      actionTypesTotal: 0,
      conceptGroupsTotal: 0,
      metricsTotal,
      objectTypesTotal: 0,
      relationTypesTotal: 0,
      skillsTotal: 0,
      mcpToolsTotal: 0,
      apisTotal: 0,
      functionsTotal: 0,
    },
    tags: [],
    updateTime: "2026-01-01",
    updaterName: "admin",
  };
}

afterEach(() => {
  vi.clearAllMocks();
});

describe("useWorkspaceData sidebar counts", () => {
  it("merges counts a section read before the network loaded", async () => {
    let resolveDetail: (value: KnowledgeNetworkRecord) => void = () => {};
    const detailPromise = new Promise<KnowledgeNetworkRecord>((resolve) => {
      resolveDetail = resolve;
    });

    getKnowledgeNetwork.mockReturnValue(detailPromise);
    getKnowledgeNetworkStatistics.mockResolvedValue(createDetail(0).statistics);

    const { result } = renderHook(() => useWorkspaceData("kn-1"));

    act(() => result.current.applyStatistics({ metricsTotal: 12 }));
    resolveDetail(createDetail(0));

    await waitFor(() => {
      expect(result.current.detail?.statistics.metricsTotal).toBe(12);
    });
  });

  it("keeps a count a section applied when the statistics call answers later", async () => {
    getKnowledgeNetwork.mockResolvedValue(createDetail(0));
    getKnowledgeNetworkStatistics.mockResolvedValue(createDetail(3).statistics);

    const { result } = renderHook(() => useWorkspaceData("kn-1"));
    await waitFor(() => expect(result.current.detail).not.toBeNull());

    act(() => result.current.applyStatistics({ metricsTotal: 12 }));
    await waitFor(() => expect(getKnowledgeNetworkStatistics).toHaveBeenCalled());

    expect(result.current.detail?.statistics.metricsTotal).toBe(12);
  });

  it("takes the statistics call's counts when no section applied any", async () => {
    getKnowledgeNetwork.mockResolvedValue(createDetail(0));
    getKnowledgeNetworkStatistics.mockResolvedValue(createDetail(3).statistics);

    const { result } = renderHook(() => useWorkspaceData("kn-1"));

    await waitFor(() => {
      expect(result.current.detail?.statistics.metricsTotal).toBe(3);
    });
  });
});
