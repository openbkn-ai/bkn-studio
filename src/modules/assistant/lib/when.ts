/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import i18n from "@/app/locales/i18n";
import { formatDateTime } from "@/framework/i18n/format";

const DAY = 24 * 60 * 60 * 1000;
const TIME = { hour: "2-digit", minute: "2-digit" } as const;
const DATE = { month: "numeric", day: "numeric" } as const;

const dayOf = (at: number) => new Date(at).setHours(0, 0, 0, 0);
/** By the calendar; negative for what is to come. */
const daysAgo = (at: number) => Math.round((dayOf(Date.now()) - dayOf(at)) / DAY);

/** The time for today, the date for any other day. */
export const shortTime = (at: number) => formatDateTime(at, daysAgo(at) ? DATE : TIME);

/** The time, with the date unless it is today. */
export const fullTime = (at: number) =>
  formatDateTime(at, daysAgo(at) ? { ...DATE, ...TIME } : TIME);

function dayName(at: number) {
  const days = daysAgo(at);
  if (days === 0) return i18n.t("globalAssistant.when.today");
  if (days === 1) return i18n.t("globalAssistant.when.yesterday");
  return formatDateTime(at, { month: "long", day: "numeric" });
}

/** Entries of one day after another under the name of the day, in the order they come. */
export function byDay<T>(entries: T[], timeOf: (entry: T) => number, name = dayName) {
  const days: { day: string; entries: T[] }[] = [];
  for (const entry of entries) {
    const day = name(timeOf(entry));
    if (days.at(-1)?.day !== day) days.push({ day, entries: [] });
    days.at(-1)?.entries.push(entry);
  }
  return days;
}

/** Today, yesterday, or before, for lists where the day itself says little. */
export const recentName = (at: number) =>
  daysAgo(at) > 1 ? i18n.t("globalAssistant.when.earlier") : dayName(at);

/** How long something took: seconds up to a minute, minutes and seconds above. */
export function duration(ms: number) {
  // Rounded first: 119.6 seconds is two minutes, not one minute and sixty seconds.
  const seconds = ms < 10_000 ? Number((ms / 1000).toFixed(1)) : Math.round(ms / 1000);
  return seconds < 60
    ? i18n.t("globalAssistant.when.seconds", { count: seconds })
    : i18n.t("globalAssistant.when.minutes", {
        minutes: Math.floor(seconds / 60),
        seconds: seconds % 60,
      });
}
