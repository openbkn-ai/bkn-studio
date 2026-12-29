/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Tooltip } from "antd";
import { useTranslation } from "react-i18next";

import { settingsStore } from "@/modules/assistant/lib/settings-store";
import { usageNumbers } from "@/modules/assistant/lib/usage-numbers";
import type { Task } from "@/modules/assistant/types/assistant";

import panel from "../panel.module.css";

type Tokens = Parameters<typeof usageNumbers>[0];

/** What it cost in one number; the parts of it on hover. */
export function Usage({ usage }: { usage: Tokens }) {
  const { t } = useTranslation();
  const { settings } = settingsStore.use();
  if (settings?.show_usage === false || !(usage.input_tokens || usage.output_tokens)) return null;
  const numbers = usageNumbers(usage);
  return (
    <Tooltip title={t("globalAssistant.chat.usage", numbers)}>
      <span className={panel.aside}>{t("globalAssistant.chat.usageShort", numbers)}</span>
    </Tooltip>
  );
}

/** What tasks cost together. Those that are not the work of an Agent cost nothing. */
export function TaskUsage({ tasks }: { tasks: Task[] }) {
  const sum = (key: keyof Task["usage"]) =>
    tasks.reduce((total, task) => total + (task.usage?.[key] ?? 0), 0);
  return (
    <Usage
      usage={{
        input_tokens: sum("input_tokens"),
        cached_tokens: sum("cached_tokens"),
        output_tokens: sum("output_tokens"),
      }}
    />
  );
}
