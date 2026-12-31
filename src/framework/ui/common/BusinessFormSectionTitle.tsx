/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { QuestionCircleOutlined } from "@ant-design/icons";
import { Tooltip } from "antd";
import styles from "./BusinessFormModal.module.css";

export function BusinessFormSectionTitle({ title, hint }: { title: string; hint?: string }) {
  return (
    <h3 className={styles.sectionTitle}>
      {title}
      {hint && (
        <Tooltip title={hint} trigger={["hover", "focus", "click"]}>
          <span className={styles.helpIcon} tabIndex={0} aria-label={hint}>
            <QuestionCircleOutlined aria-hidden="true" />
          </span>
        </Tooltip>
      )}
    </h3>
  );
}
