/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { OnMount } from "@monaco-editor/react";
import { type RefObject, useEffect, useImperativeHandle, useRef } from "react";

import { MonacoEditor } from "@/framework/monaco/MonacoEditor";
import { analyzeSqlQuery, quoteSqlIdentifier } from "@/modules/data-catalog/lib/sql-query-context";
import { getCatalogResource } from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  ViewSourceResource,
} from "@/modules/data-catalog/types/data-catalog";

import styles from "../scenes/ViewEditorScene.module.css";

type MonacoCodeEditor = Parameters<OnMount>[0];
type SelectionRange = { start: number; end: number };

export type SqlQueryEditorHandle = {
  selection: () => SelectionRange | undefined;
  replace: (text: string, start: number, end: number, selectText?: string) => void;
};

function escapeMarkdown(text: string) {
  return text.replace(/[\\`*_{}[\]()#+\-.!|>~]/g, "\\$&");
}

export function SqlQueryEditor({
  editorRef,
  value,
  onChange,
  onSelectionChange,
  tables,
  savedSources,
  label,
  labelId,
  description,
}: {
  editorRef: RefObject<SqlQueryEditorHandle | null>;
  value: string;
  onChange: (value: string) => void;
  onSelectionChange: (start: number) => void;
  tables: CatalogResource[];
  savedSources?: ViewSourceResource[];
  label: string;
  labelId: string;
  description: string;
}) {
  const editorInstance = useRef<MonacoCodeEditor>(null);
  const fallbackInput = useRef<HTMLTextAreaElement>(null);
  const sourceInfo = useRef({ tables, savedSources, onSelectionChange });
  useEffect(() => {
    sourceInfo.current = { tables, savedSources, onSelectionChange };
  }, [tables, savedSources, onSelectionChange]);

  useImperativeHandle(
    editorRef,
    () => ({
      selection() {
        const editor = editorInstance.current;
        const model = editor?.getModel();
        const selection = editor?.getSelection();
        if (model && selection) {
          return {
            start: model.getOffsetAt(selection.getStartPosition()),
            end: model.getOffsetAt(selection.getEndPosition()),
          };
        }
        const input = fallbackInput.current;
        return input ? { start: input.selectionStart, end: input.selectionEnd } : undefined;
      },
      replace(text, start, end, selectText) {
        const editor = editorInstance.current;
        const model = editor?.getModel();
        const eol = model?.getEOL() ?? "\n";
        // Monaco and the fallback normalize line endings before applying the edit.
        const inserted = text.replace(/\r\n|[\r\n]/gu, eol);
        const selected = selectText?.replace(/\r\n|[\r\n]/gu, eol);
        const selectionIndex = selected === undefined ? -1 : inserted.indexOf(selected);
        const startOffset = start + (selectionIndex < 0 ? inserted.length : selectionIndex);
        const endOffset = startOffset + (selectionIndex < 0 ? 0 : (selected?.length ?? 0));
        if (editor && model) {
          editor.pushUndoStop();
          editor.executeEdits("sql-view", [
            {
              range: positionRange(model.getPositionAt(start), model.getPositionAt(end)),
              text: inserted,
            },
          ]);
          editor.pushUndoStop();
          const selection = positionRange(
            model.getPositionAt(startOffset),
            model.getPositionAt(endOffset),
          );
          editor.setSelection(selection);
          editor.revealRangeInCenterIfOutsideViewport(selection);
          editor.focus();
          return;
        }
        const input = fallbackInput.current;
        if (input) {
          onChange(input.value.slice(0, start) + inserted + input.value.slice(end));
          requestAnimationFrame(() => {
            if (!input.isConnected) return;
            input.focus();
            input.setSelectionRange(startOffset, endOffset);
            sourceInfo.current.onSelectionChange(startOffset);
          });
        }
      },
    }),
    [onChange],
  );

  const handleMount: OnMount = (editor, monaco) => {
    editorInstance.current = editor;
    const model = editor.getModel();
    if (!model) return;
    if (model.getEOL() !== "\n") model.setEOL(monaco.editor.EndOfLineSequence.LF);
    let queryContext = analyzeSqlQuery(model.getValue());
    const savedTables = new Map<string, Promise<CatalogResource | null>>();
    const marks = editor.createDecorationsCollection();
    const asRange = (start: number, end: number) =>
      positionRange(model.getPositionAt(start), model.getPositionAt(end));

    const updateMarks = () => {
      marks.set(
        queryContext.references.map(({ start, end }) => ({
          range: asRange(start, end),
          options: { inlineClassName: styles.sqlResourceToken },
        })),
      );
    };
    updateMarks();

    function tableFor(id: string) {
      const selected = sourceInfo.current.tables.find((table) => table.id === id);
      if (selected) return Promise.resolve(selected);
      if (!sourceInfo.current.savedSources?.some((source) => source.id === id)) {
        return Promise.resolve(null);
      }
      if (!savedTables.has(id)) {
        const pending = getCatalogResource(id).catch(() => {
          savedTables.delete(id);
          return null;
        });
        savedTables.set(id, pending);
      }
      return savedTables.get(id) ?? Promise.resolve(null);
    }

    const subscriptions = [
      editor.onDidChangeModelContent(() => {
        queryContext = analyzeSqlQuery(model.getValue());
        updateMarks();
      }),
      editor.onDidChangeCursorSelection(({ selection }) => {
        sourceInfo.current.onSelectionChange(model.getOffsetAt(selection.getStartPosition()));
      }),
      // Monaco registers providers per language, so only answer for this editor's model.
      monaco.languages.registerCompletionItemProvider("sql", {
        triggerCharacters: ["."],
        provideCompletionItems: async (currentModel, position, _context, token) => {
          if (currentModel !== model) return;
          const version = model.getVersionId();
          const completion = queryContext.fieldCompletionAt(model.getOffsetAt(position));
          if (!completion) return;
          const table = await tableFor(completion.resourceId);
          if (
            !table ||
            token.isCancellationRequested ||
            model.isDisposed() ||
            model.getVersionId() !== version
          )
            return;
          const word = model.getWordAtPosition(position);
          const end = word
            ? model.getOffsetAt({ ...position, column: word.endColumn })
            : model.getOffsetAt(position);
          return {
            suggestions: table.schema.map((field) => ({
              label: field.name,
              detail:
                field.displayName && field.displayName !== field.name
                  ? field.displayName
                  : field.type,
              kind: monaco.languages.CompletionItemKind.Field,
              insertText: quoteSqlIdentifier(field.name),
              range: asRange(completion.start, end),
            })),
          };
        },
      }),
      monaco.languages.registerHoverProvider("sql", {
        provideHover: async (currentModel, position, token) => {
          if (currentModel !== model) return;
          const version = model.getVersionId();
          const offset = model.getOffsetAt(position);
          const reference = queryContext.references.find(
            ({ start, end }) => start <= offset && offset < end,
          );
          if (!reference) return;
          const { resourceId } = reference;
          const table = await tableFor(resourceId);
          if (
            token.isCancellationRequested ||
            model.isDisposed() ||
            model.getVersionId() !== version
          )
            return;
          const name =
            table?.name ??
            sourceInfo.current.savedSources?.find((source) => source.id === resourceId)?.name;
          const lines = [
            ...new Set([name, table?.sourceIdentifier, "{{" + resourceId + "}}"].filter(Boolean)),
          ];
          return {
            range: asRange(reference.start, reference.end),
            contents: lines.map((text) => ({ value: escapeMarkdown(text ?? "") })),
          };
        },
      }),
    ];
    editor.onDidDispose(() => {
      subscriptions.forEach((subscription) => subscription.dispose());
      if (editorInstance.current === editor) editorInstance.current = null;
    });
  };

  const fallback = (
    <textarea
      aria-labelledby={labelId}
      aria-describedby={description}
      className={styles.sqlEditorFallback}
      ref={fallbackInput}
      spellCheck={false}
      value={value}
      onChange={(event) => {
        onChange(event.currentTarget.value);
        onSelectionChange(event.currentTarget.selectionStart);
      }}
      onSelect={(event) => onSelectionChange(event.currentTarget.selectionStart)}
    />
  );

  return (
    <div
      role="group"
      aria-labelledby={labelId}
      aria-describedby={description}
      className={styles.sqlEditor}
    >
      <MonacoEditor
        fallback={fallback}
        loading={fallback}
        language="sql"
        height={245}
        value={value}
        onChange={(next) => onChange(next ?? "")}
        onMount={handleMount}
        options={{
          ariaLabel: label,
          automaticLayout: true,
          minimap: { enabled: false },
          padding: { top: 10, bottom: 10 },
          scrollBeyondLastLine: false,
          wordBasedSuggestions: "off",
        }}
      />
    </div>
  );
}

function positionRange(
  start: { lineNumber: number; column: number },
  end: { lineNumber: number; column: number },
) {
  return {
    startLineNumber: start.lineNumber,
    startColumn: start.column,
    endLineNumber: end.lineNumber,
    endColumn: end.column,
  };
}
