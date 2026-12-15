/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useTranslation } from "react-i18next";
import { transformNumberLiteralJSONRequest } from "@/framework/request/precision-safe-json";
import type { SqlViewPreview } from "../types/data-catalog";
import styles from "../scenes/ViewEditorScene.module.css";

export function LogicalViewPreviewRows({
  preview,
  label,
  emptyMessage,
}: {
  preview: SqlViewPreview;
  label?: string;
  emptyMessage?: string;
}) {
  const { t } = useTranslation();
  const title = label ?? t("dataCatalog.viewEditor.sqlResult");
  return (
    <div className={styles.tableScroll} role="region" aria-label={title} tabIndex={0}>
      <table className={styles.sqlPreviewTable}>
        <caption>{title}</caption>
        <thead>
          <tr>
            {preview.schema.map((field) => (
              <th scope="col" key={field.name}>
                {field.name} ({field.type})
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {preview.rows.map((row, index) => (
            <tr key={index}>
              {preview.schema.map((field) => (
                <td key={field.name}>
                  {!Object.hasOwn(row, field.name)
                    ? t("dataCatalog.preview.fieldNotReturned")
                    : row[field.name] === null
                      ? "NULL"
                      : transformNumberLiteralJSONRequest(row[field.name])}
                </td>
              ))}
            </tr>
          ))}
        </tbody>
      </table>
      {preview.rows.length === 0 && (
        <p role="status">{emptyMessage ?? t("dataCatalog.viewEditor.sqlNoRows")}</p>
      )}
    </div>
  );
}
