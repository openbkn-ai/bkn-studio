/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/** The three fixed views of the notification list. */
export type NotificationFilter = "all" | "unread" | "trash";

/** A follow-up the notification offers; it only navigates inside Studio. */
export type NotificationAction = {
  id: string;
  fallback_label: string;
  link: string;
};

/** One notification as bkn-notify serves it to its recipient. */
export type AppNotification = {
  id: string;
  source: string;
  kind: string;
  params: Record<string, string>;
  fallback_title: string;
  link: string | null;
  actions: NotificationAction[];
  todo_reminder: boolean;
  /**
   * How many times the same thing has happened while the notification stayed unread, this one
   * included; bkn-notify merges the repeats into the newest one. 1 for a single occurrence.
   * Missing from a bkn-notify that predates merging, which is read as a single occurrence.
   */
  repeat_count?: number;
  created_at: string;
  seen_at: string | null;
  read_at: string | null;
  closed_at: string | null;
  deleted_at: string | null;
  expire_at: string | null;
};

/** Narrows a list: a keyword over the names a notification carries, and one publishing service. */
export type NotificationSearch = {
  keyword?: string;
  source?: string;
};

export type NotificationPage = {
  entries: AppNotification[];
  total: number;
  next_cursor: string | null;
};

/** Each count stops at 100; Studio shows 99+ past 99. */
export type NotificationSummary = {
  /** Without todo reminders. */
  unseen_count: number;
  /** With todo reminders. */
  unread_count: number;
  /** Without todo reminders; missing from a bkn-notify that predates it, which counts as unseen. */
  unread_non_todo_count?: number;
};

export type NotificationChannelMode = "off" | "todo" | "all";

/** An external channel that repeats notifications outside the platform. */
export type NotificationChannel = {
  channel: "email" | "feishu";
  mode: NotificationChannelMode;
  available: boolean;
  reason: "not_configured" | "no_address" | "no_mapping" | "lookup_failed" | null;
};
