/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Segmented, Table, Tooltip } from "antd";
import { useState } from "react";
import { useTranslation } from "react-i18next";

import { formatNumber } from "@/framework/i18n/format";
import { useLoaded } from "@/modules/assistant/lib/use-loaded";
import { tokens, usageNumbers } from "@/modules/assistant/lib/usage-numbers";
import { getUsage } from "@/modules/assistant/services/assistant.service";
import { Fold } from "@/shared/assistant/kit";

import styles from "../panel.module.css";
import { ReadError } from "../ReadError";

type Group = "day" | "source" | "model";

/** How much of the day's allowance is gone, and on request where it went. */
export function Usage() {
  const { t } = useTranslation();
  const [group, setGroup] = useState<Group>("day");
  const { data, loading, error, reload } = useLoaded(() => getUsage(group), group);
  if (!data) return error ? <ReadError error={error} onRetry={reload} /> : null;

  const limit = data.daily_limit;
  const share = limit ? Math.min(1, limit.used / limit.limit) : 0;
  const number = (key: "input_tokens" | "cached_tokens" | "output_tokens") => ({
    title: t(`globalAssistant.usage.${key}`),
    dataIndex: key,
    align: "right" as const,
    render: (value: number) => <span title={formatNumber(value)}>{tokens(value)}</span>,
  });

  return (
    <>
      {limit ? (
        <>
          <div className={styles.meter}>
            <i style={{ width: `${share * 100}%` }} />
          </div>
          <div className={styles.spread}>
            <span>{t("globalAssistant.usage.today", { share: Math.round(share * 100) })}</span>
            <span>{t("globalAssistant.usage.left", { left: tokens(limit.left) })}</span>
          </div>
        </>
      ) : null}
      <p className={styles.quiet}>
        {t("globalAssistant.usage.since", { from: data.from, ...usageNumbers(data.total) })}
        {data.total.cache_hit_rate === null ? null : (
          <Tooltip title={t("globalAssistant.usage.hitRateHint")}>
            <span>
              {t("globalAssistant.usage.hitRate", {
                rate: formatNumber(data.total.cache_hit_rate, {
                  style: "percent",
                  maximumFractionDigits: 0,
                }),
              })}
            </span>
          </Tooltip>
        )}
      </p>
      <Fold label={t("globalAssistant.usage.details")}>
        <Segmented
          onChange={setGroup}
          options={(["day", "source", "model"] as const).map((value) => ({
            value,
            label: t(`globalAssistant.usage.${value}`),
          }))}
          size="small"
          value={group}
        />
        <Table
          columns={[
            {
              title: t(`globalAssistant.usage.column.${group}`),
              dataIndex: group,
              render: (value: string) =>
                group === "source"
                  ? t(`globalAssistant.usage.sources.${value}`, { defaultValue: value })
                  : value,
            },
            number("input_tokens"),
            number("cached_tokens"),
            number("output_tokens"),
          ]}
          dataSource={data.entries}
          loading={loading}
          pagination={false}
          rowKey={(row) => `${row.day}:${row.source}:${row.model}`}
          scroll={{ x: true }}
          size="small"
        />
      </Fold>
    </>
  );
}
