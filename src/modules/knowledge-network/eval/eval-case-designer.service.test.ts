/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18n from "i18next";
import { evalLocales } from "./locales";

import { beforeEach, describe, expect, it, vi } from "vitest";

type ExecutionModule =
  typeof import("@/modules/knowledge-network/services/bkn-agent-execution.service");

const { startExecution, getExecution } = vi.hoisted(() => ({
  startExecution: vi.fn<ExecutionModule["startExecution"]>(),
  getExecution: vi.fn<ExecutionModule["getExecution"]>(),
}));

vi.mock(
  "@/modules/knowledge-network/services/bkn-agent-execution.service",
  async (importOriginal) => ({
    ...(await importOriginal<ExecutionModule>()),
    startExecution,
    getExecution,
  }),
);

import {
  parseEvalAssistantActions,
  parseEvalCaseDesignProposal,
  runEvalAssistant,
} from "./eval-case-designer.service";

const resources = [{ id: "order", name: "订单", kind: "objectType", metadata: {} }];
const rules = [
  {
    id: "object-definition",
    kind: "objectType" as const,
    group: "对象定义",
    title: "对象结构",
    description: "检查对象结构",
    appliesWhen: "所有对象类",
    evidence: "声明",
    planDimensions: [],
    enabled: true,
  },
];

beforeEach(async () => {
  vi.resetAllMocks();
  await i18n.init({
    lng: "zh-CN",
    resources: evalLocales,
    interpolation: { escapeValue: false },
  });
});

it.each([
  { language: "zh-CN", readOnly: "此阶段只读", noExpectationChanges: "禁止修改预期" },
  {
    language: "en-US",
    readOnly: "This stage is read-only",
    noExpectationChanges: "Do not change expectations",
  },
])(
  "uses a read-only repair proposal contract in $language",
  async ({ language, readOnly, noExpectationChanges }) => {
    await i18n.changeLanguage(language);
    const plan = {
      kind: "eval_repair_plan",
      summary: "需要核实源数据",
      changes: [],
      manual_steps: ["核实业务口径"],
    };
    startExecution.mockImplementationOnce((params) => {
      params.onEvent?.({
        type: "result",
        answer: JSON.stringify(plan),
        content: { trace_id: "trace-1" },
      });
      return Promise.resolve({ status: "succeeded" } as Awaited<
        ReturnType<ExecutionModule["startExecution"]>
      >);
    });
    const result = await runEvalAssistant({
      base: "https://example.test",
      tokenProvider: { getToken: () => "token", refresh: () => Promise.resolve("token") },
      knId: "network-1",
      goal: "修复当前失败",
      resources,
      rules,
      workspace: {
        activeSection: "repair",
        repairContext: {
          target: { id: "order", kind: "objectType", name: "订单" },
          complete: true,
          failures: [],
          propertyTypes: [],
          supportedOperations: [],
        },
      },
    });
    expect(startExecution.mock.calls[0][0].agentId).toBe("eval_assistant");
    expect(startExecution.mock.calls[0][0].context).toEqual({ purpose: "eval_root_cause" });
    expect(startExecution.mock.calls[0][0].message).toContain(readOnly);
    expect(startExecution.mock.calls[0][0].message).toContain(noExpectationChanges);
    const prompt = startExecution.mock.calls[0][0].message;
    for (const field of [
      "eval_repair_plan",
      "set_property_type",
      "evidence_case_run_ids",
      "sourceType",
      "supportedOperations",
      "analysisOnlyReason",
      "masked",
      "incrementalKey",
    ])
      expect(prompt).toContain(field);
    expect(prompt).not.toContain("knowledgeNetwork.eval.foundation");
    expect(prompt).toContain(language === "en-US" ? "Use English" : "使用中文");
    expect(result.repair).toEqual(plan);
    expect(result.proposal).toBeUndefined();
    expect(result.actions).toBeUndefined();
  },
);

it("uses the dedicated Eval Agent for workspace conversations", async () => {
  startExecution.mockResolvedValue({ status: "succeeded" } as Awaited<
    ReturnType<ExecutionModule["startExecution"]>
  >);
  await runEvalAssistant({
    base: "https://example.test",
    tokenProvider: { getToken: () => "token", refresh: () => Promise.resolve("token") },
    knId: "network-1",
    goal: "分析最近一次运行",
    resources,
    rules,
    workspace: { activeSection: "runs", runCount: 3 },
  });
  expect(startExecution).toHaveBeenCalledWith(
    expect.objectContaining({ agentId: "eval_assistant", knId: "network-1" }),
  );
  expect(startExecution.mock.calls[0]?.[0]).not.toHaveProperty("context");
  expect(startExecution.mock.calls[0]?.[0].message).toContain("不要拒绝设计");
  expect(startExecution.mock.calls[0]?.[0].message).toContain(
    "评测对象是被测资源，执行函数是调用能力，不得混淆",
  );
  expect(startExecution.mock.calls[0]?.[0].message).toContain(
    "质量结果为通过、未通过、无法判定、需人工判断",
  );
  expect(startExecution.mock.calls[0]?.[0].message).toContain("suggestions 必须恰好包含 N 条");
});

it("uses a valid proposal from answer text when result metadata is unrelated", async () => {
  startExecution.mockImplementationOnce((params) => {
    params.onEvent?.({
      type: "result",
      answer:
        '{"kind":"eval_case_recommendation","summary":"检查订单","suggestions":[{"resource_key":"objectType:order","rule_id":"object-definition","reason":"订单是核心对象","confidence":"high"}]}',
      content: { trace_id: "trace-1" },
    });
    return Promise.resolve({ status: "succeeded" } as Awaited<
      ReturnType<ExecutionModule["startExecution"]>
    >);
  });

  const result = await runEvalAssistant({
    base: "https://example.test",
    tokenProvider: { getToken: () => "token", refresh: () => Promise.resolve("token") },
    knId: "network-1",
    goal: "为订单生成用例",
    resources,
    rules,
    workspace: { activeSection: "测试集管理" },
  });

  expect(result.proposal?.suggestions).toEqual([
    expect.objectContaining({ resource_key: "objectType:order", rule_id: "object-definition" }),
  ]);
});

const lostResult = (params: Parameters<ExecutionModule["startExecution"]>[0]) => {
  // The run started, then the stream ended without a readable result and terminal.
  params.onEvent?.({ type: "meta", runId: "run-1", threadId: "thread-1" });
  return Promise.resolve(null);
};

it("reads the committed run when the stream loses the result", async () => {
  startExecution.mockImplementationOnce(lostResult);
  getExecution.mockResolvedValueOnce({
    run_id: "run-1",
    thread_id: "thread-1",
    status: "succeeded",
    result: {
      answer:
        '{"kind":"eval_case_recommendation","summary":"检查订单","suggestions":[{"resource_key":"objectType:order","rule_id":"object-definition","reason":"订单是核心对象","confidence":"high"}]}',
    },
  });

  const result = await runEvalAssistant({
    base: "https://example.test",
    tokenProvider: { getToken: () => "token", refresh: () => Promise.resolve("token") },
    knId: "network-1",
    goal: "为订单生成用例",
    resources,
    rules,
    workspace: { activeSection: "测试集管理" },
  });

  expect(getExecution).toHaveBeenCalledWith(expect.objectContaining({ runId: "run-1" }));
  expect(result.threadId).toBe("thread-1");
  expect(result.proposal?.suggestions).toEqual([
    expect.objectContaining({ resource_key: "objectType:order", rule_id: "object-definition" }),
  ]);
});

it("reports a committed run that failed after the stream ended", async () => {
  startExecution.mockImplementationOnce(lostResult);
  getExecution.mockResolvedValueOnce({
    run_id: "run-1",
    thread_id: "thread-1",
    status: "failed",
    error: { code: "model_timeout", detail: "模型响应超时" },
  });

  await expect(
    runEvalAssistant({
      base: "https://example.test",
      tokenProvider: { getToken: () => "token", refresh: () => Promise.resolve("token") },
      knId: "network-1",
      goal: "为订单生成用例",
      resources,
      rules,
      workspace: { activeSection: "测试集管理" },
    }),
  ).rejects.toThrow("模型响应超时");
});

it.each([
  { language: "zh-CN", goal: "请生成 2 条跨资源场景用例", summary: "2 条不可运行的场景骨架" },
  {
    language: "en-US",
    goal: "Generate exactly 2 cross-resource scenarios",
    summary: "2 non-runnable scenario skeletons",
  },
  {
    language: "en-US",
    goal: "Please design 2 test cases",
    summary: "2 non-runnable scenario skeletons",
  },
])("retries and merges exact scenario counts for $goal", async ({ language, goal, summary }) => {
  await i18n.changeLanguage(language);
  const twoResources = [
    ...resources,
    { id: "item", name: "订单明细", kind: "objectType", metadata: {} },
  ];
  startExecution
    .mockImplementationOnce((params) => {
      params.onEvent?.({
        type: "result",
        answer: "只生成了一条",
        content: {
          kind: "eval_case_recommendation",
          summary: "第一版",
          suggestions: [
            {
              resource_key: "objectType:order",
              rule_id: "object-definition",
              reason: "订单场景",
              confidence: "high",
            },
          ],
        },
      });
      return Promise.resolve({ status: "succeeded" } as Awaited<
        ReturnType<ExecutionModule["startExecution"]>
      >);
    })
    .mockImplementationOnce((params) => {
      params.onEvent?.({
        type: "result",
        answer: "补充第二条",
        content: {
          kind: "eval_case_recommendation",
          summary: "第二版",
          suggestions: [
            {
              resource_key: "objectType:item",
              rule_id: "object-definition",
              reason: "明细场景",
              confidence: "medium",
            },
          ],
        },
      });
      return Promise.resolve({ status: "succeeded" } as Awaited<
        ReturnType<ExecutionModule["startExecution"]>
      >);
    });

  const result = await runEvalAssistant({
    base: "https://example.test",
    tokenProvider: { getToken: () => "token", refresh: () => Promise.resolve("token") },
    knId: "network-1",
    goal,
    resources: twoResources,
    rules,
    workspace: { activeSection: "测试集管理" },
  });

  expect(startExecution).toHaveBeenCalledTimes(2);
  expect(result.proposal?.suggestions).toHaveLength(2);
  expect(result.answer).toContain(summary);
  const initialPrompt = startExecution.mock.calls[0][0].message;
  expect(initialPrompt).toContain(
    language === "en-US" ? "For case generation return JSON only:" : "生成用例时只返回 JSON",
  );
  expect(initialPrompt).toContain("eval_case_recommendation");
  expect(initialPrompt).toContain("objectType:order");
  expect(initialPrompt).not.toContain("knowledgeNetwork.eval.foundation");
  expect(startExecution.mock.calls[1][0].message).toContain(
    language === "en-US" ? "exactly 2" : "恰好 2",
  );
});

it("reads the supplied action schema in the tool-free session and reports invalid structured replies", async () => {
  await i18n.changeLanguage("zh-CN");
  const action = { id: "create-brand", kind: "action", name: "新建品牌" };
  const rule = { ...rules[0], id: "action-availability", kind: "action" as const };
  startExecution.mockImplementationOnce((params) => {
    params.onEvent?.({
      type: "result",
      answer: '{"kind":"eval_case_recommendation","summary":"3条","suggestions":[{"rule_id":""}]}',
      content: {},
    });
    return Promise.resolve({ status: "succeeded" } as Awaited<
      ReturnType<ExecutionModule["startExecution"]>
    >);
  });
  await expect(
    runEvalAssistant({
      base: "https://example.test",
      tokenProvider: { getToken: () => "token", refresh: () => Promise.resolve("token") },
      knId: "network-1",
      goal: "生成新建品牌用例",
      resources: [action],
      rules: [rule],
      workspace: { activeSection: "测试集管理" },
      actionInput: { resourceKey: "action:create-brand", schema: { required: ["brand_name"] } },
    }),
  ).rejects.toThrow("未推荐可由当前规则验证");
  expect(startExecution.mock.calls[0][0].context).toEqual({ purpose: "eval_root_cause" });
  expect(startExecution.mock.calls[0][0].message).toContain('"required":["brand_name"]');
});

describe("parseEvalCaseDesignProposal", () => {
  it("accepts fenced JSON and keeps only allowlisted resource-rule pairs", () => {
    const proposal = parseEvalCaseDesignProposal(
      '```json\n{"kind":"eval_case_recommendation","summary":"检查订单","suggestions":[{"resource_key":"objectType:order","rule_id":"object-definition","reason":"订单是核心对象","confidence":"high"},{"resource_key":"objectType:missing","rule_id":"object-definition","reason":"不存在","confidence":"high"}]}\n```',
      resources,
      rules,
    );
    expect(proposal.suggestions).toEqual([
      {
        resource_key: "objectType:order",
        rule_id: "object-definition",
        reason: "订单是核心对象",
        confidence: "high",
      },
    ]);
  });

  it("preserves distinct action scenarios and reports truly duplicate or invalid suggestions", () => {
    const action = { id: "create-brand", kind: "action", name: "新建品牌" };
    const rule = { ...rules[0], id: "action-availability", kind: "action" as const };
    const proposal = parseEvalCaseDesignProposal(
      `{"kind":"eval_case_recommendation","summary":"3条","suggestions":[
      {"resource_key":"action:create-brand","rule_id":"action-availability","reason":"正常新增","confidence":"high","scenario":{"title":"名称甲","question":"受控创建","arguments":{"object_input":{"brand_name":"甲","id":9007199254740993}}}},
      {"resource_key":"action:create-brand","rule_id":"action-availability","reason":"同样的输入","confidence":"high","scenario":{"title":"重复标题","question":"受控创建","arguments":{"object_input":{"id":9007199254740993,"brand_name":"甲"}}}},
      {"resource_key":"action:create-brand","rule_id":"action-availability","reason":"待填品牌名","confidence":"medium","scenario":{"title":"核对调用回执","question":"核对受控调用回执"}},
      {"resource_key":"action:create-brand","rule_id":"","reason":"无规则","confidence":"high"}]}`,
      [action],
      [rule],
    );
    expect(proposal.suggestions.map((item) => item.scenario?.title)).toEqual([
      "名称甲",
      "核对调用回执",
    ]);
    expect(proposal.suggestions[1]?.scenario?.arguments).toEqual({});
    const first = proposal.suggestions[0]?.scenario?.arguments.object_input as Record<
      string,
      unknown
    >;
    expect(String(first.id)).toBe("9007199254740993");
    expect(proposal.discarded).toBe(2);
  });

  it("rejects a response without any valid recommendation", () => {
    expect(() =>
      parseEvalCaseDesignProposal(
        {
          kind: "eval_case_recommendation",
          summary: "无有效组合",
          suggestions: [
            {
              resource_key: "objectType:missing",
              rule_id: "invented-rule",
              reason: "不存在",
              confidence: "high",
            },
          ],
        },
        resources,
        rules,
      ),
    ).toThrow("未推荐可由当前规则验证");
  });
});

describe("parseEvalAssistantActions", () => {
  it("keeps only allowlisted and unique workspace actions", () => {
    expect(
      parseEvalAssistantActions({
        kind: "eval_assistant_actions",
        summary: "先打开用例库，再新建用例。",
        actions: [
          { type: "case_library" },
          { type: "invented_action" },
          { type: "create_case" },
          { type: "case_library" },
        ],
      }),
    ).toEqual({
      summary: "先打开用例库，再新建用例。",
      actions: [{ type: "case_library" }, { type: "create_case" }],
    });
  });

  it("rejects an action response without supported actions", () => {
    expect(() =>
      parseEvalAssistantActions({
        kind: "eval_assistant_actions",
        summary: "执行未知操作",
        actions: [{ type: "delete_everything" }],
      }),
    ).toThrow("未返回可执行的操作建议");
  });
});

it("uses case and resource names in assistant prose while preserving structured identities", async () => {
  startExecution.mockImplementationOnce((params) => {
    params.onEvent?.({
      type: "result",
      answer: "请复查 caseRunId case-run-1，再查看 resource_id=order。",
      content: {},
    });
    return Promise.resolve({ status: "succeeded" } as Awaited<
      ReturnType<ExecutionModule["startExecution"]>
    >);
  });
  const result = await runEvalAssistant({
    base: "https://example.test",
    tokenProvider: { getToken: () => "token", refresh: () => Promise.resolve("token") },
    knId: "network-1",
    goal: "分析运行情况",
    resources,
    rules,
    workspace: {
      activeSection: "运行与诊断",
      runDetails: {
        id: "run-1",
        complete: true,
        totalCases: 1,
        cases: [{ id: "case-run-1", title: "订单主键非空检查" }],
      },
    },
  });
  expect(result.answer).toContain("用例「订单主键非空检查」的执行记录");
  expect(result.answer).not.toContain("case-run-1");
  expect(startExecution.mock.calls[0][0].message).toContain("不用 UUID");
  expect(startExecution.mock.calls[0][0].message).toContain("case-run-1");
});
