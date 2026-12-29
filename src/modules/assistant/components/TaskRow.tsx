/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { openView } from "@/modules/assistant/lib/panel-store";
import { taskState } from "@/modules/assistant/lib/task-state";
import { shortTime } from "@/modules/assistant/lib/when";
import type { Task } from "@/modules/assistant/types/assistant";
import { StateIcon } from "@/shared/assistant/kit";

import styles from "./panel.module.css";

/** One background task in a list: what it is, how far it is, and when. */
export function TaskRow({ task }: { task: Task }) {
  const { t } = useTranslation();
  // The mark already says that a task is done.
  const about = [
    task.summary ??
      task.detail ??
      (task.status === "succeeded" ? "" : t(`globalAssistant.tasks.status.${task.status}`)),
    task.stale ? t("globalAssistant.tasks.stale") : "",
  ].filter(Boolean);
  return (
    <button
      className={styles.row}
      onClick={() => openView("task", { kind: "task", id: task.task_id })}
      type="button"
    >
      <StateIcon state={taskState(task.status)} />
      <b>{task.title}</b>
      <span className={styles.aside}>{shortTime(task.finished_at ?? task.created_at)}</span>
      {about.length ? <p>{about.join(" · ")}</p> : null}
    </button>
  );
}
