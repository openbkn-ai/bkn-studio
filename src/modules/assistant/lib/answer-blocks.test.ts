/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import {
  drawNumbers,
  figure,
  parseChart,
  parseFindings,
  parseGraph,
  parseOptions,
} from "./answer-blocks";

describe("answer blocks", () => {
  it("reads the figure of a cell and nothing from other text", () => {
    expect(["1,972", "38%", "¥12.5", "-3", "240 行", "4.5 h"].map(figure)).toEqual([
      1972, 38, 12.5, -3, 240, 4.5,
    ]);
    expect(["", "2026-12-26", "10:20", "A-12", "12 of 40"].map(figure)).toEqual(
      Array(5).fill(null),
    );
  });

  it("reads a chart with several series and leaves a hole where a figure is missing", () => {
    expect(
      parseChart(
        "line: Orders\n| Month | Placed | Late |\n|---|---:|---:|\n| 10 | 1,200 | 30 |\n| 11 | 900 | |",
      ),
    ).toEqual({
      kind: "line",
      title: "Orders",
      names: ["10", "11"],
      series: [
        { name: "Placed", values: [1200, 900] },
        { name: "Late", values: [30, null] },
      ],
    });
  });

  it("takes a title beside the fence, tabs for lines, and a table alone", () => {
    const bars = { kind: "bar", names: ["10"], series: [{ name: "Orders", values: [38] }] };

    expect(parseChart("Month\tOrders\n10\t38", "bar: Orders by month")).toEqual({
      ...bars,
      title: "Orders by month",
    });
    expect(parseChart("| Month | Orders |\n|---|---|\n| 10 | 38 |")).toEqual({
      ...bars,
      title: "",
    });
  });

  it("reads a chart whose cells are parted by commas, also with commas in its figures", () => {
    const chart = parseChart("line: 数量, 按月\n月份,数量\n2026-07,512\n2026-08,1,234");
    expect(chart).toEqual({
      kind: "line",
      title: "数量, 按月",
      names: ["2026-07", "2026-08"],
      series: [{ name: "数量", values: [512, 1234] }],
    });
  });

  it("reads a chart whose title has no colon, or whose cells only spaces part", () => {
    expect(parseChart("| Group | Sold |\n| Toys | 17 |", "bar Sold by group")).toMatchObject({
      kind: "bar",
      title: "Sold by group",
      names: ["Toys"],
    });
    expect(parseChart("line: Money\nMonth Bought Sold\n1 34.5 5.2\n2 33 5.3")).toMatchObject({
      names: ["1", "2"],
      series: [
        { name: "Bought", values: [34.5, 33] },
        { name: "Sold", values: [5.2, 5.3] },
      ],
    });
    expect(parseChart("line: Money\nMonth Bought\n1 34 and more")).toBeNull();
  });

  it("does not take text that is no chart", () => {
    expect(parseChart("pie: Orders\n| a | 1 |\n| b | 2 |")).toBeNull();
    expect(parseChart("bar: Orders")).toBeNull();
  });

  it("reads the edges of a graph with their names", () => {
    expect(parseGraph("Order -> Supplier: placed with\nOrder → Item\nnot an edge")).toEqual([
      { from: "Order", to: "Supplier", label: "placed with" },
      { from: "Order", to: "Item", label: "" },
    ]);
  });

  it("reads findings with their level and options with their detail", () => {
    expect(parseFindings("- bad: No key | 80 rows\n- odd: skipped\n- good: Names")).toEqual([
      { level: "bad", text: "No key", detail: "80 rows" },
      { level: "good", text: "Names", detail: undefined },
    ]);
    const items = [
      { text: "By supplier", detail: "230" },
      { text: "By month", detail: undefined },
    ];
    const source = "- By supplier | 230\n- By month";
    expect(parseOptions(source)).toEqual([{ name: "", text: "", several: false, items }]);
    expect(
      parseOptions(`# Split | How to split it?\n${source}\n\n# Shops | Which? | multiple\n- East`),
    ).toEqual([
      { name: "Split", text: "How to split it?", several: false, items },
      {
        name: "Shops",
        text: "Which?",
        several: true,
        items: [{ text: "East", detail: undefined }],
      },
    ]);
  });

  it("draws bars for figures of one measure, none for a list of measures", () => {
    const row = (...cells: string[]) => ({
      type: "element",
      tagName: "tr",
      children: cells.map((value) => ({
        type: "element",
        tagName: "td",
        children: [{ type: "text", value }],
      })),
    });
    const drawn = (header: string) => {
      const table = { type: "element", tagName: "table", children: [row(header, "Value")] };
      table.children.push(row("A", "10"), row("B", "5"));
      drawNumbers()({ type: "root", children: [table] });
      return table.children[1].children.length === 3;
    };

    expect(drawn("Supplier")).toBe(true);
    expect(drawn("Metric")).toBe(false);
    expect(drawn("指标")).toBe(false);

    const table = { type: "element", tagName: "table", children: [row("Month", "Pieces")] };
    table.children.push(row("10", "5"), row("11", "10"), row("合计", "15"));
    drawNumbers()({ type: "root", children: [table] });
    const lengths = table.children.slice(1).map(({ children: [, cell] }) => {
      const [bar] = cell.children as { properties?: { style: string } }[];
      return bar?.properties?.style;
    });
    expect(lengths).toEqual(["width:50.0%", "width:100.0%", undefined]);

    const two = { type: "element", tagName: "table", children: [row("Month", "Pieces", "Lines")] };
    two.children.push(row("10", "5", "1"), row("11", "10", "2"));
    drawNumbers()({ type: "root", children: [two] });
    expect(two.children[1].children).toHaveLength(3);
  });
});
