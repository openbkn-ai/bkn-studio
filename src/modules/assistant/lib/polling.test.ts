/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import type { Task } from "@/modules/assistant/types/assistant";

import { newChanges, pollInterval } from "./polling";

const task = (status: Task["status"], type = "vega.index", seqs: number[] = []) =>
  ({
    task_id: "1",
    type,
    status,
    changed_resources: seqs.map((seq) => ({ seq, type: "object_type", kn_id: "k", id: `o${seq}` })),
  }) as unknown as Task;

describe("pollInterval", () => {
  it("does not poll with the list out of view or nothing running", () => {
    expect(pollInterval(false, [task("running")])).toBeNull();
    expect(pollInterval(true, [task("succeeded"), task("needs_attention")])).toBeNull();
  });

  it("reads every 15 s, and every 5 s while an Agent runs", () => {
    expect(pollInterval(true, [task("running")])).toBe(15_000);
    expect(pollInterval(true, [task("running"), task("queued", "agent.run")])).toBe(5_000);
  });

  it("repeats a failed read, also with nothing running", () => {
    expect(pollInterval(true, [], true)).toBe(5_000);
    expect(pollInterval(false, [], true)).toBeNull();
  });
});

describe("newChanges", () => {
  it("passes each change on once", () => {
    const seen = new Map<string, number>();

    expect(newChanges(seen, [task("running", "agent.run", [1])])).toHaveLength(1);
    expect(newChanges(seen, [task("running", "agent.run", [1, 2])])).toEqual([
      { type: "object_type", kn_id: "k", id: "o2" },
    ]);
  });

  it("says nothing of changes from before Studio was loaded", () => {
    const seen = new Map<string, number>();
    const at = (updated_at: number, seqs: number[]) => [
      { ...task("succeeded", "agent.run", seqs), updated_at },
    ];

    expect(newChanges(seen, at(5, [1]), 10)).toEqual([]);
    expect(newChanges(seen, at(12, [1, 2]), 10).map(({ id }) => id)).toEqual(["o2"]);
  });
});
