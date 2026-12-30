/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { http } from "@/framework/request/http";
import type {
  Approval,
  Decision,
  Execution,
  HistoryEntry,
  Listed,
  Mark,
  Memory,
  Message,
  OptimizationResult,
  Recipient,
  Schedule,
  ScheduleDetail,
  Settings,
  Task,
  TaskFacts,
  TaskOutput,
  TaskSummary,
  Thread,
  ThreadDetail,
  UndoCall,
  UsageReport,
} from "@/modules/assistant/types/assistant";

const BASE = "/bkn-agent/v1/me/assistant";

const id = encodeURIComponent;

/** What a read could not get is told where it would be shown, not by a toast. */
async function read<T>(path: string, params?: Record<string, unknown>, quiet = true): Promise<T> {
  return (await http.get<T>(`${BASE}${path}`, { params, skipErrorToast: quiet })).data;
}

async function send<T>(method: "post" | "patch" | "delete", path: string, data?: unknown) {
  return (await http.request<T>({ method, url: `${BASE}${path}`, data })).data;
}

export const listThreads = (q?: string, cursor?: string) =>
  read<Listed<Thread>>("/threads", { q: q || undefined, cursor });
export const getThread = (threadId: string, quiet?: boolean) =>
  read<ThreadDetail>(`/threads/${id(threadId)}`, undefined, quiet);
export const renameThread = (threadId: string, title: string) =>
  send<Thread>("patch", `/threads/${id(threadId)}`, { title });
/** `withOutputs` also deletes the whole answers of the Agents it sent out. */
export const deleteThread = (threadId: string, withOutputs: boolean) =>
  send("delete", `/threads/${id(threadId)}?with_outputs=${withOutputs}`);

/** The user left the conversation: the server draws memories from it. Nothing waits on it. */
export const leaveThread = (threadId: string) =>
  http.post(`${BASE}/threads/${id(threadId)}/leave`, undefined, { skipErrorToast: true });

export const getExecution = (runId: string) => read<Execution>(`/executions/${id(runId)}`);
export const cancelExecution = (runId: string) =>
  send<Execution>("post", `/executions/${id(runId)}/cancel`);

export const listPendingApprovals = () =>
  read<Listed<Approval>>("/approvals", { status: "pending", limit: 50 });
export const getApproval = (approvalId: string) => read<Approval>(`/approvals/${id(approvalId)}`);
export const decideApproval = (
  approvalId: string,
  decisions: Record<string, Decision>,
  sameActionNoAsk: boolean,
) =>
  send("post", `/approvals/${id(approvalId)}/decision`, {
    decisions,
    same_action_no_ask: sameActionNoAsk,
  });

export const listTasks = (cursor?: string) => read<Listed<Task>>("/tasks", { limit: 50, cursor });
export const getTask = (taskId: string) => read<TaskFacts>(`/tasks/${id(taskId)}`);
export const getTaskSummary = () => read<TaskSummary>("/tasks/summary");
export const actOnTask = (
  taskId: string,
  action: "continue" | "undo" | "cancel" | "rerun" | "abandon",
) => send("post", `/tasks/${id(taskId)}/${action}`);
export const getTaskOutput = (taskId: string) => read<TaskOutput>(`/tasks/${id(taskId)}/output`);
export const getTaskResult = (taskId: string) =>
  read<OptimizationResult>(`/tasks/${id(taskId)}/result`);
export const revertTaskItem = (taskId: string, itemId: string, reason: string) =>
  send("post", `/tasks/${id(taskId)}/revert`, { items: [{ item_id: itemId, reason }] });

export const listSchedules = (cursor?: string) => read<Listed<Schedule>>("/schedules", { cursor });
export const getSchedule = (scheduleId: string) =>
  read<ScheduleDetail>(`/schedules/${id(scheduleId)}`);
export const changeSchedule = (
  scheduleId: string,
  action: "pause" | "resume" | "renew" | "restore",
) => send<Schedule>("post", `/schedules/${id(scheduleId)}/${action}`);
export const deleteSchedule = (scheduleId: string) =>
  send("delete", `/schedules/${id(scheduleId)}`);

export const listMessages = (box: "inbox" | "sent", cursor?: string) =>
  read<Listed<Message>>("/messages", { box, cursor });
/** Reading a received message marks it read. */
export const getMessage = (messageId: string) => read<Message>(`/messages/${id(messageId)}`);
export const findRecipients = async (q: string) =>
  (await read<{ entries: Recipient[] }>("/recipients", { q })).entries;

export const listHistory = (params: {
  kind?: HistoryEntry["kind"];
  q?: string;
  from?: string;
  to?: string;
  cursor?: string;
}) => read<Listed<HistoryEntry>>("/history", params);

export const listMemories = (params: { source?: "inferred"; cursor?: string } = {}) =>
  read<Listed<Memory>>("/memories", params);
export const addMemory = (content: string) => send<Memory>("post", "/memories", { content });
export const changeMemory = (memoryId: string, content: string) =>
  send<Memory>("patch", `/memories/${id(memoryId)}`, { content });
export const deleteMemory = (memoryId: string) => send("delete", `/memories/${id(memoryId)}`);
export const clearInferredMemories = () => send("delete", "/memories?source=inferred");

export const getSettings = () => read<Settings>("/settings");
export type SettingsChange = Partial<Omit<Settings, "can_be_unasked" | "summarize_after_tokens">>;
export const changeSettings = (changes: SettingsChange) =>
  send<Settings>("patch", "/settings", changes);

export const getUsage = (groupBy: "day" | "source" | "model") =>
  read<UsageReport>("/usage", { group_by: groupBy });

/** The ordinary call that takes a step back, as the server named it. */
export const undo = ({ method, path }: UndoCall) =>
  send(method === "DELETE" ? "delete" : "post", path);

export const markAnswer = (runId: string, rating: Mark["rating"], comment = "") =>
  send<Mark>("post", "/feedback", { run_id: runId, rating, comment });
export const unmarkAnswer = (feedbackId: string) => send("delete", `/feedback/${id(feedbackId)}`);
