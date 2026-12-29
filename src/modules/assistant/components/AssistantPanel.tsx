/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { ConfigProvider } from "antd";
import { useEffect } from "react";
import { createPortal } from "react-dom";
import { useTranslation } from "react-i18next";
import { useLocation } from "react-router-dom";

import { askInPanel, restoreThread, startThread } from "@/modules/assistant/lib/chat-store";
import {
  openView,
  panelStore,
  togglePanel,
  usePanelShown,
} from "@/modules/assistant/lib/panel-store";
import { loadSettings } from "@/modules/assistant/lib/settings-store";
import { useTaskPolling } from "@/modules/assistant/lib/use-task-polling";
import { attachPanel, useAssistantPlace } from "@/shared/assistant";
import { Action } from "@/shared/assistant/kit";

import { Activity } from "./activity/Activity";
import { Chat } from "./chat/Chat";
import { ThreadList } from "./chat/ThreadList";
import styles from "./panel.module.css";
import { PanelHeader, WaitingCount } from "./PanelHeader";
import { PanelEdge } from "./PanelEdge";
import { Settings } from "./settings/Settings";
import { TaskDetail } from "./tasks/TaskDetail";

/** The conversations beside the present one, while there is room for them. */
function Rail() {
  const { t } = useTranslation();
  const { view } = panelStore.use();
  return (
    <nav aria-label={t("globalAssistant.title")} className={styles.rail}>
      <Action icon="newChat" onClick={startThread}>
        {t("globalAssistant.chat.new")}
      </Action>
      <ThreadList />
      <button
        aria-current={view === "activity"}
        className={styles.item}
        onClick={() => openView("activity")}
        type="button"
      >
        <span>{t("globalAssistant.views.activity")}</span>
        <WaitingCount />
      </button>
      <button
        aria-current={view === "settings"}
        className={styles.item}
        onClick={() => openView("settings")}
        type="button"
      >
        {t("globalAssistant.views.settings")}
      </button>
    </nav>
  );
}

function View() {
  const { focus, view } = panelStore.use();
  if (view === "chat") return <Chat />;
  return (
    <div className={styles.scroll} key={`${view}:${focus?.id ?? ""}`}>
      <div className={styles.column}>
        {view === "activity" ? <Activity /> : null}
        {view === "settings" ? <Settings /> : null}
        {view === "task" && focus ? <TaskDetail taskId={focus.id} /> : null}
      </div>
    </div>
  );
}

/** The assistant beside every page, or in the place a page has for it. */
export function AssistantPanel() {
  const { t } = useTranslation();
  const { open, wide } = panelStore.use();
  const place = useAssistantPlace();
  const shown = usePanelShown();
  useTaskPolling(shown);
  useEffect(() => {
    if (shown) void loadSettings();
  }, [shown]);

  // The conversation of this tab first: what a page asks meanwhile goes into it.
  useEffect(() => {
    void restoreThread();
    return attachPanel(askInPanel);
  }, []);

  useEffect(() => {
    const toggle = (event: KeyboardEvent) => {
      if (event.key.toLowerCase() !== "j" || !(event.metaKey || event.ctrlKey)) return;
      event.preventDefault();
      togglePanel();
    };
    window.addEventListener("keydown", toggle);
    return () => window.removeEventListener("keydown", toggle);
  }, []);

  // Whoever goes to another page wants to see it.
  const { pathname } = useLocation();
  useEffect(() => panelStore.set({ wide: false }), [pathname]);

  // `global.css` moves the page aside.
  const docked = open && !place;
  useEffect(() => {
    document.documentElement.classList.toggle("assistant-open", docked);
    return () => document.documentElement.classList.remove("assistant-open");
  }, [docked]);

  const main = (
    <ConfigProvider theme={{ token: { fontSize: 13 } }}>
      <div className={styles.main}>
        <PanelHeader />
        <View />
      </div>
    </ConfigProvider>
  );
  if (place) {
    return createPortal(
      <section aria-label={t("globalAssistant.title")} className={styles.panel}>
        {main}
      </section>,
      place.element,
    );
  }
  if (!open) return null;
  return (
    <aside
      aria-label={t("globalAssistant.title")}
      className={[styles.panel, styles.docked, wide ? styles.wide : ""].join(" ").trim()}
    >
      {wide ? <Rail /> : <PanelEdge />}
      {main}
    </aside>
  );
}
