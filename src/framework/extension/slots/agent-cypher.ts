/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { ComponentType, ReactNode } from "react";

/**
 * Extension slots (agent-cypher). Community leaves every slot empty and renders without the feature; a build
 * that carries the pages (openbkn-ee studio) fills them through registerExtension.
 */
export type AgentCypherSlots = {
  /**
   * The "publish as function" action beside the Cypher editor: a button that opens the statement
   * as a new Cypher function in a function toolbox. The component decides by itself whether the
   * viewer may use it and renders nothing otherwise. networkId is the bkn-backend id of the
   * network the statement runs against; query is the statement as typed.
   */
  agentCypherPublishFunction: ComponentType<{ networkId: string; query: string }>;
  /**
   * Where a screen of the execution factory shows a resource a permission request is about
   * (toolbox, MCP service, Skill); resourceId is the raw id, the build encodes it. The path is relative to the app base and has no leading slash
   * (Studio strips leading slashes either way). undefined when the build has no page for that resource.
   */
  agentCypherExecutionResourcePath: (
    resourceType: string,
    resourceId: string,
  ) => string | undefined;
  /** Authorization pages: the resource types of the execution factory and the dynamic model. */
  agentCypherAuthzResources: AgentCypherAuthzResources;
};

export type AgentCypherAuthzResources = {
  /** The resource types the build adds to the authorization pages (function, tool_box, mcp, skill, action_type, metric). */
  resourceTypes: readonly string[];
  /**
   * The authorization vocabulary of the types the build adds. Community's bkn-safe does not
   * know them, so Studio reads their definitions, labels and request operations from here.
   */
  vocabulary?: AuthzVocabulary;
  /** Icons of the types in the top-level resource list. */
  icons?: Record<string, ReactNode>;
  /** Groups of the extension's types in the type dropdowns (label: systemAdmin.objectGrants.objectTypeGroups.<key>). */
  typeGroups?: ReadonlyArray<{ key: string; types: readonly string[] }>;
  /** Display names of the ids of one type (function, tool_box, mcp, skill), by id. */
  resolveNames?: Record<string, (ids: string[]) => Promise<Map<string, string>>>;
  /** Children of a knowledge network by type (action_type, metric), for naming `network/child` grants. */
  listNetworkChildren?: Record<
    string,
    (networkId: string) => Promise<Array<{ id: string; name: string }>>
  >;
};

export type AuthzVocabulary = {
  /** Types added to the object-grant lists (filter, picker, top-level roots and Community grants). */
  objectTypes: readonly string[];
  /** Resource type definitions: the operations each type's grants can carry, in display order. */
  resourceTypes: ReadonlyArray<{ type: string; operations: readonly string[] }>;
  /** Display names used when the locale has none. */
  fallbackLabels: Readonly<Record<string, string>>;
  /** Operation prerequisites as "type:operation" -> operations it also requires. */
  operationRequirements: Readonly<Record<string, readonly string[]>>;
  /** Types whose grant editor shows a description (systemAdmin.resourceCatalog.descriptions.<type>). */
  descriptionTypes: readonly string[];
  /** The operations a permission request for a resource of the type may ask for. */
  requestOperations: Readonly<Record<string, readonly string[]>>;
};
