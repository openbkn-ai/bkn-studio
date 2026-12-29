/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import type {
  Approval,
  Execution,
  ThreadMessage,
  UndoCall,
} from "@/modules/assistant/types/assistant";
import type { ExecutionEvent } from "@/shared/agent-stream";

import { chatReducer, citationsOf, emptyChat, itemsOfThread, type ChatState } from "./chat-reducer";

const card: Approval = {
  approval_id: "a1",
  run_id: "r1",
  thread_id: "t1",
  task_id: null,
  status: "pending",
  expires_at: 1,
  created_at: 0,
  items: [],
};

const undo: UndoCall = {
  tool_call_id: "c1",
  tool: "remember",
  method: "DELETE",
  path: "/memories/m1",
};

const source = (block_id: string, index: number) => ({
  index,
  block_id,
  document_name: "Policy",
  page_no: 1,
  section_path: null,
  excerpt: block_id,
});

const asked = () => chatReducer(emptyChat, { type: "send", text: "hello", files: [], at: 1 });
const feed = (state: ChatState, ...events: ExecutionEvent[]) =>
  events.reduce((next, event) => chatReducer(next, { type: "event", event }), state);

describe("chatReducer", () => {
  it("builds the answer from the stream and takes the thread id", () => {
    const state = feed(
      asked(),
      { type: "meta", runId: "r1", threadId: "t1" },
      { type: "token", content: "Hel" },
      { type: "token", content: "lo" },
      { type: "result", answer: "Hello", content: {} },
    );

    expect(state.threadId).toBe("t1");
    expect(state.items.at(-1)).toMatchObject({ runId: "r1", content: "Hello" });
    expect(state.items.at(-1)?.parts).toEqual([{ kind: "text", text: "Hello" }]);
  });

  it("replaces a stream that lost part of the answer", () => {
    const state = feed(
      asked(),
      { type: "token", content: "Hel" },
      { type: "result", answer: "Hello", content: {} },
    );

    expect(state.items.at(-1)?.content).toBe("Hello");
  });

  it("keeps one card and updates it where it was asked", () => {
    let state = feed(asked(), { type: "interrupt", data: card } as unknown as ExecutionEvent);
    state = chatReducer(state, { type: "approval", approval: { ...card, status: "decided" } });

    expect(state.items.at(-1)?.approvals).toEqual([{ ...card, status: "decided" }]);
    expect(state.items.at(-1)?.parts).toEqual([{ kind: "approval", id: "a1" }]);
  });

  it("drops a waiting card when the user says something new", () => {
    let state = feed(asked(), { type: "interrupt", data: card } as unknown as ExecutionEvent);
    state = chatReducer(state, { type: "send", text: "never mind", files: [], at: 2 });

    expect(state.items[1]?.approvals[0]?.status).toBe("superseded");
  });

  const said = (message: Partial<ThreadMessage>): ThreadMessage => ({
    role: "assistant",
    content: "",
    tool_calls: [],
    tool_call_ids: [],
    is_error: false,
    ...message,
  });
  const question = said({ role: "user", content: "q", run_id: "r1" });

  it("shows a stored conversation as one answer for each question", () => {
    const declined = { ...card, status: "decided", items: [{ item_id: "c2" }] } as Approval;
    const items = itemsOfThread({
      messages: [
        question,
        said({ tool_calls: ["list_tasks", "start_task"], tool_call_ids: ["c1", "c2"] }),
        said({ role: "tool", content: "turned down", tool_call_ids: ["c2"], is_error: true }),
        said({ role: "tool", content: "none", tool_call_ids: ["c1"] }),
        said({ content: "done" }),
      ],
      runs: { r1: { created_at: 5, status: "succeeded", assistant_result: { undo: [undo] } } },
      approvals: [declined],
    });

    expect(items).toHaveLength(2);
    expect(items[1]).toMatchObject({ runId: "r1", content: "done", result: { undo: [undo] } });
    expect(items[1]?.toolCalls).toMatchObject([
      { id: "c1", name: "list_tasks", status: "done", output: "none" },
      { id: "c2", name: "start_task", status: "failed", output: "turned down" },
    ]);
    // The card stays below the steps it was about.
    expect(items[1]?.approvals).toEqual([declined]);
    expect(items[1]?.parts.map((part) => part.kind)).toEqual(["tools", "approval", "text"]);
  });

  it("says of a stored question without an answer whether it was stopped or went wrong", () => {
    const thread = (status: "cancelled" | "failed") => ({
      messages: [question],
      runs: { r1: { created_at: 5, status, assistant_result: {} } },
      approvals: [],
    });

    expect(itemsOfThread(thread("cancelled"))[1]).toMatchObject({ runId: "r1", stopped: true });
    expect(itemsOfThread(thread("failed"))[1]?.error).toBeDefined();

    // Why the model refused is there after a reload as it was when it happened.
    const error = {
      code: "BknAgent.Model.CallFailed",
      detail: "The model service refused the request.",
      upstream: { code: "Unauthorized", message: "The access token has expired." },
    };
    const live = feed(
      { ...emptyChat, items: itemsOfThread(thread("cancelled")) },
      { type: "terminal", status: "failed", ...error },
    );
    const stored = thread("failed");
    const kept = itemsOfThread({ ...stored, runs: { r1: { ...stored.runs.r1, error } } });
    for (const items of [live.items, kept]) {
      expect(items[1]?.error).toMatchObject({ code: error.code, reason: error.upstream });
    }
  });

  it("goes on with a waiting call of a stored conversation instead of showing it twice", () => {
    const stored = {
      messages: [question, said({ tool_calls: ["start_task"], tool_call_ids: ["c1"] })],
      runs: {},
      approvals: [],
    };
    const waiting = itemsOfThread({ ...stored, paused: { run_id: "r1" } as Execution });
    expect(waiting[1]?.toolCalls).toMatchObject([{ id: "c1", status: "running" }]);
    expect(itemsOfThread(stored)[1]?.toolCalls).toMatchObject([{ status: "failed" }]);

    const state = feed(
      { ...emptyChat, items: waiting },
      { type: "tool_started", id: "c1", name: "start_task", input: {} },
      {
        type: "tool_finished",
        id: "c1",
        name: "start_task",
        status: "succeeded",
        output: "ok",
        durationMs: 3,
      },
    );
    expect(state.items[1]?.toolCalls).toMatchObject([{ id: "c1", status: "done", output: "ok" }]);
    expect(state.items[1]?.parts).toEqual([{ kind: "tools", ids: ["c1"] }]);
  });

  it("numbers its own sources and those of the Agents it sent out as one list", () => {
    const state = feed(
      asked(),
      {
        type: "tool_finished",
        id: "c1",
        name: "dispatch_subagents",
        status: "succeeded",
        output: "",
        progress: { assistant_result: { sources: [source("b1", 1), source("b2", 2)] } },
      },
      {
        type: "tool_finished",
        id: "c2",
        name: "read_subagent_results",
        status: "succeeded",
        output: "",
        progress: { assistant_result: { sources: [source("b1", 1), source("b3", 1)] } },
      },
    );

    expect(
      citationsOf(state.items.at(-1)!).map(({ block_id, index }) => `${index} ${block_id}`),
    ).toEqual(["1 b1", "2 b2", "3 b3"]);
  });
});
