/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/app/locales/i18n";
import {
  BknAgentExecutionError,
  executionRequestError,
  parseExecutionFrame,
  startExecution,
  terminalError,
  type ExecutionEvent,
} from "@/modules/knowledge-network/services/bkn-agent-execution.service";

const tokenProvider = { getToken: () => "token-1", refresh: () => Promise.resolve("token-1") };

function sse(name: string, data: Record<string, unknown>): string {
  return `event: ${name}\ndata: ${JSON.stringify(data)}\n\n`;
}

/** Response whose body arrives in the given chunks, to exercise frame reassembly. */
function streamResponse(chunks: string[]): Response {
  const encoder = new TextEncoder();
  const body = new ReadableStream<Uint8Array>({
    start(controller) {
      for (const chunk of chunks) controller.enqueue(encoder.encode(chunk));
      controller.close();
    },
  });
  return new Response(body, { status: 200, headers: { "Content-Type": "text/event-stream" } });
}

const fetchMock = vi.fn<typeof fetch>();

beforeEach(async () => {
  await i18n.changeLanguage("zh-CN");
  fetchMock.mockReset();
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("parseExecutionFrame", () => {
  it("maps tool events by their real call id", () => {
    expect(
      parseExecutionFrame(
        sse("tool_finished", {
          tool_call_id: "call_1",
          name: "run_sql",
          status: "failed",
          output: "boom",
          error: "boom",
          duration_ms: 12,
          run_id: "r",
          sequence: 4,
        }),
      ),
    ).toEqual({
      type: "tool_finished",
      id: "call_1",
      name: "run_sql",
      status: "failed",
      output: "boom",
      error: "boom",
      errorKind: "error",
      durationMs: 12,
    });
  });

  it("reports missing usage as unavailable rather than zero", () => {
    expect(parseExecutionFrame(sse("usage", { available: false, usage: null }))).toEqual({
      type: "usage",
      usage: null,
    });
  });

  it("passes a built-in tool's progress through", () => {
    const progress = { canvas_result: { actions: [{ action_id: "1", type: "fit" }] } };
    expect(
      parseExecutionFrame(
        sse("tool_finished", {
          tool_call_id: "c",
          name: "canvas_control",
          status: "succeeded",
          output: "{}",
          progress,
        }),
      ),
    ).toMatchObject({ type: "tool_finished", progress });
  });

  it("keeps the whole result beside the answer", () => {
    const content = { answer: "好", canvas_result: { canvas_id: "c1", actions: [] } };
    expect(parseExecutionFrame(sse("result", { content, run_id: "r" }))).toEqual({
      type: "result",
      answer: "好",
      content,
    });
  });

  it("ignores unknown events and malformed data", () => {
    expect(parseExecutionFrame(sse("structured", { content: {} }))).toBeNull();
    expect(parseExecutionFrame("event: token\ndata: {not json\n\n")).toBeNull();
  });
});

describe("startExecution", () => {
  it("posts the fixed Agent and scope, and reassembles frames split across chunks", async () => {
    const body =
      sse("meta", { run_id: "run-1", thread_id: "thread-1", sequence: 1 }) +
      sse("token", { content: "答", sequence: 2 }) +
      sse("terminal", { status: "succeeded", sequence: 3 });
    fetchMock.mockResolvedValue(
      streamResponse([body.slice(0, 17), body.slice(17, 60), body.slice(60)]),
    );
    const events: ExecutionEvent[] = [];

    const terminal = await startExecution({
      base: "https://platform.example.com",
      tokenProvider,
      knId: "kn-1",
      message: "问题",
      clientRequestId: "req-1",
      threadId: "thread-1",
      onEvent: (event) => events.push(event),
    });

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://platform.example.com/api/bkn-agent/v1/executions");
    expect(JSON.parse(init?.body as string)).toEqual({
      agent_id: "studio_smart_qa",
      message: "问题",
      client_request_id: "req-1",
      thread_id: "thread-1",
      context: { kn_id: "kn-1" },
    });
    expect(new Headers(init?.headers).get("Authorization")).toBe("Bearer token-1");
    expect(events.map((event) => event.type)).toEqual(["meta", "token", "terminal"]);
    expect(terminal).toEqual({ type: "terminal", status: "succeeded", code: undefined });
  });

  it("posts another admitted Agent when the caller names it", async () => {
    fetchMock.mockResolvedValue(
      streamResponse([sse("terminal", { status: "succeeded", sequence: 1 })]),
    );

    await startExecution({
      base: "https://platform.example.com",
      tokenProvider,
      agentId: "graph_explorer_cypher",
      knId: "kn-1",
      message: "问题",
      clientRequestId: "req-1",
      onEvent: () => undefined,
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init?.body as string)).toMatchObject({
      agent_id: "graph_explorer_cypher",
      context: { kn_id: "kn-1" },
    });
  });

  it("names the chosen model only when the caller picks one", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(streamResponse([sse("terminal", { status: "succeeded", sequence: 1 })])),
    );
    const params = {
      base: "https://platform.example.com",
      tokenProvider,
      agentId: "graph_explorer",
      knId: "kn-1",
      message: "问题",
      clientRequestId: "req-1",
      onEvent: () => undefined,
    };

    await startExecution({ ...params, modelId: "model-7" });
    await startExecution(params);

    const [[, picked], [, platform]] = fetchMock.mock.calls;
    expect(JSON.parse(picked?.body as string)).toMatchObject({ model_id: "model-7" });
    expect(JSON.parse(platform?.body as string)).not.toHaveProperty("model_id");
  });

  it("says the thinking mode only when the caller sets it", async () => {
    fetchMock.mockImplementation(() =>
      Promise.resolve(streamResponse([sse("terminal", { status: "succeeded", sequence: 1 })])),
    );
    const params = {
      base: "https://platform.example.com",
      tokenProvider,
      agentId: "graph_explorer",
      knId: "kn-1",
      message: "问题",
      clientRequestId: "req-1",
      onEvent: () => undefined,
    };

    await startExecution({ ...params, thinking: "disabled" });
    await startExecution({ ...params, thinking: "enabled" });
    await startExecution({ ...params, thinking: "first" });
    await startExecution(params);

    const [off, on, first, unsaid] = fetchMock.mock.calls.map(
      ([, init]) => new Headers(init?.headers),
    );
    expect(off.get("x-bkn-agent-thinking-mode")).toBe("disabled");
    expect(on.get("x-bkn-agent-thinking-mode")).toBe("enabled");
    expect(first.get("x-bkn-agent-thinking-mode")).toBe("first");
    expect(unsaid.has("x-bkn-agent-thinking-mode")).toBe(false);
    expect(off.get("Accept")).toBe("text/event-stream");
  });

  it("sends extra context beside the network, which stays the caller's kn_id", async () => {
    fetchMock.mockResolvedValue(
      streamResponse([sse("terminal", { status: "succeeded", sequence: 1 })]),
    );

    await startExecution({
      base: "https://platform.example.com",
      tokenProvider,
      agentId: "graph_explorer",
      knId: "kn-1",
      message: "问题",
      clientRequestId: "req-1",
      context: { canvas: { canvas_id: "c1", revision: 3 }, kn_id: "other" },
      onEvent: () => undefined,
    });

    const [, init] = fetchMock.mock.calls[0];
    expect(JSON.parse(init?.body as string)).toMatchObject({
      context: { kn_id: "kn-1", canvas: { canvas_id: "c1", revision: 3 } },
    });
  });

  it("returns null when the stream closes without a terminal event", async () => {
    fetchMock.mockResolvedValue(streamResponse([sse("meta", { run_id: "run-1", thread_id: "t" })]));

    await expect(
      startExecution({
        base: "",
        tokenProvider,
        knId: "kn-1",
        message: "问题",
        clientRequestId: "req-1",
        onEvent: () => undefined,
      }),
    ).resolves.toBeNull();
  });

  // openbkn-ee#1763: an order number the server wrote as Infinity made a query's whole
  // tool_finished frame invalid JSON; it was dropped unseen and the run still ended
  // "succeeded" with that step missing.
  const BROKEN_STEP =
    'event: tool_finished\ndata: {"tool_call_id": "call-\\"7\\"", "name": "run_cypher", "status": "succeeded",' +
    ' "output": {"table": {"rows": [{"o": Infinity}]}}, "sequence": 3}\n\n';

  async function run(body: string): Promise<{
    terminal: Awaited<ReturnType<typeof startExecution>>;
    events: ExecutionEvent[];
    logged: unknown[][];
  }> {
    fetchMock.mockResolvedValue(streamResponse([body]));
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const events: ExecutionEvent[] = [];
    try {
      const terminal = await startExecution({
        base: "",
        tokenProvider,
        knId: "kn-1",
        message: "问题",
        clientRequestId: "req-1",
        onEvent: (event) => events.push(event),
      });
      return { terminal, events, logged: error.mock.calls };
    } finally {
      error.mockRestore();
    }
  }

  it("shows a tool result it cannot read as a failed call and logs it", async () => {
    const { terminal, events, logged } = await run(
      sse("meta", { run_id: "run-9", thread_id: "t", sequence: 1 }) +
        sse("tool_started", {
          tool_call_id: 'call-"7"',
          name: "run_cypher",
          input: {},
          sequence: 2,
        }) +
        BROKEN_STEP +
        sse("result", { content: { answer: "答" }, sequence: 4 }) +
        sse("terminal", { status: "succeeded", sequence: 5 }),
    );

    expect(events.map((event) => event.type)).toEqual([
      "meta",
      "tool_started",
      "tool_finished",
      "result",
      "terminal",
    ]);
    expect(events[2]).toEqual({
      type: "tool_finished",
      id: 'call-"7"',
      name: "run_cypher",
      status: "failed",
      output: undefined,
      error: "这一步的结果不是合法的 JSON，无法读取，因此没有显示",
      errorKind: "error",
    });
    expect(terminal?.status).toBe("succeeded");
    expect(logged).toHaveLength(1);
    expect(String(logged[0][0])).toContain("bkn-agent run run-9: its tool_finished event");
  });

  it("reads the committed run when the result itself cannot be read", async () => {
    const { terminal, events, logged } = await run(
      sse("meta", { run_id: "run-9", thread_id: "t", sequence: 1 }) +
        'event: result\ndata: {"content": {"answer": "答", "n": NaN}, "sequence": 2}\n\n' +
        sse("terminal", { status: "succeeded", sequence: 3 }),
    );

    expect(events.map((event) => event.type)).toEqual(["meta", "terminal"]);
    // Null sends the caller to getExecution, as for a stream that dropped.
    expect(terminal).toBeNull();
    expect(logged).toHaveLength(1);
  });

  it("keeps a failed run's own terminal when its result cannot be read", async () => {
    const { terminal } = await run(
      'event: result\ndata: {"content": {"n": Infinity}}\n\n' +
        sse("terminal", { status: "failed", error: { code: "BknAgent.Chat.Timeout" } }),
    );

    expect(terminal).toMatchObject({ status: "failed", code: "BknAgent.Chat.Timeout" });
  });

  it("only logs other events it cannot read", async () => {
    const { terminal, events, logged } = await run(
      "event: token\ndata: {not json\n\n" + sse("terminal", { status: "succeeded" }),
    );

    expect(events.map((event) => event.type)).toEqual(["terminal"]);
    expect(terminal?.status).toBe("succeeded");
    expect(String(logged[0][0])).toContain("bkn-agent run (unknown): its token event");
  });

  it("throws the server's localized envelope for a rejected request", async () => {
    fetchMock.mockResolvedValue(
      new Response(
        JSON.stringify({ code: "BknAgent.Thread.Busy", description: "会话正在处理中" }),
        { status: 409, headers: { "Content-Type": "application/json" } },
      ),
    );

    const error = await startExecution({
      base: "",
      tokenProvider,
      knId: "kn-1",
      message: "问题",
      clientRequestId: "req-1",
      onEvent: () => undefined,
    }).catch((e: unknown) => e);

    expect(error).toBeInstanceOf(BknAgentExecutionError);
    expect(error).toMatchObject({
      status: 409,
      code: "BknAgent.Thread.Busy",
      message: "会话正在处理中",
    });
  });
});

describe("error mapping", () => {
  it("gives timeouts a dedicated, retryable message", () => {
    expect(terminalError("BknAgent.Chat.Timeout")).toMatchObject({
      message: i18n.t("knowledgeNetwork.agentChat.execution.errors.timeout"),
      retryable: true,
    });
  });

  it("does not offer retry for a permission failure", () => {
    expect(terminalError("BknAgent.Execution.Forbidden").retryable).toBe(false);
  });

  it("keeps the server message for other rejections", () => {
    expect(
      executionRequestError(
        new BknAgentExecutionError("没有权限", 403, "BknAgent.Execution.Forbidden"),
      ),
    ).toMatchObject({ message: "没有权限", retryable: false });
  });

  it("names the real failure: category plus the upstream's own message", () => {
    const event = parseExecutionFrame(
      sse("terminal", {
        status: "failed",
        run_id: "run-9",
        error: {
          code: "BknAgent.Model.Unavailable",
          detail: "模型服务暂时不可用。",
          upstream: { code: "ModelFactory.Down", message: "模型工厂暂时无法访问数据库。" },
        },
      }),
    );
    expect(event).toMatchObject({ type: "terminal", runId: "run-9" });
    const terminal = event as Extract<ExecutionEvent, { type: "terminal" }>;
    const error = terminalError(terminal.code, terminal);
    expect(error.message).toBe(
      `${i18n.t("knowledgeNetwork.agentChat.execution.errors.modelUnavailable")}：模型工厂暂时无法访问数据库。`,
    );
    expect(error.detail).toContain("upstream: ModelFactory.Down");
    expect(error.detail).toContain("run_id: run-9");
    expect(error.retryable).toBe(true);
  });

  it("does not offer retry when the model rejected the request", () => {
    expect(terminalError("BknAgent.Model.Rejected").retryable).toBe(false);
  });

  it.each(["zh-CN", "en-US"])(
    "explains a missing model answer and offers retry (%s)",
    async (lng) => {
      const previous = i18n.language;
      await i18n.changeLanguage(lng);
      try {
        const key = "knowledgeNetwork.agentChat.execution.errors.modelNoAnswer";
        expect(i18n.exists(key)).toBe(true);
        const error = terminalError("BknAgent.Model.NoAnswer", { detail: "server text" });
        expect(error).toMatchObject({ message: i18n.t(key), retryable: true });
        expect(error.message).not.toBe("server text");
      } finally {
        await i18n.changeLanguage(previous);
      }
    },
  );

  it("falls back to the server's own text for codes it does not know", () => {
    expect(terminalError("BknAgent.Something.New", { detail: "服务端说明" }).message).toBe(
      "服务端说明",
    );
  });
});
