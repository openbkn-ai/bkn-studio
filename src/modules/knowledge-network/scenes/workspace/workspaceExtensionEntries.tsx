/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { BookOutlined, CompassOutlined } from "@ant-design/icons";
import type { ReactNode } from "react";

import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import {
  extensionWorkspaceNavItems,
  isExtensionInstalled,
  type WorkspaceNavSection,
} from "@/framework/extension/registry";

export type WorkspaceUpgradeEntry = {
  capability: string;
  icon: ReactNode;
  labelKey: string;
  /** The sidebar group it is listed in; ability verification when absent. */
  section?: WorkspaceNavSection;
  /** The product stage shown beside the label. */
  stage?: "beta";
};

/**
 * Paid pages a build may lack. Where no installed extension brings one, the sidebar still names
 * it, marked with its edition, and opens the upgrade dialog instead of a page.
 */
const UPGRADE_ENTRIES: WorkspaceUpgradeEntry[] = [
  {
    capability: CAPABILITIES.GRAPH_EXPLORER,
    icon: <CompassOutlined />,
    labelKey: "knowledgeNetwork.workspaceGraphExplorer",
  },
  {
    capability: CAPABILITIES.BUSINESS_KNOWLEDGE,
    icon: <BookOutlined />,
    labelKey: "knowledgeNetwork.workspaceBusinessRules",
    section: "business-knowledge",
    stage: "beta",
  },
];

/**
 * The extension and upgrade entries to show in one sidebar group (ability verification by
 * default). `hiddenKeys`
 * (RuntimeConfig.hiddenNavigation) leaves out an extension entry by its key
 * (`<extension id>:<entry id>`) and an upgrade entry by its capability (for example
 * `graph_explorer`).
 */
export function visibleWorkspaceExtensionEntries(
  hiddenKeys: readonly string[] = [],
  section: WorkspaceNavSection = "verification",
) {
  return {
    items: extensionWorkspaceNavItems(section).filter((item) => !hiddenKeys.includes(item.key)),
    upgrades: UPGRADE_ENTRIES.filter(
      (entry) =>
        (entry.section ?? "verification") === section &&
        !isExtensionInstalled(entry.capability) &&
        !hiddenKeys.includes(entry.capability),
    ),
  };
}
