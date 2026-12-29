/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Popconfirm } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { askInPanel, showThread } from "@/modules/assistant/lib/chat-store";
import { isPlatformPath } from "@/modules/assistant/lib/platform-path";
import { loadTasks, useTask } from "@/modules/assistant/lib/tasks-store";
import { taskState, useReason } from "@/modules/assistant/lib/task-state";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { duration, fullTime } from "@/modules/assistant/lib/when";
import { actOnTask, getTask, getTaskOutput } from "@/modules/assistant/services/assistant.service";
import type { Task, TaskAction, TaskFacts } from "@/modules/assistant/types/assistant";
import { Action, Note, StateIcon } from "@/shared/assistant/kit";

import { Outcomes } from "../ApprovalCard";
import { BackgroundApproval } from "../BackgroundApproval";
import { AnswerText } from "../chat/AnswerText";
import { Feedback } from "../chat/Feedback";
import { TaskUsage } from "../chat/Usage";
import styles from "../panel.module.css";
import { ReadError } from "../ReadError";
import { Changes } from "./Changes";

/** What the server does with a task when asked; the other actions only show something. */
const CALLS = ["continue", "rerun", "undo", "cancel"] as const;
type Call = (typeof CALLS)[number];

const isCall = (action: TaskAction): action is Call => CALLS.some((call) => call === action);

/** The whole answer of an agent that was sent out. */
function Output({ taskId, version }: { taskId: string; version: number }) {
  const { data, error, reload } = useLoaded(() => getTaskOutput(taskId), `${taskId}:${version}`);
  if (!data) return error ? <ReadError error={error} onRetry={reload} /> : null;
  return (
    <>
      <AnswerText citations={data.citations} text={data.answer ?? data.summary ?? ""} />
      <div className={styles.actions}>
        {/* The server knows an agent's answer by its task. */}
        <Feedback given={data.feedback} runId={taskId} />
      </div>
    </>
  );
}

/** What a run did step by step, and a way to have another Agent look at it. */
function Deeds({ facts, task }: { facts: TaskFacts; task: Task }) {
  const { t } = useTranslation();
  const { changes, items, needs_attention: attention } = facts;
  const did =
    changes.length > 0 ||
    items.some((item) => item.state === "done" && item.decision?.type !== "reject");
  return (
    <>
      {attention ? <Note>{t("globalAssistant.tasks.attention")}</Note> : null}
      <Outcomes items={items} />
      {changes.length ? (
        <section className={styles.section}>
          <h3>{t("globalAssistant.tasks.changes")}</h3>
          <ul className={styles.changes}>
            {changes.map((change) => (
              <li key={change}>{change}</li>
            ))}
          </ul>
        </section>
      ) : null}
      {did && task.finished_at ? (
        <div className={styles.actions}>
          <Action
            onClick={() =>
              askInPanel({ text: t("globalAssistant.tasks.verifyMessage", { title: task.title }) })
            }
            small
          >
            {t("globalAssistant.chat.verify")}
          </Action>
        </div>
      ) : null}
    </>
  );
}

function Content({
  facts,
  onChanged,
  task,
}: {
  facts?: TaskFacts;
  onChanged: () => Promise<void>;
  task: Task;
}) {
  const { t } = useTranslation();
  const navigate = useNavigate();
  const reason = useReason();
  const [busy, setBusy] = useState<Call>();
  const has = (action: TaskAction) => task.actions.includes(action);

  const call = async (action: Call) => {
    setBusy(action);
    // What the server refuses is shown by the request layer.
    await actOnTask(task.task_id, action).catch(() => undefined);
    await onChanged();
    setBusy(undefined);
  };
  const button = (action: Call) => (
    <Action
      danger={action === "cancel"}
      key={action}
      loading={busy === action}
      onClick={action === "cancel" ? undefined : () => void call(action)}
      small
    >
      {t(`globalAssistant.tasks.actions.${action}`)}
    </Action>
  );

  return (
    <>
      <p className={styles.state}>
        <StateIcon state={taskState(task.status)} />
        <span>
          {[
            t(`globalAssistant.tasks.status.${task.status}`),
            fullTime(task.finished_at ?? task.created_at),
            task.finished_at
              ? t("globalAssistant.tasks.took", {
                  time: duration(task.finished_at - task.created_at),
                })
              : null,
            task.stale ? t("globalAssistant.tasks.stale") : null,
          ]
            .filter(Boolean)
            .join(" · ")}
        </span>
        <TaskUsage tasks={[task]} />
      </p>
      {reason(task) ? <p>{reason(task)}</p> : null}
      {task.approval_id && has("decide") ? (
        <BackgroundApproval approvalId={task.approval_id} version={task.updated_at} />
      ) : null}
      {has("view_output") ? (
        <Output taskId={task.task_id} version={task.updated_at} />
      ) : task.summary ? (
        <p className={styles.written}>{task.summary}</p>
      ) : null}
      {facts ? <Deeds facts={facts} task={task} /> : null}
      {has("view_result") ? <Changes onChanged={onChanged} task={task} /> : null}
      <div className={styles.actions}>
        {task.actions.filter(isCall).map((action) =>
          action === "cancel" ? (
            <Popconfirm
              key={action}
              onConfirm={() => void call(action)}
              title={t("globalAssistant.tasks.cancelConfirm")}
            >
              <span>{button(action)}</span>
            </Popconfirm>
          ) : (
            button(action)
          ),
        )}
        {has("open") && isPlatformPath(task.link) ? (
          <Action onClick={() => void navigate(task.link ?? "")} small>
            {t("globalAssistant.tasks.actions.open")}
          </Action>
        ) : null}
        {task.thread_id ? (
          <Action onClick={() => void showThread(task.thread_id ?? "")} small>
            {t("globalAssistant.tasks.toThread")}
          </Action>
        ) : null}
      </div>
    </>
  );
}

/** One background task: what became of it, what it found or asks, and what can be done with it. */
export function TaskDetail({ taskId }: { taskId: string }) {
  const listed = useTask(taskId);
  // The list leaves the steps out, and a notification may point at a task older than it.
  const { data, error, reload } = useLoaded(
    () => getTask(taskId),
    `${taskId}:${listed?.updated_at}`,
  );
  const task = listed ?? data;
  if (!task) return error ? <ReadError error={error} onRetry={reload} /> : null;
  return (
    <Content
      facts={data}
      key={taskId}
      onChanged={async () => {
        await loadTasks();
        await reload();
      }}
      task={task}
    />
  );
}
