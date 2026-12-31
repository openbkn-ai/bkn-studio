/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";

import { StateIcon } from "@/shared/assistant/kit";

import styles from "./panel.module.css";
import { ReadError } from "./ReadError";

/** The foot of a list: still reading, not readable, nothing there, or more to read. */
export function More({
  count,
  loading,
  error,
  reload,
  more,
  empty,
}: {
  count: number;
  loading: boolean;
  error?: unknown;
  reload: () => unknown;
  more?: () => void;
  empty: string;
}) {
  const { t } = useTranslation();
  if (loading) return <StateIcon state="running" />;
  if (error) return <ReadError error={error} onRetry={count && more ? more : reload} />;
  if (!count) return <p className={styles.quiet}>{empty}</p>;
  return more ? (
    <button className={styles.link} onClick={more} type="button">
      {t("globalAssistant.more")}
    </button>
  ) : null;
}
