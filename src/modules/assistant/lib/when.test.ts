/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

import "@/app/locales/i18n";

import { byDay, duration, recentName, shortTime } from "./when";

const at = (day: number, hour: number) => new Date(2026, 11, day, hour).getTime();

describe("times of the panel", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(at(26, 1));
  });
  afterEach(() => vi.useRealTimers());

  it("goes by the calendar, not by hours passed", () => {
    const days = byDay([at(26, 0), at(25, 23), at(25, 1), at(20, 9)], (time) => time);

    expect(days.map(({ day, entries }) => [day, entries.length])).toEqual([
      ["今天", 1],
      ["昨天", 2],
      ["12月20日", 1],
    ]);
    expect(recentName(at(20, 9))).toBe("更早");
  });

  it("shows the time today and the date otherwise", () => {
    expect(shortTime(at(26, 0))).toMatch(/00:00/);
    expect(shortTime(at(25, 23))).not.toMatch(/23/);
  });

  it("says how long something took", () => {
    expect(duration(640)).toBe("0.6 秒");
    expect(duration(12_400)).toBe("12 秒");
    expect(duration(273_000)).toBe("4 分 33 秒");
    expect(duration(59_700)).toBe("1 分 0 秒");
    expect(duration(119_600)).toBe("2 分 0 秒");
  });
});
