/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { failureText } from "@/modules/assistant/lib/failure-text";
import { Action } from "@/shared/assistant/kit";

import styles from "./panel.module.css";

/** In place of what could not be read: why, and another try. */
export function ReadError({ error, onRetry }: { error: unknown; onRetry: () => unknown }) {
  const { t } = useTranslation();
  return (
    <div className={styles.spread} role="alert">
      <span>{failureText(error)}</span>
      <Action onClick={() => void onRetry()} small>
        {t("globalAssistant.retry")}
      </Action>
    </div>
  );
}
