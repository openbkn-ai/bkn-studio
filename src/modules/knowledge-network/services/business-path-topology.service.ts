/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  getKnowledgeNetworkOverviewGraph,
  listKnowledgeNetworkObjectTypePage,
  listKnowledgeNetworkRelationTypePage,
} from "./knowledge-network.service";
import type {
  KnowledgeNetworkOverviewGraph,
  KnowledgeNetworkPreviewGraph,
} from "../types/knowledge-network";

export type ExplorationTopology = {
  graph: KnowledgeNetworkPreviewGraph;
  versionToken: string;
  loadedAt: number;
};

const overviewQuery = { nodeLimit: 500, edgeLimit: 1_000 };

function isComplete(graph: KnowledgeNetworkPreviewGraph, nodes: number, edges: number) {
  const nodeIds = new Set(graph.nodes.map(({ id }) => id));
  return (
    graph.nodes.length === nodes &&
    nodeIds.size === nodes &&
    graph.edges.length === edges &&
    new Set(graph.edges.map(({ id }) => id)).size === edges &&
    graph.edges.every((edge) => nodeIds.has(edge.sourceId) && nodeIds.has(edge.targetId))
  );
}

async function readPages<T extends { id: string }>(
  load: (offset: number) => Promise<{ entries: T[]; totalCount: number }>,
  signal: AbortSignal,
  expectedTotal?: number,
): Promise<T[]> {
  const records: T[] = [];
  const ids = new Set<string>();
  let total = expectedTotal;
  // Even a zero-count projection is checked against a real list response.
  do {
    signal.throwIfAborted();
    const page = await load(records.length);
    signal.throwIfAborted();
    total ??= page.totalCount;
    if (
      !Number.isSafeInteger(total) ||
      total < 0 ||
      page.totalCount !== total ||
      (!page.entries.length && records.length < total)
    ) {
      throw new Error("Incomplete model topology");
    }
    for (const record of page.entries) {
      if (ids.has(record.id)) throw new Error("Duplicate model page");
      ids.add(record.id);
      records.push(record);
    }
    if (records.length > total) throw new Error("Model topology changed");
  } while (records.length < total);
  return records;
}

function result(
  graph: KnowledgeNetworkPreviewGraph,
  overview: KnowledgeNetworkOverviewGraph,
): ExplorationTopology {
  return { graph, versionToken: overview.snapshot, loadedAt: Date.now() };
}

/** Ordinary overview pages contain only within-page relations. Read both lists independently
 * when the projection is bounded, so relations between different object pages are retained. */
export async function loadBusinessPathTopology(
  networkId: string,
  signal: AbortSignal,
): Promise<ExplorationTopology> {
  const overview = await getKnowledgeNetworkOverviewGraph(networkId, overviewQuery);
  signal.throwIfAborted();
  if (
    !overview.truncated &&
    !overview.nextCursor &&
    isComplete(overview.graph, overview.objectTypeTotal, overview.relationTypeTotal)
  ) {
    return result(overview.graph, overview);
  }

  const pageQuery = { limit: 100, direction: "asc", sort: "name" } as const;
  const [objects, relations] = await Promise.all([
    readPages(
      (offset) => listKnowledgeNetworkObjectTypePage(networkId, { ...pageQuery, offset }),
      signal,
      overview.objectTypeTotal,
    ),
    readPages(
      (offset) => listKnowledgeNetworkRelationTypePage(networkId, { ...pageQuery, offset }),
      signal,
    ),
  ]);
  // Relation summaries may expose endpoints with any effective operation, whereas the overview
  // contains only object types with view_detail. Match the overview's authorized node scope.
  const objectIds = new Set(objects.map((object) => object.id));
  const graph: KnowledgeNetworkPreviewGraph = {
    nodes: objects.map((object) => ({
      id: object.id,
      name: object.name,
      color: object.color || "#1677ff",
      icon: object.icon,
      declarations: object.declarations,
      indexStatus: object.indexStatus,
      conceptGroups: object.conceptGroupIds.map((id, index) => ({
        id,
        name: object.conceptGroupNames[index] ?? id,
      })),
    })),
    edges: relations
      .filter(
        (relation) =>
          objectIds.has(relation.sourceObjectTypeId) && objectIds.has(relation.targetObjectTypeId),
      )
      .map((relation) => ({
        id: relation.id,
        name: relation.name,
        sourceId: relation.sourceObjectTypeId,
        targetId: relation.targetObjectTypeId,
        mappingMode: relation.mappingMode,
        declarations: relation.definitionDeclarations,
      })),
  };
  const after = await getKnowledgeNetworkOverviewGraph(networkId, overviewQuery);
  signal.throwIfAborted();
  if (
    after.snapshot !== overview.snapshot ||
    after.objectTypeTotal !== overview.objectTypeTotal ||
    after.relationTypeTotal !== overview.relationTypeTotal ||
    !isComplete(graph, overview.objectTypeTotal, overview.relationTypeTotal)
  ) {
    throw new Error("Model topology changed");
  }
  return result(graph, after);
}
