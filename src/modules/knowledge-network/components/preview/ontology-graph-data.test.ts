/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  GRAPH_PALETTE,
  readGraphTokens,
  typeColors,
} from "@/modules/knowledge-network/lib/graph-style";
import {
  HUB_RADIUS,
  NODE_RADIUS,
  UNGROUPED_ID,
  layoutOntologyGraph,
} from "@/modules/knowledge-network/utils/ontology-graph-layout";

import {
  buildOntologyDecorations,
  buildOntologyStructure,
  drawnRadius,
  labelScale,
  relationNameAt,
  spreadParallelEdges,
} from "./ontology-graph-data";

const graph = {
  nodes: [
    { color: "#2563eb", id: "customer", name: "Customer" },
    { color: "#16a34a", id: "order", name: "Order" },
    { color: "", id: "product", name: "Product" },
  ],
  edges: [
    { id: "places", name: "Places", sourceId: "customer", targetId: "order" },
    { id: "contains", name: "", sourceId: "order", targetId: "product" },
  ],
};
const tokens = readGraphTokens();
const layout = layoutOntologyGraph(graph, "force", undefined);

const decorate = (overrides: Partial<Parameters<typeof buildOntologyDecorations>[0]> = {}) =>
  buildOntologyDecorations({
    graph,
    hubId: layout.hubId,
    selectedId: null,
    indexedIds: new Set(),
    edgeLabelsVisible: true,
    zoom: 1,
    defaultEdgeName: "relation",
    ...overrides,
  });

describe("buildOntologyStructure", () => {
  it("renders colored business path nodes with legible labels and lightweight connectors", () => {
    const structure = buildOntologyStructure({
      graph: {
        ...graph,
        nodes: graph.nodes.map((node) =>
          node.id === "customer" ? { ...node, marked: true, name: "起点 · 客户" } : node,
        ),
      },
      layout,
      renderMode: "force",
      tokens,
      ungroupedLabel: "Ungrouped",
      pathPresentation: "flow",
    });
    expect(structure.nodes[0].style).toMatchObject({
      fill: "#2563eb",
      size: 46,
      labelPlacement: "bottom",
      labelFontSize: 14,
      halo: true,
    });
    expect(structure.nodes[1].style).toMatchObject({ fill: "#16a34a", size: 40 });
    expect(structure.edges[0].style).toMatchObject({
      stroke: tokens.primary,
      labelFontSize: 12,
      labelBackgroundFill: tokens.surface,
    });
  });

  it("draws a faded type faint and a faded relation faint and dashed", () => {
    const structure = buildOntologyStructure({
      graph: {
        nodes: graph.nodes.map((node) => (node.id === "product" ? { ...node, faded: true } : node)),
        edges: graph.edges.map((edge) =>
          edge.id === "contains" ? { ...edge, faded: true } : edge,
        ),
      },
      layout,
      renderMode: "force",
      tokens,
      ungroupedLabel: "Ungrouped",
    });
    const node = (id: string) => structure.nodes.find((item) => item.id === `node:${id}`)?.style;
    const edge = (id: string) => structure.edges.find((item) => item.id === `edge:${id}`)?.style;
    expect(node("product")?.opacity).toBeLessThan(1);
    expect(node("order")?.opacity).toBe(1);
    expect(edge("contains")?.opacity).toBeLessThan(1);
    expect(edge("contains")?.lineDash).toEqual([4, 4]);
    expect(edge("places")?.lineDash).toBeUndefined();
  });

  it("draws a deprecated type faint and a deprecated relation faint and dashed", () => {
    const declarations = { lifecycle: { reason: "merged", status: "deprecated" as const } };
    const structure = buildOntologyStructure({
      graph: {
        nodes: graph.nodes.map((node) =>
          node.id === "product" ? { ...node, declarations } : node,
        ),
        edges: graph.edges.map((edge) =>
          edge.id === "contains" ? { ...edge, declarations } : edge,
        ),
      },
      layout,
      renderMode: "force",
      tokens,
      ungroupedLabel: "Ungrouped",
    });
    const node = (id: string) => structure.nodes.find((item) => item.id === `node:${id}`)?.style;
    const edge = (id: string) => structure.edges.find((item) => item.id === `edge:${id}`)?.style;
    expect(node("product")?.opacity).toBeLessThan(1);
    expect(node("order")?.opacity).toBe(1);
    expect(edge("contains")?.opacity).toBeLessThan(1);
    expect(edge("contains")?.lineDash).toEqual([4, 4]);
    expect(edge("places")?.opacity).toBe(1);
    expect(edge("places")?.lineDash).toBeUndefined();
  });

  it("places every object type at its arranged position in its own colour", () => {
    const structure = buildOntologyStructure({
      graph,
      layout,
      renderMode: "force",
      tokens,
      ungroupedLabel: "Ungrouped",
    });

    expect(structure.nodes).toHaveLength(3);
    const order = structure.nodes.find((node) => node.id === "node:order");
    expect(order?.style?.x).toBe(layout.positions.get("order")?.x);
    expect(order?.style?.fill).toBe("#16a34a");
    // Relations stay one grey whatever the types' colours.
    expect(structure.edges[0].style?.stroke).toBe(tokens.faint);
    // A type without a colour of its own takes the first palette slot.
    expect(structure.nodes.find((node) => node.id === "node:product")?.style?.fill).toBe(
      GRAPH_PALETTE[0],
    );
    // "order" has two relations, the most: it is drawn as the hub, larger than the others.
    const customer = structure.nodes.find((node) => node.id === "node:customer");
    expect(Number(order?.style?.size)).toBeGreaterThan(Number(customer?.style?.size));
    expect(structure.edges.map((edge) => [edge.source, edge.target])).toEqual([
      ["node:customer", "node:order"],
      ["node:order", "node:product"],
    ]);
    expect(structure.combos).toEqual([]);
    // Names sit under the dots in every arrangement.
    expect(structure.nodes[0].style?.labelPlacement).toBe("bottom");
    expect(structure.nodes[0].style?.labelFontSize).toBe(11);
    expect(structure.edges[0].style?.labelFontSize).toBe(9);
    // A dimmed element can only come back if its normal opacity is stated.
    expect(structure.nodes.every((node) => node.style?.opacity === 1)).toBe(true);
    expect(structure.edges.every((edge) => edge.style?.opacity === 1)).toBe(true);
  });

  it("boxes each concept group, the ungrouped types in one of their own", () => {
    const groupOf = new Map([
      ["customer", "sales"],
      ["order", "sales"],
    ]);
    const structure = buildOntologyStructure({
      graph,
      layout: layoutOntologyGraph(graph, "group", groupOf),
      renderMode: "group",
      groupOf,
      groupNames: new Map([["sales", "Sales"]]),
      tokens,
      ungroupedLabel: "Ungrouped",
    });

    expect(structure.combos.map((combo) => [combo.id, combo.style?.labelText])).toEqual([
      [`combo:${UNGROUPED_ID}`, "Ungrouped"],
      ["combo:sales", "Sales"],
    ]);
    expect(structure.nodes.find((node) => node.id === "node:product")?.combo).toBe(
      `combo:${UNGROUPED_ID}`,
    );
    expect(structure.nodes.find((node) => node.id === "node:order")?.combo).toBe("combo:sales");
    // In the grid of a group box the name goes under the dot, clear of the next type.
    expect(structure.nodes[0].style?.labelPlacement).toBe("bottom");
  });
});

describe("typeColors", () => {
  it("keeps a type's own colour and hands the palette to the rest, the mapping default included", () => {
    const colors = typeColors([
      { id: "a", color: "#16a34a" },
      { id: "b", color: "#1677ff" },
      { id: "c", color: "" },
    ]);
    expect([...colors.values()]).toEqual(["#16a34a", GRAPH_PALETTE[0], GRAPH_PALETTE[1]]);
  });

  it("gives a type the same colour in whatever order a page lists the types", () => {
    const types = [{ id: "customer" }, { id: "order" }, { id: "product", color: "#1677ff" }];
    expect(typeColors([...types].reverse())).toEqual(typeColors(types));
  });
});

describe("drawnRadius", () => {
  it("grows with the number of relations, within the room the arrangement keeps", () => {
    expect(drawnRadius(0, false)).toBe(10);
    expect(drawnRadius(9, false)).toBeGreaterThan(drawnRadius(4, false));
    expect(drawnRadius(400, false)).toBe(24);
    expect(drawnRadius(400, true)).toBe(30);
    // Within the room the arrangement keeps, so dots never overlap.
    expect(drawnRadius(400, true)).toBeLessThan(HUB_RADIUS);
    expect(drawnRadius(400, false)).toBeLessThan(NODE_RADIUS);
  });
});

describe("spreadParallelEdges", () => {
  const pair = (edges: { id: string; sourceId: string; targetId: string }[]) => ({
    nodes: graph.nodes,
    edges: edges.map((edge) => ({ ...edge, name: edge.id })),
  });
  const offsets = (next: ReturnType<typeof spreadParallelEdges>) =>
    Object.fromEntries(next.edges.map((edge) => [edge.id, edge.curveOffset ?? 0]));

  it("leaves a graph with one relation per pair of types as it is", () => {
    expect(spreadParallelEdges(graph)).toBe(graph);
  });

  it("bows relations between the same two types apart, either way round", () => {
    const next = spreadParallelEdges(
      pair([
        { id: "places", sourceId: "customer", targetId: "order" },
        { id: "pays", sourceId: "customer", targetId: "order" },
        { id: "placed_by", sourceId: "order", targetId: "customer" },
      ]),
      40,
    );
    // Odd in number: the middle one stays straight, the others bow to opposite sides; one drawn
    // the other way round has its offset turned, so it bows to the side its place says.
    expect(offsets(next)).toEqual({ places: -40, pays: 0, placed_by: -40 });
    const drawn = relationNameAt(
      { x: 0, y: 0 },
      { x: 100, y: 0 },
      false,
      {
        source: 0,
        target: 0,
      },
      -40,
    );
    const reversed = relationNameAt(
      { x: 100, y: 0 },
      { x: 0, y: 0 },
      false,
      {
        source: 0,
        target: 0,
      },
      40,
    );
    expect(drawn).toEqual(reversed);
    expect(drawn.y).toBe(20);
  });

  it("keeps a relation from a type to itself as a loop", () => {
    const next = spreadParallelEdges(
      pair([
        { id: "parent", sourceId: "order", targetId: "order" },
        { id: "child", sourceId: "order", targetId: "order" },
      ]),
    );
    expect(offsets(next)).toEqual({ child: 0, parent: 0 });
  });

  it("draws a bowed relation as a curve, and the rest as straight lines", () => {
    const spread = spreadParallelEdges(
      pair([
        { id: "places", sourceId: "customer", targetId: "order" },
        { id: "pays", sourceId: "customer", targetId: "order" },
        { id: "contains", sourceId: "order", targetId: "product" },
      ]),
    );
    const structure = buildOntologyStructure({
      graph: spread,
      layout: layoutOntologyGraph(spread, "force", undefined),
      renderMode: "force",
      tokens,
      ungroupedLabel: "",
    });
    const edge = (id: string) => structure.edges.find((item) => item.id === `edge:${id}`)!;
    expect(edge("places")).toMatchObject({ type: "quadratic", style: { curveOffset: -28 } });
    expect(edge("pays")).toMatchObject({ type: "quadratic", style: { curveOffset: 28 } });
    expect(edge("contains").type).toBeUndefined();
    expect(edge("contains").style).not.toHaveProperty("curveOffset");
  });
});

describe("canvas element IDs", () => {
  it("keeps an object, relation and group with the same model ID distinct", () => {
    const collision = {
      ...graph,
      edges: [{ id: "customer", name: "Places", sourceId: "customer", targetId: "order" }],
    };
    const groupOf = new Map(collision.nodes.map((node) => [node.id, "customer"]));
    const structure = buildOntologyStructure({
      graph: collision,
      layout: layoutOntologyGraph(collision, "group", groupOf),
      renderMode: "group",
      groupOf,
      tokens,
      ungroupedLabel: "Ungrouped",
    });
    const ids = [...structure.nodes, ...structure.edges, ...structure.combos].map(
      (item) => item.id,
    );
    expect(new Set(ids).size).toBe(ids.length);
    expect(structure.edges[0]).toMatchObject({
      id: "edge:customer",
      source: "node:customer",
      target: "node:order",
    });
    expect(structure.nodes[0].combo).toBe("combo:customer");
    const decorations = decorate({ graph: collision, selectedId: "customer" });
    expect(decorations.states["node:customer"]).toEqual(["selected"]);
    expect(decorations.states["edge:customer"]).toEqual(["active"]);
    expect(decorations.nodes[0].style?.labelText).toBe("Customer");
    expect(decorations.edges[0].style?.labelText).toBe("Places");
    expect(decorations.edges[0].id).toBe(structure.edges[0].id);
    expect(collision.edges[0].id).toBe("customer");
  });
});

describe("buildOntologyDecorations", () => {
  it("dims unrelated relations instead of removing them when a node is selected", () => {
    const { edges, states } = decorate({ selectedId: "customer" });

    expect(edges).toHaveLength(2);
    expect(states).toMatchObject({
      "node:customer": ["selected"],
      "node:order": [],
      "node:product": ["inactive"],
      "edge:places": ["active"],
      "edge:contains": ["inactive"],
    });
  });

  it("highlights batch-selected nodes and edges without dimming the rest", () => {
    const { states } = decorate({
      selectedNodeIds: new Set(["customer", "product"]),
      selectedEdgeIds: new Set(["contains"]),
    });

    expect(states).toMatchObject({
      "node:customer": ["selected"],
      "node:order": [],
      "node:product": ["selected"],
      "edge:places": [],
      "edge:contains": ["active"],
    });
  });

  it("names relations unless hidden, the selected type's relations always", () => {
    expect(decorate().edges.map((edge) => edge.style?.labelText)).toEqual(["Places", "relation"]);
    expect(
      decorate({ edgeLabelsVisible: false, selectedId: "customer" }).edges.map(
        (edge) => edge.style?.labelText,
      ),
    ).toEqual(["Places", ""]);
  });

  it.each(["flow", "context"] as const)(
    "hides all relation labels in the %s path view while preserving highlights",
    (pathPresentation) => {
      const options = { pathPresentation, selectedEdgeIds: new Set(["places", "contains"]) };
      const hidden = decorate({ ...options, edgeLabelsVisible: false });
      expect(hidden.edges.map((edge) => edge.style?.labelText)).toEqual(["", ""]);
      expect(hidden.states["edge:places"]).toEqual(["active"]);
      expect(hidden.states["edge:contains"]).toEqual(["active"]);
      const visible = decorate({ ...options, edgeLabelsVisible: true });
      expect(visible.edges.map((edge) => edge.style?.labelText)).toEqual(["Places", "relation"]);
    },
  );

  it("shows colliding relation names when requested and avoids collisions when showing only the selection", () => {
    // "customer" and "product" sit together, so both relations to "order" meet at one midpoint.
    const positions = new Map([
      ["customer", { id: "customer", x: 0, y: 0 }],
      ["order", { id: "order", x: 100, y: 0 }],
      ["product", { id: "product", x: 0, y: 0 }],
    ]);
    const twin = {
      ...graph,
      edges: [
        { id: "places", name: "Places", sourceId: "customer", targetId: "order" },
        { id: "contains", name: "Contains", sourceId: "product", targetId: "order" },
      ],
    };
    const labels = (
      selectedId: string | null,
      edgeLabelsVisible: boolean,
      edgeLabelsWhereRoom = false,
    ) =>
      buildOntologyDecorations({
        graph: twin,
        hubId: null,
        positions,
        selectedId,
        indexedIds: new Set(),
        edgeLabelsVisible,
        edgeLabelsWhereRoom,
        zoom: 1,
        defaultEdgeName: "relation",
      }).edges.map((edge) => edge.style?.labelText);

    expect(labels(null, true)).toEqual(["Places", "Contains"]);
    expect(labels(null, false, true)).toEqual(["Places", ""]);
    expect(labels("product", false, true)).toEqual(["", "Contains"]);
    expect(labels("order", false)).toEqual(["Places", ""]);
    expect(labels("product", false)).toEqual(["", "Contains"]);
  });

  it("marks indexed types with a badge", () => {
    const { nodes } = decorate({ indexedIds: new Set(["order"]) });
    expect(nodes.find((node) => node.id === "node:order")?.style?.badges).toHaveLength(1);
    expect(nodes.find((node) => node.id === "node:customer")?.style?.badges).toEqual([]);
  });

  it("measures fixed-size labels in canvas units without changing their raster font size", () => {
    expect(labelScale(0.25)).toBe(4);
    expect(labelScale(1)).toBe(1);
    expect(labelScale(4) * 4).toBe(1);
    const node = decorate({ zoom: 0.25 }).nodes[0];
    const edge = decorate({ zoom: 0.25 }).edges[0];
    expect(node.style).not.toHaveProperty("labelFontSize");
    expect(node.style).not.toHaveProperty("labelOffsetY");
    expect(edge.style).not.toHaveProperty("labelFontSize");
    expect(edge.style).not.toHaveProperty("labelPadding");
  });

  it("names the best-connected types first and leaves out names that would collide", () => {
    // Three types in a row, close enough that neighbouring names collide when zoomed out.
    const row = {
      nodes: [
        { color: "", id: "a", name: "Alpha" },
        { color: "", id: "b", name: "Bravo" },
        { color: "", id: "c", name: "Charlie" },
      ],
      edges: [
        { id: "ab", name: "", sourceId: "a", targetId: "b" },
        { id: "bc", name: "", sourceId: "b", targetId: "c" },
      ],
    };
    const positions = new Map([
      ["a", { id: "a", x: 0, y: 0 }],
      ["b", { id: "b", x: 60, y: 0 }],
      ["c", { id: "c", x: 120, y: 0 }],
    ]);
    const names = (zoom: number, selectedId: string | null = null, nodeLabelsVisible = true) =>
      buildOntologyDecorations({
        graph: row,
        hubId: null,
        positions,
        selectedId,
        indexedIds: new Set(),
        edgeLabelsVisible: false,
        nodeLabelsVisible,
        zoom,
        defaultEdgeName: "relation",
      }).nodes.map((node) => node.style?.labelText);

    // Zoomed in there is room for every name.
    expect(names(1)).toEqual(["Alpha", "Bravo", "Charlie"]);
    // Zoomed out, the middle type has the most relations and keeps its name; never none at all.
    expect(names(0.2)).toEqual(["", "Bravo", ""]);
    // The selection comes first.
    expect(names(0.2, "c")).toEqual(["", "", "Charlie"]);
    // Names switched off: only the selection and its neighbours are named.
    expect(names(1, "a", false)).toEqual(["Alpha", "Bravo", ""]);
  });

  it("places a relation's name where G6 draws it, above the dot for a type related to itself", () => {
    // Between the dots' edges: a larger source pushes the name toward the target.
    expect(
      relationNameAt({ x: 0, y: 0 }, { x: 100, y: 0 }, false, { source: 20, target: 10 }),
    ).toEqual({ x: 55, y: 0 });
    expect(
      relationNameAt({ x: 0, y: 0 }, { x: 0, y: 0 }, true, { source: 10, target: 10 }),
    ).toEqual({ x: 0, y: -25 });
    // The loop's name does not sit on the type's own name, so both are drawn.
    const looped = buildOntologyDecorations({
      graph: {
        nodes: [{ color: "", id: "staff", name: "Staff" }],
        edges: [{ id: "manages", name: "Manages", sourceId: "staff", targetId: "staff" }],
      },
      hubId: null,
      positions: new Map([["staff", { id: "staff", x: 0, y: 0 }]]),
      selectedId: null,
      indexedIds: new Set(),
      edgeLabelsVisible: true,
      zoom: 1,
      defaultEdgeName: "relation",
    });
    expect(looped.nodes[0].style?.labelText).toBe("Staff");
    expect(looped.edges[0].style?.labelText).toBe("Manages");
  });
});
