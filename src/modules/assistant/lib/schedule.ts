/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { Schedule } from "@/modules/assistant/types/assistant";
import type { StepState } from "@/shared/assistant/kit";

/** One that ran for the last time is done; only one turned off before that is stopped. */
export const scheduleState = (status: Schedule["status"]): StepState =>
  status === "active" ? "scheduled" : status === "finished" ? "done" : "stopped";

/** When it runs, in words. The words are in the schedule's own time zone, all other times
 * in the browser's: named when the two differ. */
export function inZone({ next_runs, recurrence, timezone, trigger }: Schedule) {
  const [next] = next_runs;
  const hour = (timeZone?: string) =>
    new Date(next).toLocaleString("en-US", { dateStyle: "short", timeStyle: "short", timeZone });
  return trigger === "time" && recurrence && next && hour(timezone) !== hour()
    ? `${recurrence} (${timezone})`
    : recurrence;
}
