/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { createMemoryRouter, Outlet, RouterProvider } from "react-router-dom";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/app/locales/i18n";

import { chatStore, newThread } from "@/modules/assistant/lib/chat-store";
import { panelStore } from "@/modules/assistant/lib/panel-store";
import { DEFAULT_WIDTH, prefsStore, setWidth } from "@/modules/assistant/lib/prefs-store";
import { tasksStore } from "@/modules/assistant/lib/tasks-store";
import type { Task } from "@/modules/assistant/types/assistant";
import {
  AssistantPageBridge,
  AssistantPlace,
  askAssistant,
  useAssistantPage,
  useSideBarFolded,
} from "@/shared/assistant";

import { AssistantButton } from "./AssistantButton";
import { AssistantPanel } from "./AssistantPanel";

const api = vi.hoisted(() => ({
  getSettings: vi.fn(() => Promise.resolve({ show_usage: true })),
  getTaskSummary: vi.fn(() => Promise.resolve({ awaiting_confirmation: 0, needs_attention: 1 })),
  getThread: vi.fn(),
  leaveThread: vi.fn(() => Promise.resolve(undefined)),
  listHistory: vi.fn(() => Promise.resolve({ entries: [], next_cursor: null })),
  listPendingApprovals: vi.fn(() => Promise.resolve({ entries: [] })),
  listSchedules: vi.fn(() => Promise.resolve({ entries: [], next_cursor: null })),
  listTasks: vi.fn(() => Promise.resolve({ entries: [] as Task[] })),
  listThreads: vi.fn(() => Promise.resolve({ entries: [], next_cursor: null })),
}));
const stream = vi.hoisted(() => vi.fn());
vi.mock("@/modules/assistant/services/assistant.service", () => api);
vi.mock("@/modules/assistant/lib/use-mentions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/modules/assistant/lib/use-mentions")>()),
  useMentions: (_networkId: string | null, query: string | undefined) =>
    query === undefined
      ? []
      : ["Order", "Supplier"].map((name) => ({ type: "object_type", id: name, name })),
}));
vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: {}, modal: {} }),
}));
vi.mock("@/modules/assistant/services/assistant-stream.service", () => ({
  streamAssistant: stream,
}));

const failed = {
  task_id: "1",
  type: "vega.index",
  title: "Index of the stock",
  status: "needs_attention",
  detail: "The vector model did not answer.",
  actions: ["rerun"],
  changed_resources: [],
  created_at: 1,
  updated_at: 1,
} as unknown as Task;

const agent = {
  id: "cypher",
  name: "查询助手",
  description: "Writes queries.",
  suggestions: ["数一数订单"],
  run: vi.fn(),
};
function EditorPage() {
  useAssistantPage({ context: { title: "查询编辑器" }, agents: [agent] });
  return <p>page</p>;
}

const onShow = vi.fn();
function BuilderPage({ shown }: { shown: boolean }) {
  return (
    <section aria-label="builder">
      <AssistantPlace onShow={onShow} shown={shown} />
    </section>
  );
}

function show(page = <EditorPage />) {
  const router = createMemoryRouter([
    {
      element: (
        <>
          <Outlet />
          <AssistantPageBridge />
          <AssistantPanel />
        </>
      ),
      children: [{ index: true, element: page }],
    },
  ]);
  render(<RouterProvider router={router} />);
}
const panel = () => screen.getByRole("complementary", { name: "助手" });
const toggle = () => fireEvent.keyDown(window, { key: "j", metaKey: true });

describe("AssistantPanel", () => {
  beforeEach(() => {
    vi.stubGlobal(
      "ResizeObserver",
      class {
        observe() {}
        unobserve() {}
        disconnect() {}
      },
    );
    vi.clearAllMocks();
    panelStore.reset();
    tasksStore.reset();
    newThread();
  });
  afterEach(() => vi.unstubAllGlobals());

  it("comes and goes with the shortcut and moves the page aside meanwhile", () => {
    show();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();

    toggle();
    expect(panel()).toBeInTheDocument();
    expect(document.documentElement).toHaveClass("assistant-open");
    toggle();
    expect(screen.queryByRole("complementary")).not.toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass("assistant-open");
  });

  it("starts with what waits, which opens to what can be done about it", async () => {
    api.listTasks.mockResolvedValue({ entries: [failed] });
    show();
    toggle();

    fireEvent.click(await within(panel()).findByRole("button", { name: /Index of the stock/ }));
    expect(within(panel()).getByRole("button", { name: "重新运行" })).toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole("button", { name: "Index of the stock" }));
    expect(within(panel()).getByRole("textbox")).toBeInTheDocument();
  });

  it("tells on the button that an answer waits as soon as it stops", async () => {
    api.getTaskSummary.mockResolvedValue({ awaiting_confirmation: 0, needs_attention: 0 });
    render(<AssistantButton />);
    const button = await screen.findByRole("button", { name: "助手" });
    act(() => chatStore.set({ running: true }));
    api.getTaskSummary.mockResolvedValue({ awaiting_confirmation: 1, needs_attention: 0 });
    act(() => chatStore.set({ running: false }));
    await waitFor(() => expect(button).toHaveAccessibleName("助手，1 项待处理"));
  });

  it("writes straight to an assistant of the page when a page or a suggestion says so", async () => {
    stream.mockResolvedValue(true);
    show();
    toggle();
    fireEvent.click(within(panel()).getByRole("button", { name: "数一数订单" }));
    await waitFor(() =>
      expect(stream.mock.calls[0]?.[1]).toMatchObject({
        message: "数一数订单",
        agent: "cypher",
        page: { title: "查询编辑器" },
      }),
    );
    await waitFor(() => expect(chatStore.get().running).toBe(false));

    askAssistant({ agent: "cypher" });
    const words = await within(panel()).findByPlaceholderText("发送给查询助手");
    fireEvent.change(words, { target: { value: "再按月份数" } });
    fireEvent.keyDown(words, { key: "Enter" });
    await waitFor(() =>
      expect(stream.mock.calls[1]?.[1]).toMatchObject({ message: "再按月份数", agent: "cypher" }),
    );
  });

  it("takes a pasted page as a file, and says when there are too many files", async () => {
    show();
    toggle();
    const box = await within(panel()).findByLabelText("发送给助手的消息");
    const paste = (text: string, files: File[] = []) =>
      fireEvent.paste(box, { clipboardData: { files, getData: () => text } });

    paste("<p>a fragment</p>");
    expect(within(panel()).queryByText("粘贴的页面.html")).not.toBeInTheDocument();
    paste("<!DOCTYPE html><html><body>board</body></html>");
    expect(within(panel()).getByText("粘贴的页面.html")).toBeInTheDocument();

    const shots = Array.from({ length: 5 }, (_, no) => new File(["x"], `${no}.png`));
    paste("", shots);
    expect(within(panel()).getByText(/最多附带 5 个文件/)).toBeInTheDocument();
    expect(within(panel()).queryByText("4.png")).not.toBeInTheDocument();
    fireEvent.click(within(panel()).getByRole("button", { name: "移除 0.png" }));
    expect(within(panel()).queryByText(/最多附带 5 个文件/)).not.toBeInTheDocument();
  });

  it("shows the conversations beside when it is wide", async () => {
    show();
    toggle();
    fireEvent.click(within(panel()).getByRole("button", { name: "展开" }));

    const rail = within(panel()).getByRole("navigation");
    fireEvent.click(within(rail).getByRole("button", { name: /动态/ }));
    expect(await within(panel()).findByText("暂无记录")).toBeInTheDocument();
  });

  it("is drawn in the place a page has for it, and asks for its tab to come into sight", async () => {
    show(<BuilderPage shown={false} />);
    const place = screen.getByRole("region", { name: "builder" });

    expect(await within(place).findByRole("textbox", { hidden: true })).toBeInTheDocument();
    expect(document.documentElement).not.toHaveClass("assistant-open");
    toggle();
    expect(onShow).toHaveBeenCalledOnce();
    expect(within(place).queryByRole("separator")).not.toBeInTheDocument();
  });

  it("folds the side bar of a page it leaves too little room, without changing the user's choice", () => {
    vi.stubGlobal("innerWidth", 1280);
    setWidth(DEFAULT_WIDTH);
    const choose = vi.fn();
    function SideBar() {
      const [folded, setFolded] = useSideBarFolded(false, choose);
      return <button onClick={() => setFolded(!folded)}>{folded ? "folded" : "unfolded"}</button>;
    }
    show(<SideBar />);
    expect(screen.getByText("unfolded")).toBeInTheDocument();

    toggle();
    fireEvent.click(screen.getByText("folded"));
    expect(screen.getByText("unfolded")).toBeInTheDocument();
    expect(choose).not.toHaveBeenCalled();

    toggle();
    fireEvent.click(screen.getByText("unfolded"));
    expect(choose).toHaveBeenCalledWith(true);
  });

  it("is as wide as the user makes it, within what the window has room for", () => {
    vi.stubGlobal("innerWidth", 1600);
    setWidth(DEFAULT_WIDTH);
    show();
    toggle();
    const edge = within(panel()).getByRole("separator", { name: "调整宽度" });
    const wide = () =>
      Number.parseInt(document.documentElement.style.getPropertyValue("--assistant-width"));

    fireEvent.keyDown(edge, { key: "ArrowLeft" });
    expect(wide()).toBeGreaterThan(DEFAULT_WIDTH);
    fireEvent.keyDown(edge, { key: "ArrowRight" });
    expect(wide()).toBe(DEFAULT_WIDTH);
    setWidth(10_000);
    expect(prefsStore.get().width).toBeLessThan(1600);
    fireEvent.doubleClick(edge);
    expect(wide()).toBe(DEFAULT_WIDTH);
  });

  it("suggests what is about the page before what has finished elsewhere", async () => {
    const done = { ...failed, status: "succeeded", actions: [], finished_at: Date.now() } as Task;
    api.listTasks.mockResolvedValue({
      entries: [
        { ...done, task_id: "2", title: "Another index" },
        { ...done, task_id: "3", title: "Check of 查询编辑器", finished_at: Date.now() - 60_000 },
      ],
    });
    show();
    toggle();

    await within(panel()).findByText("Another index");
    expect(
      within(panel())
        .getAllByRole("heading", { level: 3 })
        .map((heading) => heading.textContent),
    ).toEqual(["关于“查询编辑器”", "最近完成"]);
    const [first, second] = within(panel()).getAllByText(/Check of|Another index/);
    expect(first).toHaveTextContent("Check of 查询编辑器");
    expect(second).toHaveTextContent("Another index");
  });

  it("tells a screen reader which mention Enter will insert", () => {
    show();
    toggle();
    const box = within(panel()).getByRole("textbox");
    expect(box).not.toHaveAttribute("aria-activedescendant");

    fireEvent.change(box, { target: { value: "@", selectionStart: 1 } });
    fireEvent.keyDown(box, { key: "ArrowDown" });

    const marked = within(panel()).getByRole("option", { name: "Supplier" });
    expect(box).toHaveAttribute("aria-activedescendant", marked.id);
  });
});
