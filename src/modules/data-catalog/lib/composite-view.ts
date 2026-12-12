/**
 * Copyright (c) 2026 OpenBKN
 * SPDX-License-Identifier: LicenseRef-OpenBKN
 * Licensed under the OpenBKN License, a modified Apache 2.0 with Additional
 * Conditions. See LICENSE for the full text.
 */

import type {
  CompositeJoinKey,
  CompositeSource,
  CompositeViewDefinition,
  ResourceSchemaField,
} from "../types/data-catalog";
import {
  emptyFilterGroup,
  filterToBackend,
  filterValidationError,
  parseFilterTree,
  type FilterGroup,
  type FilterNode,
} from "./filter-tree";

export function isJoin(type: CompositeViewDefinition["type"]): type is "inner_join" | "left_join" {
  return type === "inner_join" || type === "left_join";
}

export function compositeSources(definition: CompositeViewDefinition): CompositeSource[] {
  return "inputs" in definition ? definition.inputs : [definition.left, definition.right];
}

type Mapping = { id: string; sourceField: string; outputField: string };
export type CompositeDraftInput = {
  id: string;
  resourceId: string;
  columns: Mapping[];
  filter: FilterGroup;
};
type UnionColumn = { id: string; outputField: string; fields: Record<string, string> };
type PreservedCompositeSources = {
  sources: ReadonlyMap<string, CompositeSource>;
  resultFilter: CompositeViewDefinition["filter_condition"];
  schema?: ResourceSchemaField[];
};
export type CompositeDraft = {
  id: string;
  type: CompositeViewDefinition["type"];
  inputs: CompositeDraftInput[];
  on: (CompositeJoinKey & { id: string })[];
  unionColumns: UnionColumn[];
  filter: FilterGroup;
};

let nextDraftId = 0;
export function newCompositeId() {
  return `node-${Date.now().toString(36)}-${++nextDraftId}`;
}

export function newCompositeInput(): CompositeDraftInput {
  return { id: newCompositeId(), resourceId: "", columns: [], filter: emptyFilterGroup() };
}

export function unionSourceField(column: Pick<UnionColumn, "fields">, inputId: string): string {
  return Object.hasOwn(column.fields, inputId) ? column.fields[inputId] : "";
}

export function compositeDraftFromDefinition(definition?: CompositeViewDefinition): CompositeDraft {
  if (!definition) {
    return {
      id: newCompositeId(),
      type: "inner_join",
      inputs: [newCompositeInput(), newCompositeInput()],
      on: [{ id: newCompositeId(), left_field: "", right_field: "" }],
      unionColumns: [],
      filter: emptyFilterGroup(),
    };
  }
  const sources = compositeSources(definition);
  return {
    id: definition.id,
    type: definition.type,
    inputs: sources.map((input) => ({
      id: input.id,
      resourceId: input.resource_id,
      columns: input.columns.map((column) => ({
        id: newCompositeId(),
        sourceField: column.source_field,
        outputField: column.output_field,
      })),
      filter: parseFilterTree(input.filter_condition),
    })),
    on: "on" in definition ? definition.on.map((key) => ({ ...key, id: newCompositeId() })) : [],
    unionColumns:
      "inputs" in definition
        ? (sources[0]?.columns ?? []).map((column, index) => ({
            id: newCompositeId(),
            outputField: column.output_field,
            fields: Object.fromEntries(
              sources.map((source) => [source.id, source.columns[index]?.source_field ?? ""]),
            ),
          }))
        : [],
    filter: parseFilterTree(definition.filter_condition),
  };
}

export function compositeOutputFields(
  draft: CompositeDraft,
  fieldsByInput: ReadonlyMap<string, ResourceSchemaField[]>,
  preserved?: PreservedCompositeSources,
): ResourceSchemaField[] {
  const join = isJoin(draft.type);
  const columns = join
    ? draft.inputs.flatMap((source) =>
        source.columns.map(({ outputField, sourceField }) => ({
          outputField,
          fields: { [source.id]: sourceField },
        })),
      )
    : draft.unionColumns;
  return columns.flatMap((column) => {
    const name = column.outputField;
    let type: string | undefined;
    for (const input of draft.inputs) {
      const sourceField = unionSourceField(column, input.id);
      type = sourceFieldType(fieldsByInput.get(input.id), sourceField);
      if (!type && preserved?.schema) {
        const savedSource = preserved.sources.get(input.id);
        const savedColumn = savedSource?.columns.find(
          ({ source_field }) => source_field === sourceField,
        );
        if (savedColumn) {
          type = sourceFieldType(preserved.schema, savedColumn.output_field);
        }
      }
      if (type) break;
    }
    // Result filters are scoped to published aliases and are independent of source filterability.
    return type && name.trim() ? [{ name, type }] : [];
  });
}

function sourceFieldType(fields: ResourceSchemaField[] | undefined, sourceField: string) {
  return fields?.find(({ name }) => name === sourceField)?.type;
}

function hasUnpublishedFilterField(node: FilterNode, outputNames: ReadonlySet<string>): boolean {
  if (node.kind === "group") {
    return node.children.some((child) => hasUnpublishedFilterField(child, outputNames));
  }
  return (
    node.kind === "rule" &&
    (!outputNames.has(node.field) ||
      (node.valueFrom === "field" &&
        typeof node.value === "string" &&
        !outputNames.has(node.value)))
  );
}

export function prepareCompositeDefinition(
  draft: CompositeDraft,
  fieldsByInput: ReadonlyMap<string, ResourceSchemaField[]>,
  preserved?: PreservedCompositeSources,
): { definition: CompositeViewDefinition } | { error: string; node?: string } {
  const join = isJoin(draft.type);
  if (join ? draft.inputs.length !== 2 : draft.inputs.length < 2)
    return { error: "invalidSources" };

  const inputs: CompositeSource[] = [];
  const unionTypes: (string | undefined)[] = [];
  for (const input of draft.inputs) {
    const fields = fieldsByInput.get(input.id);
    const savedSource = preserved?.sources.get(input.id);
    if (!input.resourceId || (!fields && savedSource?.resource_id !== input.resourceId)) {
      return { error: "invalidSources", node: input.id };
    }
    const mappings = join
      ? input.columns
      : draft.unionColumns.map((column) => ({
          outputField: column.outputField,
          sourceField: unionSourceField(column, input.id),
        }));
    if (
      mappings.some(({ sourceField, outputField }, index) => {
        if (!sourceField || !outputField.trim() || Array.from(outputField).length > 255) {
          return true;
        }
        if (!fields) return false;
        const type = sourceFieldType(fields, sourceField);
        if (!type || type === "other") return true;
        if (join) return false;
        const expected = unionTypes[index];
        unionTypes[index] = type;
        return expected !== undefined && expected !== type;
      })
    )
      return { error: "invalidColumns", node: input.id };
    if (fields) {
      const filterError = filterValidationError(input.filter, fields, "source");
      if (filterError) return { error: filterError, node: input.id };
    }
    inputs.push({
      id: input.id,
      type: "resource",
      resource_id: input.resourceId,
      columns: mappings.map(({ sourceField, outputField }) => ({
        source_field: sourceField,
        output_field: outputField,
      })),
      filter_condition: fields
        ? filterToBackend(input.filter, fields, "source")
        : savedSource?.filter_condition,
    });
  }

  const outputNames = (join ? inputs.flatMap(({ columns }) => columns) : inputs[0].columns).map(
    ({ output_field }) => output_field,
  );
  const published = new Set(outputNames);
  if (!outputNames.length || published.size !== outputNames.length) {
    return { error: "invalidColumns" };
  }
  const unchangedSavedFilter =
    preserved &&
    JSON.stringify(draft.filter) === JSON.stringify(parseFilterTree(preserved.resultFilter));
  let resultFilter = preserved?.resultFilter;
  if (unchangedSavedFilter) {
    if (hasUnpublishedFilterField(draft.filter, published)) return { error: "invalidField" };
  } else {
    const outputs = compositeOutputFields(draft, fieldsByInput, preserved);
    const filterError = filterValidationError(draft.filter, outputs, "source");
    if (filterError) return { error: filterError };
    resultFilter = filterToBackend(draft.filter, outputs, "source");
  }
  const root = { id: draft.id, filter_condition: resultFilter };

  if (isJoin(draft.type)) {
    const [left, right] = inputs;
    const leftFields = fieldsByInput.get(left.id);
    const rightFields = fieldsByInput.get(right.id);
    if (
      !draft.on.length ||
      draft.on.some(({ left_field, right_field }) => {
        const leftType = sourceFieldType(leftFields, left_field);
        const rightType = sourceFieldType(rightFields, right_field);
        return (
          !left_field ||
          !right_field ||
          Boolean(leftFields && (!leftType || leftType === "other")) ||
          Boolean(rightFields && (!rightType || rightType === "other")) ||
          Boolean(leftType && rightType && leftType !== rightType)
        );
      })
    )
      return { error: "invalidJoin" };
    return {
      definition: {
        ...root,
        type: draft.type,
        left,
        right,
        on: draft.on.map(({ left_field, right_field }) => ({ left_field, right_field })),
      },
    };
  }

  return { definition: { ...root, type: draft.type, inputs } };
}
