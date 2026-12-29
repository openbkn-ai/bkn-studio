/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { chatStore, dropQueued, goOn, waitsForUser } from "@/modules/assistant/lib/chat-store";
import { useAssistantAgents } from "@/shared/assistant";
import { Action, Icon } from "@/shared/assistant/kit";

import styles from "./chat.module.css";

/** What the user wrote while an answer was on its way. */
export function Queue() {
  const { t } = useTranslation();
  const { held, queue, running } = chatStore.use();
  const adds = useAssistantAgents().find((agent) => agent.addToRun)?.addToRun;
  if (!queue.length) return null;
  const rests = !running && (held || waitsForUser());
  return (
    <section aria-label={t("globalAssistant.queue.title")} className={styles.queue}>
      <header>
        <span>
          {t(`globalAssistant.queue.${running || !rests ? "title" : held ? "held" : "waits"}`)}
        </span>
        {rests ? (
          <Action onClick={() => goOn(true)} small>
            {t("globalAssistant.queue.goOn")}
          </Action>
        ) : null}
      </header>
      <ol>
        {queue.map(({ key, sending, text }) => (
          <li key={key}>
            {sending.files?.length ? <Icon name="clip" size={14} /> : null}
            <span title={text}>{text}</span>
            {running && adds && !sending.files?.length ? (
              <button
                onClick={() => {
                  adds(text);
                  dropQueued(key);
                }}
                type="button"
              >
                {t("globalAssistant.queue.add")}
              </button>
            ) : null}
            <button
              aria-label={t("globalAssistant.delete")}
              onClick={() => dropQueued(key)}
              title={t("globalAssistant.delete")}
              type="button"
            >
              <Icon name="close" size={12} />
            </button>
          </li>
        ))}
      </ol>
    </section>
  );
}
