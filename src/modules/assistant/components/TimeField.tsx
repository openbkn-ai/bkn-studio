/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { DatePicker, Input, Select, TimePicker } from "antd";
import dayjs from "dayjs";
import { useTranslation } from "react-i18next";

import { formatDateTime } from "@/framework/i18n/format";
import { readCron, writeCron, type Repeat } from "@/modules/assistant/lib/cron";

import styles from "./panel.module.css";

const TIME = "HH:mm";
// January 1st, 2023 was a Sunday.
const WEEKDAYS = [1, 2, 3, 4, 5, 6, 0].map((value) => ({
  value,
  day: new Date(2023, 0, 1 + value),
}));
const DAYS = Array.from({ length: 31 }, (_, index) => ({ value: index + 1, label: index + 1 }));

/** When a schedule runs: once at a moment, or again and again. */
export function TimeField({
  field,
  onChange,
  value,
}: {
  field: "cron" | "run_at";
  onChange: (value: string) => void;
  value: string;
}) {
  const { t } = useTranslation();
  if (field === "run_at") {
    return (
      <DatePicker
        allowClear={false}
        aria-label={t("globalAssistant.approval.fields.run_at")}
        format={`YYYY-MM-DD ${TIME}`}
        minDate={dayjs()}
        onChange={(next) => onChange(next.format(`YYYY-MM-DDT${TIME}`))}
        showTime={{ format: TIME }}
        value={dayjs(value)}
      />
    );
  }
  const repeat = readCron(value);
  if (!repeat) return <Input onChange={(event) => onChange(event.target.value)} value={value} />;
  const change = (part: Partial<Repeat>) => onChange(writeCron({ ...repeat, ...part }));
  return (
    <div className={styles.times}>
      <Select
        aria-label={t("globalAssistant.approval.fields.cron")}
        onChange={(every: Repeat["every"]) => change({ every, days: every === "day" ? [] : [1] })}
        options={(["day", "week", "month"] as const).map((every) => ({
          value: every,
          label: t(`globalAssistant.approval.every.${every}`),
        }))}
        value={repeat.every}
      />
      {repeat.every === "week" ? (
        <Select
          aria-label={t("globalAssistant.approval.weekdays")}
          mode="multiple"
          onChange={(days: number[]) => (days.length ? change({ days }) : undefined)}
          options={WEEKDAYS.map(({ value, day }) => ({
            value,
            label: formatDateTime(day, { weekday: "short" }),
          }))}
          value={repeat.days}
        />
      ) : null}
      {repeat.every === "month" ? (
        <Select
          aria-label={t("globalAssistant.approval.dayOfMonth")}
          onChange={(day: number) => change({ days: [day] })}
          options={DAYS}
          value={repeat.days[0]}
        />
      ) : null}
      <TimePicker
        allowClear={false}
        aria-label={t("globalAssistant.approval.time")}
        format={TIME}
        needConfirm={false}
        onChange={(next) => change({ at: next.format(TIME) })}
        value={dayjs(`2023-01-01T${repeat.at}`)}
      />
    </div>
  );
}
