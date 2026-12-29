/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { formatList } from "@/framework/i18n/format";
import { useAssistantAgents } from "@/shared/assistant";

import type { ToolCall } from "./chat-reducer";

/** The step in which an assistant of the page works; what it does comes as steps of its own. */
export const ASK_AGENT = "ask_agent";

/** What a step does, in the user's words. */
export function useStepName() {
  const { t } = useTranslation();
  const agents = useAssistantAgents();
  return ({ name, args }: Pick<ToolCall, "name" | "args">) => {
    if (name === ASK_AGENT) {
      const { agent } = (args ?? {}) as { agent?: string };
      const known = agents.find(({ id }) => id === agent)?.name;
      return known
        ? t("globalAssistant.chat.asking", { name: known })
        : t("globalAssistant.chat.thinking");
    }
    // An assistant of a page may say what it does in words of its own.
    if (!/^[\w.-]+$/.test(name)) return name;
    const step = t(`globalAssistant.tools.${name}`, {
      defaultValue: t("globalAssistant.tools.other"),
    });
    const titles =
      name === "dispatch_subagents"
        ? (args as { runs?: { title?: string }[] } | null)?.runs?.flatMap((one) => one.title ?? [])
        : undefined;
    return titles?.length ? `${step}: ${formatList(titles)}` : step;
  };
}
