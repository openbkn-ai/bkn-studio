/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  getTaskSummary,
  listPendingApprovals,
  listTasks,
} from "@/modules/assistant/services/assistant.service";
import type { Approval, Task, TaskSummary } from "@/modules/assistant/types/assistant";
import { announceChanges } from "@/shared/assistant";

import { newChanges } from "./polling";
import { createStore } from "./store";

export const tasksStore = createStore<{
  tasks: Task[];
  /** The cards that wait, of conversations and background runs. */
  approvals: Approval[];
  loading: boolean;
  error?: unknown;
  summary: TaskSummary | null;
}>({ tasks: [], approvals: [], loading: false, summary: null });

const seen = new Map<string, number>();
const LOADED_AT = Date.now();

/** The badge's counts; a failed read leaves what was shown. */
export async function loadSummary() {
  try {
    tasksStore.set({ summary: await getTaskSummary() });
  } catch {
    /* The badge is a hint only. */
  }
}

/** The task as the list knows it now; an answer read back later says what it was then. */
export const useTask = (taskId: string | undefined) =>
  tasksStore.use().tasks.find((task) => task.task_id === taskId);

/** What waits for the user: the cards, and the tasks that stopped for another reason. */
export function useWaiting() {
  const { approvals, tasks } = tasksStore.use();
  const asked = new Set(approvals.map((card) => card.task_id));
  return {
    approvals,
    tasks: tasks.filter((task) => task.status === "needs_attention" && !asked.has(task.task_id)),
  };
}

/** What the badge counts. */
export function useWaitingCount() {
  const { summary } = tasksStore.use();
  return (summary?.awaiting_confirmation ?? 0) + (summary?.needs_attention ?? 0);
}

export async function loadTasks() {
  tasksStore.set({ loading: true });
  try {
    const [{ entries }, approvals] = await Promise.all([listTasks(), listPendingApprovals()]);
    tasksStore.set({ tasks: entries, approvals: approvals.entries, error: undefined });
    announceChanges(newChanges(seen, entries, LOADED_AT));
  } catch (error) {
    // The list keeps what it had; the next read tries again.
    tasksStore.set({ error });
  } finally {
    tasksStore.set({ loading: false });
  }
  await loadSummary();
}
