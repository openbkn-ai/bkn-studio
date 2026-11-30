/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@ant-design/v5-patch-for-react-19";
import { render as renderInTree, fireEvent, screen, waitFor, within } from "@testing-library/react";
import type { ReactElement } from "react";
vi.mock("@/framework/monaco/MonacoEditor", () => ({
  MonacoEditor: ({ fallback }: { fallback: import("react").ReactNode }) => fallback,
}));

import { App } from "antd";
import { beforeAll, expect, it, vi } from "vitest";
import i18n from "i18next";
import { evalLocales } from "./locales";
import { compileCriteria, newCriterion } from "./case-form-model";

import { EvalTemplatePanel } from "./EvalTemplatePanel";
import { previewEvalRuleMatches, saveEvalTemplateConfig } from "./m0-run.service";
import type { EvalTemplateConfig } from "./m0-run.service";
import type { EvalTemplateRule } from "./types";

vi.mock("react-i18next", () => ({ useTranslation: () => ({ t: (key: string) => key }) }));
vi.mock("./m0-run.service", () => ({
  previewEvalRuleMatches: vi.fn(),
  saveEvalTemplateConfig: vi.fn(),
}));
// Inside <App> the panel's feedback (messages, confirm dialogs) renders in the
// tested tree, as in the studio, so cleanup unmounts it with the panel. The
// static fallback renders in its own root, whose close timers can commit after
// the test environment is torn down.
const render = (ui: ReactElement) => renderInTree(ui, { wrapper: App });

beforeAll(async () => {
  await i18n.init({ lng: "zh-CN", resources: evalLocales });
});
Object.defineProperty(window, "matchMedia", {
  configurable: true,
  value: vi.fn(() => ({
    matches: false,
    addListener: vi.fn(),
    removeListener: vi.fn(),
    addEventListener: vi.fn(),
    removeEventListener: vi.fn(),
  })),
});

const rules: EvalTemplateRule[] = [
  {
    id: "object-definition",
    origin: "builtin",
    revision: 1,
    kind: "objectType",
    group: "定义与绑定",
    title: "对象定义完整性",
    description: "检查对象定义",
    appliesWhen: "对象类已配置数据源",
    evidence: "定义快照",
    planDimensions: ["对象定义"],
    preset: "required",
    enabled: true,
  },
  {
    id: "object-instance",
    origin: "builtin",
    revision: 1,
    kind: "objectType",
    group: "实例数据",
    title: "实例可查询性",
    description: "检查对象实例",
    appliesWhen: "存在对象实例",
    evidence: "实例样本",
    planDimensions: ["实例查询"],
    preset: "standard",
    enabled: false,
  },
];
const config: EvalTemplateConfig = {
  revision: 0,
  checksum: "test-checksum",
  rules,
};

it("describes all-resource matching consistently and puts capability guidance outside fields", async () => {
  const custom: EvalTemplateRule = {
    ...rules[0],
    id: "custom-all",
    origin: "custom",
    title: "全资源检查",
    applicability: { all: [] },
    generationMode: "manual",
  };
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, rules: [...rules, custom] }}
      canManage
      onChanged={vi.fn()}
      onApply={vi.fn()}
    />,
  );
  const row = screen.getByText("全资源检查").closest("tr")!;
  expect(within(row).getByText("全部同类资源")).toBeVisible();
  expect(within(row).queryByText(custom.appliesWhen)).toBeNull();
  fireEvent.click(within(row).getByRole("button", { name: /全资源检查/ }));
  expect(
    await screen.findByRole("menuitem", { name: "knowledgeNetwork.eval.ruleApplication.apply" }),
  ).toHaveAttribute("aria-disabled", "true");
  fireEvent.click(
    await screen.findByRole("menuitem", { name: "knowledgeNetwork.eval.templateUi.details" }),
  );
  const drawer = screen.getByRole("dialog");
  expect(within(drawer).getByText("全部同类资源")).toBeTruthy();
  expect(within(drawer).queryByText(custom.appliesWhen)).toBeNull();
  expect(within(drawer).queryByText("未配置")).toBeNull();
  expect(within(drawer).queryByText("用例生成能力")).toBeNull();
  fireEvent.mouseEnter(within(drawer).getByRole("button", { name: "规则能力说明 ?" }));
  expect(await screen.findByRole("tooltip")).toHaveTextContent("规则能力说明");
});

it("shows the rule list without demo or integration-stage markers", () => {
  render(
    <EvalTemplatePanel networkId="kn-1" config={config} canManage={false} onChanged={vi.fn()} />,
  );
  expect(screen.getByRole("navigation")).toBeTruthy();
  expect(screen.getByText("对象定义完整性")).toBeTruthy();
  expect(screen.getByText("实例可查询性")).toBeTruthy();
  expect(screen.queryByText(/M0|演示|尚未接入/)).toBeNull();
  expect(screen.queryByLabelText("查看模板历史版本")).toBeNull();
  expect(screen.queryByRole("columnheader", { name: "Case 生成" })).toBeNull();
  expect(
    screen.queryByRole("button", { name: "knowledgeNetwork.eval.templateUi.addButton" }),
  ).toBeNull();
});

it("groups action rules under dynamic models and keeps them selectable", () => {
  const actionRule: EvalTemplateRule = {
    ...rules[0],
    id: "action-availability",
    kind: "action",
    title: "行动调用可用",
  };
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, rules: [...rules, actionRule] }}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  const navigation = screen.getByRole("navigation");
  const groupFor = (button: HTMLElement) => {
    let previous = button.previousElementSibling;
    while (previous?.tagName === "BUTTON") previous = previous.previousElementSibling;
    return previous?.textContent;
  };
  expect(groupFor(within(navigation).getByRole("button", { name: /kinds.objectType2/ }))).toBe(
    "knowledgeNetwork.eval.templateUi.conceptGroup",
  );
  expect(groupFor(within(navigation).getByRole("button", { name: /kinds.relationType0/ }))).toBe(
    "knowledgeNetwork.eval.templateUi.conceptGroup",
  );
  const action = within(navigation).getByRole("button", { name: /kinds.action1/ });
  expect(groupFor(action)).toBe("knowledgeNetwork.eval.templateUi.modelGroup");
  expect(groupFor(within(navigation).getByRole("button", { name: /kinds.metric0/ }))).toBe(
    "knowledgeNetwork.eval.templateUi.modelGroup",
  );
  fireEvent.click(action);
  expect(action).toHaveAttribute("aria-current", "page");
  expect(screen.getByText("行动调用可用")).toBeTruthy();
  expect(screen.queryByText("对象定义完整性")).toBeNull();
});

it("does not offer whole-rule publishing or template grants", () => {
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, revision: 4 }}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  expect(screen.queryByText("已发布")).toBeNull();
  expect(screen.queryByRole("button", { name: "发布模板" })).toBeNull();
  expect(screen.queryByRole("button", { name: "模板权限" })).toBeNull();
  expect(screen.queryByLabelText("查看模板历史版本")).toBeNull();
  expect(screen.queryByText(/版本 v11|已发布 v11/)).toBeNull();
});

it("filters rules and opens their details", () => {
  render(
    <EvalTemplatePanel networkId="kn-1" config={config} canManage={false} onChanged={vi.fn()} />,
  );
  fireEvent.change(screen.getByRole("searchbox"), {
    target: { value: "实例可查询性" },
  });
  expect(screen.queryByText("对象定义完整性")).toBeNull();
  const row = screen.getByText("实例可查询性").closest("tr") as HTMLElement;
  fireEvent.click(
    within(row).getByRole("button", {
      name: "实例可查询性 knowledgeNetwork.eval.templateUi.columns.actions",
    }),
  );
  fireEvent.click(
    screen.getByRole("menuitem", { name: "knowledgeNetwork.eval.templateUi.details" }),
  );
  expect(screen.getByText("实例样本")).toBeTruthy();
});

it("creates a rule directly from the drawer", async () => {
  const createConfig: EvalTemplateConfig = {
    ...config,
    check_capabilities: [
      {
        type: "mapped_values",
        name: "独立来源字段对照",
        kinds: ["objectType"],
        bindings: ["fields"],
        help: "",
      },
    ],
  };
  vi.mocked(saveEvalTemplateConfig).mockImplementation((_networkId, _config, nextRules) =>
    Promise.resolve({
      ...createConfig,
      revision: 1,
      rules: nextRules,
    }),
  );
  const onChanged = vi.fn();
  render(
    <EvalTemplatePanel networkId="kn-1" config={createConfig} canManage onChanged={onChanged} />,
  );
  fireEvent.click(await screen.findByRole("button", { name: /新\s*建/ }));
  const drawer = screen.getByRole("dialog", { name: "新建自定义规则" });
  for (const name of ["规则名称", "适用资源类型", "标签", "检查方式"]) {
    const field = within(drawer).getByLabelText(name, { selector: "input, textarea" });
    expect(field).toHaveAttribute("aria-required", "true");
    expect(within(field.closest("label")!).getByText("*")).toBeVisible();
  }
  expect(within(within(drawer).getByText("适用范围").parentElement!).getByText("*")).toBeVisible();
  expect(within(drawer).queryByRole("textbox", { name: "适用范围" })).toBeNull();
  expect(within(drawer).queryByRole("textbox", { name: "检查内容" })).toBeNull();
  expect(within(drawer).queryByRole("textbox", { name: "所需证据" })).toBeNull();
  const footer = drawer.querySelector(".ant-drawer-footer") as HTMLElement;
  const body = drawer.querySelector(".ant-drawer-body") as HTMLElement;
  expect(within(footer).getByRole("button", { name: /确\s*定/ })).toBeTruthy();
  const enabledSwitch = within(body).getByRole("switch", { name: "启用规则" });
  expect(enabledSwitch.getAttribute("aria-checked")).toBe("true");
  expect(within(footer).queryByRole("switch")).toBeNull();
  fireEvent.click(enabledSwitch);
  expect(
    within(drawer.querySelector(".ant-drawer-header") as HTMLElement).queryByRole("button", {
      name: /确\s*定/,
    }),
  ).toBeNull();
  expect(within(drawer).queryByRole("alert")).toBeNull();
  fireEvent.mouseEnter(within(drawer).getByRole("button", { name: "适用范围 ?" }));
  expect(await screen.findByRole("tooltip")).toHaveTextContent("资源必须同时满足所有条件");
  expect(within(drawer).queryByText("Case 生成方式")).toBeNull();
  fireEvent.mouseLeave(within(drawer).getByRole("button", { name: "适用范围 ?" }));
  expect(screen.queryByRole("button", { name: "保存修改" })).toBeNull();
  fireEvent.change(within(drawer).getByLabelText("规则名称"), {
    target: { value: "自定义对象检查" },
  });
  fireEvent.change(within(drawer).getByLabelText("标签"), {
    target: { value: "对象检查" },
  });
  const confirm = within(drawer).getByRole("button", { name: /确\s*定/ });
  fireEvent.click(confirm);
  expect(
    await screen.findByText("请选择可执行的检查方式", {
      selector: ".ant-message-notice-content span",
    }),
  ).toBeVisible();
  expect(saveEvalTemplateConfig).not.toHaveBeenCalled();
  fireEvent.mouseDown(within(drawer).getByRole("combobox", { name: "检查方式" }));
  expect(screen.queryByText("仅说明（不自动执行）")).toBeNull();
  fireEvent.click(await screen.findByText("指定样本字段比对"));
  expect(within(drawer).getByText("应用规则时填写指定样本及预期。")).toBeVisible();
  expect(within(drawer).queryByRole("textbox", { name: "预期依据" })).toBeNull();
  fireEvent.click(confirm);
  expect(
    await screen.findByText("请选择全部同类资源，或配置 1 至 5 条不重复的筛选条件。"),
  ).toBeVisible();
  expect(saveEvalTemplateConfig).not.toHaveBeenCalled();
  const field = within(drawer).getByRole("combobox", { name: "条件 1 字段" });
  fireEvent.mouseDown(field.closest(".ant-select")!.querySelector(".ant-select-selector")!);
  fireEvent.click(await screen.findByText("资源 ID"));
  fireEvent.mouseDown(within(drawer).getByRole("combobox", { name: "条件 1 比较" }));
  fireEvent.click(await screen.findByText("等于"));
  fireEvent.change(within(drawer).getByRole("textbox", { name: "条件 1 值" }), {
    target: { value: "order" },
  });
  fireEvent.click(within(drawer).getByRole("button", { name: "添加条件" }));
  for (const name of ["规则名称", "标签"]) {
    expect(within(drawer).getByLabelText(name), name).not.toHaveProperty("value", "");
  }
  fireEvent.click(confirm);
  expect(
    screen.queryAllByText(/请填写规则名称|请配置 1 至 5 条/).map((item) => item.textContent),
  ).toEqual([]);
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalledOnce());
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2].at(-1)?.title).toBe("自定义对象检查");
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2].at(-1)?.enabled).toBe(false);
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2].at(-1)).toMatchObject({
    applicability: {
      all: [
        { field: "id", operator: "equals", value: "order" },
        { field: "data_source.id", operator: "exists" },
      ],
    },
    appliesWhen: "资源 ID 等于 order 且 数据源 ID 存在",
    evidence: "应用规则时填写指定样本及预期。",
  });
  expect(onChanged).toHaveBeenCalledOnce();
}, 30000);

it("saves an executable template with its generated description and no description input", async () => {
  vi.mocked(saveEvalTemplateConfig).mockClear();
  const executableConfig = {
    ...config,
    check_capabilities: [
      {
        type: "declaration",
        name: "声明与跨资源规则检查",
        kinds: ["objectType"],
        help: "检查模型定义",
      },
    ],
  };
  vi.mocked(saveEvalTemplateConfig).mockImplementation((_networkId, _config, nextRules) =>
    Promise.resolve({
      ...executableConfig,
      revision: 1,
      rules: nextRules,
    }),
  );
  render(
    <EvalTemplatePanel networkId="kn-1" config={executableConfig} canManage onChanged={vi.fn()} />,
  );
  fireEvent.click(await screen.findByRole("button", { name: /新\s*建/ }));
  const drawer = within(screen.getByRole("dialog", { name: "新建自定义规则" }));
  fireEvent.mouseDown(drawer.getByRole("combobox", { name: "检查方式" }));
  fireEvent.click(await screen.findByText("模型配置检查"));
  expect(drawer.queryByRole("textbox", { name: "检查内容" })).toBeNull();
  fireEvent.mouseDown(
    drawer.getByRole("combobox", { name: "knowledgeNetwork.eval.declaration.template" }),
  );
  fireEvent.click(
    await screen.findByText("knowledgeNetwork.eval.declaration.templates.primaryKeyRequired.name"),
  );
  const description = "检查选中的对象类是否至少配置了一个主键字段。";
  expect(drawer.getByText(description)).toBeVisible();
  fireEvent.change(drawer.getByLabelText("规则名称"), { target: { value: "主键声明检查" } });
  fireEvent.change(drawer.getByLabelText("标签"), { target: { value: "模型质量" } });
  expect(drawer.queryByRole("textbox", { name: /所需证据|预期依据/ })).toBeNull();
  fireEvent.click(drawer.getByRole("checkbox", { name: "适用全部同类资源" }));
  fireEvent.click(drawer.getByRole("button", { name: /确\s*定/ }));
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalledOnce());
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2].at(-1)).toMatchObject({
    title: "主键声明检查",
    description,
    appliesWhen: "全部同类资源",
    evidence: "按配置读取目标资源及相关资源的声明。",
    check: { type: "declaration" },
  });
  expect(await screen.findByText(description)).toBeVisible();
});

it("requires the reference for a fixed result comparison", async () => {
  vi.mocked(saveEvalTemplateConfig).mockClear();
  const criteria = compileCriteria([
    { ...newCriterion(), path: "$.status", value: "shipped", valueProvided: true },
  ]);
  const comparison: EvalTemplateRule = {
    ...rules[0],
    id: "custom-comparison",
    origin: "custom",
    kind: "api",
    title: "检查订单状态",
    generationMode: "manual",
    applicability: { all: [] },
    evidence: "业务要求第 3 节",
    check: {
      type: "result_compare",
      assertions: criteria.assertions,
      expected: criteria.expected_spec,
    },
  };
  const comparisonConfig: EvalTemplateConfig = {
    ...config,
    rules: [...rules, comparison],
    check_capabilities: [{ type: "result_compare", name: "结果比较", kinds: ["api"], help: "" }],
  };
  vi.mocked(saveEvalTemplateConfig).mockImplementation((_networkId, _config, nextRules) =>
    Promise.resolve({
      ...comparisonConfig,
      rules: nextRules,
    }),
  );
  render(
    <EvalTemplatePanel networkId="kn-1" config={comparisonConfig} canManage onChanged={vi.fn()} />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: /knowledgeNetwork.eval.templateUi.kinds.api/ }),
  );
  const row = screen.getByText(comparison.title).closest("tr")!;
  fireEvent.click(within(row).getByRole("button", { name: /检查订单状态/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: "编辑" }));
  const drawer = within(screen.getByRole("dialog", { name: "编辑自定义规则" }));
  const evidence = drawer.getByRole("textbox", { name: "预期依据" });
  expect(evidence).toHaveAttribute("aria-required", "true");
  expect(evidence).toHaveValue(comparison.evidence);
  const confirm = drawer.getByRole("button", { name: /确\s*定/ });
  fireEvent.change(evidence, { target: { value: " " } });
  fireEvent.click(confirm);
  expect(await screen.findByText("请填写预期依据，最多 512 字符。")).toBeVisible();
  expect(saveEvalTemplateConfig).not.toHaveBeenCalled();
  fireEvent.change(evidence, { target: { value: "  已核对的订单记录 A001  " } });
  fireEvent.click(confirm);
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalledOnce());
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2].at(-1)?.evidence).toBe(
    "已核对的订单记录 A001",
  );
});

it("previews matches for all resources without a placeholder condition", async () => {
  vi.mocked(previewEvalRuleMatches).mockResolvedValue({
    total_resources: 3,
    scanned_resources: 3,
    total_targets: 3,
    matched_targets: 3,
    unreadable: 0,
    examples: ["采购单", "供应商"],
  });
  render(<EvalTemplatePanel networkId="kn-1" config={config} canManage onChanged={vi.fn()} />);
  fireEvent.click(await screen.findByRole("button", { name: /新\s*建/ }));
  const drawer = screen.getByRole("dialog", { name: "新建自定义规则" });
  fireEvent.click(within(drawer).getByRole("checkbox", { name: "适用全部同类资源" }));
  expect(within(drawer).queryByRole("textbox", { name: "适用范围" })).toBeNull();
  expect(within(drawer).queryByRole("combobox", { name: "条件 1 字段" })).toBeNull();
  fireEvent.click(within(drawer).getByRole("button", { name: "预览命中资源" }));
  await waitFor(() => expect(previewEvalRuleMatches).toHaveBeenCalledOnce());
  expect(vi.mocked(previewEvalRuleMatches).mock.calls[0][2]).toEqual({ all: [] });
  expect(await within(drawer).findByText(/命中 3 \/ 3 个资源/)).toBeTruthy();
});

it("opens a copied rule as a new rule", async () => {
  vi.mocked(saveEvalTemplateConfig).mockClear();
  const copiedConfig: EvalTemplateConfig = {
    ...config,
    execution_support: {
      "object-definition": {
        status: "supported",
        reason: "可检查",
        check: { type: "non_empty", binding: "primary_keys" },
      },
    },
    check_capabilities: [
      {
        type: "non_empty",
        name: "非空检查",
        kinds: ["objectType"],
        bindings: ["primary_keys", "display_key"],
        help: "检查实际数据",
      },
    ],
  };
  vi.mocked(saveEvalTemplateConfig).mockImplementation((_networkId, _config, nextRules) =>
    Promise.resolve({
      ...copiedConfig,
      rules: nextRules,
    }),
  );
  render(
    <EvalTemplatePanel networkId="kn-1" config={copiedConfig} canManage onChanged={vi.fn()} />,
  );
  await screen.findByRole("button", { name: /新\s*建/ });
  const row = screen.getByText("对象定义完整性").closest("tr") as HTMLElement;
  fireEvent.click(
    within(row).getByRole("button", {
      name: "对象定义完整性 knowledgeNetwork.eval.templateUi.columns.actions",
    }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "复制" }));
  const drawer = screen.getByRole("dialog", { name: "复制规则" });
  expect(within(drawer).getByText("非空检查")).toBeTruthy();
  expect(within(drawer).getByText("对象主键（完整组合）")).toBeTruthy();
  expect(within(drawer).getByRole("button", { name: /确\s*定/ })).toBeTruthy();
  expect(within(drawer).queryByRole("alert")).toBeNull();
  fireEvent.mouseEnter(within(drawer).getByRole("button", { name: "适用范围 ?" }));
  expect(await screen.findByRole("tooltip")).toHaveTextContent("资源必须同时满足所有条件");
  fireEvent.click(within(drawer).getByRole("checkbox", { name: "适用全部同类资源" }));
  fireEvent.click(within(drawer).getByRole("button", { name: /确\s*定/ }));
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalledOnce());
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2].at(-1)).toMatchObject({
    origin: "custom",
    generationMode: "manual",
    check: { type: "non_empty", binding: "primary_keys" },
  });
});

it("saves rule settings without a default case quota", async () => {
  vi.mocked(saveEvalTemplateConfig).mockResolvedValue({ ...config, revision: 1 });
  render(<EvalTemplatePanel networkId="kn-1" config={config} canManage onChanged={vi.fn()} />);
  await screen.findByRole("button", { name: /新\s*建/ });
  const row = screen.getByText("对象定义完整性").closest("tr") as HTMLElement;
  fireEvent.click(
    within(row).getByRole("button", {
      name: "对象定义完整性 knowledgeNetwork.eval.templateUi.columns.actions",
    }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "编辑" }));
  const editor = screen.getByRole("dialog", { name: "调整内置规则" });
  expect(screen.queryByText("默认用例数")).toBeNull();
  expect(within(editor).queryByRole("spinbutton")).toBeNull();
  fireEvent.click(within(editor).getByRole("switch", { name: "启用规则" }));
  fireEvent.click(within(editor).getByRole("button", { name: /确\s*定/ }));
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalled());
  const savedRules = vi.mocked(saveEvalTemplateConfig).mock.calls.at(-1)?.[2];
  expect(savedRules?.[0].enabled).toBe(false);
  expect(savedRules?.every((rule) => !("defaultCount" in rule))).toBe(true);
});

it("enables and disables a rule from the list actions", async () => {
  vi.mocked(saveEvalTemplateConfig).mockClear();
  vi.mocked(saveEvalTemplateConfig).mockImplementation((_networkId, _config, nextRules) =>
    Promise.resolve({
      ...config,
      revision: 1,
      rules: nextRules,
    }),
  );
  const onChanged = vi.fn();
  render(<EvalTemplatePanel networkId="kn-1" config={config} canManage onChanged={onChanged} />);
  await screen.findByRole("button", { name: /新\s*建/ });
  const row = screen.getByText("对象定义完整性").closest("tr") as HTMLElement;
  const openActions = () =>
    fireEvent.click(
      within(row).getByRole("button", {
        name: "对象定义完整性 knowledgeNetwork.eval.templateUi.columns.actions",
      }),
    );

  openActions();
  fireEvent.click(screen.getByRole("menuitem", { name: "停用" }));
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalledOnce());
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2][0].enabled).toBe(false);
  await waitFor(() =>
    expect(within(row).getByText("knowledgeNetwork.eval.templateUi.disabled")).toBeTruthy(),
  );

  openActions();
  fireEvent.click(screen.getByRole("menuitem", { name: "启用" }));
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalledTimes(2));
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[1][2][0].enabled).toBe(true);
  expect(onChanged).toHaveBeenCalledTimes(2);
});

it("deletes a custom rule without a second save step", async () => {
  vi.mocked(saveEvalTemplateConfig).mockClear();
  const customRule: EvalTemplateRule = {
    ...rules[0],
    id: "custom-1",
    origin: "custom",
    title: "自定义对象检查",
    applicability: { all: [{ field: "id", operator: "exists" }] },
  };
  const current = { ...config, revision: 1, rules: [...rules, customRule] };
  vi.mocked(saveEvalTemplateConfig).mockImplementation((_networkId, _config, nextRules) =>
    Promise.resolve({
      ...current,
      revision: 2,
      rules: nextRules,
    }),
  );
  render(<EvalTemplatePanel networkId="kn-1" config={current} canManage onChanged={vi.fn()} />);
  await screen.findByRole("button", { name: /新\s*建/ });
  const row = screen.getByText("自定义对象检查").closest("tr") as HTMLElement;
  fireEvent.click(
    within(row).getByRole("button", {
      name: "自定义对象检查 knowledgeNetwork.eval.templateUi.columns.actions",
    }),
  );
  fireEvent.click(screen.getByRole("menuitem", { name: "删除" }));
  const confirm = await screen.findByRole("dialog", { name: "删除“自定义对象检查”？" });
  expect(saveEvalTemplateConfig).not.toHaveBeenCalled();
  fireEvent.click(within(confirm).getByRole("button", { name: /确\s*定|OK/ }));
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalledOnce());
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2]).toEqual(rules);
  expect(await screen.findByText("规则已删除")).toBeTruthy();
});

it("does not show a target case quota for current object instance rules", () => {
  const objectRule = {
    ...rules[0],
    id: "object-key-completeness",
    title: "实例主键非空",
    builtinVersion: 4,
  };
  const currentConfig: EvalTemplateConfig = {
    ...config,
    revision: 1,
    rules: [objectRule],
  };
  render(
    <EvalTemplatePanel networkId="kn-1" config={currentConfig} canManage onChanged={vi.fn()} />,
  );
  const row = screen.getByText("实例主键非空").closest("tr") as HTMLElement;
  expect(within(row).queryByText("—")).toBeNull();
  expect(screen.queryByText("默认用例数")).toBeNull();
  expect(screen.queryByRole("button", { name: "更新内置规则" })).toBeNull();
  expect(screen.getByRole("button", { name: /新\s*建/ })).toBeTruthy();
});

it("does not show a target case quota for legacy declaration rules", () => {
  const relation: EvalTemplateRule = {
    ...rules[0],
    id: "relation-endpoint",
    kind: "relationType",
    builtinVersion: 3,
    title: "端点与映射声明",
  };
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, rules: [relation] }}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: /knowledgeNetwork.eval.templateUi.kinds.relationType/ }),
  );
  const row = screen.getByText("端点与映射声明").closest("tr") as HTMLElement;
  expect(screen.queryByText("默认用例数")).toBeNull();
  expect(within(row).getByText("端点与映射声明")).toBeTruthy();
});

it("keeps v4 action runtime checks distinct from legacy declaration checks", () => {
  const action: EvalTemplateRule = {
    ...rules[0],
    id: "action-precondition",
    kind: "action",
    builtinVersion: 4,
    title: "前置条件筛选正确",
    evidence: "正反实例及实际目标集合",
  };
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, rules: [action] }}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  fireEvent.click(
    screen.getByRole("button", { name: /knowledgeNetwork.eval.templateUi.kinds.action/ }),
  );
  const row = screen.getByText("前置条件筛选正确").closest("tr") as HTMLElement;
  expect(screen.queryByText("默认用例数")).toBeNull();
  fireEvent.click(
    within(row).getByRole("button", {
      name: "前置条件筛选正确 knowledgeNetwork.eval.templateUi.columns.actions",
    }),
  );
  fireEvent.click(
    screen.getByRole("menuitem", { name: "knowledgeNetwork.eval.templateUi.details" }),
  );
  expect(screen.queryByText("不生成用例")).toBeNull();
  expect(screen.getByText(/具体材料见“所需证据”/)).toBeTruthy();
});

const filterKey = (field: string) => `knowledgeNetwork.eval.templateUi.filters.${field}`;
async function chooseRuleFilter(field: string, option: string) {
  fireEvent.mouseDown(screen.getByRole("combobox", { name: filterKey(field) }));
  fireEvent.click(await screen.findByText(option, { selector: ".ant-select-item-option-content" }));
}

it("combines rule filters and resets through individual controls without a clear-all button", async () => {
  const mixed: EvalTemplateRule[] = [
    ...rules,
    {
      ...rules[0],
      id: "optional-disabled",
      title: "对象映射检查",
      preset: "standard",
      enabled: false,
    },
    { ...rules[0], id: "required-disabled", title: "对象停用必测检查", enabled: false },
  ];
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, rules: mixed }}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  await chooseRuleFilter("tag", "定义与绑定");
  expect(screen.queryByText("实例可查询性")).toBeNull();
  await chooseRuleFilter("preset", "knowledgeNetwork.eval.templateUi.presets.required");
  expect(screen.queryByText("对象映射检查")).toBeNull();
  await chooseRuleFilter("state", "knowledgeNetwork.eval.templateUi.disabled");
  expect(screen.queryByText("对象定义完整性")).toBeNull();
  expect(screen.getByText("对象停用必测检查")).toBeTruthy();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "实例" } });
  expect(screen.queryByText("对象停用必测检查")).toBeNull();
  expect(screen.getByText("knowledgeNetwork.eval.templateUi.noRules")).toBeTruthy();
  expect(screen.queryByRole("button", { name: filterKey("clear") })).toBeNull();
  fireEvent.change(screen.getByRole("searchbox"), { target: { value: "" } });
  await chooseRuleFilter("tag", filterKey("allTags"));
  await chooseRuleFilter("preset", filterKey("allPresets"));
  await chooseRuleFilter("state", filterKey("allStates"));
  for (const rule of mixed) expect(screen.getByText(rule.title)).toBeTruthy();
  expect(screen.queryByRole("button", { name: filterKey("clear") })).toBeNull();
}, 30000);

it("uses tags from the selected resource kind and preserves level and status across kinds", async () => {
  const skill: EvalTemplateRule = {
    ...rules[0],
    id: "skill-doc",
    kind: "skill",
    group: "Skill 可用性",
    title: "Skill 文档可读取",
  };
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, rules: [...rules, skill] }}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  await chooseRuleFilter("tag", "定义与绑定");
  await chooseRuleFilter("preset", "knowledgeNetwork.eval.templateUi.presets.required");
  await chooseRuleFilter("state", "knowledgeNetwork.eval.templateUi.enabled");
  fireEvent.click(
    screen.getByRole("button", { name: /knowledgeNetwork.eval.templateUi.kinds.skill/ }),
  );
  expect(screen.getByText(skill.title)).toBeTruthy();
  const toolbar = screen.getByRole("group", { name: filterKey("toolbar") });
  expect(within(toolbar).getByText(filterKey("allTags"))).toBeTruthy();
  expect(
    within(toolbar).getByText("knowledgeNetwork.eval.templateUi.presets.required"),
  ).toBeTruthy();
  expect(within(toolbar).getByText("knowledgeNetwork.eval.templateUi.enabled")).toBeTruthy();
  await chooseRuleFilter("tag", skill.group);
  expect(screen.getByText(skill.title)).toBeTruthy();
}, 30000);

it("returns to page one when a rule filter changes even if multiple pages still match", async () => {
  const many = Array.from({ length: 22 }, (_, index) => ({
    ...rules[0],
    id: `rule-${index + 1}`,
    title: `筛选规则 ${index + 1}`,
    group: index < 20 ? "组 A" : "组 B",
  }));
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, rules: many }}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  fireEvent.click(screen.getByTitle(/Next Page|下一页/));
  expect(screen.getByText("筛选规则 11")).toBeTruthy();
  await chooseRuleFilter("tag", "组 A");
  expect(screen.getByText("筛选规则 1")).toBeTruthy();
  expect(screen.queryByText("筛选规则 11")).toBeNull();
});

it("clears a tag removed by a configuration update instead of leaving an empty invisible filter", async () => {
  const { rerender } = render(
    <EvalTemplatePanel networkId="kn-1" config={config} canManage={false} onChanged={vi.fn()} />,
  );
  await chooseRuleFilter("tag", "定义与绑定");
  expect(screen.queryByText("实例可查询性")).toBeNull();
  rerender(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, revision: 1, rules: [rules[1]] }}
      canManage={false}
      onChanged={vi.fn()}
    />,
  );
  expect(await screen.findByText("实例可查询性")).toBeTruthy();
  expect(
    within(screen.getByRole("group", { name: filterKey("toolbar") })).getByText(
      filterKey("allTags"),
    ),
  ).toBeTruthy();
});

it("hides the deferred relation-property rule without removing its stored definition", () => {
  const deferred = {
    ...rules[0],
    id: "relation-property-values",
    kind: "relationType" as const,
    title: "关系属性值符合约束",
  };
  render(
    <EvalTemplatePanel
      networkId="kn-1"
      config={{ ...config, rules: [...rules, deferred] }}
      canManage
      onChanged={vi.fn()}
      onApply={vi.fn()}
    />,
  );
  const nav = screen.getByRole("navigation", { name: /规则库|ruleLibrary/ });
  fireEvent.click(within(nav).getByRole("button", { name: /kinds.relationType/ }));
  expect(screen.queryByText("关系属性值符合约束")).not.toBeInTheDocument();
});

it("saves a scope change while keeping the built-in rule definition intact", async () => {
  const rule: EvalTemplateRule = {
    ...rules[0],
    id: "object-key-completeness",
    title: "实例主键非空",
    check: { type: "non_empty", binding: "primary_keys" },
  };
  const current: EvalTemplateConfig = {
    ...config,
    rules: [rule, rules[1]],
    check_capabilities: [
      {
        type: "non_empty",
        name: "非空检查",
        help: "",
        kinds: ["objectType"],
        bindings: ["primary_keys", "display_key"],
        builtin_scope_editable: true,
      },
    ],
  };
  vi.mocked(saveEvalTemplateConfig).mockClear();
  vi.mocked(saveEvalTemplateConfig).mockImplementation((_networkId, _config, nextRules) =>
    Promise.resolve({
      ...current,
      rules: nextRules,
    }),
  );
  render(<EvalTemplatePanel networkId="kn-1" config={current} canManage onChanged={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /实例主键非空/ }));
  fireEvent.click(screen.getByRole("menuitem", { name: "编辑" }));
  const drawer = within(screen.getByRole("dialog", { name: "调整内置规则" }));
  expect(drawer.getByRole("combobox", { name: "检查字段" })).toBeDisabled();
  fireEvent.mouseDown(drawer.getByRole("combobox", { name: "默认检查范围" }));
  fireEvent.click(screen.getByText("全量检查"));
  fireEvent.click(drawer.getByRole("button", { name: /确\s*定/ }));
  await waitFor(() => expect(saveEvalTemplateConfig).toHaveBeenCalledOnce());
  expect(vi.mocked(saveEvalTemplateConfig).mock.calls[0][2]).toEqual([
    { ...rule, check: { ...rule.check, scope: { mode: "all" } } },
    rules[1],
  ]);
});
