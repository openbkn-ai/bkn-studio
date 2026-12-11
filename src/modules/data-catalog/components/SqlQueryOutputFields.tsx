/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Input, Switch } from "antd";
import { useId } from "react";
import { useTranslation } from "react-i18next";
import { canEnableFieldFiltering } from "@/modules/data-catalog/lib/field-filterability";
import { queryViewFieldDisplayName } from "@/modules/data-catalog/lib/view-field-names";
import type {
  QueryViewSchemaField,
  ResourceSchemaField,
} from "@/modules/data-catalog/types/data-catalog";
import styles from "../scenes/ViewEditorScene.module.css";

const countFieldCharacters = {
  strategy: (value: string) => Array.from(value).length,
  exceedFormatter: (value: string, { max }: { max: number }) =>
    Array.from(value).slice(0, max).join(""),
};

export function SqlQueryOutputFields({
  duplicateDisplayNames,
  fields,
  previewSchema,
  onChange,
}: {
  duplicateDisplayNames: ReadonlySet<string>;
  fields: QueryViewSchemaField[];
  previewSchema?: ResourceSchemaField[];
  onChange: (
    index: number,
    patch: Partial<Pick<QueryViewSchemaField, "displayName" | "description" | "filterable">>,
  ) => void;
}) {
  const { t } = useTranslation();
  const id = useId();
  const editable = Boolean(previewSchema?.length);
  const hint = editable
    ? "dataCatalog.viewEditor.sqlFieldMetadataHint"
    : "dataCatalog.viewEditor.sqlPreviewRequired";
  const headingId = id + "-heading";
  const hintId = id + "-hint";
  const displayNameId = id + "-display-name";
  const descriptionId = id + "-description";
  const filterableId = id + "-filterable";

  return (
    <section
      aria-labelledby={headingId}
      className={`${styles.configSection} ${styles.configGroup}`}
    >
      <h2 id={headingId}>{t("dataCatalog.viewEditor.fields")}</h2>
      <small id={hintId}>{t(hint)}</small>
      {fields.length > 0 && (
        <div className={styles.tableScroll}>
          <table
            aria-labelledby={headingId}
            className={`${styles.fieldTable} ${styles.sqlOutputFieldTable}`}
          >
            <thead>
              <tr>
                <th scope="col">{t("dataCatalog.viewEditor.outputName")}</th>
                <th scope="col">{t("dataCatalog.viewEditor.fieldType")}</th>
                <th id={displayNameId} scope="col">
                  {t("dataCatalog.resource.fieldDisplayName")}
                </th>
                <th id={descriptionId} scope="col">
                  {t("dataCatalog.resource.fieldDescription")}
                </th>
                <th id={filterableId} scope="col">
                  {t("dataCatalog.resource.fieldFilterable")}
                </th>
              </tr>
            </thead>
            <tbody>
              {fields.map((field, index) => {
                const fieldId = id + "-field-" + index;
                const fieldDisplayName = queryViewFieldDisplayName(field);
                const duplicateDisplayName = duplicateDisplayNames.has(fieldDisplayName);
                const displayNameErrorId = fieldId + "-display-name-error";
                const filterable =
                  canEnableFieldFiltering(field.type) &&
                  previewSchema?.[index]?.filterable !== false;
                return (
                  <tr key={field.name}>
                    <th id={fieldId} scope="row">
                      {field.name}
                    </th>
                    <td>{field.type}</td>
                    <td>
                      {editable ? (
                        <>
                          <Input
                            aria-describedby={duplicateDisplayName ? displayNameErrorId : undefined}
                            aria-invalid={duplicateDisplayName || undefined}
                            aria-labelledby={`${displayNameId} ${fieldId}`}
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
                          aria-labelledby={`${descriptionId} ${fieldId}`}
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
                          aria-labelledby={`${filterableId} ${fieldId}`}
                          checked={field.filterable}
                          disabled={!filterable}
                          onChange={(filterable) => onChange(index, { filterable })}
                          size="small"
                        />
                      ) : (
                        t(field.filterable ? "common.enabled" : "common.disabled")
                      )}
                    </td>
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
