/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/**
 * ChatPane drives BKN Agent executions: it keeps one server thread per network, stops
 * through the cancel API, reports failed terminals, recovers a run whose stream dropped,
 * and keeps history written by the former browser loop readable.
 */

import { act, cleanup, render, screen } from "@testing-library/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import { setRequestEntitlementSnapshot } from "@/framework/entitlement/entitlement-context";
import i18n from "@/app/locales/i18n";
import {
  BknAgentExecutionError,
  type ExecutionEvent,
} from "@/modules/knowledge-network/services/bkn-agent-execution.service";

import {
  recordKnVersioning,
  resetKnVersionContextForTests,
  setKnVersionView,
} from "@/modules/knowledge-network/services/shared/kn-version-context";

import { ChatPane, type ChatPaneHandle } from "./ChatPane";

type ExecutionModule =
  typeof import("@/modules/knowledge-network/services/bkn-agent-execution.service");

const { startExecution, cancelExecution, getExecution } = vi.hoisted(() => ({
  startExecution: vi.fn<ExecutionModule["startExecution"]>(),
  cancelExecution: vi.fn<ExecutionModule["cancelExecution"]>(),
  getExecution: vi.fn<ExecutionModule["getExecution"]>(),
}));

vi.mock(
  "@/modules/knowledge-network/services/bkn-agent-execution.service",
  async (importOriginal) => ({
    ...(await importOriginal<ExecutionModule>()),
    startExecution,
    cancelExecution,
    getExecution,
  }),
);

vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));

const KN = "kn-demo";
const HISTORY_KEY = `bkn-studio:agentchat:${KN}`;

type Terminal = Extract<ExecutionEvent, { type: "terminal" }>;
const meta = (runId: string, threadId: string): ExecutionEvent => ({
  type: "meta",
  runId,
  threadId,
});
const succeeded: Terminal = { type: "terminal", status: "succeeded" };

const tick = () => new Promise((resolve) => setTimeout(resolve, 0));

/** Streams after a tick, like the network, so the pane renders its busy state first. */
function streams(events: ExecutionEvent[], terminal: Terminal | null = succeeded) {
  startExecution.mockImplementationOnce(async ({ onEvent }) => {
    await tick();
    for (const event of events) onEvent(event);
    if (terminal) onEvent(terminal);
    return terminal;
  });
}

function renderPane(deepThinking?: boolean) {
  const ref = createRef<ChatPaneHandle>();
  render(
    <ChatPane
      ref={ref}
      deepThinking={deepThinking}
      env={{ base: "https://platform.example.com", token: "token-1", knId: KN }}
      tokenProvider={{ getToken: () => "token-1", refresh: () => Promise.resolve("token-1") }}
      knSummary={null}
      suggestions={[]}
      pageScrollRef={createRef<HTMLDivElement>()}
    />,
  );
  return ref;
}

/**
 * Sends, then lets the turn settle in a separate act so the busy state commits before the
 * turn ends; the pane persists history on that busy-to-idle transition.
 */
async function send(ref: ReturnType<typeof renderPane>, text: string) {
  act(() => ref.current?.send(text));
  await act(async () => {
    for (let i = 0; i < 5; i++) await tick();
  });
}

function saved(): { threadId?: string; messages?: unknown[] } {
  return JSON.parse(localStorage.getItem(HISTORY_KEY) ?? "{}") as {
    threadId?: string;
    messages?: unknown[];
  };
}

beforeEach(async () => {
  await i18n.changeLanguage("zh-CN");
  localStorage.clear();
  sessionStorage.clear();
  resetKnVersionContextForTests();
  vi.resetAllMocks();
});

afterEach(() => {
  setRequestEntitlementSnapshot(null);
  cleanup();
});

describe("ChatPane BKN Agent execution", () => {
  it("submits the network scope, then continues in the thread the server issued", async () => {
    streams([meta("run-1", "thread-1"), { type: "token", content: "第一轮答复" }]);
    streams([meta("run-2", "thread-1"), { type: "token", content: "第二轮答复" }]);
    const ref = renderPane();

    await send(ref, "第一问");
    expect(startExecution.mock.calls[0][0]).toMatchObject({
      knId: KN,
      message: "第一问",
      threadId: undefined,
    });
    expect(screen.getByText("第一轮答复")).toBeTruthy();
    expect(saved().threadId).toBe("thread-1");

    await send(ref, "第二问");
    expect(startExecution.mock.calls[1][0].threadId).toBe("thread-1");
    // Each send is a new request, so it needs its own idempotency key.
    expect(startExecution.mock.calls[1][0].clientRequestId).not.toBe(
      startExecution.mock.calls[0][0].clientRequestId,
    );
  });

  it("thinks for the first call only, and before every call with deep thinking on", async () => {
    streams([meta("run-1", "thread-1"), { type: "token", content: "答复" }]);
    await send(renderPane(), "问题");
    expect(startExecution.mock.calls[0][0].thinking).toBe("first");
    cleanup();

    streams([meta("run-2", "thread-2"), { type: "token", content: "答复" }]);
    await send(renderPane(true), "问题");
    expect(startExecution.mock.calls[1][0].thinking).toBe("enabled");
  });

  it("sends the version on screen with every turn, so a draft view runs against the draft", async () => {
    setRequestEntitlementSnapshot({
      capabilities: [],
      edition: "professional",
      extensions: [],
      features: [],
      licensed: true,
      limits: {},
      state: "valid",
    });
    streams([meta("run-1", "thread-1")]);
    streams([meta("run-2", "thread-1")]);
    streams([meta("run-3", "thread-1")]);
    recordKnVersioning(
      KN,
      {
        enabled: true,
        running_version: 1,
        previous_version: 0,
        full_history: true,
        draft: { base_version: 1, has_changes: true, outdated: false, revision: 7 },
      },
      ["modify"],
    );
    const ref = renderPane();

    // The draft is the default view of a user who can modify the network. The revision seen
    // (7) is left out, so a draft edited elsewhere since does not fail the turn downstream.
    await send(ref, "第一问");
    expect(startExecution.mock.calls[0][0].context).toEqual({ kn_version: "draft" });

    // Switching inside the conversation changes the next turn, not the thread.
    setKnVersionView(KN, "running");
    await send(ref, "第二问");
    expect(startExecution.mock.calls[1][0].context).toEqual({ kn_version: "running" });
    expect(startExecution.mock.calls[1][0].threadId).toBe("thread-1");

    setKnVersionView(KN, 1);
    await send(ref, "第三问");
    expect(startExecution.mock.calls[2][0].context).toEqual({ kn_version: "1" });
  });

  it("sends no version for a network without versioning", async () => {
    streams([meta("run-1", "thread-1")]);
    recordKnVersioning(KN, { enabled: false } as Parameters<typeof recordKnVersioning>[1], [
      "modify",
    ]);
    const ref = renderPane();

    await send(ref, "问");

    expect(startExecution.mock.calls[0][0].context).toEqual({});
  });

  it("restores the thread after reload and drops it on clear", async () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ messages: [], threadId: "thread-9" }));
    streams([meta("run-1", "thread-9")]);
    streams([meta("run-2", "thread-10")]);
    const ref = renderPane();

    await send(ref, "继续");
    expect(startExecution.mock.calls[0][0].threadId).toBe("thread-9");

    act(() => ref.current?.clear());
    await send(ref, "重新开始");
    expect(startExecution.mock.calls[1][0].threadId).toBeUndefined();
  });

  it("stop cancels the run on the server and marks the turn stopped", async () => {
    let signal: AbortSignal | undefined;
    startExecution.mockImplementationOnce(
      ({ onEvent, signal: s }) =>
        new Promise((_, reject) => {
          signal = s;
          onEvent(meta("run-1", "thread-1"));
          s?.addEventListener("abort", () => reject(new DOMException("aborted", "AbortError")));
        }),
    );
    cancelExecution.mockResolvedValue({
      run_id: "run-1",
      thread_id: "thread-1",
      status: "running",
    });
    const ref = renderPane();

    await send(ref, "慢问题");
    await act(async () => {
      ref.current?.stop();
      await tick();
    });

    expect(cancelExecution).toHaveBeenCalledWith(expect.objectContaining({ runId: "run-1" }));
    expect(signal?.aborted).toBe(true);
    expect(saved().messages?.at(-1)).toMatchObject({ role: "assistant", stopped: true });
  });

  it("shows a failed terminal as a retryable error", async () => {
    streams([meta("run-1", "thread-1")], {
      type: "terminal",
      status: "failed",
      code: "BknAgent.Chat.Timeout",
    });
    const ref = renderPane();

    await send(ref, "问题");
    expect(
      screen.getByText(i18n.t("knowledgeNetwork.agentChat.execution.errors.timeout")),
    ).toBeTruthy();
    expect(
      screen.getByText(i18n.t("knowledgeNetwork.agentChat.chatPane.error.retry")),
    ).toBeTruthy();
  });

  it("reads the committed result when the stream ends without a terminal", async () => {
    streams([meta("run-1", "thread-1")], null);
    getExecution.mockResolvedValue({
      run_id: "run-1",
      thread_id: "thread-1",
      status: "succeeded",
      result: { answer: "已提交的答复" },
    });
    const ref = renderPane();

    await send(ref, "问题");
    expect(getExecution).toHaveBeenCalledWith(expect.objectContaining({ runId: "run-1" }));
    expect(screen.getByText("已提交的答复")).toBeTruthy();
  });

  it("starts a new thread when the server no longer knows the saved one", async () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ messages: [], threadId: "gone" }));
    startExecution.mockRejectedValueOnce(
      new BknAgentExecutionError("thread 不存在", 404, "BknAgent.NotFound"),
    );
    streams([meta("run-2", "thread-new"), { type: "token", content: "新线程答复" }]);
    const ref = renderPane();

    await send(ref, "问题");
    expect(startExecution.mock.calls.map(([params]) => params.threadId)).toEqual([
      "gone",
      undefined,
    ]);
    expect(screen.getByText("新线程答复")).toBeTruthy();
    expect(saved().threadId).toBe("thread-new");
  });

  it("explains an unpublished Agent instead of a generic not-found", async () => {
    startExecution.mockRejectedValueOnce(
      new BknAgentExecutionError("Agent 不存在", 404, "BknAgent.NotFound"),
    );
    const ref = renderPane();

    await send(ref, "问题");
    expect(
      screen.getByText(i18n.t("knowledgeNetwork.agentChat.execution.errors.agentNotReady")),
    ).toBeTruthy();
  });

  it("keeps history from the former browser loop readable", () => {
    localStorage.setItem(
      HISTORY_KEY,
      JSON.stringify({
        messages: [
          { role: "user", content: "旧问题" },
          { role: "assistant", content: "旧答复", reasoning: "旧思考" },
        ],
        model: "qwen-test",
        systemPrompt: "旧提示词",
      }),
    );
    renderPane();

    expect(screen.getByText("旧问题")).toBeTruthy();
    expect(screen.getByText("旧答复")).toBeTruthy();
  });

  it("lists the business rules and terms a tool handed the Agent under the call", async () => {
    const output = {
      object_types: [
        {
          id: "po",
          rules: [{ id: "R-001", title: "大额采购订单审批", text: "超过 50 万元须审批" }],
        },
      ],
      rules: [
        { id: "R-001", title: "大额采购订单审批", text: "超过 50 万元须审批" },
        { id: "R-004", title: "长交期采购订单口径", text: "交期晚于下单日期 30 天以上" },
      ],
      terms: [{ term: "采购订单", matched: "PO", definition: "发给供应商的正式采购单据" }],
    };
    streams([
      meta("run-1", "thread-1"),
      { type: "tool_started", id: "c1", name: "search_schema", input: { query: "PO 长交期" } },
      {
        type: "tool_finished",
        id: "c1",
        name: "search_schema",
        status: "succeeded",
        output: [{ type: "text", text: JSON.stringify(output) }],
      },
      { type: "token", content: "按 R-004 口径统计。" },
    ]);
    const ref = renderPane();

    await send(ref, "PO 里长交期的有多少");
    const hits = screen.getByTestId("agent-chat-knowledge-hits");
    expect(hits.textContent).toContain("R-001大额采购订单审批");
    expect(hits.textContent).toContain("R-004长交期采购订单口径");
    expect(hits.textContent).toContain("PO → 采购订单");
    // Each rule once, though two places carried R-001.
    expect(hits.textContent?.match(/R-001/g)).toHaveLength(1);
  });

  it("shows no business knowledge line for results without rules or terms", async () => {
    streams([
      meta("run-1", "thread-1"),
      { type: "tool_started", id: "c1", name: "search_schema", input: {} },
      {
        type: "tool_finished",
        id: "c1",
        name: "search_schema",
        status: "succeeded",
        output: [{ type: "text", text: JSON.stringify({ object_types: [{ id: "po" }] }) }],
      },
    ]);
    const ref = renderPane();

    await send(ref, "问题");
    expect(screen.queryByTestId("agent-chat-knowledge-hits")).toBeNull();
  });

  it("closes a tool call that never finished when the turn ends", async () => {
    streams(
      [meta("run-1", "thread-1"), { type: "tool_started", id: "c1", name: "run_sql", input: {} }],
      { type: "terminal", status: "failed", code: "BknAgent.Execution.Failed" },
    );
    const ref = renderPane();

    await send(ref, "问题");
    const assistant = saved().messages?.at(-1) as {
      toolCalls: { status: string; error?: string; latencyMs?: number }[];
    };
    expect(assistant.toolCalls[0]).toMatchObject({
      status: "error",
      error: i18n.t("knowledgeNetwork.agentChat.chatPane.toolCall.interrupted"),
    });
    expect(typeof assistant.toolCalls[0].latencyMs).toBe("number");
  });

  it("replaces a partially streamed answer with the committed one after a dropped stream", async () => {
    streams([meta("run-1", "thread-1"), { type: "token", content: "半截答" }], null);
    getExecution.mockResolvedValue({
      run_id: "run-1",
      thread_id: "thread-1",
      status: "succeeded",
      result: { answer: "完整的答复" },
    });
    const ref = renderPane();

    await send(ref, "问题");
    expect(screen.getByText("完整的答复")).toBeTruthy();
    expect(screen.queryByText("半截答")).toBeNull();
  });

  it("shows the committed answer when a run streamed only its result", async () => {
    streams([
      meta("run-1", "thread-1"),
      { type: "result", answer: "幂等重放的答复", content: { answer: "幂等重放的答复" } },
    ]);
    const ref = renderPane();

    await send(ref, "问题");
    expect(screen.getByText("幂等重放的答复")).toBeTruthy();
  });

  it("keeps the saved thread when the Agent itself is unpublished", async () => {
    localStorage.setItem(HISTORY_KEY, JSON.stringify({ messages: [], threadId: "keep-me" }));
    startExecution.mockRejectedValue(
      new BknAgentExecutionError("Agent 不存在", 404, "BknAgent.NotFound"),
    );
    const ref = renderPane();

    await send(ref, "问题");
    expect(
      screen.getByText(i18n.t("knowledgeNetwork.agentChat.execution.errors.agentNotReady")),
    ).toBeTruthy();
    expect(saved().threadId).toBe("keep-me");
  });
});
