/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { useDebouncedValue } from "@/framework/hooks/use-debounced-value";
import { openAssistantLink } from "@/modules/assistant/lib/open-link";
import { panelStore } from "@/modules/assistant/lib/panel-store";
import { isRunning } from "@/modules/assistant/lib/polling";
import { loadTasks, tasksStore, useWaitingCount } from "@/modules/assistant/lib/tasks-store";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { usePaged } from "@/modules/assistant/lib/use-paged";
import { byDay, shortTime } from "@/modules/assistant/lib/when";
import {
  getSchedule,
  listHistory,
  listSchedules,
} from "@/modules/assistant/services/assistant.service";
import type { HistoryEntry, Schedule } from "@/modules/assistant/types/assistant";
import { useAssistantRefresh } from "@/shared/assistant";
import { Icon, type IconName } from "@/shared/assistant/kit";

import { BackgroundApproval } from "../BackgroundApproval";
import { TaskBoard } from "../chat/TaskBoard";
import { More } from "../More";
import styles from "../panel.module.css";
import { SearchBox } from "../SearchBox";
import { TaskRow } from "../TaskRow";
import { WaitingList } from "../WaitingList";
import { MessageRow } from "./MessageRow";
import { ScheduleRow } from "./ScheduleRow";

const FILTERS = ["all", "waiting", "running", "schedule", "message"] as const;
type Filter = (typeof FILTERS)[number];

const ICONS: Record<HistoryEntry["kind"], IconName> = {
  task: "check",
  schedule: "clock",
  approval: "check",
  conversation: "bulb",
  message: "mail",
};
/** Where the words for an outcome of each kind are. */
const OUTCOMES = {
  task: "tasks.status",
  schedule: "schedules.status",
  approval: "approval.outcome",
  message: "messages.outcome",
  conversation: "messages.outcome",
};

function open(entry: HistoryEntry) {
  if (entry.link) openAssistantLink(entry.link);
}

function EntryRow({ entry }: { entry: HistoryEntry }) {
  const { t } = useTranslation();
  const task = tasksStore.use().tasks.find((one) => one.task_id === entry.id);
  if (task) return <TaskRow task={task} />;
  // A card holds several steps, each with an outcome of its own.
  const outcome = entry.outcome
    ?.split(", ")
    .map((one) => t(`globalAssistant.${OUTCOMES[entry.kind]}.${one}`, { defaultValue: one }))
    .join(", ");
  if (entry.kind === "message") {
    return (
      <MessageRow
        aside={[outcome, shortTime(entry.at)].filter(Boolean).join(" · ")}
        messageId={entry.id}
        title={entry.title}
      />
    );
  }
  return (
    <button className={styles.row} onClick={() => open(entry)} type="button">
      <Icon name={ICONS[entry.kind]} size={16} />
      <b>{entry.title}</b>
      <span className={styles.aside}>{shortTime(entry.at)}</span>
      {outcome ? <p>{outcome}</p> : null}
    </button>
  );
}

/** The schedule a link names, when the list does not hold it, as after it was deleted. */
function OtherSchedule({ scheduleId }: { scheduleId: string }) {
  const { data, reload } = useLoaded(() => getSchedule(scheduleId), scheduleId);
  return data ? <ScheduleRow focused onChanged={reload} schedule={data} /> : null;
}

/** What a link opened the list for. */
function Focused({ scheduled }: { scheduled: string[] }) {
  const { t } = useTranslation();
  const { focus } = panelStore.use();
  const { tasks } = tasksStore.use();
  switch (focus?.kind) {
    case "approval":
      return <BackgroundApproval approvalId={focus.id} />;
    case "message":
      return (
        <MessageRow
          focused
          key={focus.id}
          messageId={focus.id}
          title={t("globalAssistant.messages.one")}
        />
      );
    case "schedule":
      return scheduled.includes(focus.id) ? null : <OtherSchedule scheduleId={focus.id} />;
    case "group": {
      const group = tasks.filter((task) => task.group_id === focus.id);
      return group.length ? <TaskBoard tasks={group} /> : null;
    }
    default:
      return null;
  }
}

/** Those that run next come first; without a time to run at (paused, or on an event) they come last. */
function bySoonest(schedules: Schedule[]) {
  const at = ({ next_runs }: Schedule) => next_runs[0] ?? Infinity;
  return [...schedules].sort((a, b) => (at(a) === at(b) ? 0 : at(a) - at(b)));
}

/** Everything beside the conversations: what waits, runs, is planned, and was done. */
export function Activity() {
  const { t } = useTranslation();
  const { focus } = panelStore.use();
  const { tasks } = tasksStore.use();
  const waiting = useWaitingCount();
  const [filter, setFilter] = useState<Filter>("all");
  const [searching, setSearching] = useState(false);
  const [search, setSearch] = useState("");
  const q = useDebouncedValue(search.trim(), 300);
  const { entries: schedules, ...scheduleList } = usePaged(listSchedules);
  useAssistantRefresh([{ type: "schedule" }], () => void scheduleList.reload());
  const kind = filter === "schedule" || filter === "message" ? filter : undefined;
  const { entries, ...list } = usePaged(
    (cursor) => listHistory({ kind, q: q || undefined, cursor }),
    `${filter}\n${q}`,
  );
  const running = tasks.filter(isRunning);
  // Listed above already.
  const above = new Set(
    tasks
      .filter((task) => isRunning(task) || task.status === "needs_attention")
      .map((task) => task.task_id),
  );
  const past = entries.filter((entry) => !above.has(entry.id));
  const shows = (part: Filter) => !q && (filter === "all" || filter === part);

  return (
    <>
      <div className={styles.chips}>
        {FILTERS.map((one) => (
          <button
            aria-pressed={one === filter}
            className={styles.chip}
            key={one}
            onClick={() => setFilter(one)}
            type="button"
          >
            {t(`globalAssistant.activity.${one}`)}
            {one === "waiting" && waiting ? ` ${waiting}` : ""}
          </button>
        ))}
        <button
          aria-expanded={searching}
          aria-label={t("globalAssistant.activity.search")}
          className={styles.icon}
          onClick={() => {
            setSearching(!searching);
            setSearch("");
          }}
          title={t("globalAssistant.activity.search")}
          type="button"
        >
          <Icon name="search" size={16} />
        </button>
        {searching ? (
          <SearchBox
            label={t("globalAssistant.activity.search")}
            onChange={setSearch}
            value={search}
          />
        ) : null}
      </div>
      <Focused scheduled={schedules.map((schedule) => schedule.schedule_id)} />
      {shows("waiting") ? <WaitingList /> : null}
      {filter === "waiting" && !waiting ? (
        <p className={styles.quiet}>{t("globalAssistant.activity.nothingWaits")}</p>
      ) : null}
      {shows("running") && running.length ? (
        <section className={styles.section}>
          <h3>{t("globalAssistant.activity.running")}</h3>
          {running.map((task) => (
            <TaskRow key={task.task_id} task={task} />
          ))}
        </section>
      ) : null}
      {filter === "running" && !running.length ? (
        <p className={styles.quiet}>{t("globalAssistant.activity.nothingRuns")}</p>
      ) : null}
      {shows("schedule") && (schedules.length || filter === "schedule") ? (
        <section className={styles.section}>
          <h3>{t("globalAssistant.activity.schedules")}</h3>
          {bySoonest(schedules).map((schedule) => (
            <ScheduleRow
              focused={focus?.kind === "schedule" && focus.id === schedule.schedule_id}
              key={schedule.schedule_id}
              onChanged={scheduleList.reload}
              schedule={schedule}
            />
          ))}
          <More
            {...scheduleList}
            count={schedules.length}
            empty={t("globalAssistant.schedules.empty")}
          />
        </section>
      ) : null}
      {filter === "waiting" || filter === "running" ? null : (
        <>
          {byDay(past, (entry) => entry.at).map(({ day, entries: own }) => (
            <section className={styles.section} key={day}>
              <h3>{day}</h3>
              {own.map((entry) => (
                <EntryRow entry={entry} key={`${entry.kind}:${entry.id}`} />
              ))}
            </section>
          ))}
          <More
            {...list}
            count={entries.length}
            empty={t("globalAssistant.activity.empty")}
            reload={() => Promise.all([list.reload(), loadTasks()])}
          />
        </>
      )}
    </>
  );
}
