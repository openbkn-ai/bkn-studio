/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { Thing } from "@/modules/assistant/types/assistant";
import { spreadParallelEdges } from "@/modules/knowledge-network/components/preview/ontology-graph-data";
import { typeColors } from "@/modules/knowledge-network/lib/graph-style";
import type { KnowledgeNetworkPreviewGraph } from "@/modules/knowledge-network/types/knowledge-network";
import type { Finding } from "@/shared/assistant/kit";

// The forms of an answer that are drawn: the assistant writes them as fenced blocks, one thing per
// line. A line that does not fit is left out; a block without any that fits shows as it is.

/** What parts the cells of a table's line: a tab does as well. */
const BETWEEN = /[|\t]/;
const cellsOf = (line: string) =>
  line
    .trim()
    .replace(/^\||\|$/g, "")
    .split(BETWEEN)
    .map((cell) => cell.trim());

/** The figure a cell holds, with its sign for money, its unit or its percent sign left aside. */
export function figure(text: string): number | null {
  const [, digits] = /^[¥$€£]?\s*(-?[\d,]+(?:\.\d+)?)\s*(?:%|[^\d\s.,:/-]{0,4})$/.exec(text) ?? [];
  return digits === undefined ? null : Number(digits.replaceAll(",", ""));
}

export type ChartData = {
  kind: "bar" | "line";
  title: string;
  names: string[];
  series: { name: string; values: (number | null)[] }[];
};

const HEADING = /^\s*(bar|line)(?:\s*[:：]\s*|\s+|$)(.*)$/;

/** Models also part the cells with commas, which stand inside figures too: 1,234, or with spaces. */
function withBars(lines: string[]) {
  if (lines.some((line) => BETWEEN.test(line))) return lines;
  const rows = lines.filter((line) => !HEADING.test(line)).map((line) => line.trim());
  if (!rows.some((row) => row.includes(","))) {
    const cells = rows.map((row) => row.split(/\s+/));
    return cells.some(({ length }) => length !== cells[0].length)
      ? lines
      : [...lines.filter((line) => HEADING.test(line)), ...cells.map((row) => row.join("|"))];
  }
  const columns = rows[0].split(",").length;
  return lines.map((line) => {
    if (HEADING.test(line)) return line;
    const cells = line.split(",");
    return (cells.length === columns ? cells : line.split(/,(?!\d{3}(?!\d))/)).join("|");
  });
}

/** `beside` is what stands on the line that opens the block; the kind and title may be there. */
export function parseChart(source: string, beside = ""): ChartData | null {
  const lines = withBars([beside, ...source.split("\n")].filter((line) => line.trim()));
  const heading = lines.find((line) => !BETWEEN.test(line)) ?? "bar";
  const [, kind, title = ""] = HEADING.exec(heading) ?? [];
  const [header, ...rows] = lines
    .filter((line) => BETWEEN.test(line) && !/^[\s|:-]+$/.test(line))
    .map(cellsOf);
  if (!kind || !rows.length || header.length < 2) return null;
  return {
    kind: kind as ChartData["kind"],
    title: title.trim(),
    names: rows.map((row) => row[0]),
    series: header.slice(1).map((name, index) => ({
      name,
      values: rows.map((row) => figure(row[index + 1] ?? "")),
    })),
  };
}

export type GraphEdge = { from: string; to: string; label: string };

export function parseGraph(source: string): GraphEdge[] {
  return source.split("\n").flatMap((line) => {
    const [, from, to, label = ""] =
      /^\s*(.+?)\s*(?:-+>|→)\s*(.+?)(?:\s*[:：]\s*(.*?))?\s*$/.exec(line) ?? [];
    return from ? [{ from, to, label }] : [];
  });
}

/** The same as the ontology graph takes it, with the colours the types have in their network. */
export function graphOf(
  edges: GraphEdge[],
  types: { id: string; name: string; color?: string }[],
): KnowledgeNetworkPreviewGraph {
  const colours = typeColors(types);
  const colourOf = new Map(types.map(({ id, name }) => [name, colours.get(id)]));
  const names = [...new Set(edges.flatMap(({ from, to }) => [from, to]))];
  return spreadParallelEdges({
    nodes: names.map((name) => ({ id: name, name, color: colourOf.get(name) ?? "" })),
    edges: edges.map(({ from, to, label }, index) => ({
      id: String(index),
      // A remark in brackets does not fit on a line.
      name: label.replace(/\s*[（(].*/, ""),
      sourceId: from,
      targetId: to,
    })),
  });
}

/** The lines `- text | detail` of a block. */
function listed(source: string) {
  return source.split("\n").flatMap((line) => {
    const [, text, detail] = /^\s*[-*]\s+(.+?)(?:\s*\|\s*(.*?))?\s*$/.exec(line) ?? [];
    return text ? [{ text, detail: detail || undefined }] : [];
  });
}

export function parseFindings(source: string): Finding[] {
  return listed(source).flatMap(({ text, detail }) => {
    const [, level, name] = /^(bad|warn|good|info)\s*[:：]\s*(.+)$/.exec(text) ?? [];
    return level ? [{ level: level as Finding["level"], text: name, detail }] : [];
  });
}

export type Question = {
  /** Short, for its tab. */
  name: string;
  text: string;
  several: boolean;
  items: ReturnType<typeof listed>;
};

/** One question, or several where `# name | question | multiple` stands above the choices of each. */
export function parseOptions(source: string, several = false): Question[] {
  const [first, ...rest] = source.split(/^\s*#+\s+/m);
  const named = rest.map((part): Question => {
    const [head] = part.split("\n", 1);
    const [name, ...said] = head.split("|").map((cell) => cell.trim());
    return {
      name,
      text: said.filter((cell) => cell !== "multiple").join(" | "),
      several: several || said.includes("multiple"),
      items: listed(part.slice(head.length)),
    };
  });
  return named.length ? named : [{ name: "", text: "", several, items: listed(first) }];
}

/** As much of the rendered tree as is changed here. */
type TreeNode = {
  type: string;
  tagName?: string;
  value?: string;
  properties?: Record<string, unknown>;
  children?: TreeNode[];
};

const within = (node: TreeNode, tag: string): TreeNode[] =>
  (node.children ?? []).flatMap((child) => (child.tagName === tag ? [child] : within(child, tag)));
const textOf = (node: TreeNode): string => node.value ?? (node.children ?? []).map(textOf).join("");
const lastCell = (row: TreeNode) =>
  (row.children ?? []).reduce((last, cell, index) => (cell.tagName ? index : last), 0);

/** The one tag that Markdown has no other way to say inside a table. */
export function breakLines() {
  const visit = (node: TreeNode) => {
    if (node.type === "raw" && /^<br\s*\/?>$/i.test(node.value ?? "")) {
      Object.assign(node, { type: "element", tagName: "br", properties: {}, children: [] });
    }
    node.children?.forEach(visit);
  };
  return visit;
}

const FIGURE_OR_DATE = /^[\d¥$€£][\d.,:%/\s-]*[^\d\s]{0,2}$/;
/** Half the width of a Chinese character each: a cell up to this long is not worth a second line. */
const SHORT_CELL = 16;

/** Marks the cells that read badly in two lines, and those that need room for their text. */
export function keepWhole() {
  return (tree: TreeNode) => {
    for (const cell of [...within(tree, "td"), ...within(tree, "th")]) {
      const text = textOf(cell).trim();
      const whole = FIGURE_OR_DATE.test(text) || text.replace(/[^ -~]/g, "aa").length <= SHORT_CELL;
      cell.properties = { ...cell.properties, [whole ? "dataWhole" : "dataLong"]: "" };
    }
  };
}

/**
 * Makes a name that stands alone in a cell, a list item or bold type the link to what it names.
 * A name that several things have is left as it is.
 */
export function linkThings(things: Thing[]) {
  const links = new Map(things.map(({ name, link }) => [name, link]));
  for (const { name, link } of things) if (links.get(name) !== link) links.delete(name);
  const visit = (node: TreeNode) => {
    if (["a", "code", "pre"].includes(node.tagName ?? "")) return;
    const link = links.get(textOf(node).trim());
    if (link && ["td", "li", "strong"].includes(node.tagName ?? "") && !within(node, "a").length) {
      node.children = [
        { type: "element", tagName: "a", properties: { href: link }, children: node.children },
      ];
      return;
    }
    node.children?.forEach(visit);
  };
  return () => visit;
}

/** The rows of such a table are different measures: their figures have no common scale. */
const MEASURES = /^(指标|度量|metric|measure)/i;

/** A row that sums up the others would leave them no length. */
const TOTAL = /^(合计|总计|共计|总和|小计|(grand |sub)?total|sum)/i;

/**
 * Draws the last column of a table as bars beside its figures, where it holds nothing else. After
 * another column of figures nobody could tell which of the two the bars are of.
 */
export function drawNumbers() {
  return (tree: TreeNode) => {
    for (const table of within(tree, "table")) {
      const [header, ...rows] = within(table, "tr");
      const [, ...cells] = rows[0]?.children?.filter((cell) => cell.tagName) ?? [];
      const figures = rows.map((row) => figure(textOf(row.children?.[lastCell(row)] ?? row)) ?? -1);
      const totals = rows.map((row) => TOTAL.test(textOf(row).trim()));
      const most = Math.max(...figures.filter((_, index) => !totals[index]));
      const columns = header.children?.filter((cell) => cell.tagName).length ?? 0;
      if (
        totals.filter((total) => !total).length < 2 ||
        columns > 4 ||
        cells.slice(0, -1).some((cell) => figure(textOf(cell).trim()) !== null) ||
        most <= 0 ||
        figures.some((value) => value < 0)
      ) {
        continue;
      }
      if (MEASURES.test(textOf(header).trim())) continue;
      table.properties = { ...table.properties, dataFigures: "" };
      const insert = (row: TreeNode, children: TreeNode[]) =>
        row.children?.splice(lastCell(row), 0, {
          type: "element",
          tagName: "td",
          properties: { ariaHidden: "true" },
          children,
        });
      insert(header, []);
      rows.forEach((row, index) =>
        insert(
          row,
          totals[index]
            ? []
            : [
                {
                  type: "element",
                  tagName: "i",
                  properties: { style: `width:${((figures[index] / most) * 100).toFixed(1)}%` },
                  children: [],
                },
              ],
        ),
      );
    }
  };
}
