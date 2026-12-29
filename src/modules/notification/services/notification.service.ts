/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { AxiosResponse } from "axios";

import { isRequestNotFound } from "@/framework/request/error-message";
import { http } from "@/framework/request/http";
import type {
  NotificationChannel,
  NotificationChannelMode,
  NotificationFilter,
  NotificationPage,
  NotificationSearch,
  NotificationSummary,
} from "@/modules/notification/types/notification";

import { mockNotificationApi } from "./notification.mock";

const useMock = import.meta.env.VITE_USE_MOCK !== "false";
const base = "/notify/v1/me/notifications";
const channelsPath = "/notify/v1/settings/channels";

/** The most ids bkn-notify takes in one call. */
export const notificationIdBatch = 100;

/**
 * bkn-notify answered 404 or something other than JSON: it is not deployed, or the gateway does
 * not route to it. Studio stops asking for the rest of the page session.
 */
export class NotificationsUnavailableError extends Error {
  constructor() {
    super("bkn-notify is not available");
    this.name = "NotificationsUnavailableError";
  }
}

let unavailable = false;

export function notificationsUnavailable() {
  return unavailable;
}

/** Tests only. */
export function resetNotificationAvailabilityForTesting() {
  unavailable = false;
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

async function call<T>(
  send: () => Promise<AxiosResponse<unknown>>,
  valid: (data: Record<string, unknown>) => boolean,
): Promise<T> {
  if (unavailable) throw new NotificationsUnavailableError();
  let data: unknown;
  try {
    data = (await send()).data;
  } catch (error) {
    if (isRequestNotFound(error)) {
      unavailable = true;
      throw new NotificationsUnavailableError();
    }
    throw error;
  }
  // A gateway without the route may answer with Studio's own HTML page.
  if (!isObject(data) || !valid(data)) {
    unavailable = true;
    throw new NotificationsUnavailableError();
  }
  return data as T;
}

const quiet = { skipErrorToast: true };

function post(action: string, body: Record<string, unknown>) {
  return call<{ updated: number }>(
    () => http.post(`${base}/${action}`, body, quiet),
    (data) => typeof data.updated === "number",
  ).then((data) => data.updated);
}

/** Sends ids in batches the service accepts and adds up what it changed. */
async function postIds(action: string, ids: string[]) {
  let updated = 0;
  for (let start = 0; start < ids.length; start += notificationIdBatch) {
    updated += await post(action, { ids: ids.slice(start, start + notificationIdBatch) });
  }
  return updated;
}

export function getNotificationSummary(): Promise<NotificationSummary> {
  if (useMock) return mockNotificationApi.summary();
  return call<NotificationSummary>(
    () => http.get(`${base}/summary`, quiet),
    (data) => typeof data.unseen_count === "number" && typeof data.unread_count === "number",
  );
}

export function listNotifications(
  filter: NotificationFilter,
  cursor?: string | null,
  limit = 50,
  search: NotificationSearch = {},
): Promise<NotificationPage> {
  const keyword = search.keyword?.trim() ?? "";
  const source = search.source ?? "";
  if (useMock) return mockNotificationApi.list(filter, cursor ?? null, limit, { keyword, source });
  return call<NotificationPage>(
    () =>
      http.get(base, {
        ...quiet,
        params: {
          filter,
          limit,
          ...(cursor ? { cursor } : {}),
          ...(keyword ? { q: keyword } : {}),
          ...(source ? { source } : {}),
        },
      }),
    (data) => Array.isArray(data.entries),
  );
}

/** Marks every unseen notification up to untilId as seen. */
export function markNotificationsSeen(untilId: string) {
  if (useMock) return mockNotificationApi.seen(untilId);
  return post("seen", { until_id: untilId });
}

export function markNotificationsRead(ids: string[]) {
  if (useMock) return mockNotificationApi.update("read", ids);
  return postIds("read", ids);
}

/** Marks every unread notification up to untilId as read. */
export function markAllNotificationsRead(untilId: string) {
  if (useMock) return mockNotificationApi.readAll(untilId);
  return post("read", { all: true, until_id: untilId });
}

export function markNotificationsUnread(ids: string[]) {
  if (useMock) return mockNotificationApi.update("unread", ids);
  return postIds("unread", ids);
}

export function deleteNotifications(ids: string[]) {
  if (useMock) return mockNotificationApi.update("delete", ids);
  return postIds("delete", ids);
}

export function restoreNotifications(ids: string[]) {
  if (useMock) return mockNotificationApi.update("restore", ids);
  return postIds("restore", ids);
}

export function purgeNotifications(ids: string[]) {
  if (useMock) return mockNotificationApi.update("purge", ids);
  return postIds("purge", ids);
}

export function emptyNotificationTrash() {
  if (useMock) return mockNotificationApi.emptyTrash();
  return post("purge", { all: true });
}

/*
  The channel settings stay outside call(): a bkn-notify without them must not be taken as
  missing altogether.
*/
function channelEntries({ data }: AxiosResponse<{ entries?: NotificationChannel[] }>) {
  if (!Array.isArray(data?.entries)) throw new Error("Unexpected channel settings response");
  return data.entries;
}

export function getNotificationChannels(): Promise<NotificationChannel[]> {
  if (useMock) return mockNotificationApi.channels();
  return http.get(channelsPath, quiet).then(channelEntries);
}

export function setNotificationChannel(
  channel: NotificationChannel["channel"],
  mode: NotificationChannelMode,
): Promise<NotificationChannel[]> {
  if (useMock) return mockNotificationApi.setChannel(channel, mode);
  return http.put(channelsPath, { channel, mode }, quiet).then(channelEntries);
}
