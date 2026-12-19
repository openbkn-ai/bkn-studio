/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, expect, it, vi } from "vitest";
import type { KnowledgeNetworkPreviewGraph } from "../types/knowledge-network";
import type { PathWorkerRequest, PathWorkerResponse } from "./business-path-search";

afterEach(() => {
  self.onmessage = null;
  vi.restoreAllMocks();
  vi.useRealTimers();
});

it("preserves search progress through manual stops and automatic batch pauses", async () => {
  const columns = [
    ["start"],
    ...Array.from({ length: 11 }, (_, column) => [`a${column}`, `b${column}`]),
    ["end"],
  ];
  const graph: KnowledgeNetworkPreviewGraph = {
    nodes: columns.flat().map((id) => ({ id, name: id, color: "#1677ff" })),
    edges: columns.slice(0, -1).flatMap((column, index) =>
      column.flatMap((sourceId) =>
        columns[index + 1].map((targetId) => ({
          id: `${sourceId}-${targetId}`,
          name: "relation",
          sourceId,
          targetId,
        })),
      ),
    ),
  };
  const messages: PathWorkerResponse[] = [];
  vi.spyOn(self, "postMessage").mockImplementation((message: PathWorkerResponse) => {
    messages.push(message);
  });
  vi.useFakeTimers({ toFake: ["setTimeout", "clearTimeout"] });
  await import("./business-path-search.worker");
  const send = (data: PathWorkerRequest) => {
    expect(self.onmessage).toBeTypeOf("function");
    self.onmessage?.call(self, new MessageEvent("message", { data }));
  };
  send({
    kind: "start",
    graph,
    query: { startId: "start", endId: "end", direction: "forward", viaIds: [] },
  });
  send({ kind: "pause" });
  expect(messages.at(-1)?.status).toBe("stopped");
  send({ kind: "resume" });
  vi.runAllTimers();
  expect(messages.at(-1)?.status).toBe("paused");
  expect(messages.flatMap((message) => message.paths)).toHaveLength(1_000);
  send({ kind: "resume" });
  vi.runAllTimers();
  expect(messages.at(-1)?.status).toBe("paused");
  expect(messages.flatMap((message) => message.paths)).toHaveLength(2_000);
  send({ kind: "resume" });
  vi.runAllTimers();
  expect(messages.at(-1)?.status).toBe("complete");
  const paths = messages.flatMap((message) => message.paths);
  expect(paths).toHaveLength(2_048);
  expect(new Set(paths.map((path) => path.id)).size).toBe(2_048);
});
