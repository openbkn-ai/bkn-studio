/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { chatStore, loadFacts, newThread } from "@/modules/assistant/lib/chat-store";
import { tasksStore } from "@/modules/assistant/lib/tasks-store";
import { useFollow } from "@/modules/assistant/lib/use-follow";
import { deleteMemory } from "@/modules/assistant/services/assistant.service";
import { Action, Receipt } from "@/shared/assistant/kit";

import { BackgroundApproval } from "../BackgroundApproval";
import panel from "../panel.module.css";
import { Answer } from "./Answer";
import styles from "./chat.module.css";
import { Composer } from "./Composer";
import { Home } from "./Home";
import { Question } from "./Question";

/** Beyond this many turns a new conversation is the better place to go on. */
const LONG_THREAD = 50;

export function Chat() {
  const { t } = useTranslation();
  const { items, remembered, running, threadId, totals } = chatStore.use();
  const { tasks } = tasksStore.use();
  const { content, scroller, ...handlers } = useFollow(threadId, running);
  const things = items.flatMap((item) => item.result.things ?? []);
  const waiting = tasks.filter(
    (task) => threadId && task.thread_id === threadId && task.approval_id,
  );

  return (
    <>
      <div className={panel.scroll} ref={scroller} {...handlers}>
        <div aria-busy={running} aria-live="polite" className={panel.column} ref={content}>
          {items.length ? null : <Home />}
          {items.map((item, index) =>
            item.role === "user" ? (
              <Question files={item.files} key={item.key} text={item.content} />
            ) : (
              <Answer
                busy={running}
                item={item}
                key={item.key}
                last={index === items.length - 1}
                things={things}
              />
            ),
          )}
          {waiting.map((task) => (
            <div className={styles.answer} data-pin key={task.task_id}>
              <h3 className={panel.quiet}>{task.title}</h3>
              <BackgroundApproval
                approvalId={task.approval_id as string}
                version={task.updated_at}
              />
            </div>
          ))}
          {running
            ? null
            : remembered.map((memory) => (
                <Receipt
                  action={
                    <Action
                      onClick={() => void deleteMemory(memory.memory_id).then(() => loadFacts())}
                      small
                    >
                      {t("globalAssistant.memory.forget")}
                    </Action>
                  }
                  key={memory.memory_id}
                  title={t("globalAssistant.chat.memory_saved")}
                >
                  {memory.content}
                </Receipt>
              ))}
          {!running && totals && totals.turns > LONG_THREAD ? (
            <div className={styles.cut}>
              <span>{t("globalAssistant.chat.long")}</span>
              <Action onClick={newThread} small>
                {t("globalAssistant.chat.new")}
              </Action>
            </div>
          ) : null}
        </div>
      </div>
      <Composer />
    </>
  );
}
