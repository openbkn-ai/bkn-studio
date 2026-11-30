/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@/app/locales/i18n";
import { fireEvent, render, screen } from "@testing-library/react";
import { useState } from "react";
vi.mock("@/framework/monaco/MonacoEditor", () => ({
  MonacoEditor: ({ fallback }: { fallback: import("react").ReactNode }) => fallback,
}));

import { expect, it, vi } from "vitest";
import { EvalRuleCheckFields } from "./EvalRuleCheckFields";
import {
  declarationRuleTemplates,
  validateRuleCheck,
  type EvalRuleCheck,
} from "./rule-check-model";
const capabilities = [
  {
    type: "non_empty",
    name: "非空检查",
    kinds: ["objectType", "objectProperty"],
    bindings: ["primary_keys", "display_key", "property"],
    help: "0 和 false 是有效值",
  },
  {
    type: "numeric_range",
    name: "数值范围检查",
    kinds: ["objectProperty"],
    bindings: ["property"],
    help: "闭区间",
  },
  {
    type: "declaration",
    name: "声明与跨资源规则检查",
    kinds: ["objectType", "objectProperty"],
    help: "",
  },
];

it.each([
  ["objectType", "instance_lookup", "独立样本定位检查", "指定样本查找"],
  ["objectType", "mapped_values", "独立来源字段对照", "指定样本字段比对"],
  ["objectProperty", "property_filter", "属性筛选样本检查", "指定样本筛选"],
  ["metric", "resource_result", "样本结果检查", "指定样本结果检查"],
])("shows the selected-sample wording for %s / %s", (kind, type, name, label) => {
  const onChange = vi.fn<(value: EvalRuleCheck) => void>();
  render(
    <EvalRuleCheckFields
      kind={kind}
      capabilities={[{ type, name, kinds: [kind], help: "" }]}
      onChange={onChange}
    />,
  );
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查方式" }));
  expect(screen.queryByText(name)).toBeNull();
  fireEvent.click(screen.getByText(label));
  expect(onChange).toHaveBeenCalledWith(expect.objectContaining({ type }));
});

it("uses server capability kinds and creates a real executable configuration", () => {
  const onChange = vi.fn<(value: EvalRuleCheck) => void>();
  render(
    <EvalRuleCheckFields kind="objectProperty" capabilities={capabilities} onChange={onChange} />,
  );
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查方式" }));
  fireEvent.click(screen.getByText("数值范围检查"));
  expect(onChange).toHaveBeenLastCalledWith({
    type: "numeric_range",
    binding: "property",
    scope: { mode: "sample", limit: 100 },
  });
});
it("edits range boundaries without conflating zero with an empty value", () => {
  const onChange = vi.fn<(value: EvalRuleCheck) => void>();
  render(
    <EvalRuleCheckFields
      kind="objectProperty"
      capabilities={capabilities}
      value={{ type: "numeric_range", binding: "property" }}
      onChange={onChange}
    />,
  );
  const binding = screen.getByRole("combobox", { name: "检查字段" });
  expect(binding).toHaveAttribute("aria-required", "true");
  expect(binding.closest("label")).toHaveTextContent("*");
  expect(screen.getByText("至少填写一个数值边界")).toBeVisible();
  fireEvent.change(screen.getByRole("spinbutton", { name: "最小值" }), { target: { value: "0" } });
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ minimum: "0" }));
  expect(screen.queryByText("全量检查")).toBeNull();
  expect(screen.getByText("目前仅支持采样")).toBeVisible();
  expect(screen.queryByRole("combobox", { name: "默认检查范围" })).toBeNull();
});

it("keeps a scope selector for primary-key checks and removes the limit for all rows", () => {
  const onChange = vi.fn<(value: EvalRuleCheck) => void>();
  render(
    <EvalRuleCheckFields
      kind="objectType"
      capabilities={capabilities}
      value={{ type: "non_empty", binding: "primary_keys", scope: { mode: "sample", limit: 20 } }}
      onChange={onChange}
    />,
  );
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "默认检查范围" }));
  fireEvent.click(screen.getByText("全量检查"));
  expect(onChange).toHaveBeenLastCalledWith(expect.objectContaining({ scope: { mode: "all" } }));
});

it("restores the direct-query scope when returning from specified samples", () => {
  const capability = {
    type: "program",
    name: "组合数据检查",
    kinds: ["objectType"],
    bindings: ["fields"],
    help: "",
  };
  const initial: EvalRuleCheck = {
    type: "program",
    binding: "fields",
    scope: { mode: "all" },
    program: { version: 1, aggregates: [{ function: "count", operator: "gte", value: 1 }] },
  };
  function ProgramEditor() {
    const [check, setCheck] = useState(initial);
    return (
      <>
        <EvalRuleCheckFields
          kind="objectType"
          capabilities={[capability]}
          value={check}
          onChange={setCheck}
        />
        <output data-testid="program-check">{JSON.stringify(check)}</output>
      </>
    );
  }
  render(<ProgramEditor />);
  const check = () =>
    JSON.parse(screen.getByTestId("program-check").textContent ?? "") as EvalRuleCheck;
  fireEvent.click(screen.getByRole("radio", { name: "按指定样本查找" }));
  expect(screen.queryByRole("combobox", { name: "默认检查范围" })).toBeNull();
  expect(check()).toMatchObject({
    scope: { mode: "sample", limit: 100 },
    program: { reference: {} },
  });
  expect(check().program?.aggregates).toBeUndefined();
  fireEvent.click(screen.getByRole("radio", { name: "直接查询对象数据" }));
  expect(check()).toEqual(initial);
});

it("configures logical properties with invocation scope and both check bindings", () => {
  const logical = {
    type: "logical_property",
    name: "逻辑属性实例检查",
    kinds: ["objectProperty"],
    bindings: ["call", "result"],
    help: "",
  };
  const onChange = vi.fn<(value: EvalRuleCheck) => void>();
  const { rerender } = render(
    <EvalRuleCheckFields kind="objectProperty" capabilities={[logical]} onChange={onChange} />,
  );
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查方式" }));
  fireEvent.click(screen.getByText(logical.name));
  const check = {
    type: "logical_property",
    binding: "call",
    scope: { mode: "invocation" as const },
  };
  expect(onChange).toHaveBeenLastCalledWith(check);
  rerender(
    <EvalRuleCheckFields
      kind="objectProperty"
      capabilities={[logical]}
      value={check}
      onChange={onChange}
    />,
  );
  expect(screen.queryByRole("combobox", { name: "默认检查范围" })).toBeNull();
  expect(screen.queryByRole("spinbutton", { name: "最多检查条数" })).toBeNull();
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查字段" }));
  fireEvent.click(screen.getByText("预期结果比对"));
  expect(onChange).toHaveBeenLastCalledWith({ ...check, binding: "result" });
});

it("requires an explicit template selection and generates an editable declaration", () => {
  const onChange = vi.fn<(value: EvalRuleCheck) => void>();
  function Editor() {
    const [check, setCheck] = useState<EvalRuleCheck>();
    return (
      <EvalRuleCheckFields
        kind="objectType"
        capabilities={capabilities}
        value={check}
        onChange={(next) => {
          setCheck(next);
          onChange(next);
        }}
      />
    );
  }
  render(<Editor />);
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "检查方式" }));
  fireEvent.click(screen.getByText("模型配置检查"));
  const incomplete = onChange.mock.lastCall?.[0];
  expect(incomplete).toMatchObject({ type: "declaration" });
  expect(incomplete?.declaration).toBeUndefined();
  expect(() => validateRuleCheck("objectType", incomplete, capabilities)).toThrow(/选择检查模板/);
  expect(screen.queryByRole("textbox", { name: "声明检查配置" })).toBeNull();

  const template = screen.getByRole("combobox", { name: "检查模板" });
  fireEvent.mouseDown(template);
  expect(screen.queryByText("名称不能为空")).toBeNull();
  expect(screen.queryByText("主键字段必须已声明")).toBeNull();
  expect(screen.getByText("对象类名称不能重复")).toBeVisible();
  fireEvent.click(screen.getByText("检查是否已配置主键"));
  const configured = onChange.mock.lastCall?.[0];
  expect(configured?.declaration?.assertions).toMatchObject([
    {
      operator: "schema",
      value: { required: ["primary_keys"], properties: { primary_keys: { minItems: 1 } } },
    },
  ]);
  expect(() => validateRuleCheck("objectType", configured, capabilities)).not.toThrow();
  expect(screen.queryByRole("textbox", { name: "声明检查配置" })).toBeNull();

  fireEvent.mouseDown(template);
  fireEvent.click(screen.getByText("高级配置（JSON）"));
  const editor = screen.getByRole("textbox", { name: "声明检查配置" });
  expect(JSON.parse((editor as HTMLTextAreaElement).value)).toEqual(configured?.declaration);
  expect(onChange).toHaveBeenCalledTimes(2);
  fireEvent.change(editor, { target: { value: "{" } });
  expect(screen.getByRole("alert")).toHaveTextContent("请输入有效的 JSON 配置");
  expect(onChange.mock.lastCall?.[0]?.declaration).toBeUndefined();
});

it("reopens saved templates and keeps retired presets editable as JSON", () => {
  const check: EvalRuleCheck = {
    type: "declaration",
    declaration: {
      assertions: [
        {
          message: "An existing localized finding message.",
          fields: ["$.name"],
          normalize: ["trim", "casefold"],
          select: { paths: ["$"], kinds: ["objectType"], source: "network" },
          operator: "unique",
          id: "unique-object-name",
        },
      ],
      target: "resource",
      version: 1,
    },
  };
  const onChange = vi.fn<(value: EvalRuleCheck) => void>();
  const { unmount } = render(
    <EvalRuleCheckFields
      kind="objectType"
      capabilities={capabilities}
      value={check}
      onChange={onChange}
    />,
  );
  expect(screen.getByText("对象类名称不能重复")).toBeVisible();
  expect(onChange).not.toHaveBeenCalled();
  unmount();

  const [{ program: previousNameCheck }] = declarationRuleTemplates("relationType");
  render(
    <EvalRuleCheckFields
      kind="objectType"
      capabilities={capabilities}
      value={{ ...check, declaration: previousNameCheck }}
      onChange={onChange}
    />,
  );
  const editor = screen.getByRole("textbox", { name: "声明检查配置" });
  expect(JSON.parse((editor as HTMLTextAreaElement).value)).toEqual(previousNameCheck);
  expect(onChange).not.toHaveBeenCalled();
});

it("allows a built-in data rule to change only its scope and restore the catalog default", () => {
  const onChange = vi.fn<(value: EvalRuleCheck) => void>();
  const check: EvalRuleCheck = { type: "non_empty", binding: "primary_keys" };
  function Editor() {
    const [value, setValue] = useState(check);
    return (
      <EvalRuleCheckFields
        kind="objectType"
        capabilities={[{ ...capabilities[0], builtin_scope_editable: true }]}
        disabled
        value={value}
        onChange={(next) => {
          setValue(next);
          onChange(next);
        }}
      />
    );
  }
  render(<Editor />);
  expect(screen.getByRole("combobox", { name: "检查方式" })).toBeDisabled();
  expect(screen.getByRole("combobox", { name: "检查字段" })).toBeDisabled();
  expect(screen.getByRole("spinbutton", { name: "最多检查条数" })).toBeEnabled();
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "默认检查范围" }));
  fireEvent.click(screen.getByText("全量检查"));
  expect(onChange).toHaveBeenLastCalledWith({ ...check, scope: { mode: "all" } });
  expect(screen.queryByRole("spinbutton", { name: "最多检查条数" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "恢复系统默认" }));
  expect(onChange.mock.lastCall?.[0]?.scope).toBeUndefined();
  expect(screen.getByRole("spinbutton", { name: "最多检查条数" })).toHaveValue("100");
});

it("keeps built-in scope locked when the server does not support scope editing", () => {
  render(
    <EvalRuleCheckFields
      kind="objectType"
      value={{ type: "non_empty", binding: "primary_keys" }}
      capabilities={capabilities}
      disabled
      onChange={vi.fn()}
    />,
  );
  expect(screen.getByRole("combobox", { name: "默认检查范围" })).toBeDisabled();
  expect(screen.getByRole("spinbutton", { name: "最多检查条数" })).toBeDisabled();
});

it("shows case-specific guidance for a built-in business program that has no fixed program", () => {
  render(
    <EvalRuleCheckFields
      kind="objectType"
      value={{ type: "program", binding: "fields", program_input: true }}
      capabilities={[
        {
          type: "program",
          name: "组合数据检查",
          kinds: ["objectType"],
          bindings: ["fields"],
          help: "",
          builtin_scope_editable: true,
        },
      ]}
      disabled
      onChange={vi.fn()}
    />,
  );
  expect(screen.getByText("业务约束和查询范围在应用规则时按用例配置。")).toBeVisible();
  expect(screen.queryByRole("spinbutton")).toBeNull();
  expect(screen.queryByRole("radiogroup")).toBeNull();
});

it("shows the configured runtime for a paged full rule", () => {
  const check: EvalRuleCheck = {
    type: "non_empty",
    binding: "display_key",
    scope: { mode: "all", max_runtime_minutes: 120 },
  };
  render(
    <EvalRuleCheckFields
      kind="objectType"
      value={check}
      capabilities={[{ ...capabilities[0], paged_full_scope: true }]}
      onChange={vi.fn()}
    />,
  );
  expect(screen.getByRole("spinbutton", { name: "最长运行时间（分钟）" })).toHaveValue("120");
});

it.each([
  { kind: "objectType", binding: "primary_keys", timed: false },
  { kind: "objectProperty", binding: "property", timed: true },
])(
  "uses the selected binding for full uniqueness timing ($binding)",
  ({ kind, binding, timed }) => {
    render(
      <EvalRuleCheckFields
        kind={kind}
        value={{ type: "unique", binding, scope: { mode: "all" } }}
        capabilities={[
          {
            type: "unique",
            name: "唯一检查",
            kinds: ["objectType", "objectProperty"],
            bindings: ["primary_keys", "property"],
            help: "",
            paged_full_scope: true,
            builtin_scope_editable: true,
          },
        ]}
        onChange={vi.fn()}
        disabled
      />,
    );
    const input = screen.queryByRole("spinbutton", { name: "最长运行时间（分钟）" });
    if (timed) expect(input).toHaveValue("10");
    else expect(input).toBeNull();
  },
);
