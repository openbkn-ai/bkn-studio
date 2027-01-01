/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Input, type InputRef } from "antd";
import { useEffect, useId, useRef, useState } from "react";
import { useTranslation } from "react-i18next";

import { AppButton } from "@/framework/ui/common/AppButton";
import { FieldIdentity } from "@/modules/data-catalog/components/FieldIdentity";
import { isQueryableViewSourceField } from "@/modules/data-catalog/lib/view-query-source";
import type { CatalogResource } from "@/modules/data-catalog/types/data-catalog";

import styles from "../scenes/ViewEditorScene.module.css";

export function SqlQueryFieldPicker({
  id,
  table,
  aliases,
  starterProjection,
  onInsert,
  onClose,
}: {
  id: string;
  table: CatalogResource;
  aliases: string[];
  starterProjection: boolean;
  onInsert: (fields: string[], alias: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const hintId = useId();
  const aliasId = useId();
  const searchRef = useRef<InputRef>(null);
  const [keyword, setKeyword] = useState("");
  const [manualAlias, setManualAlias] = useState("");
  const [selectedAlias, setSelectedAlias] = useState<string>();
  const [selected, setSelected] = useState<string[]>([]);
  const chooseAlias = aliases.length > 1;
  const alias = chooseAlias
    ? aliases.find((option) => option === selectedAlias)
    : (aliases[0] ?? manualAlias.trim());
  const aliasLabel = chooseAlias
    ? "dataCatalog.viewEditor.sqlChooseFieldAlias"
    : aliases[0]
      ? "dataCatalog.viewEditor.sqlJoinAlias"
      : "dataCatalog.viewEditor.sqlFieldAlias";
  const normalized = keyword.trim().toLocaleLowerCase();
  const fields = table.schema.filter(
    (field) =>
      isQueryableViewSourceField(field) &&
      [field.name, field.displayName, field.originalName].some((name) =>
        name?.toLocaleLowerCase().includes(normalized),
      ),
  );
  const selectionOrder = new Map(selected.map((name, index) => [name, index + 1]));

  useEffect(() => {
    searchRef.current?.focus();
  }, []);

  return (
    <fieldset className={styles.sqlFieldPicker} id={id} aria-describedby={hintId}>
      <legend>
        {t("dataCatalog.viewEditor.sqlFieldPicker")} · {table.name}
      </legend>
      <div className={styles.sqlSourceControls}>
        <label className={styles.sqlSourceControl}>
          <span>{t("dataCatalog.viewEditor.sqlSearchFields")}</span>
          <Input
            ref={searchRef}
            type="search"
            value={keyword}
            onChange={(event) => setKeyword(event.target.value)}
          />
        </label>
        <label className={styles.sqlSourceControl}>
          <span>{t(aliasLabel)}</span>
          {chooseAlias ? (
            <select
              className={styles.sqlAliasSelect}
              id={aliasId}
              required
              value={alias ?? ""}
              onChange={(event) => setSelectedAlias(event.target.value)}
            >
              <option value="" disabled>
                {t("dataCatalog.viewEditor.sqlChooseFieldAlias")}
              </option>
              {aliases.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          ) : (
            <Input
              id={aliasId}
              autoCapitalize="none"
              readOnly={aliases.length === 1}
              spellCheck={false}
              value={aliases[0] ?? manualAlias}
              onChange={(event) => setManualAlias(event.target.value)}
            />
          )}
        </label>
      </div>
      {fields.length ? (
        <ul className={styles.sqlFieldOptions} role="list">
          {fields.map((field) => {
            const position = selectionOrder.get(field.name);
            return (
              <li key={field.name}>
                <label className={styles.sqlFieldOption}>
                  <input
                    checked={position !== undefined}
                    type="checkbox"
                    onChange={(event) => {
                      const checked = event.target.checked;
                      setSelected((current) =>
                        checked
                          ? [...current, field.name]
                          : current.filter((name) => name !== field.name),
                      );
                    }}
                  />
                  <FieldIdentity field={field} layout="inline" name={field.name} />
                  {position !== undefined && <small aria-hidden="true">{position}</small>}
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <p>{t("dataCatalog.viewEditor.sqlNoMatchingFields")}</p>
      )}
      <small id={hintId}>
        {t(
          starterProjection
            ? "dataCatalog.viewEditor.sqlReplaceStarterFields"
            : "dataCatalog.viewEditor.sqlInsertFieldsAtCursor",
        )}
      </small>
      <div className={styles.sqlActions}>
        <small role="status">
          {t("dataCatalog.viewEditor.sqlSelectedFields", { count: selected.length })}
        </small>
        <AppButton htmlType="button" onClick={onClose}>
          {t("common.cancel")}
        </AppButton>
        <AppButton
          disabled={!selected.length || (chooseAlias && !alias)}
          htmlType="button"
          onClick={() => onInsert(selected, alias ?? "")}
        >
          {t("dataCatalog.viewEditor.sqlInsertFields")}
        </AppButton>
      </div>
    </fieldset>
  );
}
