/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";

const mocks = vi.hoisted(() => ({
  overview: vi.fn(),
  objects: vi.fn(),
  relations: vi.fn(),
}));
vi.mock("./knowledge-network.service", () => ({
  getKnowledgeNetworkOverviewGraph: mocks.overview,
  listKnowledgeNetworkObjectTypePage: mocks.objects,
  listKnowledgeNetworkRelationTypePage: mocks.relations,
}));

import { loadBusinessPathTopology } from "./business-path-topology.service";
import { enumerateBusinessPaths } from "../utils/business-path-search";

const nodes = Array.from({ length: 101 }, (_, index) => ({
  id: `node-${index}`,
  name: `Node ${index}`,
  color: "#1677ff",
  conceptGroupIds: [],
  conceptGroupNames: [],
}));
const relation = {
  id: "cross-page",
  name: "relation",
  sourceObjectTypeId: nodes[0].id,
  targetObjectTypeId: nodes[100].id,
};
const overview = {
  graph: { nodes: nodes.slice(0, 100), edges: [] },
  objectTypeTotal: 101,
  relationTypeTotal: 1,
  snapshot: "version-1",
  truncated: true,
  nextCursor: "next",
};
const signal = () => new AbortController().signal;

beforeEach(() => {
  vi.resetAllMocks();
  mocks.overview.mockResolvedValue(overview);
  mocks.objects.mockImplementation((_id: string, { offset }: { offset: number }) =>
    Promise.resolve({ entries: nodes.slice(offset, offset + 100), totalCount: nodes.length }),
  );
  mocks.relations.mockResolvedValue({ entries: [relation], totalCount: 1 });
});

describe("loadBusinessPathTopology", () => {
  it("reuses a complete authorized projection", async () => {
    const complete = {
      ...overview,
      truncated: false,
      nextCursor: undefined,
      objectTypeTotal: 1,
      relationTypeTotal: 0,
      graph: { nodes: [nodes[0]], edges: [] },
    };
    mocks.overview.mockResolvedValue(complete);
    expect((await loadBusinessPathTopology("network", signal())).graph).toEqual(complete.graph);
    expect(mocks.objects).not.toHaveBeenCalled();
    expect(mocks.relations).not.toHaveBeenCalled();
  });

  it("loads relation pages independently of object pages, including cross-page relations", async () => {
    const result = await loadBusinessPathTopology("network", signal());
    expect(result.graph.nodes).toHaveLength(101);
    expect(result.graph.edges).toHaveLength(1);
    expect(mocks.objects).toHaveBeenCalledTimes(2);
    expect(mocks.overview).toHaveBeenCalledTimes(2);
    const found = [
      ...enumerateBusinessPaths(result.graph, {
        startId: nodes[0].id,
        endId: nodes[100].id,
        direction: "forward",
        viaIds: [],
      }),
    ].filter(Boolean);
    expect(found).toHaveLength(1);
  });

  it("rejects changed snapshots or incomplete pages instead of reporting no paths", async () => {
    mocks.overview
      .mockResolvedValueOnce(overview)
      .mockResolvedValueOnce({ ...overview, snapshot: "version-2" });
    await expect(loadBusinessPathTopology("network", signal())).rejects.toThrow();
    mocks.objects.mockResolvedValue({ entries: [], totalCount: 101 });
    await expect(loadBusinessPathTopology("network", signal())).rejects.toThrow();
  });

  it("rejects an edge whose endpoint is missing from the authorized object list", async () => {
    mocks.relations.mockResolvedValue({
      entries: [{ ...relation, targetObjectTypeId: "hidden" }],
      totalCount: 1,
    });
    await expect(loadBusinessPathTopology("network", signal())).rejects.toThrow();
  });

  it("matches the overview's object visibility even when the relation list has a broader scope", async () => {
    const entries = [
      ...Array.from({ length: 100 }, (_, index) => ({
        ...relation,
        id: `reference-only-${index}`,
        targetObjectTypeId: "hidden",
      })),
      relation,
    ];
    mocks.relations.mockImplementation((_id: string, { offset }: { offset: number }) =>
      Promise.resolve({ entries: entries.slice(offset, offset + 100), totalCount: entries.length }),
    );
    const result = await loadBusinessPathTopology("network", signal());
    expect(result.graph.edges.map((edge) => edge.id)).toEqual([relation.id]);
    expect(result.graph.nodes).toHaveLength(101);
    expect(mocks.relations).toHaveBeenCalledTimes(2);
  });
});
