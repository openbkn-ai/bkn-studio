/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  CanvasEvent,
  EdgeEvent,
  GraphEvent,
  Graph,
  NodeEvent,
  type GraphData,
  type IElementEvent,
} from "@antv/g6";
import { forwardRef, useEffect, useImperativeHandle, useLayoutEffect, useRef } from "react";

import type { GraphTokens } from "@/modules/knowledge-network/lib/graph-style";
import { ZOOM_MAX, ZOOM_MIN } from "@/modules/knowledge-network/utils/ontology-graph-layout";

import type { OntologyDecorations } from "./ontology-graph-data";
import styles from "./OntologyGraphView.module.css";

/*
 * The ontology graph drawn by G6: the arrangement comes in as positions, G6 draws it and handles
 * dragging, panning and zooming. Loaded on its own, so the overview page does not wait for G6.
 */

export type OntologyCanvasHandle = {
  zoomBy: (ratio: number) => void;
  /** Back to the whole arrangement in view, as when it was first drawn. */
  fit: () => void;
};

export type OntologyG6CanvasProps = {
  structure: GraphData;
  decorations: OntologyDecorations;
  tokens: GraphTokens;
  onNodeClick: (id: string) => void;
  /** A relation clicked; relations take no clicks without it. */
  onEdgeClick?: (id: string) => void;
  onBlankClick: () => void;
  onZoom: (zoom: number) => void;
  /** Maximized over the window: entering or leaving it refits the graph to the new space. */
  maximized?: boolean;
  responsiveFit?: boolean;
  preserveViewport?: boolean;
  pathPresentation?: "flow" | "context";
  /** For tests and diagnostics: object types in the graph. */
  totalNodes: number;
  ariaLabel: string;
};

/** Wheel zoom only with Ctrl/⌘ held (a trackpad pinch sets ctrlKey); a plain wheel scrolls the page. */
function zoomModifierHeld(event: unknown): boolean {
  const keys = event as { ctrlKey?: boolean; metaKey?: boolean };
  return Boolean(keys.ctrlKey || keys.metaKey);
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

/** A type's full name, and its concept group when it has one. */
function tooltipOf(data: Record<string, unknown> | undefined): string {
  const name = typeof data?.name === "string" ? data.name : "";
  const group = typeof data?.group === "string" ? data.group : "";
  return `<div style="font-weight:600">${escapeHtml(name)}</div>${
    group ? `<div style="opacity:0.7;font-size:12px">${escapeHtml(group)}</div>` : ""
  }`;
}

function stateStyles(tokens: GraphTokens, pathPresentation?: "flow" | "context") {
  const pathNode = pathPresentation
    ? { halo: false, stroke: tokens.primary, lineWidth: 2, shadowBlur: 0 }
    : {};
  const pathEdge = pathPresentation
    ? { halo: false, lineWidth: 1.8, labelBackgroundFill: tokens.surface }
    : {};
  return {
    node: {
      selected: {
        halo: true,
        haloLineWidth: 10,
        haloStrokeOpacity: 0.45,
        shadowColor: "rgba(46, 104, 255, 0.28)",
        shadowBlur: 12,
        ...pathNode,
      },
      inactive: { opacity: 0.32 },
    },
    edge: {
      active: {
        stroke: tokens.primary,
        strokeOpacity: 1,
        lineWidth: 2,
        labelFill: tokens.link,
        labelBackgroundFill: tokens.primarySoft,
        labelBackgroundStroke: tokens.primaryBorder,
        ...pathEdge,
      },
      emphasized: {
        strokeOpacity: 1,
        lineWidth: 3,
        labelBackgroundFill: tokens.primarySoft,
        labelBackgroundStroke: tokens.primaryBorder,
        ...pathEdge,
      },
      inactive: { opacity: 0.22 },
    },
  };
}

/**
 * Whether two structures place the same nodes, with the same data, the same way, and name every
 * edge, so their edges can be told apart.
 */
function sameNodes(before: GraphData, after: GraphData): boolean {
  const left = before.nodes ?? [];
  const right = after.nodes ?? [];
  const named = (data: GraphData) => (data.edges ?? []).every((edge) => edge.id !== undefined);
  return (
    named(before) &&
    named(after) &&
    left.length === right.length &&
    left.every((node, index) => JSON.stringify(node) === JSON.stringify(right[index])) &&
    JSON.stringify(before.combos ?? []) === JSON.stringify(after.combos ?? [])
  );
}

/** The edges to add, remove and update to go from one structure to another. */
function edgeChanges(before: GraphData, after: GraphData) {
  const previous = new Map((before.edges ?? []).map((edge) => [String(edge.id), edge]));
  const next = new Map((after.edges ?? []).map((edge) => [String(edge.id), edge]));
  const added = [...next.values()].filter((edge) => !previous.has(String(edge.id)));
  const removed = [...previous.keys()].filter((id) => !next.has(id));
  const changed = [...next.values()].filter((edge) => {
    const old = previous.get(String(edge.id));
    return old !== undefined && JSON.stringify(old) !== JSON.stringify(edge);
  });
  return { added, removed, changed };
}

export const OntologyG6Canvas = forwardRef<OntologyCanvasHandle, OntologyG6CanvasProps>(
  function OntologyG6Canvas(props, ref) {
    const {
      structure,
      decorations,
      tokens,
      totalNodes,
      ariaLabel,
      preserveViewport,
      pathPresentation,
    } = props;
    const containerRef = useRef<HTMLDivElement | null>(null);
    const graphRef = useRef<Graph | null>(null);
    const propsRef = useRef(props);
    propsRef.current = props;
    // G6 calls are asynchronous; each waits for the one before, so a decoration never lands on
    // data that is still being replaced.
    const queueRef = useRef<Promise<unknown>>(Promise.resolve());
    const renderedRef = useRef(false);
    const decorationsRef = useRef(decorations);
    decorationsRef.current = decorations;
    // Set when the graph is maximized or restored, so the resize that follows refits it. Other
    // resizes (the window, the sidebar, the page around it) keep the user's pan and zoom.
    const refitOnResizeRef = useRef(false);
    const maximizedRef = useRef(props.maximized);
    // Before the browser lays out the new size, so the resize it reports already carries the flag.
    useLayoutEffect(() => {
      if (maximizedRef.current === props.maximized) return;
      maximizedRef.current = props.maximized;
      refitOnResizeRef.current = true;
    }, [props.maximized]);

    const enqueue = (task: (graph: Graph) => Promise<unknown>) => {
      queueRef.current = queueRef.current
        .then(() => {
          const graph = graphRef.current;
          return graph && !graph.destroyed ? task(graph) : undefined;
        })
        .catch(() => undefined);
    };

    const applyDecorations = async (graph: Graph, next: OntologyDecorations) => {
      graph.updateNodeData(next.nodes);
      graph.updateEdgeData(next.edges);
      await graph.draw();
      await graph.setElementState(next.states, false);
      // A changed name is not painted until the next frame G6 renders for its own reasons, such
      // as a pan; draw one now so labels appear with the current collision result immediately.
      Object.values(graph.getCanvas().getLayers()).forEach((layer) => layer.render());
    };

    // The whole arrangement in view, shrunk to fit but never magnified past 100%.
    const fit = async (graph: Graph) => {
      await graph.fitView();
      const capped = graph.getZoom() > 1;
      if (capped) await graph.zoomTo(1);
      if (capped || propsRef.current.responsiveFit) await graph.fitCenter();
    };

    useEffect(() => {
      const container = containerRef.current;
      if (!container) return undefined;
      const presentation = propsRef.current.pathPresentation;
      const states = stateStyles(propsRef.current.tokens, presentation);
      const graph = new Graph({
        container,
        padding: propsRef.current.responsiveFit ? 24 : 0,
        animation: false,
        zoomRange: [ZOOM_MIN, ZOOM_MAX],
        data: { nodes: [], edges: [], combos: [] },
        node: { type: "circle", state: states.node },
        // No type of its own: a straight line by default, and a relation drawn apart from
        // another between the same types brings its own curve (an option's type would win).
        edge: { state: states.edge },
        combo: { type: "rect" },
        // The full name on hover: names on the canvas are cut short, or left out when zoomed out.
        plugins: [
          {
            type: "tooltip",
            trigger: "hover",
            enable: (event: { targetType?: string }) =>
              event.targetType === "node" || (Boolean(presentation) && event.targetType === "edge"),
            getContent: (_event: unknown, items: { data?: Record<string, unknown> }[]) =>
              Promise.resolve(tooltipOf(items[0]?.data)),
          },
        ],
        behaviors: [
          {
            type: "drag-canvas",
            enable: (event: { targetType?: string }) =>
              event.targetType === undefined || event.targetType === "canvas",
          },
          // The page scrolls under a plain wheel; the listener below stops it only while zooming.
          { type: "zoom-canvas", preventDefault: false, enable: zoomModifierHeld },
          {
            // Draw labels at their native screen size. Changing labelFontSize to compensate for
            // fit-view zoom makes Canvas rasterize a large glyph through a fractional transform,
            // which blurs names on wide ontology arrangements.
            type: "fix-element-size",
            enable: true,
            node: { shape: "label" },
            edge: { shape: "label" },
            combo: { shape: "label" },
          },
          {
            type: "drag-element",
            animation: false,
            shadow: false,
            dropEffect: "none",
            // A concept group's box drags with every type in it.
            enable: (event: { targetType?: string }) =>
              event.targetType === "node" || event.targetType === "combo",
          },
        ],
      });
      graphRef.current = graph;
      graph.on(NodeEvent.CLICK, (event: IElementEvent) =>
        propsRef.current.onNodeClick(String(event.target.id)),
      );
      graph.on(EdgeEvent.CLICK, (event: IElementEvent) =>
        propsRef.current.onEdgeClick?.(String(event.target.id)),
      );
      graph.on(CanvasEvent.CLICK, () => propsRef.current.onBlankClick());
      // G6 transforms the view while it sets itself up, before its viewport exists; the zoom is
      // read only once the first drawing is done.
      graph.on(GraphEvent.AFTER_TRANSFORM, () => {
        if (renderedRef.current) propsRef.current.onZoom(graph.getZoom());
      });
      const onWheel = (event: WheelEvent) => {
        if (zoomModifierHeld(event)) event.preventDefault();
      };
      container.addEventListener("wheel", onWheel, { passive: false });
      // The canvas follows its container, which also grows and shrinks without the window.
      let lastSize = "";
      const observer = new ResizeObserver(([entry]) => {
        const { width, height } = entry.contentRect;
        const size = `${Math.round(width)}x${Math.round(height)}`;
        if (width === 0 || height === 0 || size === lastSize) return;
        const first = lastSize === "";
        lastSize = size;
        if (first && !propsRef.current.responsiveFit) return;
        const refit = refitOnResizeRef.current || propsRef.current.responsiveFit;
        refitOnResizeRef.current = false;
        enqueue(async (current) => {
          current.resize(width, height);
          if (refit) await fit(current);
        });
      });
      observer.observe(container);
      return () => {
        observer.disconnect();
        container.removeEventListener("wheel", onWheel);
        graphRef.current = null;
        graph.destroy();
      };
    }, []);

    // The structure and theme last drawn: a change of edges only is applied in place.
    const drawnRef = useRef<{ structure: GraphData; tokens: GraphTokens } | null>(null);

    // A new graph, arrangement or theme: redraw from the arranged positions and fit the view.
    // Only edges changed, as when a relation is previewed: add and remove them where the types
    // stand, keeping the reader's pan, zoom and dragged positions.
    useEffect(() => {
      const drawn = drawnRef.current;
      drawnRef.current = { structure, tokens };
      if (drawn && drawn.tokens === tokens && sameNodes(drawn.structure, structure)) {
        enqueue(async (graph) => {
          const { added, removed, changed } = edgeChanges(drawn.structure, structure);
          if (removed.length) graph.removeEdgeData(removed);
          if (added.length) graph.addEdgeData(added);
          if (changed.length) graph.updateEdgeData(changed);
          await applyDecorations(graph, decorationsRef.current);
        });
        return;
      }
      enqueue(async (graph) => {
        const states = stateStyles(tokens, pathPresentation);
        graph.setNode({
          type: "circle",
          state: states.node,
        });
        graph.setEdge({ state: states.edge });
        graph.setData(structure);
        await graph.render();
        renderedRef.current = true;
        await applyDecorations(graph, decorationsRef.current);
        if (!drawn || !preserveViewport) await fit(graph);
      });
    }, [structure, tokens, preserveViewport, pathPresentation]);

    // Selection, zoom level or relation names: update in place, keeping dragged positions.
    useEffect(() => {
      enqueue((graph) => applyDecorations(graph, decorations));
    }, [decorations]);

    useImperativeHandle(ref, () => ({
      zoomBy: (ratio) => enqueue((graph) => graph.zoomBy(ratio)),
      fit: () => enqueue(fit),
    }));

    return (
      <div
        aria-label={ariaLabel}
        className={styles.graph}
        data-total-nodes={totalNodes}
        role="img"
        data-testid="ontology-graph-canvas"
        ref={containerRef}
      />
    );
  },
);
