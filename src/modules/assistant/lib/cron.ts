/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

/** The schedules people ask for; every other cron stays as it is written. */
export type Repeat = {
  every: "day" | "week" | "month";
  /** Of the week, Sunday being 0, or of the month. */
  days: number[];
  /** HH:mm. */
  at: string;
};

const two = (value: string) => value.padStart(2, "0");

export function readCron(cron: string): Repeat | null {
  const found = /^(\d{1,2}) (\d{1,2}) (\*|\d{1,2}) \* (\*|[0-7](?:[-,][0-7])*)$/.exec(cron.trim());
  if (!found) return null;
  const [, minute, hour, day, weekdays] = found;
  const at = `${two(hour)}:${two(minute)}`;
  if (day !== "*") return weekdays === "*" ? { every: "month", days: [Number(day)], at } : null;
  if (weekdays === "*") return { every: "day", days: [], at };
  const days = weekdays.split(",").flatMap((part) => {
    const [first, last = first] = part.split("-").map(Number);
    return Array.from({ length: last - first + 1 }, (_, index) => (first + index) % 7);
  });
  return { every: "week", days: [...new Set(days)], at };
}

export function writeCron({ every, days, at }: Repeat) {
  const [hour, minute] = at.split(":").map(Number);
  const chosen = [...days].sort((a, b) => a - b).join(",");
  return `${minute} ${hour} ${every === "month" ? chosen : "*"} * ${every === "week" ? chosen : "*"}`;
}
