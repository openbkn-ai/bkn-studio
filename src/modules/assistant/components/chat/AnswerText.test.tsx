/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { createMemoryRouter, RouterProvider } from "react-router-dom";
import { expect, it, vi } from "vitest";

import "@/app/locales/i18n";

import { listKnowledgeNetworkObjectTypes } from "@/modules/knowledge-network/services/object-type.service";

import { AnswerText } from "./AnswerText";

const chart = vi.hoisted(() => ({ setOption: vi.fn(), resize: vi.fn(), dispose: vi.fn() }));
const init = vi.hoisted(() => vi.fn(() => chart));
vi.mock("echarts", () => ({ init }));
vi.mock("@/modules/knowledge-network/services/object-type.service", () => ({
  listKnowledgeNetworkObjectTypes: vi.fn(),
}));
vi.mock("@/modules/knowledge-network/components/preview/OntologyGraphView", () => ({
  OntologyGraphView: ({ graph }: { graph: unknown }) => (
    <pre data-testid="ontology">{JSON.stringify(graph)}</pre>
  ),
}));
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe() {}
    disconnect() {}
  },
);

const link = (id: string) => `page:kn.overview?kn_id=${id}`;
const things = [
  { name: "Orders", link: link("n1") },
  { name: "Stock", link: link("n2") },
  { name: "Test", link: link("n3") },
  { name: "Test", link: link("n4") },
];
const text = `**Orders** is the largest; Stock is not.

| Network | Changed | Rows |
|---|---|---|
| Orders | 2026-12-24 | a lot of them and more to come |
| Stock | 2026-12-25 | few |
| Test | 2026-12-26 | none |
`;

it("makes a link of a name wherever it stands alone, and none of one that several have", () => {
  const router = createMemoryRouter([
    { path: "/", element: <AnswerText text={text} things={things} /> },
    {
      path: "/networks/:kn_id",
      handle: { assistant: { pageId: "kn.overview", params: ["kn_id"] } },
      element: null,
    },
  ]);
  render(<RouterProvider router={router} />);

  // In bold and in its cell; in the middle of a sentence it stays a word.
  expect(screen.getAllByRole("link", { name: "Orders" })).toHaveLength(2);
  expect(screen.getAllByRole("link", { name: "Stock" })).toHaveLength(1);
  expect(screen.queryByRole("link", { name: "Test" })).not.toBeInTheDocument();
  // A date or a short text is not broken into two lines; other text may be.
  expect(screen.getByRole("cell", { name: "2026-12-24" })).toHaveAttribute("data-whole");
  expect(screen.getByRole("cell", { name: "a lot of them and more to come" })).toHaveAttribute(
    "data-long",
  );
});

const own = () => screen.getByRole("textbox", { name: "其他，自己填写" });

it("answers with the choice pressed, or with what the user writes instead", () => {
  const reply = vi.fn();
  const choices = "```options\n- By month | 12 rows\n- By supplier\n```";
  const { rerender } = render(<AnswerText reply={reply} text={choices} />);

  fireEvent.click(screen.getByRole("button", { name: /By month/ }));
  expect(reply).toHaveBeenLastCalledWith("By month");

  expect(screen.getByRole("button", { name: "发送" })).toBeDisabled();
  fireEvent.change(own(), { target: { value: " By week " } });
  fireEvent.keyDown(own(), { key: "Enter" });
  expect(reply).toHaveBeenLastCalledWith("By week");

  // An answer further up is not asked again.
  rerender(<AnswerText text={choices} />);
  expect(screen.getByRole("button", { name: /By month/ })).toBeDisabled();
  expect(screen.queryByRole("textbox")).not.toBeInTheDocument();
});

it("answers with several choices and one of the user's own", () => {
  const reply = vi.fn();
  render(<AnswerText reply={reply} text={"```options multiple\n- Name | of it\n- Price\n```"} />);
  const send = screen.getByRole("button", { name: "确认选择" });
  expect(send).toBeDisabled();

  // Anywhere on the row will do.
  fireEvent.click(screen.getByText("of it"));
  fireEvent.click(screen.getByRole("checkbox", { name: "Price" }));
  expect(screen.getByRole("checkbox", { name: "Price" })).toBeChecked();
  fireEvent.click(screen.getByText("Price"));
  fireEvent.change(own(), { target: { value: "Colour" } });
  fireEvent.click(send);
  expect(reply).toHaveBeenCalledWith("Name，Colour");
});

it("asks several questions in tabs and sends their answers together", () => {
  const reply = vi.fn();
  const source =
    "```options\n# Shops | Which shops? | multiple\n- East\n- West\n# Time | When?\n- Today\n- Tomorrow\n```";
  const { rerender } = render(<AnswerText reply={reply} text={source} />);
  const tab = (name: RegExp) => screen.getByRole("tab", { name });
  const press = (name: string) => fireEvent.click(screen.getByRole("button", { name }));

  expect(screen.getByText("Which shops?")).toBeInTheDocument();
  expect(screen.getByRole("button", { name: "下一步" })).toBeDisabled();
  fireEvent.click(screen.getByRole("checkbox", { name: "East" }));
  fireEvent.click(screen.getByRole("checkbox", { name: "West" }));
  press("下一步");

  // Nothing is sent before the user says so, and an answer can still be changed.
  expect(tab(/Time/)).toHaveAttribute("aria-selected", "true");
  press("Tomorrow");
  expect(reply).not.toHaveBeenCalled();
  fireEvent.keyDown(tab(/Time/), { key: "ArrowLeft" });
  fireEvent.click(screen.getByRole("checkbox", { name: "West" }));
  fireEvent.click(tab(/Time/));
  expect(screen.getByRole("button", { name: "Tomorrow" })).toHaveAttribute("data-picked");
  press("确认选择");
  expect(reply).toHaveBeenCalledWith("Shops: East\nTime: Tomorrow");

  // What was chosen can be looked at afterwards.
  rerender(<AnswerText text={source} />);
  fireEvent.click(tab(/Shops/));
  expect(screen.getByRole("checkbox", { name: "East" })).toBeChecked();
  expect(screen.getByRole("checkbox", { name: "East" })).toBeDisabled();
});

it("goes on by itself after a single choice", () => {
  const source = "```options\n# A | First?\n- One\n# B | Second?\n- Two\n```";
  render(<AnswerText reply={vi.fn()} text={source} />);
  fireEvent.click(screen.getByRole("button", { name: "One" }));
  expect(screen.getByText("Second?")).toBeInTheDocument();
});

it("draws a chart line by line as it arrives, and the same one to the end", async () => {
  const months = () =>
    (chart.setOption.mock.lastCall?.[0] as { xAxis: { data: string[] } } | undefined)?.xAxis.data;
  const lines = ["```chart", "bar: Orders", "| Month | Orders |", "|---|---|", "| 2026-01 | 12 |"];
  const { rerender } = render(<AnswerText streaming text={lines.join("\n")} />);
  // The last line may be half of one: 1 of 12.
  expect(screen.queryByText("Orders")).not.toBeInTheDocument();

  rerender(<AnswerText streaming text={[...lines, "| 2026-02 | 1"].join("\n")} />);
  expect(screen.getByText("Orders")).toBeInTheDocument();
  await waitFor(() => expect(months()).toEqual(["2026-01"]));

  const whole = [...lines, "| 2026-02 | 15 |", "```", "", "February is ahead."].join("\n");
  rerender(<AnswerText streaming text={whole} />);
  expect(months()).toEqual(["2026-01", "2026-02"]);
  rerender(<AnswerText text={whole} things={things} />);
  expect(init).toHaveBeenCalledTimes(1);
  expect(chart.dispose).not.toHaveBeenCalled();
});

it("lets months run from left to right however many there are, and lays long names down", async () => {
  const drawn = async (names: string[]) => {
    chart.setOption.mockClear();
    const rows = names.map((name) => `| ${name} | 1 |`);
    const text = ["```chart", "bar: Orders", "| Name | Orders |", ...rows, "```"].join("\n");
    render(<AnswerText text={text} />);
    await waitFor(() => expect(chart.setOption).toHaveBeenCalled());
    return (chart.setOption.mock.lastCall?.[0] as { xAxis: { type: string } }).xAxis.type;
  };
  const months = Array.from(
    { length: 12 },
    (_, index) => `2026-${`${index + 1}`.padStart(2, "0")}`,
  );
  expect(await drawn(months)).toBe("category");
  expect(await drawn(["East China warehouse", "West China warehouse"])).toBe("value");
});

it("gives figures of another size a chart of their own", () => {
  const plots = (rows: string[], header = "| Month | Bought | Sold |") => {
    const text = ["```chart", "line: Money", header, ...rows, "```"].join("\n");
    const { container, unmount } = render(<AnswerText text={text} />);
    const names = [...container.querySelectorAll('[role="img"]')].map((plot) =>
      plot.getAttribute("aria-label"),
    );
    unmount();
    return names;
  };
  expect(plots(["| 1 | 4900 | 520 |", "| 2 | 4700 | 460 |"])).toEqual(["Bought", "Sold"]);
  expect(plots(["| 1 | 900 | 520 |", "| 2 | 700 | 0 |"])).toEqual(["Money"]);
  // Those of about one size stay together.
  expect(plots(["| 1 | 4900 | 520 | 450 |"], "| Month | Bought | Sold | Net |")).toEqual([
    "Bought",
    "Sold, Net",
  ]);
});

it("draws a table that stands in a block of its own, and nothing for an empty one", () => {
  const { container, rerender } = render(
    <AnswerText text={"```table\n| Name |\n|---|\n| Orders |\n```"} />,
  );
  expect(screen.getByRole("cell", { name: "Orders" })).toBeInTheDocument();
  rerender(<AnswerText text={"```table\n```"} />);
  expect(container.querySelector("pre")).toBeNull();
});

it("breaks the line of a cell where the model says so, and takes no other HTML", () => {
  const cell = "a<br>b<br/>c<img src=x>";
  const { container } = render(
    <AnswerText text={`| Name | Note |\n|---|---|\n| One | ${cell} |`} />,
  );
  expect(container.querySelectorAll("td br")).toHaveLength(2);
  expect(container.querySelector("img")).toBeNull();
});

it("draws relations as the ontology graph does, in the colours of their network, once all are there", async () => {
  vi.mocked(listKnowledgeNetworkObjectTypes).mockResolvedValue([
    { id: "supplier", name: "Supplier", color: "#123456" },
  ] as Awaited<ReturnType<typeof listKnowledgeNetworkObjectTypes>>);
  const source = "```graph\nSupplier -> Order : gives\nOrder -> Item : asks for";
  const { rerender } = render(<AnswerText networkId="buying" streaming text={source} />);
  expect(screen.queryByTestId("ontology")).not.toBeInTheDocument();
  rerender(<AnswerText networkId="buying" text={`${source}\n\`\`\``} />);
  const { nodes, edges } = JSON.parse(
    (await screen.findByTestId("ontology", {}, { timeout: 5000 })).textContent ?? "",
  ) as Record<"nodes" | "edges", unknown>;
  expect(nodes).toEqual([
    { id: "Supplier", name: "Supplier", color: "#123456" },
    { id: "Order", name: "Order", color: "" },
    { id: "Item", name: "Item", color: "" },
  ]);
  expect(edges).toMatchObject([
    { name: "gives", sourceId: "Supplier", targetId: "Order" },
    { name: "asks for", sourceId: "Order", targetId: "Item" },
  ]);
  expect(listKnowledgeNetworkObjectTypes).toHaveBeenCalledWith("buying", expect.anything());
});
