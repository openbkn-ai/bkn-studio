/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import { Alert } from "antd";
import {
  type Dispatch,
  type RefObject,
  type SetStateAction,
  useEffect,
  useId,
  useMemo,
  useRef,
  useState,
} from "react";
import { useTranslation } from "react-i18next";

import type { RequestErrorDetails } from "@/framework/request/error-message";
import { LogicalViewPreviewRows } from "./LogicalViewPreviewRows";
import { AppButton } from "@/framework/ui/common/AppButton";
import {
  SqlQueryEditor,
  type SqlQueryEdit,
  type SqlQueryEditorHandle,
} from "@/modules/data-catalog/components/SqlQueryEditor";
import { SqlQueryFieldPicker } from "@/modules/data-catalog/components/SqlQueryFieldPicker";
import { SqlQuerySourceIdentity } from "@/modules/data-catalog/components/SqlQuerySourceIdentity";
import { SqlQuerySourcePicker } from "@/modules/data-catalog/components/SqlQuerySourcePicker";
import { analyzeSqlQuery, quoteSqlIdentifier } from "@/modules/data-catalog/lib/sql-query-context";
import {
  isQueryableTable,
  isQueryableViewSourceField,
  sqlResourceReference,
} from "@/modules/data-catalog/lib/view-query-source";
import {
  getCatalogResource,
  getCatalogResources,
} from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  SqlViewPreview,
  ViewSourceResource,
} from "@/modules/data-catalog/types/data-catalog";

import styles from "../scenes/ViewEditorScene.module.css";

const JOIN_TYPES = ["INNER JOIN", "LEFT JOIN"] as const;
const JOIN_CONDITION = "<condition>";
const SELECT_PREFIX = "SELECT ";
const MAX_TEXTAREA_HISTORY_ENTRIES = 32;
const MAX_TEXTAREA_HISTORY_CODE_UNITS = 256 * 1024;

type GeneratedProjection = { start: number; alias: string };
export type GeneratedSqlProjections = { query: string; projections: GeneratedProjection[] };
type TextareaHistory = {
  composition?: symbol;
  undo: GeneratedSqlProjections[];
  redo: GeneratedSqlProjections[];
};
type JoinType = (typeof JOIN_TYPES)[number];
type JoinLookup = { offset: number; tableId: string; type: JoinType };

function constantAlias(sourceNames: Set<string>) {
  let alias = "value";
  for (let suffix = 2; sourceNames.has(alias); suffix++) {
    alias = `value_${suffix}`;
  }
  return alias;
}

function constantProjection(alias: string) {
  return `1 AS ${alias}`;
}

function firstProjection(table: CatalogResource, qualifier = "") {
  const field = table.schema.find(isQueryableViewSourceField);
  if (field) return { text: qualifier + quoteSqlIdentifier(field.name) };

  const alias = constantAlias(new Set(table.schema.map(({ name }) => name)));
  return { text: constantProjection(alias), alias };
}

function starterQuery(table: CatalogResource, projection = firstProjection(table, "t1.").text) {
  return SELECT_PREFIX + projection + "\nFROM " + sqlResourceReference(table.id) + " AS t1";
}

function moveGeneratedProjections(
  projections: GeneratedProjection[],
  previous: string,
  next: string,
  changes: SqlQueryEdit["changes"],
) {
  if (!changes?.length) return previous === next ? projections : [];

  const remaining: GeneratedProjection[] = [];
  for (const projection of projections) {
    const text = constantProjection(projection.alias);
    const end = projection.start + text.length;
    let start = projection.start;
    let edited = false;
    for (const change of changes) {
      if (change.rangeOffset + change.rangeLength <= projection.start) {
        start += change.text.length - change.rangeLength;
      } else if (change.rangeOffset < end) {
        edited = true;
        break;
      }
    }
    if (edited || !next.startsWith(text, start)) continue;
    const aliasEnd = start + text.length;
    // A following identifier character extends the alias. Include both code units of a surrogate pair.
    if (/^[\p{L}\p{N}_$]/u.test(next.slice(aliasEnd, aliasEnd + 2))) continue;
    remaining.push({ ...projection, start });
  }
  return remaining;
}

function trimTextareaHistory({ undo, redo }: TextareaHistory) {
  let codeUnits = 0;
  for (const entry of [...undo, ...redo]) codeUnits += entry.query.length;

  while (
    undo.length + redo.length > MAX_TEXTAREA_HISTORY_ENTRIES ||
    codeUnits > MAX_TEXTAREA_HISTORY_CODE_UNITS
  ) {
    // Drop the entry farthest from the current edit. Both stacks count against the same budget.
    const farthest = undo.length >= redo.length ? undo : redo;
    const discarded = farthest.shift();
    if (!discarded) break;
    codeUnits -= discarded.query.length;
  }
}

function restoreTextareaProjections(
  history: TextareaHistory,
  direction: "undo" | "redo",
  next: string,
  previous: GeneratedSqlProjections,
) {
  history.composition = undefined;
  const source = history[direction];
  for (let index = source.length - 1; index >= 0; index--) {
    if (source[index].query !== next) continue;
    const [restored, ...skipped] = source.splice(index);
    // Native undo can combine several text changes into one step.
    history[direction === "undo" ? "redo" : "undo"].push(previous, ...skipped.reverse());
    trimTextareaHistory(history);
    return restored.projections;
  }
  history.undo.length = 0;
  history.redo.length = 0;
  return [];
}

export function SqlQueryViewEditor({
  catalogId,
  query: draftQuery,
  generatedProjections: generated,
  preview,
  previewError,
  previewLoading,
  selectedTables,
  savedSources,
  onChange,
  onPreview,
  onTableAdded,
}: {
  catalogId: string;
  query: string;
  generatedProjections: RefObject<GeneratedSqlProjections>;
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
  const pendingProjection = useRef<{ query: string; projection: GeneratedProjection } | undefined>(
    undefined,
  );
  const versionProjections = useRef(new WeakMap<object, Map<number, GeneratedProjection[]>>());
  const textareaHistory = useRef<TextareaHistory>({ undo: [], redo: [] });
  const fieldButtonRef = useRef<HTMLElement>(null);
  const joinLookup = useRef<JoinLookup | undefined>(undefined);
  const [checkingJoinSources, setCheckingJoinSources] = useState<JoinLookup>();
  const [joinSourceError, setJoinSourceError] = useState<{
    message: string;
    resourceIds: string[];
  }>();
  const [fieldTable, setFieldTable] = useState<CatalogResource>();
  const [cursorOffset, setCursorOffset] = useState(0);
  // Monaco and the textarea use LF offsets. Keep the saved draft text intact until it is edited.
  const query = draftQuery.replace(/\r\n|\r/gu, "\n");
  useEffect(() => {
    if (generated.current.query === query) return;
    generated.current = { query, projections: [] };
    pendingProjection.current = undefined;
    versionProjections.current = new WeakMap();
    textareaHistory.current = { undo: [], redo: [] };
  }, [generated, query]);
  useEffect(() => {
    return () => {
      joinLookup.current = undefined;
    };
  }, []);
  const starterProjection = fieldTable !== undefined && query === starterQuery(fieldTable);
  const queryContext = useMemo(() => analyzeSqlQuery(query), [query]);
  const end = queryContext.statementEnd;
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

  function cancelJoinLookup() {
    if (!joinLookup.current) return;
    joinLookup.current = undefined;
    setCheckingJoinSources(undefined);
  }

  function changeSelection(start: number) {
    setCursorOffset(start);
    if (
      joinLookup.current &&
      queryContext.joinInsertionAt(Math.min(start, end))?.offset !== joinLookup.current.offset
    ) {
      cancelJoinLookup();
    }
  }

  function restoreMonacoProjections(model: object, version: number) {
    const projections = versionProjections.current.get(model)?.get(version) ?? [];
    generated.current = { query: generated.current.query, projections };
  }

  function changeQuery(next: string, edit?: SqlQueryEdit) {
    cancelJoinLookup();
    setJoinSourceError(undefined);
    const previous = generated.current;
    const pending = pendingProjection.current;
    pendingProjection.current = undefined;
    let projections = moveGeneratedProjections(
      previous.projections,
      previous.query,
      next,
      edit?.changes,
    );
    const added = pending?.query === next ? pending.projection : undefined;
    if (added) {
      projections = [...projections.filter(({ start }) => start !== added.start), added];
    }
    if (edit?.revision) {
      const { model, before, after } = edit.revision;
      let versions = versionProjections.current.get(model);
      if (!versions && (previous.projections.length || added)) {
        versions = new Map();
        versionProjections.current.set(model, versions);
      }
      if (versions) {
        versions.set(before, previous.projections);
        if (edit.direction) projections = versions.get(after) ?? [];
        versions.set(after, projections);
      }
    } else if (edit?.direction) {
      projections = restoreTextareaProjections(
        textareaHistory.current,
        edit.direction,
        next,
        previous,
      );
    } else if (
      previous.query !== next ||
      previous.projections.length !== projections.length ||
      edit?.changes?.some(({ rangeLength, text }) => rangeLength > 0 || text.length > 0)
    ) {
      // The browser can undo a replacement even when the SQL and its markers are unchanged.
      const history = textareaHistory.current;
      const composition = edit?.composition;
      const continuesComposition = composition !== undefined && history.composition === composition;
      history.composition = composition;
      history.redo.length = 0;
      if (!continuesComposition && (history.undo.length || previous.projections.length || added)) {
        history.undo.push(previous);
        trimTextareaHistory(history);
      }
    }
    generated.current = { query: next, projections };
    onChange(next);
  }

  function addSource(table: CatalogResource) {
    onTableAdded(table);
    if (generated.current.query.trim()) return;
    const projection = firstProjection(table, "t1.");
    const next = starterQuery(table, projection.text);
    if (projection.alias) {
      pendingProjection.current = {
        query: next,
        projection: { start: SELECT_PREFIX.length, alias: projection.alias },
      };
    }
    changeQuery(next);
  }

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
      const start = SELECT_PREFIX.length;
      editor.replace(projection, start, start + firstProjection(fieldTable, "t1.").text.length);
    } else {
      editor.replace(projection, selection.start, selection.end);
    }
    setFieldTable(undefined);
  }

  function addUnion(table: CatalogResource, operator: "UNION" | "UNION ALL") {
    const projection = firstProjection(table);
    const prefix = "\n" + operator + "\n" + SELECT_PREFIX;
    const fragment = prefix + projection.text + "\nFROM " + sqlResourceReference(table.id);
    const editor = editorRef.current;
    if (!editor) return;
    if (projection.alias) {
      pendingProjection.current = {
        query: query.slice(0, end) + fragment + query.slice(end),
        projection: { start: end + prefix.length, alias: projection.alias },
      };
    }
    editor.replace(fragment, end, end, projection.text);
  }

  async function addJoin(table: CatalogResource, type: JoinType) {
    const editor = editorRef.current;
    const selection = editor?.selection();
    if (!editor || !selection || joinLookup.current) return;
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
    setJoinSourceError(undefined);

    const draft = generated.current;
    const projection = draft.projections.find(({ start, alias }) => {
      const text = constantProjection(alias);
      const end = start + text.length;
      return (
        query.startsWith(text, start) &&
        placement.projections.some((item) => item.start === start && item.end === end)
      );
    });
    // A user may already refer to the output alias in ORDER BY or HAVING.
    if (
      projection &&
      !queryContext.hasUnqualifiedReferenceAfter(
        projection.start + constantProjection(projection.alias).length,
        projection.alias,
      )
    ) {
      const sourceIds = new Set(placement.sources.map(({ resourceId }) => resourceId));
      sourceIds.add(table.id);
      const sources = new Map(tables.map((source) => [source.id, source]));
      const missing = [...sourceIds].filter((id) => !sources.get(id)?.schema.length);
      if (missing.length) {
        const lookup = { offset, tableId: table.id, type };
        joinLookup.current = lookup;
        setCheckingJoinSources(lookup);
        const fetched = await getCatalogResources(missing).catch(() => null);
        if (joinLookup.current !== lookup) return;
        cancelJoinLookup();
        const currentSelection = editorRef.current?.selection();
        if (
          generated.current !== draft ||
          !currentSelection ||
          queryContext.joinInsertionAt(Math.min(currentSelection.start, end))?.offset !== offset
        ) {
          return;
        }
        if (!fetched) {
          setJoinSourceError({ message: t("common.requestFailed"), resourceIds: missing });
          return;
        }
        for (const source of fetched) sources.set(source.id, source);
      }
      const sourceNames = new Set<string>();
      for (const id of sourceIds) {
        const source = sources.get(id);
        if (!source?.schema.length || !isQueryableTable(source, catalogId)) {
          setJoinSourceError({
            message: t("dataCatalog.viewEditor.invalidSqlSource"),
            resourceIds: [id],
          });
          return;
        }
        for (const { name } of source.schema) sourceNames.add(name);
      }
      if (sourceNames.has(projection.alias)) {
        const reservedNames = new Set(sourceNames);
        for (const { name } of placement.projections) {
          if (name) reservedNames.add(name);
        }
        const nextAlias = constantAlias(reservedNames);
        const start = projection.start;
        const previousEnd = start + constantProjection(projection.alias).length;
        const prefix = constantProjection(nextAlias) + query.slice(previousEnd, offset);
        const replacement = prefix + fragment;
        pendingProjection.current = {
          query: query.slice(0, start) + replacement + following,
          projection: { start, alias: nextAlias },
        };
        editorRef.current?.replace(replacement, start, offset, JOIN_CONDITION);
        return;
      }
    }
    editorRef.current?.replace(fragment, offset, offset, JOIN_CONDITION);
  }

  return (
    <>
      <SqlQuerySourcePicker
        catalogId={catalogId}
        tables={tables}
        onTableAdded={addSource}
        renderActions={(table) => (
          <div className={styles.sqlActions}>
            {table.schema.some(isQueryableViewSourceField) && (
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
                disabled={!canJoin || Boolean(catalogHint) || Boolean(checkingJoinSources)}
                loading={
                  checkingJoinSources?.tableId === table.id && checkingJoinSources.type === type
                }
                htmlType="button"
                onClick={() => void addJoin(table, type)}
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
      <section className={`${styles.configSection} ${styles.configGroup} ${styles.sqlDefinition}`}>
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
        <header className={styles.sqlDefinitionHeader}>
          <h2 id={sqlId}>{t("dataCatalog.viewEditor.sqlMode")}</h2>
          <small id={sqlId + "-hint"}>{t("dataCatalog.viewEditor.sqlHint")}</small>
        </header>
        {catalogHint && (
          <small id={catalogHintId} className={styles.sqlDefinitionContext} role="status">
            {catalogHint}
          </small>
        )}
        {showJoinHint && (
          <small id={joinHintId} className={styles.sqlDefinitionContext}>
            {t("dataCatalog.viewEditor.sqlJoinNeedsSource")}
          </small>
        )}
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
          onChange={changeQuery}
          onMonacoVersionChange={restoreMonacoProjections}
          onSelectionChange={changeSelection}
        />
        {joinSourceError && (
          <Alert
            type="error"
            showIcon
            message={joinSourceError.message}
            description={joinSourceError.resourceIds.map(sqlResourceReference).join(", ")}
          />
        )}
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
        <footer className={styles.sqlDefinitionFooter}>
          <div className={styles.sqlDefinitionHints}>
            <small id={sqlId + "-union-hint"}>{t("dataCatalog.viewEditor.sqlUnionHint")}</small>
            <small id={sqlId + "-keyboard-hint"}>
              {t("dataCatalog.viewEditor.sqlKeyboardHint")}
            </small>
          </div>
          <AppButton
            htmlType="button"
            loading={previewLoading}
            disabled={!query.trim()}
            onClick={onPreview}
          >
            {t("dataCatalog.viewEditor.runSqlPreview")}
          </AppButton>
        </footer>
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
        {preview && <LogicalViewPreviewRows preview={preview} />}
      </section>
    </>
  );
}
