/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@/app/locales/i18n";

import { fireEvent, render as renderPage, screen, within } from "@testing-library/react";
import type { ReactElement } from "react";
import { MemoryRouter } from "react-router-dom";
import { describe, expect, it, vi } from "vitest";

import type { Approval, ApprovalItem } from "@/modules/assistant/types/assistant";

import { ApprovalCard } from "./ApprovalCard";

vi.mock("@/modules/assistant/services/assistant.service", () => ({
  findRecipients: vi.fn(() => Promise.resolve([])),
}));

const render = (card: ReactElement) => renderPage(card, { wrapper: MemoryRouter });

const item = (id: string, over: Partial<ApprovalItem> = {}): ApprovalItem => ({
  item_id: id,
  tool: "remember",
  args: { content: "old" },
  title: `Step ${id}`,
  target: "",
  impact: [],
  whole: [],
  editable: ["content"],
  agent_reason: null,
  state: "waiting",
  result: null,
  decision: null,
  ...over,
});

const card = (items: ApprovalItem[], over: Partial<Approval> = {}): Approval => ({
  approval_id: "a1",
  run_id: "r1",
  thread_id: "t1",
  task_id: null,
  status: "pending",
  expires_at: Date.now() + 3_600_000,
  created_at: Date.now(),
  items,
  ...over,
});

const button = (name: string) => screen.getByRole("button", { name });

describe("ApprovalCard", () => {
  it("does a single step, with what the user changed", () => {
    const onDecide = vi.fn();
    render(<ApprovalCard approval={card([item("1")])} onDecide={onDecide} />);

    expect(screen.getByText("确认Step 1？")).toBeInTheDocument();
    fireEvent.click(button("修改"));
    fireEvent.change(screen.getByRole("textbox", { name: "内容" }), { target: { value: "new" } });
    fireEvent.click(button("确认执行"));

    expect(onDecide).toHaveBeenCalledWith(
      { "1": { type: "edit", args: { content: "new" } } },
      false,
    );
  });

  it("says once what is also the step's target", () => {
    render(<ApprovalCard approval={card([item("1", { target: "old" })])} onDecide={vi.fn()} />);
    // Again only among the folded parameters.
    const said = screen.getAllByText("old").filter((shown) => !shown.closest("details"));
    expect(said).toHaveLength(1);
  });

  it("does the chosen steps and declines the others", () => {
    const onDecide = vi.fn();
    render(<ApprovalCard approval={card([item("1"), item("2")])} onDecide={onDecide} />);

    // Not before every step was in view.
    expect(screen.queryByRole("button", { name: /执行所选/ })).not.toBeInTheDocument();
    fireEvent.click(button("下一步"));
    fireEvent.click(screen.getByRole("checkbox", { name: /Step 2/ }));
    fireEvent.click(button("执行所选 1 步"), { detail: 2 });
    expect(onDecide).not.toHaveBeenCalled();
    fireEvent.click(button("执行所选 1 步"), { detail: 1 });
    expect(onDecide).toHaveBeenLastCalledWith(
      { "1": { type: "approve" }, "2": { type: "reject" } },
      false,
    );

    // Asks why first, which may stay empty.
    fireEvent.click(button("全部不执行"));
    expect(onDecide).toHaveBeenCalledTimes(1);
    fireEvent.click(button("确定不执行"));
    expect(onDecide).toHaveBeenLastCalledWith(
      { "1": { type: "reject" }, "2": { type: "reject" } },
      false,
    );
  });

  it("waits for recipients before a message to colleagues can go", () => {
    render(
      <ApprovalCard
        approval={card([
          item("1", {
            tool: "send_message",
            args: { to: "colleagues", body: "hi" },
            editable: ["body", "recipient_ids"],
          }),
        ])}
        onDecide={vi.fn()}
      />,
    );

    expect(button("确认执行")).toBeDisabled();
  });

  it("leads back to a step that still needs something", () => {
    const message = item("1", {
      tool: "send_message",
      args: { to: "colleagues", body: "hi" },
      editable: ["body", "recipient_ids"],
    });
    render(<ApprovalCard approval={card([message, item("2")])} onDecide={vi.fn()} />);

    fireEvent.click(button("下一步"));
    fireEvent.click(button("下一步"));
    expect(screen.getByRole("tab", { name: /Step 1/ })).toHaveAttribute("aria-selected", "true");
    expect(button("执行所选 2 步")).toBeDisabled();
    fireEvent.click(screen.getByRole("checkbox", { name: /Step 1/ }));
    expect(button("执行所选 1 步")).toBeEnabled();
  });

  it("names the tabs of steps of the same kind by what they are for", () => {
    const step = (id: string, target: string) => item(id, { title: "Call a tool", target });
    render(
      <ApprovalCard
        approval={card([step("1", "Order"), step("2", "Notify")])}
        onDecide={vi.fn()}
      />,
    );

    expect(screen.getByRole("tab", { name: /Order/ })).toBeInTheDocument();
    expect(screen.getByRole("tab", { name: /Notify/ })).toBeInTheDocument();
  });

  it("sets the impact out by name and labels the reason the model gave", () => {
    render(
      <ApprovalCard
        approval={card([
          item("1", { impact: ["表：42 张", "只读结构"], agent_reason: "you asked" }),
        ])}
        onDecide={vi.fn()}
      />,
    );

    expect(screen.getByText("表")).toBeInTheDocument();
    expect(screen.getByText("42 张")).toBeInTheDocument();
    expect(screen.getByText("只读结构")).toBeInTheDocument();
    expect(screen.getByText("助手给出的理由：you asked")).toBeInTheDocument();
  });

  it("shows code that would run to its end", () => {
    const code = Array.from({ length: 80 }, (_, at) => `line ${at + 1}`).join("\n");
    render(
      <ApprovalCard approval={card([item("1", { whole: [["代码", code]] })])} onDecide={vi.fn()} />,
    );

    expect(screen.getByRole("region", { name: "代码" }).textContent).toBe(code);
  });

  it("sets data out as names and values", () => {
    const said = (value: unknown) => JSON.stringify(value, null, 2);
    render(
      <ApprovalCard
        approval={card([
          item("1", {
            whole: [
              ["输入", said({ body: { item_id: "A1", urgent: true, note: "" }, tags: ["x", "y"] })],
              ["编号", '{\n  "id": 12345678901234567890\n}'],
            ],
          }),
        ])}
        onDecide={vi.fn()}
      />,
    );

    const input = screen.getByRole("region", { name: "输入" });
    const terms = [...input.querySelectorAll("dt")].map((term) => term.textContent);
    expect(terms).toEqual(["body", "item_id", "urgent", "note", "tags"]);
    expect(within(input).getByText("A1")).toBeInTheDocument();
    expect(within(input).getByText("是")).toBeInTheDocument();
    expect(within(input).getByText("空")).toBeInTheDocument();
    expect(
      within(input)
        .getAllByRole("listitem")
        .map((entry) => entry.textContent),
    ).toEqual(["x", "y"]);
    // To the last digit.
    expect(screen.getByText("12345678901234567890")).toBeInTheDocument();
  });

  it("offers no decision once expired", () => {
    render(<ApprovalCard approval={card([item("1")], { expires_at: 1 })} onDecide={vi.fn()} />);

    expect(screen.getByText("确认已过期。如仍需执行，请重新提出。")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "确认执行" })).not.toBeInTheDocument();
  });

  it("shows what became of each step", () => {
    render(
      <ApprovalCard
        approval={card(
          [
            item("1", { state: "failed", result: "no such table" }),
            item("2", { decision: { type: "reject" } }),
          ],
          { status: "decided" },
        )}
        onDecide={vi.fn()}
      />,
    );

    expect(screen.getByText("no such table")).toBeInTheDocument();
    expect(screen.getByText("未执行")).toBeInTheDocument();
  });

  it("passes on why a step is not wanted, one by one or for all", () => {
    const onDecide = vi.fn();
    const why = () => screen.getByRole("textbox", { name: "不执行的原因（选填）" });
    render(<ApprovalCard approval={card([item("1"), item("2")])} onDecide={onDecide} />);

    fireEvent.click(screen.getByRole("tab", { name: /Step 2/ }));
    fireEvent.click(screen.getByRole("checkbox", { name: /Step 2/ }));
    fireEvent.change(why(), { target: { value: "wrong table" } });
    fireEvent.click(button("执行所选 1 步"));
    expect(onDecide.mock.lastCall?.[0]).toEqual({
      "1": { type: "approve" },
      "2": { type: "reject", message: "wrong table" },
    });

    fireEvent.click(button("全部不执行"));
    fireEvent.change(why(), { target: { value: "not now" } });
    fireEvent.keyDown(why(), { key: "Enter", keyCode: 13 });
    expect(onDecide.mock.lastCall?.[0]).toEqual({
      "1": { type: "reject", message: "not now" },
      "2": { type: "reject", message: "wrong table" },
    });
  });

  it("lets the user set the time of a schedule", () => {
    const onDecide = vi.fn();
    const schedule = (args: Record<string, unknown>) =>
      card([
        item("1", {
          tool: "create_schedule",
          args: { title: "Look", kind: "reminder", ...args },
          editable: ["cron", "run_at"],
        }),
      ]);
    const { rerender } = render(
      <ApprovalCard approval={schedule({ cron: "0 9 * * 1" })} key="1" onDecide={onDecide} />,
    );

    // The server's words say all of it already.
    expect(screen.queryByText("0 9 * * 1", { ignore: "details *" })).not.toBeInTheDocument();
    fireEvent.click(button("修改"));
    fireEvent.mouseDown(screen.getByRole("combobox", { name: "频率" }));
    fireEvent.click(screen.getByTitle("每天"));
    fireEvent.click(button("确认执行"));
    expect(onDecide.mock.lastCall?.[0]).toEqual({
      "1": { type: "edit", args: { cron: "0 9 * * *" } },
    });

    rerender(<ApprovalCard approval={schedule({ in_minutes: 20 })} key="2" onDecide={onDecide} />);
    fireEvent.click(button("修改"));
    expect(screen.getByRole("textbox", { name: "运行时间" })).toBeInTheDocument();

    rerender(
      <ApprovalCard approval={schedule({ trigger: "event" })} key="3" onDecide={onDecide} />,
    );
    expect(screen.queryByRole("button", { name: "修改" })).not.toBeInTheDocument();
  });

  it("shows what a step answered, and where to look when that is not known", () => {
    render(
      <ApprovalCard
        approval={card(
          [
            item("1", { state: "done", result: "3 rows" }),
            item("2", { state: "unknown", record_link: "/records/7" }),
          ],
          { status: "decided" },
        )}
        onDecide={vi.fn()}
      />,
    );

    expect(screen.getByText("3 rows")).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "处理" })).toHaveAttribute("href", "/records/7");
  });

  it("shows of the parameters only what can be read, and no ids", () => {
    render(
      <ApprovalCard
        approval={card([
          item("1", {
            args: {
              kn_id: "kn-77",
              name: "Suppliers",
              limit: 5,
              idempotency_key: "key-1",
              response_format: "json",
              mappings: [{ from: "a" }],
              options: { deep: true },
            },
            editable: [],
          }),
        ])}
        onDecide={vi.fn()}
      />,
    );

    const shown = [...document.querySelectorAll("section > dl")]
      .map((list) => list.textContent)
      .join();
    expect(shown).toContain("Suppliers");
    expect(shown).toContain("5");
    expect(shown).not.toMatch(/kn-77|from|deep|key-1|json/);
  });

  it("tells a change of the network in the server's words", () => {
    render(
      <ApprovalCard
        approval={card([
          item("1", { tool: "change_network", args: { edits: "raw edits" }, editable: [] }),
        ])}
        onDecide={vi.fn()}
      />,
    );

    expect(
      [...document.querySelectorAll("section > dl")].map((list) => list.textContent).join(),
    ).not.toContain("raw edits");
  });

  it("folds a long impact behind a link", () => {
    const impact = Array.from({ length: 14 }, (_, at) => `line ${at + 1}`);
    render(<ApprovalCard approval={card([item("1", { impact })])} onDecide={vi.fn()} />);

    expect(screen.getByText("line 12")).toBeInTheDocument();
    expect(screen.queryByText("line 13")).not.toBeInTheDocument();
    fireEvent.click(button("展开全部 14 行"));
    expect(screen.getByText("line 14")).toBeInTheDocument();
  });
});
