/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { KnowledgeNetworkPreviewGraph } from "../types/knowledge-network";
import { NODE_RADIUS, type OntologyLayout } from "./ontology-graph-layout";
import type { BusinessPath } from "./business-path-search";

export const PATH_GRAPH_NODE_LIMIT = 1_000;
const PATH_GRAPH_EDGE_LIMIT = 2_000;
export const PATH_NODE_RADIUS = 20;
export const PATH_ENDPOINT_RADIUS = 23;
export const PATH_NODE_FONT = 14;
export const PATH_RELATION_FONT = 12;

function nameWidth(name: string, font: number) {
  return Array.from(name).reduce(
    (width, char) => width + ((char.codePointAt(0) ?? 0) > 0x2e7f ? font : font * 0.6),
    0,
  );
}

export function businessPathNodeWidth(name: string) {
  return Math.max(76, Math.min(240, Math.ceil(nameWidth(name, PATH_NODE_FONT)) + 20));
}

export function projectBusinessPaths(
  topology: KnowledgeNetworkPreviewGraph,
  paths: BusinessPath[],
) {
  const nodeIds = new Set<string>();
  const edgeIds = new Set<string>();
  const visiblePaths: BusinessPath[] = [];
  for (const path of paths) {
    const newNodes = path.nodeIds.filter((id) => !nodeIds.has(id));
    const newEdges = path.steps.filter((step) => !edgeIds.has(step.relationId));
    if (
      nodeIds.size + newNodes.length > PATH_GRAPH_NODE_LIMIT ||
      edgeIds.size + newEdges.length > PATH_GRAPH_EDGE_LIMIT
    )
      break;
    for (const id of newNodes) nodeIds.add(id);
    for (const step of newEdges) edgeIds.add(step.relationId);
    visiblePaths.push(path);
  }
  return {
    graph: {
      nodes: topology.nodes.filter((node) => nodeIds.has(node.id)),
      edges: topology.edges.filter((edge) => edgeIds.has(edge.id)),
    },
    visiblePaths,
    nodeIds,
    edgeIds,
  };
}

/** Prioritize whole selected paths, then add visible preview context within the drawing budget. */
export function withPathContext(
  projected: ReturnType<typeof projectBusinessPaths>,
  preview: KnowledgeNetworkPreviewGraph,
) {
  const nodes = new Map(projected.graph.nodes.map((node) => [node.id, node]));
  const edges = new Map(projected.graph.edges.map((edge) => [edge.id, edge]));
  for (const node of preview.nodes) {
    if (!nodes.has(node.id) && nodes.size < PATH_GRAPH_NODE_LIMIT)
      nodes.set(node.id, { ...node, faded: true });
  }
  for (const edge of preview.edges) {
    if (
      !edges.has(edge.id) &&
      edges.size < PATH_GRAPH_EDGE_LIMIT &&
      nodes.has(edge.sourceId) &&
      nodes.has(edge.targetId)
    ) {
      edges.set(edge.id, { ...edge, faded: true });
    }
  }
  return { nodes: [...nodes.values()], edges: [...edges.values()] };
}

/** A path union can contain cycles. Use minimum traversal layer, not topological sorting. */
export function layoutBusinessPaths(
  graph: KnowledgeNetworkPreviewGraph,
  paths: BusinessPath[],
): OntologyLayout {
  const layers = new Map<string, number>();
  const membership = new Map<string, { total: number; count: number }>();
  let maxHops = 0;
  const orderedPaths = [...paths].sort((a, b) => a.id.localeCompare(b.id));
  for (const [pathIndex, path] of orderedPaths.entries()) {
    maxHops = Math.max(maxHops, path.steps.length);
    path.nodeIds.forEach((id, index) => {
      layers.set(id, Math.min(layers.get(id) ?? index, index));
      const current = membership.get(id) ?? { total: 0, count: 0 };
      membership.set(id, { total: current.total + pathIndex, count: current.count + 1 });
    });
  }
  const first = paths[0];
  if (first) layers.set(first.nodeIds[first.nodeIds.length - 1], maxHops);
  const columns = new Map<number, string[]>();
  for (const node of graph.nodes) {
    const layer = layers.get(node.id) ?? 0;
    const column = columns.get(layer) ?? [];
    column.push(node.id);
    columns.set(layer, column);
  }
  const widths = new Map(graph.nodes.map((node) => [node.id, businessPathNodeWidth(node.name)]));
  const relationGaps = new Map<number, number>();
  for (const edge of graph.edges) {
    const source = layers.get(edge.sourceId) ?? 0;
    const target = layers.get(edge.targetId) ?? 0;
    if (Math.abs(source - target) !== 1) continue;
    const layer = Math.min(source, target);
    const gap = Math.min(196, nameWidth(edge.name, PATH_RELATION_FONT) + 34);
    relationGaps.set(layer, Math.max(relationGaps.get(layer) ?? 84, gap));
  }
  const rowGap = 132;
  const maxRows = Math.max(1, ...[...columns.values()].map((ids) => ids.length));
  // Keep branch-only objects in the same lane across columns. Shared objects sit between
  // the lanes that reach them, including the common start and end at the center.
  const laneSpan = rowGap * Math.max(0.8, (maxRows - 1) / 2);
  const preferredY = (id: string) => {
    const member = membership.get(id);
    if (!member || paths.length < 2) return 0;
    return (2 * (member.total / member.count / (paths.length - 1)) - 1) * laneSpan;
  };
  const height = Math.max(420, 2 * laneSpan + maxRows * rowGap + 96);
  const positions = new Map<string, { id: string; x: number; y: number }>();
  let x = 36;
  for (const [layer, ids] of [...columns.entries()].sort(([a], [b]) => a - b)) {
    const width = Math.max(...ids.map((id) => widths.get(id) ?? 76));
    ids.sort((a, b) => preferredY(a) - preferredY(b) || a.localeCompare(b));
    const rows: number[] = [];
    ids.forEach((id, index) => {
      const preferred = preferredY(id);
      rows.push(index === 0 ? preferred : Math.max(preferred, rows[index - 1] + rowGap));
    });
    const displacement =
      rows.reduce((sum, y, index) => sum + y - preferredY(ids[index]), 0) / ids.length;
    ids.forEach((id, index) =>
      positions.set(id, {
        id,
        x: x + width / 2,
        y: height / 2 + rows[index] - displacement,
      }),
    );
    x += width + (relationGaps.get(layer) ?? 84);
  }
  return {
    positions,
    radiusById: new Map(graph.nodes.map(({ id }) => [id, NODE_RADIUS])),
    hubId: null,
    canvasWidth: Math.max(480, x),
    canvasHeight: height,
  };
}
