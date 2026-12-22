/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { DefinitionDeclarations } from "./declarations";
import type { KnVersioning } from "./kn-version";
import type { ObjectTypeIndexStatus } from "./object-type";

export type KnowledgeNetworkListQuery = {
  direction?: "asc" | "desc";
  keyword: string;
  page: number;
  pageSize: number;
  sortBy?: "name" | "updateTime";
  tag?: string;
};

export type KnowledgeNetworkStatistics = {
  actionTypesTotal: number;
  conceptGroupsTotal: number;
  /** Tool-level capability bindings; a whole-box mount counts once per expanded tool. */
  functionsTotal: number;
  /** Bindings to OpenAPI toolsets; functionsTotal counts the code ones. */
  apisTotal: number;
  /** Tools of MCP Servers bound to this network. */
  mcpToolsTotal: number;
  /** Object types that are event classes; absent when the backend does not report it. */
  eventClassesTotal?: number;
  metricsTotal: number;
  objectTypesTotal: number;
  relationTypesTotal: number;
  skillsTotal: number;
};

export type KnowledgeNetworkRecord = {
  color: string;
  createTime: string;
  creatorName: string;
  description: string;
  icon?: string;
  id: string;
  identifier: string;
  name: string;
  operations?: string[];
  statistics: KnowledgeNetworkStatistics;
  tags: string[];
  updateTime: string;
  updaterName: string;
  /** Version state; present only when the network has versioning. */
  versioning?: KnVersioning;
  /** Embedding model locked at creation time (immutable). */
  embeddingModelId?: string;
  /** Embedding dimension of the locked model. */
  embeddingDim?: number;
  /**
   * Whether exact instance queries over MCP read the data sources instead of the local index.
   * Absent when the backend does not report it, which means off.
   */
  mcpIgnoreLocalIndex?: boolean;
};

export type KnowledgeNetworkListResult = {
  items: KnowledgeNetworkRecord[];
  total: number;
};

export type KnowledgeNetworkMutationPayload = {
  color: string;
  description: string;
  identifier: string;
  name: string;
  tags: string[];
};

export type KnowledgeNetworkRecentObject = {
  color: string;
  comment: string;
  icon?: string;
  id: string;
  name: string;
  operations?: string[];
  tags: string[];
  updateTime: string;
  updaterName: string;
};

export type KnowledgeNetworkPreviewNode = {
  color: string;
  conceptGroups?: Array<{ id: string; name: string }>;
  /** Its aliases and lifecycle; a deprecated type is drawn faint. */
  declarations?: DefinitionDeclarations;
  /** Drawn faint: a type shown for context that is not part of the model, such as a draft's. */
  faded?: boolean;
  /** Drawn with a small dot at its top left, such as a type a draft holds from its network. */
  marked?: boolean;
  /** Drawn with a ring in the warning colour, such as a type a diagnosis finds cut off. */
  highlighted?: boolean;
  icon?: string;
  id: string;
  indexStatus?: ObjectTypeIndexStatus;
  name: string;
};

export type KnowledgeNetworkPreviewEdge = {
  /** Optional semantic stroke for graphs whose relationships carry a status. */
  color?: string;
  /**
   * How far the line bows to one side, for relations between the same two types drawn apart;
   * absent or 0 draws it straight.
   */
  curveOffset?: number;
  /** Its aliases and lifecycle; a deprecated relation is drawn dashed and faint. */
  declarations?: DefinitionDeclarations;
  /** Drawn dashed and faint, as a faded node is. */
  faded?: boolean;
  /** A relation previewed before it is made: drawn dashed in the success colour and named. */
  preview?: boolean;
  /**
   * A previewed relation not drawn before: left out of the arrangement and of dot sizes, so
   * showing it moves nothing. A drawn one previewed in place keeps its part in both.
   */
  added?: boolean;
  id: string;
  mappingMode?: "direct" | "resource";
  name: string;
  sourceId: string;
  targetId: string;
};

export type KnowledgeNetworkPreviewGraph = {
  edges: KnowledgeNetworkPreviewEdge[];
  nodes: KnowledgeNetworkPreviewNode[];
};

export type KnowledgeNetworkOverviewGraph = {
  graph: KnowledgeNetworkPreviewGraph;
  nextCursor?: string;
  objectTypeTotal: number;
  relationTypeTotal: number;
  snapshot: string;
  truncated: boolean;
};

export type KnowledgeNetworkImportMode = "ignore" | "normal" | "overwrite";

/**
 * How an imported network handles bindings to environment-local resources.
 * Preserve is for restoring into the same environment; detach is for migration.
 */
export type KnowledgeNetworkBindingPolicy = "detach" | "preserve";

/**
 * "json" downloads the backend's export view as a single JSON document.
 * "bkn" downloads the BKN tar package defined by the BKN specification, which
 * also carries the capability dependency section the JSON view leaves out.
 */
export type KnowledgeNetworkExportFormat = "bkn" | "json";
