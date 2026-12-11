/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useId } from "react";
import { useTranslation } from "react-i18next";

import { writeTextToClipboard } from "@/framework/compat/clipboard";
import { useAppServices } from "@/framework/context/use-app-services";
import { AppButton } from "@/framework/ui/common/AppButton";
import { sqlResourceReference } from "@/modules/data-catalog/lib/view-query-source";

import styles from "../scenes/ViewEditorScene.module.css";

export function SqlQuerySourceIdentity({
  id,
  name,
  sourceIdentifier,
}: {
  id: string;
  name?: string;
  sourceIdentifier?: string;
}) {
  const { t } = useTranslation();
  const { message } = useAppServices();
  const referenceId = useId();
  const reference = sqlResourceReference(id);

  function copyReference() {
    void writeTextToClipboard(reference)
      .then(() => message.success(t("common.copySuccess")))
      .catch(() => message.error(t("common.copyFailed")));
  }

  return (
    <div className={styles.sqlSourceIdentity}>
      {name && <strong>{name}</strong>}
      <span className={styles.sqlSourceReference}>
        {sourceIdentifier && sourceIdentifier !== name && <small>{sourceIdentifier}</small>}
        <code id={referenceId}>{reference}</code>
        <AppButton
          aria-describedby={referenceId}
          htmlType="button"
          onClick={copyReference}
          size="small"
          type="link"
        >
          {t("dataCatalog.viewEditor.sqlCopyReference")}
        </AppButton>
      </span>
    </div>
  );
}
