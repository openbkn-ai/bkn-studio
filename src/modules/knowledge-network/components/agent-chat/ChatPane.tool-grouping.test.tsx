/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/**
 * Transcript segmentation. A turn runs several steps, so tool calls and text
 * interleave; the panel must keep that order, fold each run of consecutive calls into
 * one closed group, and start a new group after text is emitted.
 */

import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import type { EditorProps } from "@monaco-editor/react";
import { createRef } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import i18n from "@/app/locales/i18n";
import type { ExecutionEvent } from "@/modules/knowledge-network/services/bkn-agent-execution.service";

import { ChatPane, type ChatPaneHandle } from "./ChatPane";

type ExecutionModule =
  typeof import("@/modules/knowledge-network/services/bkn-agent-execution.service");

const { startExecution } = vi.hoisted(() => ({
  startExecution: vi.fn<ExecutionModule["startExecution"]>(),
}));

vi.mock(
  "@/modules/knowledge-network/services/bkn-agent-execution.service",
  async (importOriginal) => ({
    ...(await importOriginal<ExecutionModule>()),
    startExecution,
  }),
);

vi.mock("react-router-dom", () => ({ useNavigate: () => vi.fn() }));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { success: vi.fn(), error: vi.fn() } }),
}));
vi.mock("@/framework/monaco/MonacoEditor", () => ({
  MonacoEditor: ({ value }: EditorProps) => <pre data-testid="run-code-editor">{value}</pre>,
}));

const call = (id: string, name: string, input: unknown = {}): ExecutionEvent => ({
  type: "tool_started",
  id,
  name,
  input,
});
const done = (id: string, name: string): ExecutionEvent => ({
  type: "tool_finished",
  id,
  name,
  status: "succeeded",
  output: "ok",
  durationMs: 5,
});
const token = (content: string): ExecutionEvent => ({ type: "token", content });
const succeeded: Extract<ExecutionEvent, { type: "terminal" }> = {
  type: "terminal",
  status: "succeeded",
};

/** Replays events synchronously, then reports success. */
function streams(events: ExecutionEvent[]) {
  startExecution.mockImplementation(({ onEvent }) => {
    for (const event of events) onEvent(event);
    onEvent(succeeded);
    return Promise.resolve(succeeded);
  });
}

function renderPane() {
  const ref = createRef<ChatPaneHandle>();
  render(
    <ChatPane
      ref={ref}
      env={{ base: "https://platform.example.com", token: "token-1", knId: "kn-demo" }}
      tokenProvider={{ getToken: () => "token-1", refresh: () => Promise.resolve("token-1") }}
      knSummary={null}
      suggestions={[]}
      pageScrollRef={createRef<HTMLDivElement>()}
    />,
  );
  return ref;
}

beforeEach(async () => {
  await i18n.changeLanguage("zh-CN");
  localStorage.clear();
  vi.clearAllMocks();
});

afterEach(cleanup);

describe("ChatPane 工具调用折叠", () => {
  it("已保存的历史字符串参数可预览，原始历史保持不变", () => {
    const code = "if True:\r\n\tprint('中文')";
    const args = JSON.stringify({ code, language: "python" });
    localStorage.setItem(
      "bkn-studio:agentchat:kn-demo",
      JSON.stringify({
        messages: [
          {
            role: "assistant",
            content: "",
            toolCalls: [
              {
                id: "history-code",
                name: "run_code",
                args,
                status: "done",
                result: "ok",
                startedAt: 0,
              },
            ],
          },
        ],
      }),
    );
    renderPane();
    fireEvent.click(screen.getByText("run_code"));
    expect(screen.getByTestId("run-code-editor").textContent).toBe(code);
    fireEvent.click(screen.getByRole("tab", { name: "原始参数" }));
    expect(screen.getByLabelText("原始参数", { selector: "pre" }).textContent).toBe(
      JSON.stringify(args, null, 2),
    );
    expect(startExecution).not.toHaveBeenCalled();
  });
  it.each([
    ["单行 AI 代码", { code: "x = 1; print(x)" }, "x = 1; print(x)"],
    ["多行", { code: "if True:\n    print(1)" }, "if True:\n    print(1)"],
    ["字面量反斜杠", { code: String.raw`print("a\nb")` }, String.raw`print("a\nb")`],
  ])("run_code %s 接入真实调用卡片", async (_, args, code) => {
    const eventArgs = {
      ...args,
      kn_id: "kn-demo",
      bkn_context: { conversation_id: "conv_1", interaction_id: "int_1" },
    };
    streams([call("code-1", "run_code", eventArgs), done("code-1", "run_code")]);
    const ref = renderPane();
    await act(async () => {
      ref.current?.send("查看代码");
      await Promise.resolve();
    });
    fireEvent.click(screen.getByText("run_code"));
    expect(screen.getByTestId("run-code-editor").textContent).toBe(code);
    fireEvent.click(screen.getByRole("tab", { name: "原始参数" }));
    const rawParameters = JSON.parse(
      screen.getByLabelText("原始参数", { selector: "pre" }).textContent ?? "{}",
    ) as Record<string, unknown>;
    expect(rawParameters).toEqual(eventArgs);
  });

  it.each([
    ["run_code", { code: null }],
    ["run_shell", { code: "保持旧展示" }],
  ])("%s 的非代码参数保持原有展示", async (name, args) => {
    streams([call("other", name, args), done("other", name)]);
    const ref = renderPane();
    await act(async () => {
      ref.current?.send("查看参数");
      await Promise.resolve();
    });
    fireEvent.click(screen.getByText(name));
    expect(screen.queryByRole("tab", { name: "代码" })).toBeNull();
    const raw = [...document.querySelectorAll("pre")].find((node) =>
      node.textContent?.startsWith("{"),
    );
    expect(JSON.parse(raw?.textContent ?? "{}")).toMatchObject(args);
  });
  it("连续调用折叠成一组，出文字后重新开一组", async () => {
    streams([
      call("c1", "search_schema"),
      done("c1", "search_schema"),
      call("c2", "run_sql", { sql: "SELECT 1" }),
      done("c2", "run_sql"),
      token("中间结论"),
      call("c3", "run_sql", { sql: "SELECT 2" }),
      done("c3", "run_sql"),
      call("c4", "run_sql", { sql: "SELECT 3" }),
      done("c4", "run_sql"),
      token("最终答复"),
    ]);

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    const groups = screen.getAllByText("已调用工具 2 次");
    expect(groups).toHaveLength(2);

    // Groups stay closed, so no request or response body is rendered yet.
    expect(document.querySelectorAll("pre")).toHaveLength(0);

    // Order matters: the first run, then the text it produced, then the next run.
    const text = document.body.textContent ?? "";
    expect(text.indexOf("中间结论")).toBeGreaterThan(text.indexOf("已调用工具 2 次"));
    expect(text.lastIndexOf("已调用工具 2 次")).toBeGreaterThan(text.indexOf("中间结论"));
    expect(text.indexOf("最终答复")).toBeGreaterThan(text.lastIndexOf("已调用工具 2 次"));

    // Expanding one group reveals only that run's cards.
    fireEvent.click(groups[0]);
    expect(screen.getByText("search_schema")).toBeTruthy();
    expect(screen.getAllByText("run_sql")).toHaveLength(1);
  });

  it("第二次调用到达时，已展开的卡片不被收回去", async () => {
    let emit!: (event: ExecutionEvent) => void;
    let finishRun!: () => void;
    startExecution.mockImplementation(
      ({ onEvent }) =>
        new Promise((resolve) => {
          emit = onEvent;
          finishRun = () => resolve(succeeded);
        }),
    );

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    // A run starts as a bare card; the user expands it to read the request.
    act(() => {
      emit(call("c1", "run_sql", { sql: "SELECT 1" }));
    });
    fireEvent.click(screen.getByText("run_sql"));
    expect(document.querySelectorAll("pre").length).toBeGreaterThan(0);

    // The second call swaps the bare card for the group. Expansion must survive that swap,
    // otherwise the card the user is reading closes mid-stream.
    act(() => {
      emit(call("c2", "search_schema"));
    });
    expect(screen.getByText("已调用工具 2 次")).toBeTruthy();
    expect(
      [...document.querySelectorAll("pre")].some((node) =>
        (node.textContent ?? "").includes("SELECT 1"),
      ),
    ).toBe(true);

    await act(async () => {
      finishRun();
      await Promise.resolve();
    });
  });

  it("单次调用不额外套一层分组", async () => {
    streams([call("c1", "run_sql", { sql: "SELECT 1" }), done("c1", "run_sql"), token("答复")]);

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    expect(screen.queryByText(/已调用工具/)).toBeNull();
    expect(screen.getByText("run_sql")).toBeTruthy();
  });

  it("展开卡片时显示 MCP 文本内容，而不是转义后的 JSON", async () => {
    streams([
      call("c1", "get_kn_detail"),
      {
        type: "tool_finished",
        id: "c1",
        name: "get_kn_detail",
        status: "succeeded",
        output: [{ type: "text", text: "object_types:\n  - 产品" }],
        durationMs: 5,
      },
    ]);

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    fireEvent.click(screen.getByText("get_kn_detail"));
    const response = [...document.querySelectorAll("pre")].map((node) => node.textContent);
    expect(response).toContain("object_types:\n  - 产品");
  });

  it("a retried failure in a successful turn stays out of the header and reads as retried", async () => {
    streams([
      call("c1", "run_cypher"),
      {
        type: "tool_finished",
        id: "c1",
        name: "run_cypher",
        status: "failed",
        output: "WITH is not supported",
        errorKind: "error",
        durationMs: 5,
      },
      call("c2", "run_cypher"),
      done("c2", "run_cypher"),
      token("答复"),
    ]);

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    expect(screen.getByText("已调用工具 2 次")).toBeTruthy();
    // The model got past it, so the collapsed group does not mention it.
    expect(screen.queryByText(/失败/)).toBeNull();
    fireEvent.click(screen.getByText("已调用工具 2 次"));
    expect(screen.getByText("已重试 - 5ms")).toBeTruthy();
    expect(screen.queryByText(/返回错误/)).toBeNull();
  });

  it("a returned error no later call got past still reads as an error", async () => {
    streams([
      call("c1", "run_cypher"),
      done("c1", "run_cypher"),
      call("c2", "run_cypher"),
      {
        type: "tool_finished",
        id: "c2",
        name: "run_cypher",
        status: "failed",
        output: "WITH is not supported",
        errorKind: "error",
        durationMs: 5,
      },
      token("答复"),
    ]);

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    expect(screen.queryByText(/失败/)).toBeNull();
    fireEvent.click(screen.getByText("已调用工具 2 次"));
    expect(screen.getByText("返回错误 - 5ms")).toBeTruthy();
    expect(screen.queryByText(/已重试/)).toBeNull();
  });

  it("a failed turn counts its returned errors in the header", async () => {
    startExecution.mockImplementation(({ onEvent }) => {
      onEvent(call("c1", "run_cypher"));
      onEvent({
        type: "tool_finished",
        id: "c1",
        name: "run_cypher",
        status: "failed",
        output: "WITH is not supported",
        errorKind: "error",
        durationMs: 5,
      });
      onEvent(call("c2", "run_cypher"));
      onEvent(done("c2", "run_cypher"));
      const terminal = {
        type: "terminal" as const,
        status: "failed" as const,
        code: "BknAgent.Chat.Failed",
      };
      onEvent(terminal);
      return Promise.resolve(terminal);
    });

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    expect(screen.getByText(/其中 1 次失败/)).toBeTruthy();
    expect(screen.queryByText(/个失败/)).toBeNull();
  });

  it("a call that did not go through marks the group failed", async () => {
    startExecution.mockImplementation(({ onEvent }) => {
      onEvent(call("c1", "run_sql"));
      onEvent(done("c1", "run_sql"));
      onEvent(call("c2", "run_sql"));
      onEvent({
        type: "tool_finished",
        id: "c2",
        name: "run_sql",
        status: "failed",
        output: "boom",
        errorKind: "unavailable",
        durationMs: 5,
      });
      const terminal = {
        type: "terminal" as const,
        status: "failed" as const,
        code: "BknAgent.Chat.Failed",
      };
      onEvent(terminal);
      return Promise.resolve(terminal);
    });

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    expect(screen.getByText("1 个失败")).toBeTruthy();
  });

  // bkn-foundry issue 3282: an older Agent service reported the thread's kept history
  // again after summarizing it; each call must still count once.
  const failedWith = (id: string, durationMs = 5): ExecutionEvent => ({
    type: "tool_finished",
    id,
    name: "run_cypher",
    status: "failed",
    output: "boom",
    errorKind: "error",
    durationMs,
  });

  it("a call reported twice in a turn is one call with its first result", async () => {
    streams([
      call("c1", "run_cypher"),
      call("c2", "run_cypher"),
      done("c1", "run_cypher"),
      failedWith("c2"),
      call("c1", "run_cypher"),
      failedWith("c1", 900),
      call("c2", "run_cypher"),
      failedWith("c2", 900),
      token("答复"),
    ]);

    const ref = renderPane();
    await act(async () => {
      ref.current?.send("问一句");
      await Promise.resolve();
    });

    expect(screen.getByText("已调用工具 2 次")).toBeTruthy();
    expect(screen.queryByText(/900/)).toBeNull();
    fireEvent.click(screen.getByText("已调用工具 2 次"));
    expect(screen.getAllByText(/返回错误/)).toHaveLength(1);
  });

  it("an earlier turn's calls reported again are not this turn's calls or failures", async () => {
    streams([call("old", "run_cypher"), failedWith("old"), token("第一题答复")]);
    const ref = renderPane();
    await act(async () => {
      ref.current?.send("第一题");
      await Promise.resolve();
    });

    streams([
      call("old", "run_cypher"),
      failedWith("old"),
      call("new", "run_cypher"),
      done("new", "run_cypher"),
      token("第二题答复"),
    ]);
    await act(async () => {
      ref.current?.send("第二题");
      await Promise.resolve();
    });

    // Two cards in all, one per turn, and only the first turn's failed.
    expect(screen.getAllByText("run_cypher")).toHaveLength(2);
    expect(screen.queryByText(/已调用工具/)).toBeNull();
    expect(screen.getAllByText(/返回错误/)).toHaveLength(1);
  });

  it("history saved before error_kind keeps its failures red", async () => {
    const legacy = (id: string) => ({
      id,
      name: "run_sql",
      args: {},
      status: "error",
      error: "boom",
      startedAt: 0,
      latencyMs: 5,
    });
    localStorage.setItem(
      "bkn-studio:agentchat:kn-demo",
      JSON.stringify({
        messages: [
          { role: "user", content: "问一句" },
          { role: "assistant", content: "答复", toolCalls: [legacy("c1"), legacy("c2")] },
        ],
        stats: { tokens: 0, ms: 0 },
      }),
    );

    renderPane();

    expect(await screen.findByText("2 个失败")).toBeTruthy();
    expect(screen.queryByText(/其中 \d+ 次失败/)).toBeNull();
  });
});
