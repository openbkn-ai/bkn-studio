/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Popconfirm } from "antd";
import { useTranslation } from "react-i18next";

import { openPast } from "@/modules/assistant/lib/chat-store";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { shortTime } from "@/modules/assistant/lib/when";
import { useAssistantAgents, type AssistantAgent } from "@/shared/assistant";
import { Icon } from "@/shared/assistant/kit";

import { ReadError } from "../ReadError";
import styles from "../panel.module.css";

/** Of the list in the empty conversation; the whole of it is with the other conversations. */
const FEW = 3;

type Listed = { onPick?: () => void; q?: string; few?: boolean };

function PastOf({ agent, few, onPick, q = "" }: Listed & { agent: AssistantAgent }) {
  const { t } = useTranslation();
  const {
    data = [],
    error,
    reload,
    setError,
  } = useLoaded(async () => agent.past?.list() ?? [], agent.id);
  const found = data.filter(({ title }) => title.toLowerCase().includes(q.toLowerCase()));
  const Title = few ? "h3" : "h5";
  if (error) return <ReadError error={error} onRetry={reload} />;
  if (!found.length) return null;
  return (
    <section className={few ? styles.section : undefined}>
      <Title>{t("globalAssistant.chat.past", { name: agent.name })}</Title>
      {(few ? found.slice(0, FEW) : found).map((entry) => (
        <div className={styles.thread} key={entry.id}>
          <button
            onClick={() => {
              void openPast(agent, entry.id).then(onPick, setError);
            }}
            type="button"
          >
            <span>{entry.title || t("globalAssistant.chat.untitled")}</span>
            <span className={styles.aside}>{shortTime(entry.at)}</span>
          </button>
          {agent.past?.remove && !few ? (
            <Popconfirm
              onConfirm={() => void agent.past?.remove?.(entry.id).then(reload)}
              title={t("globalAssistant.chat.deleteConfirm")}
            >
              <button
                aria-label={t("globalAssistant.delete")}
                className={styles.icon}
                title={t("globalAssistant.delete")}
                type="button"
              >
                <Icon name="close" size={14} />
              </button>
            </Popconfirm>
          ) : null}
        </div>
      ))}
    </section>
  );
}

/** The conversations the assistants of the page keep themselves. */
export function PastList(props: Listed) {
  return useAssistantAgents()
    .filter((agent) => agent.past)
    .map((agent) => <PastOf {...props} agent={agent} key={agent.id} />);
}
