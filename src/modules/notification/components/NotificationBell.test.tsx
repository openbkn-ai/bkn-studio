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
    ...overrides,
  };
}

function page(entries: AppNotification[]): NotificationPage {
  return { entries, next_cursor: null, total: entries.length };
}

function Where() {
  const location = useLocation();
  return <output data-testid="location">{location.pathname + location.search}</output>;
}

function renderBell(todoCount: number | null) {
  return render(
    <MemoryRouter initialEntries={["/home"]}>
      <Routes>
        <Route
          element={
            <>
              <NotificationBell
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
});
