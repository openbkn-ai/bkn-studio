/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { KnowledgeNetworkPreviewGraph } from "../types/knowledge-network";

export type PathQuery = {
  startId: string;
  endId: string;
  direction: "both" | "forward";
  maxHops?: number;
  viaIds: string[];
};

export type PathStep = {
  relationId: string;
  fromId: string;
  toId: string;
  traversal: "forward" | "reverse";
};

export type BusinessPath = {
  id: string;
  nodeIds: string[];
  steps: PathStep[];
};

export type PathSearchStatus = "running" | "paused" | "stopped" | "complete" | "limited" | "error";

export type PathWorkerRequest =
  | { kind: "start"; graph: KnowledgeNetworkPreviewGraph; query: PathQuery }
  | { kind: "pause" | "resume" };

export type PathWorkerResponse = {
  paths: BusinessPath[];
  status: PathSearchStatus;
};

function adjacencyFor(graph: KnowledgeNetworkPreviewGraph, direction: PathQuery["direction"]) {
  const adjacency = new Map(graph.nodes.map(({ id }) => [id, [] as PathStep[]]));
  const add = (step: PathStep) => adjacency.get(step.fromId)?.push(step);
  for (const edge of graph.edges) {
    if (
      edge.sourceId === edge.targetId ||
      !adjacency.has(edge.sourceId) ||
      !adjacency.has(edge.targetId)
    ) {
      continue;
    }
    add({ relationId: edge.id, fromId: edge.sourceId, toId: edge.targetId, traversal: "forward" });
    if (direction === "both") {
      add({
        relationId: edge.id,
        fromId: edge.targetId,
        toId: edge.sourceId,
        traversal: "reverse",
      });
    }
  }
  for (const steps of adjacency.values()) {
    steps.sort((a, b) => a.relationId.localeCompare(b.relationId) || a.toId.localeCompare(b.toId));
  }
  return adjacency;
}

function distancesTo(adjacency: Map<string, PathStep[]>, endId: string) {
  const incoming = new Map([...adjacency.keys()].map((id) => [id, [] as string[]]));
  for (const steps of adjacency.values()) {
    for (const step of steps) incoming.get(step.toId)?.push(step.fromId);
  }
  const queue = [endId];
  const distances = new Map([[endId, 0]]);
  for (let index = 0; index < queue.length; index++) {
    const id = queue[index];
    for (const previous of incoming.get(id) ?? []) {
      if (distances.has(previous)) continue;
      distances.set(previous, distances.get(id)! + 1);
      queue.push(previous);
    }
  }
  return distances;
}

/**
 * Enumerate simple paths in increasing hop count. Each yield is either a complete
 * path or a bounded unit of search work, so callers can pause without losing the
 * DFS stack even in a graph with no matching paths.
 */
export function* enumerateBusinessPaths(
  graph: KnowledgeNetworkPreviewGraph,
  query: PathQuery,
): Generator<BusinessPath | undefined> {
  const { startId, endId, viaIds } = query;
  const adjacency = adjacencyFor(graph, query.direction);
  if (
    startId === endId ||
    !adjacency.has(startId) ||
    !adjacency.has(endId) ||
    viaIds.some((id) => id === startId || id === endId || !adjacency.has(id)) ||
    (query.maxHops !== undefined && (!Number.isInteger(query.maxHops) || query.maxHops < 1))
  ) {
    throw new Error("Invalid path query");
  }
  const distances = distancesTo(adjacency, endId);
  const shortest = distances.get(startId);
  const maxHops = Math.min(query.maxHops ?? adjacency.size - 1, adjacency.size - 1);
  if (shortest === undefined || shortest > maxHops || viaIds.some((id) => !distances.has(id)))
    return;

  for (let length = Math.max(shortest, new Set(viaIds).size + 1); length <= maxHops; length++) {
    const nodes = [startId];
    const steps: PathStep[] = [];
    const visited = new Set(nodes);
    const stack = [{ nodeId: startId, next: 0 }];
    while (stack.length > 0) {
      yield undefined;
      const frame = stack[stack.length - 1];
      const neighbors = adjacency.get(frame.nodeId)!;
      if (frame.next >= neighbors.length) {
        stack.pop();
        visited.delete(nodes.pop()!);
        if (steps.length) steps.pop();
        continue;
      }
      const step = neighbors[frame.next++];
      const remaining = length - steps.length - 1;
      if (visited.has(step.toId) || (distances.get(step.toId) ?? Infinity) > remaining) continue;
      if (step.toId === endId) {
        if (remaining === 0 && viaIds.every((id) => visited.has(id))) {
          const pathSteps = [...steps, step];
          yield {
            id: JSON.stringify([
              startId,
              pathSteps.map(({ relationId, traversal, toId }) => [relationId, traversal, toId]),
            ]),
            nodeIds: [...nodes, endId],
            steps: pathSteps,
          };
        }
        continue;
      }
      if (remaining === 0) continue;
      nodes.push(step.toId);
      steps.push(step);
      visited.add(step.toId);
      stack.push({ nodeId: step.toId, next: 0 });
    }
  }
}
