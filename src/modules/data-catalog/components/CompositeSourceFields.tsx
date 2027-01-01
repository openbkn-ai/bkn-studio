/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { useState } from "react";
import { useTranslation } from "react-i18next";

import { isQueryableViewSourceField } from "../lib/view-query-source";
import type { ResourceSchemaField } from "../types/data-catalog";
import { FieldIdentity } from "./FieldIdentity";
import { OutputFieldActions } from "./OutputFieldActions";
import { SourceFieldAdder } from "./SourceFieldAdder";
import styles from "./CompositeViewEditor.module.css";
import viewStyles from "../scenes/ViewEditorScene.module.css";

export function CompositeSourceFields({
  label,
  fields,
  rows,
  onAdd,
  onMove,
  onRemove,
}: {
  label: string;
  fields: ResourceSchemaField[];
  rows: {
    id: string;
    outputName: string;
    fieldName: string;
    expectedType?: string;
    required: boolean;
  }[];
  onAdd: (field: string) => void;
  onMove: (index: number, direction: -1 | 1) => void;
  onRemove: (index: number) => void;
}) {
  const { t } = useTranslation();
  const [toAdd, setToAdd] = useState<string>();
  const selectableFields = fields.filter(isQueryableViewSourceField);
  const selected = selectableFields.find(({ name }) => name === toAdd);
  return (
    <section className={styles.fieldMappings}>
      <h3>{t("dataCatalog.viewEditor.composite.sourceColumns")}</h3>
      {rows.length > 0 && (
        <div className={viewStyles.tableScroll}>
          <table
            aria-label={t("dataCatalog.viewEditor.composite.sourceColumns")}
            className={`${viewStyles.fieldTable} ${styles.sourceFieldTable}`}
          >
            <thead>
              <tr>
                <th scope="col">{t("dataCatalog.viewEditor.sourceField")}</th>
                <th scope="col">{t("dataCatalog.viewEditor.outputName")}</th>
                <th scope="col">{t("common.actions")}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((row, index) => {
                const selectedField = fields.find(({ name }) => name === row.fieldName);
                const type = selectedField?.type;
                const incompatible =
                  type === "other" ||
                  Boolean(type && row.expectedType && type !== row.expectedType);
                const missing = row.required && !type;
                return (
                  <tr key={row.id}>
                    <td>
                      {row.fieldName ? (
                        <FieldIdentity
                          field={selectedField}
                          name={row.fieldName}
                          layout="inline"
                          showNameWhenSame
                        />
                      ) : (
                        <span className={styles.unmappedField}>–</span>
                      )}
                      {(incompatible || missing) && (
                        <small className={styles.cellError}>
                          {t(
                            incompatible
                              ? "dataCatalog.viewEditor.composite.incompatibleColumn"
                              : "dataCatalog.viewEditor.composite.missingColumn",
                          )}
                        </small>
                      )}
                    </td>
                    <td>
                      {row.outputName ||
                        t("dataCatalog.viewEditor.composite.columnPosition", { number: index + 1 })}
                    </td>
                    <td className={viewStyles.fieldActions}>
                      {row.fieldName && (
                        <OutputFieldActions
                          canMoveUp={index > 0}
                          canMoveDown={index + 1 < rows.length}
                          onMove={(direction) => onMove(index, direction)}
                          onRemove={() => onRemove(index)}
                        />
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
      <SourceFieldAdder
        fields={selectableFields}
        label={t("dataCatalog.viewEditor.composite.chooseSourceField", { source: label })}
        value={selected?.name}
        onChange={setToAdd}
        onAdd={() => {
          if (!selected) return;
          onAdd(selected.name);
          setToAdd(undefined);
        }}
      />
    </section>
  );
}
