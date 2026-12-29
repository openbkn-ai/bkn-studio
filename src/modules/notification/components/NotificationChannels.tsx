/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Button, Segmented, Spin } from "antd";
import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";

import { useAppServices } from "@/framework/context/use-app-services";
import {
  getNotificationChannels,
  setNotificationChannel,
} from "@/modules/notification/services/notification.service";
import type {
  NotificationChannel,
  NotificationChannelMode,
} from "@/modules/notification/types/notification";

import styles from "./NotificationPanel.module.css";

const modes: NotificationChannelMode[] = ["off", "todo", "all"];

/** What each channel outside the platform repeats, read when it appears and saved at once. */
export function NotificationChannels() {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const [channels, setChannels] = useState<NotificationChannel[] | null>(null);
  const [failed, setFailed] = useState(false);
  const [saving, setSaving] = useState(false);

  const load = useCallback(() => {
    setChannels(null);
    setFailed(false);
    void getNotificationChannels()
      .then(setChannels)
      .catch(() => setFailed(true));
  }, []);

  useEffect(load, [load]);

  const change = async (channel: NotificationChannel["channel"], mode: NotificationChannelMode) => {
    setSaving(true);
    try {
      setChannels(await setNotificationChannel(channel, mode));
    } catch {
      message.error(t("notificationCenter.actionFailed"));
    } finally {
      setSaving(false);
    }
  };

  if (failed) {
    return (
      <div className={styles.state}>
        <span>{t("notificationCenter.settings.loadFailed")}</span>
        <Button onClick={load} size="small" type="link">
          {t("notificationCenter.retry")}
        </Button>
      </div>
    );
  }
  if (!channels) {
    return (
      <div className={styles.state}>
        <Spin size="small" />
      </div>
    );
  }
  const offered = channels.filter((entry) => entry.reason !== "not_configured");
  if (!offered.length) {
    return <div className={styles.state}>{t("notificationCenter.settings.noChannels")}</div>;
  }
  return (
    <ul className={styles.list}>
      {offered.map((entry) => {
        const name = t(`notificationCenter.settings.channels.${entry.channel}`);
        return (
          <li className={styles.channel} key={entry.channel}>
            <div>
              <div>{name}</div>
              {!entry.available && entry.reason ? (
                <div className={styles.channelReason}>
                  {t(`notificationCenter.settings.reasons.${entry.reason}`)}
                </div>
              ) : null}
            </div>
            <Segmented<NotificationChannelMode>
              aria-label={name}
              disabled={saving || (!entry.available && entry.mode === "off")}
              onChange={(mode) => void change(entry.channel, mode)}
              options={modes.map((mode) => ({
                disabled: !entry.available && mode !== "off",
                label: t(`notificationCenter.settings.modes.${mode}`),
                value: mode,
              }))}
              value={entry.mode}
            />
          </li>
        );
      })}
    </ul>
  );
}
