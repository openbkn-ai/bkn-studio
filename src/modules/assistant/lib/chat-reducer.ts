/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  Approval,
  AssistantResult,
  Citation,
  Mark,
  Memory,
  RunError,
  ThreadDetail,
  ThreadTotals,
} from "@/modules/assistant/types/assistant";
import type { ExecutionEvent, ExecutionUsage, UpstreamError } from "@/shared/agent-stream";
import type { AssistantPagePayload, AssistantPastTurn } from "@/shared/assistant";

import { ASK_AGENT } from "./step-name";
import { toolValue } from "./tool-value";

export type ToolCall = {
  id: string;
  name: string;
  args?: unknown;
  status: "running" | "done" | "failed";
  /** What it answered, or why it failed. */
  output?: string;
  ms?: number;
};

/** Why there is no answer; the code tells what would help, the reason is the service's own. */
export type ChatFailure = { text: string; code?: string; reason?: UpstreamError };

const failureOf = (error?: RunError | null): ChatFailure => ({
  text: error?.detail ?? "",
  code: error?.code,
  reason: error?.upstream,
});

export type ChatPart =
  | { kind: "text"; text: string }
  | { kind: "tools"; ids: string[] }
  | { kind: "approval"; id: string };

export type ChatItem = {
  key: string;
  role: "user" | "assistant";
  content: string;
  reasoning?: string;
  parts: ChatPart[];
  toolCalls: ToolCall[];
  approvals: Approval[];
  result: AssistantResult;
  citations: Citation[];
  /** The answer grew too long and ends in the middle. */
  cut?: boolean;
  /** On a question: the names of the files sent along. */
  files: string[];
  runId?: string;
  /** What the user said of the answer when it was stored. */
  feedback?: Mark | null;
  usage?: ExecutionUsage;
  error?: ChatFailure;
  stopped?: boolean;
  at: number;
};

/** What the server keeps about the conversation as a whole. */
export type ThreadFacts = { title: string; totals?: ThreadTotals; remembered: Memory[] };

export type ChatState = ThreadFacts & {
  threadId?: string;
  items: ChatItem[];
  running: boolean;
  /** Written while an answer was on its way: sent one by one after it. */
  queue: Queued[];
  /** The queue waits for the user, as the last answer was stopped or failed. */
  held?: boolean;
};

export type Queued = { key: number; text: string; sending: Sending };

/** What goes along with a message. */
export type Sending = {
  files?: File[];
  /** An assistant of the page the message goes to directly. */
  agent?: string;
  page?: Partial<AssistantPagePayload>;
};

export type ChatAction =
  | { type: "open"; threadId?: string; items: ChatItem[]; facts?: ThreadFacts }
  | { type: "facts"; facts: ThreadFacts }
  | { type: "send"; text: string; files: string[]; at: number }
  | { type: "resume" }
  | { type: "keep"; callId: string; record: Record<string, unknown> }
  | { type: "queue"; queue: Queued[]; held?: boolean }
  | { type: "event"; event: ExecutionEvent }
  | { type: "approval"; approval: Approval }
  | { type: "done"; stopped?: boolean; error?: ChatFailure };

export const emptyChat: ChatState = {
  title: "",
  remembered: [],
  items: [],
  running: false,
  queue: [],
};

/** What an answer says beside its text, in a stream's result and in a stored run alike. */
function extras(result: { citations?: unknown; incomplete_reason?: unknown } | undefined) {
  return {
    citations: (result?.citations as Citation[] | undefined) ?? [],
    cut: result?.incomplete_reason === "length",
  };
}

/** What an answer rests on: its own passages and those of the Agents it sent out, numbered anew. */
export function citationsOf({ citations, result }: ChatItem): Citation[] {
  const byBlock = new Map(
    [...citations, ...(result.sources ?? [])].map((source) => [source.block_id, source]),
  );
  return [...byBlock.values()].map((source, at) => ({ ...source, index: at + 1 }));
}

function item(key: string, role: ChatItem["role"], content: string, at: number): ChatItem {
  return {
    key,
    role,
    content,
    at,
    parts: content ? [{ kind: "text", text: content }] : [],
    toolCalls: [],
    approvals: [],
    result: {},
    citations: [],
    files: [],
  };
}

const RESULT_KEYS: Record<keyof AssistantResult, (value: never) => string> = {
  memories: (value: { memory: { memory_id: string } }) => value.memory.memory_id,
  tasks: (value: { task_id?: string; required_edition?: string }) =>
    value.task_id ?? `edition:${value.required_edition}`,
  things: (value: { link: string }) => value.link,
  networks: (value: string) => value,
  schedules: (value: { schedule_id: string }) => value.schedule_id,
  messages: (value: { message_id: string }) => value.message_id,
  sources: (value: { block_id: string }) => value.block_id,
  undo: (value: { tool_call_id: string }) => value.tool_call_id,
  pages: (value: { call_id: string }) => value.call_id,
};

/** Adds what a tool step showed; an entry with a known id replaces the earlier one. */
function mergeResult(current: AssistantResult, news: AssistantResult): AssistantResult {
  const merged: Record<string, unknown[]> = { ...(current as Record<string, unknown[]>) };
  for (const [kind, values] of Object.entries(news) as [keyof AssistantResult, never[]][]) {
    const key = RESULT_KEYS[kind];
    if (!key) continue;
    const byId = new Map(
      [...((merged[kind] ?? []) as never[]), ...values].map((value) => [key(value), value]),
    );
    merged[kind] = [...byId.values()];
  }
  return merged;
}

function appendText(parts: ChatPart[], text: string): ChatPart[] {
  const last = parts.at(-1);
  return last?.kind === "text"
    ? [...parts.slice(0, -1), { kind: "text", text: last.text + text }]
    : [...parts, { kind: "text", text }];
}

function appendTool(parts: ChatPart[], id: string): ChatPart[] {
  const last = parts.at(-1);
  return last?.kind === "tools"
    ? [...parts.slice(0, -1), { kind: "tools", ids: [...last.ids, id] }]
    : [...parts, { kind: "tools", ids: [id] }];
}

/** Adds a card below the steps it is about, or updates it where it is. */
function withApproval(current: ChatItem, approval: Approval): ChatItem {
  if (current.approvals.some((old) => old.approval_id === approval.approval_id)) {
    return {
      ...current,
      approvals: current.approvals.map((old) =>
        old.approval_id === approval.approval_id ? approval : old,
      ),
    };
  }
  const steps = current.parts.findIndex(
    (part) =>
      part.kind === "tools" && approval.items.some(({ item_id }) => part.ids.includes(item_id)),
  );
  const parts = [...current.parts];
  parts.splice(steps < 0 ? parts.length : steps + 1, 0, {
    kind: "approval",
    id: approval.approval_id,
  });
  return { ...current, approvals: [...current.approvals, approval], parts };
}

function answer(current: ChatItem, event: ExecutionEvent): ChatItem {
  switch (event.type) {
    case "meta":
      return { ...current, runId: event.runId || current.runId };
    case "token":
      return {
        ...current,
        content: current.content + event.content,
        parts: appendText(current.parts, event.content),
      };
    case "reasoning":
      return { ...current, reasoning: (current.reasoning ?? "") + event.content };
    case "tool_started":
      return current.toolCalls.some((call) => call.id === event.id)
        ? current
        : {
            ...current,
            toolCalls: [
              ...current.toolCalls,
              { id: event.id, name: event.name, args: event.input, status: "running" },
            ],
            parts: appendTool(current.parts, event.id),
          };
    case "tool_finished": {
      const known = current.toolCalls.find((call) => call.id === event.id);
      const failed = event.status === "failed";
      const finished: ToolCall = {
        ...(known ?? { id: event.id, name: event.name }),
        status: failed ? "failed" : "done",
        output: toolValue(failed ? (event.error ?? event.output) : event.output),
        ms: event.durationMs,
      };
      const news = event.progress?.assistant_result as AssistantResult | undefined;
      return {
        ...current,
        toolCalls: known
          ? current.toolCalls.map((call) => (call.id === event.id ? finished : call))
          : [...current.toolCalls, finished],
        parts: known ? current.parts : appendTool(current.parts, event.id),
        result: news ? mergeResult(current.result, news) : current.result,
      };
    }
    case "usage":
      return event.usage ? { ...current, usage: event.usage } : current;
    case "result": {
      const next = {
        ...current,
        ...extras(event.content),
        result: (event.content.assistant_result as AssistantResult | undefined) ?? current.result,
      };
      // The committed answer replaces a stream that lost part of it.
      if (!event.answer || current.content.trimEnd().endsWith(event.answer.trimEnd())) return next;
      return {
        ...next,
        content: event.answer,
        parts: appendText(
          current.parts.filter((part) => part.kind !== "text"),
          event.answer,
        ),
      };
    }
    case "interrupt":
      return withApproval(current, event.data as unknown as Approval);
    case "terminal":
      if (event.status === "failed") {
        return { ...current, error: failureOf(event) };
      }
      return event.status === "cancelled" ? { ...current, stopped: true } : current;
    default:
      return current;
  }
}

function updateLast(state: ChatState, change: (last: ChatItem) => ChatItem): ChatState {
  const last = state.items.at(-1);
  return last?.role === "assistant"
    ? { ...state, items: [...state.items.slice(0, -1), change(last)] }
    : state;
}

export function chatReducer(state: ChatState, action: ChatAction): ChatState {
  switch (action.type) {
    case "open":
      return {
        ...emptyChat,
        ...action.facts,
        threadId: action.threadId,
        items: action.items,
      };
    case "facts":
      return { ...state, ...action.facts };
    case "send": {
      // A new message declines what still waits on a card.
      const items = state.items.map((old) => ({
        ...old,
        approvals: old.approvals.map((approval) =>
          approval.status === "pending" ? { ...approval, status: "superseded" as const } : approval,
        ),
      }));
      return {
        ...state,
        running: true,
        title: state.title || action.text,
        items: [
          ...items,
          { ...item(`u${items.length}`, "user", action.text, action.at), files: action.files },
          item(`a${items.length + 1}`, "assistant", "", action.at),
        ],
      };
    }
    case "resume":
      return { ...state, running: true };
    case "keep":
      return updateLast(state, (last) => ({
        ...last,
        result: mergeResult(last.result, {
          pages: [{ call_id: action.callId, record: action.record }],
        }),
      }));
    case "queue":
      return { ...state, queue: action.queue, held: action.held && action.queue.length > 0 };
    case "event": {
      const next = updateLast(state, (last) => answer(last, action.event));
      return action.event.type === "meta" && action.event.threadId
        ? { ...next, threadId: action.event.threadId }
        : next;
    }
    case "approval": {
      const { approval } = action;
      const owner = state.items.findIndex((old) =>
        old.approvals.some((card) => card.approval_id === approval.approval_id),
      );
      if (owner < 0) return updateLast(state, (last) => withApproval(last, approval));
      return {
        ...state,
        items: state.items.map((old, index) =>
          index === owner ? withApproval(old, approval) : old,
        ),
      };
    }
    case "done": {
      const next = updateLast({ ...state, running: false }, (last) => ({
        ...last,
        stopped: action.stopped || last.stopped,
        error: action.error ?? last.error,
      }));
      const last = next.items.at(-1);
      return { ...next, held: state.queue.length > 0 && Boolean(last?.stopped || last?.error) };
    }
  }
}

/** Whether a run is still at work on its answer. */
export const isGoing = (status: string | undefined) => status === "pending" || status === "running";

/**
 * A stored conversation as the panel shows it: one answer for each question. A call without
 * an answer goes on while the conversation waits for the user, and broke off otherwise.
 */
export function itemsOfThread({
  messages,
  runs,
  paused,
  approvals,
}: Pick<ThreadDetail, "messages" | "runs" | "paused" | "approvals">): ChatItem[] {
  const items: ChatItem[] = [];
  let runId: string | undefined;
  const answerOf = (key: string): ChatItem => {
    const run = runId ? runs[runId] : undefined;
    return {
      ...item(key, "assistant", "", run?.created_at ?? 0),
      ...extras(run),
      runId,
      feedback: run?.feedback,
      result: run?.assistant_result ?? {},
      stopped: run?.status === "cancelled",
    };
  };
  /** A question whose answer broke off before its first word. */
  const unanswered = (key: string) => {
    if (items.at(-1)?.role !== "user") return;
    const status = (runId && runs[runId]?.status) || "cancelled";
    items.push({
      ...answerOf(key),
      stopped: status === "cancelled",
      error: status === "failed" ? failureOf(runId ? runs[runId]?.error : null) : undefined,
    });
  };
  messages.forEach((message, index) => {
    if (message.role === "user") {
      unanswered(`a${index}`);
      runId = message.run_id ?? undefined;
      items.push({
        ...item(`u${index}`, "user", message.content, 0),
        files: message.files ?? [],
      });
      return;
    }
    let last = items.at(-1);
    if (last?.role !== "assistant") {
      last = answerOf(`a${index}`);
      items.push(last);
    }
    if (message.role === "tool") {
      const call = last.toolCalls.find(({ id }) => id === message.tool_call_ids[0]);
      if (!call) return;
      call.status = message.is_error ? "failed" : "done";
      call.output = message.content;
      return;
    }
    if (message.content) {
      last.content += message.content;
      last.parts = appendText(last.parts, message.content);
    }
    for (const [at, name] of message.tool_calls.entries()) {
      const id = message.tool_call_ids[at];
      const goesOn = paused || isGoing(runId && runs[runId]?.status);
      last.toolCalls.push({ id, name, status: goesOn ? "running" : "failed" });
      last.parts = appendTool(last.parts, id);
    }
  });
  unanswered(`a${messages.length}`);
  return items.map((entry) =>
    entry.role === "assistant"
      ? approvals.filter((card) => card.run_id === entry.runId).reduce(withApproval, entry)
      : entry,
  );
}

/** An earlier conversation of a page's assistant, as if it had been held in the panel. */
export function itemsOfPast(id: string, turns: AssistantPastTurn[]): ChatItem[] {
  return turns.flatMap(({ answer: text, at, question, record, steps = [] }, index) => {
    const callId = `${id}:${index}`;
    const calls = steps.map(({ input, name, ok, output }, step): ToolCall => ({
      id: `${callId}:${step}`,
      name,
      args: input,
      status: ok ? "done" : "failed",
      output: toolValue(output),
    }));
    const answered = item(`p${callId}`, "assistant", text, at);
    return [
      item(`q${callId}`, "user", question, at),
      {
        ...answered,
        parts: [
          ...(calls.length ? [{ kind: "tools" as const, ids: calls.map((call) => call.id) }] : []),
          ...answered.parts,
        ],
        toolCalls: [...calls, { id: callId, name: ASK_AGENT, status: "done" }],
        result: { pages: [{ call_id: callId, record }] },
      },
    ];
  });
}
