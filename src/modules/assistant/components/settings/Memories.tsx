/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Input, Popconfirm } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { usePaged } from "@/modules/assistant/lib/use-paged";
import { shortTime } from "@/modules/assistant/lib/when";
import {
  addMemory,
  changeMemory,
  clearInferredMemories,
  deleteMemory,
  listMemories,
} from "@/modules/assistant/services/assistant.service";
import type { Memory } from "@/modules/assistant/types/assistant";
import { Action, Icon } from "@/shared/assistant/kit";

import { More } from "../More";
import styles from "../panel.module.css";

function MemoryText({
  label,
  onDone,
  onSave,
  text = "",
}: {
  label: string;
  onDone: () => void;
  onSave: (text: string) => Promise<unknown>;
  text?: string;
}) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(text);
  return (
    <div className={styles.memory}>
      <Input.TextArea
        aria-label={label}
        autoFocus
        autoSize
        maxLength={200}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={t("globalAssistant.memory.placeholder")}
        value={draft}
      />
      <Action
        disabled={!draft.trim()}
        // What the server refuses is shown by the request layer, and the text stays to be put right.
        onClick={() => void onSave(draft.trim()).then(onDone, () => undefined)}
        primary
        small
      >
        {t("globalAssistant.memory.save")}
      </Action>
      <Action onClick={onDone} small>
        {t("globalAssistant.cancel")}
      </Action>
    </div>
  );
}

function MemoryRow({ memory, onChanged }: { memory: Memory; onChanged: () => Promise<void> }) {
  const { t } = useTranslation();
  const [editing, setEditing] = useState(false);
  if (editing) {
    return (
      <MemoryText
        label={t("globalAssistant.memory.edit")}
        onDone={() => setEditing(false)}
        onSave={(text) => changeMemory(memory.memory_id, text).then(onChanged)}
        text={memory.content}
      />
    );
  }
  return (
    <div className={styles.memory}>
      <span>
        {memory.content}
        <small>
          {t(`globalAssistant.memory.${memory.source}`, { time: shortTime(memory.updated_at) })}
        </small>
      </span>
      <button
        aria-label={t("globalAssistant.memory.edit")}
        className={styles.icon}
        onClick={() => setEditing(true)}
        title={t("globalAssistant.memory.edit")}
        type="button"
      >
        <Icon name="edit" size={14} />
      </button>
      <Popconfirm
        description={t("globalAssistant.memory.deleteHint")}
        onConfirm={() => void deleteMemory(memory.memory_id).then(onChanged)}
        title={t("globalAssistant.memory.deleteConfirm")}
      >
        <button
          aria-label={t("globalAssistant.memory.forget")}
          className={styles.icon}
          title={t("globalAssistant.memory.forget")}
          type="button"
        >
          <Icon name="trash" size={14} />
        </button>
      </Popconfirm>
    </div>
  );
}

/** What the assistant remembers of the user, each entry to correct or to drop. */
export function Memories() {
  const { t } = useTranslation();
  const { entries, ...list } = usePaged((cursor) => listMemories({ cursor }));
  const [adding, setAdding] = useState(false);
  return (
    <>
      {entries.map((memory) => (
        <MemoryRow key={memory.memory_id} memory={memory} onChanged={list.reload} />
      ))}
      <More {...list} count={entries.length} empty={t("globalAssistant.memory.empty")} />
      {adding ? (
        <MemoryText
          label={t("globalAssistant.memory.add")}
          onDone={() => setAdding(false)}
          onSave={(text) => addMemory(text).then(list.reload)}
        />
      ) : (
        <div className={styles.spread}>
          <button className={styles.link} onClick={() => setAdding(true)} type="button">
            {t("globalAssistant.memory.add")}
          </button>
          {entries.some((memory) => memory.source === "inferred") ? (
            <Popconfirm
              onConfirm={() => void clearInferredMemories().then(list.reload)}
              title={t("globalAssistant.memory.clearConfirm")}
            >
              <button className={styles.link} type="button">
                {t("globalAssistant.memory.clearInferred")}
              </button>
            </Popconfirm>
          ) : null}
        </div>
      )}
    </>
  );
}
