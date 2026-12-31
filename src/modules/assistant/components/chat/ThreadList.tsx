/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Checkbox, Input, Popconfirm } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { chatStore, openThread, threadDeleted } from "@/modules/assistant/lib/chat-store";
import { openView } from "@/modules/assistant/lib/panel-store";
import { usePaged } from "@/modules/assistant/lib/use-paged";
import { byDay, recentName, shortTime } from "@/modules/assistant/lib/when";
import {
  deleteThread,
  listThreads,
  renameThread,
} from "@/modules/assistant/services/assistant.service";
import { Icon } from "@/shared/assistant/kit";

import { More } from "../More";
import styles from "../panel.module.css";
import { SearchBox } from "../SearchBox";
import { PastList } from "./PastList";

/** The conversations, the latest first. */
export function ThreadList({ onPick }: { onPick?: () => void }) {
  const { t } = useTranslation();
  const { threadId, items } = chatStore.use();
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  // A conversation just begun belongs into the list too.
  const { entries, ...list } = usePaged(
    (cursor) => listThreads(q, cursor),
    `${q}\n${items.length ? threadId : ""}`,
  );
  const [withOutputs, setWithOutputs] = useState(false);
  const [renaming, setRenaming] = useState<{ id: string; title: string } | null>(null);

  const rename = async () => {
    if (renaming?.title.trim()) await renameThread(renaming.id, renaming.title.trim());
    setRenaming(null);
    await list.reload();
  };
  const remove = async (id: string) => {
    await deleteThread(id, withOutputs);
    threadDeleted(id);
    await list.reload();
  };

  return (
    <div className={styles.threads}>
      <SearchBox label={t("globalAssistant.chat.search")} onChange={setSearch} value={search} />
      <PastList onPick={onPick} q={q} />
      {byDay(entries, (thread) => thread.last_active_at, recentName).map(
        ({ day, entries: own }) => (
          <section key={day}>
            <h5>{day}</h5>
            {own.map((thread) =>
              renaming?.id === thread.thread_id ? (
                <Input
                  aria-label={t("globalAssistant.chat.rename")}
                  autoFocus
                  key={thread.thread_id}
                  maxLength={100}
                  onBlur={() => void rename()}
                  onChange={(event) => setRenaming({ ...renaming, title: event.target.value })}
                  onPressEnter={(event) => event.currentTarget.blur()}
                  value={renaming.title}
                />
              ) : (
                <div
                  className={styles.thread}
                  data-current={thread.thread_id === threadId || undefined}
                  key={thread.thread_id}
                >
                  <button
                    onClick={() => {
                      openView("chat");
                      void openThread(thread.thread_id);
                      onPick?.();
                    }}
                    type="button"
                  >
                    <span>{thread.title}</span>
                    <span className={styles.aside}>{shortTime(thread.last_active_at)}</span>
                  </button>
                  <button
                    aria-label={t("globalAssistant.chat.rename")}
                    className={styles.icon}
                    onClick={() => setRenaming({ id: thread.thread_id, title: thread.title })}
                    title={t("globalAssistant.chat.rename")}
                    type="button"
                  >
                    <Icon name="edit" size={14} />
                  </button>
                  <Popconfirm
                    description={
                      <Checkbox
                        checked={withOutputs}
                        onChange={(event) => setWithOutputs(event.target.checked)}
                      >
                        {t("globalAssistant.chat.deleteOutputs")}
                      </Checkbox>
                    }
                    onConfirm={() => void remove(thread.thread_id)}
                    onOpenChange={() => setWithOutputs(false)}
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
                </div>
              ),
            )}
          </section>
        ),
      )}
      <More {...list} count={entries.length} empty={t("globalAssistant.chat.noThreads")} />
    </div>
  );
}
