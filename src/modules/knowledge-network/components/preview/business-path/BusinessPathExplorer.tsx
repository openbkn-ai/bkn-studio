/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  AimOutlined,
  FullscreenExitOutlined,
  FullscreenOutlined,
  SwapOutlined,
} from "@ant-design/icons";
import { Alert, Button, Empty, InputNumber, Popover, Select, Segmented, Spin, Tag } from "antd";
import { useCallback, useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";

import { useRuntimeConfig } from "@/framework/context/use-runtime-config";
import type { KnowledgeNetworkPreviewGraph } from "../../../types/knowledge-network";
import {
  layoutBusinessPaths,
  PATH_GRAPH_NODE_LIMIT,
  projectBusinessPaths,
  withPathContext,
} from "../../../utils/business-path-layout";
import type { BusinessPath, PathQuery } from "../../../utils/business-path-search";
import { OntologyGraphView } from "../OntologyGraphView";
import { typeColors } from "@/modules/knowledge-network/lib/graph-style";
import { spreadParallelEdges } from "../ontology-graph-data";
import { BusinessPathList, type PathDetailTarget } from "./BusinessPathList";
import { BusinessPathDetail } from "./BusinessPathDetail";
import { useBusinessPathExplorer } from "./useBusinessPathExplorer";
import styles from "./BusinessPathExplorer.module.css";

const EMPTY_GRAPH: KnowledgeNetworkPreviewGraph = { nodes: [], edges: [] };
const INITIAL_QUERY: PathQuery = { startId: "", endId: "", direction: "both", viaIds: [] };
const key = "knowledgeNetwork.businessPath";
type ViewMode = "all" | "single" | "context";

type Props = {
  networkId: string;
  preview: KnowledgeNetworkPreviewGraph;
  onExit: () => void;
  maximized: boolean;
  onMaximizedChange: (maximized: boolean) => void;
};

export function BusinessPathExplorer(props: Props) {
  const { currentUser } = useRuntimeConfig();
  const identity = JSON.stringify([
    props.networkId,
    currentUser.id,
    currentUser.permissions,
    currentUser.roles,
  ]);
  return <BusinessPathSession key={identity} {...props} />;
}

function pathWindow(path: BusinessPath, windowIndex: number): BusinessPath {
  const stepStart = windowIndex * (PATH_GRAPH_NODE_LIMIT - 1);
  return {
    ...path,
    nodeIds: path.nodeIds.slice(stepStart, stepStart + PATH_GRAPH_NODE_LIMIT),
    steps: path.steps.slice(stepStart, stepStart + PATH_GRAPH_NODE_LIMIT - 1),
  };
}

function BusinessPathSession({ networkId, preview, onExit, maximized, onMaximizedChange }: Props) {
  const { t } = useTranslation();
  const explorer = useBusinessPathExplorer(networkId);
  const { topology, paths, status, loading, loadError, clearSearch, reload } = explorer;
  const [query, setQuery] = useState(INITIAL_QUERY);
  const [picking, setPicking] = useState<"startId" | "endId">();
  const [mode, setMode] = useState<ViewMode>("all");
  const [selectedId, setSelectedId] = useState<string>();
  const [keyword, setKeyword] = useState("");
  const [sort, setSort] = useState<"asc" | "desc">("asc");
  const [length, setLength] = useState<number>();
  const [page, setPage] = useState(1);
  const [windowIndex, setWindowIndex] = useState(0);
  const [listOpen, setListOpen] = useState(true);
  const [edgeLabelsVisible, setEdgeLabelsVisible] = useState(true);
  const [detail, setDetail] = useState<PathDetailTarget>();
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [modelChanged, setModelChanged] = useState(false);
  useEffect(() => {
    if (!maximized) return;
    const escape = (event: KeyboardEvent) => {
      if (event.key !== "Escape" || event.defaultPrevented || detail) return;
      if (
        event.target instanceof Element &&
        event.target.closest('[role="combobox"][aria-expanded="true"]')
      )
        return;
      if (advancedOpen) {
        setAdvancedOpen(false);
        return;
      }
      onMaximizedChange(false);
    };
    window.addEventListener("keydown", escape);
    return () => window.removeEventListener("keydown", escape);
  }, [maximized, onMaximizedChange, detail, advancedOpen]);

  const graph = topology?.graph ?? EMPTY_GRAPH;
  const colors = useMemo(() => {
    const fullColors = typeColors(graph.nodes);
    for (const [id, color] of typeColors(preview.nodes)) fullColors.set(id, color);
    return fullColors;
  }, [graph, preview]);

  const nameById = useMemo(() => new Map(graph.nodes.map((node) => [node.id, node.name])), [graph]);
  const relationNameById = useMemo(
    () => new Map(graph.edges.map((edge) => [edge.id, edge.name])),
    [graph],
  );
  const options = useMemo(
    () =>
      [...graph.nodes]
        .sort((a, b) => a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
        .map((node) => ({ value: node.id, label: node.name, search: `${node.name} ${node.id}` })),
    [graph],
  );
  const duplicatedNames = useMemo(() => {
    const counts = new Map<string, number>();
    for (const node of graph.nodes) counts.set(node.name, (counts.get(node.name) ?? 0) + 1);
    return new Set([...counts].filter(([, count]) => count > 1).map(([name]) => name));
  }, [graph]);
  const selectOptions = useMemo(
    () =>
      options.map((option) => ({
        ...option,
        label: duplicatedNames.has(option.label)
          ? `${option.label} (${option.value})`
          : option.label,
      })),
    [options, duplicatedNames],
  );
  const valid = Boolean(
    topology &&
    query.startId &&
    query.endId &&
    query.startId !== query.endId &&
    nameById.has(query.startId) &&
    nameById.has(query.endId) &&
    query.viaIds.every((id) => nameById.has(id)) &&
    (query.maxHops === undefined || (Number.isInteger(query.maxHops) && query.maxHops >= 1)),
  );
  const lengths = useMemo(
    () => [...new Set(paths.map((path) => path.steps.length))].sort((a, b) => a - b),
    [paths],
  );
  const filtered = useMemo(() => {
    const normalized = keyword.trim().toLocaleLowerCase();
    return paths
      .filter((path) => {
        if (length !== undefined && path.steps.length !== length) return false;
        return (
          !normalized ||
          path.nodeIds.some((id) =>
            `${nameById.get(id) ?? ""} ${id}`.toLocaleLowerCase().includes(normalized),
          ) ||
          path.steps.some((step) =>
            `${relationNameById.get(step.relationId) ?? ""} ${step.relationId}`
              .toLocaleLowerCase()
              .includes(normalized),
          )
        );
      })
      .sort(
        (a, b) =>
          (sort === "asc" ? a.steps.length - b.steps.length : b.steps.length - a.steps.length) ||
          a.id.localeCompare(b.id),
      );
  }, [paths, keyword, length, sort, nameById, relationNameById]);
  const selectedPath = filtered.find((path) => path.id === selectedId);
  const displayMode = mode === "single" && !selectedPath ? "all" : mode;
  useEffect(() => {
    if (selectedId && !selectedPath) {
      setSelectedId(undefined);
      if (mode === "single") setMode("all");
    }
  }, [selectedId, selectedPath, mode]);

  const activePaths = useMemo(
    () =>
      selectedPath && displayMode !== "all" ? [pathWindow(selectedPath, windowIndex)] : filtered,
    [selectedPath, displayMode, windowIndex, filtered],
  );
  const windowCount = selectedPath
    ? Math.ceil(selectedPath.steps.length / (PATH_GRAPH_NODE_LIMIT - 1))
    : 0;
  const projected = useMemo(() => projectBusinessPaths(graph, activePaths), [graph, activePaths]);

  // Use the freshly authorized topology's records, retaining the overview's visible subset for context.
  const overviewContext = useMemo(() => {
    const ids = new Set(preview.nodes.map((node) => node.id));
    const edgeIds = new Set(preview.edges.map((edge) => edge.id));
    const nodes = graph.nodes.filter((node) => ids.has(node.id));
    const visible = new Set(nodes.map((node) => node.id));
    return {
      nodes,
      edges: graph.edges.filter(
        (edge) => edgeIds.has(edge.id) && visible.has(edge.sourceId) && visible.has(edge.targetId),
      ),
    };
  }, [graph, preview]);
  const showInitial = status === "idle" || (status === "running" && paths.length === 0);
  const displayGraph = useMemo(() => {
    const base = showInitial
      ? overviewContext
      : displayMode === "context"
        ? withPathContext(projected, overviewContext)
        : projected.graph;
    return spreadParallelEdges({
      ...base,
      nodes: base.nodes.map((node) => ({
        ...node,
        color: colors.get(node.id) ?? node.color,
        ...(node.id === query.startId
          ? { marked: true, name: t(`${key}.startNode`, { name: node.name }) }
          : {}),
        ...(node.id === query.endId
          ? { marked: true, name: t(`${key}.endNode`, { name: node.name }) }
          : {}),
      })),
    });
  }, [showInitial, overviewContext, displayMode, projected, query.startId, query.endId, t, colors]);
  const layout = useMemo(
    () =>
      !showInitial && displayMode !== "context" && projected.visiblePaths.length > 0
        ? layoutBusinessPaths(displayGraph, projected.visiblePaths)
        : undefined,
    [showInitial, displayMode, projected.visiblePaths, displayGraph],
  );
  const indexedIds = useMemo(
    () =>
      new Set(
        displayGraph.nodes
          .filter((node) => node.indexStatus?.state === "available")
          .map((node) => node.id),
      ),
    [displayGraph],
  );

  function clearView() {
    setSelectedId(undefined);
    setMode("all");
    setKeyword("");
    setLength(undefined);
    setPage(1);
    setWindowIndex(0);
    setDetail(undefined);
  }

  function changeQuery(next: PathQuery) {
    setQuery({
      ...next,
      viaIds: next.viaIds.filter((id) => id !== next.startId && id !== next.endId),
    });
    clearSearch();
    clearView();
    setPicking(undefined);
  }

  const refresh = useCallback(() => {
    setModelChanged(false);
    setDetail(undefined);
    reload();
    setQuery(INITIAL_QUERY);
    setSelectedId(undefined);
    setMode("all");
    setKeyword("");
    setLength(undefined);
    setPage(1);
    setWindowIndex(0);
  }, [reload]);

  const invalidate = useCallback(() => {
    refresh();
    setModelChanged(true);
  }, [refresh]);

  function start() {
    if (!valid) return;
    setModelChanged(false);
    clearView();
    setPicking(undefined);
    explorer.start(query);
  }

  function onNode(id: string | null) {
    if (!id) return;
    if (picking) {
      const other = picking === "startId" ? query.endId : query.startId;
      if (id !== other) changeQuery({ ...query, [picking]: id });
    } else {
      setDetail({ kind: "object_type", id });
    }
  }

  const resultPage = Math.min(page, Math.max(1, Math.ceil(filtered.length / 20)));
  const selectEndpoint = (field: "startId" | "endId") => (
    <div className={styles.endpoint}>
      <label htmlFor={`business-path-${field}`}>
        {t(`${key}.${field === "startId" ? "start" : "end"}`)}
      </label>
      <Select
        id={`business-path-${field}`}
        showSearch
        allowClear
        disabled={!topology}
        optionFilterProp="search"
        value={query[field] || undefined}
        placeholder={t(`${key}.chooseObject`)}
        options={selectOptions.map((option) => ({
          ...option,
          disabled: option.value === query[field === "startId" ? "endId" : "startId"],
        }))}
        onChange={(value: string | undefined) => changeQuery({ ...query, [field]: value ?? "" })}
      />
      <Button
        icon={<AimOutlined />}
        disabled={!topology}
        aria-pressed={picking === field}
        type={picking === field ? "primary" : "default"}
        title={t(`${key}.pickFromGraph`)}
        aria-label={t(`${key}.${field === "startId" ? "pickStart" : "pickEnd"}`)}
        onClick={() => setPicking((current) => (current === field ? undefined : field))}
      />
    </div>
  );

  return (
    <section
      className={`${styles.card} ${maximized ? styles.maximized : ""}`}
      data-maximized={maximized || undefined}
    >
      <header className={styles.header}>
        <h3>{t(`${key}.title`)}</h3>
        <div className={styles.headerActions}>
          <Button
            icon={maximized ? <FullscreenExitOutlined /> : <FullscreenOutlined />}
            aria-label={t(
              maximized
                ? "knowledgeNetwork.previewRestoreView"
                : "knowledgeNetwork.previewMaximize",
            )}
            aria-pressed={maximized}
            onClick={() => onMaximizedChange(!maximized)}
          />
          <Button onClick={onExit}>{t(`${key}.exit`)}</Button>
        </div>
      </header>
      <div className={styles.conditions}>
        {selectEndpoint("startId")}
        <Button
          className={styles.swap}
          icon={<SwapOutlined />}
          title={t(`${key}.swap`)}
          aria-label={t(`${key}.swap`)}
          disabled={!query.startId || !query.endId}
          onClick={() => changeQuery({ ...query, startId: query.endId, endId: query.startId })}
        />
        {selectEndpoint("endId")}
        <div className={styles.direction}>
          <label htmlFor="business-path-direction">{t(`${key}.direction`)}</label>
          <Select
            id="business-path-direction"
            value={query.direction}
            options={[
              { value: "both", label: t(`${key}.both`) },
              { value: "forward", label: t(`${key}.forwardOnly`) },
            ]}
            onChange={(direction: PathQuery["direction"]) => changeQuery({ ...query, direction })}
          />
        </div>
        <Popover
          trigger="click"
          open={advancedOpen}
          onOpenChange={(open, event) => {
            if (!open && advancedOpen && event?.type === "keydown") event.preventDefault();
            setAdvancedOpen(open);
          }}
          title={t(`${key}.advanced`)}
          content={
            <div className={styles.advanced}>
              <label htmlFor="business-path-max">{t(`${key}.maxHops`)}</label>
              <InputNumber
                id="business-path-max"
                min={1}
                max={Math.max(1, graph.nodes.length - 1)}
                precision={0}
                placeholder={t(`${key}.unlimited`)}
                value={query.maxHops}
                onChange={(value) => changeQuery({ ...query, maxHops: value ?? undefined })}
              />
              <label htmlFor="business-path-via">{t(`${key}.via`)}</label>
              <Select
                id="business-path-via"
                mode="multiple"
                allowClear
                showSearch
                optionFilterProp="search"
                value={query.viaIds}
                options={selectOptions.filter(
                  (option) => option.value !== query.startId && option.value !== query.endId,
                )}
                onChange={(viaIds: string[]) => changeQuery({ ...query, viaIds })}
              />
            </div>
          }
        >
          <Button className={styles.action} disabled={!topology}>
            {t(`${key}.advanced`)}
            {query.maxHops || query.viaIds.length
              ? ` (${Number(Boolean(query.maxHops)) + query.viaIds.length})`
              : ""}
          </Button>
        </Popover>
        <Button
          className={styles.action}
          type="primary"
          disabled={!valid || status === "running"}
          onClick={start}
        >
          {t(`${key}.explore`)}
        </Button>
        {status === "running" && (
          <Button className={styles.action} onClick={explorer.stop}>
            {t(`${key}.stop`)}
          </Button>
        )}
        {(status === "paused" || status === "stopped") && (
          <Button className={styles.action} onClick={explorer.resume}>
            {t(`${key}.continue`)}
          </Button>
        )}
        <Button className={styles.action} onClick={() => changeQuery(INITIAL_QUERY)}>
          {t(`${key}.reset`)}
        </Button>
      </div>
      {modelChanged && (
        <Alert
          type="warning"
          message={t(`${key}.modelChanged`)}
          closable
          onClose={() => setModelChanged(false)}
        />
      )}
      {loadError ? (
        <Alert
          type="error"
          message={t(`${key}.loadError`)}
          action={
            <Button size="small" onClick={refresh}>
              {t(`${key}.reload`)}
            </Button>
          }
        />
      ) : loading ? (
        <div className={styles.loading}>
          <Spin /> {t(`${key}.loading`)}
        </div>
      ) : (
        <>
          <div className={styles.resultBar}>
            <Segmented<ViewMode>
              size="small"
              value={displayMode}
              disabled={paths.length === 0}
              options={[
                { value: "all", label: t(`${key}.all`) },
                { value: "single", label: t(`${key}.single`), disabled: !filtered.length },
                { value: "context", label: t(`${key}.context`) },
              ]}
              onChange={(value) => {
                if (value === "all") setSelectedId(undefined);
                if (value === "single" && !selectedPath) {
                  setSelectedId(filtered[0]?.id);
                  setWindowIndex(0);
                }
                setMode(value);
              }}
            />
            <Button size="small" onClick={() => setListOpen(!listOpen)}>
              {t(`${key}.${listOpen ? "hideList" : "showList"}`)}
            </Button>
            <Button type="link" size="small" onClick={refresh}>
              {t(`${key}.reload`)}
            </Button>
          </div>
          {picking && <div className={styles.hint}>{t(`${key}.pickHint`)}</div>}
          {windowCount > 1 && displayMode !== "all" && (
            <div className={styles.resultBar}>
              <Button
                size="small"
                disabled={windowIndex === 0}
                onClick={() => setWindowIndex(windowIndex - 1)}
              >
                {t(`${key}.previous`)}
              </Button>
              <span>{t(`${key}.window`, { current: windowIndex + 1, total: windowCount })}</span>
              <Button
                size="small"
                disabled={windowIndex + 1 >= windowCount}
                onClick={() => setWindowIndex(windowIndex + 1)}
              >
                {t(`${key}.next`)}
              </Button>
            </div>
          )}
          <div className={`${styles.body} ${!listOpen ? styles.bodyFull : ""}`}>
            <div className={styles.canvas}>
              {displayGraph.nodes.length > 0 ? (
                <OntologyGraphView
                  key={`${showInitial ? "initial" : displayMode}:${displayMode === "single" ? selectedId : ""}:${windowIndex}`}
                  graph={displayGraph}
                  indexedIds={indexedIds}
                  selectedId={null}
                  selectedNodeIds={displayMode === "context" ? projected.nodeIds : undefined}
                  selectedEdgeIds={projected.edgeIds}
                  layoutOverride={layout}
                  pathPresentation={
                    showInitial ? undefined : displayMode === "context" ? "context" : "flow"
                  }
                  edgeLabelsVisible={showInitial ? undefined : edgeLabelsVisible}
                  onEdgeLabelsVisibleChange={showInitial ? undefined : setEdgeLabelsVisible}
                  preserveViewport={!showInitial}
                  responsiveFit
                  hideMaximize
                  onSelect={onNode}
                  onSelectEdge={(id) => setDetail({ kind: "relation_type", id })}
                />
              ) : (
                <Empty
                  image={Empty.PRESENTED_IMAGE_SIMPLE}
                  description={t(
                    `${key}.${activePaths.length ? "graphLimitedEmpty" : paths.length ? "emptyFiltered" : status === "complete" ? "noPaths" : "emptyList"}`,
                  )}
                />
              )}
            </div>
            {listOpen && (
              <BusinessPathList
                paths={filtered}
                total={paths.length}
                selectedPath={selectedPath}
                graph={graph}
                page={resultPage}
                keyword={keyword}
                sort={sort}
                length={length}
                lengths={lengths}
                onKeyword={(value) => {
                  setKeyword(value);
                  setPage(1);
                }}
                onSort={(value) => {
                  setSort(value);
                  setPage(1);
                }}
                onLength={(value) => {
                  setLength(value);
                  setPage(1);
                }}
                onPage={setPage}
                onDetail={setDetail}
                onSelect={(path) => {
                  setSelectedId(path.id);
                  setMode("single");
                  setWindowIndex(0);
                }}
              />
            )}
          </div>
          <footer className={styles.footer} aria-live="polite">
            <Tag
              color={
                status === "complete"
                  ? "green"
                  : status === "error" || status === "limited"
                    ? "orange"
                    : "blue"
              }
            >
              {t(`${key}.status.${status}`, { count: paths.length })}
            </Tag>
            {!showInitial && (
              <span>
                {t(`${key}.graphCount`, {
                  nodes: displayGraph.nodes.length,
                  edges: displayGraph.edges.length,
                })}
              </span>
            )}
            {!showInitial && projected.visiblePaths.length < activePaths.length && (
              <span>
                {t(`${key}.graphLimited`, {
                  shown: projected.visiblePaths.length,
                  total: activePaths.length,
                })}
              </span>
            )}
            {displayMode === "context" && !showInitial && (
              <span>
                {t(`${key}.contextScope`, {
                  nodes: displayGraph.nodes.length,
                  totalNodes: graph.nodes.length,
                  edges: displayGraph.edges.length,
                  totalEdges: graph.edges.length,
                })}
              </span>
            )}
            {topology && (
              <span className={styles.muted}>
                {t(`${key}.loadedAt`, { time: new Date(topology.loadedAt).toLocaleTimeString() })}
              </span>
            )}
          </footer>
        </>
      )}
      {detail && (
        <BusinessPathDetail
          key={`${detail.kind}:${detail.id}`}
          networkId={networkId}
          target={detail}
          onClose={() => setDetail(undefined)}
          onInvalid={invalidate}
        />
      )}
    </section>
  );
}
