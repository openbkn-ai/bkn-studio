/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type { OnChange, OnMount } from "@monaco-editor/react";
import { type RefObject, useCallback, useEffect, useImperativeHandle, useRef } from "react";

import { MonacoEditor } from "@/framework/monaco/MonacoEditor";
import { analyzeSqlQuery, quoteSqlIdentifier } from "@/modules/data-catalog/lib/sql-query-context";
import { isQueryableViewSourceField } from "@/modules/data-catalog/lib/view-query-source";
import { getCatalogResource } from "@/modules/data-catalog/services/resource.service";
import type {
  CatalogResource,
  ViewSourceResource,
} from "@/modules/data-catalog/types/data-catalog";

import styles from "../scenes/ViewEditorScene.module.css";

type MonacoCodeEditor = Parameters<OnMount>[0];
type SelectionRange = { start: number; end: number };
type TextareaSelection = SelectionRange & { value: string; inputType: string };
type SqlQueryChange = { rangeOffset: number; rangeLength: number; text: string };
type TextareaReplacement = { value: string; change: SqlQueryChange; reported: boolean };

export type SqlQueryEdit = {
  composition?: symbol;
  direction?: "undo" | "redo";
  revision?: { model: object; before: number; after: number };
  changes?: readonly SqlQueryChange[];
};

export type SqlQueryEditorHandle = {
  selection: () => SelectionRange | undefined;
  replace: (text: string, start: number, end: number, selectText?: string) => void;
};

function escapeMarkdown(text: string) {
  return text.replace(/[\\`*_{}[\]()#+\-.!|>~]/g, "\\$&");
}

function textareaChange(
  input: HTMLTextAreaElement,
  before: TextareaSelection,
): SqlQueryChange | undefined {
  let { start, end } = before;
  const next = input.value;
  const lengthChange = next.length - before.value.length;
  if (start === end && lengthChange < 0) {
    // With no selection, Backspace and Delete remove text around the old caret.
    start = input.selectionStart;
    end = start - lengthChange;
    if (before.start < start || before.start > end) return undefined;
  }
  const insertedEnd = end + lengthChange;
  if (
    insertedEnd < start ||
    before.value.slice(0, start) !== next.slice(0, start) ||
    before.value.slice(end) !== next.slice(insertedEnd)
  ) {
    return undefined;
  }
  return { rangeOffset: start, rangeLength: end - start, text: next.slice(start, insertedEnd) };
}

export function SqlQueryEditor({
  editorRef,
  value,
  onChange,
  onMonacoVersionChange,
  onSelectionChange,
  tables,
  savedSources,
  label,
  labelId,
  description,
}: {
  editorRef: RefObject<SqlQueryEditorHandle | null>;
  value: string;
  onChange: (value: string, edit?: SqlQueryEdit) => void;
  onMonacoVersionChange: (model: object, version: number) => void;
  onSelectionChange: (start: number) => void;
  tables: CatalogResource[];
  savedSources?: ViewSourceResource[];
  label: string;
  labelId: string;
  description: string;
}) {
  const editorInstance = useRef<MonacoCodeEditor>(null);
  const monacoVersion = useRef<number>(undefined);
  const fallbackInput = useRef<HTMLTextAreaElement>(null);
  const beforeInput = useRef<TextareaSelection>(undefined);
  const composition = useRef<symbol>(undefined);
  const textareaReplacement = useRef<TextareaReplacement>(undefined);
  const attachFallbackInput = useCallback((input: HTMLTextAreaElement | null) => {
    fallbackInput.current = input;
    if (!input) return;

    function captureSelection(event: InputEvent) {
      if (!input) return;
      beforeInput.current = {
        value: input.value,
        start: input.selectionStart,
        end: input.selectionEnd,
        inputType: event.inputType,
      };
    }

    input.addEventListener("beforeinput", captureSelection);
    return () => {
      input.removeEventListener("beforeinput", captureSelection);
      fallbackInput.current = null;
      beforeInput.current = undefined;
      composition.current = undefined;
    };
  }, []);
  const lastMonacoChange = useRef<
    | {
        event: Parameters<OnChange>[1];
        revision: SqlQueryEdit["revision"];
      }
    | undefined
  >(undefined);
  const currentProps = useRef({ tables, savedSources, onMonacoVersionChange, onSelectionChange });
  useEffect(() => {
    currentProps.current = { tables, savedSources, onMonacoVersionChange, onSelectionChange };
  }, [tables, savedSources, onMonacoVersionChange, onSelectionChange]);

  const syncMonacoVersion = useCallback(function syncMonacoVersion() {
    const model = editorInstance.current?.getModel();
    const before = monacoVersion.current;
    if (!model || before === undefined) return;
    const after = model.getAlternativeVersionId();
    if (after === before) return;
    // Undo and redo can change the alternative version without changing any text.
    monacoVersion.current = after;
    currentProps.current.onMonacoVersionChange(model, after);
  }, []);

  useImperativeHandle(
    editorRef,
    () => ({
      selection() {
        const editor = editorInstance.current;
        const model = editor?.getModel();
        const selection = editor?.getSelection();
        if (model && selection) {
          syncMonacoVersion();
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
        const selectionIndex = selected === undefined ? -1 : inserted.lastIndexOf(selected);
        const startOffset = start + (selectionIndex < 0 ? inserted.length : selectionIndex);
        const endOffset = startOffset + (selectionIndex < 0 ? 0 : (selected?.length ?? 0));
        if (editor && model) {
          syncMonacoVersion();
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
          const replacement = {
            value: input.value.slice(0, start) + inserted + input.value.slice(end),
            change: { rangeOffset: start, rangeLength: end - start, text: inserted },
            reported: false,
          };
          input.focus();
          input.setSelectionRange(start, end);
          textareaReplacement.current = replacement;
          try {
            // Native text insertion records the replacement in the textarea's undo history.
            input.ownerDocument.execCommand?.("insertText", false, inserted);
          } catch {
            // Keep controlled editing available if the browser rejects the command.
          } finally {
            textareaReplacement.current = undefined;
          }
          beforeInput.current = undefined;
          if (!replacement.reported) onChange(replacement.value, { changes: [replacement.change] });
          requestAnimationFrame(() => {
            if (!input.isConnected) return;
            input.focus();
            input.setSelectionRange(startOffset, endOffset);
            currentProps.current.onSelectionChange(startOffset);
          });
        }
      },
    }),
    [onChange, syncMonacoVersion],
  );

  const handleMount: OnMount = (editor, monaco) => {
    editorInstance.current = editor;
    const model = editor.getModel();
    if (!model) return;
    if (model.getEOL() !== "\n") model.setEOL(monaco.editor.EndOfLineSequence.LF);
    monacoVersion.current = model.getAlternativeVersionId();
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
      const selected = currentProps.current.tables.find((table) => table.id === id);
      if (selected) return Promise.resolve(selected);
      if (!currentProps.current.savedSources?.some((source) => source.id === id)) {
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
      editor.onBeginUpdate(syncMonacoVersion),
      editor.onDidChangeModelContent((event) => {
        // Also observe controlled writes suppressed by MonacoEditor's onChange.
        const after = model.getAlternativeVersionId();
        const before = monacoVersion.current ?? after;
        lastMonacoChange.current = { event, revision: { model, before, after } };
        monacoVersion.current = after;
        queryContext = analyzeSqlQuery(model.getValue());
        updateMarks();
      }),
      editor.onDidChangeCursorSelection(({ selection }) => {
        currentProps.current.onSelectionChange(model.getOffsetAt(selection.getStartPosition()));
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
            suggestions: table.schema.filter(isQueryableViewSourceField).map((field) => ({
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
            currentProps.current.savedSources?.find((source) => source.id === resourceId)?.name;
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
      ref={attachFallbackInput}
      spellCheck={false}
      value={value}
      onCompositionStart={() => {
        composition.current = Symbol();
      }}
      onInput={(event) => {
        const replacement = textareaReplacement.current;
        if (replacement) {
          // A multiline insertion can emit several input events for the same replacement.
          if (!replacement.reported && event.currentTarget.value === replacement.value) {
            replacement.reported = true;
            onChange(replacement.value, { changes: [replacement.change] });
          }
          return;
        }
        const input = event.nativeEvent;
        const inputType = input instanceof InputEvent ? input.inputType : "";
        const composing =
          (input instanceof InputEvent && input.isComposing) ||
          inputType === "insertCompositionText" ||
          inputType === "deleteCompositionText" ||
          inputType === "insertFromComposition";
        // The final input can arrive after compositionend.
        composition.current = composing ? (composition.current ?? Symbol()) : undefined;
        const direction =
          inputType === "historyUndo" ? "undo" : inputType === "historyRedo" ? "redo" : undefined;
        const before = beforeInput.current;
        beforeInput.current = undefined;
        const change =
          !direction && before?.value === value && before.inputType === inputType
            ? textareaChange(event.currentTarget, before)
            : undefined;
        onChange(event.currentTarget.value, {
          composition: composition.current,
          direction,
          changes: change && [change],
        });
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
        onChange={(next, event) => {
          const change = lastMonacoChange.current;
          const revision = change?.event === event ? change.revision : undefined;
          const direction = event.isUndoing ? "undo" : event.isRedoing ? "redo" : undefined;
          onChange(next ?? "", {
            direction,
            revision,
            changes: event.isFlush || event.isEolChange ? undefined : event.changes,
          });
        }}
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
