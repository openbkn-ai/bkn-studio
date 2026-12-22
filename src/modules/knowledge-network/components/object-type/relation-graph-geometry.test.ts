/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  parallelRelationOffsets,
  placeRelationLabel,
  relationGeometry,
} from "./relation-graph-geometry";

describe("parallelRelationOffsets", () => {
  it("leaves a single relation straight", () => {
    expect(parallelRelationOffsets([100], 0, 1)).toEqual([0]);
  });

  it("spreads labels across a vertical edge by their widths, so they do not overlap", () => {
    const [left, right] = parallelRelationOffsets([100, 120], 0, 1);
    // Labels sit halfway to the bend: their centres are half the offsets apart.
    expect((right - left) / 2).toBeGreaterThanOrEqual((100 + 120) / 2);
    expect(left).toBe(-right);
  });

  it("spaces labels by their height across a horizontal edge", () => {
    expect(parallelRelationOffsets([100, 100, 100], 1, 0)).toEqual([-80, 0, 80]);
  });
});

describe("placeRelationLabel", () => {
  const size = { width: 80, height: 28 };
  const bounds = { width: 600, height: 400 };
  const geometry = relationGeometry({ x: 100, y: 200 }, { x: 500, y: 200 }, true, 0);

  it("slides a label along the original curve before bending it", () => {
    const occupied = [{ ...geometry.label, ...size }];
    const result = placeRelationLabel(geometry, size, bounds, occupied, []);
    expect(result.control).toEqual(geometry.control);
    expect(result.label.y).toBeCloseTo(geometry.label.y);
    expect(Math.abs(result.label.x - geometry.label.x)).toBeGreaterThanOrEqual(size.width);
    expect(occupied[1]).toEqual({ ...result.label, ...size });
  });

  it("bends the edge through the label if its entire original curve is occupied", () => {
    const occupied = [{ x: 300, y: 200, width: 600, height: 50 }];
    const result = placeRelationLabel(geometry, size, bounds, occupied, []);
    expect(result.control).not.toEqual(geometry.control);
    expect(result.from).toEqual(geometry.from);
    expect(result.to).toEqual(geometry.to);
    expect(Math.abs(result.label.y - 200)).toBeGreaterThanOrEqual(39);
    // The first available perpendicular placement is at the curve midpoint.
    expect(result.label.x).toBeCloseTo((result.from.x + 2 * result.control.x + result.to.x) / 4);
    expect(result.label.y).toBeCloseTo((result.from.y + 2 * result.control.y + result.to.y) / 4);
  });
  it("keeps a crowded overview's curves inside the canvas", () => {
    const center = { x: 560, y: 310 };
    const bounds = { width: 1120, height: 620 };
    const neighbors = Array.from({ length: 12 }, (_, index) => {
      const angle = Math.PI * (0.7 + (0.6 * index) / 11);
      return { x: center.x + 470 * Math.cos(angle), y: center.y + 250 * Math.sin(angle) };
    });
    const occupiedNodes = [center, ...neighbors].map(({ x, y }) => ({
      x,
      y: y + 12,
      width: 100,
      height: 64,
    }));
    const occupiedLabels: Array<{ x: number; y: number; width: number; height: number }> = [];
    for (const neighbor of neighbors) {
      const { from, to, control } = placeRelationLabel(
        relationGeometry(center, neighbor, true, 0),
        { width: 156, height: 28 },
        bounds,
        occupiedLabels,
        occupiedNodes,
      );
      for (let index = 0; index <= 100; index++) {
        const t = index / 100;
        const a = (1 - t) ** 2;
        const b = 2 * t * (1 - t);
        const x = a * from.x + b * control.x + t ** 2 * to.x;
        const y = a * from.y + b * control.y + t ** 2 * to.y;
        expect(x).toBeGreaterThanOrEqual(0);
        expect(x).toBeLessThanOrEqual(bounds.width);
        expect(y).toBeGreaterThanOrEqual(0);
        expect(y).toBeLessThanOrEqual(bounds.height);
      }
    }
  });
});
