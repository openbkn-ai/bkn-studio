/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Select, Switch } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { askInPanel } from "@/modules/assistant/lib/chat-store";
import { saveSettings, settingsStore } from "@/modules/assistant/lib/settings-store";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { fullTime } from "@/modules/assistant/lib/when";
import {
  changeSchedule,
  listSchedules,
  type SettingsChange,
} from "@/modules/assistant/services/assistant.service";
import { NotificationChannels } from "@/modules/notification/components/NotificationChannels";
import { Action } from "@/shared/assistant/kit";

import styles from "../panel.module.css";
import { Memories } from "./Memories";
import { Usage } from "./Usage";

const PARTS = ["memory", "ways", "notify", "usage"] as const;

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
