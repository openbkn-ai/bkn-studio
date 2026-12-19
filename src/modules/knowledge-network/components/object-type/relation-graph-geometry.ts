/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

const RELATION_LABEL_HEIGHT = 28;
const PARALLEL_LABEL_GAP = 12;
// The spacing parallel relations had before labels were measured.
const MIN_PARALLEL_LABEL_STEP = 35;

/**
 * How far each of the relations between the same two nodes bends, so that their labels, which sit
 * halfway to the bend, stay on their own curves without covering each other. A label takes its
 * width across a vertical edge and its height across a horizontal one.
 */
export function parallelRelationOffsets(labelWidths: number[], unitX: number, unitY: number) {
  const across = labelWidths.map(
    (width) => width * Math.abs(unitY) + RELATION_LABEL_HEIGHT * Math.abs(unitX),
  );
  const centers: number[] = [];
  across.forEach((extent, index) => {
    centers.push(
      index === 0
        ? 0
        : centers[index - 1] +
            Math.max(
              MIN_PARALLEL_LABEL_STEP,
              (across[index - 1] + extent) / 2 + PARALLEL_LABEL_GAP,
            ),
    );
  });
  const middle = centers.length ? (centers[0] + centers[centers.length - 1]) / 2 : 0;
  // The label is halfway between the straight line and the control point.
  return centers.map((center) => (center - middle) * 2);
}

type Point = { x: number; y: number };
type LabelBox = Point & { width: number; height: number };
type RelationGeometry = { from: Point; to: Point; control: Point; label: Point };

export function relationGeometry(
  center: Point,
  neighbor: Point,
  outgoing: boolean,
  parallelOffset: number,
  centerInset = 32,
  neighborInset = 24,
) {
  const dx = neighbor.x - center.x;
  const dy = neighbor.y - center.y;
  const distance = Math.hypot(dx, dy) || 1;
  const unitX = dx / distance;
  const unitY = dy / distance;
  const nearCenter = { x: center.x + unitX * centerInset, y: center.y + unitY * centerInset };
  const nearNeighbor = {
    x: neighbor.x - unitX * neighborInset,
    y: neighbor.y - unitY * neighborInset,
  };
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

function pointOnCurve({ from, to, control }: RelationGeometry, t: number): Point {
  const start = (1 - t) ** 2;
  const bend = 2 * t * (1 - t);
  return {
    x: start * from.x + bend * control.x + t ** 2 * to.x,
    y: start * from.y + bend * control.y + t ** 2 * to.y,
  };
}

/** Place a label on its own edge, bending that edge when sliding along it is insufficient. */
export function placeRelationLabel(
  geometry: RelationGeometry,
  size: { width: number; height: number },
  bounds: { width: number; height: number },
  occupiedLabels: LabelBox[],
  occupiedNodes: readonly LabelBox[],
): RelationGeometry {
  const { from, to } = geometry;
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy) || 1;
  const unitX = dx / length;
  const unitY = dy / length;
  const candidates = [geometry];

  // Keep the original curve whenever there is room elsewhere along it.
  const parameters = [0.5, 0.4, 0.6, 0.3, 0.7, 0.2, 0.8, 0.1, 0.9];
  for (const t of parameters.slice(1)) {
    candidates.push({ ...geometry, label: pointOnCurve(geometry, t) });
  }

  // Bend only across the edge, to avoid doubling back towards either endpoint.
  // The offset of the label is 2t(1-t) times the offset of the control point.
  for (const perpendicular of [36, -36, 72, -72, 108, -108, 144, -144, 180, -180, 216, -216]) {
    for (const t of parameters) {
      const offset = perpendicular / (2 * t * (1 - t));
      const curved = {
        ...geometry,
        control: {
          x: geometry.control.x - unitY * offset,
          y: geometry.control.y + unitX * offset,
        },
      };
      candidates.push({ ...curved, label: pointOnCurve(curved, t) });
    }
  }

  const isInsideGraph = ({ x, y }: Point) =>
    x - size.width / 2 >= 0 &&
    x + size.width / 2 <= bounds.width &&
    y - size.height / 2 >= 0 &&
    y + size.height / 2 <= bounds.height;
  // Test extrema of the quadratic, since a control point may be outside the
  // canvas even when the rendered curve is wholly inside it.
  const curveInsideGraph = (candidate: RelationGeometry) =>
    (["x", "y"] as const).every((axis) => {
      const { from, to, control } = candidate;
      const limit = axis === "x" ? bounds.width : bounds.height;
      const t = (from[axis] - control[axis]) / (from[axis] - 2 * control[axis] + to[axis]);
      const extreme = t > 0 && t < 1 ? pointOnCurve(candidate, t)[axis] : from[axis];
      return (
        Math.min(from[axis], to[axis], extreme) >= 0 &&
        Math.max(from[axis], to[axis], extreme) <= limit
      );
    });
  const doesNotOverlap = (candidate: Point, occupied: readonly LabelBox[]) =>
    occupied.every(
      (box) =>
        Math.abs(candidate.x - box.x) >= (size.width + box.width) / 2 ||
        Math.abs(candidate.y - box.y) >= (size.height + box.height) / 2,
    );
  const free = candidates.filter(
    ({ label }) => isInsideGraph(label) && doesNotOverlap(label, occupiedLabels),
  );
  const visible = free.filter(curveInsideGraph);
  const result =
    visible.find(({ label }) => doesNotOverlap(label, occupiedNodes)) ??
    visible[0] ??
    free.find(({ label }) => doesNotOverlap(label, occupiedNodes)) ??
    free[0] ??
    geometry;
  occupiedLabels.push({ ...result.label, ...size });
  return result;
}
