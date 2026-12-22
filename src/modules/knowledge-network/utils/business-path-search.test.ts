/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import type { KnowledgeNetworkPreviewGraph } from "../types/knowledge-network";
import { enumerateBusinessPaths, type BusinessPath, type PathQuery } from "./business-path-search";
import {
  businessPathNodeWidth,
  layoutBusinessPaths,
  projectBusinessPaths,
  withPathContext,
} from "./business-path-layout";

const graph: KnowledgeNetworkPreviewGraph = {
  nodes: ["a", "b", "c", "d", "e", "unused"].map((id) => ({ id, name: id, color: "#1677ff" })),
  edges: [
    { id: "ba", sourceId: "b", targetId: "a", name: "belongs to" },
    { id: "bc", sourceId: "b", targetId: "c", name: "product" },
    { id: "bd", sourceId: "b", targetId: "d", name: "plan" },
    { id: "ce", sourceId: "c", targetId: "e", name: "material" },
    { id: "de", sourceId: "d", targetId: "e", name: "requires" },
  ],
};
const query: PathQuery = { startId: "a", endId: "e", direction: "both", viaIds: [] };
function paths(input = graph, options: Partial<PathQuery> = {}) {
  return [...enumerateBusinessPaths(input, { ...query, ...options })].filter(
    (item): item is BusinessPath => Boolean(item),
  );
}

describe("enumerateBusinessPaths", () => {
  it("finds both simple routes and records reverse traversal without changing the model", () => {
    const result = paths();
    expect(result.map((path) => path.nodeIds.join(""))).toEqual(["abce", "abde"]);
    expect(result[0].steps[0]).toEqual({
      relationId: "ba",
      fromId: "a",
      toId: "b",
      traversal: "reverse",
    });
    expect(paths(graph, { direction: "forward" })).toEqual([]);
    expect(paths(graph, { viaIds: ["d"] }).map((path) => path.nodeIds.join(""))).toEqual(["abde"]);
    expect(paths(graph, { maxHops: 2 })).toEqual([]);
  });

  it("enumerates parallel relations distinctly and excludes cyclic and self-loop paths", () => {
    const input = {
      ...graph,
      edges: [
        ...graph.edges,
        { id: "bc2", sourceId: "b", targetId: "c", name: "other product" },
        { id: "cb", sourceId: "c", targetId: "b", name: "reverse product" },
        { id: "bb", sourceId: "b", targetId: "b", name: "self" },
        { id: "ae", sourceId: "a", targetId: "e", name: "direct" },
      ],
    };
    const result = paths(input);
    expect(result.map((path) => path.steps.length)).toEqual([1, 3, 3, 3, 3]);
    expect(new Set(result.map((path) => path.id)).size).toBe(result.length);
    expect(result.every((path) => new Set(path.nodeIds).size === path.nodeIds.length)).toBe(true);
    expect(result.flatMap((path) => path.steps).some((step) => step.relationId === "bb")).toBe(
      false,
    );
  });

  it("resumes the same enumeration without losing or duplicating paths", () => {
    const iterator = enumerateBusinessPaths(graph, query);
    const collected: BusinessPath[] = [];
    for (let index = 0; index < 5; index++) {
      const next = iterator.next();
      if (!next.done && next.value) collected.push(next.value);
    }
    for (const remaining of iterator) if (remaining) collected.push(remaining);
    expect(collected).toEqual(paths());
  });

  it("projects only the relations used by the selected path, and restores context", () => {
    const input = {
      ...graph,
      edges: [...graph.edges, { id: "unused-direct", sourceId: "a", targetId: "c", name: "extra" }],
    };
    const [selected] = paths();
    const projection = projectBusinessPaths(input, [selected]);
    expect(projection.graph.nodes.map((node) => node.id)).toEqual(["a", "b", "c", "e"]);
    expect(projection.graph.edges.map((edge) => edge.id)).toEqual(["ba", "bc", "ce"]);
    const layout = layoutBusinessPaths(projection.graph, [selected]);
    expect(selected.nodeIds.map((id) => layout.positions.get(id)!.x)).toEqual(
      [...selected.nodeIds.map((id) => layout.positions.get(id)!.x)].sort((a, b) => a - b),
    );
    for (let index = 1; index < selected.nodeIds.length; index += 1) {
      const source = projection.graph.nodes.find(
        (node) => node.id === selected.nodeIds[index - 1],
      )!;
      const target = projection.graph.nodes.find((node) => node.id === selected.nodeIds[index])!;
      const gap = layout.positions.get(target.id)!.x - layout.positions.get(source.id)!.x;
      expect(
        gap - (businessPathNodeWidth(source.name) + businessPathNodeWidth(target.name)) / 2,
      ).toBeGreaterThanOrEqual(84);
    }
    const context = withPathContext(projection, input);
    expect(context.edges.find((edge) => edge.id === "unused-direct")?.faded).toBe(true);
    expect(context.edges.find((edge) => edge.id === "bc")?.faded).toBeUndefined();
  });

  it("keeps branches in separate lanes until they reach the shared endpoint", () => {
    const input = {
      nodes: [...graph.nodes, { id: "f", name: "f", color: "#1677ff" }],
      edges: [
        ...graph.edges.filter((edge) => edge.id !== "de"),
        { id: "df", sourceId: "d", targetId: "f", name: "next" },
        { id: "fe", sourceId: "f", targetId: "e", name: "end" },
      ],
    };
    const projection = projectBusinessPaths(input, paths(input));
    const { positions } = layoutBusinessPaths(projection.graph, projection.visiblePaths);
    const center = positions.get("b")!.y;
    expect(positions.get("e")!.y).toBe(center);
    expect(positions.get("d")!.y).toBe(positions.get("f")!.y);
    expect((positions.get("c")!.y - center) * (positions.get("d")!.y - center)).toBeLessThan(0);
  });
});
