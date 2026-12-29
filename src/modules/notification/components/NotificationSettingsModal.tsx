/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Modal } from "antd";
import { useTranslation } from "react-i18next";

import { NotificationChannels } from "./NotificationChannels";
import styles from "./NotificationPanel.module.css";

export function NotificationSettingsModal({
  onClose,
  open,
}: {
  onClose: () => void;
  open: boolean;
}) {
  const { t } = useTranslation();
  return (
    <Modal
      destroyOnHidden
      footer={null}
      onCancel={onClose}
      open={open}
      title={t("notificationCenter.settings.title")}
    >
      <strong>{t("notificationCenter.settings.external")}</strong>
      <p className={styles.channelReason}>{t("notificationCenter.settings.sent")}</p>
      <NotificationChannels />
    </Modal>
  );
}
