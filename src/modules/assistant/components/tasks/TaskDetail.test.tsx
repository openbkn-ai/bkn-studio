/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { MemoryRouter } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/app/locales/i18n";

import { tasksStore } from "@/modules/assistant/lib/tasks-store";
import type { Task } from "@/modules/assistant/types/assistant";

import { TaskDetail } from "./TaskDetail";

const askInPanel = vi.hoisted(() => vi.fn());
vi.mock("@/modules/assistant/lib/chat-store", async (original) => ({
  ...(await original<object>()),
  askInPanel,
}));

const api = vi.hoisted(() => ({
  actOnTask: vi.fn(() => Promise.resolve(undefined)),
  getTask: vi.fn((): Promise<unknown> => Promise.reject(new Error("not read"))),
  getTaskOutput: vi.fn(() => Promise.resolve({ answer: "Three rows are wrong.", citations: [] })),
  getTaskResult: vi.fn(),
  getTaskSummary: vi.fn(),
  listPendingApprovals: vi.fn(() => Promise.resolve({ entries: [] })),
  listTasks: vi.fn(() => Promise.resolve({ entries: [] as Task[] })),
  revertTaskItem: vi.fn(() => Promise.resolve(undefined)),
}));
vi.mock("@/modules/assistant/services/assistant.service", () => api);

const task = (over: Partial<Task>) =>
  ({
    task_id: "1",
    type: "agent.run",
    title: "Check the orders",
    status: "succeeded",
    actions: [],
    changed_resources: [],
    created_at: Date.now() - 60_000,
    updated_at: 1,
    ...over,
  }) as Task;

const show = (over: Partial<Task>) => {
  tasksStore.set({ tasks: [task(over)] });
  return render(
    <MemoryRouter>
      <TaskDetail taskId="1" />
    </MemoryRouter>,
  );
};
const buttons = () => screen.queryAllByRole("button").map((button) => button.textContent);

describe("TaskDetail", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    tasksStore.reset();
    // Asked by the table of the validation.
    vi.stubGlobal("matchMedia", () => ({ addListener() {}, removeListener() {}, matches: false }));
  });
  afterEach(() => vi.unstubAllGlobals());

  it("offers exactly what the server names", async () => {
    show({ status: "failed", detail: "The table is gone.", actions: ["rerun"] });

    expect(screen.getByText("The table is gone.")).toBeInTheDocument();
    expect(buttons()).toEqual(["重新运行"]);
    fireEvent.click(screen.getByRole("button", { name: "重新运行" }));

    await waitFor(() => expect(api.actOnTask).toHaveBeenCalledExactlyOnceWith("1", "rerun"));
  });

  it("asks before it cancels", async () => {
    show({ status: "running", actions: ["cancel"] });

    fireEvent.click(screen.getByRole("button", { name: "取消任务" }));
    expect(await screen.findByText("取消此任务？")).toBeInTheDocument();
    expect(api.actOnTask).not.toHaveBeenCalled();
  });

  it("opens only pages of the platform", () => {
    show({ actions: ["open"], link: "https://example.com/x" });
    expect(buttons()).toEqual([]);
  });

  it("shows the whole answer of what was sent out", async () => {
    show({ actions: ["view_output"], summary: "short" });

    expect(await screen.findByText("Three rows are wrong.")).toBeInTheDocument();
    expect(screen.queryByText("short")).not.toBeInTheDocument();
  });

  it("takes one change of an optimization back, with the reason", async () => {
    api.getTaskResult.mockResolvedValue({
      items: [
        { item_id: "a", title: "Synonym for item", diff: "+ part", link: null, reverted: false },
        { item_id: "b", title: "Longer description", diff: null, link: null, reverted: true },
        { item_id: "c", title: "New metric", diff: null, reverted: false, undoable: false },
      ],
      validation: [{ metric: "answers", before: 6, after: 8 }],
      link: null,
    });
    show({ type: "kn.optimize", actions: ["view_result", "revert", "abandon"] });

    expect(await screen.findByText("Longer description")).toBeInTheDocument();
    expect(screen.getByText("已移除")).toBeInTheDocument();
    // Neither of the one already taken back nor of the one only the project can take back.
    expect(buttons().filter((name) => name === "移除此项")).toHaveLength(1);
    fireEvent.click(screen.getAllByRole("button", { name: "移除此项" })[0]);
    fireEvent.change(screen.getByRole("textbox"), { target: { value: "wrong word" } });
    fireEvent.click(screen.getAllByRole("button", { name: "移除此项" })[0]);

    await waitFor(() =>
      expect(api.revertTaskItem).toHaveBeenCalledExactlyOnceWith("1", "a", "wrong word"),
    );
  });

  it("tells what a run did step by step and has it looked over", async () => {
    const step = { item_id: "1", title: "Freeze", target: "Supplier 7", state: "done" };
    api.getTask.mockResolvedValueOnce({
      ...task({}),
      items: [step, { ...step, item_id: "2", title: "Pay", decision: { type: "reject" } }],
      changes: ["One supplier frozen"],
      needs_attention: true,
    });
    show({ finished_at: Date.now() });

    expect(await screen.findByText("One supplier frozen")).toBeInTheDocument();
    expect(screen.getByText("Supplier 7")).toBeInTheDocument();
    expect(screen.getByText("未执行")).toBeInTheDocument();
    expect(screen.getByText("结果中有内容需要你关注")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "核对结果" }));
    expect(askInPanel).toHaveBeenCalledWith({
      text: expect.stringContaining("Check the orders") as string,
    });
  });
});
