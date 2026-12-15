/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ComponentType } from "react";

import type {
  SampleRow,
  ToolCall,
} from "@/modules/knowledge-network/services/app-development-examples";
import type {
  ContextLoaderEnv,
  McpAuth,
} from "@/modules/knowledge-network/services/context-loader.service";
import type { KnowledgeNetworkStatistics } from "@/modules/knowledge-network/types/network";
import type { KnVersionSource } from "@/modules/knowledge-network/types/kn-version";

/**
 * Extension slots (workspace). Community leaves every slot empty and renders without the feature; a build
 * that carries the pages (openbkn-ee studio) fills them through registerExtension.
 */

/** The workspace sections whose content a build with the Dynamic Model provides. */
export type WorkspaceDynamicSectionKey =
  "action-types" | "event-classes" | "metrics" | "functions" | "apis" | "mcp" | "skills";

export type WorkspaceDynamicSectionProps = {
  section: WorkspaceDynamicSectionKey;
  networkId: string;
  networkName: string;
  canDelete: boolean;
  canModify: boolean;
  /** Reads the network again, so the sidebar counts follow what the section changed. */
  reloadDetail: () => Promise<unknown> | void;
  /** Puts counts the section read itself into the network's statistics shown in the sidebar. */
  applyStatistics: (patch: Partial<KnowledgeNetworkStatistics>) => void;
};

export type WorkspaceCreateActionTypeEntryProps = {
  /** Whether the viewer may start an action type here; nothing is offered otherwise. */
  canCreate: boolean;
  /** The class of the overview card's link button, so the entry looks like its siblings. */
  className?: string;
  networkId: string;
};

export type WorkspaceEventClassesEntryProps = {
  /** The class of the overview card's link button, so the entry looks like its siblings. */
  className?: string;
  networkId: string;
};

export type WorkspaceVersionSourceLinkProps = { networkId: string } & (
  { runningVersion: number; source?: never } | { source: KnVersionSource; runningVersion?: never }
);

/** What the App development page shows beside the Community examples. undefined hides the example. */
export type WorkspaceAppDevelopmentExtras = {
  /** undefined when the edition has no object metrics: the example is not shown at all. */
  metric?: { call: ToolCall; metricId: string; name: string; version: number } | null;
  action?: { call: ToolCall; actionTypeId: string; name: string; createsObjects: boolean } | null;
  fn?: { call: ToolCall; name: string } | null;
};

export type WorkspaceAppDevelopmentContext = {
  env: ContextLoaderEnv;
  auth: McpAuth;
  networkId: string;
  signal: AbortSignal;
  metricsAvailable: boolean;
  /** Object types with data behind them, in the network's order. */
  queryableObjectTypeIds: string[];
  /** One sample instance of an object type, cached per page load. */
  sample: (objectTypeId: string) => Promise<SampleRow | null>;
};

/** A kind of resource a build adds to the permission matrix, besides the Community ones. */
export type WorkspacePermissionResourceLoader = (
  networkId: string,
) => Promise<Array<{ id: string; name: string; operations?: string[] }>>;

export type WorkspaceSlots = {
  /** The content of the action type, event class, metric and capability mount sections. */
  WorkspaceDynamicSection: ComponentType<WorkspaceDynamicSectionProps>;
  /** The overview's action type shortcut (button and the dialog behind it); the card shows only with it. */
  WorkspaceCreateActionTypeEntry: ComponentType<WorkspaceCreateActionTypeEntryProps>;
  /** The overview's link to the event classes; the event class card shows only with it. */
  WorkspaceEventClassesEntry: ComponentType<WorkspaceEventClassesEntryProps>;
  /** Link to a release source the viewer may access. */
  WorkspaceVersionSourceLink: ComponentType<WorkspaceVersionSourceLinkProps>;
  /** Lazily resolves a link to the current release source for the network list menu. */
  workspaceRunningVersionSourceAction: {
    capability: string;
    labelKey: string;
    resolve: (networkId: string) => Promise<string | undefined>;
  };
  /** Loads the examples of actions, metrics and mounted functions for the App development page. */
  workspaceLoadAppDevelopmentExtras: (
    context: WorkspaceAppDevelopmentContext,
  ) => Promise<WorkspaceAppDevelopmentExtras>;
  /** How the SDK function of a tool this build adds takes its input (see `PYTHON_SIGNATURES`). */
  workspaceAppDevelopmentPythonSignatures: Record<
    string,
    { positional: string[]; rename?: Record<string, string> }
  >;
  /** The action type and metric rows of the permission matrix; a kind without a loader has no tab. */
  workspacePermissionResourceLoaders: {
    action_type?: WorkspacePermissionResourceLoader;
    metric?: WorkspacePermissionResourceLoader;
  };
};
