/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { askInPanel } from "@/modules/assistant/lib/chat-store";
import { openView } from "@/modules/assistant/lib/panel-store";
import { isRunning } from "@/modules/assistant/lib/polling";
import { taskState } from "@/modules/assistant/lib/task-state";
import { duration } from "@/modules/assistant/lib/when";
import type { Task } from "@/modules/assistant/types/assistant";
import { Action, Board } from "@/shared/assistant/kit";

import styles from "../panel.module.css";
import { TaskUsage } from "./Usage";

/** Agents sent out together, with where each one is and a way to sum up what they found. */
export function TaskBoard({ tasks, summarize }: { tasks: Task[]; summarize?: boolean }) {
  const { t } = useTranslation();
  const left = tasks.filter(isRunning).length;
  return (
    <Board
      aside={<TaskUsage tasks={tasks} />}
      footer={
        left ? (
          t("globalAssistant.chat.boardHint")
        ) : summarize ? (
          <Action
            onClick={() => askInPanel({ text: t("globalAssistant.tasks.summarizeMessage") })}
            small
          >
            {t("globalAssistant.tasks.summarize")}
          </Action>
        ) : null
      }
      rows={tasks.map((task) => ({
        key: task.task_id,
        state: taskState(task.status),
        name: (
          <button
            className={styles.plain}
            onClick={() => openView("task", { kind: "task", id: task.task_id })}
            type="button"
          >
            {task.title}
          </button>
        ),
        text: task.summary ?? task.detail,
        aside: (
          <>
            {task.finished_at ? duration(task.finished_at - task.created_at) : null}{" "}
            <TaskUsage tasks={[task]} />
          </>
        ),
      }))}
      title={
        left
          ? t("globalAssistant.chat.boardLeft", { count: left })
          : t("globalAssistant.chat.boardDone", { count: tasks.length })
      }
    />
  );
}
