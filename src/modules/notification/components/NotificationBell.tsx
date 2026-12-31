/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { BellOutlined } from "@ant-design/icons";
import { Badge, Popover } from "antd";
import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useSearchParams } from "react-router-dom";

import { useBellMode } from "@/modules/notification/lib/bell-mode";
import { startPoller } from "@/modules/notification/lib/poller";
import {
  NotificationsUnavailableError,
  getNotificationSummary,
  notificationsUnavailable,
} from "@/modules/notification/services/notification.service";
import type { NotificationSummary } from "@/modules/notification/types/notification";

import { NotificationPanel } from "./NotificationPanel";

export type NotificationBellProps = {
  /** Takes a link over from the router; true when it did. */
  onOpenLink?: (link: string) => boolean;
  /** Pending todos; null when this build has none or the count could not be read. */
  todoCount: number | null;
  /** Where the todo entry goes. */
  todoPath: string;
  /** What the todo entry does instead of going to todoPath, such as opening a pane on the page. */
  onOpenTodo?: () => void;
  /** Changes when the signed-in user changes, to start over. */
  userId?: string | null;
};

/**
 * The top bar's bell: it shows the pending todos plus the unread notifications as a number,
 * or as the user chose in the settings (BellMode), and it opens the panel with the todo
 * entry and the notification list. It shows while either source answers; bkn-notify answering
 * 404 or not JSON stops its polling for the page session.
 */
export function NotificationBell({
  onOpenLink,
  onOpenTodo,
  todoCount,
  todoPath,
  userId,
}: NotificationBellProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [available, setAvailable] = useState(() => !notificationsUnavailable());
  const [summary, setSummary] = useState<NotificationSummary | null>(null);
  const bellMode = useBellMode();
  const [pollTick, setPollTick] = useState(0);
  const openRef = useRef(open);
  const [params, setParams] = useSearchParams();
  const asked = params.get("notifications") === "open";

  // The daily digest links to a page with this in its address.
  useEffect(() => {
    if (!asked) return;
    setOpen(true);
    setParams(
      (now) => {
        now.delete("notifications");
        return now;
      },
      { replace: true },
    );
  }, [asked, setParams]);

  useEffect(() => {
    openRef.current = open;
  }, [open]);

  useEffect(() => {
    if (notificationsUnavailable()) return;
    setSummary(null);
    const poller = startPoller({
      run: async () => {
        try {
          const next = await getNotificationSummary();
          setSummary(next);
          if (openRef.current) setPollTick((tick) => tick + 1);
          return "continue";
        } catch (error) {
          setSummary(null);
          if (error instanceof NotificationsUnavailableError) {
            setAvailable(false);
            return "stop";
          }
          throw error;
        }
      },
    });
    return () => poller.stop();
  }, [userId]);

  const readCounts = useCallback(() => {
    void getNotificationSummary()
      .then(setSummary)
      .catch(() => undefined);
  }, []);

  if (todoCount === null && !available) return null;

  const unread = summary?.unread_non_todo_count;
  const byUnread = bellMode !== "once" && unread !== undefined;
  const count = (todoCount ?? 0) + (byUnread ? unread : (summary?.unseen_count ?? 0));
  const label =
    count > 0
      ? t(byUnread ? "notificationCenter.bellWithUnread" : "notificationCenter.bellWithCount", {
          count,
        })
      : t("notificationCenter.bell");

  return (
    <Popover
      arrow={false}
      content={
        <NotificationPanel
          notificationsAvailable={available}
          onChanged={readCounts}
          onNavigate={() => setOpen(false)}
          onOpenLink={onOpenLink}
          onOpenTodo={onOpenTodo}
          pollTick={pollTick}
          todoCount={todoCount}
          todoPath={todoPath}
          unreadCount={summary?.unread_count ?? null}
        />
      }
      destroyOnHidden
      onOpenChange={setOpen}
      open={open}
      placement="bottomRight"
      trigger="click"
    >
      <Badge count={count} dot={bellMode === "dot"} overflowCount={99} size="small">
        <button
          aria-expanded={open}
          aria-haspopup="dialog"
          aria-label={label}
          className="console-topbar-icon-button"
          title={label}
          type="button"
        >
          <BellOutlined />
        </button>
      </Badge>
    </Popover>
  );
}
