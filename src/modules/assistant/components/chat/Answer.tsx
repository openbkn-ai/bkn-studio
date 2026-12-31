/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { writeTextToClipboard } from "@/framework/compat/clipboard";
import { citationsOf, type ChatItem } from "@/modules/assistant/lib/chat-reducer";
import { askAgain, decideInChat, sendMessage } from "@/modules/assistant/lib/chat-store";
import { ASK_AGENT, useStepName } from "@/modules/assistant/lib/step-name";
import type { Thing } from "@/modules/assistant/types/assistant";
import { AssistantSlotOutlet, getAssistantPage } from "@/shared/assistant";
import { Action, Icon, Mark } from "@/shared/assistant/kit";

import { ApprovalCard } from "../ApprovalCard";
import panel from "../panel.module.css";
import { AnswerText, Sources } from "./AnswerText";
import styles from "./chat.module.css";
import { Failure } from "./Failure";
import { Feedback } from "./Feedback";
import { Results } from "./Results";
import { Steps } from "./Steps";
import { Usage } from "./Usage";

/** What is going on right now: the step that runs, or thinking. */
function Live({ item }: { item: ChatItem }) {
  const { t } = useTranslation();
  const nameOf = useStepName();
  const running = item.toolCalls.filter((call) => call.status === "running");
  // While an assistant of the page works, its own latest step says more than that it was asked,
  // also when that step has just ended and the assistant reads what it brought.
  const latest = running.at(-1);
  const step = latest?.name === ASK_AGENT ? item.toolCalls.at(-1) : latest;
  return (
    <div className={styles.live} role="status">
      <Mark working />
      <span key={step?.id}>{step ? nameOf(step) : t("globalAssistant.chat.thinking")}</span>
    </div>
  );
}

function Copy({ text }: { text: string }) {
  const { t } = useTranslation();
  const [done, setDone] = useState(false);
  const label = t(done ? "globalAssistant.chat.copied" : "globalAssistant.chat.copy");
  return (
    <button
      aria-label={label}
      className={panel.icon}
      onClick={() => {
        void writeTextToClipboard(text).then(() => {
          setDone(true);
          window.setTimeout(() => setDone(false), 1500);
        });
      }}
      title={label}
      type="button"
    >
      <Icon name={done ? "check" : "copy"} size={15} />
    </button>
  );
}

/** One answer of the conversation: its text, steps, cards and what it did. */
export function Answer({
  busy,
  item,
  last,
  things,
}: {
  busy: boolean;
  item: ChatItem;
  last: boolean;
  /** What the tools came across in the whole conversation. */
  things: Thing[];
}) {
  const { t } = useTranslation();
  const live = busy && last;
  const citations = citationsOf(item);
  // What an Agent that was sent out read, without a mark in this answer.
  const unmarked = citations.filter(({ block_id }) => !item.content.includes(block_id));
  const reply = last && !busy ? (text: string) => void sendMessage(text) : undefined;
  const asked = new Set(item.approvals.flatMap((card) => card.items.map(({ item_id }) => item_id)));
  // Something the user confirmed here has run.
  const changed = item.approvals.some((card) =>
    card.items.some((step) => step.state === "done" && step.decision?.type !== "reject"),
  );

  return (
    <div className={styles.answer}>
      {item.reasoning && !live ? (
        <details className={styles.steps}>
          <summary>
            {t("globalAssistant.chat.reasoning")}
            <Icon name="right" size={13} />
          </summary>
          <p className={styles.reasoning}>{item.reasoning}</p>
        </details>
      ) : null}
      {item.parts.map((part, index) => {
        const open = live && index === item.parts.length - 1;
        if (part.kind === "text") {
          return (
            <AnswerText
              citations={citations}
              key={index}
              networkId={item.result.networks?.at(-1) ?? getAssistantPage().kn_id ?? undefined}
              reply={reply}
              streaming={open}
              text={part.text}
              things={things}
            />
          );
        }
        if (part.kind === "tools") {
          // The live line tells of the latest steps while they run; a card stands for its own.
          return open ? null : (
            <Steps
              calls={item.toolCalls.filter(
                (call) =>
                  part.ids.includes(call.id) && call.name !== ASK_AGENT && !asked.has(call.id),
              )}
              key={index}
            />
          );
        }
        const card = item.approvals.find(({ approval_id }) => approval_id === part.id);
        return card ? (
          <div data-pin={card.status === "pending" || undefined} key={part.id}>
            <ApprovalCard
              approval={card}
              busy={busy}
              onDecide={(decisions) => void decideInChat(card, decisions)}
              result={item.result}
            />
          </div>
        ) : null;
      })}
      {live && item.parts.at(-1)?.kind !== "text" ? <Live item={item} /> : null}
      {live || !unmarked.length ? null : <Sources citations={unmarked} />}
      <Results asked={asked} at={item.at} result={item.result} />
      {item.toolCalls
        .filter((call) => call.name === ASK_AGENT)
        .map((call) => (
          <AssistantSlotOutlet id={call.id} key={call.id} />
        ))}
      {item.cut && reply ? (
        <div className={styles.cut}>
          <span>{t("globalAssistant.chat.cut")}</span>
          <Action onClick={() => reply(t("globalAssistant.chat.goOn"))} small>
            {t("globalAssistant.chat.goOn")}
          </Action>
        </div>
      ) : null}
      {item.stopped ? (
        <div className={styles.cut}>
          <span>{t("globalAssistant.chat.stopped")}</span>
          {reply ? (
            <Action onClick={askAgain} small>
              {t("globalAssistant.retry")}
            </Action>
          ) : null}
        </div>
      ) : null}
      {item.error ? <Failure error={item.error} onRetry={reply && askAgain} /> : null}
      {live || !item.content ? null : (
        <div className={styles.actions}>
          <Copy text={item.content} />
          {item.runId ? <Feedback given={item.feedback} runId={item.runId} /> : null}
          {changed && reply ? (
            <button
              className={panel.link}
              onClick={() => reply(t("globalAssistant.chat.verifyMessage"))}
              type="button"
            >
              {t("globalAssistant.chat.verify")}
            </button>
          ) : null}
          {item.usage ? <Usage usage={item.usage} /> : null}
        </div>
      )}
    </div>
  );
}
