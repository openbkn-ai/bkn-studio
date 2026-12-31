/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Segmented } from "antd";
import { useTranslation } from "react-i18next";

import {
  bellModes,
  setBellMode,
  useBellMode,
  type BellMode,
} from "@/modules/notification/lib/bell-mode";

import { NotificationChannels } from "./NotificationChannels";
import styles from "./NotificationPanel.module.css";

/** The notification settings, shown in the bell's panel and in the personal centre. */
export function NotificationSettings() {
  const { t } = useTranslation();
  const bellMode = useBellMode();
  return (
    <div className={styles.settings}>
      <section>
        <strong>{t("notificationCenter.settings.bell")}</strong>
        <p className={styles.channelReason}>
          {t(`notificationCenter.settings.bellHints.${bellMode}`)}
        </p>
        <Segmented<BellMode>
          aria-label={t("notificationCenter.settings.bell")}
          onChange={setBellMode}
          options={bellModes.map((mode) => ({
            label: t(`notificationCenter.settings.bellModes.${mode}`),
            value: mode,
          }))}
          value={bellMode}
        />
      </section>
      <section>
        <strong>{t("notificationCenter.settings.external")}</strong>
        <p className={styles.channelReason}>{t("notificationCenter.settings.sent")}</p>
        <NotificationChannels />
      </section>
    </div>
  );
}
