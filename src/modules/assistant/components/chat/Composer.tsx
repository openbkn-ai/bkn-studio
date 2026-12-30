/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import {
  chatStore,
  queueMessage,
  sendMessage,
  stopAnswer,
} from "@/modules/assistant/lib/chat-store";
import {
  addFiles,
  composerStore,
  MAX_FILES,
  type Mention,
} from "@/modules/assistant/lib/composer-store";
import { failureText } from "@/modules/assistant/lib/failure-text";
import {
  chooseModel,
  chooseThinking,
  loadModels,
  modelStore,
  THINKING,
} from "@/modules/assistant/lib/model-store";
import { openView } from "@/modules/assistant/lib/panel-store";
import { isRunning } from "@/modules/assistant/lib/polling";
import { loadTasks, tasksStore } from "@/modules/assistant/lib/tasks-store";
import { mentionQuery, useMentions } from "@/modules/assistant/lib/use-mentions";
import { AssistantSlotOutlet, getAssistantPage, useAssistantAgents } from "@/shared/assistant";
import { Choice, Icon, Note, StateIcon } from "@/shared/assistant/kit";

import panel from "../panel.module.css";
import styles from "./chat.module.css";
import { Queue } from "./Queue";

/** The source of a whole page is a file to work from, not a message. */
const isWholePage = (text: string) => /^\s*(<!doctype\s+html|<html[\s>])/i.test(text);

/** The page as it goes along with a message: with what it names, or without all the user hid. */
function pageOf(text: string, mentions: Mention[], hidden: boolean) {
  const page = getAssistantPage();
  const named = mentions
    .filter(({ name }) => text.includes(`@${name}`))
    .map(({ type, id }) => ({ type, id }));
  if (!hidden) return { ...page, selection: [...named, ...page.selection] };
  return named.length
    ? { timezone: page.timezone, kn_id: page.kn_id, selection: named }
    : { timezone: page.timezone };
}

/** Above the composer: that the server does not answer, or what runs in the background. */
function Strip() {
  const { t } = useTranslation();
  const { threadId } = chatStore.use();
  const { error, tasks } = tasksStore.use();
  if (error) {
    return (
      <button className={styles.strip} data-bad onClick={() => void loadTasks()} type="button">
        <Icon name="warning" size={15} />
        <span>{failureText(error)}</span>
        <em>{t("globalAssistant.retry")}</em>
      </button>
    );
  }
  const running = tasks.filter((task) => task.thread_id === threadId && isRunning(task));
  if (!threadId || !running.length) return null;
  return (
    <button className={styles.strip} onClick={() => openView("activity")} type="button">
      <StateIcon state="running" />
      <span>
        {running.length > 1
          ? t("globalAssistant.composer.running", { count: running.length })
          : running[0].title}
      </span>
      <em>{t("globalAssistant.view")}</em>
    </button>
  );
}

/** What answers the next message: as administrators set it, until the user chooses otherwise. */
function Answering() {
  const { t } = useTranslation();
  const { models, modelId, thinking } = modelStore.use();
  useEffect(() => void loadModels(), []);
  return (
    <span className={styles.answering}>
      {models.length > 1 ? (
        <Choice
          label={t("globalAssistant.composer.model")}
          onChange={chooseModel}
          options={[
            { value: "", label: t("globalAssistant.composer.defaultModel") },
            ...models.map(({ id, name }) => ({ value: id, label: name })),
          ]}
          value={models.some(({ id }) => id === modelId) ? modelId : ""}
        />
      ) : null}
      <Choice
        label={t("globalAssistant.composer.thinking")}
        onChange={chooseThinking}
        options={(["", ...THINKING] as const).map((value) => ({
          value,
          label: t(`globalAssistant.composer.thinks.${value || "default"}`),
        }))}
        value={thinking}
      />
    </span>
  );
}

export function Composer() {
  const { t } = useTranslation();
  const { running } = chatStore.use();
  const { agent, asked, files, mentions, text, tooMany, withoutAgent, withoutPage } =
    composerStore.use();
  const agents = useAssistantAgents();
  const page = getAssistantPage();
  const area = useRef<HTMLTextAreaElement>(null);
  const picker = useRef<HTMLInputElement>(null);
  const [caret, setCaret] = useState(0);
  const [closed, setClosed] = useState(false);
  const [marked, setMarked] = useState(0);
  const query = closed ? undefined : mentionQuery(text.slice(0, caret));
  const options = useMentions(page.kn_id, query);

  const place = page.path.split("?")[0];
  // An assistant is only there while its page is. Among several the general one decides who answers.
  const own = agents.length === 1 && agents[0].byDefault && withoutAgent !== place;
  const addressed = agents.find(({ id }) => id === agent) ?? (own ? agents[0] : undefined);
  const hidden = !addressed && withoutPage === page.path;

  useEffect(() => area.current?.focus(), [asked]);
  useLayoutEffect(() => {
    if (!area.current) return;
    area.current.style.height = "auto";
    area.current.style.height = `${area.current.scrollHeight}px`;
  }, [text]);

  const write = (next: string, at: number) => {
    composerStore.set({ text: next });
    setCaret(at);
    setClosed(false);
    setMarked(0);
  };
  const insert = (added: string, from: number) => {
    const at = from + added.length;
    write(text.slice(0, from) + added + text.slice(caret), at);
    window.requestAnimationFrame(() => {
      area.current?.focus();
      area.current?.setSelectionRange(at, at);
    });
  };
  const mention = (picked: Mention) => {
    composerStore.set({ mentions: [...mentions, picked] });
    insert(`@${picked.name} `, caret - (query?.length ?? 0) - 1);
  };
  const send = () => {
    if (!text.trim()) return;
    composerStore.set({ text: "", files: [], mentions: [], tooMany: false });
    void (running ? queueMessage : sendMessage)(text, {
      files,
      agent: addressed?.id,
      page: pageOf(text, mentions, hidden),
    });
  };
  const onKeyDown = (event: React.KeyboardEvent) => {
    if (event.nativeEvent.isComposing) return;
    if (options.length) {
      const move = { ArrowDown: 1, ArrowUp: -1 }[event.key];
      if (move) {
        event.preventDefault();
        setMarked((marked + move + options.length) % options.length);
        return;
      }
      if (event.key === "Enter" || event.key === "Tab") {
        event.preventDefault();
        mention(options[marked]);
        return;
      }
      if (event.key === "Escape") {
        event.stopPropagation();
        setClosed(true);
        return;
      }
    }
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      send();
    }
  };

  return (
    <div className={styles.bottom}>
      <Strip />
      <Queue />
      {addressed ? <AssistantSlotOutlet id={addressed.id} key={addressed.id} /> : null}
      <div
        className={styles.composer}
        onDragOver={(event) => event.preventDefault()}
        onDrop={(event) => {
          event.preventDefault();
          addFiles([...event.dataTransfer.files]);
        }}
      >
        {options.length ? (
          <div className={styles.mentions} id="assistant-mentions" role="listbox">
            {options.map((option, index) => (
              <button
                aria-selected={index === marked}
                className={panel.item}
                id={`assistant-mention-${index}`}
                key={option.id}
                onClick={() => mention(option)}
                onMouseDown={(event) => event.preventDefault()}
                role="option"
                type="button"
              >
                {option.name}
              </button>
            ))}
          </div>
        ) : null}
        <div className={styles.along}>
          {files.map((file, index) => (
            <span className={styles.file} key={index}>
              <Icon name="document" size={15} />
              <span>{file.name}</span>
              <button
                aria-label={t("globalAssistant.composer.removeFile", { name: file.name })}
                className={styles.remove}
                onClick={() =>
                  composerStore.set({ files: files.filter((one) => one !== file), tooMany: false })
                }
                type="button"
              >
                <Icon name="close" size={12} />
              </button>
            </span>
          ))}
          {tooMany ? (
            <Note>{t("globalAssistant.composer.tooManyFiles", { max: MAX_FILES })}</Note>
          ) : null}
        </div>
        <textarea
          aria-activedescendant={options.length ? `assistant-mention-${marked}` : undefined}
          aria-controls={options.length ? "assistant-mentions" : undefined}
          aria-label={t("globalAssistant.composer.label")}
          onChange={(event) => write(event.target.value, event.target.selectionStart)}
          onKeyDown={onKeyDown}
          onPaste={(event) => {
            const pasted = [...event.clipboardData.files];
            const text = event.clipboardData.getData("text/plain");
            if (!pasted.length && isWholePage(text)) {
              const name = `${t("globalAssistant.composer.pastedPage")}.html`;
              pasted.push(new File([text], name, { type: "text/html" }));
            }
            if (!pasted.length) return;
            event.preventDefault();
            addFiles(pasted);
          }}
          onSelect={(event) => setCaret(event.currentTarget.selectionStart)}
          placeholder={
            addressed
              ? t("globalAssistant.composer.askAgent", { name: addressed.name })
              : t("globalAssistant.composer.placeholder")
          }
          ref={area}
          rows={1}
          value={text}
        />
        <div className={styles.tools}>
          <input
            hidden
            multiple
            onChange={(event) => {
              addFiles([...(event.target.files ?? [])]);
              event.target.value = "";
            }}
            ref={picker}
            type="file"
          />
          <button
            aria-label={t("globalAssistant.composer.attach")}
            className={panel.icon}
            disabled={files.length >= MAX_FILES}
            onClick={() => picker.current?.click()}
            title={t("globalAssistant.composer.attach")}
            type="button"
          >
            <Icon name="clip" />
          </button>
          {page.kn_id ? (
            <button
              aria-label={t("globalAssistant.composer.mention")}
              className={panel.icon}
              onClick={() => insert("@", caret)}
              title={t("globalAssistant.composer.mention")}
              type="button"
            >
              <Icon name="at" />
            </button>
          ) : null}
          {addressed ? (
            <span
              className={styles.context}
              data-agent
              title={t("globalAssistant.composer.to", { name: addressed.name })}
            >
              <span>{addressed.name}</span>
              <button
                aria-label={t("globalAssistant.composer.toAnyone")}
                className={styles.remove}
                onClick={() => composerStore.set({ agent: "", withoutAgent: place })}
                type="button"
              >
                <Icon name="close" size={12} />
              </button>
            </span>
          ) : hidden || !page.title ? null : (
            <span className={styles.context} title={t("globalAssistant.composer.sees")}>
              <Icon name="eye" size={14} />
              <span>{page.title}</span>
              <button
                aria-label={t("globalAssistant.composer.hidePage")}
                className={styles.remove}
                onClick={() => composerStore.set({ withoutPage: page.path })}
                type="button"
              >
                <Icon name="close" size={12} />
              </button>
            </span>
          )}
          <span className={styles.ends}>
            {addressed && !addressed.takesModel ? null : <Answering />}
            {running ? (
              <button
                aria-label={t("globalAssistant.chat.stop")}
                className={styles.send}
                onClick={stopAnswer}
                title={t("globalAssistant.chat.stop")}
                type="button"
              >
                <Icon name="stop" size={20} />
              </button>
            ) : null}
            {running && !text.trim() ? null : (
              <button
                aria-label={t(running ? "globalAssistant.queue.send" : "globalAssistant.chat.send")}
                className={styles.send}
                disabled={!text.trim()}
                onClick={send}
                title={running ? t("globalAssistant.queue.send") : undefined}
                type="button"
              >
                <Icon name="send" size={17} />
              </button>
            )}
          </span>
        </div>
      </div>
    </div>
  );
}
