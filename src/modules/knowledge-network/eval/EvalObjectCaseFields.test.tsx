/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeAll, beforeEach, expect, it, vi } from "vitest";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { evalLocales } from "./locales";
import { EvalObjectCaseFields } from "./EvalObjectCaseFields";
import { getKnowledgeNetworkObjectTypeDetail } from "../services/object-type.service";
import {
  getEvalTemplateConfig,
  type EvalCaseDefinition,
  type EvalTemplateConfig,
} from "./m0-run.service";
import {
  previewRuleApplication,
  type RuleApplicationPreview,
  type RuleApplicationRow,
} from "./rule-application.service";
vi.mock("./m0-run.service", () => ({ getEvalTemplateConfig: vi.fn() }));
vi.mock("./rule-application.service", () => ({ previewRuleApplication: vi.fn() }));
vi.mock("../services/object-type.service", () => ({
  getKnowledgeNetworkObjectTypeDetail: vi.fn(),
}));
beforeAll(async () => {
  await i18n.use(initReactI18next).init({
    lng: "zh-CN",
    fallbackLng: "zh-CN",
    resources: evalLocales,
    interpolation: { escapeValue: false },
  });
});
const prepared = {
  title: "对象主键",
  category: "fact",
  risk_level: "medium",
  input_spec: {},
  assertions: [],
  expected_spec: {},
  expected_source: { kind: "declared_contract", evidence_refs: ["规则声明"] },
  diagnostic_spec: {},
  execution_spec: { runner: "object_data_check" },
} as EvalCaseDefinition;
const row: RuleApplicationRow = {
  key: "row-1",
  resource: { kind: "objectType", id: "order" },
  resource_name: "订单",
  target_id: "order",
  rule_id: "object-key-uniqueness",
  rule_title: "实例唯一",
  rule_checksum: "rule",
  resource_checksum: "resource",
  match: "applicable",
  configuration: "complete",
  execution: "ready",
  execution_reason: "",
  sample: {
    target_key: "target-1",
    sample_id: "default",
    title: "对象主键",
    question: "检查主键",
    arguments: {},
    scope: { mode: "sample", limit: 100 },
  },
  target_key: "target-1",
  target_name: "订单号",
  ready_for_save: true,
  prepared_definition: prepared,
  missing: [],
};
const preview = (entries: RuleApplicationRow[]): RuleApplicationPreview => ({
  entries,
  total: entries.length,
  page: 1,
  limit: 100,
  scope_revision: 1,
});
const resource = { kind: "objectType", id: "order", name: "订单" };
const choose = (name: string, label: string) => {
  fireEvent.mouseDown(screen.getByRole("combobox", { name }));
  fireEvent.click(
    screen.getByText(label, {
      selector: ".ant-select-item-option-content, .ant-select-item-option-content div",
    }),
  );
};
beforeEach(() => {
  vi.clearAllMocks();
  vi.mocked(getKnowledgeNetworkObjectTypeDetail).mockResolvedValue(null);
  vi.mocked(getEvalTemplateConfig).mockResolvedValue({
    rules: [
      { id: "object-key-uniqueness", kind: "objectType", title: "实例唯一", enabled: true },
      { id: "property-type", kind: "objectProperty", title: "属性类型", enabled: true },
    ],
    execution_support: {
      "object-key-uniqueness": { status: "supported" },
      "property-type": { status: "supported" },
    },
  } as unknown as EvalTemplateConfig);
  vi.mocked(previewRuleApplication).mockResolvedValue(preview([row]));
});

it("requires a business standard and prepares the shared data program", async () => {
  const check = { type: "program", binding: "fields", program_input: true };
  vi.mocked(getEvalTemplateConfig).mockResolvedValue({
    rules: [
      {
        id: "object-business-constraints",
        kind: "objectType",
        title: "实例业务约束符合标准",
        enabled: true,
        check,
      },
    ],
    execution_support: { "object-business-constraints": { status: "supported", check } },
  } as unknown as EvalTemplateConfig);
  const pending = {
    ...row,
    rule_id: "object-business-constraints",
    ready_for_save: false,
    prepared_definition: undefined,
    check,
    configuration: "incomplete",
    execution: "unsupported",
    missing: ["业务标准"],
  } as RuleApplicationRow;
  vi.mocked(previewRuleApplication)
    .mockResolvedValueOnce(preview([pending]))
    .mockResolvedValue(
      preview([{ ...pending, ready_for_save: true, prepared_definition: prepared }]),
    );
  const onPrepared = vi.fn();
  render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查项", "实例业务约束符合标准");
  const button = await screen.findByRole("button", { name: "校验标准并配置检查" });
  expect(button).toBeDisabled();
  fireEvent.change(screen.getByLabelText("业务标准版本"), { target: { value: "customer-v1" } });
  fireEvent.change(screen.getByLabelText("业务标准依据（必填，每行一条）"), {
    target: { value: "policy://customer/v1" },
  });
  fireEvent.change(screen.getByLabelText("检查字段", { selector: "input" }), {
    target: { value: "customer_name" },
  });
  fireEvent.click(button);
  await waitFor(() => expect(onPrepared).toHaveBeenCalledWith(prepared));
  const submitted = vi.mocked(previewRuleApplication).mock.calls.at(-1)![1].samples![0].arguments;
  expect(submitted).toMatchObject({
    program: {
      version: 1,
      standard: { version: "customer-v1", evidence_refs: ["policy://customer/v1"] },
      expect: { conditions: [{ field: "customer_name", operator: "non_empty" }] },
    },
  });
  fireEvent.change(screen.getByLabelText("业务标准版本"), { target: { value: "customer-v2" } });
  expect(onPrepared).toHaveBeenLastCalledWith(undefined);
});
it("discards a previous resource response when the user changes objects", async () => {
  let resolve!: (value: RuleApplicationPreview) => void;
  vi.mocked(previewRuleApplication)
    .mockImplementationOnce(() => new Promise((r) => (resolve = r)))
    .mockResolvedValueOnce(preview([]));
  const onPrepared = vi.fn();
  const view = render(
    <EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />,
  );
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查项", "实例唯一");
  await waitFor(() => expect(previewRuleApplication).toHaveBeenCalledTimes(1));
  view.rerender(
    <EvalObjectCaseFields
      networkId="kn"
      resource={{ ...resource, id: "product" }}
      onPrepared={onPrepared}
    />,
  );
  await waitFor(() => expect(previewRuleApplication).toHaveBeenCalledTimes(2));
  resolve(preview([row]));
  await screen.findByText("当前对象没有可用的匹配检查目标。");
  expect(onPrepared).not.toHaveBeenCalledWith(prepared);
});
type ObjectDetail = NonNullable<Awaited<ReturnType<typeof getKnowledgeNetworkObjectTypeDetail>>>;

function propertyDetail(properties: Array<{ name: string; displayName: string }>) {
  return { dataProperties: properties, logicProperties: [] } as unknown as ObjectDetail;
}

const readableRule = {
  id: "property-type",
  kind: "objectProperty",
  title: "属性类型",
  enabled: true,
};
const uniqueRule = {
  id: "property-unique",
  kind: "objectProperty",
  title: "属性值唯一",
  origin: "builtin",
  enabled: true,
  check: { type: "unique", binding: "property" },
  appliesWhen: "属性明确设置了唯一约束",
};

function mockPropertyChecks() {
  vi.mocked(getEvalTemplateConfig).mockResolvedValue({
    rules: [readableRule, uniqueRule],
    execution_support: {
      "property-type": { status: "supported" },
      "property-unique": { status: "supported" },
    },
  } as unknown as EvalTemplateConfig);
  vi.mocked(getKnowledgeNetworkObjectTypeDetail).mockResolvedValue(
    propertyDetail([
      { name: "warehouse_status", displayName: "仓库状态" },
      { name: "contact", displayName: "  " },
    ]),
  );
}

function propertyRow(
  name: string,
  ruleId = "property-type",
  overrides: Partial<RuleApplicationRow> = {},
) {
  return { ...row, rule_id: ruleId, target_name: `订单 / ${name}`, ...overrides };
}

it("loads and displays properties before requesting their check options", async () => {
  mockPropertyChecks();
  vi.mocked(previewRuleApplication).mockResolvedValue(
    preview([
      propertyRow("warehouse_status"),
      propertyRow("warehouse_status", "property-unique", {
        match: "not_applicable",
        match_reason: "当前资源不满足规则适用条件。",
        ready_for_save: false,
      }),
    ]),
  );
  const onPrepared = vi.fn();
  render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查内容", "对象属性");
  await waitFor(() =>
    expect(getKnowledgeNetworkObjectTypeDetail).toHaveBeenCalledWith("kn", "order", {
      includeOperations: false,
      skipErrorToast: true,
    }),
  );
  expect(screen.getByRole("combobox", { name: "检查项" })).toBeDisabled();
  expect(previewRuleApplication).not.toHaveBeenCalled();
  choose("检查属性", "仓库状态");
  await waitFor(() => expect(screen.getByRole("combobox", { name: "检查项" })).toBeEnabled());
  expect(previewRuleApplication).toHaveBeenCalledExactlyOnceWith("kn", {
    resources: [{ kind: "objectType", id: "order" }],
    rule_ids: ["property-type", "property-unique"],
    q: "warehouse_status",
    page: 1,
    limit: 100,
  });
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查项" }));
  expect(
    screen
      .getByText("属性值唯一", { selector: ".ant-select-item-option-content div" })
      .closest(".ant-select-item-option"),
  ).toHaveClass("ant-select-item-option-disabled");
  expect(screen.getByText("属性明确设置了唯一约束")).toBeVisible();
  expect(screen.queryByRole("button", { name: "填写用例定义" })).toBeNull();
  expect(onPrepared).not.toHaveBeenCalledWith(prepared);
  fireEvent.click(
    screen.getByText("属性类型", { selector: ".ant-select-item-option-content div" }),
  );
  await waitFor(() => expect(onPrepared).toHaveBeenLastCalledWith(prepared));
  expect(previewRuleApplication).toHaveBeenCalledTimes(1);
});

it("keeps the chosen property when its preview fails and retries the same field", async () => {
  mockPropertyChecks();
  vi.mocked(previewRuleApplication)
    .mockRejectedValueOnce(Error("network"))
    .mockResolvedValueOnce(preview([propertyRow("contact")]));
  const onPrepared = vi.fn();
  render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查内容", "对象属性");
  await waitFor(() => expect(getKnowledgeNetworkObjectTypeDetail).toHaveBeenCalled());
  choose("检查属性", "contact");
  await screen.findByText("检查配置读取失败，请重试；当前不能保存或运行。");
  expect(
    screen.getByRole("combobox", { name: "检查属性" }).closest(".ant-select"),
  ).toHaveTextContent("contact");
  expect(onPrepared).not.toHaveBeenCalledWith(prepared);
  fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));
  await waitFor(() => expect(screen.getByRole("combobox", { name: "检查项" })).toBeEnabled());
  expect(previewRuleApplication).toHaveBeenLastCalledWith(
    "kn",
    expect.objectContaining({ q: "contact" }),
  );
  choose("检查项", "属性类型");
  await waitFor(() => expect(onPrepared).toHaveBeenLastCalledWith(prepared));
});

it("clears the previous execution when switching properties and ignores stale checks", async () => {
  mockPropertyChecks();
  let resolveOld!: (response: RuleApplicationPreview) => void;
  const oldPreview = new Promise<RuleApplicationPreview>((resolve) => {
    resolveOld = resolve;
  });
  vi.mocked(previewRuleApplication)
    .mockReturnValueOnce(oldPreview)
    .mockResolvedValueOnce(
      preview([propertyRow("contact", "property-unique", { match: "excluded" })]),
    );
  const onPrepared = vi.fn();
  render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查内容", "对象属性");
  await waitFor(() => expect(getKnowledgeNetworkObjectTypeDetail).toHaveBeenCalled());
  choose("检查属性", "仓库状态");
  await waitFor(() => expect(previewRuleApplication).toHaveBeenCalledTimes(1));
  choose("检查属性", "contact");
  await waitFor(() => expect(previewRuleApplication).toHaveBeenCalledTimes(2));
  await act(async () => {
    resolveOld(preview([propertyRow("warehouse_status")]));
    await oldPreview;
  });
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查项" }));
  for (const label of ["属性类型", "属性值唯一"]) {
    expect(
      screen
        .getByText(label, { selector: ".ant-select-item-option-content div" })
        .closest(".ant-select-item-option"),
    ).toHaveClass("ant-select-item-option-disabled");
  }
  expect(onPrepared).not.toHaveBeenCalledWith(prepared);
});

it("shows inactive and other property-type rules with reasons while compiling the selected allowed values", async () => {
  mockPropertyChecks();
  const enumCheck = { type: "enum", binding: "property", program_input: true };
  vi.mocked(getEvalTemplateConfig).mockResolvedValue({
    rules: [
      {
        id: "quality-property-allowed-values",
        kind: "objectProperty",
        title: "属性值在允许列表内",
        enabled: true,
        check: enumCheck,
      },
      { ...uniqueRule, enabled: false },
      { id: "logic-property-call", kind: "objectProperty", title: "逻辑属性调用", enabled: true },
    ],
    execution_support: { "quality-property-allowed-values": { status: "supported" } },
  } as unknown as EvalTemplateConfig);
  const pending = propertyRow("warehouse_status", "quality-property-allowed-values", {
    configuration: "incomplete",
    ready_for_save: false,
    prepared_definition: undefined,
    paged_full_scope: true,
  });
  vi.mocked(previewRuleApplication)
    .mockResolvedValueOnce(preview([pending]))
    .mockResolvedValueOnce(
      preview([{ ...pending, ready_for_save: true, prepared_definition: prepared }]),
    );
  const onPrepared = vi.fn();
  render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查内容", "对象属性");
  await waitFor(() => expect(getKnowledgeNetworkObjectTypeDetail).toHaveBeenCalled());
  choose("检查属性", "仓库状态");
  await waitFor(() => expect(screen.getByRole("combobox", { name: "检查项" })).toBeEnabled());
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查项" }));
  expect(screen.getByText("该规则已停用，可在模板管理中启用。")).toBeVisible();
  expect(screen.getByText("此规则仅适用于逻辑属性。")).toBeVisible();
  fireEvent.click(
    screen.getByText("属性值在允许列表内", { selector: ".ant-select-item-option-content div" }),
  );
  fireEvent.change(screen.getByRole("textbox", { name: "允许值列表" }), {
    target: { value: '[1,"1",false]' },
  });
  fireEvent.click(screen.getByRole("button", { name: /校验并生成|生成可运行/ }));
  await waitFor(() => expect(onPrepared).toHaveBeenCalledWith(prepared));
  const [, configuration] = vi.mocked(previewRuleApplication).mock.calls[1];
  expect(configuration.samples?.[0]?.arguments).toEqual({ values: [1, "1", false] });
  const [, initial] = vi.mocked(previewRuleApplication).mock.calls[0];
  expect(initial.rule_ids).toEqual(["quality-property-allowed-values"]);
});

it.each([
  {
    id: "quality-property-fill-rate",
    type: "fill_rate",
    title: "属性填充率达标",
    label: "最低填充率（%）",
    threshold: 95,
  },
  {
    id: "quality-property-freshness",
    type: "freshness",
    title: "属性更新时间未超时",
    label: "最长更新间隔（分钟）",
    threshold: 60,
  },
])(
  "prepares $title with a numeric per-case threshold",
  async ({ id, type, title, label, threshold }) => {
    mockPropertyChecks();
    vi.mocked(getEvalTemplateConfig).mockResolvedValue({
      rules: [
        {
          id,
          kind: "objectProperty",
          title,
          enabled: true,
          check: { type, binding: "property", program_input: true },
        },
      ],
      execution_support: { [id]: { status: "supported" } },
    } as unknown as EvalTemplateConfig);
    const pending = propertyRow("warehouse_status", id, {
      configuration: "incomplete",
      ready_for_save: false,
      prepared_definition: undefined,
      paged_full_scope: true,
    });
    vi.mocked(previewRuleApplication)
      .mockResolvedValueOnce(preview([pending]))
      .mockResolvedValueOnce(
        preview([{ ...pending, ready_for_save: true, prepared_definition: prepared }]),
      );
    const onPrepared = vi.fn();
    render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
    await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
    choose("检查内容", "对象属性");
    await waitFor(() => expect(getKnowledgeNetworkObjectTypeDetail).toHaveBeenCalled());
    choose("检查属性", "仓库状态");
    await waitFor(() => expect(screen.getByRole("combobox", { name: "检查项" })).toBeEnabled());
    choose("检查项", title);
    const prepare = screen.getByRole("button", { name: "校验并生成检查配置" });
    expect(prepare).toBeDisabled();
    fireEvent.change(screen.getByRole("spinbutton", { name: label }), {
      target: { value: String(threshold) },
    });
    expect(prepare).toBeEnabled();
    fireEvent.click(prepare);
    await waitFor(() => expect(onPrepared).toHaveBeenCalledWith(prepared));
    const [, configuration] = vi.mocked(previewRuleApplication).mock.calls[1];
    expect(configuration.samples?.[0]?.arguments).toEqual({ threshold });
  },
);

it("keeps a declaration lookup error distinct from a check preview error", async () => {
  mockPropertyChecks();
  vi.mocked(getKnowledgeNetworkObjectTypeDetail)
    .mockRejectedValueOnce(Error("unavailable"))
    .mockResolvedValueOnce(propertyDetail([{ name: "warehouse_status", displayName: "仓库状态" }]));
  render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={vi.fn()} />);
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查内容", "对象属性");
  await screen.findByText("无法读取检查属性，请重试。");
  expect(previewRuleApplication).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));
  await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查属性" }));
  expect(
    await screen.findByText("仓库状态", { selector: ".ant-select-item-option-content" }),
  ).toBeVisible();
});

it("clears the executable definition when preview fails and allows retry", async () => {
  vi.mocked(previewRuleApplication).mockRejectedValueOnce(Error("dependency"));
  const onPrepared = vi.fn();
  render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查项", "实例唯一");
  await screen.findByText("检查配置读取失败，请重试；当前不能保存或运行。");
  expect(onPrepared).not.toHaveBeenCalledWith(prepared);
  fireEvent.click(screen.getByRole("button", { name: /重\s*试/ }));
  await waitFor(() => expect(onPrepared).toHaveBeenCalledWith(prepared));
});

function mockLookup() {
  vi.mocked(getEvalTemplateConfig).mockResolvedValue({
    rules: [
      { id: "object-lookup-correctness", kind: "objectType", title: "实例定位正确", enabled: true },
    ],
    execution_support: {
      "object-lookup-correctness": {
        status: "supported",
        check: { type: "instance_lookup", binding: "fields" },
      },
    },
  } as unknown as EvalTemplateConfig);
  vi.mocked(previewRuleApplication).mockResolvedValueOnce(
    preview([
      {
        ...row,
        ready_for_save: false,
        prepared_definition: undefined,
        configuration: "incomplete",
        missing: ["独立样本"],
      },
    ]),
  );
}
it.each([true, false])(
  "requires independent lookup rows with optional notes (%s)",
  async (includeNotes) => {
    mockLookup();
    const onPrepared = vi.fn();
    render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
    await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
    choose("检查项", "实例定位正确");
    await waitFor(() => expect(previewRuleApplication).toHaveBeenCalledTimes(1));
    expect(onPrepared).not.toHaveBeenCalledWith(prepared);
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.getByText("以 JSON 数组填写指定样本，然后校验并生成检查配置。")).toBeVisible();
    expect(screen.getByRole("button", { name: "校验并生成检查配置" })).toBeDisabled();
    fireEvent.change(screen.getByLabelText("指定样本"), {
      target: { value: '[{"id":9007199254740993,"__matches":1},{"id":-1,"__matches":0}]' },
    });
    if (includeNotes)
      fireEvent.change(screen.getByLabelText("样本依据（选填，每行一条）"), {
        target: { value: "业务核对表" },
      });
    fireEvent.click(screen.getByRole("button", { name: "校验并生成检查配置" }));
    await waitFor(() => expect(onPrepared).toHaveBeenCalledWith(prepared));
    const sample = vi.mocked(previewRuleApplication).mock.calls[1][1].samples![0];
    expect(sample.arguments.evidence_refs).toEqual(includeNotes ? ["业务核对表"] : []);
    expect(String((sample.arguments.rows as { id: unknown }[])[0].id)).toBe("9007199254740993");
    fireEvent.change(screen.getByLabelText("指定样本"), { target: { value: "[]" } });
    expect(onPrepared).toHaveBeenLastCalledWith(undefined);
  },
);
it("ignores a late sample validation response after the sample is changed", async () => {
  mockLookup();
  let resolve!: (value: RuleApplicationPreview) => void;
  vi.mocked(previewRuleApplication)
    .mockReset()
    .mockImplementationOnce(() =>
      Promise.resolve(preview([{ ...row, ready_for_save: false, prepared_definition: undefined }])),
    )
    .mockImplementationOnce(
      () =>
        new Promise((r) => {
          resolve = r;
        }),
    );
  const onPrepared = vi.fn();
  render(<EvalObjectCaseFields networkId="kn" resource={resource} onPrepared={onPrepared} />);
  await waitFor(() => expect(getEvalTemplateConfig).toHaveBeenCalled());
  choose("检查项", "实例定位正确");
  await waitFor(() => expect(previewRuleApplication).toHaveBeenCalledTimes(1));
  fireEvent.change(screen.getByLabelText("指定样本"), {
    target: { value: '[{"id":1,"__matches":1},{"id":-1,"__matches":0}]' },
  });
  fireEvent.change(screen.getByLabelText("样本依据（选填，每行一条）"), {
    target: { value: "核对记录" },
  });
  fireEvent.click(screen.getByRole("button", { name: "校验并生成检查配置" }));
  await waitFor(() => expect(previewRuleApplication).toHaveBeenCalledTimes(2));
  fireEvent.change(screen.getByLabelText("指定样本"), { target: { value: "[]" } });
  await act(() => Promise.resolve(resolve(preview([row]))));
  await waitFor(() =>
    expect(screen.getByRole("button", { name: "校验并生成检查配置" })).not.toHaveClass(
      "ant-btn-loading",
    ),
  );
  expect(onPrepared).not.toHaveBeenCalledWith(prepared);
});

it("allows a real logical property without an executable source to be authored but not run", async () => {
  vi.mocked(getKnowledgeNetworkObjectTypeDetail).mockResolvedValue({
    ...propertyDetail([{ name: "profit", displayName: "原始利润" }]),
    logicProperties: [{ name: "profit", displayName: "计算利润" }],
  });
  const config = await getEvalTemplateConfig("kn-1");
  config.rules.push({
    ...config.rules[1],
    id: "logic-property-call",
    title: "逻辑属性调用及参数正确",
  });
  config.execution_support = {
    ...config.execution_support,
    "logic-property-call": { status: "unsupported", reason: "需要实际调用记录；可先保存定义。" },
  };
  vi.mocked(getEvalTemplateConfig).mockResolvedValue(config);
  vi.mocked(previewRuleApplication).mockResolvedValue(
    preview([
      {
        ...row,
        rule_id: "logic-property-call",
        target_id: "logic-1",
        target_name: "订单 / profit",
        ready_for_save: false,
        prepared_definition: undefined,
        match: "applicable",
        execution: "unsupported",
      },
    ]),
  );
  const onPrepared = vi.fn();
  render(<EvalObjectCaseFields networkId="kn-1" resource={resource} onPrepared={onPrepared} />);
  await screen.findByRole("combobox", { name: "检查内容" });
  choose("检查内容", "对象属性");
  await waitFor(() => expect(getKnowledgeNetworkObjectTypeDetail).toHaveBeenCalled());
  choose("检查属性", "计算利润（逻辑属性）");
  await waitFor(() => expect(screen.getByRole("combobox", { name: "检查项" })).toBeEnabled());
  expect(previewRuleApplication).toHaveBeenCalledExactlyOnceWith(
    "kn-1",
    expect.objectContaining({ q: "profit", rule_ids: ["logic-property-call"] }),
  );
  choose("检查项", "逻辑属性调用及参数正确");
  fireEvent.change(await screen.findByRole("textbox", { name: "测试步骤与验证目标" }), {
    target: { value: "对独立实例核对利润公式" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "预期值 1" }), { target: { value: "10" } });
  fireEvent.change(screen.getByRole("textbox", { name: "预期依据" }), {
    target: { value: "财务确认表" },
  });
  await waitFor(() =>
    expect(onPrepared).toHaveBeenCalledWith(
      expect.objectContaining({
        execution_spec: expect.objectContaining({ runner: "unbound" }) as unknown,
        diagnostic_spec: expect.objectContaining({
          target_id: "logic-1",
          definition_only: true,
        }) as unknown,
      }),
    ),
  );
});
