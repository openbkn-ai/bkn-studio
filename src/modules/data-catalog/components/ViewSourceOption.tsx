/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Tag } from "antd";
import { useTranslation } from "react-i18next";

import type { CatalogResource } from "../types/data-catalog";
import styles from "../scenes/ViewEditorScene.module.css";

type SourceIdentity = Pick<CatalogResource, "id" | "name" | "sourceIdentifier">;

export function ViewSourceIdentity({ source }: { source: SourceIdentity }) {
  const name = source.name || source.id;
  const identifier = source.sourceIdentifier;
  return (
    <span className={styles.sourceIdentity}>
      <strong title={name}>{name}</strong>
      {identifier && identifier !== name && <small title={identifier}>{identifier}</small>}
    </span>
  );
}

export function ViewSourceOption({
  source,
  disabled,
}: {
  source: SourceIdentity & Pick<CatalogResource, "category">;
  disabled?: boolean;
}) {
  const { t } = useTranslation();
  return (
    <div
      className={
        disabled ? `${styles.sourceOption} ${styles.sourceOptionDisabled}` : styles.sourceOption
      }
    >
      <ViewSourceIdentity source={source} />
      <Tag>{t(`dataCatalog.categories.${source.category}`)}</Tag>
      {disabled && <small>{t("dataCatalog.viewEditor.sourceBlocked")}</small>}
    </div>
  );
}
