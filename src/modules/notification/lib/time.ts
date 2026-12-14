/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

const minute = 60 * 1000;
const hour = 60 * minute;
const day = 24 * hour;

/** How long ago a notification arrived, in the interface language: "3 minutes ago", "yesterday". */
export function timeAgo(iso: string, locale: string, now = Date.now()): string {
  const at = Date.parse(iso);
  if (Number.isNaN(at)) return "";
  const elapsed = Math.max(0, now - at);
  const format = new Intl.RelativeTimeFormat(locale, { numeric: "auto" });
  if (elapsed < minute) return format.format(0, "second");
  if (elapsed < hour) return format.format(-Math.floor(elapsed / minute), "minute");
  if (elapsed < day) return format.format(-Math.floor(elapsed / hour), "hour");
  if (elapsed < 7 * day) return format.format(-Math.floor(elapsed / day), "day");
  return new Intl.DateTimeFormat(locale, { dateStyle: "medium" }).format(at);
}

/**
 * Whole days left before a notification in the trash is deleted; 0 when less than a day is left,
 * including one already expired but not yet cleaned up.
 */
export function daysLeft(expireAt: string | null, now = Date.now()): number | null {
  if (!expireAt) return null;
  const at = Date.parse(expireAt);
  if (Number.isNaN(at)) return null;
  return Math.max(0, Math.floor((at - now) / day));
}
