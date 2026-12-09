/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { LeftOutlined } from "@ant-design/icons";
import { Spin } from "antd";
import type { PropsWithChildren, ReactNode } from "react";
import { useTranslation } from "react-i18next";

import styles from "./KnowledgeNetworkResourceConfigShell.module.css";

type KnowledgeNetworkResourceConfigShellProps = PropsWithChildren<{
  actions?: ReactNode;
  loading?: boolean;
  onBack: () => void;
  subtitle?: string;
  title: ReactNode;
}>;

export function KnowledgeNetworkResourceConfigShell({
  actions,
  children,
  loading = false,
  onBack,
  subtitle,
  title,
}: KnowledgeNetworkResourceConfigShellProps) {
  const { t } = useTranslation();

  return (
    <section className={styles.page}>
      <header className={styles.header}>
        <button
          aria-label={t("common.back")}
          className={styles.backButton}
          onClick={onBack}
          type="button"
        >
          <LeftOutlined />
        </button>
        <div className={styles.headerText}>
          <h1 className={styles.title}>{title}</h1>
          {subtitle ? <p className={styles.subtitle}>{subtitle}</p> : null}
        </div>
        {actions ? <div className={styles.headerActions}>{actions}</div> : null}
      </header>
      <div
        aria-busy={loading || undefined}
        className={loading ? `${styles.content} ${styles.contentLoading}` : styles.content}
      >
        {loading ? <Spin /> : children}
      </div>
    </section>
  );
}
