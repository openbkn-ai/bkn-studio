/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { AxiosError, AxiosHeaders } from "axios";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

type Reply = (method: string, url: string) => Promise<unknown>;

const httpState = vi.hoisted(() => {
  const reply: Reply = () => Promise.resolve({ data: { unseen_count: 1, unread_count: 2 } });
  return {
    calls: [] as { method: string; url: string; body?: unknown; params?: unknown }[],
    reply,
  };
});

vi.mock("@/framework/request/http", () => ({
  http: {
    get: (url: string, config?: { params?: unknown }) => {
      httpState.calls.push({ method: "GET", url, params: config?.params });
      return httpState.reply("GET", url);
    },
    post: (url: string, body: unknown) => {
      httpState.calls.push({ method: "POST", url, body });
      return httpState.reply("POST", url);
    },
  },
}));

function notFound() {
  return new AxiosError("Not Found", "ERR_BAD_REQUEST", undefined, undefined, {
    config: { headers: new AxiosHeaders() },
    data: "",
    headers: {},
    status: 404,
    statusText: "Not Found",
  });
}

async function service() {
  vi.stubEnv("VITE_USE_MOCK", "false");
  vi.resetModules();
  return import("./services/notification.service");
}

describe("notification service", () => {
  beforeEach(() => {
    httpState.calls = [];
    httpState.reply = () => Promise.resolve({ data: { unseen_count: 1, unread_count: 2 } });
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("sends a search only when there is one", async () => {
    const { listNotifications } = await service();
    httpState.reply = () => Promise.resolve({ data: { entries: [], next_cursor: null, total: 0 } });
    await listNotifications("all", null, 20, { keyword: "  订单 ", source: "vega-backend" });
    await listNotifications("trash", "c1", 20, { keyword: "   " });
    expect(httpState.calls.map((call) => call.params)).toEqual([
      { filter: "all", limit: 20, q: "订单", source: "vega-backend" },
      { cursor: "c1", filter: "trash", limit: 20 },
    ]);
  });

  it("reads the counts", async () => {
    const { getNotificationSummary } = await service();
    await expect(getNotificationSummary()).resolves.toEqual({ unseen_count: 1, unread_count: 2 });
    expect(httpState.calls).toEqual([
      { method: "GET", url: "/notify/v1/me/notifications/summary" },
    ]);
  });

  it("stops asking for the page session once bkn-notify answers 404", async () => {
    const svc = await service();
    httpState.reply = () => Promise.reject(notFound());
    await expect(svc.getNotificationSummary()).rejects.toBeInstanceOf(
      svc.NotificationsUnavailableError,
    );
    expect(svc.notificationsUnavailable()).toBe(true);
    await expect(svc.listNotifications("all")).rejects.toBeInstanceOf(
      svc.NotificationsUnavailableError,
    );
    expect(httpState.calls).toHaveLength(1);
  });

  it("treats a page that is not JSON as bkn-notify missing", async () => {
    const svc = await service();
    httpState.reply = () => Promise.resolve({ data: "<!doctype html><html></html>" });
    await expect(svc.getNotificationSummary()).rejects.toBeInstanceOf(
      svc.NotificationsUnavailableError,
    );
    expect(svc.notificationsUnavailable()).toBe(true);
  });

  it("keeps asking after a network error", async () => {
    const svc = await service();
    httpState.reply = () => Promise.reject(new AxiosError("Network Error", "ERR_NETWORK"));
    await expect(svc.getNotificationSummary()).rejects.not.toBeInstanceOf(
      svc.NotificationsUnavailableError,
    );
    expect(svc.notificationsUnavailable()).toBe(false);
  });

  it("sends ids in batches of 100 and adds up what changed", async () => {
    const svc = await service();
    httpState.reply = (_method, url) =>
      Promise.resolve({ data: { updated: url.endsWith("/delete") ? 7 : 0 } });
    const ids = Array.from({ length: 250 }, (_, index) => String(index + 1));
    await expect(svc.deleteNotifications(ids)).resolves.toBe(21);
    const sizes = httpState.calls.map((call) => (call.body as { ids: string[] }).ids.length);
    expect(sizes).toEqual([100, 100, 50]);
  });

  it("marks everything up to the newest listed one as read or seen", async () => {
    const svc = await service();
    httpState.reply = () => Promise.resolve({ data: { updated: 3 } });
    await svc.markAllNotificationsRead("42");
    await svc.markNotificationsSeen("42");
    await svc.emptyNotificationTrash();
    expect(httpState.calls.map((call) => [call.url, call.body])).toEqual([
      ["/notify/v1/me/notifications/read", { all: true, until_id: "42" }],
      ["/notify/v1/me/notifications/seen", { until_id: "42" }],
      ["/notify/v1/me/notifications/purge", { all: true }],
    ]);
  });
});
