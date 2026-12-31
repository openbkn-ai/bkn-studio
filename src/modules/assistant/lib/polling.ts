/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { Task } from "@/modules/assistant/types/assistant";
import type { ResourceKey } from "@/shared/agent-stream";

const RUNNING = new Set<Task["status"]>(["queued", "starting", "running", "unknown"]);
const AGENT_TASKS = new Set(["agent.run", "ontology.optimization"]);

export function isRunning(task: Task) {
  return RUNNING.has(task.status);
}

/** How long until the task list is read again; null: not at all. A failed read is repeated. */
export function pollInterval(open: boolean, tasks: Task[], failed = false): number | null {
  if (!open) return null;
  if (failed) return 5_000;
  const running = tasks.filter(isRunning);
  if (!running.length) return null;
  return running.some((task) => AGENT_TASKS.has(task.type)) ? 5_000 : 15_000;
}

/**
 * The changes not passed on yet, remembering the largest seq seen of each task. Those from before
 * `since`, when Studio was loaded, are on the page already.
 */
export function newChanges(seen: Map<string, number>, tasks: Task[], since = 0): ResourceKey[] {
  return tasks.flatMap((task) => {
    const last = seen.get(task.task_id) ?? 0;
    const fresh = task.changed_resources.filter((change) => change.seq > last);
    if (fresh.length) seen.set(task.task_id, Math.max(...fresh.map((change) => change.seq)));
    if (task.updated_at < since) return [];
    return fresh.map(({ type, kn_id, id, instances }) => ({
      type,
      kn_id,
      id,
      ...(instances ? { instances } : {}),
    }));
  });
}
