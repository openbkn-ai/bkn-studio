/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import "@/app/locales/i18n";

import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { MemoryRouter, Route, Routes, useLocation } from "react-router-dom";
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";

import type { AppNotification, NotificationPage } from "@/modules/notification/types/notification";

const api = vi.hoisted(() => {
  class NotificationsUnavailableError extends Error {}
  return {
    NotificationsUnavailableError,
    unavailable: false,
    getNotificationSummary: vi.fn(),
    listNotifications: vi.fn(),
    markNotificationsSeen: vi.fn(),
    markNotificationsRead: vi.fn(),
    markAllNotificationsRead: vi.fn(),
    markNotificationsUnread: vi.fn(),
    deleteNotifications: vi.fn(),
    restoreNotifications: vi.fn(),
    purgeNotifications: vi.fn(),
    emptyNotificationTrash: vi.fn(),
    getNotificationChannels: vi.fn(),
    setNotificationChannel: vi.fn(),
  };
});

vi.mock("@/modules/notification/services/notification.service", () => ({
  ...api,
  notificationsUnavailable: () => api.unavailable,
}));

// Polls once at once; the schedule itself is covered by the poller's own tests.
vi.mock("@/modules/notification/lib/poller", () => ({
  startPoller: ({ run }: { run: () => Promise<string> }) => {
    void run().catch(() => undefined);
    return { refresh: () => undefined, stop: () => undefined };
  },
}));

vi.mock("@/framework/context/use-app-services", () => ({
  useAppServices: () => ({ message: { error: vi.fn() } }),
}));

import { NotificationBell } from "./NotificationBell";
import { NotificationSettings } from "./NotificationSettings";

const originalMatchMedia = window.matchMedia;
beforeAll(() => {
  const stub: typeof window.matchMedia = (query: string) => ({
    addEventListener: () => undefined,
    addListener: () => undefined,
    dispatchEvent: () => false,
    matches: false,
    media: query,
    onchange: null,
    removeEventListener: () => undefined,
    removeListener: () => undefined,
  });
  window.matchMedia = stub;
});
afterAll(() => {
  window.matchMedia = originalMatchMedia;
});

function note(overrides: Partial<AppNotification>): AppNotification {
  return {
    actions: [],
    closed_at: null,
    created_at: new Date().toISOString(),
    deleted_at: null,
    expire_at: null,
    fallback_title: "fallback",
    id: "1",
    kind: "vega-backend.build_task.failed",
    link: null,
    params: {},
    read_at: null,
    seen_at: null,
    source: "vega-backend",
    todo_reminder: false,
    repeat_count: 1,
    ...overrides,
  };
}

/** The notification as a bkn-notify that predates merging sends it, without `repeat_count`. */
function withoutRepeatCount(notification: AppNotification): AppNotification {
  const rest: AppNotification = { ...notification };
  delete rest.repeat_count;
  return rest;
}

function page(entries: AppNotification[]): NotificationPage {
  return { entries, next_cursor: null, total: entries.length };
}

/** A promise the test settles when it chooses, to look at the panel while a page loads. */
function deferred<T>() {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((settle) => {
    resolve = settle;
  });
  return { promise, resolve };
}

function Where() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function renderBell(todoCount: number | null, onOpenTodo?: () => void, path = "/home") {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <Routes>
        <Route
          element={
            <>
              <NotificationBell
                onOpenTodo={onOpenTodo}
                todoCount={todoCount}
                todoPath="/account/permission-requests?tab=todo"
              />
              <Where />
            </>
          }
          path="*"
        />
      </Routes>
    </MemoryRouter>,
  );
}

const failedBuild = note({
  actions: [
    {
      fallback_label: "x",
      id: "view_failure",
      link: "/task-management?tab=index-build&task_id=t1",
    },
  ],
  id: "12",
  params: { resource_name: "erp.orders" },
});
const closedRequest = note({
  actions: [{ fallback_label: "x", id: "review", link: "/account/permission-requests?tab=todo" }],
  closed_at: "2026-12-12T00:00:00Z",
  id: "11",
  kind: "bkn-safe.permission_request.created",
  params: { requester_name: "Ann", resource_name: "net" },
  read_at: "2026-12-12T00:00:00Z",
  seen_at: "2026-12-12T00:00:00Z",
  todo_reminder: true,
});
const unknownKind = note({
  fallback_title: "Something new happened",
  id: "10",
  kind: "ee-thing.x.y",
});

describe("NotificationBell", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    window.localStorage.clear();
    api.unavailable = false;
    api.getNotificationSummary.mockResolvedValue({ unread_count: 2, unseen_count: 3 });
    api.listNotifications.mockResolvedValue(page([failedBuild, closedRequest, unknownKind]));
    api.markNotificationsSeen.mockResolvedValue(1);
    api.markNotificationsRead.mockResolvedValue(1);
  });

  it("counts the todos and the notifications not yet seen", async () => {
    renderBell(2);
    expect(await screen.findByRole("button", { name: "通知，5 条新消息" })).toBeTruthy();
  });

  it("counts what is unread, which stays after opening the panel until it is read", async () => {
    // Nothing is unseen any more; two notifications besides a todo reminder are unread.
    const opened = { unread_count: 3, unread_non_todo_count: 2, unseen_count: 0 };
    api.getNotificationSummary.mockResolvedValue(opened);
    renderBell(1);
    const bell = await screen.findByRole("button", { name: "通知，3 条待办或未读" });
    fireEvent.click(bell);
    const action = await screen.findByRole("button", { name: "查看失败原因" });
    await waitFor(() => expect(api.getNotificationSummary).toHaveBeenCalledTimes(2));
    expect(bell).toHaveAccessibleName("通知，3 条待办或未读");
    api.getNotificationSummary.mockResolvedValue({ ...opened, unread_non_todo_count: 1 });
    fireEvent.click(action);
    expect(await screen.findByRole("button", { name: "通知，2 条待办或未读" })).toBeTruthy();
  });

  it("shows a dot, or only what is unseen, as chosen in the panel, also on the next visit", async () => {
    api.getNotificationSummary.mockResolvedValue({
      unread_count: 3,
      unread_non_todo_count: 2,
      unseen_count: 0,
    });
    api.getNotificationChannels.mockResolvedValue([]);
    const { container, unmount } = renderBell(1);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条待办或未读" }));
    fireEvent.click(await screen.findByRole("button", { name: "通知设置" }));
    expect(await screen.findByRole("radio", { name: "显示数字" })).toBeChecked();
    expect(container.querySelector(".ant-badge-count")).toHaveTextContent("3");

    fireEvent.click(screen.getByRole("radio", { name: "显示红点" }));
    await waitFor(() => expect(container.querySelector(".ant-badge-dot")).toBeTruthy());
    expect(container.querySelector(".ant-badge-count")).toBeNull();

    fireEvent.click(screen.getByRole("radio", { name: "仅首次显示" }));
    expect(await screen.findByRole("button", { name: "通知，1 条新消息" })).toBeTruthy();
    // The settings take the place of the list, which is a step back.
    expect(screen.queryByText("Something new happened")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "返回通知" }));
    expect(await screen.findByText("Something new happened")).toBeTruthy();
    unmount();

    renderBell(1);
    expect(await screen.findByRole("button", { name: "通知，1 条新消息" })).toBeTruthy();
  });

  it("follows the choice made in the personal centre at once", async () => {
    api.getNotificationSummary.mockResolvedValue({
      unread_count: 2,
      unread_non_todo_count: 2,
      unseen_count: 0,
    });
    api.getNotificationChannels.mockResolvedValue([]);
    const { container } = renderBell(0);
    render(<NotificationSettings />);
    await screen.findByRole("button", { name: "通知，2 条待办或未读" });
    fireEvent.click(await screen.findByRole("radio", { name: "显示红点" }));
    await waitFor(() => expect(container.querySelector(".ant-badge-dot")).toBeTruthy());
  });

  it("shows no dot when nothing is left", async () => {
    window.localStorage.setItem("openbkn-notification-bell", "dot");
    api.getNotificationSummary.mockResolvedValue({
      unread_count: 0,
      unread_non_todo_count: 0,
      unseen_count: 0,
    });
    const { container } = renderBell(0);
    await waitFor(() => expect(api.getNotificationSummary).toHaveBeenCalled());
    expect(await screen.findByRole("button", { name: "通知" })).toBeTruthy();
    expect(container.querySelector(".ant-badge-dot")).toBeNull();
  });

  it("is hidden when neither todos nor bkn-notify answer", async () => {
    api.getNotificationSummary.mockRejectedValue(new api.NotificationsUnavailableError());
    renderBell(null);
    await waitFor(() => expect(api.getNotificationSummary).toHaveBeenCalled());
    await waitFor(() => expect(screen.queryByRole("button", { name: /通知/ })).toBeNull());
  });

  it("shows only the todo entry when bkn-notify is missing", async () => {
    api.getNotificationSummary.mockRejectedValue(new api.NotificationsUnavailableError());
    renderBell(4);
    const bell = await screen.findByRole("button", { name: "通知，4 条新消息" });
    act(() => {
      fireEvent.click(bell);
    });
    expect(await screen.findByText("待处理 4 项")).toBeTruthy();
    expect(screen.queryByText("全部")).toBeNull();
    expect(api.listNotifications).not.toHaveBeenCalled();
  });

  it("goes to the todos, or lets the page open them in place", async () => {
    api.getNotificationSummary.mockRejectedValue(new api.NotificationsUnavailableError());
    const { unmount } = renderBell(4);
    fireEvent.click(await screen.findByRole("button", { name: "通知，4 条新消息" }));
    fireEvent.click(await screen.findByText("待处理 4 项"));
    expect(screen.getByTestId("location").textContent).toBe(
      "/account/permission-requests?tab=todo",
    );
    unmount();

    const onOpenTodo = vi.fn();
    renderBell(4, onOpenTodo);
    fireEvent.click(await screen.findByRole("button", { name: "通知，4 条新消息" }));
    fireEvent.click(await screen.findByText("待处理 4 项"));
    expect(onOpenTodo).toHaveBeenCalledTimes(1);
    expect(screen.getByTestId("location").textContent).toBe("/home");
  });

  it("leaves out the todo entry in a build without todos", async () => {
    renderBell(null);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    await screen.findByText("索引构建任务失败：erp.orders");
    expect(screen.queryByText(/待处理/)).toBeNull();
  });

  it("marks the list seen on opening, shows handled reminders and unknown kinds", async () => {
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    await screen.findByText("索引构建任务失败：erp.orders");
    await waitFor(() => expect(api.markNotificationsSeen).toHaveBeenCalledWith("12"));

    const closed = screen.getByText("Ann 申请 net 的权限").closest("li")!;
    expect(within(closed).getByText("已处理")).toBeTruthy();
    expect(within(closed).queryByRole("button", { name: "去审批" })).toBeNull();
    expect(screen.getByText("Something new happened")).toBeTruthy();
  });

  it("marks a notification read before following its action, and closes the panel", async () => {
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    fireEvent.click(await screen.findByRole("button", { name: "查看失败原因" }));
    await waitFor(() => expect(api.markNotificationsRead).toHaveBeenCalledWith(["12"]));
    expect(screen.getByTestId("location").textContent).toBe(
      "/task-management?tab=index-build&task_id=t1",
    );
  });

  it("searches without marking the list seen or offering batch actions", async () => {
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    await screen.findByText("全部标为已读");
    await waitFor(() => expect(api.markNotificationsSeen).toHaveBeenCalledTimes(1));
    api.listNotifications.mockResolvedValue(page([]));

    fireEvent.change(screen.getByRole("textbox", { name: "搜索通知" }), {
      target: { value: " orders " },
    });
    expect(await screen.findByText("没有找到匹配的通知")).toBeTruthy();
    expect(api.listNotifications).toHaveBeenLastCalledWith("all", null, undefined, {
      keyword: "orders",
      source: undefined,
    });
    expect(screen.queryByText("全部标为已读")).toBeNull();

    api.listNotifications.mockResolvedValue(page([unknownKind]));
    fireEvent.change(screen.getByRole("textbox", { name: "搜索通知" }), {
      target: { value: "new" },
    });
    expect(await screen.findByText("Something new happened")).toBeTruthy();
    expect(api.markNotificationsSeen).toHaveBeenCalledTimes(1);
    expect(screen.queryByText("全部标为已读")).toBeNull();
  });

  it("offers mark all read again only once the page of a cleared search has arrived", async () => {
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    await screen.findByText("全部标为已读");
    const match = note({ fallback_title: "Orders sync stopped", id: "5", kind: "ee-thing.x.y" });
    api.listNotifications.mockResolvedValue(page([match]));
    const box = screen.getByRole("textbox", { name: "搜索通知" });
    fireEvent.change(box, { target: { value: "orders" } });
    expect(await screen.findByText("Orders sync stopped")).toBeTruthy();
    expect(screen.queryByText("全部标为已读")).toBeNull();

    const pending = deferred<NotificationPage>();
    api.listNotifications.mockReturnValue(pending.promise);
    fireEvent.change(box, { target: { value: "" } });
    await waitFor(() =>
      expect(api.listNotifications).toHaveBeenLastCalledWith("all", null, undefined, {
        keyword: "",
        source: undefined,
      }),
    );
    expect(screen.queryByText("全部标为已读")).toBeNull();

    await act(async () => {
      pending.resolve(page([failedBuild, closedRequest, unknownKind]));
      await pending.promise;
    });
    fireEvent.click(await screen.findByText("全部标为已读"));
    await waitFor(() => expect(api.markAllNotificationsRead).toHaveBeenCalledWith("12"));
    expect(api.markAllNotificationsRead).toHaveBeenCalledTimes(1);
  });

  it("offers emptying the trash only once the trash has loaded", async () => {
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    await screen.findByText("全部标为已读");

    const pending = deferred<NotificationPage>();
    api.listNotifications.mockReturnValue(pending.promise);
    fireEvent.click(screen.getByText("回收站"));
    await waitFor(() =>
      expect(api.listNotifications).toHaveBeenLastCalledWith("trash", null, undefined, {
        keyword: "",
        source: undefined,
      }),
    );
    expect(screen.queryByText("清空回收站")).toBeNull();
    expect(screen.queryByText("全部标为已读")).toBeNull();

    const trashed = note({
      deleted_at: "2026-12-12T00:00:00Z",
      fallback_title: "Deleted thing",
      id: "8",
      kind: "ee-thing.x.y",
    });
    await act(async () => {
      pending.resolve(page([trashed]));
      await pending.promise;
    });
    expect(await screen.findByText("Deleted thing")).toBeTruthy();
    expect(screen.getByText("清空回收站")).toBeTruthy();
  });

  it("shows how many times a notification repeated, and still folds read ones", async () => {
    const read = { read_at: "2026-12-12T00:00:00Z", seen_at: "2026-12-12T00:00:00Z" };
    api.listNotifications.mockResolvedValue(
      page([
        note({ ...failedBuild, repeat_count: 4 }),
        note({ ...read, id: "9", params: { resource_name: "a" }, repeat_count: 2 }),
        note({ ...read, id: "8", params: { resource_name: "b" } }),
        withoutRepeatCount(note({ ...read, id: "7", params: { resource_name: "c" } })),
      ]),
    );
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    const repeated = (await screen.findByText("索引构建任务失败：erp.orders")).closest("li")!;
    expect(within(repeated).getByText("共 4 次")).toBeTruthy();

    // The adjacent read ones still fold into one group; inside it, only the repeated one says so.
    const group = screen.getByRole("button", { name: /索引构建任务失败 · 3 条/ });
    expect(screen.queryByText("共 2 次")).toBeNull();
    fireEvent.click(group);
    expect(
      within(screen.getByText("索引构建任务失败：a").closest("li")!).getByText("共 2 次"),
    ).toBeTruthy();
    expect(
      within(screen.getByText("索引构建任务失败：b").closest("li")!).queryByText(/共 \d+ 次/),
    ).toBeNull();
    // A bkn-notify that predates merging sends no count: read as a single occurrence.
    expect(
      within(screen.getByText("索引构建任务失败：c").closest("li")!).queryByText(/共 \d+ 次/),
    ).toBeNull();
  });

  it("does not follow a link that leaves Studio", async () => {
    api.listNotifications.mockResolvedValue(
      page([note({ fallback_title: "External", id: "9", link: "//evil.example/x" })]),
    );
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    fireEvent.click(await screen.findByRole("button", { name: "External" }));
    await waitFor(() => expect(api.markNotificationsRead).toHaveBeenCalledWith(["9"]));
    expect(screen.getByTestId("location").textContent).toBe("/home");
  });

  it("sets external reminders, and says why a channel is unavailable", async () => {
    const email = { channel: "email", mode: "off", available: true, reason: null };
    const feishu = { channel: "feishu", mode: "off", available: false, reason: "no_mapping" };
    api.listNotifications.mockResolvedValue(page([]));
    api.getNotificationChannels.mockResolvedValue([email, feishu]);
    api.setNotificationChannel.mockResolvedValue([
      { ...email, mode: "todo" },
      { ...feishu, available: true, reason: null },
    ]);
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    fireEvent.click(await screen.findByRole("button", { name: "通知设置" }));

    expect(await screen.findByText("你的账号未关联飞书账号")).toBeTruthy();
    const [emailTodo, feishuTodo] = screen.getAllByRole("radio", { name: "只收待办" });
    expect((feishuTodo as HTMLInputElement).disabled).toBe(true);
    fireEvent.click(emailTodo);
    await waitFor(() => expect(api.setNotificationChannel).toHaveBeenCalledWith("email", "todo"));
    // The answer of PUT is the list shown from then on.
    await waitFor(() => expect(screen.queryByText("你的账号未关联飞书账号")).toBeNull());
  });

  it("still turns off a channel that is unavailable at the moment", async () => {
    const email = { channel: "email", mode: "all", available: false, reason: "lookup_failed" };
    api.listNotifications.mockResolvedValue(page([]));
    api.getNotificationChannels.mockResolvedValue([email]);
    api.setNotificationChannel.mockResolvedValue([{ ...email, mode: "off" }]);
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    fireEvent.click(await screen.findByRole("button", { name: "通知设置" }));

    expect(await screen.findByText("暂时无法读取你的联系方式")).toBeTruthy();
    expect(screen.getByRole("radio", { name: "只收待办" })).toBeDisabled();
    fireEvent.click(screen.getByRole("radio", { name: "关闭" }));
    await waitFor(() => expect(api.setNotificationChannel).toHaveBeenCalledWith("email", "off"));
  });

  it("leaves out a channel the platform has not set up", async () => {
    api.listNotifications.mockResolvedValue(page([]));
    api.getNotificationChannels.mockResolvedValue([
      { channel: "email", mode: "off", available: true, reason: null },
      { channel: "feishu", mode: "off", available: false, reason: "not_configured" },
    ]);
    renderBell(0);
    fireEvent.click(await screen.findByRole("button", { name: "通知，3 条新消息" }));
    fireEvent.click(await screen.findByRole("button", { name: "通知设置" }));

    expect(await screen.findByText("邮件")).toBeTruthy();
    expect(screen.queryByText("飞书")).toBeNull();
  });

  it("opens by itself on the link of the daily digest", async () => {
    renderBell(0, undefined, "/account/profile?notifications=open&tab=a");
    expect(await screen.findByText("Something new happened")).toBeInTheDocument();
    expect(screen.getByTestId("location")).toHaveTextContent("/account/profile?tab=a");
  });
});
