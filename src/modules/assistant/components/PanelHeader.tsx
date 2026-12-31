/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Popover } from "antd";
import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";

import { chatStore, startThread } from "@/modules/assistant/lib/chat-store";
import { goBack, hidePanel, openView, panelStore } from "@/modules/assistant/lib/panel-store";
import { useTask, useWaitingCount } from "@/modules/assistant/lib/tasks-store";
import { useAssistantPlace } from "@/shared/assistant";
import { Icon, Mark, type IconName } from "@/shared/assistant/kit";

import { ThreadList } from "./chat/ThreadList";
import { Usage } from "./chat/Usage";
import styles from "./panel.module.css";

/** How many things wait for the user, or nothing. */
export function WaitingCount() {
  const count = useWaitingCount();
  return count ? <span className={styles.count}>{count > 99 ? "99+" : count}</span> : null;
}

function IconButton({
  icon,
  label,
  onClick,
}: {
  icon: IconName;
  label: string;
  onClick: () => void;
}) {
  return (
    <button
      aria-label={label}
      className={styles.icon}
      onClick={onClick}
      title={label}
      type="button"
    >
      <Icon name={icon} size={17} />
    </button>
  );
}

/** What the conversation is about, and the way to the others. */
function ThreadTitle() {
  const { t } = useTranslation();
  const { items, title } = chatStore.use();
  const [open, setOpen] = useState(false);
  return (
    <Popover
      arrow={false}
      content={
        <div className={styles.pop}>
          <ThreadList onPick={() => setOpen(false)} />
        </div>
      }
      destroyOnHidden
      onOpenChange={setOpen}
      open={open}
      placement="bottomLeft"
      trigger="click"
    >
      <button aria-expanded={open} className={styles.title} type="button">
        {items.length ? <Mark size={20} /> : null}
        <span>{title || t("globalAssistant.chat.new")}</span>
        <Icon name="chevron" size={14} />
      </button>
    </Popover>
  );
}

function SubTitle({ children }: { children: ReactNode }) {
  return (
    <button className={styles.title} onClick={goBack} type="button">
      <Icon name="back" size={18} />
      <span>{children}</span>
    </button>
  );
}

export function PanelHeader() {
  const { t } = useTranslation();
  const placed = Boolean(useAssistantPlace());
  const { focus, view, wide } = panelStore.use();
  const { totals } = chatStore.use();
  const task = useTask(view === "task" ? focus?.id : undefined);

  return (
    <header className={styles.header}>
      {view === "chat" ? (
        <>
          <ThreadTitle />
          {totals ? <Usage usage={totals} /> : null}
          <button className={styles.icon} onClick={() => openView("activity")} type="button">
            {t("globalAssistant.views.activity")}
            <WaitingCount />
          </button>
          <IconButton icon="newChat" label={t("globalAssistant.chat.new")} onClick={startThread} />
        </>
      ) : (
        <SubTitle>{task?.title ?? t(`globalAssistant.views.${view}`)}</SubTitle>
      )}
      {view === "settings" ? null : (
        <IconButton
          icon="settings"
          label={t("globalAssistant.views.settings")}
          onClick={() => openView("settings")}
        />
      )}
      {placed ? null : (
        <>
          <IconButton
            icon={wide ? "collapse" : "expand"}
            label={t(`globalAssistant.${wide ? "narrow" : "widen"}`)}
            onClick={() => panelStore.set({ wide: !wide })}
          />
          <IconButton icon="hide" label={t("globalAssistant.hide")} onClick={hidePanel} />
        </>
      )}
    </header>
  );
}
