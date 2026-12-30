/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Input, Select, Switch } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { askInPanel } from "@/modules/assistant/lib/chat-store";
import { saveSettings, settingsStore } from "@/modules/assistant/lib/settings-store";
import { tokens } from "@/modules/assistant/lib/usage-numbers";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { fullTime } from "@/modules/assistant/lib/when";
import {
  changeSchedule,
  listSchedules,
  type SettingsChange,
} from "@/modules/assistant/services/assistant.service";
import type { SummarizeChoice } from "@/modules/assistant/types/assistant";
import { NotificationChannels } from "@/modules/notification/components/NotificationChannels";
import { Action } from "@/shared/assistant/kit";

import styles from "../panel.module.css";
import { Memories } from "./Memories";
import { Usage } from "./Usage";

const PARTS = ["memory", "ways", "notify", "usage"] as const;
const SUMMARIZE = ["earlier", "default", "later"] as const;

function Toggle({
  checked,
  hint,
  onChange,
  text,
}: {
  checked: boolean;
  hint?: string;
  onChange: (checked: boolean) => void;
  text: string;
}) {
  return (
    <label className={styles.option}>
      <span>
        {text}
        {hint ? <small>{hint}</small> : null}
      </span>
      <Switch checked={checked} onChange={onChange} />
    </label>
  );
}

/** How the user wants every answer, on top of the Prompt the administrators wrote. */
function Instructions({ text }: { text: string }) {
  const { t } = useTranslation();
  const [draft, setDraft] = useState(text);
  return (
    <>
      <div className={styles.option}>
        <span>
          {t("globalAssistant.settings.instructions")}
          <small>{t("globalAssistant.settings.instructionsHint")}</small>
        </span>
        {draft.trim() === text ? null : (
          // What the server refuses is shown by the request layer, and the text stays to be put right.
          <Action
            onClick={() => void saveSettings({ instructions: draft.trim() }).catch(() => undefined)}
            primary
            small
          >
            {t("globalAssistant.memory.save")}
          </Action>
        )}
      </div>
      <Input.TextArea
        aria-label={t("globalAssistant.settings.instructions")}
        autoSize={{ minRows: 3, maxRows: 10 }}
        maxLength={1000}
        onChange={(event) => setDraft(event.target.value)}
        placeholder={t("globalAssistant.settings.instructionsExample")}
        value={draft}
      />
    </>
  );
}

/** The networks it goes over at night; a further one is asked for in the conversation. */
function Nightly() {
  const { t } = useTranslation();
  const { data, reload } = useLoaded(() => listSchedules());
  const nightly = data?.entries.filter((schedule) => schedule.kind === "kn_optimize") ?? [];
  return (
    <section className={styles.set}>
      <h3>{t("globalAssistant.settings.improve")}</h3>
      <p>{t("globalAssistant.settings.improveHint")}</p>
      {nightly.map((schedule) => (
        <Toggle
          checked={schedule.status === "active"}
          hint={
            schedule.next_runs.length
              ? t("globalAssistant.schedules.next", { time: fullTime(schedule.next_runs[0]) })
              : t(`globalAssistant.schedules.status.${schedule.status}`)
          }
          key={schedule.schedule_id}
          onChange={(on) =>
            void changeSchedule(schedule.schedule_id, on ? "resume" : "pause").then(reload)
          }
          text={schedule.title}
        />
      ))}
      <Action
        onClick={() =>
          askInPanel({ draft: true, text: t("globalAssistant.settings.improveMessage") })
        }
        small
      >
        {t("globalAssistant.settings.improveAdd")}
      </Action>
    </section>
  );
}

export function Settings() {
  const { t } = useTranslation();
  const { settings } = settingsStore.use();
  const [part, setPart] = useState<(typeof PARTS)[number]>("memory");
  const change = (changes: SettingsChange) => void saveSettings(changes);

  return (
    <>
      <div className={styles.chips}>
        {PARTS.map((one) => (
          <button
            aria-pressed={one === part}
            className={styles.chip}
            key={one}
            onClick={() => setPart(one)}
            type="button"
          >
            {t(`globalAssistant.settings.${one}`)}
          </button>
        ))}
      </div>
      {part === "memory" ? (
        <>
          {settings ? (
            <Toggle
              checked={settings.auto_memory}
              hint={t("globalAssistant.settings.memoryHint")}
              onChange={(auto_memory) => change({ auto_memory })}
              text={t("globalAssistant.settings.auto_memory")}
            />
          ) : null}
          <Memories />
        </>
      ) : null}
      {part === "ways" ? (
        <>
          {settings ? (
            <>
              {/* Changed in a conversation meanwhile: the draft starts again from what is saved. */}
              <Instructions key={settings.instructions} text={settings.instructions} />
              <div className={styles.option}>
                <span>
                  {t("globalAssistant.settings.summarize")}
                  <small>{t("globalAssistant.settings.summarizeHint")}</small>
                </span>
                <Select
                  aria-label={t("globalAssistant.settings.summarize")}
                  onChange={(summarize: SummarizeChoice) => change({ summarize })}
                  options={SUMMARIZE.map((choice) => ({
                    value: choice,
                    label: t(`globalAssistant.settings.summarizeAfter.${choice}`, {
                      length: tokens(settings.summarize_after_tokens[choice]),
                    }),
                  }))}
                  popupMatchSelectWidth={false}
                  value={settings.summarize}
                />
              </div>
              <Toggle
                checked={settings.follow_navigation}
                onChange={(follow_navigation) => change({ follow_navigation })}
                text={t("globalAssistant.settings.follow_navigation")}
              />
              <Toggle
                checked={settings.show_usage}
                onChange={(show_usage) => change({ show_usage })}
                text={t("globalAssistant.settings.show_usage")}
              />
              <div className={styles.option}>
                <span>
                  {t("globalAssistant.settings.unasked")}
                  <small>{t("globalAssistant.settings.unaskedHint")}</small>
                </span>
              </div>
              <Select
                aria-label={t("globalAssistant.settings.unasked")}
                className={styles.threads}
                mode="multiple"
                onChange={(unasked: string[]) => change({ unasked })}
                optionFilterProp="label"
                options={settings.can_be_unasked.map((tool) => ({
                  value: tool,
                  label: t(`globalAssistant.tools.${tool}`, { defaultValue: tool }),
                }))}
                placeholder={t("globalAssistant.settings.unaskedNone")}
                value={settings.unasked}
              />
            </>
          ) : null}
          <Nightly />
        </>
      ) : null}
      {part === "notify" ? (
        <>
          <p className={styles.quiet}>{t("globalAssistant.settings.notifyHint")}</p>
          <NotificationChannels />
        </>
      ) : null}
      {part === "usage" ? <Usage /> : null}
    </>
  );
}
