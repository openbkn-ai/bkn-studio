/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";
import { Link } from "react-router-dom";

import { formatList } from "@/framework/i18n/format";
import { openView } from "@/modules/assistant/lib/panel-store";
import { taskState } from "@/modules/assistant/lib/task-state";
import { tasksStore, useTask } from "@/modules/assistant/lib/tasks-store";
import { scheduleState } from "@/modules/assistant/lib/schedule";
import { fullTime } from "@/modules/assistant/lib/when";
import type { AssistantResult, UndoCall } from "@/modules/assistant/types/assistant";
import { Action, Receipt } from "@/shared/assistant/kit";

import { UndoButton } from "../UndoButton";
import { TaskBoard } from "./TaskBoard";

const UNDO_MS = 24 * 60 * 60 * 1000;

type ResultTask = NonNullable<AssistantResult["tasks"]>[number];

function TaskReceipt({ task, undo }: { task: ResultTask; undo?: UndoCall }) {
  const { t } = useTranslation();
  const now = useTask(task.task_id) ?? task;
  if (task.required_edition) {
    return (
      <Receipt
        action={<Link to="/system/subscription">{t("globalAssistant.chat.upgradeLink")}</Link>}
        state="stopped"
        title={t("globalAssistant.chat.upgrade", {
          title: task.title,
          edition: t(`common.entitlement.editions.${task.required_edition}`),
        })}
      />
    );
  }
  return (
    <Receipt
      action={
        <>
          <Action onClick={() => openView("task", { kind: "task", id: task.task_id ?? "" })} small>
            {t("globalAssistant.view")}
          </Action>
          {undo ? <UndoButton call={undo} /> : null}
        </>
      }
      state={now.status ? taskState(now.status) : "running"}
      title={now.title}
    >
      {now.summary ??
        now.detail ??
        (now.status ? t(`globalAssistant.tasks.status.${now.status}`) : null)}
    </Receipt>
  );
}

/** What an answer saved, started or sent, and what of it can be taken back within a day. */
export function Results({
  asked,
  at,
  result,
}: {
  /** The steps with a card of their own, which holds their way back. */
  asked: Set<string>;
  at: number;
  result: AssistantResult;
}) {
  const { t } = useTranslation();
  const { tasks: known } = tasksStore.use();
  const undos = Date.now() - at < UNDO_MS ? (result.undo ?? []) : [];
  const used = new Set(undos.filter((call) => asked.has(call.tool_call_id)));
  /** The way back of the thing with this id, which the call names in its path. */
  const undoOf = (id: string | undefined) => {
    const call = undos.find((one) => !used.has(one) && id && one.path.includes(id));
    if (call) used.add(call);
    return call;
  };
  const undoButton = (id: string) => {
    const call = undoOf(id);
    return call ? <UndoButton call={call} /> : null;
  };

  const groups = new Map<string, ResultTask[]>();
  for (const task of result.tasks ?? []) {
    const key = task.group_id ?? task.task_id ?? task.title;
    groups.set(key, [...(groups.get(key) ?? []), task]);
  }

  const receipts = (
    <>
      {result.memories?.map(({ change, memory }) => (
        <Receipt
          action={
            change === "saved" && Date.now() - at < UNDO_MS ? (
              <UndoButton
                call={{
                  tool_call_id: "",
                  tool: "remember",
                  method: "DELETE",
                  path: `/memories/${memory.memory_id}`,
                }}
              />
            ) : (
              undoButton(memory.memory_id)
            )
          }
          key={memory.memory_id}
          title={t(`globalAssistant.chat.memory_${change}`)}
        >
          {memory.content}
        </Receipt>
      ))}
      {[...groups].map(([key, group]) => {
        const live = known.filter((task) => task.group_id === key);
        return group.length > 1 && live.length ? (
          <TaskBoard key={key} summarize tasks={live} />
        ) : (
          group.map((task) => (
            <TaskReceipt key={task.task_id ?? task.title} task={task} undo={undoOf(task.task_id)} />
          ))
        );
      })}
      {result.schedules?.map((schedule) => (
        <Receipt
          action={
            <>
              <Action
                onClick={() => openView("activity", { kind: "schedule", id: schedule.schedule_id })}
                small
              >
                {t("globalAssistant.view")}
              </Action>
              {undoButton(schedule.schedule_id)}
            </>
          }
          key={schedule.schedule_id}
          state={scheduleState(schedule.status)}
          title={schedule.title}
        >
          {schedule.next_runs.length
            ? t("globalAssistant.schedules.next", { time: fullTime(schedule.next_runs[0]) })
            : t(`globalAssistant.schedules.status.${schedule.status}`)}
        </Receipt>
      ))}
      {result.messages?.map((message) => (
        <Receipt
          key={message.message_id}
          title={t("globalAssistant.chat.sent", {
            names: formatList(message.recipients.map((person) => person.name)),
          })}
        >
          {message.body}
        </Receipt>
      ))}
    </>
  );
  return (
    <>
      {receipts}
      {undos
        .filter((call) => !used.has(call))
        .map((call) => (
          <Receipt
            action={<UndoButton call={call} />}
            key={call.tool_call_id}
            title={t(`globalAssistant.tools.${call.tool}`, { defaultValue: call.tool })}
          />
        ))}
    </>
  );
}
