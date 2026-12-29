/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { describe, expect, it } from "vitest";

import type { Schedule } from "@/modules/assistant/types/assistant";

import { inZone, scheduleState } from "./schedule";

const here = Intl.DateTimeFormat().resolvedOptions().timeZone;
const far = here === "Pacific/Kiritimati" ? "Pacific/Pago_Pago" : "Pacific/Kiritimati";

const schedule = (more: Partial<Schedule>) =>
  ({
    next_runs: [Date.UTC(2026, 11, 29, 1)],
    recurrence: "Every day at 09:00",
    timezone: here,
    trigger: "time",
    ...more,
  }) as Schedule;

describe("a schedule in the panel", () => {
  it("names the time zone only when the browser is in another one", () => {
    expect(inZone(schedule({}))).toBe("Every day at 09:00");
    expect(inZone(schedule({ timezone: far }))).toBe(`Every day at 09:00 (${far})`);
    expect(inZone(schedule({ timezone: far, trigger: "event" }))).toBe("Every day at 09:00");
    expect(inZone(schedule({ timezone: far, next_runs: [] }))).toBe("Every day at 09:00");
  });

  it("shows one that ran for the last time as done", () => {
    expect((["active", "finished", "paused", "expired"] as const).map(scheduleState)).toEqual([
      "scheduled",
      "done",
      "stopped",
      "stopped",
    ]);
  });
});
