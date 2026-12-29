/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import { readCron, writeCron } from "./cron";

describe("cron", () => {
  it("reads the schedules people ask for and writes them as they were", () => {
    expect(readCron("5 9 * * *")).toEqual({ every: "day", days: [], at: "09:05" });
    expect(readCron("0 18 1 * *")).toEqual({ every: "month", days: [1], at: "18:00" });
    expect(readCron("0 9 * * 1-3,5")).toEqual({ every: "week", days: [1, 2, 3, 5], at: "09:00" });
    // Both 0 and 7 are Sunday.
    expect(readCron("0 9 * * 5-7")?.days).toEqual([5, 6, 0]);
    for (const cron of ["5 9 * * *", "0 18 1 * *", "0 9 * * 1,3"]) {
      expect(writeCron(readCron(cron)!)).toBe(cron);
    }
  });

  it("leaves every other cron alone", () => {
    for (const cron of ["*/5 * * * *", "0 9 1 * 1", "0 9 * 2 *", "0 9,18 * * *"]) {
      expect(readCron(cron)).toBeNull();
    }
  });
});
