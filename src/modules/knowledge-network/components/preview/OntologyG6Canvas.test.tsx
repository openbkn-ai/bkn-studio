/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { GraphData } from "@antv/g6";
import { render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

import { readGraphTokens } from "@/modules/knowledge-network/lib/graph-style";

import { OntologyG6Canvas } from "./OntologyG6Canvas";

type FixedShape = { shape: string };
type Behavior = {
  type: string;
  combo?: FixedShape;
  edge?: FixedShape;
  enable?: boolean | ((event: unknown) => boolean);
  node?: FixedShape;
  preventDefault?: boolean;
};
type Plugin = {
  type: string;
  enable?: (event: unknown) => boolean;
  getContent?: (event: unknown, items: { data?: Record<string, unknown> }[]) => Promise<string>;
};
type Listener = (event: { target: { id: string } }) => void;

// jsdom has no ResizeObserver; the stand-in lets a test report a new size.
const resizeListeners: ((size: { width: number; height: number }) => void)[] = [];
globalThis.ResizeObserver = class {
  constructor(private readonly callback: ResizeObserverCallback) {
    resizeListeners.push((size) =>
      this.callback([{ contentRect: size } as unknown as ResizeObserverEntry], this),
    );
  }
  observe() {}
  disconnect() {}
  unobserve() {}
};
const reportSize = (width: number, height: number) => resizeListeners.at(-1)?.({ width, height });

// G6 cannot draw in jsdom; the stand-in keeps the options and lets a test fire its events.
const created: {
  options: { behaviors: Behavior[]; plugins: Plugin[] };
  listeners: Map<string, Listener>;
  layerRender: ReturnType<typeof vi.fn>;
  resize: ReturnType<typeof vi.fn>;
  fitView: ReturnType<typeof vi.fn>;
  fitCenter: ReturnType<typeof vi.fn>;
  setData: ReturnType<typeof vi.fn>;
  addEdgeData: ReturnType<typeof vi.fn>;
  removeEdgeData: ReturnType<typeof vi.fn>;
}[] = [];
vi.mock("@antv/g6", () => {
  class Graph {
    destroyed = false;
    listeners = new Map<string, Listener>();
    layerRender = vi.fn();
    resize = vi.fn();
    fitView = vi.fn(() => Promise.resolve());
    setData = vi.fn();
    addEdgeData = vi.fn();
    removeEdgeData = vi.fn();
    constructor(options: { behaviors: Behavior[]; plugins: Plugin[] }) {
      created.push({
        options,
        listeners: this.listeners,
        layerRender: this.layerRender,
        resize: this.resize,
        fitView: this.fitView,
        fitCenter: this.fitCenter,
        setData: this.setData,
        addEdgeData: this.addEdgeData,
        removeEdgeData: this.removeEdgeData,
      });
    }
    getCanvas() {
      return { getLayers: () => ({ main: { render: this.layerRender } }) };
    }
    on(event: string, listener: Listener) {
      this.listeners.set(event, listener);
    }
    setNode() {}
    setEdge() {}
    updateNodeData() {}
    updateEdgeData() {}
    render = () => Promise.resolve();
    draw = () => Promise.resolve();
    setElementState = () => Promise.resolve();
    fitCenter = vi.fn(() => Promise.resolve());
    zoomBy = () => Promise.resolve();
    getZoom = () => 1;
    destroy() {
      this.destroyed = true;
    }
  }
  return {
    Graph,
    EdgeEvent: { CLICK: "edge:click" },
    NodeEvent: { CLICK: "node:click" },
    CanvasEvent: { CLICK: "canvas:click" },
    GraphEvent: { AFTER_TRANSFORM: "aftertransform" },
  };
});

const STRUCTURE = { nodes: [], edges: [], combos: [] };
const DECORATIONS = { nodes: [], edges: [], states: {} };
const TOKENS = readGraphTokens();

function canvasElement(
  onNodeClick = vi.fn(),
  maximized = false,
  structure: GraphData = STRUCTURE,
  responsiveFit = false,
) {
  return (
    <OntologyG6Canvas
      ariaLabel="graph"
      maximized={maximized}
      responsiveFit={responsiveFit}
      decorations={DECORATIONS}
      onBlankClick={vi.fn()}
      onNodeClick={onNodeClick}
      onZoom={vi.fn()}
      structure={structure}
      tokens={TOKENS}
      totalNodes={0}
    />
  );
}

function renderCanvas(onNodeClick = vi.fn()) {
  render(canvasElement(onNodeClick));
  return created[created.length - 1];
}

function enableGuard(behavior: Behavior | undefined) {
  if (typeof behavior?.enable !== "function") {
    throw new Error(`${behavior?.type ?? "missing behavior"} must have an enable guard`);
  }
  return behavior.enable;
}

describe("OntologyG6Canvas", () => {
  it("zooms only with Ctrl/⌘ held and leaves a plain wheel to the page", () => {
    const graph = renderCanvas();
    const zoom = graph.options.behaviors.find((behavior) => behavior.type === "zoom-canvas");
    const canZoom = enableGuard(zoom);

    expect(zoom?.preventDefault).toBe(false);
    expect(canZoom({ ctrlKey: false, metaKey: false })).toBe(false);
    expect(canZoom({ ctrlKey: true })).toBe(true);
    expect(canZoom({ metaKey: true })).toBe(true);

    const area = screen.getByRole("img", { name: "graph" });
    const plain = new WheelEvent("wheel", { cancelable: true, deltaY: 10 });
    area.dispatchEvent(plain);
    expect(plain.defaultPrevented).toBe(false);
    const pinch = new WheelEvent("wheel", { cancelable: true, ctrlKey: true, deltaY: 10 });
    area.dispatchEvent(pinch);
    expect(pinch.defaultPrevented).toBe(true);
  });

  it("keeps labels at native screen size instead of raster-scaling their fonts", () => {
    const graph = renderCanvas();
    const fixed = graph.options.behaviors.find((behavior) => behavior.type === "fix-element-size");

    expect(fixed).toMatchObject({
      combo: { shape: "label" },
      edge: { shape: "label" },
      enable: true,
      node: { shape: "label" },
    });
  });

  it("drags types and group boxes, pans on blank canvas, and reports a clicked node", async () => {
    const onNodeClick = vi.fn();
    const graph = renderCanvas(onNodeClick);
    const drag = graph.options.behaviors.find((behavior) => behavior.type === "drag-element");
    const pan = graph.options.behaviors.find((behavior) => behavior.type === "drag-canvas");
    const canDrag = enableGuard(drag);
    const canPan = enableGuard(pan);

    expect(canDrag({ targetType: "node" })).toBe(true);
    expect(canDrag({ targetType: "combo" })).toBe(true);
    expect(canDrag({ targetType: "edge" })).toBe(false);
    expect(canPan({ targetType: "canvas" })).toBe(true);
    expect(canPan({ targetType: "node" })).toBe(false);

    graph.listeners.get("node:click")?.({ target: { id: "order" } });
    await waitFor(() => expect(onNodeClick).toHaveBeenCalledWith("order"));
    // Without an edge handler, clicking a relation does nothing.
    expect(() => graph.listeners.get("edge:click")?.({ target: { id: "places" } })).not.toThrow();
  });

  it("draws a frame after names change, so they do not wait for the next pan", async () => {
    const graph = renderCanvas();
    await waitFor(() => expect(graph.layerRender).toHaveBeenCalled());
  });

  it("keeps the user's view when the space changes, and refits it when maximized", async () => {
    const onNodeClick = vi.fn();
    const { rerender } = render(canvasElement(onNodeClick));
    const graph = created[created.length - 1];
    await waitFor(() => expect(graph.fitView).toHaveBeenCalledTimes(1));
    reportSize(800, 400);

    // The window or the sidebar changes the size: the canvas follows, the view stays.
    reportSize(700, 400);
    await waitFor(() => expect(graph.resize).toHaveBeenCalledWith(700, 400));
    expect(graph.fitView).toHaveBeenCalledTimes(1);

    rerender(canvasElement(onNodeClick, true));
    reportSize(1400, 900);
    await waitFor(() => expect(graph.fitView).toHaveBeenCalledTimes(2));
  });

  it("refits and centers a project graph when the assistant changes the viewport", async () => {
    render(canvasElement(vi.fn(), false, STRUCTURE, true));
    const graph = created[created.length - 1];
    await waitFor(() => expect(graph.fitCenter).toHaveBeenCalled());
    reportSize(800, 520);
    await waitFor(() => expect(graph.resize).toHaveBeenCalledWith(800, 520));
    const fits = graph.fitCenter.mock.calls.length;
    reportSize(580, 520);
    await waitFor(() => expect(graph.fitCenter.mock.calls.length).toBeGreaterThan(fits));
  });

  it("adds and removes edges in place when only edges change, keeping the user's view", async () => {
    const nodes = [
      { id: "a", style: { x: 0, y: 0 } },
      { id: "b", style: { x: 100, y: 0 } },
    ];
    const plain: GraphData = { nodes, edges: [{ id: "ab", source: "a", target: "b" }], combos: [] };
    const previewed: GraphData = {
      nodes: nodes.map((node) => ({ ...node })),
      edges: [...(plain.edges ?? []), { id: "preview:ba", source: "b", target: "a" }],
      combos: [],
    };
    const onNodeClick = vi.fn();
    const { rerender } = render(canvasElement(onNodeClick, false, plain));
    const graph = created[created.length - 1];
    await waitFor(() => expect(graph.fitView).toHaveBeenCalledTimes(1));

    // A previewed relation comes and goes: only that edge is drawn, the view stays.
    rerender(canvasElement(onNodeClick, false, previewed));
    await waitFor(() =>
      expect(graph.addEdgeData).toHaveBeenCalledWith([
        { id: "preview:ba", source: "b", target: "a" },
      ]),
    );
    rerender(canvasElement(onNodeClick, false, plain));
    await waitFor(() => expect(graph.removeEdgeData).toHaveBeenCalledWith(["preview:ba"]));
    expect(graph.setData).toHaveBeenCalledTimes(1);
    expect(graph.fitView).toHaveBeenCalledTimes(1);

    // Another arrangement of the types is drawn anew and fitted.
    rerender(
      canvasElement(onNodeClick, false, {
        ...plain,
        nodes: [nodes[0], { id: "b", style: { x: 200, y: 0 } }],
      }),
    );
    await waitFor(() => expect(graph.fitView).toHaveBeenCalledTimes(2));
    expect(graph.setData).toHaveBeenCalledTimes(2);
  });

  it("names the hovered type in full, escaped, with its concept group", async () => {
    const graph = renderCanvas();
    const tooltip = graph.options.plugins.find((plugin) => plugin.type === "tooltip");

    expect(tooltip?.enable?.({ targetType: "node" })).toBe(true);
    expect(tooltip?.enable?.({ targetType: "edge" })).toBe(false);
    const html = await tooltip?.getContent?.({}, [
      { data: { name: "<采购>订单", group: "采购域" } },
    ]);
    expect(html).toContain("&#60;采购&#62;订单");
    expect(html).toContain("采购域");
  });
});
