/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { formatList } from "@/framework/i18n/format";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { usageNumbers } from "@/modules/assistant/lib/usage-numbers";
import { inZone, scheduleState } from "@/modules/assistant/lib/schedule";
import { fullTime } from "@/modules/assistant/lib/when";
import {
  changeSchedule,
  deleteSchedule,
  getSchedule,
} from "@/modules/assistant/services/assistant.service";
import type { Schedule, Task } from "@/modules/assistant/types/assistant";
import { Action, Lines, StateIcon } from "@/shared/assistant/kit";

import styles from "../panel.module.css";

function Detail({ schedule }: { schedule: Schedule }) {
  const { t } = useTranslation();
  const { condition } = schedule;
  // The list leaves usage out; one schedule read by id has it.
  const { data } = useLoaded(
    () => getSchedule(schedule.schedule_id),
    `${schedule.schedule_id}:${schedule.last_run_time}`,
  );
  const label = (key: string) => t(`globalAssistant.schedules.${key}`);
  const tokens = (used: Task["usage"] | undefined) =>
    used?.input_tokens ? t("globalAssistant.chat.usage", usageNumbers(used)) : null;
  const watched =
    condition?.name &&
    [
      t(`globalAssistant.schedules.conditions.${condition.name}`, {
        defaultValue: condition.name,
      }),
      condition.operator,
      condition.target,
    ]
      .filter((part) => part !== undefined && part !== null)
      .join(" ");
  return (
    <Lines
      items={[
        [label("when"), inZone(schedule)],
        [label("condition"), watched],
        [label("current"), condition?.last_text],
        [
          label("checkedAt"),
          schedule.trigger !== "time" && condition?.checked_at
            ? fullTime(condition.checked_at)
            : null,
        ],
        [label("nextRuns"), schedule.next_runs.slice(0, 3).map(fullTime).join("\n")],
        [label("scope"), schedule.scope],
        [label("budget"), schedule.budget],
        [label("lastRun"), schedule.last_run_time ? fullTime(schedule.last_run_time) : null],
        [label("lastUsage"), tokens(data?.runs?.[0]?.usage)],
        [label("recentUsage"), tokens(data?.usage)],
        [label("notify"), t(`globalAssistant.schedules.policies.${schedule.notify_policy}`)],
        [
          label("channels"),
          formatList(
            schedule.channels.map((channel) =>
              t(`globalAssistant.schedules.channelNames.${channel}`, { defaultValue: channel }),
            ),
          ),
        ],
        [label("expires"), schedule.expire_time ? fullTime(schedule.expire_time) : null],
      ]}
    />
  );
}

/** Something planned: what and when, and on a click the rest of it with what can be changed. */
export function ScheduleRow({
  focused = false,
  onChanged,
  schedule,
}: {
  focused?: boolean;
  onChanged: () => unknown;
  schedule: Schedule;
}) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(focused);
  const [deleted, setDeleted] = useState(false);
  const row = useRef<HTMLButtonElement>(null);
  const { schedule_id: id, next_runs, status } = schedule;

  useEffect(() => {
    if (!focused) return;
    setOpen(true);
    row.current?.scrollIntoView?.({ block: "nearest" });
  }, [focused]);

  const change = async (action: "pause" | "resume" | "renew" | "restore") => {
    await changeSchedule(id, action);
    setDeleted(false);
    await onChanged();
  };

  return (
    <>
      <button
        aria-expanded={open}
        className={focused ? `${styles.row} ${styles.focused}` : styles.row}
        onClick={() => setOpen(!open)}
        ref={row}
        type="button"
      >
        <StateIcon state={scheduleState(status)} />
        <b>{schedule.title}</b>
        <span className={styles.aside}>
          {deleted || !next_runs.length
            ? t(`globalAssistant.schedules.status.${deleted ? "deleted" : status}`)
            : fullTime(next_runs[0])}
        </span>
        {schedule.text || schedule.goal ? <p>{schedule.text ?? schedule.goal}</p> : null}
      </button>
      {open ? (
        <div className={styles.unfolded}>
          <Detail schedule={schedule} />
          <div className={styles.actions}>
            {deleted ? (
              <Action icon="undo" onClick={() => void change("restore")} small>
                {t("globalAssistant.schedules.actions.restore")}
              </Action>
            ) : (
              schedule.actions.map((action) => (
                <Action
                  danger={action === "delete"}
                  key={action}
                  onClick={() =>
                    // Kept in view, with a way back, until the list is read again.
                    void (action === "delete"
                      ? deleteSchedule(id).then(() => setDeleted(true))
                      : change(action))
                  }
                  small
                >
                  {t(`globalAssistant.schedules.actions.${action}`)}
                </Action>
              ))
            )}
          </div>
        </div>
      ) : null}
    </>
  );
}
