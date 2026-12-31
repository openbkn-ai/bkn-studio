/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { RouteObject } from "react-router-dom";

import { CAPABILITIES } from "@/framework/entitlement/capabilities";
import type { Edition } from "@/framework/entitlement/edition";
import { RequireEdition, type EditionUpgradeCopy } from "@/framework/entitlement/RequireEdition";
import { isExtensionInstalled } from "@/framework/extension/registry";
import { WORKSPACE_MOUNT_SECTIONS } from "@/modules/knowledge-network/constants/workspace-mount-sections";
import { createKnowledgeNetworkRoute } from "@/modules/knowledge-network/routes/route-factory";

/**
 * From 0.2.2 Execution Factory and the Dynamic Model (action types, event classes, object
 * metrics, function/API/MCP/Skill mounts) are Professional, and Workshop is Enterprise. Their
 * pages are in the enterprise image (openbkn-ee studio registers them), so a build without them
 * answers each of their paths with the upgrade page: the edition it needs and the way to the
 * licence, or that the licence is there and the enterprise images are not. Resolve after
 * extension registration, so the real pages are never shadowed.
 */

const WORKSPACE = "/knowledge-network/workspace/:networkId";

type PaidWorkspacePage = {
  capability: string;
  /** Sub-paths of the workspace, each also answering everything below it. */
  paths: string[];
  descriptionKey: string;
  titleKey: string;
  upgradeCopy?: EditionUpgradeCopy;
};

const PAID_WORKSPACE_PAGES: PaidWorkspacePage[] = [
  {
    capability: CAPABILITIES.KN_ACTION_MODELING,
    paths: ["action-types", "action-types/*"],
    titleKey: "knowledgeNetwork.workspaceActionTypes",
    descriptionKey: "subscription.capabilities.kn_action_modeling.description",
  },
  {
    capability: CAPABILITIES.KN_EVENTS,
    paths: ["event-classes"],
    titleKey: "knowledgeNetwork.eventClasses.nav",
    descriptionKey: "subscription.capabilities.kn_events.description",
  },
  {
    capability: CAPABILITIES.OBJECT_METRICS,
    paths: ["metrics", "metrics/*"],
    titleKey: "knowledgeNetwork.workspaceMetrics",
    descriptionKey: "subscription.capabilities.object_metrics.description",
  },
  {
    capability: CAPABILITIES.BUSINESS_KNOWLEDGE,
    paths: ["business-rules", "business-rules/*"],
    titleKey: "knowledgeNetwork.workspaceBusinessRules",
    descriptionKey: "subscription.capabilities.business_knowledge.description",
  },
  // Each mount page names itself in the upgrade page, as it did when Studio carried the page.
  ...(["functions", "apis", "mcp", "skills"] as const).map((section) => ({
    capability: CAPABILITIES.KN_TOOL_MOUNTS,
    paths: [section],
    ...WORKSPACE_MOUNT_SECTIONS[section],
    upgradeCopy: WORKSPACE_MOUNT_SECTIONS[section],
  })),
];

function upgradePage(
  capability: string,
  upgradeCopy?: EditionUpgradeCopy,
  minEdition: Edition = "professional",
) {
  return (
    <RequireEdition
      capability={capability}
      minEdition={minEdition}
      missingInFrontend
      mountLockedContent={false}
      upgradeCopy={upgradeCopy}
    >
      {null}
    </RequireEdition>
  );
}

/** The Execution Factory console paths, inside the app shell. */
export function executionFactoryLicenseRoutes(): RouteObject[] {
  return isExtensionInstalled(CAPABILITIES.EXECUTION_FACTORY)
    ? []
    : [
        {
          path: "execution-factory/*",
          handle: {
            assistant: { pageId: "execution-factory" },
            console: {
              menuKey: "execution-unit-management",
              titleKey: "shell.items.executionUnitManagement",
            },
          },
          element: upgradePage(CAPABILITIES.EXECUTION_FACTORY),
        },
      ];
}

/** The Workshop console paths, inside the app shell. */
export function workshopLicenseRoutes(): RouteObject[] {
  return isExtensionInstalled(CAPABILITIES.WORKSHOP)
    ? []
    : [
        {
          path: "workshop/*",
          handle: {
            assistant: { pageId: "workshop" },
            console: { menuKey: "workshop-apps", titleKey: "shell.items.workshop" },
          },
          element: upgradePage(CAPABILITIES.WORKSHOP, undefined, "enterprise"),
        },
      ];
}

/** The Dynamic Model pages of a knowledge network's workspace, without the app shell. */
export function dynamicModelLicenseRoutes(): RouteObject[] {
  return PAID_WORKSPACE_PAGES.filter((page) => !isExtensionInstalled(page.capability)).flatMap(
    (page) =>
      page.paths.map((path, index) =>
        createKnowledgeNetworkRoute(
          `${WORKSPACE}/${path}`,
          {
            // The page's own path names it; the ones below it do not repeat the name.
            assistant: index ? undefined : { pageId: `kn.${path}`, params: ["kn_id"] },
            descriptionKey: page.descriptionKey,
            titleKey: page.titleKey,
          },
          upgradePage(page.capability, page.upgradeCopy),
        ),
      ),
  );
}
