/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useEffect, useRef } from "react";
import { useTranslation } from "react-i18next";

import { chatStore } from "@/modules/assistant/lib/chat-store";
import { panelStore, togglePanel, usePanelShown } from "@/modules/assistant/lib/panel-store";
import { loadSummary, useWaitingCount } from "@/modules/assistant/lib/tasks-store";
import { Mark } from "@/shared/assistant/kit";

import styles from "./panel.module.css";

/** The way in, in the top bar. That something waits shows in the mark: the number is the bell's. */
export function AssistantButton() {
  const { t } = useTranslation();
  const { open, view } = panelStore.use();
  const shown = usePanelShown();
  const { running } = chatStore.use();
  const waiting = useWaitingCount();
  const button = useRef<HTMLButtonElement>(null);

  // An answer that stops may wait for the user, and one that goes on waits no more.
  useEffect(() => {
    void loadSummary();
  }, [running]);

  // The panel starts where the top bar ends, and that one has one line or two.
  useEffect(() => {
    const bar = button.current?.closest<HTMLElement>(".console-topbar");
    if (!open || !bar) return;
    const { style } = document.documentElement;
    const watch = new ResizeObserver(() =>
      style.setProperty("--console-topbar-height", `${bar.offsetHeight}px`),
    );
    watch.observe(bar);
    return () => {
      watch.disconnect();
      style.removeProperty("--console-topbar-height");
    };
  }, [open]);

  const label = waiting
    ? t("globalAssistant.buttonWaiting", { count: waiting })
    : t("globalAssistant.title");

  return (
    <button
      aria-expanded={shown}
      aria-label={label}
      className={waiting ? `${styles.launch} ${styles.waiting}` : styles.launch}
      onClick={togglePanel}
      ref={button}
      title={waiting ? label : t("globalAssistant.shortcut")}
      type="button"
    >
      {/* While the conversation is in sight, the answer there tells that it works. */}
      <Mark calls={waiting > 0} size={22} working={running && !(shown && view === "chat")} />
    </button>
  );
}
