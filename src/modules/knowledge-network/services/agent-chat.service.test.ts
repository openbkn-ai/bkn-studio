/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/**
 * Error paths for the tool loop. The completion fallback, which makes one last call when all
 * steps finish without text, must yield when this turn has already failed. Otherwise the same
 * error is reported twice (once from the stream and once when await result.response rejects) and
 * makes an unnecessary request to a busy gateway, producing two identical customer-visible errors.
 */

import type { ModelMessage } from "ai";
import { describe, expect, it, vi } from "vitest";

import {
  DEFAULT_AGENT_CONFIG,
  runAgentChat,
  type AgentChunk,
} from "@/modules/knowledge-network/services/agent-chat.service";
import { isPlatformManagedTool } from "@/modules/knowledge-network/services/bkn-lifecycle.service";
import { CONTEXT_LOADER_OPS } from "@/modules/knowledge-network/services/context-loader.service";

type AiModule = typeof import("ai");

const { streamText } = vi.hoisted(() => ({ streamText: vi.fn() }));

vi.mock("ai", async (importOriginal) => ({ ...(await importOriginal<AiModule>()), streamText }));

/** Stand-in for one streamText call: emits provided fullStream events and optionally rejects response. */
function stubStream(parts: unknown[], responseRejection?: Error) {
  const fullStream = (function* () {
    for (const part of parts) yield part;
  })();
  if (responseRejection === undefined)
    return { fullStream, response: Promise.resolve({ messages: [] }) };
  const response = Promise.reject(responseRejection);
  // When the guard works, nobody awaits it. That is what this case asserts, but Vitest otherwise treats it as an unhandled rejection.
  response.catch(() => undefined);
  return { fullStream, response };
}

async function run(
  onChunk: (chunk: AgentChunk) => void,
  system = "sys",
  thinking?: "enabled" | "disabled",
): Promise<void> {
  await runAgentChat({
    env: { base: "https://example.test", token: "t", knId: "kn_1" },
    modelName: "test-model",
    system,
    history: [{ role: "user", content: "在途项目有几个?" }],
    tools: {},
    config: DEFAULT_AGENT_CONFIG,
    tokenProvider: { getToken: () => "t", refresh: () => Promise.resolve("t") },
    thinking,
    onChunk,
  });
}

describe("本地 op 目录与后端工具面", () => {
  it("本地 op 全是业务工具，一个都不会被平台前缀规则吃掉", () => {
    // This is the safety boundary for prefix filtering: accidentally filtering a business tool silently removes that capability from the model.
    const eaten = CONTEXT_LOADER_OPS.filter((op) => isPlatformManagedTool(op.id));

    expect(eaten).toEqual([]);
  });

  it("op id 不重复", () => {
    const ids = CONTEXT_LOADER_OPS.map((op) => op.id);

    expect(new Set(ids).size).toBe(ids.length);
  });

  // Do not assert that the local table exactly matches backend tools/list. The Agent reads its
  // tool set at runtime; the local table only supplies picker grouping and debug-console examples
  // (with synthesizeOp fallback in MCP mode). Exact equality would fail CI whenever the backend
  // adds a tool even though behavior remains correct, so controlled lag is acceptable.
});

describe("runAgentChat 错误路径", () => {
  it("流里报错后不再跑收尾兜底，同一个错误只报一次", async () => {
    // response also rejects; without the errored guard, await result.response throws the same error into catch again.
    const failure = new Error("network error");
    streamText.mockReset();
    streamText.mockReturnValueOnce(stubStream([{ type: "error", error: failure }], failure));

    const chunks: AgentChunk[] = [];
    await run((chunk) => chunks.push(chunk));

    const errors = chunks.filter((c) => c.type === "error");
    expect(errors).toHaveLength(1);
    expect(errors[0]).toMatchObject({ error: "与模型服务的连接中断，请重试", retryable: true });
    // The model is called only once: the completion fallback does not hit a gateway that already failed.
    expect(streamText).toHaveBeenCalledTimes(1);
    expect(chunks.at(-1)).toEqual({ type: "finish" });
  });

  it("asks the model to think, or not to, only when told so", async () => {
    streamText.mockReset();
    streamText.mockImplementation(() => stubStream([{ type: "text-delta", text: "3 个" }]));
    await run(() => undefined);
    await run(() => undefined, "sys", "disabled");
    const headers = streamText.mock.calls.map(([call]) => (call as { headers?: object }).headers);
    expect(headers).toEqual([undefined, { "x-bkn-model-thinking-mode": "disabled" }]);
  });

  it("keeps what the tools brought until it is too much, then drops the oldest", async () => {
    streamText.mockReset();
    streamText.mockImplementation(() => stubStream([{ type: "text-delta", text: "3 个" }]));
    await run(() => undefined);
    const { prepareStep } = streamText.mock.calls[0][0] as {
      prepareStep: (step: { messages: ModelMessage[] }) => { messages: ModelMessage[] };
    };
    const brought = (count: number, size: number) =>
      Array.from({ length: count }, (_, i) => ({
        role: "tool" as const,
        content: [
          {
            type: "tool-result" as const,
            toolCallId: `c${i}`,
            toolName: "list_objects",
            output: { type: "text" as const, value: "x".repeat(size) },
          },
        ],
      }));
    const dropped = (messages: ModelMessage[]) =>
      prepareStep({ messages }).messages.map((m) => JSON.stringify(m).includes("omitted"));

    expect(dropped(brought(12, 2000))).not.toContain(true);
    expect(dropped(brought(4, 30_000))).toEqual([true, true, false, false]);
    // The newest is always there, however long it is.
    expect(dropped(brought(2, 100_000))).toEqual([true, false]);
  });

  it("没出错但也没出正文时，收尾兜底照常补一刀", async () => {
    streamText.mockReset();
    streamText.mockReturnValueOnce(
      stubStream([{ type: "tool-call", toolCallId: "c1", toolName: "run_sql", input: {} }]),
    );
    streamText.mockReturnValueOnce(stubStream([{ type: "text-delta", text: "共 3 个。" }]));

    const chunks: AgentChunk[] = [];
    await run((chunk) => chunks.push(chunk));

    expect(streamText).toHaveBeenCalledTimes(2);
    expect(streamText.mock.calls[1][0]).toMatchObject({ toolChoice: "none" });
    expect(chunks.filter((c) => c.type === "error")).toHaveLength(0);
    expect(
      chunks
        .filter((c) => c.type === "text")
        .map((c) => c.delta)
        .join(""),
    ).toBe("共 3 个。");
  });

  it("提示词给了 answer 契约时，标签外的推敲不进正文；没给则原样透传", async () => {
    const deltas = [
      { type: "text-delta", text: "我现在写最终答案。" },
      { type: "text-delta", text: "<answer>共 3 个。</answer>" },
    ];

    streamText.mockReset();
    streamText.mockReturnValueOnce(stubStream(deltas));
    const withContract: AgentChunk[] = [];
    await run((chunk) => withContract.push(chunk), "回答请包在 <answer> 与 </answer> 之间");

    streamText.mockReset();
    streamText.mockReturnValueOnce(stubStream(deltas));
    const without: AgentChunk[] = [];
    await run((chunk) => without.push(chunk), "sys");

    const textOf = (chunks: AgentChunk[]) =>
      chunks
        .filter((c) => c.type === "text")
        .map((c) => c.delta)
        .join("");
    const reasoningOf = (chunks: AgentChunk[]) =>
      chunks
        .filter((c) => c.type === "reasoning")
        .map((c) => c.delta)
        .join("");

    expect(textOf(withContract)).toBe("共 3 个。");
    expect(reasoningOf(withContract)).toBe("我现在写最终答案。");
    // Do not switch paths when the contract is absent from the prompt: for user-edited prompts,
    // body text should not wait until flush. Still discard tags as noise; bare tags do not belong
    // in answers, just as <think> does not.
    expect(textOf(without)).toBe("我现在写最终答案。共 3 个。");
    expect(reasoningOf(without)).toBe("");
  });

  it("answers with what is said after the last step when the model leaves the tag out", async () => {
    streamText.mockReset();
    streamText.mockReturnValueOnce(
      stubStream([
        { type: "text-delta", text: "我先看一下页面。" },
        { type: "tool-call", toolCallId: "c1", toolName: "page_context", input: {} },
        { type: "text-delta", text: "## 共 3 个" },
      ]),
    );
    const chunks: AgentChunk[] = [];
    await run((chunk) => chunks.push(chunk), "回答请包在 <answer> 与 </answer> 之间");

    expect(chunks.filter((c) => c.type === "text")).toEqual([
      { type: "text", delta: "## 共 3 个" },
    ]);
    expect(chunks).toContainEqual({ type: "reasoning", delta: "我先看一下页面。" });
    expect(streamText).toHaveBeenCalledTimes(1);
  });

  it("模型工厂忙态的原始报文不会糊到用户脸上", async () => {
    const busy = {
      code: "ModelFactory.ModelController.Model.Error",
      description:
        '{"code":50508,"message":"System is too busy now. Please try again later.","data":null}',
      solution: "请检查配置信息",
    };
    const { TypeValidationError } = await vi.importActual<AiModule>("ai");
    const failure = new TypeValidationError({ value: busy, cause: new Error("invalid_union") });
    streamText.mockReset();
    streamText.mockReturnValueOnce(stubStream([{ type: "error", error: failure }], failure));

    const chunks: AgentChunk[] = [];
    await run((chunk) => chunks.push(chunk));

    const error = chunks.find((c) => c.type === "error");
    expect(error?.error).toBe("模型服务繁忙，请稍后重试（50508）");
    expect(error?.detail).toContain("ModelFactory.ModelController.Model.Error");
  });
});
