/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { QuestionCircleOutlined } from "@ant-design/icons";
import { App, Switch, Tooltip } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { setKnowledgeNetworkMcpIgnoreLocalIndex } from "@/modules/knowledge-network/services/network.service";
import type { KnowledgeNetworkRecord } from "@/modules/knowledge-network/types/knowledge-network";

import styles from "./McpQuerySetting.module.css";

type McpQuerySettingProps = {
  network: KnowledgeNetworkRecord;
  /** Receives the network as saved. */
  onChange: (network: KnowledgeNetworkRecord) => void;
};

/** The network's switch for reading the data sources, instead of the local index, over MCP. */
export function McpQuerySetting({ network, onChange }: McpQuerySettingProps) {
  const { t } = useTranslation();
  const { message } = App.useApp();
  const [saving, setSaving] = useState(false);
  const canModify = network.operations?.includes("modify") ?? false;
  const label = t("knowledgeNetwork.integration.mcpWorkspace.querySetting.label");

  const save = async (enabled: boolean) => {
    setSaving(true);
    try {
      const saved = await setKnowledgeNetworkMcpIgnoreLocalIndex(network.id, enabled);
      if (!saved) {
        return;
      }
      onChange(saved);
      void message.success(
        t(
          enabled
            ? "knowledgeNetwork.integration.mcpWorkspace.querySetting.enabled"
            : "knowledgeNetwork.integration.mcpWorkspace.querySetting.disabled",
        ),
      );
    } catch {
      // The request layer has shown the error; the switch keeps the stored value.
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className={styles.setting}>
      <span>{label}</span>
      <Tooltip
        title={
          canModify
            ? undefined
            : t("knowledgeNetwork.integration.mcpWorkspace.querySetting.readOnly")
        }
      >
        <Switch
          size="small"
          aria-label={label}
          checked={network.mcpIgnoreLocalIndex ?? false}
          disabled={!canModify}
          loading={saving}
          onChange={(enabled) => void save(enabled)}
        />
      </Tooltip>
      <Tooltip title={t("knowledgeNetwork.integration.mcpWorkspace.querySetting.help")}>
        <QuestionCircleOutlined
          className={styles.help}
          aria-label={t("knowledgeNetwork.integration.mcpWorkspace.querySetting.help")}
          tabIndex={0}
        />
      </Tooltip>
    </div>
  );
}
