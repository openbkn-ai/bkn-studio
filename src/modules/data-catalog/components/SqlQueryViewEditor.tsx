/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert } from "antd";
import {
  type Dispatch,
  type SetStateAction,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import type { RequestErrorDetails } from "@/framework/request/error-message";
import { transformNumberLiteralJSONRequest } from "@/framework/request/precision-safe-json";
import { AppButton } from "@/framework/ui/common/AppButton";
import {
  SqlQueryEditor,
  type SqlQueryEditorHandle,
} from "@/modules/data-catalog/components/SqlQueryEditor";
import { SqlQueryFieldPicker } from "@/modules/data-catalog/components/SqlQueryFieldPicker";
import { SqlQuerySourceIdentity } from "@/modules/data-catalog/components/SqlQuerySourceIdentity";
import { SqlQuerySourcePicker } from "@/modules/data-catalog/components/SqlQuerySourcePicker";
import { analyzeSqlQuery, quoteSqlIdentifier } from "@/modules/data-catalog/lib/sql-query-context";
import {
  isQueryableTable,
  sqlResourceReference,
} from "@/modules/data-catalog/lib/view-query-source";
import { getCatalogResource } from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  SqlViewPreview,
  ViewSourceResource,
} from "@/modules/data-catalog/types/data-catalog";

import styles from "../scenes/ViewEditorScene.module.css";

const JOIN_TYPES = ["INNER JOIN", "LEFT JOIN"] as const;
const JOIN_CONDITION = "<condition>";

function firstProjection(table: CatalogResource, qualifier = "") {
  const column = table.schema[0]?.name;
  return column ? qualifier + quoteSqlIdentifier(column) : "1 AS value";
}

function starterQuery(table: CatalogResource) {
  return (
    "SELECT " +
    firstProjection(table, "t1.") +
    "\nFROM " +
    sqlResourceReference(table.id) +
    " AS t1"
  );
}

export function SqlQueryViewEditor({
  catalog,
  query: draftQuery,
  preview,
  previewError,
  previewLoading,
  selectedTables,
  savedSources,
  onChange,
  onPreview,
  onTableAdded,
}: {
  catalog: { id: string; name?: string };
  query: string;
  preview?: SqlViewPreview;
  previewError?: RequestErrorDetails;
  previewLoading?: boolean;
  selectedTables: CatalogResource[];
  savedSources?: ViewSourceResource[];
  onChange: Dispatch<SetStateAction<string>>;
  onPreview: () => void;
  onTableAdded: (table: CatalogResource) => void;
}) {
  const { t } = useTranslation();
  const sqlId = useId();
  const fieldPickerId = sqlId + "-fields";
  const joinHintId = sqlId + "-join-hint";
  const catalogHintId = sqlId + "-catalog-hint";
  const editorRef = useRef<SqlQueryEditorHandle>(null);
  const fieldButtonRef = useRef<HTMLElement>(null);
  const [fieldTable, setFieldTable] = useState<CatalogResource>();
  const [cursorOffset, setCursorOffset] = useState(0);
  // Monaco and the textarea use LF offsets. Keep the saved draft text intact until it is edited.
  const query = draftQuery.replace(/\r\n|\r/gu, "\n");
  const starterProjection = fieldTable !== undefined && query === starterQuery(fieldTable);
  const queryContext = useMemo(() => analyzeSqlQuery(query), [query]);
  const end = queryContext.statementEnd;
  const catalogId = catalog.id;
  const referencedIds = useMemo(
    () => new Set(queryContext.references.map(({ resourceId }) => resourceId)),
    [queryContext],
  );
  const savedSourceIds = useMemo(
    () => savedSources?.flatMap(({ id, name }) => (name ? [id] : [])) ?? [],
    [savedSources],
  );
  const [loadedSources, setLoadedSources] = useState<{
    ids: string[];
    resources: CatalogResource[];
  }>();
  useEffect(() => {
    if (!savedSourceIds.length) return;
    let active = true;
    void Promise.all(savedSourceIds.map((id) => getCatalogResource(id).catch(() => null))).then(
      (resources) => {
        if (active) {
          setLoadedSources({
            ids: savedSourceIds,
            resources: resources.filter((resource) => resource !== null),
          });
        }
      },
    );
    return () => {
      active = false;
    };
  }, [savedSourceIds]);

  const loaded = loadedSources?.ids === savedSourceIds ? loadedSources.resources : undefined;
  const tables = useMemo(
    () =>
      [
        ...new Map(
          [...(loaded ?? []), ...selectedTables].map((table) => [table.id, table]),
        ).values(),
      ].filter((table) => isQueryableTable(table, catalogId)),
    [catalogId, loaded, selectedTables],
  );
  const unavailableSources = savedSources?.filter(
    ({ id }) => !tables.some((table) => table.id === id),
  );
  const catalogConflict = loaded?.some(
    (table) => table.catalogId !== catalogId && referencedIds.has(table.id),
  );
  const checkingCatalogs =
    !loaded &&
    savedSourceIds.some(
      (id) => referencedIds.has(id) && !selectedTables.some((table) => table.id === id),
    );
  const catalogHint = catalogConflict
    ? t("dataCatalog.viewEditor.sqlTemplateCatalogConflict")
    : checkingCatalogs
      ? t("dataCatalog.viewEditor.sqlCheckingSourceCatalogs")
      : undefined;
  const joinDescription = catalogHint ? catalogHintId : joinHintId;
  const offset = Math.min(cursorOffset, end);
  const canJoin = queryContext.joinInsertionAt(offset) !== undefined;
  const showJoinHint = !canJoin && !catalogHint && tables.length > 0;
  const sourceBindings = fieldTable ? queryContext.sourcesAt(offset) : [];
  const fieldAliases = [
    ...new Set(
      sourceBindings.flatMap((binding) =>
        binding.resourceId === fieldTable?.id && binding.alias ? [binding.alias] : [],
      ),
    ),
  ];
  function insertSourceReference(table: CatalogResource) {
    const selection = editorRef.current?.selection();
    if (selection)
      editorRef.current?.replace(sqlResourceReference(table.id), selection.start, selection.end);
  }

  function insertFields(fields: string[], alias: string) {
    const editor = editorRef.current;
    const selection = editor?.selection();
    if (!editor || !selection || !fieldTable) return;
    const qualifier = alias ? quoteSqlIdentifier(alias) + "." : "";
    const projection = fields.map((name) => qualifier + quoteSqlIdentifier(name)).join(", ");
    if (starterProjection) {
      const start = "SELECT ".length;
      editor.replace(projection, start, start + firstProjection(fieldTable, "t1.").length);
    } else {
      editor.replace(projection, selection.start, selection.end);
    }
    setFieldTable(undefined);
  }

  function addUnion(table: CatalogResource, operator: "UNION" | "UNION ALL") {
    const projection = firstProjection(table);
    editorRef.current?.replace(
      "\n" + operator + "\nSELECT " + projection + "\nFROM " + sqlResourceReference(table.id),
      end,
      end,
      projection,
    );
  }

  function addJoin(table: CatalogResource, type: (typeof JOIN_TYPES)[number]) {
    const editor = editorRef.current;
    const selection = editor?.selection();
    if (!editor || !selection) return;
    const placement = queryContext.joinInsertionAt(Math.min(selection.start, end));
    if (!placement) return;
    const { offset, alias } = placement;
    const following = query.slice(offset);
    const lineBreak = /^[ \t]*(?:[\r\n;)]|$)/u.test(following) ? "" : "\n";
    const fragment =
      "\n" +
      type +
      " " +
      sqlResourceReference(table.id) +
      " AS " +
      quoteSqlIdentifier(alias) +
      "\n  ON " +
      JOIN_CONDITION +
      lineBreak;
    setFieldTable(undefined);
    editor.replace(fragment, offset, offset, JOIN_CONDITION);
  }

  return (
    <>
      <SqlQuerySourcePicker
        catalog={catalog}
        tables={tables}
        onTableAdded={(table) => {
          onTableAdded(table);
          onChange((query) => (query.trim() ? query : starterQuery(table)));
        }}
        renderActions={(table) => (
          <div className={styles.sqlActions}>
            {table.schema.length > 0 && (
              <AppButton
                aria-controls={fieldTable?.id === table.id ? fieldPickerId : undefined}
                aria-expanded={fieldTable?.id === table.id}
                aria-label={t("dataCatalog.viewEditor.sqlFieldPicker") + " " + table.name}
                htmlType="button"
                onClick={(event) => {
                  fieldButtonRef.current = event.currentTarget;
                  setCursorOffset(editorRef.current?.selection()?.start ?? cursorOffset);
                  setFieldTable((current) => (current?.id === table.id ? undefined : table));
                }}
              >
                {t("dataCatalog.viewEditor.sqlFieldPicker")}
              </AppButton>
            )}
            <AppButton
              aria-label={t("dataCatalog.viewEditor.insertSqlSource") + " " + table.name}
              htmlType="button"
              onClick={() => insertSourceReference(table)}
            >
              {t("dataCatalog.viewEditor.insertSqlSource")}
            </AppButton>
            {JOIN_TYPES.map((type) => (
              <AppButton
                key={type}
                aria-label={type + " " + table.name}
                aria-describedby={canJoin && !catalogHint ? undefined : joinDescription}
                disabled={!canJoin || Boolean(catalogHint)}
                htmlType="button"
                onClick={() => addJoin(table, type)}
              >
                {type}
              </AppButton>
            ))}
            {(["UNION", "UNION ALL"] as const).map((operator) => (
              <AppButton
                key={operator}
                aria-label={operator + " " + table.name}
                aria-describedby={catalogHint ? catalogHintId : undefined}
                disabled={end === 0 || Boolean(catalogHint)}
                htmlType="button"
                onClick={() => addUnion(table, operator)}
              >
                {operator}
              </AppButton>
            ))}
          </div>
        )}
      />
      <section className={`${styles.configSection} ${styles.configGroup}`}>
        {fieldTable && (
          <SqlQueryFieldPicker
            key={fieldTable.id}
            id={fieldPickerId}
            table={fieldTable}
            aliases={fieldAliases}
            starterProjection={starterProjection}
            onInsert={insertFields}
            onClose={() => {
              setFieldTable(undefined);
              fieldButtonRef.current?.focus();
            }}
          />
        )}
        <h2 id={sqlId}>{t("dataCatalog.viewEditor.sqlMode")}</h2>
        <small id={sqlId + "-hint"}>{t("dataCatalog.viewEditor.sqlHint")}</small>
        {catalogHint && (
          <small id={catalogHintId} role="status">
            {catalogHint}
          </small>
        )}
        {showJoinHint && (
          <small id={joinHintId}>{t("dataCatalog.viewEditor.sqlJoinNeedsSource")}</small>
        )}
        <small id={sqlId + "-union-hint"}>{t("dataCatalog.viewEditor.sqlUnionHint")}</small>
        <small id={sqlId + "-keyboard-hint"}>{t("dataCatalog.viewEditor.sqlKeyboardHint")}</small>
        <SqlQueryEditor
          editorRef={editorRef}
          label={t("dataCatalog.viewEditor.sqlMode")}
          labelId={sqlId}
          description={[
            sqlId + "-hint",
            sqlId + "-union-hint",
            sqlId + "-keyboard-hint",
            catalogHint ? catalogHintId : undefined,
            showJoinHint ? joinHintId : undefined,
            previewError ? sqlId + "-error" : undefined,
          ]
            .filter(Boolean)
            .join(" ")}
          tables={tables}
          savedSources={savedSources}
          value={query}
          onChange={onChange}
          onSelectionChange={setCursorOffset}
        />
        {unavailableSources?.length ? (
          <details open>
            <summary>{t("dataCatalog.viewEditor.sqlSavedSources")}</summary>
            <ul className={styles.sqlSourceTables} role="list">
              {unavailableSources.map(({ id, name }) => (
                <li key={id}>
                  <SqlQuerySourceIdentity id={id} name={name} />
                </li>
              ))}
            </ul>
          </details>
        ) : null}
        <div>
          <AppButton
            htmlType="button"
            loading={previewLoading}
            disabled={!query.trim()}
            onClick={onPreview}
          >
            {t("dataCatalog.viewEditor.runSqlPreview")}
          </AppButton>
        </div>
        {previewError && (
          <Alert
            id={sqlId + "-error"}
            role="alert"
            type="error"
            showIcon
            message={previewError.description}
            description={
              previewError.code === "VegaBackend.LogicalView.InvalidParameter.LogicDefinition" &&
              previewError.details !== previewError.description
                ? previewError.details
                : undefined
            }
          />
        )}
        {preview && (
          <div
            className={styles.tableScroll}
            role="region"
            aria-label={t("dataCatalog.viewEditor.sqlResult")}
            tabIndex={0}
          >
            <table className={styles.sqlPreviewTable}>
              <caption>{t("dataCatalog.viewEditor.sqlResult")}</caption>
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
              <p role="status">{t("dataCatalog.viewEditor.sqlNoRows")}</p>
            )}
          </div>
        )}
      </section>
    </>
  );
}
