/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const { getMock, putMock } = vi.hoisted(() => ({ getMock: vi.fn(), putMock: vi.fn() }));

vi.mock("@/framework/request/http", () => ({
  http: { get: getMock, put: putMock },
}));

function stored(overrides: Record<string, unknown> = {}) {
  return {
    id: "network-1",
    name: "Sales",
    comment: "Orders and customers",
    color: "#0e5fd8",
    icon: "icon-dip-database",
    tags: ["sales"],
    operations: ["view_detail", "modify"],
    ...overrides,
  };
}

async function loadService() {
  return import("@/modules/knowledge-network/services/network.service");
}

describe("setKnowledgeNetworkMcpIgnoreLocalIndex", () => {
  beforeEach(() => {
    vi.resetModules();
    vi.stubEnv("VITE_USE_MOCK", "false");
    getMock.mockReset();
    putMock.mockReset();
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("resends the basic information as stored, with the setting", async () => {
    getMock
      .mockResolvedValueOnce({ data: stored({ mcp_ignore_local_index: false }) })
      .mockResolvedValueOnce({ data: stored({ mcp_ignore_local_index: true }) });
    putMock.mockResolvedValue({ data: null });
    const { setKnowledgeNetworkMcpIgnoreLocalIndex } = await loadService();

    const saved = await setKnowledgeNetworkMcpIgnoreLocalIndex("network-1", true);

    expect(putMock).toHaveBeenCalledTimes(1);
    expect(putMock).toHaveBeenCalledWith(
      "/bkn-backend/v1/knowledge-networks/network-1",
      {
        branch: "main",
        color: "#0e5fd8",
        comment: "Orders and customers",
        icon: "icon-dip-database",
        mcp_ignore_local_index: true,
        name: "Sales",
        tags: ["sales"],
      },
      { params: { validate_dependency: false } },
    );
    // The record is read again after the save, so the caller gets what was stored.
    expect(getMock).toHaveBeenCalledTimes(2);
    expect(saved?.mcpIgnoreLocalIndex).toBe(true);
  });

  it("turns the setting off", async () => {
    getMock.mockResolvedValue({ data: stored({ mcp_ignore_local_index: true }) });
    putMock.mockResolvedValue({ data: null });
    const { setKnowledgeNetworkMcpIgnoreLocalIndex } = await loadService();

    await setKnowledgeNetworkMcpIgnoreLocalIndex("network-1", false);

    expect(putMock.mock.calls[0]?.[1]).toMatchObject({ mcp_ignore_local_index: false });
  });

  it("keeps the default icon for a network stored without one", async () => {
    getMock.mockResolvedValue({ data: stored({ icon: undefined }) });
    putMock.mockResolvedValue({ data: null });
    const { setKnowledgeNetworkMcpIgnoreLocalIndex } = await loadService();
    const { DEFAULT_KNOWLEDGE_NETWORK_ICON } =
      await import("@/modules/knowledge-network/services/mappers/network.mapper");

    await setKnowledgeNetworkMcpIgnoreLocalIndex("network-1", true);

    expect(putMock.mock.calls[0]?.[1]).toMatchObject({ icon: DEFAULT_KNOWLEDGE_NETWORK_ICON });
  });

  it("writes nothing for a network that is not there", async () => {
    getMock.mockResolvedValue({ data: null });
    const { setKnowledgeNetworkMcpIgnoreLocalIndex } = await loadService();

    await expect(setKnowledgeNetworkMcpIgnoreLocalIndex("missing", true)).resolves.toBeNull();
    expect(putMock).not.toHaveBeenCalled();
  });

  it("passes on a failed save", async () => {
    getMock.mockResolvedValue({ data: stored() });
    putMock.mockRejectedValue(new Error("403"));
    const { setKnowledgeNetworkMcpIgnoreLocalIndex } = await loadService();

    await expect(setKnowledgeNetworkMcpIgnoreLocalIndex("network-1", true)).rejects.toThrow("403");
    expect(getMock).toHaveBeenCalledTimes(1);
  });
});

describe("mapKnowledgeNetwork", () => {
  it("reads the MCP query setting, leaving it unset when the backend omits it", async () => {
    const { mapKnowledgeNetwork } = await import("@/modules/knowledge-network/services/mappers");

    expect(mapKnowledgeNetwork(stored({ mcp_ignore_local_index: true })).mcpIgnoreLocalIndex).toBe(
      true,
    );
    expect(mapKnowledgeNetwork(stored({ mcp_ignore_local_index: false })).mcpIgnoreLocalIndex).toBe(
      false,
    );
    expect(mapKnowledgeNetwork(stored()).mcpIgnoreLocalIndex).toBeUndefined();
  });
});
