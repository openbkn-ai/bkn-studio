/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/** Ontology graph for the modeling preview: colored entity-type nodes and relation edges, with selection and neighbor highlighting. */

import {
  CompressOutlined,
  DownOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  LinkOutlined,
  RetweetOutlined,
  TagOutlined,
  ZoomInOutlined,
  ZoomOutOutlined,
} from "@ant-design/icons";
import { Dropdown } from "antd";
import {
  Suspense,
  lazy,
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";

import { useResolvedTheme } from "@/app/theme/theme-context";
import { readGraphTokens, type GraphTokens } from "@/modules/knowledge-network/lib/graph-style";
import type { KnowledgeNetworkPreviewGraph } from "@/modules/knowledge-network/types/knowledge-network";
import {
  layoutOntologyGraph,
  renderModeOf,
  type OntologyLayoutMode,
  type OntologyLayout,
} from "@/modules/knowledge-network/utils/ontology-graph-layout";

import {
  arrangedGraph,
  buildOntologyDecorations,
  buildOntologyStructure,
} from "./ontology-graph-data";
import type { OntologyCanvasHandle } from "./OntologyG6Canvas";
import styles from "./OntologyGraphView.module.css";

// G6 loads with the graph, not with the page it sits on.
const OntologyG6Canvas = lazy(async () => ({
  default: (await import("./OntologyG6Canvas")).OntologyG6Canvas,
}));

type OntologyGraphViewProps = {
  graph: KnowledgeNetworkPreviewGraph;
  responsiveFit?: boolean;
  /**
   * In a small place: only the button that maximizes it, and all tools once it is. Relation names
   * show where there is room for them.
   */
  compact?: boolean;
  layoutOverride?: OntologyLayout;
  edgeLabelsVisible?: boolean;
  onEdgeLabelsVisibleChange?: (visible: boolean) => void;
  preserveViewport?: boolean;
  hideMaximize?: boolean;
  pathPresentation?: "flow" | "context";
  maximized?: boolean;
  onMaximizedChange?: (maximized: boolean) => void;
  maximizedAction?: ReactNode;
  indexedIds: Set<string>;
  /** Node ID to concept-group ID for logical-group clustering. */
  groupOf?: Map<string, string>;
  /** Group ID to name for boundary labels in logical-group mode. */
  groupNames?: Map<string, string>;
  selectedId: string | null;
  selectedEdgeId?: string;
  selectedNodeIds?: ReadonlySet<string>;
  selectedEdgeIds?: ReadonlySet<string>;
  onSelect: (id: string | null) => void;
  toggleSelectionOnClick?: boolean;
  /** A relation clicked; relations take no clicks without it. */
  onSelectEdge?: (id: string) => void;
  /**
   * A click opens something over the page, such as an editing panel: the graph leaves the
   * maximized view first, or it would cover what opened.
   */
  leaveMaximizedOnSelect?: boolean;
};

/** The first opaque background up from an element: what the graph is drawn on. */
function backgroundBehind(element: HTMLElement | null): string | undefined {
  for (let current = element; current; current = current.parentElement) {
    const color = getComputedStyle(current).backgroundColor;
    if (color && color !== "transparent" && !/rgba\(.*,\s*0\)$/.test(color)) return color;
  }
  return undefined;
}

export function OntologyGraphView({
  graph,
  indexedIds,
  responsiveFit = false,
  compact = false,
  layoutOverride,
  edgeLabelsVisible: edgeLabelsVisibleProp,
  onEdgeLabelsVisibleChange,
  preserveViewport = false,
  hideMaximize = false,
  pathPresentation,
  maximized: maximizedProp,
  onMaximizedChange,
  maximizedAction,
  groupOf,
  groupNames,
  selectedId,
  selectedEdgeId,
  selectedNodeIds,
  selectedEdgeIds,
  onSelect,
  toggleSelectionOnClick = true,
  onSelectEdge,
  leaveMaximizedOnSelect = false,
}: OntologyGraphViewProps) {
  const { t } = useTranslation();
  const theme = useResolvedTheme();
  const [mode, setMode] = useState<OntologyLayoutMode>("force");
  // Relation names are off at first: on a graph of dozens of types they cover it; the selected
  // type's relations are named anyway.
  const [showEdgeLabels, setShowEdgeLabels] = useState(false);
  const [showNodeLabels, setShowNodeLabels] = useState(true);
  const [zoom, setZoom] = useState(1);
  const [tokens, setTokens] = useState<GraphTokens>(() => readGraphTokens());
  const canvasRef = useRef<OntologyCanvasHandle | null>(null);
  const [uncontrolledMaximized, setUncontrolledMaximized] = useState(false);
  const maximized = maximizedProp ?? uncontrolledMaximized;
  const setMaximized = useCallback(
    (value: boolean) => {
      if (maximizedProp === undefined) setUncontrolledMaximized(value);
      onMaximizedChange?.(value);
    },
    [maximizedProp, onMaximizedChange],
  );
  const tools = !compact || maximized;
  const wrapRef = useRef<HTMLDivElement | null>(null);
  /** The colour behind the graph where it sits, kept when it is maximized over the window. */
  const [maximizedBackground, setMaximizedBackground] = useState<string | undefined>(undefined);
  useLayoutEffect(() => {
    if (maximized) setMaximizedBackground(backgroundBehind(wrapRef.current?.parentElement ?? null));
  }, [maximized]);

  // Esc leaves the maximized view; the canvas refits itself to the space it now has.
  useEffect(() => {
    if (!maximized) return undefined;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") setMaximized(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [maximized, setMaximized]);

  const logicalGroupingAvailable = Boolean(groupOf?.size);
  const selectedMode: OntologyLayoutMode =
    mode === "group" && !logicalGroupingAvailable ? "force" : mode;
  const renderMode = layoutOverride
    ? "force"
    : renderModeOf(graph.nodes.length, mode, logicalGroupingAvailable);
  const edgeLabelsVisible = edgeLabelsVisibleProp ?? showEdgeLabels;
  const edgeLabelAction = t(
    edgeLabelsVisible
      ? "knowledgeNetwork.previewHideEdgeLabels"
      : "knowledgeNetwork.previewShowEdgeLabels",
  );

  // The theme's tokens are read after it is applied to the document.
  useEffect(() => {
    setTokens(readGraphTokens());
  }, [theme]);

  // Recompute layout when graph or arrangement changes, not when selecting a node.
  // Previewed relations are drawn where the types already are: showing one moves nothing.
  const arranged = useMemo(() => arrangedGraph(graph), [graph]);
  // The arrangement is deterministic: the same types and relations land in the same places.
  const layout = useMemo(
    () => layoutOverride ?? layoutOntologyGraph(arranged, renderMode, groupOf),
    [arranged, groupOf, renderMode, layoutOverride],
  );
  const ungroupedLabel = t("knowledgeNetwork.previewUngrouped");
  const structure = useMemo(
    () =>
      buildOntologyStructure({
        graph,
        layout,
        renderMode,
        groupOf,
        groupNames,
        tokens,
        ungroupedLabel,
        pathPresentation,
      }),
    [graph, groupNames, groupOf, layout, renderMode, tokens, ungroupedLabel, pathPresentation],
  );
  const defaultEdgeName = t("knowledgeNetwork.defaultEdgeName");
  const decorations = useMemo(
    () =>
      buildOntologyDecorations({
        graph,
        hubId: layout.hubId,
        positions: layout.positions,
        selectedId,
        selectedEdgeId,
        selectedNodeIds,
        selectedEdgeIds,
        fullNodeNames: Boolean(layoutOverride),
        pathPresentation,
        indexedIds,
        markColor: tokens.primary,
        edgeLabelsVisible: edgeLabelsVisible && !compact,
        edgeLabelsWhereRoom: edgeLabelsVisible && compact,
        nodeLabelsVisible: showNodeLabels,
        zoom,
        defaultEdgeName,
      }),
    [
      compact,
      defaultEdgeName,
      edgeLabelsVisible,
      showNodeLabels,
      graph,
      indexedIds,
      layoutOverride,
      pathPresentation,
      tokens.primary,
      layout.hubId,
      layout.positions,
      selectedId,
      selectedEdgeId,
      selectedNodeIds,
      selectedEdgeIds,
      zoom,
    ],
  );

  return (
    <div
      className={`${styles.wrap} ${maximized ? styles.maximized : ""}`}
      data-maximized={maximized || undefined}
      ref={wrapRef}
      style={maximized ? { background: maximizedBackground } : undefined}
    >
      {tools ? (
        <div className={styles.toolbar}>
          {maximized ? maximizedAction : null}
          {!layoutOverride ? (
            <Dropdown
              trigger={["click"]}
              menu={{
                selectedKeys: [selectedMode],
                items: [
                  {
                    key: "force",
                    label: t("knowledgeNetwork.previewLayoutForce"),
                  },
                  { key: "circle", label: t("knowledgeNetwork.previewLayoutCircle") },
                  ...(logicalGroupingAvailable
                    ? [{ key: "group", label: t("knowledgeNetwork.previewLayoutGroup") }]
                    : []),
                ],
                onClick: ({ key }) => setMode(key as OntologyLayoutMode),
              }}
            >
              <button
                type="button"
                className={styles.arrange}
                title={t("knowledgeNetwork.previewRearrange")}
              >
                <RetweetOutlined />
                {selectedMode === "circle"
                  ? t("knowledgeNetwork.previewLayoutCircle")
                  : selectedMode === "group"
                    ? t("knowledgeNetwork.previewLayoutGroup")
                    : t("knowledgeNetwork.previewLayoutForce")}
                <DownOutlined className={styles.arrangeCaret} />
              </button>
            </Dropdown>
          ) : null}
          <button
            type="button"
            className={`${styles.edgeToggle} ${showNodeLabels ? styles.edgeToggleOn : ""}`}
            title={t(
              showNodeLabels
                ? "knowledgeNetwork.previewHideNodeLabels"
                : "knowledgeNetwork.previewShowNodeLabels",
            )}
            aria-pressed={showNodeLabels}
            onClick={() => setShowNodeLabels((value) => !value)}
          >
            <TagOutlined />
          </button>
          <button
            type="button"
            className={`${styles.edgeToggle} ${edgeLabelsVisible ? styles.edgeToggleOn : ""}`}
            title={edgeLabelAction}
            aria-label={edgeLabelAction}
            aria-pressed={edgeLabelsVisible}
            onClick={() => {
              if (edgeLabelsVisibleProp === undefined) setShowEdgeLabels(!edgeLabelsVisible);
              onEdgeLabelsVisibleChange?.(!edgeLabelsVisible);
            }}
          >
            <LinkOutlined />
          </button>
        </div>
      ) : null}
      <Suspense fallback={<div className={styles.graph} />}>
        <OntologyG6Canvas
          ariaLabel={t("knowledgeNetwork.previewCanvas")}
          decorations={decorations}
          maximized={maximized}
          responsiveFit={responsiveFit}
          preserveViewport={preserveViewport}
          pathPresentation={pathPresentation}
          onBlankClick={() => onSelect(null)}
          onNodeClick={(id) => {
            if (leaveMaximizedOnSelect) setMaximized(false);
            const modelId = id.slice("node:".length);
            onSelect(toggleSelectionOnClick && modelId === selectedId ? null : modelId);
          }}
          onEdgeClick={
            onSelectEdge
              ? (id) => {
                  if (leaveMaximizedOnSelect) setMaximized(false);
                  onSelectEdge(id.slice("edge:".length));
                }
              : undefined
          }
          onZoom={setZoom}
          ref={canvasRef}
          structure={structure}
          tokens={tokens}
          totalNodes={graph.nodes.length}
        />
      </Suspense>
      {tools ? (
        <span className={styles.zoomHint}>{t("knowledgeNetwork.previewZoomHint")}</span>
      ) : null}
      <div className={styles.zoomCtl}>
        {tools ? (
          <>
            <button
              type="button"
              onClick={() => canvasRef.current?.zoomBy(1.25)}
              title={t("knowledgeNetwork.previewZoomIn")}
            >
              <ZoomInOutlined />
            </button>
            <button
              type="button"
              onClick={() => canvasRef.current?.zoomBy(0.8)}
              title={t("knowledgeNetwork.previewZoomOut")}
            >
              <ZoomOutOutlined />
            </button>
            <button
              type="button"
              onClick={() => canvasRef.current?.fit()}
              title={t("knowledgeNetwork.previewFitView")}
            >
              <CompressOutlined />
            </button>
          </>
        ) : null}
        {!hideMaximize ? (
          <button
            type="button"
            aria-pressed={maximized}
            onClick={() => setMaximized(!maximized)}
            title={t(
              maximized
                ? "knowledgeNetwork.previewRestoreView"
                : "knowledgeNetwork.previewMaximize",
            )}
          >
            {maximized ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
          </button>
        ) : null}
      </div>
    </div>
  );
}
