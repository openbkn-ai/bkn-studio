/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { knowledgeHits } from "./business-knowledge-hits";

describe("knowledgeHits", () => {
  it("collects rules and terms from every level, each once, in order", () => {
    const actionInfo = JSON.stringify({
      action_type: { id: "release_po" },
      rules: [{ id: "R-002", title: "改期", text: "新交期不得晚于原交期" }],
    });
    const objectTypes = JSON.stringify({
      entries: [
        { id: "po", rules: [{ id: "R-001", title: "审批", text: "50 万" }] },
        { id: "supplier", rules: [{ id: "R-001", title: "审批", text: "50 万" }] },
      ],
    });
    const schema = JSON.stringify({
      terms: [{ term: "安全库存", matched: "SS", definition: "最低库存量" }],
    });

    expect(knowledgeHits([actionInfo, objectTypes, schema])).toEqual({
      rules: [
        { id: "R-002", title: "改期", text: "新交期不得晚于原交期" },
        { id: "R-001", title: "审批", text: "50 万" },
      ],
      terms: [{ term: "安全库存", matched: "SS", definition: "最低库存量" }],
    });
  });

  it("reads the TOON text Context Loader returns, in list and tabular form", () => {
    // Shapes as search_schema and get_object_types returned them on a test deployment.
    const listed = [
      "action_types[#0]:",
      "rules[#2]:",
      "  - id: R-004",
      "    source: 《采购管理制度》第 3.1 条",
      "    text: 交期晚于下单日期 30 天以上的采购订单，视为长交期订单。",
      "    title: 长交期采购订单口径",
      "  - id: R-002",
      "    text: 申请采购改期时，新交期不得晚于对应销售订单的承诺交期。",
      '    title: ""',
      "terms[#1]:",
      "  - definition: 发给供应商的正式采购单据，一行一个物料。",
      "    matched: PO",
      "    other_spellings[#3]: Purchase Order,PO,采购单",
      "    term: 采购订单",
    ].join("\n");
    const tabular = [
      "object_types[#1]:",
      "  - id: po",
      "    name: 采购订单",
      "    rules[#2]{id,source,text,title}:",
      '      R-001,《采购管理制度》第 3.3 条,"单笔金额超过 50 万元（含税）, 下达前须审批",大额采购订单审批',
      "      R-004,,交期晚于下单日期 30 天以上,长交期采购订单口径",
      "    tags[#0]:",
    ].join("\n");

    expect(knowledgeHits([listed, tabular])).toEqual({
      rules: [
        {
          id: "R-004",
          title: "长交期采购订单口径",
          text: "交期晚于下单日期 30 天以上的采购订单，视为长交期订单。",
        },
        { id: "R-002", title: "", text: "申请采购改期时，新交期不得晚于对应销售订单的承诺交期。" },
        {
          id: "R-001",
          title: "大额采购订单审批",
          text: "单笔金额超过 50 万元（含税）, 下达前须审批",
        },
      ],
      terms: [
        { term: "采购订单", matched: "PO", definition: "发给供应商的正式采购单据，一行一个物料。" },
      ],
    });
  });

  it("reads the rules and terms that lead a result cut short for display", () => {
    // search_schema writes them first, so the display's length limit cuts the schema instead.
    const cut = [
      "rules[#1]:",
      "  - id: R-004",
      "    text: 交期晚于下单日期 30 天以上的采购订单，视为长交期订单",
      "    title: 长交期采购订单口径",
      "terms[#1]:",
      "  - definition: 发给供应商的正式采购订单",
      "    matched: PO",
      "    term: 采购订单",
      "action_types[#8]:",
      "  - comment: 对选中的采购订单行提交改期申请…[truncated]",
    ].join("\n");

    expect(knowledgeHits([cut])).toEqual({
      rules: [
        {
          id: "R-004",
          title: "长交期采购订单口径",
          text: "交期晚于下单日期 30 天以上的采购订单，视为长交期订单",
        },
      ],
      terms: [{ term: "采购订单", matched: "PO", definition: "发给供应商的正式采购订单" }],
    });
  });

  it("ignores results that are not JSON or TOON sections, lack the keys or have malformed items", () => {
    expect(
      knowledgeHits([
        undefined,
        "rules: not a section",
        "rules[#0]:",
        JSON.stringify({ rows: [{ rules: "text" }] }),
        JSON.stringify({ rules: [{ title: "no id" }, null], terms: [{ matched: "x" }] }),
      ]),
    ).toEqual({ rules: [], terms: [] });
  });
});
