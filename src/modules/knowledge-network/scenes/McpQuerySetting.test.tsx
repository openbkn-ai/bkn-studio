/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { App } from "antd";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";

import type { KnowledgeNetworkRecord } from "@/modules/knowledge-network/types/knowledge-network";

import { McpQuerySetting } from "./McpQuerySetting";

const LABEL = "knowledgeNetwork.integration.mcpWorkspace.querySetting.label";

const { setSetting } = vi.hoisted(() => ({ setSetting: vi.fn() }));

vi.mock("react-i18next", async (importOriginal) => ({
  ...(await importOriginal<typeof import("react-i18next")>()),
  useTranslation: () => ({ t: (key: string) => key }),
}));

vi.mock("@/modules/knowledge-network/services/network.service", () => ({
  setKnowledgeNetworkMcpIgnoreLocalIndex: setSetting,
}));

function network(overrides: Partial<KnowledgeNetworkRecord> = {}): KnowledgeNetworkRecord {
  return {
    color: "#126ee3",
    createTime: "",
    creatorName: "",
    description: "",
    id: "network-1",
    identifier: "sales_kn",
    name: "Sales",
    operations: ["view_detail", "modify"],
    statistics: {
      actionTypesTotal: 0,
      apisTotal: 0,
      conceptGroupsTotal: 0,
      functionsTotal: 0,
      mcpToolsTotal: 0,
      metricsTotal: 0,
      objectTypesTotal: 0,
      relationTypesTotal: 0,
      skillsTotal: 0,
    },
    tags: [],
    updateTime: "",
    updaterName: "",
    ...overrides,
  };
}

function renderSetting(record: KnowledgeNetworkRecord, onChange = vi.fn()) {
  render(
    <App>
      <McpQuerySetting network={record} onChange={onChange} />
    </App>,
  );
  return { onChange, toggle: screen.getByRole("switch", { name: LABEL }) };
}

describe("McpQuerySetting", () => {
  beforeEach(() => {
    setSetting.mockReset();
  });

  it("shows the stored setting, off when the network has none", () => {
    const { toggle } = renderSetting(network());
    expect(toggle).not.toBeChecked();
    expect(toggle).toBeEnabled();
  });

  it("shows the setting turned on", () => {
    const { toggle } = renderSetting(network({ mcpIgnoreLocalIndex: true }));
    expect(toggle).toBeChecked();
  });

  it("is read-only without the right to modify the network", () => {
    const { toggle } = renderSetting(network({ operations: ["view_detail", "query_data"] }));

    expect(toggle).toBeDisabled();
    fireEvent.click(toggle);
    expect(setSetting).not.toHaveBeenCalled();
  });

  it("saves the switch and hands back the network as saved", async () => {
    const saved = network({ mcpIgnoreLocalIndex: true });
    setSetting.mockResolvedValue(saved);
    const { onChange, toggle } = renderSetting(network({ mcpIgnoreLocalIndex: false }));

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(onChange).toHaveBeenCalledWith(saved);
    });
    expect(setSetting).toHaveBeenCalledWith("network-1", true);
    expect(
      await screen.findByText("knowledgeNetwork.integration.mcpWorkspace.querySetting.enabled"),
    ).toBeInTheDocument();
  });

  it("saves turning it off", async () => {
    setSetting.mockResolvedValue(network({ mcpIgnoreLocalIndex: false }));
    const { toggle } = renderSetting(network({ mcpIgnoreLocalIndex: true }));

    fireEvent.click(toggle);

    expect(
      await screen.findByText("knowledgeNetwork.integration.mcpWorkspace.querySetting.disabled"),
    ).toBeInTheDocument();
    expect(setSetting).toHaveBeenCalledWith("network-1", false);
  });

  it("keeps the stored value when the save fails", async () => {
    setSetting.mockRejectedValue(new Error("403"));
    const { onChange, toggle } = renderSetting(network());

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(toggle).not.toHaveClass("ant-switch-loading");
    });
    expect(setSetting).toHaveBeenCalledWith("network-1", true);
    expect(onChange).not.toHaveBeenCalled();
    expect(toggle).not.toBeChecked();
    expect(
      screen.queryByText("knowledgeNetwork.integration.mcpWorkspace.querySetting.enabled"),
    ).toBeNull();
  });

  it("reports nothing when the network is gone by the time it is saved", async () => {
    setSetting.mockResolvedValue(null);
    const { onChange, toggle } = renderSetting(network());

    fireEvent.click(toggle);

    await waitFor(() => {
      expect(setSetting).toHaveBeenCalled();
    });
    await waitFor(() => {
      expect(toggle).not.toHaveClass("ant-switch-loading");
    });
    expect(onChange).not.toHaveBeenCalled();
    expect(
      screen.queryByText("knowledgeNetwork.integration.mcpWorkspace.querySetting.enabled"),
    ).toBeNull();
  });
});
