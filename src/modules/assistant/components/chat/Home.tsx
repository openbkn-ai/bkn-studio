/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { sendMessage } from "@/modules/assistant/lib/chat-store";
import { tasksStore, useWaitingCount } from "@/modules/assistant/lib/tasks-store";
import type { Task } from "@/modules/assistant/types/assistant";
import {
  getAssistantPage,
  useAssistantAgents,
  useAssistantPageId,
  type AssistantPagePayload,
} from "@/shared/assistant";
import { Icon, Mark } from "@/shared/assistant/kit";

import panel from "../panel.module.css";
import { TaskRow } from "../TaskRow";
import { WaitingList } from "../WaitingList";
import styles from "./chat.module.css";
import { PastList } from "./PastList";

/** What suits the page that is open, by its id: the first that fits. */
const EXAMPLES = [
  [/^kn\.object-type$/, ["typeAbout", "typeRows", "typeLinks"]],
  [/^kn\.relation-type/, ["relationGaps", "knAbout"]],
  [/^kn\.metrics$/, ["metrics", "knImprove"]],
  [/^kn\.versions$/, ["draft", "knImprove"]],
  [/^kn\./, ["knAbout", "knCounts", "knImprove"]],
  [/^knowledge-network$/, ["networks"]],
  [/^data-catalog\.resource$/, ["tableFields", "tableRows"]],
  [/^data-/, ["sources", "newSource"]],
  [/^task-management$/, ["tasksFailed"]],
  [/^bkn-project$/, ["projects", "projectFailed"]],
  [/^app-center$/, ["apps"]],
  [/^model-resources\.(statistics|quotas)$/, ["myUsage"]],
] as const;
/** Where neither the page nor an assistant of its own has any. */
const ANYWHERE = ["networks", "openCatalog", "remind"] as const;
const MAX_FINISHED = 3;
const RECENT_MS = 24 * 60 * 60 * 1000;
const MAX_SUGGESTIONS = 5;

function greeting() {
  const hour = new Date().getHours();
  return hour < 12 ? "morning" : hour < 18 ? "afternoon" : "evening";
}

/** Whether a task worked on what the page shows. */
function isAbout(task: Task, { kn_id, project_id, title }: AssistantPagePayload) {
  const ids = [kn_id, project_id].filter(Boolean) as string[];
  return (
    ids.some(
      (id) =>
        task.link?.includes(id) ||
        task.changed_resources.some((changed) => changed.kn_id === id || changed.id === id),
    ) ||
    (Boolean(title) && task.title.includes(title))
  );
}

/** An empty conversation: what waits, something to start from, and what happened. */
export function Home() {
  const { t } = useTranslation();
  const { tasks } = tasksStore.use();
  const waiting = useWaitingCount();
  const agents = useAssistantAgents();
  const pageId = useAssistantPageId();
  const page = getAssistantPage();
  const finished = tasks
    .filter((task) => task.finished_at && Date.now() - task.finished_at < RECENT_MS)
    .sort(
      (left, right) =>
        Number(isAbout(right, page)) - Number(isAbout(left, page)) ||
        (right.finished_at ?? 0) - (left.finished_at ?? 0),
    )
    .slice(0, MAX_FINISHED);
  const own: { text: string; agent?: string }[] = agents.flatMap(({ id, suggestions = [] }) =>
    suggestions.map((text) => ({ text, agent: id })),
  );
  const examples = EXAMPLES.find(([id]) => id.test(pageId))?.[1];
  const ofPage = Boolean(examples ?? own.length);
  const suggestions = [
    ...own,
    ...(examples ?? (ofPage ? [] : ANYWHERE)).map((example) => ({
      text: t(`globalAssistant.chat.examples.${example}`),
      agent: undefined,
    })),
  ].slice(0, MAX_SUGGESTIONS);
  const suggested = (
    <section className={panel.section}>
      <h3>
        {!ofPage
          ? t("globalAssistant.home.try")
          : page.title
            ? t("globalAssistant.home.about", { name: page.title })
            : t("globalAssistant.home.here")}
      </h3>
      {suggestions.map(({ text, agent }) => (
        <button
          className={styles.suggestion}
          key={text}
          onClick={() => void sendMessage(text, { agent })}
          type="button"
        >
          <Icon name="arrow" size={15} />
          {text}
        </button>
      ))}
    </section>
  );

  return (
    <>
      <div className={styles.hello}>
        <Mark size={30} />
        <h2>
          {t(`globalAssistant.home.${greeting()}`, {
            text: waiting
              ? t("globalAssistant.home.waiting", { count: waiting })
              : t("globalAssistant.home.nothing"),
          })}
        </h2>
        {waiting || finished.length ? null : <p>{t("globalAssistant.home.can")}</p>}
      </div>
      <WaitingList />
      <PastList few />
      {ofPage ? suggested : null}
      {finished.length ? (
        <section className={panel.section}>
          <h3>{t("globalAssistant.home.finished")}</h3>
          {finished.map((task) => (
            <TaskRow key={task.task_id} task={task} />
          ))}
        </section>
      ) : null}
      {ofPage ? null : suggested}
    </>
  );
}
