/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  AppNotification,
  NotificationChannel,
  NotificationChannelMode,
  NotificationFilter,
  NotificationPage,
  NotificationSearch,
  NotificationSummary,
} from "@/modules/notification/types/notification";

/*
  An in-memory bkn-notify for mock mode, following the service's state rules: closing marks
  seen and read, a closed notification cannot go back to unread, and the trash is left out of
  the other views and of the counts.
*/

const minute = 60 * 1000;

function at(minutesAgo: number) {
  return new Date(Date.now() - minutesAgo * minute).toISOString();
}

function inDays(days: number) {
  return new Date(Date.now() + days * 24 * 60 * minute).toISOString();
}

function seed(): AppNotification[] {
  const base = {
    seen_at: null,
    read_at: null,
    closed_at: null,
    deleted_at: null,
    expire_at: inDays(90),
    todo_reminder: false,
    repeat_count: 1,
    link: null,
  };
  const build = (id: number, name: string, minutesAgo: number): AppNotification => ({
    ...base,
    id: String(id),
    source: "vega-backend",
    kind: "vega-backend.build_task.failed",
    params: { resource_name: name, catalog_name: "erp" },
    fallback_title: `索引构建任务失败：${name}`,
    link: `/task-management?tab=index-build&task_id=mock-${id}`,
    actions: [
      {
        id: "view_failure",
        fallback_label: "查看失败原因",
        link: `/task-management?tab=index-build&task_id=mock-${id}`,
      },
    ],
    created_at: at(minutesAgo),
  });
  return [
    {
      ...base,
      id: "9",
      source: "bkn-safe",
      kind: "bkn-safe.permission_request.created",
      params: {
        requester_name: "张三",
        resource_name: "供应链网络",
        resource_type: "knowledge_network",
      },
      fallback_title: "张三 申请 供应链网络 的权限",
      link: "/account/permission-requests?tab=todo&order_type=permission&request_id=mock-1",
      actions: [
        {
          id: "review",
          fallback_label: "去审批",
          link: "/account/permission-requests?tab=todo&order_type=permission&request_id=mock-1",
        },
      ],
      todo_reminder: true,
      created_at: at(3),
    },
    { ...build(8, "erp.purchase_order", 20), repeat_count: 3 },
    build(7, "erp.sales_order", 21),
    build(6, "erp.inventory", 22),
    {
      ...base,
      id: "5",
      source: "bkn-safe",
      kind: "bkn-safe.permission_request.granted",
      params: { resource_name: "制造网络", resource_type: "knowledge_network" },
      fallback_title: "权限申请已通过：制造网络",
      link: "/account/permission-requests?tab=mine&order_type=permission&request_id=mock-2",
      actions: [
        {
          id: "view_request",
          fallback_label: "查看申请",
          link: "/account/permission-requests?tab=mine&order_type=permission&request_id=mock-2",
        },
      ],
      created_at: at(60 * 5),
      seen_at: at(60 * 4),
      read_at: at(60 * 4),
    },
    {
      ...base,
      id: "4",
      source: "bkn-safe",
      kind: "bkn-safe.permission_request.created",
      params: {
        requester_name: "李四",
        resource_name: "财务网络",
        resource_type: "knowledge_network",
      },
      fallback_title: "李四 申请 财务网络 的权限",
      link: "/account/permission-requests?tab=todo&order_type=permission&request_id=mock-3",
      actions: [
        {
          id: "review",
          fallback_label: "去审批",
          link: "/account/permission-requests?tab=todo&order_type=permission&request_id=mock-3",
        },
      ],
      todo_reminder: true,
      created_at: at(60 * 26),
      seen_at: at(60 * 25),
      read_at: at(60 * 25),
      closed_at: at(60 * 25),
    },
    {
      ...base,
      id: "3",
      source: "vega-backend",
      kind: "vega-backend.discover_task.completed",
      params: { catalog_name: "erp" },
      fallback_title: "数据发现任务完成：erp",
      link: "/task-management?tab=discover&task_id=mock-4",
      actions: [
        {
          id: "view_task",
          fallback_label: "查看任务",
          link: "/task-management?tab=discover&task_id=mock-4",
        },
      ],
      created_at: at(60 * 50),
      seen_at: at(60 * 49),
      deleted_at: at(60 * 48),
      expire_at: inDays(28),
    },
  ];
}

let store = seed();

function now() {
  return new Date().toISOString();
}

function visible(filter: NotificationFilter, item: AppNotification) {
  if (filter === "trash") return item.deleted_at !== null;
  if (item.deleted_at !== null) return false;
  return filter === "all" || item.read_at === null;
}

function byIdDesc(a: AppNotification, b: AppNotification) {
  return Number(b.id) - Number(a.id);
}

function cap(count: number) {
  return Math.min(count, 100);
}

function apply(action: string, item: AppNotification) {
  const stamp = now();
  switch (action) {
    case "read":
      if (item.deleted_at || item.read_at) return false;
      item.read_at = stamp;
      item.seen_at ??= stamp;
      return true;
    case "unread":
      if (item.deleted_at || item.closed_at || !item.read_at) return false;
      item.read_at = null;
      return true;
    case "delete":
      if (item.deleted_at) return false;
      item.deleted_at = stamp;
      item.seen_at ??= stamp;
      item.expire_at = new Date(Date.now() + 30 * 24 * 60 * minute).toISOString();
      return true;
    case "restore":
      if (!item.deleted_at) return false;
      item.deleted_at = null;
      return true;
    default:
      return false;
  }
}

/** The service's search: the keyword ignores case and is looked for in param values and the fallback title. */
function found({ keyword, source }: NotificationSearch, item: AppNotification) {
  if (source && item.source !== source) return false;
  const wanted = keyword?.trim().toLowerCase();
  if (!wanted) return true;
  return [item.fallback_title, ...Object.values(item.params ?? {})].some((text) =>
    text.toLowerCase().includes(wanted),
  );
}

const seedChannels = (): NotificationChannel[] => [
  { channel: "email", mode: "off", available: true, reason: null },
  { channel: "feishu", mode: "off", available: false, reason: "not_configured" },
];
let channels = seedChannels();

export const mockNotificationApi = {
  channels() {
    return Promise.resolve(channels);
  },
  setChannel(channel: NotificationChannel["channel"], mode: NotificationChannelMode) {
    channels = channels.map((entry) => (entry.channel === channel ? { ...entry, mode } : entry));
    return Promise.resolve(channels);
  },
  summary(): Promise<NotificationSummary> {
    const live = store.filter((item) => item.deleted_at === null);
    return Promise.resolve({
      unseen_count: cap(live.filter((item) => !item.seen_at && !item.todo_reminder).length),
      unread_count: cap(live.filter((item) => !item.read_at).length),
      unread_non_todo_count: cap(
        live.filter((item) => !item.read_at && !item.todo_reminder).length,
      ),
    });
  },
  list(
    filter: NotificationFilter,
    cursor: string | null,
    limit: number,
    search: NotificationSearch = {},
  ): Promise<NotificationPage> {
    const matching = store
      .filter((item) => visible(filter, item) && found(search, item))
      .sort(byIdDesc);
    const start = cursor ? Number(cursor) : 0;
    const entries = matching.slice(start, start + limit).map((item) => ({ ...item }));
    const next = start + limit < matching.length ? String(start + limit) : null;
    return Promise.resolve({ entries, total: matching.length, next_cursor: next });
  },
  seen(untilId: string) {
    let updated = 0;
    for (const item of store) {
      if (!item.deleted_at && !item.seen_at && Number(item.id) <= Number(untilId)) {
        item.seen_at = now();
        updated += 1;
      }
    }
    return Promise.resolve(updated);
  },
  readAll(untilId: string) {
    let updated = 0;
    for (const item of store) {
      if (Number(item.id) <= Number(untilId) && apply("read", item)) updated += 1;
    }
    return Promise.resolve(updated);
  },
  update(action: "read" | "unread" | "delete" | "restore" | "purge", ids: string[]) {
    const wanted = new Set(ids);
    if (action === "purge") {
      const before = store.length;
      store = store.filter((item) => !(wanted.has(item.id) && item.deleted_at));
      return Promise.resolve(before - store.length);
    }
    let updated = 0;
    for (const item of store) {
      if (wanted.has(item.id) && apply(action, item)) updated += 1;
    }
    return Promise.resolve(updated);
  },
  emptyTrash() {
    const before = store.length;
    store = store.filter((item) => !item.deleted_at);
    return Promise.resolve(before - store.length);
  },
};

/** Tests only. */
export function resetMockNotificationsForTesting() {
  store = seed();
  channels = seedChannels();
}
