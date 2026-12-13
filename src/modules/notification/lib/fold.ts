/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { AppNotification } from "@/modules/notification/types/notification";

/** Adjacent read notifications of one kind fold into a group from this many on. */
export const foldThreshold = 3;

export type NotificationRow =
  | { type: "single"; notification: AppNotification }
  | { type: "group"; key: string; kind: string; notifications: AppNotification[] };

const isRead = (notification: AppNotification) => notification.read_at !== null;

/**
 * Folds runs of adjacent read notifications of the same kind among those loaded. An unread
 * notification always stands on its own row and ends a run, so a new reminder and its buttons are
 * never hidden inside a group. A group is keyed by its newest notification.
 */
export function foldNotifications(notifications: AppNotification[]): NotificationRow[] {
  const rows: NotificationRow[] = [];
  let start = 0;
  while (start < notifications.length) {
    if (!isRead(notifications[start])) {
      rows.push({ type: "single", notification: notifications[start] });
      start += 1;
      continue;
    }
    let end = start + 1;
    while (
      end < notifications.length &&
      isRead(notifications[end]) &&
      notifications[end].kind === notifications[start].kind
    ) {
      end += 1;
    }
    const run = notifications.slice(start, end);
    if (run.length >= foldThreshold) {
      rows.push({
        type: "group",
        key: `group-${run[0].id}`,
        kind: run[0].kind,
        notifications: run,
      });
    } else {
      for (const notification of run) rows.push({ type: "single", notification });
    }
    start = end;
  }
  return rows;
}
