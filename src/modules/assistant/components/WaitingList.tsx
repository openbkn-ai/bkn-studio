/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { showThread } from "@/modules/assistant/lib/chat-store";
import { openView } from "@/modules/assistant/lib/panel-store";
import { useReason } from "@/modules/assistant/lib/task-state";
import { useWaiting } from "@/modules/assistant/lib/tasks-store";
import type { Approval } from "@/modules/assistant/types/assistant";
import { StateIcon } from "@/shared/assistant/kit";

import styles from "./panel.module.css";

const openTask = (id: string) => openView("task", { kind: "task", id });

function openCard(card: Approval) {
  if (card.task_id) {
    openTask(card.task_id);
    return;
  }
  void showThread(card.thread_id);
}

/** What waits for the user, each a click away from where it is dealt with. */
export function WaitingList() {
  const { t } = useTranslation();
  const { approvals, tasks } = useWaiting();
  const reason = useReason();
  const row = (key: string, title: string, text: string | null | undefined, open: () => void) => (
    <button className={styles.row} key={key} onClick={open} type="button">
      <StateIcon state="asks" />
      <b>{title}</b>
      <span className={styles.aside}>{t("globalAssistant.look")}</span>
      {text ? <p>{text}</p> : null}
    </button>
  );
  if (!approvals.length && !tasks.length) return null;
  return (
    <section className={styles.section}>
      <h3>{t("globalAssistant.activity.waiting")}</h3>
      <div className={styles.waiting}>
        {approvals.map((card) => {
          const [first] = card.items;
          return row(
            card.approval_id,
            card.items.length > 1
              ? t("globalAssistant.activity.several", {
                  title: first.title,
                  count: card.items.length,
                })
              : t("globalAssistant.activity.asks", { title: first.title }),
            [first.target, first.impact[0]].filter(Boolean).join(" · "),
            () => openCard(card),
          );
        })}
        {tasks.map((task) =>
          row(task.task_id, task.title, reason(task), () => openTask(task.task_id)),
        )}
      </div>
    </section>
  );
}
