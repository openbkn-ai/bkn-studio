/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { AimOutlined, ArrowLeftOutlined, ZoomInOutlined, ZoomOutOutlined } from "@ant-design/icons";
import { Alert, Button, Descriptions, Drawer, Pagination, Spin, Tooltip, Typography } from "antd";
import type { PointerEvent as ReactPointerEvent } from "react";
import { useCallback, useEffect, useId, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { extensionSlot } from "@/framework/extension/registry";
import { extractRequestErrorMessage } from "@/framework/request/error-message";
import { KnowledgeNetworkAuthorizationActionLabel } from "@/modules/knowledge-network/components/shared/KnowledgeNetworkAuthorizationActionLabel";
import { ResourcePermissionRequestAction } from "@/modules/knowledge-network/components/shared/ResourcePermissionRequestAction";
import { canRequestResourcePermission } from "@/modules/knowledge-network/components/shared/resource-permission-request";
import type { KnowledgeNetworkGraphSelection } from "@/modules/knowledge-network/lib/knowledge-network-navigation";
import { listKnowledgeNetworkRelationTypePage } from "@/modules/knowledge-network/services/knowledge-network.service";
import type {
  KnowledgeNetworkObjectTypeRecord,
  KnowledgeNetworkRelationTypeRecord,
} from "@/modules/knowledge-network/types/knowledge-network";
import { RelationCardinalityBadge } from "@/modules/knowledge-network/components/relation-type/RelationCardinalityBadge";
import { isDeprecated } from "@/modules/knowledge-network/utils/definition-declarations";
import { hasKnowledgeNetworkRecordOperation } from "@/modules/knowledge-network/utils/record-operations";

import styles from "./ObjectTypeResourceGraph.module.css";
import { parallelRelationOffsets } from "./relation-graph-geometry";

const DEPRECATED_TAG = "knowledgeNetwork.definitionDeclarations.deprecatedTag";

type Point = { x: number; y: number };
type ViewBox = { height: number; width: number; x: number; y: number };
type GraphNeighbor = {
  id: string;
  name: string;
  relations: KnowledgeNetworkRelationTypeRecord[];
};
type ResourceWindow<T> = {
  entries: T[];
  scope: string;
  totalCount?: number;
};

/**
 * What the graph reports as selected. Relations and objects carry their record; any other kind a
 * build with more resources shows (action types, metrics) is reported by identity only.
 */
export type ObjectTypeGraphSelectedResource =
  | { kind: "relation"; value: KnowledgeNetworkRelationTypeRecord }
  | { id: string; kind: "action" | "metric"; version?: number }
  | {
      description: string;
      id: string;
      kind: "object";
      name: string;
      value?: KnowledgeNetworkObjectTypeRecord;
    };

export type ObjectTypeResourceGraphProps = {
  allowAuthorizeObject?: boolean;
  allowDeleteObject?: boolean;
  allowDeleteRelation?: boolean;
  allowEditObject?: boolean;
  /** Read only by a build that also shows the Dynamic Model resources. */
  allowExecuteAction?: boolean;
  /** Read only by a build that also shows the Dynamic Model resources. */
  allowTrialMetric?: boolean;
  backLabel?: string;
  canAuthorizeObject: boolean;
  canModify: boolean;
  canRequestObjectPermission: boolean;
  initialSelectedResource?: KnowledgeNetworkGraphSelection;
  /** Read only by a build that also shows the Dynamic Model resources. */
  metricsAvailable?: boolean;
  networkId: string;
  networkName: string;
  objectType: KnowledgeNetworkObjectTypeRecord;
  objectTypeColors?: Record<string, string | undefined>;
  /** Whether an object type can be edited and deleted here; all can when left out. */
  objectWritable?: (objectTypeId: string) => boolean;
  onAuthorizeObject: (objectType: KnowledgeNetworkObjectTypeRecord) => void;
  onAuthorizeRelation?: (relation: KnowledgeNetworkRelationTypeRecord) => void;
  onBack?: () => void;
  onDeleteObject: (objectType: KnowledgeNetworkObjectTypeRecord) => void;
  onDeleteRelation?: (relation: KnowledgeNetworkRelationTypeRecord) => void;
  onEditObject: (objectTypeId: string) => void;
  onOpenObject: (objectTypeId: string) => void;
  onOpenRelation: (relation: KnowledgeNetworkRelationTypeRecord) => void;
  onOpenRelationMapping?: (relation: KnowledgeNetworkRelationTypeRecord) => void;
  onSelectObject: (objectTypeId: string) => void;
  onSelectedResourceChange?: (resource?: ObjectTypeGraphSelectedResource) => void;
  /**
   * Opens a page of its own and comes back to this graph with that resource selected. Read only by
   * a build that also shows the Dynamic Model resources, which owns their pages.
   */
  openWithReturn?: (path: string, selection: KnowledgeNetworkGraphSelection) => void;
  permissionRequestsEnabled?: boolean;
  refreshVersion: number;
  resourceScope?: "all" | "relations" | "actions";
};

const GRAPH_WIDTH = 1120;
const GRAPH_HEIGHT = 620;
const INITIAL_VIEW: ViewBox = { height: GRAPH_HEIGHT, width: GRAPH_WIDTH, x: 0, y: 0 };
const CENTER: Point = { x: GRAPH_WIDTH / 2, y: GRAPH_HEIGHT / 2 };
const GRAPH_PAGE_SIZE = 30;
const RESOURCE_REQUEST_SIZE = 30;
const MIN_ZOOM = 0.65;
const MAX_ZOOM = 2.5;

function objectNodeColor(objectTypeId: string, configuredColor?: string) {
  if (configuredColor) return configuredColor;
  let hash = 0;
  for (const character of objectTypeId) {
    hash = (hash * 31 + (character.codePointAt(0) ?? 0)) >>> 0;
  }
  return `hsl(${Math.round((hash * 137.508) % 360)} 68% 48%)`;
}

function truncate(value: string, max = 14) {
  const chars = Array.from(value);
  return chars.length > max ? `${chars.slice(0, max - 1).join("")}…` : value;
}

function relationLabelWidth(name: string) {
  return Math.min(
    220,
    Math.max(
      92,
      Array.from(truncate(name, 14)).reduce(
        (width, character) => width + (character.codePointAt(0)! > 127 ? 12 : 7),
        24,
      ),
    ),
  );
}

function spreadAngles(count: number, start: number, end: number) {
  if (count <= 1) return [(start + end) / 2];
  return Array.from({ length: count }, (_, index) => start + ((end - start) * index) / (count - 1));
}

function polar(angle: number, radiusX: number, radiusY: number, center = CENTER): Point {
  return {
    x: center.x + Math.cos(angle) * radiusX,
    y: center.y + Math.sin(angle) * radiusY,
  };
}

type RelationRing = {
  capacity: number;
  radiusX: number;
  radiusY: number;
};

const RELATION_RINGS: RelationRing[] = [
  { capacity: 12, radiusX: 470, radiusY: 250 },
  { capacity: 10, radiusX: 350, radiusY: 185 },
  { capacity: 8, radiusX: 235, radiusY: 120 },
];

function activeRelationRings(count: number) {
  if (count <= RELATION_RINGS[0].capacity) return RELATION_RINGS.slice(0, 1);
  if (count <= RELATION_RINGS[0].capacity + RELATION_RINGS[1].capacity) {
    return RELATION_RINGS.slice(0, 2);
  }
  return RELATION_RINGS;
}

function layoutRelations(neighbors: GraphNeighbor[], overview: boolean, center = CENTER) {
  const positions = new Map<string, Point>();
  let neighborIndex = 0;
  activeRelationRings(neighbors.length).forEach((ring, ringIndex) => {
    const ringNeighbors = neighbors.slice(neighborIndex, neighborIndex + ring.capacity);
    neighborIndex += ringNeighbors.length;
    if (ringNeighbors.length === 0) return;
    const angles = overview
      ? spreadAngles(ringNeighbors.length, Math.PI * 0.7, Math.PI * 1.3)
      : ringNeighbors.length === 1
        ? [ringIndex === 0 ? 0 : Math.PI]
        : Array.from(
            { length: ringNeighbors.length },
            (_, index) =>
              -Math.PI / 2 +
              (ringIndex * Math.PI) / Math.max(1, ringNeighbors.length) +
              (index * Math.PI * 2) / ringNeighbors.length,
          );
    ringNeighbors.forEach((neighbor, index) => {
      positions.set(
        `neighbor:${neighbor.id}`,
        polar(angles[index] ?? Math.PI, ring.radiusX, ring.radiusY, center),
      );
    });
  });
  return positions;
}

function relationGeometry(
  center: Point,
  neighbor: Point,
  outgoing: boolean,
  parallelOffset: number,
) {
  const dx = neighbor.x - center.x;
  const dy = neighbor.y - center.y;
  const distance = Math.hypot(dx, dy) || 1;
  const unitX = dx / distance;
  const unitY = dy / distance;
  const nearCenter = { x: center.x + unitX * 32, y: center.y + unitY * 32 };
  const nearNeighbor = { x: neighbor.x - unitX * 24, y: neighbor.y - unitY * 24 };
  const from = outgoing ? nearCenter : nearNeighbor;
  const to = outgoing ? nearNeighbor : nearCenter;
  const control = {
    x: (from.x + to.x) / 2 - unitY * parallelOffset,
    y: (from.y + to.y) / 2 + unitX * parallelOffset,
  };
  return {
    control,
    from,
    label: {
      x: (from.x + to.x + control.x * 2) / 4,
      y: (from.y + to.y + control.y * 2) / 4,
    } satisfies Point,
    to,
  };
}

function RelationObjectTypeResourceGraph({
  allowAuthorizeObject = true,
  allowDeleteObject = true,
  allowDeleteRelation = false,
  allowEditObject = true,
  backLabel,
  canAuthorizeObject,
  canModify,
  canRequestObjectPermission,
  initialSelectedResource,
  networkId,
  networkName,
  objectType,
  objectTypeColors = {},
  objectWritable,
  onEditObject,
  onAuthorizeObject,
  onAuthorizeRelation,
  onBack,
  onDeleteObject,
  onDeleteRelation,
  onOpenObject,
  onOpenRelation,
  onOpenRelationMapping,
  onSelectObject,
  onSelectedResourceChange,
  permissionRequestsEnabled = false,
  refreshVersion,
}: ObjectTypeResourceGraphProps) {
  const { t } = useTranslation();
  const graphId = useId().replaceAll(":", "");
  const svgRef = useRef<SVGSVGElement | null>(null);
  const dragRef = useRef<
    | { key: string; lastX: number; lastY: number; moved: boolean; type: "node" }
    | { lastX: number; lastY: number; moved: boolean; type: "canvas" }
    | null
  >(null);
  const suppressClickRef = useRef(false);
  const restoredSelectionKeyRef = useRef("");
  const relationWindowRef = useRef<ResourceWindow<KnowledgeNetworkRelationTypeRecord>>({
    entries: [],
    scope: "",
  });
  const [relationPage, setRelationPage] = useState(1);
  const [relations, setRelations] = useState<KnowledgeNetworkRelationTypeRecord[]>([]);
  const [loading, setLoading] = useState(true);
  const [totalRelations, setTotalRelations] = useState(0);
  const [error, setError] = useState<string>();
  const [reloadVersion, setReloadVersion] = useState(0);
  const [selected, setSelected] = useState<ObjectTypeGraphSelectedResource>();
  const [view, setView] = useState<ViewBox>(INITIAL_VIEW);
  const [nodePositions, setNodePositions] = useState<Record<string, Point>>({});

  useEffect(() => {
    setError(undefined);
    setRelations([]);
    setTotalRelations(0);
    setRelationPage(1);
    setSelected(undefined);
    setNodePositions({});
    setView(INITIAL_VIEW);
  }, [networkId, objectType.id, refreshVersion, reloadVersion]);

  useEffect(() => {
    let active = true;
    const requestScope = `${networkId}\0${objectType.id}\0${refreshVersion}\0${reloadVersion}`;
    if (relationWindowRef.current.scope !== requestScope) {
      relationWindowRef.current = { entries: [], scope: requestScope };
    }
    const window = relationWindowRef.current;
    const pageStart = (relationPage - 1) * GRAPH_PAGE_SIZE;
    const pageEnd = pageStart + GRAPH_PAGE_SIZE;
    setLoading(true);
    setError(undefined);
    void (async () => {
      while (
        window.entries.length < pageEnd &&
        (window.totalCount === undefined || window.entries.length < window.totalCount)
      ) {
        const result = await listKnowledgeNetworkRelationTypePage(networkId, {
          boundObjectTypeId: objectType.id,
          direction: "asc",
          limit: RESOURCE_REQUEST_SIZE,
          offset: window.entries.length,
          sort: "name",
        });
        if (!active) return;
        window.totalCount = result.totalCount;
        window.entries.push(...result.entries);
        if (result.entries.length === 0) break;
      }
      if (!active) return;
      const totalCount = window.totalCount ?? 0;
      const maxPage = Math.max(1, Math.ceil(totalCount / GRAPH_PAGE_SIZE));
      setTotalRelations(totalCount);
      if (relationPage > maxPage) {
        setRelationPage(maxPage);
        return;
      }
      setRelations(window.entries.slice(pageStart, pageEnd));
    })()
      .catch((nextError: unknown) => {
        if (!active) return;
        setRelations([]);
        if (window.totalCount === undefined) setTotalRelations(0);
        setError(extractRequestErrorMessage(nextError));
      })
      .finally(() => {
        if (active) setLoading(false);
      });
    return () => {
      active = false;
    };
  }, [networkId, objectType.id, refreshVersion, relationPage, reloadVersion]);

  useEffect(() => {
    if (loading) return;
    if (initialSelectedResource) {
      const restoreKey = `${objectType.id}:${initialSelectedResource.kind}:${initialSelectedResource.id}:${initialSelectedResource.version ?? ""}`;
      if (restoredSelectionKeyRef.current !== restoreKey) return;
    }
    onSelectedResourceChange?.(selected);
  }, [initialSelectedResource, loading, objectType.id, onSelectedResourceChange, selected]);

  const relationGroups = useMemo(() => {
    const groups = new Map<string, GraphNeighbor>();
    relations.forEach((relation) => {
      const outgoing = relation.sourceObjectTypeId === objectType.id;
      const id = outgoing ? relation.targetObjectTypeId : relation.sourceObjectTypeId;
      const name = outgoing ? relation.targetObjectTypeName : relation.sourceObjectTypeName;
      const group = groups.get(id) ?? { id, name, relations: [] };
      group.relations.push(relation);
      groups.set(id, group);
    });
    return [...groups.values()];
  }, [objectType.id, relations]);
  const ownerDeprecated = isDeprecated(objectType);

  useEffect(() => {
    if (loading || !initialSelectedResource) return;
    const restoreKey = `${objectType.id}:${initialSelectedResource.kind}:${initialSelectedResource.id}:${initialSelectedResource.version ?? ""}`;
    if (restoredSelectionKeyRef.current === restoreKey) return;
    restoredSelectionKeyRef.current = restoreKey;

    if (initialSelectedResource.kind === "object") {
      if (initialSelectedResource.id === objectType.id) {
        setSelected({
          description: objectType.description,
          id: objectType.id,
          kind: "object",
          name: objectType.name,
          value: objectType,
        });
      }
      return;
    }
    if (initialSelectedResource.kind === "relation") {
      const relation = relations.find((item) => item.id === initialSelectedResource.id);
      if (relation) setSelected({ kind: "relation", value: relation });
    }
  }, [initialSelectedResource, loading, objectType, relations]);

  const visibleResourceCount = relations.length;
  const emptyMessageKey = "knowledgeNetwork.objectTypeGraphRelationsEmpty";
  const graphHeight = GRAPH_HEIGHT;
  const graphWidth = GRAPH_WIDTH;

  const relationPositions = useMemo(
    () => layoutRelations(relationGroups, false, CENTER),
    [relationGroups],
  );
  const basePositions = useMemo(() => {
    const result = new Map<string, Point>();
    result.set("owner", CENTER);
    relationPositions.forEach((point, key) => result.set(key, point));
    return result;
  }, [relationPositions]);

  const position = (key: string) => nodePositions[key] ?? basePositions.get(key) ?? CENTER;
  const ownerPosition = position("owner");
  const occupiedRelationNodes: Array<{ height: number; width: number; x: number; y: number }> = [
    { height: 80, width: 112, x: ownerPosition.x, y: ownerPosition.y + 12 },
    ...relationGroups.map((neighbor) => {
      const neighborPosition = position(`neighbor:${neighbor.id}`);
      return { height: 64, width: 100, x: neighborPosition.x, y: neighborPosition.y + 12 };
    }),
  ];
  const occupiedRelationLabels: Array<{ height: number; width: number; x: number; y: number }> = [];
  const relationGeometries = new Map(
    relationGroups.flatMap((neighbor) => {
      const neighborPosition = position(`neighbor:${neighbor.id}`);
      const dx = neighborPosition.x - ownerPosition.x;
      const dy = neighborPosition.y - ownerPosition.y;
      const distance = Math.hypot(dx, dy) || 1;
      const unitX = dx / distance;
      const unitY = dy / distance;
      const parallelOffsets = parallelRelationOffsets(
        neighbor.relations.map((relation) => relationLabelWidth(relation.name)),
        unitX,
        unitY,
      );
      return neighbor.relations.map((relation, relationIndex) => {
        const parallelOffset = parallelOffsets[relationIndex];
        const baseGeometry = relationGeometry(
          ownerPosition,
          neighborPosition,
          relation.sourceObjectTypeId === objectType.id,
          parallelOffset,
        );
        const width = relationLabelWidth(relation.name);
        const candidates = [
          baseGeometry.label,
          ...[0, -35, 35, -70, 70, -105, 105, -140, 140, -175, 175, -210, 210].flatMap((along) =>
            [0, 36, -36, 72, -72, 108, -108, 144, -144].map((perpendicular) => ({
              x: baseGeometry.label.x + unitX * along - unitY * perpendicular,
              y: baseGeometry.label.y + unitY * along + unitX * perpendicular,
            })),
          ),
        ];
        const isInsideGraph = (candidate: Point) =>
          candidate.x - width / 2 >= 0 &&
          candidate.x + width / 2 <= graphWidth &&
          candidate.y - 14 >= 0 &&
          candidate.y + 14 <= graphHeight;
        const doesNotOverlap = (
          candidate: Point,
          occupiedItems: Array<{ height: number; width: number; x: number; y: number }>,
        ) =>
          occupiedItems.every(
            (occupied) =>
              Math.abs(candidate.x - occupied.x) >= (width + occupied.width) / 2 ||
              Math.abs(candidate.y - occupied.y) >= (28 + occupied.height) / 2,
          );
        const label =
          candidates.find(
            (candidate) =>
              isInsideGraph(candidate) &&
              doesNotOverlap(candidate, occupiedRelationLabels) &&
              doesNotOverlap(candidate, occupiedRelationNodes),
          ) ??
          candidates.find(
            (candidate) =>
              isInsideGraph(candidate) && doesNotOverlap(candidate, occupiedRelationLabels),
          ) ??
          baseGeometry.label;
        occupiedRelationLabels.push({ height: 28, width, ...label });
        return [relation.id, { ...baseGeometry, label }] as const;
      });
    }),
  );

  const zoomBy = useCallback(
    (factor: number) => {
      setView((current) => {
        const width = Math.min(
          graphWidth / MIN_ZOOM,
          Math.max(graphWidth / MAX_ZOOM, current.width / factor),
        );
        const height = (width / graphWidth) * graphHeight;
        return {
          height,
          width,
          x: current.x + (current.width - width) / 2,
          y: current.y + (current.height - height) / 2,
        };
      });
    },
    [graphHeight, graphWidth],
  );

  useEffect(() => {
    const svg = svgRef.current;
    if (!svg) return undefined;
    const onWheel = (event: WheelEvent) => {
      event.preventDefault();
      zoomBy(event.deltaY < 0 ? 1.12 : 0.89);
    };
    svg.addEventListener("wheel", onWheel, { passive: false });
    return () => svg.removeEventListener("wheel", onWheel);
  }, [zoomBy]);

  const graphDelta = (clientX: number, clientY: number, lastX: number, lastY: number) => {
    const bounds = svgRef.current?.getBoundingClientRect();
    if (!bounds?.width || !bounds.height) return { x: 0, y: 0 };
    return {
      x: ((clientX - lastX) / bounds.width) * view.width,
      y: ((clientY - lastY) / bounds.height) * view.height,
    };
  };

  const onPointerMove = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (!drag) return;
    const delta = graphDelta(event.clientX, event.clientY, drag.lastX, drag.lastY);
    if (Math.abs(delta.x) + Math.abs(delta.y) > 1) drag.moved = true;
    drag.lastX = event.clientX;
    drag.lastY = event.clientY;
    if (drag.type === "canvas") {
      setView((current) => ({ ...current, x: current.x - delta.x, y: current.y - delta.y }));
    } else {
      setNodePositions((current) => {
        const currentPosition = current[drag.key] ?? basePositions.get(drag.key) ?? CENTER;
        return {
          ...current,
          [drag.key]: { x: currentPosition.x + delta.x, y: currentPosition.y + delta.y },
        };
      });
    }
  };

  const finishDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    const drag = dragRef.current;
    if (drag?.moved) {
      suppressClickRef.current = true;
      window.setTimeout(() => {
        suppressClickRef.current = false;
      }, 0);
    }
    dragRef.current = null;
    if (event.currentTarget.hasPointerCapture?.(event.pointerId))
      event.currentTarget.releasePointerCapture?.(event.pointerId);
  };

  const startCanvasDrag = (event: ReactPointerEvent<SVGSVGElement>) => {
    if (event.button !== 0 || (event.target as Element).closest("[data-graph-node='true']")) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = { lastX: event.clientX, lastY: event.clientY, moved: false, type: "canvas" };
  };

  const startNodeDrag = (
    event: ReactPointerEvent<SVGElement>,
    key: string,
    initialPosition?: Point,
  ) => {
    if (event.button !== 0) return;
    event.stopPropagation();
    if (initialPosition) {
      setNodePositions((current) =>
        current[key] ? current : { ...current, [key]: initialPosition },
      );
    }
    const captureTarget = event.target instanceof Element ? event.target : event.currentTarget;
    captureTarget.setPointerCapture?.(event.pointerId);
    dragRef.current = {
      key,
      lastX: event.clientX,
      lastY: event.clientY,
      moved: false,
      type: "node",
    };
  };

  const activate = (callback: () => void) => {
    if (suppressClickRef.current) {
      suppressClickRef.current = false;
      return;
    }
    callback();
  };

  const selectCurrentObject = () => {
    setSelected({
      description: objectType.description,
      id: objectType.id,
      kind: "object",
      name: objectType.name,
      value: objectType,
    });
  };

  const openSelected = () => {
    if (!selected) return;
    if (selected.kind === "object") onOpenObject(selected.id);
    if (selected.kind === "relation") onOpenRelation(selected.value);
  };

  const editSelected = () => {
    if (!selected) return;
    if (selected.kind === "object") onEditObject(selected.id);
  };

  const canEditSelected =
    selected?.kind === "object" &&
    allowEditObject &&
    canModify &&
    selected.value !== undefined &&
    (objectWritable?.(selected.id) ?? true) &&
    hasKnowledgeNetworkRecordOperation(selected.value, "modify");
  const selectedObjectRecord =
    selected?.kind === "object" && selected.value ? selected.value : undefined;
  const canAuthorizeSelectedObject =
    allowAuthorizeObject &&
    selectedObjectRecord !== undefined &&
    canAuthorizeObject &&
    hasKnowledgeNetworkRecordOperation(selectedObjectRecord, "view_detail");
  const canDeleteSelectedObject =
    allowDeleteObject &&
    selectedObjectRecord !== undefined &&
    (objectWritable?.(selectedObjectRecord.id) ?? true) &&
    hasKnowledgeNetworkRecordOperation(selectedObjectRecord, "delete");
  const selectedRelation = selected?.kind === "relation" ? selected.value : undefined;
  const canMapSelectedRelation =
    selectedRelation !== undefined &&
    onOpenRelationMapping !== undefined &&
    hasKnowledgeNetworkRecordOperation(selectedRelation, "modify");
  const canAuthorizeSelectedRelation =
    selectedRelation !== undefined &&
    onAuthorizeRelation !== undefined &&
    canAuthorizeObject &&
    hasKnowledgeNetworkRecordOperation(selectedRelation, "view_detail");
  const canDeleteSelectedRelation =
    allowDeleteRelation &&
    selectedRelation !== undefined &&
    onDeleteRelation !== undefined &&
    hasKnowledgeNetworkRecordOperation(selectedRelation, "delete");
  const canRequestSelectedRelationPermission =
    selectedRelation !== undefined &&
    canRequestResourcePermission(
      "relation_type",
      selectedRelation.operations,
      permissionRequestsEnabled,
    );
  const selectedTitle = selected
    ? selected.kind === "object"
      ? selected.name
      : selected.kind === "relation"
        ? selected.value.name
        : ""
    : "";
  const selectedDescription = selected
    ? selected.kind === "object"
      ? selected.description
      : selected.kind === "relation"
        ? selected.value.description
        : ""
    : "";
  const selectedIdentifier = selected
    ? selected.kind === "object"
      ? selected.id
      : selected.kind === "relation"
        ? selected.value.id
        : ""
    : "";
  const selectedTypeLabel = selected
    ? selected.kind === "object"
      ? t("knowledgeNetwork.objectTypeGraphObjectNode")
      : t("knowledgeNetwork.objectTypeGraphRelationNode")
    : "";
  const selectedDrawerTitle = selected
    ? selected.kind === "object"
      ? t("knowledgeNetwork.objectTypeGraphObjectDetail")
      : t("knowledgeNetwork.objectTypeGraphRelationDetail")
    : t("knowledgeNetwork.objectTypeGraphResourceDetail");
  const drawerSelection =
    selected?.kind === "action" || selected?.kind === "metric" ? undefined : selected;

  return (
    <div className={styles.root}>
      <div className={styles.toolbar}>
        <div className={styles.toolbarIdentity}>
          {onBack ? (
            <Tooltip title={backLabel}>
              <Button
                aria-label={backLabel}
                icon={<ArrowLeftOutlined />}
                onClick={onBack}
                size="small"
                type="text"
              />
            </Tooltip>
          ) : null}
          <strong title={objectType.name}>{objectType.name}</strong>
        </div>
        <div className={styles.toolbarControls}>
          <span className={styles.toolbarSummary}>
            {t("knowledgeNetwork.objectTypeGraphRelationCount", {
              count: loading ? "…" : totalRelations,
            })}
          </span>
          {totalRelations > GRAPH_PAGE_SIZE ? (
            <Pagination
              current={relationPage}
              onChange={(page) => {
                setRelationPage(page);
                setSelected(undefined);
                setNodePositions({});
                setView(INITIAL_VIEW);
              }}
              pageSize={GRAPH_PAGE_SIZE}
              showSizeChanger={false}
              simple
              size="small"
              total={totalRelations}
            />
          ) : null}
        </div>
      </div>

      {error ? (
        <Alert
          action={
            <Button onClick={() => setReloadVersion((value) => value + 1)}>
              {t("common.retry")}
            </Button>
          }
          description={error}
          message={t("knowledgeNetwork.objectTypeGraphLoadError")}
          showIcon
          type="error"
        />
      ) : null}

      <div className={styles.canvas}>
        <Spin spinning={loading}>
          <svg
            aria-label={t("knowledgeNetwork.objectTypeGraphAriaLabel", { name: objectType.name })}
            className={styles.svg}
            onPointerCancel={finishDrag}
            onPointerDown={startCanvasDrag}
            onPointerMove={onPointerMove}
            onPointerUp={finishDrag}
            ref={svgRef}
            role="img"
            preserveAspectRatio="xMidYMid meet"
            viewBox={`${view.x} ${view.y} ${view.width} ${view.height}`}
          >
            <defs>
              <pattern height="28" id={`${graphId}-grid`} patternUnits="userSpaceOnUse" width="28">
                <circle className={styles.gridDot} cx="1" cy="1" r="1" />
              </pattern>
              <marker
                id={`${graphId}-arrow`}
                markerHeight="7"
                markerWidth="7"
                orient="auto"
                refX="6"
                refY="3.5"
              >
                <path d="M 0 0 L 7 3.5 L 0 7 z" />
              </marker>
            </defs>
            <rect
              fill={`url(#${graphId}-grid)`}
              height={graphHeight * 5}
              width={graphWidth * 5}
              x={-graphWidth * 2}
              y={-graphHeight * 2}
            />

            {relationGroups.map((neighbor) => {
              const neighborKey = `neighbor:${neighbor.id}`;
              const neighborPosition = position(neighborKey);
              return (
                <g key={neighbor.id}>
                  {neighbor.relations.map((relation) => {
                    const geometry = relationGeometries.get(relation.id);
                    if (!geometry) return null;
                    const relationName = truncate(relation.name, 14);
                    const labelWidth = relationLabelWidth(relation.name);
                    const deprecated = isDeprecated({
                      declarations: relation.definitionDeclarations,
                    });
                    return (
                      <g
                        className={deprecated ? styles.deprecatedRelation : undefined}
                        data-deprecated={deprecated || undefined}
                        key={relation.id}
                      >
                        <path
                          className={styles.relationEdge}
                          d={`M ${geometry.from.x} ${geometry.from.y} Q ${geometry.control.x} ${geometry.control.y} ${geometry.to.x} ${geometry.to.y}`}
                          data-graph-edge="relation"
                          data-source-object-type-id={relation.sourceObjectTypeId}
                          data-target-object-type-id={relation.targetObjectTypeId}
                          markerEnd={`url(#${graphId}-arrow)`}
                        />
                        <g
                          aria-label={`${t("knowledgeNetwork.objectTypeGraphRelationNode")} ${relation.name}`}
                          className={styles.relationNode}
                          data-graph-node="true"
                          onClick={() =>
                            activate(() => setSelected({ kind: "relation", value: relation }))
                          }
                          onKeyDown={(event) => {
                            if (event.key === "Enter" || event.key === " ")
                              setSelected({ kind: "relation", value: relation });
                          }}
                          role="button"
                          tabIndex={0}
                          transform={`translate(${geometry.label.x} ${geometry.label.y})`}
                        >
                          <rect
                            height="28"
                            rx="14"
                            width={labelWidth}
                            x={-labelWidth / 2}
                            y="-14"
                          />
                          <text dy="4" textAnchor="middle">
                            {relationName}
                          </text>
                          <title>
                            {deprecated ? `${relation.name} · ${t(DEPRECATED_TAG)}` : relation.name}
                          </title>
                        </g>
                      </g>
                    );
                  })}
                  <g
                    aria-label={`${t("knowledgeNetwork.objectTypeGraphObjectNode")} ${neighbor.name}`}
                    className={styles.neighborNode}
                    data-graph-node="true"
                    onClick={() => activate(() => onSelectObject(neighbor.id))}
                    onKeyDown={(event) => {
                      if (event.key !== "Enter" && event.key !== " ") return;
                      onSelectObject(neighbor.id);
                    }}
                    onPointerDown={(event) => startNodeDrag(event, neighborKey)}
                    role="button"
                    tabIndex={0}
                    transform={`translate(${neighborPosition.x} ${neighborPosition.y})`}
                  >
                    <circle
                      r="20"
                      style={{
                        fill: objectNodeColor(neighbor.id, objectTypeColors[neighbor.id]),
                      }}
                    />
                    <text className={styles.nodeLabel} textAnchor="middle" y="40">
                      {truncate(neighbor.name)}
                    </text>
                    <title>{neighbor.name}</title>
                  </g>
                </g>
              );
            })}

            <g
              aria-label={`${t("knowledgeNetwork.objectTypeGraphCurrentObject")} ${objectType.name}`}
              className={
                ownerDeprecated ? `${styles.ownerNode} ${styles.deprecatedOwner}` : styles.ownerNode
              }
              data-deprecated={ownerDeprecated || undefined}
              data-graph-node="true"
              onClick={() => activate(selectCurrentObject)}
              onKeyDown={(event) => {
                if (event.key !== "Enter" && event.key !== " ") return;
                selectCurrentObject();
              }}
              onPointerDown={(event) => startNodeDrag(event, "owner")}
              role="button"
              tabIndex={0}
              transform={`translate(${ownerPosition.x} ${ownerPosition.y})`}
            >
              <circle r="28" style={{ fill: objectNodeColor(objectType.id, objectType.color) }} />
              <text className={styles.ownerLabel} textAnchor="middle" y="50">
                {truncate(objectType.name, 18)}
              </text>
              <title>
                {ownerDeprecated ? `${objectType.name} · ${t(DEPRECATED_TAG)}` : objectType.name}
              </title>
            </g>
          </svg>
        </Spin>

        <div aria-label={t("knowledgeNetwork.objectTypeGraphLegend")} className={styles.legend}>
          <strong>{t("knowledgeNetwork.objectTypeGraphLegend")}</strong>
          <span className={styles.currentObjectLegend}>
            {t("knowledgeNetwork.objectTypeGraphCurrentObject")}
          </span>
          <span className={styles.relatedObjectLegend}>
            {t("knowledgeNetwork.objectTypeGraphLegendRelatedObject")}
          </span>
          <span className={styles.relationLegend}>
            {t("knowledgeNetwork.objectTypeGraphLegendRelation")}
          </span>
        </div>

        {!loading && visibleResourceCount === 0 && !error ? (
          <div className={styles.emptyHint} role="status">
            {t(emptyMessageKey)}
          </div>
        ) : null}

        <div className={styles.zoomControls}>
          <Tooltip title={t("knowledgeNetwork.objectTypeGraphZoomIn")}>
            <Button
              aria-label={t("knowledgeNetwork.objectTypeGraphZoomIn")}
              icon={<ZoomInOutlined />}
              onClick={() => zoomBy(1.25)}
            />
          </Tooltip>
          <Tooltip title={t("knowledgeNetwork.objectTypeGraphZoomOut")}>
            <Button
              aria-label={t("knowledgeNetwork.objectTypeGraphZoomOut")}
              icon={<ZoomOutOutlined />}
              onClick={() => zoomBy(0.8)}
            />
          </Tooltip>
          <Tooltip title={t("knowledgeNetwork.objectTypeGraphFit")}>
            <Button
              aria-label={t("knowledgeNetwork.objectTypeGraphFit")}
              icon={<AimOutlined />}
              onClick={() => {
                setNodePositions({});
                setView({ height: graphHeight, width: graphWidth, x: 0, y: 0 });
              }}
            />
          </Tooltip>
        </div>
      </div>

      <Drawer
        className={styles.resourceDrawer}
        onClose={() => setSelected(undefined)}
        open={Boolean(drawerSelection)}
        title={selectedDrawerTitle}
        width={440}
      >
        {drawerSelection ? (
          <Spin spinning={false}>
            <div className={styles.drawerContent}>
              <strong className={styles.drawerResourceName}>{selectedTitle}</strong>
              <div className={styles.drawerActions}>
                <Button autoInsertSpace={false} onClick={openSelected} type="primary">
                  {t("common.detail")}
                </Button>
                {canRequestSelectedRelationPermission && selectedRelation ? (
                  <ResourcePermissionRequestAction
                    operations={selectedRelation.operations}
                    resourceID={`${networkId}/${selectedRelation.id}`}
                    resourceName={`${networkName} / ${selectedRelation.name}`}
                    resourceType="relation_type"
                    trigger="button"
                  />
                ) : null}
                {drawerSelection.kind === "object" && canRequestObjectPermission ? (
                  <ResourcePermissionRequestAction
                    operations={drawerSelection.value?.operations}
                    resourceID={`${networkId}/${drawerSelection.id}`}
                    resourceName={`${networkName} / ${drawerSelection.name}`}
                    resourceType="object_type"
                    trigger="button"
                  />
                ) : null}
                {canEditSelected ? (
                  <Button autoInsertSpace={false} onClick={editSelected}>
                    {t("common.edit")}
                  </Button>
                ) : null}
                {canAuthorizeSelectedObject && selectedObjectRecord ? (
                  <Button
                    autoInsertSpace={false}
                    onClick={() => onAuthorizeObject(selectedObjectRecord)}
                  >
                    <KnowledgeNetworkAuthorizationActionLabel>
                      {t("knowledgeNetwork.authorizeAction")}
                    </KnowledgeNetworkAuthorizationActionLabel>
                  </Button>
                ) : null}
                {canMapSelectedRelation && selectedRelation ? (
                  <Button
                    autoInsertSpace={false}
                    onClick={() => onOpenRelationMapping?.(selectedRelation)}
                  >
                    {t("knowledgeNetwork.relationTypeMappingEntry")}
                  </Button>
                ) : null}
                {canAuthorizeSelectedRelation && selectedRelation ? (
                  <Button
                    autoInsertSpace={false}
                    onClick={() => onAuthorizeRelation?.(selectedRelation)}
                  >
                    <KnowledgeNetworkAuthorizationActionLabel>
                      {t("knowledgeNetwork.authorizeAction")}
                    </KnowledgeNetworkAuthorizationActionLabel>
                  </Button>
                ) : null}
                {canDeleteSelectedObject && selectedObjectRecord ? (
                  <Button
                    autoInsertSpace={false}
                    danger
                    onClick={() => onDeleteObject(selectedObjectRecord)}
                  >
                    {t("common.delete")}
                  </Button>
                ) : null}
                {canDeleteSelectedRelation && selectedRelation ? (
                  <Button
                    autoInsertSpace={false}
                    danger
                    onClick={() => onDeleteRelation?.(selectedRelation)}
                  >
                    {t("common.delete")}
                  </Button>
                ) : null}
              </div>
              <Descriptions column={1} size="small">
                <Descriptions.Item label={t("knowledgeNetwork.objectTypeGraphResourceType")}>
                  {selectedTypeLabel}
                </Descriptions.Item>
                <Descriptions.Item label={t("common.id")}>
                  <Typography.Text copyable={{ text: selectedIdentifier }} type="secondary">
                    {selectedIdentifier}
                  </Typography.Text>
                </Descriptions.Item>
                {drawerSelection.kind === "relation" ? (
                  <>
                    <Descriptions.Item label={t("knowledgeNetwork.relationTypeListSourceObject")}>
                      {drawerSelection.value.sourceObjectTypeName}
                    </Descriptions.Item>
                    <Descriptions.Item label={t("knowledgeNetwork.relationTypeListTargetObject")}>
                      {drawerSelection.value.targetObjectTypeName}
                    </Descriptions.Item>
                    <Descriptions.Item label={t("knowledgeNetwork.relationTypeMappingMode")}>
                      {t(
                        drawerSelection.value.mappingMode === "direct"
                          ? "knowledgeNetwork.relationTypeDirectMapping"
                          : "knowledgeNetwork.relationTypeResourceMapping",
                      )}
                    </Descriptions.Item>
                    <Descriptions.Item
                      label={t("knowledgeNetwork.relationDeclarations.cardinality")}
                    >
                      {drawerSelection.value.declarations?.cardinality ? (
                        <RelationCardinalityBadge
                          declarations={drawerSelection.value.declarations}
                          showLabel
                          sourceName={drawerSelection.value.sourceObjectTypeName}
                          targetName={drawerSelection.value.targetObjectTypeName}
                        />
                      ) : (
                        <span className={styles.drawerMuted}>
                          {t("knowledgeNetwork.relationDeclarations.notDeclared")}
                        </span>
                      )}
                    </Descriptions.Item>
                  </>
                ) : null}
              </Descriptions>
              <div className={styles.drawerDescription}>
                <span className={styles.drawerDescriptionLabel}>
                  {t("knowledgeNetwork.descriptionField")}
                </span>
                <div className={styles.drawerDescriptionContent}>
                  {selectedDescription || t("knowledgeNetwork.noDescription")}
                </div>
              </div>
            </div>
          </Spin>
        ) : null}
      </Drawer>
    </div>
  );
}

/**
 * The graph of one object type and its relations. A build that also carries the Dynamic Model
 * provides the fuller graph (action types, metrics) through the slot; without it, objects and
 * relations only.
 */
export function ObjectTypeResourceGraph(props: ObjectTypeResourceGraphProps) {
  const FullGraph = extensionSlot("graphObjectTypeResourceGraph");
  if (FullGraph) return <FullGraph {...props} />;
  return <RelationObjectTypeResourceGraph {...props} />;
}
