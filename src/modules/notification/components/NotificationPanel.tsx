/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import {
  ArrowLeftOutlined,
  DownOutlined,
  MoreOutlined,
  RightOutlined,
  SearchOutlined,
  SettingOutlined,
} from "@ant-design/icons";
import { Button, Dropdown, Input, Popconfirm, Segmented, Select, Spin, Tag } from "antd";
import type { MenuProps } from "antd";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { useNavigate } from "react-router-dom";

import { useAppServices } from "@/framework/context/use-app-services";
import { foldNotifications } from "@/modules/notification/lib/fold";
import {
  notificationActionLabel,
  notificationKindName,
  notificationSources,
  notificationTitle,
} from "@/modules/notification/lib/notification-text";
import { daysLeft, timeAgo } from "@/modules/notification/lib/time";
import {
  deleteNotifications,
  emptyNotificationTrash,
  listNotifications,
  markAllNotificationsRead,
  markNotificationsRead,
  markNotificationsSeen,
  markNotificationsUnread,
  purgeNotifications,
  restoreNotifications,
} from "@/modules/notification/services/notification.service";
import type {
  AppNotification,
  NotificationAction,
  NotificationFilter,
  NotificationSearch,
} from "@/modules/notification/types/notification";

import styles from "./NotificationPanel.module.css";
import { NotificationSettings } from "./NotificationSettings";

export type NotificationPanelProps = {
  /** Pending todos; null leaves out the todo entry (community builds, or the count failed). */
  todoCount: number | null;
  todoPath: string;
  /** What the todo entry does instead of going to todoPath. */
  onOpenTodo?: () => void;
  /** Whether bkn-notify answers; without it the panel shows only the todo entry. */
  notificationsAvailable: boolean;
  unreadCount: number | null;
  /** Changes after each poll while the panel is open, to reload the first page. */
  pollTick: number;
  /** The panel changed notifications; the bell reads the counts again. */
  onChanged: () => void;
  /** The panel navigates away; the bell closes it. */
  onNavigate: () => void;
  /** See NotificationBell. */
  onOpenLink?: (link: string) => boolean;
};

/** Only in-app paths are followed; the service enforces the same rule on publish. */
function inAppPath(link: string | null | undefined): link is string {
  return typeof link === "string" && link.startsWith("/") && !link.startsWith("//");
}

/** How long typing pauses before the list is searched. */
const searchDelayMs = 300;

function olderThan(id: string, other: string) {
  return BigInt(id) < BigInt(other);
}

export function NotificationPanel({
  todoCount,
  todoPath,
  onOpenTodo,
  notificationsAvailable,
  unreadCount,
  pollTick,
  onChanged,
  onNavigate,
  onOpenLink,
}: NotificationPanelProps) {
  const { i18n, t } = useTranslation();
  const { message } = useAppServices();
  const navigate = useNavigate();
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [filter, setFilter] = useState<NotificationFilter>("all");
  const [entries, setEntries] = useState<AppNotification[]>([]);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadingMore, setLoadingMore] = useState(false);
  const [failed, setFailed] = useState(false);
  const [expanded, setExpanded] = useState<Set<string>>(() => new Set());
  const [keywordInput, setKeywordInput] = useState("");
  const [keyword, setKeyword] = useState("");
  const [source, setSource] = useState<string | undefined>(undefined);
  useEffect(() => {
    const timer = window.setTimeout(() => setKeyword(keywordInput.trim()), searchDelayMs);
    return () => window.clearTimeout(timer);
  }, [keywordInput]);
  const search = useMemo<NotificationSearch>(() => ({ keyword, source }), [keyword, source]);
  /*
    The service applies a search to the list only: marking seen, "mark all read" and emptying the
    trash act on every notification up to an id, so they would reach notifications the search hides.
    While searching, the list is not marked seen and those two buttons are hidden; they come back
    only once the page of the cleared search has replaced the matches.
  */
  const searching = keyword !== "" || source !== undefined;
  const [listedFromSearch, setListedFromSearch] = useState(false);
  const entriesRef = useRef(entries);
  useEffect(() => {
    entriesRef.current = entries;
  }, [entries]);
  const requestRef = useRef(0);

  /** Marks everything up to the newest listed notification as seen, once it is on screen. */
  const markSeen = useCallback(
    (listed: AppNotification[]) => {
      const newest = listed[0];
      if (!newest || !listed.some((item) => item.seen_at === null)) return;
      void markNotificationsSeen(newest.id)
        .then(onChanged)
        .catch(() => undefined);
    },
    [onChanged],
  );

  /** Reads the first page; keepOlder keeps older notifications already loaded below it. */
  const loadFirst = useCallback(
    async (view: NotificationFilter, keepOlder: boolean) => {
      const request = ++requestRef.current;
      if (!keepOlder) setLoading(true);
      try {
        const page = await listNotifications(view, null, undefined, search);
        if (request !== requestRef.current) return;
        const oldestListed = page.entries.at(-1)?.id;
        const older =
          keepOlder && oldestListed
            ? entriesRef.current.filter((item) => olderThan(item.id, oldestListed))
            : [];
        setEntries([...page.entries, ...older]);
        setListedFromSearch(searching);
        if (older.length === 0) setNextCursor(page.next_cursor);
        setFailed(false);
        if (view === "all" && !searching) markSeen(page.entries);
      } catch {
        if (request !== requestRef.current) return;
        if (!keepOlder) {
          setEntries([]);
          setNextCursor(null);
          setFailed(true);
        }
      } finally {
        if (request === requestRef.current) setLoading(false);
      }
    },
    [markSeen, search, searching],
  );

  useEffect(() => {
    if (!notificationsAvailable) return;
    setExpanded(new Set());
    void loadFirst(filter, false);
  }, [filter, loadFirst, notificationsAvailable]);

  // Each poll while the panel is open brings in new notifications and closed reminders.
  useEffect(() => {
    if (pollTick === 0 || !notificationsAvailable) return;
    void loadFirst(filter, true);
    // Only a new poll reloads; a filter change has its own load above.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [pollTick]);

  const loadMore = async () => {
    if (!nextCursor) return;
    setLoadingMore(true);
    const request = requestRef.current;
    try {
      const page = await listNotifications(filter, nextCursor, undefined, search);
      if (request !== requestRef.current) return;
      setEntries((current) => [...current, ...page.entries]);
      setNextCursor(page.next_cursor);
    } catch {
      message.error(t("notificationCenter.loadFailed"));
    } finally {
      setLoadingMore(false);
    }
  };

  /** Applies a change to the listed notifications, then tells the bell. */
  const run = async (
    change: () => Promise<unknown>,
    update: (items: AppNotification[]) => AppNotification[],
  ) => {
    try {
      await change();
      setEntries(update);
      onChanged();
    } catch {
      message.error(t("notificationCenter.actionFailed"));
    }
  };

  const stamp = () => new Date().toISOString();
  const ids = (items: AppNotification[]) => new Set(items.map((item) => item.id));

  const markRead = (items: AppNotification[]) => {
    const unread = items.filter((item) => item.read_at === null);
    if (unread.length === 0) return Promise.resolve();
    const wanted = ids(unread);
    return run(
      () => markNotificationsRead(unread.map((item) => item.id)),
      (current) =>
        current.map((item) =>
          wanted.has(item.id)
            ? { ...item, read_at: stamp(), seen_at: item.seen_at ?? stamp() }
            : item,
        ),
    );
  };

  const markUnread = (item: AppNotification) =>
    run(
      () => markNotificationsUnread([item.id]),
      (current) =>
        current.map((entry) => (entry.id === item.id ? { ...entry, read_at: null } : entry)),
    );

  /** Deleting, restoring or purging takes the notifications out of the current view. */
  const remove = (items: AppNotification[], change: (ids: string[]) => Promise<number>) => {
    const wanted = ids(items);
    return run(
      () => change(items.map((item) => item.id)),
      (current) => current.filter((item) => !wanted.has(item.id)),
    );
  };

  const markAllRead = () => {
    const newest = entries[0];
    if (!newest) return;
    void run(
      () => markAllNotificationsRead(newest.id),
      (current) =>
        current.map((item) =>
          item.read_at === null
            ? { ...item, read_at: stamp(), seen_at: item.seen_at ?? stamp() }
            : item,
        ),
    );
  };

  const emptyTrash = () =>
    run(
      () => emptyNotificationTrash(),
      () => [],
    ).then(() => setNextCursor(null));

  const follow = (item: AppNotification, link: string | null | undefined) => {
    void (item.read_at === null && item.deleted_at === null ? markRead([item]) : Promise.resolve());
    if (!inAppPath(link)) return;
    onNavigate();
    if (!onOpenLink?.(link)) void navigate(link);
  };

  const rows = useMemo(
    () =>
      filter === "trash"
        ? entries.map((n) => ({ type: "single" as const, notification: n }))
        : foldNotifications(entries),
    [entries, filter],
  );

  const itemMenu = (item: AppNotification): MenuProps["items"] =>
    filter === "trash"
      ? [{ key: "restore", label: t("notificationCenter.restore") }]
      : [
          item.read_at === null
            ? { key: "read", label: t("notificationCenter.markRead") }
            : {
                key: "unread",
                label: t("notificationCenter.markUnread"),
                disabled: item.closed_at !== null,
              },
          { key: "delete", danger: true, label: t("notificationCenter.delete") },
        ];

  const onItemMenu = (item: AppNotification, key: string) => {
    if (key === "read") void markRead([item]);
    if (key === "unread") void markUnread(item);
    if (key === "delete") void remove([item], deleteNotifications);
    if (key === "restore") void remove([item], restoreNotifications);
  };

  const renderActions = (item: AppNotification) => {
    if (item.deleted_at !== null) {
      const left = daysLeft(item.expire_at);
      return left === null ? null : (
        <span className={styles.expiry}>
          {left < 1
            ? t("notificationCenter.deletesSoon")
            : t("notificationCenter.deletesIn", { count: left })}
        </span>
      );
    }
    if (item.closed_at !== null) {
      return <Tag className={styles.handled}>{t("notificationCenter.handled")}</Tag>;
    }
    const actions = item.actions
      .filter((action: NotificationAction) => inAppPath(action.link))
      .slice(0, 2);
    if (actions.length === 0) return null;
    return (
      <div className={styles.actions}>
        {actions.map((action, index) => (
          <Button
            key={action.id}
            onClick={(event) => {
              event.stopPropagation();
              follow(item, action.link);
            }}
            size="small"
            type={index === 0 ? "primary" : "default"}
          >
            {notificationActionLabel(i18n, item, action)}
          </Button>
        ))}
      </div>
    );
  };

  const renderItem = (item: AppNotification, nested = false) => {
    const unread = item.read_at === null && item.deleted_at === null;
    const title = notificationTitle(i18n, item);
    const link = item.link ?? item.actions[0]?.link;
    return (
      <li className={`${styles.item} ${nested ? styles.nested : ""}`} key={item.id}>
        <div
          aria-label={title}
          className={styles.itemBody}
          onClick={() => {
            if (item.deleted_at === null) follow(item, link);
          }}
          onKeyDown={(event) => {
            if ((event.key === "Enter" || event.key === " ") && item.deleted_at === null) {
              event.preventDefault();
              follow(item, link);
            }
          }}
          role="button"
          tabIndex={0}
        >
          <span aria-hidden className={unread ? styles.unreadDot : styles.readDot} />
          <div className={styles.itemMain}>
            <div className={unread ? styles.titleUnread : styles.title}>{title}</div>
            <div className={styles.meta}>
              <time dateTime={item.created_at}>{timeAgo(item.created_at, i18n.language)}</time>
              {(item.repeat_count ?? 1) > 1 ? (
                <span className={styles.repeat}>
                  {t("notificationCenter.repeated", { count: item.repeat_count })}
                </span>
              ) : null}
            </div>
            {renderActions(item)}
          </div>
        </div>
        <div className={styles.itemTools}>
          {filter === "trash" ? (
            <Popconfirm
              cancelText={t("notificationCenter.cancel")}
              description={t("notificationCenter.purgeConfirmContent")}
              okButtonProps={{ danger: true }}
              okText={t("notificationCenter.confirm")}
              onConfirm={() => void remove([item], purgeNotifications)}
              title={t("notificationCenter.purgeConfirmTitle")}
            >
              <Button size="small" type="text">
                {t("notificationCenter.purge")}
              </Button>
            </Popconfirm>
          ) : null}
          <Dropdown
            menu={{ items: itemMenu(item), onClick: ({ key }) => onItemMenu(item, key) }}
            trigger={["click"]}
          >
            <Button
              aria-label={t("notificationCenter.more")}
              icon={<MoreOutlined />}
              size="small"
              type="text"
            />
          </Dropdown>
        </div>
      </li>
    );
  };

  const renderGroup = (key: string, kind: string, items: AppNotification[]) => {
    const open = items.some((item) => expanded.has(item.id));
    const name = notificationKindName(i18n, kind) ?? notificationTitle(i18n, items[0]);
    const toggle = () =>
      setExpanded((current) => {
        const next = new Set(current);
        for (const item of items) {
          if (open) next.delete(item.id);
          else next.add(item.id);
        }
        return next;
      });
    return (
      <li className={styles.group} key={key}>
        <div className={styles.groupHeader}>
          <button
            aria-expanded={open}
            className={styles.groupToggle}
            onClick={toggle}
            type="button"
          >
            {open ? <DownOutlined aria-hidden /> : <RightOutlined aria-hidden />}
            <span className={styles.title}>
              {t("notificationCenter.group", { count: items.length, name })}
            </span>
          </button>
          <Dropdown
            menu={{
              items: [{ danger: true, key: "delete", label: t("notificationCenter.groupDelete") }],
              onClick: ({ key }) => {
                if (key === "delete") void remove(items, deleteNotifications);
              },
            }}
            trigger={["click"]}
          >
            <Button
              aria-label={t("notificationCenter.more")}
              icon={<MoreOutlined />}
              size="small"
              type="text"
            />
          </Dropdown>
        </div>
        {open ? (
          <ul className={styles.groupItems}>{items.map((item) => renderItem(item, true))}</ul>
        ) : null}
      </li>
    );
  };

  const renderList = () => {
    if (loading) {
      return (
        <div className={styles.state}>
          <Spin size="small" />
        </div>
      );
    }
    if (failed) {
      return (
        <div className={styles.state}>
          <span>{t("notificationCenter.loadFailed")}</span>
          <Button onClick={() => void loadFirst(filter, false)} size="small" type="link">
            {t("notificationCenter.retry")}
          </Button>
        </div>
      );
    }
    if (entries.length === 0) {
      return (
        <div className={styles.state}>
          {searching ? t("notificationCenter.noMatches") : t(`notificationCenter.empty.${filter}`)}
        </div>
      );
    }
    return (
      <>
        <ul className={styles.list}>
          {rows.map((row) =>
            row.type === "group"
              ? renderGroup(row.key, row.kind, row.notifications)
              : renderItem(row.notification),
          )}
        </ul>
        {nextCursor ? (
          <div className={styles.more}>
            <Button loading={loadingMore} onClick={() => void loadMore()} size="small" type="link">
              {t("notificationCenter.loadMore")}
            </Button>
          </div>
        ) : null}
      </>
    );
  };

  /** The batch buttons act up to the newest listed id: only on a whole view, loaded. */
  const batchActions = notificationsAvailable && !loading && !searching && !listedFromSearch;

  if (settingsOpen) {
    return (
      <div className={styles.panel}>
        <div className={styles.header}>
          <Button
            aria-label={t("notificationCenter.settings.back")}
            icon={<ArrowLeftOutlined />}
            onClick={() => setSettingsOpen(false)}
            size="small"
            title={t("notificationCenter.settings.back")}
            type="text"
          />
          <strong>{t("notificationCenter.settings.title")}</strong>
        </div>
        <NotificationSettings />
      </div>
    );
  }

  return (
    <div className={styles.panel}>
      <div className={styles.header}>
        <strong>{t("notificationCenter.title")}</strong>
        {batchActions && filter !== "trash" && entries.some((item) => item.read_at === null) ? (
          <Button onClick={markAllRead} size="small" type="link">
            {t("notificationCenter.markAllRead")}
          </Button>
        ) : null}
        {batchActions && filter === "trash" && entries.length > 0 ? (
          <Popconfirm
            cancelText={t("notificationCenter.cancel")}
            description={t("notificationCenter.emptyTrashConfirmContent")}
            okButtonProps={{ danger: true }}
            okText={t("notificationCenter.confirm")}
            onConfirm={() => void emptyTrash()}
            title={t("notificationCenter.emptyTrashConfirmTitle")}
          >
            <Button danger size="small" type="link">
              {t("notificationCenter.emptyTrash")}
            </Button>
          </Popconfirm>
        ) : null}
        {notificationsAvailable ? (
          <Button
            aria-label={t("notificationCenter.settings.title")}
            icon={<SettingOutlined />}
            onClick={() => setSettingsOpen(true)}
            size="small"
            title={t("notificationCenter.settings.title")}
            type="text"
          />
        ) : null}
      </div>

      {todoCount !== null ? (
        <button
          className={todoCount > 0 ? `${styles.todo} ${styles.todoPending}` : styles.todo}
          onClick={() => {
            onNavigate();
            if (onOpenTodo) {
              onOpenTodo();
            } else {
              void navigate(todoPath);
            }
          }}
          type="button"
        >
          <span>{t("notificationCenter.todo", { count: todoCount })}</span>
          <RightOutlined aria-hidden />
        </button>
      ) : null}

      {notificationsAvailable ? (
        <>
          <Segmented<NotificationFilter>
            block
            className={styles.filters}
            onChange={setFilter}
            options={[
              { label: t("notificationCenter.filters.all"), value: "all" },
              {
                label:
                  unreadCount && unreadCount > 0
                    ? `${t("notificationCenter.filters.unread")} ${unreadCount > 99 ? "99+" : unreadCount}`
                    : t("notificationCenter.filters.unread"),
                value: "unread",
              },
              { label: t("notificationCenter.filters.trash"), value: "trash" },
            ]}
            value={filter}
          />
          <div className={styles.search}>
            <Input
              allowClear
              aria-label={t("notificationCenter.search")}
              className={styles.keyword}
              maxLength={100}
              onChange={(event) => setKeywordInput(event.target.value)}
              placeholder={t("notificationCenter.searchPlaceholder")}
              prefix={<SearchOutlined aria-hidden />}
              size="small"
              value={keywordInput}
            />
            <Select<string>
              allowClear
              aria-label={t("notificationCenter.source")}
              className={styles.source}
              onChange={(value) => setSource(value ?? undefined)}
              options={notificationSources(i18n)}
              placeholder={t("notificationCenter.allSources")}
              popupMatchSelectWidth={false}
              size="small"
              value={source}
            />
          </div>
          <div className={styles.body}>{renderList()}</div>
        </>
      ) : null}
    </div>
  );
}
