/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import type { Task } from "@/modules/assistant/types/assistant";
import type { StepState } from "@/shared/assistant/kit";

const STATES: Record<Task["status"], StepState> = {
  queued: "waiting",
  starting: "running",
  running: "running",
  unknown: "running",
  needs_attention: "asks",
  succeeded: "done",
  failed: "failed",
  cancelled: "stopped",
};

export const taskState = (status: Task["status"]) => STATES[status];

/** Why a task waits, in the server's words when it has some. */
export function useReason() {
  const { t } = useTranslation();
  return (task: Task) =>
    task.detail ??
    (task.reason
      ? t(`globalAssistant.tasks.reasons.${task.reason}`, { defaultValue: task.reason })
      : null);
}
