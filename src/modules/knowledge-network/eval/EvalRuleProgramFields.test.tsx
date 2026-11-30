/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";
vi.mock("@/framework/monaco/MonacoEditor", () => ({
  MonacoEditor: ({ fallback }: { fallback: import("react").ReactNode }) => fallback,
}));

import { fireEvent, render, screen, within } from "@testing-library/react";
import { beforeAll, expect, it, vi } from "vitest";
import i18n from "i18next";
import { initReactI18next } from "react-i18next";
import { evalLocales } from "./locales";
import { EvalRuleProgramFields } from "./EvalRuleProgramFields";
import { newRuleProgram, validateRuleProgram, type EvalRuleProgram } from "./rule-check-model";
beforeAll(async () => {
  await i18n.use(initReactI18next).init({ lng: "zh-CN", resources: evalLocales });
});

function Editor() {
  const [value, setValue] = useState<EvalRuleProgram>(newRuleProgram("objectProperty"));
  return (
    <>
      <EvalRuleProgramFields kind="objectProperty" value={value} onChange={setValue} />
      <output data-testid="plan">{JSON.stringify(value)}</output>
    </>
  );
}

it("configures composite key duplicates using the existing aggregate editor", () => {
  render(<Editor />);
  fireEvent.click(screen.getByRole("button", { name: "添加聚合比较" }));
  fireEvent.mouseDown(screen.getByRole("combobox", { name: "聚合方式" }));
  fireEvent.click(
    screen.getByText("联合键重复条数", { selector: ".ant-select-item-option-content" }),
  );
  fireEvent.change(screen.getByLabelText("联合业务键字段（逗号分隔）"), {
    target: { value: "tenant_id,customer_code" },
  });
  const plan = JSON.parse(screen.getByTestId("plan").textContent ?? "") as EvalRuleProgram;
  expect(plan.aggregates?.[0]).toMatchObject({
    function: "duplicate_count",
    fields: ["tenant_id", "customer_code"],
  });
  expect(plan.aggregates?.[0].field).toBeUndefined();
  expect(() => validateRuleProgram(plan)).not.toThrow();
});
it("combines structured predicates and aggregate comparison without asking for a program", () => {
  render(<Editor />);
  expect(screen.getByLabelText("检查字段", { selector: "input,textarea" })).toHaveValue(
    "$property",
  );
  fireEvent.click(screen.getByLabelText("添加逐行校验", { selector: "button" }));
  expect(screen.getAllByRole("group", { name: /逐行校验第/ })).toHaveLength(2);
  fireEvent.click(
    screen.getByText("添加聚合比较", { selector: "button, button > span" }).closest("button")!,
  );
  const plan = JSON.parse(screen.getByTestId("plan").textContent ?? "") as EvalRuleProgram;
  expect(plan.aggregates).toEqual([{ function: "count", operator: "gte", value: 1 }]);
  expect(() => validateRuleProgram(plan)).not.toThrow();
});
it("keeps separate source drafts and submits only the active configuration", () => {
  render(<Editor />);
  const source = screen.getByRole("radiogroup", { name: "记录来源" });
  const direct = within(source).getByRole("radio", { name: "直接查询对象数据" });
  const reference = within(source).getByRole("radio", { name: "按指定样本查找" });
  expect(direct).toBeChecked();
  fireEvent.click(
    screen.getByLabelText("只检查满足条件的采样记录", { selector: 'input[type="checkbox"]' }),
  );
  fireEvent.click(
    screen.getByText("添加聚合比较", { selector: "button, button > span" }).closest("button")!,
  );
  const savedDirect = JSON.parse(screen.getByTestId("plan").textContent ?? "") as EvalRuleProgram;
  fireEvent.click(reference);
  expect(screen.queryByRole("combobox", { name: "聚合统计范围" })).toBeNull();
  expect(screen.queryByRole("checkbox", { name: "逐行校验" })).toBeNull();
  fireEvent.change(screen.getByLabelText("对象主键字段", { selector: "input,textarea" }), {
    target: { value: "id" },
  });
  fireEvent.change(screen.getByLabelText("对照主键字段", { selector: "input,textarea" }), {
    target: { value: "key" },
  });
  fireEvent.change(screen.getByLabelText("独立对照记录", { selector: "input,textarea" }), {
    target: { value: '[{"key":1,"gold":false}]' },
  });
  fireEvent.change(screen.getByLabelText("对照依据", { selector: "input,textarea" }), {
    target: { value: "已核对的业务记录" },
  });
  fireEvent.change(screen.getByRole("textbox", { name: "比较字段" }), {
    target: { value: "gold" },
  });
  const plan = JSON.parse(screen.getByTestId("plan").textContent ?? "") as EvalRuleProgram;
  expect(plan.where).toBeUndefined();
  expect(plan.aggregates).toBeUndefined();
  expect(plan.reference?.rows[0].gold).toBe(false);
  expect(() => validateRuleProgram(plan)).not.toThrow();
  fireEvent.click(direct);
  expect(JSON.parse(screen.getByTestId("plan").textContent ?? "")).toEqual(savedDirect);
  fireEvent.click(reference);
  expect(JSON.parse(screen.getByTestId("plan").textContent ?? "")).toEqual(plan);
  fireEvent.change(screen.getByLabelText("独立对照记录", { selector: "input,textarea" }), {
    target: { value: "invalid" },
  });
  expect(() =>
    validateRuleProgram(
      JSON.parse(screen.getByTestId("plan").textContent ?? "") as EvalRuleProgram,
    ),
  ).toThrow("对照记录");
  fireEvent.click(direct);
  fireEvent.click(reference);
  expect(screen.getByRole("textbox", { name: "独立对照记录" })).toHaveValue("invalid");
}, 15_000);

it("changes comparison operand from literal to another real field", () => {
  render(<Editor />);
  const group = screen.getByRole("group", { name: "逐行校验第1条" });
  fireEvent.mouseDown(within(group).getByLabelText("判断方式", { selector: '[role="combobox"]' }));
  fireEvent.click(screen.getByText("大于等于"));
  fireEvent.mouseDown(within(group).getByLabelText("比较对象", { selector: '[role="combobox"]' }));
  fireEvent.click(screen.getByText("另一字段"));
  fireEvent.change(within(group).getByLabelText("比较字段", { selector: "input,textarea" }), {
    target: { value: "minimum" },
  });
  const plan = JSON.parse(screen.getByTestId("plan").textContent ?? "") as EvalRuleProgram;
  expect(plan.expect?.conditions[0]).toEqual({
    field: "$property",
    operator: "gte",
    other_field: "minimum",
  });
  expect(() => validateRuleProgram(plan)).not.toThrow();
});

it("lets business users type decimal boundaries without losing intermediate zeros", () => {
  render(<Editor />);
  const group = screen.getByRole("group", { name: "逐行校验第1条" });
  fireEvent.mouseDown(within(group).getByLabelText("判断方式", { selector: '[role="combobox"]' }));
  fireEvent.click(screen.getByText("大于等于"));
  fireEvent.mouseDown(
    within(group).getByLabelText("比较值类型", { selector: '[role="combobox"]' }),
  );
  fireEvent.click(screen.getByText("数值"));
  const input = within(group).getByLabelText("比较值", { selector: "input,textarea" });
  for (const value of ["0", "0.", "0.0", "0.01"]) fireEvent.change(input, { target: { value } });
  expect(input).toHaveValue("0.01");
  expect(
    (JSON.parse(screen.getByTestId("plan").textContent ?? "") as EvalRuleProgram).expect
      ?.conditions[0].value,
  ).toBe(0.01);
});
