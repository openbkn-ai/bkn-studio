/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { HolderOutlined } from "@ant-design/icons";
import { Input, Switch } from "antd";
import { useId, useRef } from "react";
import { useTranslation } from "react-i18next";
import { canEnableFieldFiltering } from "@/modules/data-catalog/lib/field-filterability";
import {
  duplicateFieldNames,
  queryViewFieldDisplayName,
} from "@/modules/data-catalog/lib/view-field-names";
import type {
  QueryViewSchemaField,
  ResourceSchemaField,
} from "@/modules/data-catalog/types/data-catalog";
import styles from "../scenes/ViewEditorScene.module.css";
import { OutputFieldActions } from "./OutputFieldActions";

const countFieldCharacters = {
  strategy: (value: string) => Array.from(value).length,
  exceedFormatter: (value: string, { max }: { max: number }) =>
    Array.from(value).slice(0, max).join(""),
};

export function SqlQueryOutputFields({
  duplicateDisplayNames,
  fields,
  previewSchema,
  heading = "dataCatalog.viewEditor.fields",
  previewRequiredHint = "dataCatalog.viewEditor.sqlPreviewRequired",
  metadataHint = "dataCatalog.viewEditor.sqlFieldMetadataHint",
  onChange,
  columnEditor,
}: {
  duplicateDisplayNames: ReadonlySet<string>;
  fields: QueryViewSchemaField[];
  previewSchema?: ResourceSchemaField[];
  heading?: string;
  previewRequiredHint?: string;
  metadataHint?: string;
  columnEditor?: {
    columns: { id: string; name: string; type?: string; origin?: string }[];
    rename: (index: number, name: string) => void;
    actions?: {
      move: (index: number, offset: number) => void;
      remove: (index: number) => void;
    };
  };
  onChange: (
    index: number,
    patch: Partial<Pick<QueryViewSchemaField, "displayName" | "description" | "filterable">>,
  ) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const editable = Boolean(previewSchema?.length);
  const hint = editable ? metadataHint : previewRequiredHint;
  const headingId = id + "-heading";
  const hintId = id + "-hint";
  const displayNameId = id + "-display-name";
  const descriptionId = id + "-description";
  const filterableId = id + "-filterable";

  const draggedColumn = useRef<string | null>(null);
  const actions = columnEditor?.actions;
  const showOrigin = columnEditor?.columns.some(({ origin }) => origin);
  const duplicateNames = duplicateFieldNames(columnEditor?.columns.map(({ name }) => name) ?? []);
  const rows = columnEditor
    ? columnEditor.columns.map((column, index) => ({
        id: column.id,
        field: (editable
          ? fields[index]
          : fields.find(({ name, type }) => name === column.name && type === column.type)) ?? {
          name: column.name,
          type: column.type ?? "",
          filterable: false,
        },
        column,
      }))
    : fields.map((field) => ({ id: field.name, field, column: undefined }));

  return (
    <section
      aria-labelledby={headingId}
      className={`${styles.configSection} ${styles.configGroup}`}
    >
      <h2 id={headingId}>{t(heading)}</h2>
      <small id={hintId}>{t(hint)}</small>
      {rows.length > 0 && (
        <div className={styles.tableScroll}>
          <table
            aria-labelledby={headingId}
            className={`${styles.fieldTable} ${styles.sqlOutputFieldTable}`}
          >
            <thead>
              <tr>
                <th scope="col">{t("dataCatalog.viewEditor.outputName")}</th>
                <th scope="col">{t("dataCatalog.viewEditor.fieldType")}</th>
                {showOrigin && (
                  <th scope="col">{t("dataCatalog.viewEditor.composite.outputOrigin")}</th>
                )}
                <th id={displayNameId} scope="col">
                  {t("dataCatalog.resource.fieldDisplayName")}
                </th>
                <th id={descriptionId} scope="col">
                  {t("dataCatalog.resource.fieldDescription")}
                </th>
                <th id={filterableId} scope="col">
                  {t("dataCatalog.resource.fieldFilterable")}
                </th>
                {actions && <th scope="col">{t("common.actions")}</th>}
              </tr>
            </thead>
            <tbody>
              {rows.map(({ id: rowId, field, column }, index) => {
                const fieldId = id + "-field-" + index;
                const fieldDisplayName = queryViewFieldDisplayName(field);
                const duplicateName = !!column && duplicateNames.has(column.name);
                const outputNameErrorId = fieldId + "-output-name-error";
                const duplicateDisplayName = duplicateDisplayNames.has(fieldDisplayName);
                const displayNameErrorId = fieldId + "-display-name-error";
                const filterable =
                  canEnableFieldFiltering(field.type) &&
                  previewSchema?.[index]?.filterable !== false;
                return (
                  <tr
                    key={rowId}
                    onDragOver={
                      actions &&
                      ((event) => {
                        if (draggedColumn.current === null) return;
                        event.preventDefault();
                        event.dataTransfer.dropEffect = "move";
                      })
                    }
                    onDrop={
                      actions &&
                      ((event) => {
                        if (draggedColumn.current === null) return;
                        event.preventDefault();
                        const from = rows.findIndex(({ id }) => id === draggedColumn.current);
                        draggedColumn.current = null;
                        if (from !== -1 && from !== index) actions.move(from, index - from);
                      })
                    }
                  >
                    <th id={fieldId} scope="row">
                      {column && columnEditor ? (
                        <>
                          <Input
                            aria-invalid={duplicateName || undefined}
                            aria-describedby={duplicateName ? outputNameErrorId : undefined}
                            status={duplicateName ? "error" : undefined}
                            aria-label={t("dataCatalog.viewEditor.composite.outputAt", {
                              number: index + 1,
                            })}
                            placeholder={t("dataCatalog.viewEditor.outputName")}
                            value={column.name}
                            count={{ ...countFieldCharacters, max: 255 }}
                            onChange={(event) => columnEditor.rename(index, event.target.value)}
                          />
                          {duplicateName && (
                            <small
                              className={styles.fieldError}
                              id={outputNameErrorId}
                              role="alert"
                            >
                              {t("dataCatalog.viewEditor.duplicateOutputName", {
                                name: column.name,
                              })}
                            </small>
                          )}
                        </>
                      ) : (
                        field.name
                      )}
                    </th>
                    <td>{field.type || "–"}</td>
                    {showOrigin && <td>{column?.origin}</td>}
                    <td>
                      {editable ? (
                        <>
                          <Input
                            aria-describedby={duplicateDisplayName ? displayNameErrorId : undefined}
                            aria-invalid={duplicateDisplayName || undefined}
                            aria-label={
                              column
                                ? `${t("dataCatalog.resource.fieldDisplayName")} ${field.name}`
                                : undefined
                            }
                            aria-labelledby={column ? undefined : `${displayNameId} ${fieldId}`}
                            count={{ ...countFieldCharacters, max: 255 }}
                            onChange={(event) =>
                              onChange(index, { displayName: event.target.value })
                            }
                            placeholder={field.name}
                            status={duplicateDisplayName ? "error" : undefined}
                            value={field.displayName ?? ""}
                          />
                          {duplicateDisplayName && (
                            <small
                              className={styles.fieldError}
                              id={displayNameErrorId}
                              role="alert"
                            >
                              {t("dataCatalog.viewEditor.duplicateDisplayName", {
                                name: fieldDisplayName,
                              })}
                            </small>
                          )}
                        </>
                      ) : (
                        fieldDisplayName
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <Input.TextArea
                          aria-label={
                            column
                              ? `${t("dataCatalog.resource.fieldDescription")} ${field.name}`
                              : undefined
                          }
                          aria-labelledby={column ? undefined : `${descriptionId} ${fieldId}`}
                          autoSize={{ minRows: 1, maxRows: 4 }}
                          count={{ ...countFieldCharacters, max: 1000 }}
                          onChange={(event) => onChange(index, { description: event.target.value })}
                          value={field.description ?? ""}
                        />
                      ) : (
                        field.description || "–"
                      )}
                    </td>
                    <td>
                      {editable ? (
                        <Switch
                          aria-describedby={hintId}
                          aria-label={
                            column
                              ? `${t("dataCatalog.resource.fieldFilterable")} ${field.name}`
                              : undefined
                          }
                          aria-labelledby={column ? undefined : `${filterableId} ${fieldId}`}
                          checked={field.filterable}
                          disabled={!filterable}
                          onChange={(filterable) => onChange(index, { filterable })}
                          size="small"
                        />
                      ) : (
                        t(field.filterable ? "common.enabled" : "common.disabled")
                      )}
                    </td>
                    {actions && (
                      <td className={styles.fieldActions}>
                        {rows.length > 1 && (
                          <span
                            aria-hidden="true"
                            className={styles.outputFieldDragHandle}
                            draggable
                            title={t("dataCatalog.viewEditor.composite.dragColumn")}
                            onDragStart={(event) => {
                              draggedColumn.current = rowId;
                              event.dataTransfer.effectAllowed = "move";
                              event.dataTransfer.setData("text/plain", rowId);
                            }}
                            onDragEnd={() => {
                              draggedColumn.current = null;
                            }}
                          >
                            <HolderOutlined />
                          </span>
                        )}
                        <OutputFieldActions
                          canMoveUp={index > 0}
                          canMoveDown={index + 1 < rows.length}
                          onMove={(direction) => actions.move(index, direction)}
                          onRemove={() => actions.remove(index)}
                        />
                      </td>
                    )}
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
